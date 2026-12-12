import {
  newQuickJSWASMModuleFromVariant,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSRuntime
} from 'quickjs-emscripten-core'
import variant from '@jitl/quickjs-singlefile-cjs-release-sync'
import { LIMITS, clampTimeout, newLogBuffer, pushLog, truncateResult } from './limits'

export type ScriptApi = Record<string, (args: unknown) => Promise<unknown>>

export interface RunOptions {
  api: ScriptApi
  timeoutMs?: number
}

export interface CallRecord {
  tool: string
  ok: boolean
  code?: string
  ms?: number
  pending?: boolean
}

export type ScriptErrorCode = 'timeout' | 'limit' | 'script_error' | 'app_state'

export interface ScriptError {
  code: ScriptErrorCode
  name: string
  message: string
  line?: number
  column?: number
  stack?: string
}

interface RunBase {
  logs: string[]
  calls: CallRecord[]
  truncated: boolean
}

export type RunResult =
  | (RunBase & { ok: true; result: unknown })
  | (RunBase & { ok: false; error: ScriptError })

const FILENAME = 'script.js'

// Roda dentro do QuickJS. Só texto cruza a fronteira: call e log são funções do host, presas no
// fechamento e nunca expostas como global.
const PRELUDE = `(function (call, log, names) {
  const fmt = (v) => {
    if (typeof v === 'string') return v
    try { const s = JSON.stringify(v); return s === undefined ? String(v) : s } catch { return String(v) }
  }
  const out = (level) => (...args) => { log(level, args.map(fmt).join(' ')) }
  globalThis.console = Object.freeze({ log: out('log'), info: out('info'), warn: out('warn'), error: out('error') })
  class PamisError extends Error {
    constructor(e) { super(e.message); this.name = 'PamisError'; this.code = e.code; this.data = e.data }
  }
  const pamis = {}
  for (const name of JSON.parse(names)) {
    pamis[name] = async (args) => {
      const reply = JSON.parse(await call(name, args === undefined ? '{}' : JSON.stringify(args)))
      if (reply.ok) return reply.value
      throw new PamisError(reply.error)
    }
  }
  globalThis.pamis = Object.freeze(pamis)
})`

let running = 0

function wrap(code: string): string {
  return `(async () => {${code}\n})().then((v) => { const s = JSON.stringify(v); return s === undefined ? 'null' : s })`
}

function hostError(e: unknown): { message: string; code?: unknown; data?: unknown } {
  if (e && typeof e === 'object') {
    const { message, code, data } = e as { message?: unknown; code?: unknown; data?: unknown }
    return { message: String(message ?? e), code, data }
  }
  return { message: String(e) }
}

// Exceção do host saindo do wasm (a recursão do parser e do JSON usa a pilha nativa e pode estourar
// antes do setMaxStackSize) deixa o módulo inconsistente: a execução acaba e o módulo é descartado.
function engineFault(e: unknown): ScriptError {
  if (e instanceof RangeError)
    return { code: 'script_error', name: 'InternalError', message: 'stack overflow' }
  return {
    code: 'script_error',
    name: 'EngineError',
    message: `Falha no motor: ${hostError(e).message}`
  }
}

function toScriptError(context: QuickJSContext, handle: QuickJSHandle): ScriptError {
  let raw: unknown
  try {
    raw = context.dump(handle)
  } catch {
    raw = { message: 'erro ilegível' }
  }
  const { name, message, stack } = (raw && typeof raw === 'object' ? raw : { message: raw }) as {
    name?: unknown
    message?: unknown
    stack?: unknown
  }
  const text = String(message ?? '')
  const stackLines =
    typeof stack === 'string'
      ? stack.split('\n').filter(Boolean).slice(0, LIMITS.maxStackLines)
      : []
  const at = stackLines.join('\n').match(new RegExp(`${FILENAME}:(\\d+)(?::(\\d+))?`))
  return {
    code: /out of memory/i.test(text) ? 'limit' : 'script_error',
    name: String(name ?? 'Error'),
    message: text,
    ...(at ? { line: Number(at[1]), ...(at[2] ? { column: Number(at[2]) } : {}) } : {}),
    ...(stackLines.length ? { stack: stackLines.join('\n') } : {})
  }
}

export async function runScript(code: string, options: RunOptions): Promise<RunResult> {
  const logs = newLogBuffer()
  const calls: CallRecord[] = []
  const done = (
    r: { ok: true; result: unknown } | { ok: false; error: ScriptError },
    truncated = false
  ): RunResult => ({
    ...r,
    logs: logs.lines,
    calls,
    truncated: truncated || logs.truncated
  })

  if (running >= LIMITS.maxConcurrent) {
    return done({
      ok: false,
      error: {
        code: 'app_state',
        name: 'Busy',
        message: 'Execuções demais ao mesmo tempo; tente de novo.'
      }
    })
  }
  running++
  const timeoutMs = clampTimeout(options.timeoutMs)
  const deadline = Date.now() + timeoutMs
  const handles: { dispose(): void }[] = []
  const inflight = new Set<Promise<void>>()
  let runtime: QuickJSRuntime | undefined
  let context: QuickJSContext | undefined
  let cpuMs = 0
  let sliceStart: number | undefined
  let interrupted: string | undefined
  let fault: ScriptError | undefined
  let closed = false

  const timeout = (message: string): RunResult =>
    done({ ok: false, error: { code: 'timeout', name: 'TimeoutError', message } })

  try {
    // Um módulo wasm por execução (~3 ms): uma falha do motor numa execução não alcança as outras.
    const module = await newQuickJSWASMModuleFromVariant(variant)
    const rt = (runtime = module.newRuntime())
    const ctx = (context = rt.newContext())
    rt.setMemoryLimit(LIMITS.memoryBytes)
    rt.setMaxStackSize(LIMITS.stackBytes)
    rt.setInterruptHandler(() => {
      if (sliceStart === undefined) return false
      const now = Date.now()
      if (now > deadline) interrupted = `Tempo esgotado (${timeoutMs / 1000} s).`
      else if (now - sliceStart > LIMITS.sliceCpuMs || cpuMs + now - sliceStart > LIMITS.totalCpuMs)
        interrupted = 'CPU esgotada: laço sem await?'
      return interrupted !== undefined
    })
    const slice = <T>(fn: () => T): T | undefined => {
      const start = Date.now()
      sliceStart = start
      try {
        return fn()
      } catch (e) {
        fault = engineFault(e)
        return undefined
      } finally {
        sliceStart = undefined
        cpuMs += Date.now() - start
      }
    }

    const callFn = ctx.newFunction('call', (nameHandle, argsHandle) => {
      const tool = ctx.getString(nameHandle)
      const argsJson = ctx.getString(argsHandle)
      const deferred = ctx.newPromise()
      handles.push(deferred)
      const settle = (reply: unknown): void => {
        if (closed || !deferred.alive) return
        const text = ctx.newString(JSON.stringify(reply))
        deferred.resolve(text)
        text.dispose()
      }
      if (calls.length >= LIMITS.maxCalls) {
        calls.push({ tool, ok: false, code: 'limit', ms: 0 })
        settle({
          ok: false,
          error: { message: `Limite de ${LIMITS.maxCalls} chamadas por execução.`, code: 'limit' }
        })
        return deferred.handle
      }
      const record: CallRecord = { tool, ok: false, pending: true }
      calls.push(record)
      const started = Date.now()
      const task = Promise.resolve()
        .then(() => options.api[tool](JSON.parse(argsJson)))
        .then(
          (value) => {
            Object.assign(record, { ok: true, ms: Date.now() - started })
            settle({ ok: true, value })
          },
          (e: unknown) => {
            const error = hostError(e)
            Object.assign(record, {
              ok: false,
              ms: Date.now() - started,
              ...(typeof error.code === 'string' ? { code: error.code } : {})
            })
            settle({ ok: false, error })
          }
        )
        .finally(() => {
          delete record.pending
          inflight.delete(task)
        })
      inflight.add(task)
      return deferred.handle
    })
    const logFn = ctx.newFunction('log', (levelHandle, textHandle) => {
      const level = ctx.getString(levelHandle)
      const text = ctx.getString(textHandle)
      pushLog(logs, level === 'log' ? text : `[${level}] ${text}`)
    })
    const namesHandle = ctx.newString(JSON.stringify(Object.keys(options.api)))
    const prelude = ctx.unwrapResult(ctx.evalCode(PRELUDE, 'prelude.js'))
    const installed = ctx.callFunction(prelude, ctx.undefined, callFn, logFn, namesHandle)
    for (const h of [prelude, callFn, logFn, namesHandle]) h.dispose()
    ctx.unwrapResult(installed).dispose()

    const evaluated = slice(() => ctx.evalCode(wrap(code), FILENAME))
    if (fault || !evaluated) return done({ ok: false, error: fault ?? engineFault(undefined) })
    handles.push(evaluated.error ?? evaluated.value)
    if (interrupted) return timeout(interrupted)
    if (evaluated.error) return done({ ok: false, error: toScriptError(ctx, evaluated.error) })
    const promise = evaluated.value
    for (;;) {
      const jobs = slice(() => rt.executePendingJobs())
      if (fault) return done({ ok: false, error: fault })
      if (jobs?.error) jobs.error.dispose()
      if (interrupted) return timeout(interrupted)
      const state = ctx.getPromiseState(promise)
      if (state.type === 'fulfilled') {
        const json = ctx.getString(state.value)
        state.value.dispose()
        const { text, truncated } = truncateResult(json)
        return done({ ok: true, result: truncated ? text : JSON.parse(text) }, truncated)
      }
      if (state.type === 'rejected') {
        handles.push(state.error)
        return done({ ok: false, error: toScriptError(ctx, state.error) })
      }
      if (inflight.size === 0) {
        return done({
          ok: false,
          error: {
            code: 'script_error',
            name: 'Error',
            message: 'O script espera uma promise que nunca resolve.'
          }
        })
      }
      const left = deadline - Date.now()
      let timer: NodeJS.Timeout | undefined
      const expired = await Promise.race([
        Promise.race(inflight).then(() => false),
        new Promise<boolean>(
          (resolve) => (timer = setTimeout(() => resolve(true), Math.max(0, left)))
        )
      ])
      clearTimeout(timer)
      if (expired) return timeout(`Tempo esgotado (${timeoutMs / 1000} s).`)
    }
  } finally {
    closed = true
    running--
    if (!fault) {
      try {
        for (const h of handles) h.dispose()
        context?.dispose()
        runtime?.dispose()
      } catch (e) {
        console.warn('[mcp] sandbox do modo código não liberou o motor:', e)
      }
    }
  }
}

import { spawn, type ChildProcess } from 'node:child_process'
import {
  accessSync,
  constants,
  createWriteStream,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, Notification } from 'electron'
import type {
  CreateWorkflowRunInput,
  Team,
  TeamMember,
  Workflow,
  WorkflowRun,
  WorkflowRunEvent,
  WorkflowRunStatus
} from '@shared/types'
import { directReports } from '@shared/teamTree'
import { resolveModel, validateWorkflowGraph } from '@shared/workflowGraph'
import { buildClaudeArgs, stepIdentity, stepMcpConfig, type ClaudeStepInput } from './claudeArgs'
import { createClaudeStreamParser, type ClaudeStreamEvent } from './claudeStream'
import { workflowDb } from './database'
import { stepTokens } from './mcp/auth'
import { readMcpConfig } from './mcp/store'
import { isMcpRunning } from './mcp/transport'
import { getTeam, listMembers } from './teamQueries'
import {
  driveRun,
  resumeRun,
  startRun,
  type EngineConditionRecord,
  type EngineOptions,
  type EngineState,
  type EngineStepOutcome,
  type EngineStepRequest,
  type ResumeAction
} from './workflowEngine'
import * as wq from './workflowQueries'
import { findClaudeBinary, runsToStart, skillPluginFiles } from './workflowRunPlan'

const KILL_GRACE_MS = 5000
const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000

type StepOptions = Omit<EngineOptions, 'signal'>
type ResultEvent = Extract<ClaudeStreamEvent, { type: 'result' }>

interface LiveRun {
  controller: AbortController
  procs: Set<ChildProcess>
  paused: { state: EngineState; opts: StepOptions } | null
}

interface RunContext {
  run: WorkflowRun
  workflow: Workflow
  team: Team | null
  members: TeamMember[]
  binary: string
  cwd: string
  pluginDir: string | null
}

interface SpawnResult {
  ok: boolean
  output: string | null
  error: string | null
  sessionId: string | null
  costUsd: number
}

const live = new Map<number, LiveRun>()
let stopping = false
let pruneTimer: ReturnType<typeof setInterval> | null = null

export const runsDir = (): string => join(app.getPath('userData'), 'workflow-runs')
const message = (err: unknown): string => (err instanceof Error ? err.message : String(err))

function emit(event: WorkflowRunEvent): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('workflow:runEvent', event)
  }
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function claudeBinary(): string | null {
  return findClaudeBinary(homedir(), process.env.PATH ?? '', isExecutable)
}

function killGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (!child.pid) return
  try {
    process.kill(-child.pid, signal)
  } catch {
    child.kill(signal)
  }
}

function writeSkillPlugin(teamId: number | null): string | null {
  const skills = wq
    .listSkills(workflowDb())
    .filter((s) => s.team_id === null || s.team_id === teamId)
  const files = skillPluginFiles(skills)
  if (files.length === 1) return null
  const dir = join(
    app.getPath('userData'),
    'workflow-plugin',
    teamId === null ? 'global' : String(teamId)
  )
  rmSync(dir, { recursive: true, force: true })
  for (const file of files) {
    mkdirSync(dirname(join(dir, file.path)), { recursive: true })
    writeFileSync(join(dir, file.path), file.content)
  }
  return dir
}

function prepare(run: WorkflowRun): RunContext {
  const db = workflowDb()
  const workflow = wq.getWorkflow(db, run.workflow_id)
  if (!workflow) throw new Error('Workflow não encontrado.')
  const team = run.team_id != null ? (getTeam(db, run.team_id) ?? null) : null
  const members = team ? listMembers(db, team.id) : []
  const issue = validateWorkflowGraph(run.graph_snapshot, {
    teamId: team?.id ?? null,
    agentIds: wq.listAgents(db).map((a) => a.id),
    memberIds: members.map((m) => m.id)
  }).find((i) => i.level === 'erro')
  if (issue) throw new Error(`O workflow tem erro e não roda: ${issue.message}`)
  if (run.graph_snapshot.nodes.some((n) => n.type === 'membro') && !isMcpRunning()) {
    throw new Error('Workflow com nó Membro precisa do servidor MCP ligado (Configurações → MCP).')
  }
  const binary = claudeBinary()
  if (!binary) {
    throw new Error('Não achei o Claude Code: instale-o em ~/.local/bin/claude ou no PATH.')
  }
  const cwd = workflow.working_dir || team?.working_dir || homedir()
  if (!existsSync(cwd)) throw new Error(`A pasta de trabalho não existe: ${cwd}`)
  return {
    run,
    workflow,
    team,
    members,
    binary,
    cwd,
    pluginDir: writeSkillPlugin(team?.id ?? null)
  }
}

function failureText(result: ResultEvent, loginError: string | null): string {
  if (result.failure === 'login') {
    return `Erro de login no Claude Code${loginError ? `: ${loginError}` : ''}. Rode claude num terminal e faça /login.`
  }
  if (result.failure === 'budget') return 'O passo parou no teto de gasto da run.'
  return (
    result.text ||
    `O Claude Code terminou com erro (${result.terminalReason ?? result.subtype ?? 'sem detalhe'}).`
  )
}

function spawnClaude(
  ctx: RunContext,
  entry: LiveRun,
  args: string[],
  logPath: string,
  signal: AbortSignal,
  timeoutMs: number,
  onText: (text: string) => void
): Promise<SpawnResult> {
  return new Promise((resolve) => {
    const log = createWriteStream(logPath)
    const parser = createClaudeStreamParser()
    let sessionId: string | null = null
    let result: ResultEvent | null = null
    let loginError: string | null = null
    let stderr = ''
    let spawnError: Error | null = null
    let settled = false

    const child = spawn(ctx.binary, args, {
      cwd: ctx.cwd,
      env: { ...process.env, MCP_TOOL_TIMEOUT: String(timeoutMs) },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true
    })
    entry.procs.add(child)

    const handle = (events: ClaudeStreamEvent[]): void => {
      for (const ev of events) {
        if (ev.type === 'init') sessionId = ev.sessionId
        else if (ev.type === 'text') onText(ev.text)
        else if (ev.type === 'login_error') loginError = ev.message
        else if (ev.type === 'result') result = ev
      }
    }
    const kill = (): void => {
      killGroup(child, 'SIGTERM')
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) killGroup(child, 'SIGKILL')
      }, KILL_GRACE_MS).unref()
    }
    signal.addEventListener('abort', kill, { once: true })

    child.stdout?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => {
      log.write(chunk)
      handle(parser.push(chunk))
    })
    child.stderr?.setEncoding('utf8')
    child.stderr?.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000)
    })

    const finish = (code: number | null): void => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', kill)
      entry.procs.delete(child)
      handle(parser.end())
      log.end()
      const r = result as ResultEvent | null
      if (r) {
        resolve({
          ok: r.ok,
          output: r.text,
          error: r.ok ? null : failureText(r, loginError),
          sessionId: r.sessionId ?? sessionId,
          costUsd: r.costUsd
        })
        return
      }
      const failure = spawnError
        ? `Não consegui iniciar o Claude Code: ${spawnError.message}`
        : stderr.trim() || `O Claude Code saiu com código ${code ?? '?'} sem resultado.`
      resolve({ ok: false, output: null, error: failure, sessionId, costUsd: 0 })
    }
    child.on('error', (err) => {
      spawnError = err
      if (!child.pid) finish(null)
    })
    child.on('close', finish)
  })
}

async function runStep(
  ctx: RunContext,
  entry: LiveRun,
  req: EngineStepRequest
): Promise<EngineStepOutcome> {
  const db = workflowDb()
  const { run, workflow, team, members } = ctx
  const { node } = req
  const member =
    node.type === 'membro' ? (members.find((m) => m.id === node.member_id) ?? null) : null
  const agentId = member ? member.agent_id : node.agent_id
  const agent = agentId != null ? (wq.getAgent(db, agentId) ?? null) : null
  const step = wq.createRunStep(db, {
    run_id: run.id,
    node_id: node.id,
    node_type: node.type,
    member_id: member?.id ?? null,
    iteration: req.iteration,
    model: resolveModel({
      node: node.model,
      agent: agent?.model,
      workflow: workflow.default_model,
      team: team?.default_model
    }),
    session_mode: req.session.mode,
    claude_session_id: req.session.id
  })
  emit({ run_id: run.id, status: 'rodando', step_id: step.id })

  const dir = join(runsDir(), String(run.id))
  mkdirSync(dir, { recursive: true })
  const mcpConfigPath = join(dir, `${step.id}.mcp.json`)
  const timeoutMs = req.timeoutSeconds * 1000
  const token = stepTokens.issue({
    runId: run.id,
    stepId: step.id,
    memberId: member?.id ?? null,
    teamId: team?.id ?? null,
    depth: 0
  })
  const input: ClaudeStepInput = {
    prompt: req.prompt,
    mcpConfigPath,
    node,
    agent,
    member: member && {
      member,
      teamName: team?.name ?? '',
      boss: members.find((m) => m.id === member.reports_to_member_id) ?? null,
      reports: directReports(members, member.id),
      delegationBlocked: true
    },
    workflow,
    team,
    pluginDir: ctx.pluginDir,
    session: req.session,
    budget: { runRemainingUsd: req.budgetUsd }
  }

  try {
    writeFileSync(
      mcpConfigPath,
      isMcpRunning()
        ? stepMcpConfig({
            url: `http://127.0.0.1:${readMcpConfig().port}/mcp`,
            token,
            timeoutMs
          })
        : JSON.stringify({ mcpServers: {} }),
      { mode: 0o600 }
    )
    const result = await spawnClaude(
      ctx,
      entry,
      buildClaudeArgs(input),
      join(dir, `${step.id}.jsonl`),
      req.signal,
      timeoutMs,
      (text) => emit({ run_id: run.id, status: 'rodando', step_id: step.id, text })
    )
    if (stopping) return result
    const cancelled = entry.controller.signal.aborted
    const error = result.ok
      ? null
      : cancelled
        ? 'Execução cancelada.'
        : req.signal.aborted
          ? `O passo passou do tempo limite de ${Math.round(req.timeoutSeconds / 60)} min.`
          : result.error
    wq.updateRunStep(db, step.id, {
      status: result.ok ? 'ok' : cancelled ? 'cancelada' : 'falhou',
      claude_session_id: result.sessionId,
      output: result.output,
      error,
      cost_usd: result.costUsd
    })
    emit({ run_id: run.id, status: 'rodando', step_id: step.id })
    return { ...result, error, identity: stepIdentity(input) }
  } finally {
    stepTokens.revoke(token)
    rmSync(mcpConfigPath, { force: true })
  }
}

function recordCondition(runId: number, rec: EngineConditionRecord): void {
  const db = workflowDb()
  const step = wq.createRunStep(db, {
    run_id: runId,
    node_id: rec.node.id,
    node_type: 'condicao',
    iteration: rec.iteration
  })
  wq.updateRunStep(
    db,
    step.id,
    rec.branch
      ? { status: 'ok', output: rec.branch }
      : { status: 'falhou', error: 'A Condição não tem uma regra válida.' }
  )
  emit({ run_id: runId, status: 'rodando', step_id: step.id })
}

function engineOptions(ctx: RunContext, entry: LiveRun): StepOptions {
  const { run, workflow, team } = ctx
  const task =
    run.task_id != null
      ? (workflowDb()
          .prepare('SELECT name, notes_text FROM tasks WHERE id = ?')
          .get(run.task_id) as { name: string; notes_text: string } | undefined)
      : undefined
  return {
    runStep: (req) => runStep(ctx, entry, req),
    recordCondition: (rec) => recordCondition(run.id, rec),
    sessionMode: workflow.session_mode,
    stepTimeoutSeconds: workflow.step_timeout_seconds,
    budgetUsd: team && team.run_budget_usd > 0 ? team.run_budget_usd : null,
    variables: {
      entrada: run.input ?? '',
      'task.nome': task?.name ?? '',
      'task.notas': task?.notes_text ?? '',
      'time.nome': team?.name ?? ''
    },
    memberRoles: Object.fromEntries(ctx.members.map((m) => [m.id, m.role]))
  }
}

function afterChange(runId: number, status: WorkflowRunStatus, detail: string | null): void {
  emit({ run_id: runId, status })
  if ((status === 'falhou' || status === 'pausada') && Notification.isSupported()) {
    const name = wq.getRun(workflowDb(), runId)?.workflow_name ?? 'Workflow'
    new Notification({
      title: status === 'falhou' ? `${name} falhou` : `${name} pausou`,
      body: detail ?? ''
    }).show()
  }
  pump()
}

function close(runId: number, status: 'falhou' | 'cancelada', error: string | null): void {
  live.delete(runId)
  wq.updateRun(workflowDb(), runId, { status, error })
  afterChange(runId, status, error)
}

async function advance(
  runId: number,
  entry: LiveRun,
  opts: StepOptions,
  work: (opts: EngineOptions) => Promise<EngineState>
): Promise<void> {
  let state: EngineState
  try {
    state = await work({ ...opts, signal: entry.controller.signal })
  } catch (err) {
    if (!stopping) close(runId, 'falhou', message(err))
    return
  }
  if (stopping) return
  wq.updateRun(workflowDb(), runId, {
    status: state.status,
    output: state.output,
    error: state.error,
    cost_usd: state.costUsd,
    pause_reason: state.pauseReason
  })
  if (state.status === 'pausada') entry.paused = { state, opts }
  else live.delete(runId)
  afterChange(runId, state.status, state.status === 'pausada' ? state.pauseReason : state.error)
}

function execute(runId: number): void {
  const run = wq.getRun(workflowDb(), runId)
  if (run?.status !== 'fila') return
  let ctx: RunContext
  try {
    ctx = prepare(run)
  } catch (err) {
    close(runId, 'falhou', message(err))
    return
  }
  const entry: LiveRun = { controller: new AbortController(), procs: new Set(), paused: null }
  live.set(runId, entry)
  wq.updateRun(workflowDb(), runId, { status: 'rodando' })
  emit({ run_id: runId, status: 'rodando' })
  advance(runId, entry, engineOptions(ctx, entry), (opts) =>
    driveRun(startRun(run.graph_snapshot), opts)
  ).catch((err) => console.error('[workflows] falha ao encerrar a run:', err))
}

function pump(): void {
  if (stopping) return
  const runs = wq.listRuns(workflowDb(), { status: wq.ACTIVE_RUN_STATUSES })
  for (const id of runsToStart(runs)) execute(id)
}

function prune(): void {
  try {
    const db = workflowDb()
    const { run_ids } = wq.prunableRuns(db, runsDir())
    for (const id of run_ids) rmSync(join(runsDir(), String(id)), { recursive: true, force: true })
    wq.deleteRuns(db, run_ids)
  } catch (err) {
    console.error('[workflows] falha na poda das runs:', err)
  }
}

export function enqueueRun(input: CreateWorkflowRunInput): WorkflowRun {
  const run = wq.createRun(workflowDb(), input)
  emit({ run_id: run.id, status: 'fila' })
  pump()
  return wq.getRun(workflowDb(), run.id) ?? run
}

export function cancelRun(runId: number): void {
  const run = wq.getRun(workflowDb(), runId)
  if (!run) throw new Error('Execução não encontrada.')
  const entry = live.get(runId)
  if (run.status === 'rodando' && entry && !entry.paused) {
    entry.controller.abort()
    return
  }
  if (wq.ACTIVE_RUN_STATUSES.includes(run.status)) close(runId, 'cancelada', null)
}

export function resumeLoop(runId: number, action: ResumeAction): void {
  const entry = live.get(runId)
  if (!entry?.paused) throw new Error('A execução não está pausada.')
  const { state, opts } = entry.paused
  entry.paused = null
  entry.controller = new AbortController()
  wq.updateRun(workflowDb(), runId, { status: 'rodando' })
  emit({ run_id: runId, status: 'rodando' })
  advance(runId, entry, opts, (o) => resumeRun(state, action, o)).catch((err) =>
    console.error('[workflows] falha ao encerrar a run:', err)
  )
}

/** O estado do motor de uma run pausada vive só na memória: depois de reiniciar, ela falha. */
export function initWorkflowRunner(): void {
  wq.closeRuns(
    workflowDb(),
    ['rodando', 'pausada'],
    'falhou',
    'O app fechou com a execução em andamento.'
  )
  prune()
  pruneTimer = setInterval(prune, PRUNE_INTERVAL_MS)
  pump()
}

export function shutdownWorkflowRunner(): void {
  stopping = true
  if (pruneTimer) clearInterval(pruneTimer)
  for (const entry of live.values()) {
    for (const child of entry.procs) killGroup(child, 'SIGKILL')
  }
  live.clear()
  try {
    wq.closeRuns(workflowDb(), wq.ACTIVE_RUN_STATUSES, 'cancelada', null)
  } catch (err) {
    console.error('[workflows] falha ao cancelar as runs na saída:', err)
  }
}

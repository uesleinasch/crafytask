import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import electronPath from 'electron'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { callTool } from './mcp.mjs'

const ROOT = resolve(__dirname, '..')
const WAIT_MS = 20_000

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const dir = mkdtempSync(join(tmpdir(), 'pamis-e2e-'))
const home = join(dir, 'home')
const userData = join(dir, 'user-data')
const token = randomBytes(16).toString('hex')
let port = 0
let app: ChildProcess | null = null
let appLog = ''

const mcp = (name: string, args: Json): Promise<Json> =>
  callTool(`http://127.0.0.1:${port}/mcp`, `Bearer ${token}`, name, args)

async function until<T>(
  what: string,
  probe: () => Promise<T | null | undefined | false>
): Promise<T> {
  const deadline = Date.now() + WAIT_MS
  let last: unknown = null
  while (Date.now() < deadline) {
    try {
      const value = await probe()
      if (value) return value
    } catch (error) {
      last = error
    }
    await sleep(150)
  }
  throw new Error(`Tempo esgotado esperando ${what}. ${last ?? ''}`)
}

function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer()
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      server.close(() => done(typeof address === 'object' && address ? address.port : 0))
    })
  })
}

async function startApp(): Promise<void> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    XDG_CACHE_HOME: join(home, '.cache'),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    TICKTASK_USER_DATA: userData,
    ELECTRON_DISABLE_SANDBOX: '1',
    // Sem o D-Bus da sessão: nada de notificação nem ícone na bandeja de quem roda o teste.
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/nonexistent'
  }
  // Fora do GNOME Wayland o app não mexe nos atalhos do sistema (gsettings).
  delete env.XDG_SESSION_TYPE
  delete env.XDG_CURRENT_DESKTOP
  delete env.ELECTRON_RUN_AS_NODE
  app = spawn(electronPath as unknown as string, [ROOT, '--hidden', '--no-sandbox'], {
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const keep = (chunk: Buffer): void => {
    appLog = (appLog + chunk.toString()).slice(-20_000)
  }
  app.stdout?.on('data', keep)
  app.stderr?.on('data', keep)
  await until('o MCP do app', () => mcp('list_workflows', {}))
}

async function stopApp(): Promise<void> {
  const proc = app
  app = null
  if (!proc || proc.exitCode !== null || proc.signalCode !== null) return
  const exited = new Promise((done) => proc.once('exit', done))
  proc.kill('SIGTERM')
  const force = setTimeout(() => proc.kill('SIGKILL'), 10_000)
  await exited
  clearTimeout(force)
}

async function restartApp(): Promise<void> {
  await stopApp()
  await startApp()
}

const getRun = (id: number): Promise<Json> => mcp('workflow_runs', { action: 'get', run_id: id })

const waitRun = (id: number, status: string): Promise<Json> =>
  until(`a execução #${id} em ${status}`, async () => {
    const run = await getRun(id)
    return run.status === status && run
  })

const question = (runId: number): Promise<Json> =>
  until(`a pergunta da execução #${runId}`, async () => {
    const { items } = await mcp('feed', { action: 'list', state: 'aguardando' })
    return (items as Json[]).find((item) => item.run_id === runId)
  })

const answer = (id: number, reply: string): Promise<Json> =>
  mcp('feed', { action: 'answer', id, answer: reply })

const stepOf = (run: Json, nodeId: string): Json =>
  (run.steps as Json[]).find((step) => step.node_id === nodeId) as Json

async function subRunOf(workflowId: number, runId: number): Promise<Json> {
  return until(`a sub-execução da execução #${runId}`, async () => {
    const { runs } = await mcp('workflow_runs', { action: 'list', workflow_id: workflowId })
    const parentStep = stepOf(await getRun(runId), 'membro')
    return (runs as Json[]).find((run) => parentStep && run.parent_step_id === parentStep.id)
  })
}

const at = (x: number): Json => ({ x, y: 0 })
const edge = (source: string, target: string, output?: string): Json => ({
  id: `${source}-${target}-${output ?? ''}`,
  source,
  target,
  ...(output ? { output } : {})
})

let topId = 0
let subId = 0
let parentId = 0

beforeAll(async () => {
  port = await freePort()
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  mkdirSync(userData, { recursive: true })
  writeFileSync(
    join(userData, 'mcp-config.json'),
    JSON.stringify({ enabled: true, port, token, bulkThreshold: 5 })
  )
  // O runner acha o Claude Code em ~/.local/bin antes do PATH; com o HOME isolado, é o falso.
  const fake = join(home, '.local', 'bin', 'claude')
  writeFileSync(
    fake,
    `#!/bin/sh\nexec "${process.execPath}" "${join(__dirname, 'fake-claude.mjs')}" "$@"\n`
  )
  chmodSync(fake, 0o755)

  await startApp()

  const top = await mcp('write_workflow', {
    name: 'E2E pergunta de topo',
    graph: {
      nodes: [
        { id: 'inicio', type: 'inicio', position: at(0) },
        { id: 'p1', type: 'pergunta', position: at(280), prompt: 'Seguir?', ask: 'confirmar' },
        { id: 'p2', type: 'pergunta', position: at(560), prompt: 'Qual o nome?', ask: 'texto' },
        {
          id: 'eco',
          type: 'instrucao',
          position: at(840),
          prompt: 'Resposta: {{anterior}} / {{no.p1.saida}}'
        },
        { id: 'fim', type: 'fim', position: at(1120) }
      ],
      edges: [
        edge('inicio', 'p1'),
        edge('p1', 'p2', 'sim'),
        edge('p1', 'fim', 'nao'),
        edge('p2', 'eco'),
        edge('eco', 'fim')
      ]
    }
  })
  topId = top.workflow.id

  const sub = await mcp('write_workflow', {
    name: 'E2E sub-execução',
    graph: {
      nodes: [
        { id: 'inicio', type: 'inicio', position: at(0) },
        {
          id: 'q',
          type: 'pergunta',
          position: at(280),
          prompt: 'Liberar a sub?',
          ask: 'confirmar'
        },
        { id: 'work', type: 'instrucao', position: at(560), prompt: 'sub {{entrada}}' },
        { id: 'fim', type: 'fim', position: at(840) }
      ],
      edges: [
        edge('inicio', 'q'),
        edge('q', 'work', 'sim'),
        edge('q', 'fim', 'nao'),
        edge('work', 'fim')
      ]
    }
  })
  subId = sub.workflow.id

  const agent = await mcp('manage_agents', {
    kind: 'agent',
    action: 'create',
    fields: { name: 'Agente E2E', instructions: 'Faça o que o prompt pede.' }
  })
  const team = await mcp('manage_teams', {
    entity: 'team',
    action: 'create',
    fields: { name: 'Time E2E' }
  })
  const { member } = await mcp('manage_teams', {
    entity: 'member',
    action: 'create',
    team_id: team.id,
    fields: {
      role: 'Executor',
      responsibility: 'Roda a sub.',
      agent_id: agent.id,
      workflow_ids: [subId]
    }
  })
  const parent = await mcp('write_workflow', {
    name: 'E2E pai',
    team_id: team.id,
    graph: {
      nodes: [
        { id: 'inicio', type: 'inicio', position: at(0) },
        {
          id: 'membro',
          type: 'membro',
          position: at(280),
          member_id: member.id,
          prompt: `RODAR_WORKFLOW ${subId} {{entrada}}`
        },
        { id: 'fim', type: 'fim', position: at(560) }
      ],
      edges: [edge('inicio', 'membro'), edge('membro', 'fim')]
    }
  })
  parentId = parent.workflow.id
})

afterEach((ctx) => {
  if (ctx.task.result?.state === 'fail') console.error(`Log do app:\n${appLog}`)
})

afterAll(async () => {
  await stopApp()
  rmSync(dir, { recursive: true, force: true })
})

describe('Pergunta de ponta a ponta', () => {
  it('a run de topo para em aguardando e segue com as respostas do Feed', async () => {
    const { run_id } = await mcp('run_workflow', { workflow_id: topId })
    await waitRun(run_id, 'aguardando')

    const confirm = await question(run_id)
    expect(confirm.kind).toBe('confirmar')
    await answer(confirm.id, 'sim')

    const text = await question(run_id)
    expect(text.kind).toBe('texto')
    await answer(text.id, 'Maria')

    const run = await waitRun(run_id, 'ok')
    expect(stepOf(run, 'p1').output).toBe('Sim')
    expect(stepOf(run, 'p2').output).toBe('Maria')
    expect(run.output).toBe('ECO: Resposta: Maria / Sim')
  })

  it('a sub-execução de um membro espera a resposta e devolve o resultado ao run_workflow', async () => {
    const { run_id } = await mcp('run_workflow', { workflow_id: parentId, input: 'rapido' })
    await waitRun(run_id, 'aguardando')
    const sub = await subRunOf(subId, run_id)
    expect(sub.status).toBe('aguardando')
    expect(stepOf(await getRun(run_id), 'membro').status).toBe('aguardando')

    await answer((await question(sub.id)).id, 'sim')

    const run = await waitRun(run_id, 'ok')
    expect(run.output).toBe('SUB ok: ECO: sub rapido')
    expect((await getRun(sub.id)).status).toBe('ok')
  })

  it('a run de topo continua aguardando com o app fechado e segue com a resposta', async () => {
    const { run_id } = await mcp('run_workflow', { workflow_id: topId })
    const confirm = await question(run_id)

    await restartApp()

    expect((await getRun(run_id)).status).toBe('aguardando')
    await answer(confirm.id, 'nao')
    const run = await waitRun(run_id, 'ok')
    expect(stepOf(run, 'p1').output).toBe('Não')
  })

  it('a sub-execução aguardando sobrevive ao app fechado e a run pai retoma', async () => {
    const { run_id } = await mcp('run_workflow', { workflow_id: parentId, input: 'rapido' })
    await waitRun(run_id, 'aguardando')
    const sub = await subRunOf(subId, run_id)
    const ask = await question(sub.id)

    await restartApp()

    expect((await getRun(run_id)).status).toBe('aguardando')
    expect((await getRun(sub.id)).status).toBe('aguardando')
    await answer(ask.id, 'sim')

    await waitRun(sub.id, 'ok')
    const run = await waitRun(run_id, 'ok')
    expect(run.output).toMatch(/^RETOMADA: /)
    expect(run.output).toContain(`A execução #${sub.id} terminou como ok.`)
    expect(run.output).toContain('ECO: sub rapido')
  })

  it('a sub-execução que fica rodando ao fechar o app é entregue à run pai na abertura', async () => {
    const { run_id } = await mcp('run_workflow', { workflow_id: parentId, input: 'DORMIR' })
    await waitRun(run_id, 'aguardando')
    const sub = await subRunOf(subId, run_id)
    await answer((await question(sub.id)).id, 'sim')
    await until('o passo da sub-execução rodando', async () => {
      return stepOf(await getRun(sub.id), 'work')?.status === 'rodando'
    })

    await restartApp()

    const run = await waitRun(run_id, 'ok')
    const ended = await getRun(sub.id)
    expect(['cancelada', 'falhou']).toContain(ended.status)
    expect(run.output).toMatch(/^RETOMADA: /)
    expect(run.output).toContain(`A execução #${sub.id} terminou como ${ended.status}.`)
  })
})

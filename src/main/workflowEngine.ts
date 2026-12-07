import { runInNewContext } from 'node:vm'
import type {
  WorkflowBranch,
  WorkflowCondition,
  WorkflowEndResult,
  WorkflowGraph,
  WorkflowNode,
  WorkflowRunStatus,
  WorkflowSessionMode,
  WorkflowStepSessionMode
} from '@shared/types'
import {
  findLoopExit,
  nextStep,
  resolveSessionMode,
  substituteVariables,
  type StepResult
} from '@shared/workflowGraph'

export const CONDITION_MODEL = 'haiku'
const REGEX_TIMEOUT_MS = 200

export type EngineStatus = Exclude<WorkflowRunStatus, 'fila'>

export interface EngineStepRequest {
  kind: 'passo' | 'condicao'
  node: WorkflowNode
  iteration: number
  prompt: string
  session: { mode: WorkflowStepSessionMode; id: string | null; previousIdentity: string | null }
  budgetUsd: number | null
  runCostUsd: number
  memberSessions: Record<number, MemberSession>
  timeoutSeconds: number
  signal: AbortSignal
  /** Para o relógio do tempo limite até chamar a função devolvida (o passo espera um filho). */
  hold: () => () => void
}

export interface MemberSession {
  id: string
  identity: string | null
}

export interface EngineStepOutcome {
  ok: boolean
  output?: string | null
  error?: string | null
  sessionId?: string | null
  identity?: string | null
  /** Custo da árvore: o passo mais os filhos da delegação. */
  costUsd?: number
  /** Sessões dos membros que trabalharam por delegação dentro do passo. */
  memberSessions?: Record<number, MemberSession>
}

export interface EngineConditionRecord {
  node: WorkflowNode
  iteration: number
  branch: WorkflowBranch | null
}

export interface EngineOptions {
  // Deve encerrar o processo e resolver quando `signal` abortar (tempo limite ou cancelamento).
  runStep: (req: EngineStepRequest) => Promise<EngineStepOutcome>
  recordCondition?: (rec: EngineConditionRecord) => void
  sessionMode: WorkflowSessionMode
  stepTimeoutSeconds: number
  budgetUsd?: number | null
  variables?: Record<string, string>
  memberRoles?: Record<number, string>
  signal?: AbortSignal
}

export type ResumeAction =
  | { type: 'continuar'; loops: number }
  | { type: 'sair' }
  | { type: 'encerrar' }

export interface EngineState {
  graph: WorkflowGraph
  status: EngineStatus
  at: { node_id: string; step: StepResult }
  loops: Record<string, number>
  visits: Record<string, number>
  outputs: Record<string, string>
  last: { ok: boolean; output: string } | null
  sessions: {
    last: string | null
    members: Record<number, string>
    identities: Record<string, string>
  }
  costUsd: number
  output: string | null
  error: string | null
  pause: { edge_id: string } | null
  pauseReason: string | null
}

export function startRun(graph: WorkflowGraph): EngineState {
  const start = graph.nodes.find((n) => n.type === 'inicio')
  const state: EngineState = {
    graph,
    status: 'rodando',
    at: { node_id: start?.id ?? '', step: { ok: true } },
    loops: {},
    visits: {},
    outputs: {},
    last: null,
    sessions: { last: null, members: {}, identities: {} },
    costUsd: 0,
    output: null,
    error: null,
    pause: null,
    pauseReason: null
  }
  return start ? state : finish(state, 'falhou', 'O workflow não tem Início.')
}

export async function driveRun(state: EngineState, opts: EngineOptions): Promise<EngineState> {
  let s = state
  while (s.status === 'rodando') {
    if (opts.signal?.aborted) return finish(s, 'cancelada')
    const next = nextStep(s.graph, s.at.node_id, s.at.step, s.loops)
    if (next.kind === 'fim') s = finish(s, next.result)
    else if (next.kind === 'pausa') s = pause(s, next.edge_id)
    else s = await runNode({ ...s, loops: next.loops }, next.node_id, opts)
  }
  return s
}

export async function resumeRun(
  state: EngineState,
  action: ResumeAction,
  opts: EngineOptions
): Promise<EngineState> {
  if (state.status !== 'pausada' || !state.pause) return state
  const edgeId = state.pause.edge_id
  const base: EngineState = { ...state, status: 'rodando', pause: null, pauseReason: null }
  if (action.type === 'encerrar') return finish(base, 'cancelada')
  if (action.type === 'continuar') {
    const more = Number.isInteger(action.loops) && action.loops > 0 ? action.loops : 1
    const edges = base.graph.edges.map((e) =>
      e.id === edgeId ? { ...e, max_loops: (e.max_loops ?? 0) + more } : e
    )
    return driveRun({ ...base, graph: { ...base.graph, edges } }, opts)
  }
  const exit = findLoopExit(base.graph, edgeId)
  if (!exit) return finish(base, 'falhou', 'O laço não tem saída.')
  return driveRun(
    { ...base, at: { node_id: exit.node_id, step: { ok: true, branch: exit.branch } } },
    opts
  )
}

export function evaluateRule(
  condition: WorkflowCondition | undefined,
  previous: { ok: boolean; output: string }
): WorkflowBranch | null {
  if (condition?.type !== 'regra') return null
  const yes = (v: boolean): WorkflowBranch => (v ? 'sim' : 'nao')
  const value = condition.value ?? ''
  switch (condition.rule) {
    case 'deu_certo':
      return yes(previous.ok)
    case 'falhou':
      return yes(!previous.ok)
    case 'contem':
      return value.trim() ? yes(previous.output.toLowerCase().includes(value.toLowerCase())) : null
    case 'regex':
      if (!value) return null
      try {
        const matched: unknown = runInNewContext(
          'new RegExp(pattern).test(text)',
          { pattern: value, text: previous.output },
          { timeout: REGEX_TIMEOUT_MS }
        )
        return yes(matched === true)
      } catch {
        return null
      }
    default:
      return null
  }
}

export function parseConditionAnswer(text: string): WorkflowBranch | null {
  const answer = text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/^["'`*]+|["'`*.!]+$/g, '')
  return answer === 'sim' || answer === 'nao' ? answer : null
}

function finish(
  s: EngineState,
  status: WorkflowEndResult | 'cancelada',
  error?: string
): EngineState {
  const failure =
    status === 'falhou'
      ? (error ?? s.error ?? 'A execução terminou num Fim marcado como falha.')
      : null
  return { ...s, status, output: s.last?.output ?? null, error: failure }
}

function pause(s: EngineState, edgeId: string): EngineState {
  const limit = s.graph.edges.find((e) => e.id === edgeId)?.max_loops ?? 0
  return {
    ...s,
    status: 'pausada',
    pause: { edge_id: edgeId },
    pauseReason: `O laço chegou ao limite de ${limit} ${limit === 1 ? 'volta' : 'voltas'}.`
  }
}

function previous(s: EngineState, opts: EngineOptions): { ok: boolean; output: string } {
  return s.last ?? { ok: true, output: opts.variables?.entrada ?? '' }
}

function fill(text: string, s: EngineState, node: WorkflowNode, opts: EngineOptions): string {
  const values: Record<string, string> = { ...opts.variables, anterior: previous(s, opts).output }
  for (const [id, out] of Object.entries(s.outputs)) values[`no.${id}.saida`] = out
  const role = node.member_id != null ? opts.memberRoles?.[node.member_id] : undefined
  if (role !== undefined) values['membro.cargo'] = role
  return substituteVariables(text, values)
}

function remainingBudget(s: EngineState, opts: EngineOptions): number | null {
  return opts.budgetUsd == null ? null : opts.budgetUsd - s.costUsd
}

async function runNode(s: EngineState, nodeId: string, opts: EngineOptions): Promise<EngineState> {
  const node = s.graph.nodes.find((n) => n.id === nodeId)
  if (!node) return finish(s, 'falhou', 'A ligação aponta para um nó que não existe.')
  const iteration = s.visits[nodeId] ?? 0
  s = { ...s, visits: { ...s.visits, [nodeId]: iteration + 1 } }

  if (node.type === 'condicao' && node.condition?.type !== 'ia') {
    const branch = evaluateRule(node.condition, previous(s, opts))
    opts.recordCondition?.({ node, iteration, branch })
    return {
      ...s,
      at: { node_id: nodeId, step: { ok: branch !== null, branch: branch ?? undefined } },
      error: branch ? s.error : 'A Condição não tem uma regra válida.'
    }
  }

  const budget = remainingBudget(s, opts)
  if (budget !== null && budget <= 0) {
    return finish(s, 'falhou', 'O teto de gasto da run acabou.')
  }

  if (node.type === 'condicao' && node.condition?.type === 'ia') {
    const prompt = [
      'Responda só com "sim" ou "nao", sem mais nada.',
      `Critério: ${fill(node.condition.criterion, s, node, opts)}`,
      'Saída do passo anterior:',
      previous(s, opts).output
    ].join('\n')
    const outcome = await callStep(opts, {
      kind: 'condicao',
      node: { ...node, model: node.model?.trim() || CONDITION_MODEL },
      iteration,
      prompt,
      session: { mode: 'nova', id: null, previousIdentity: null },
      budgetUsd: budget,
      runCostUsd: s.costUsd,
      memberSessions: memberSessions(s)
    })
    s = { ...s, costUsd: s.costUsd + (outcome.costUsd ?? 0) }
    if (opts.signal?.aborted) return finish(s, 'cancelada')
    const answer = outcome.output ?? ''
    const branch = outcome.ok ? parseConditionAnswer(answer) : null
    return {
      ...s,
      outputs: { ...s.outputs, [nodeId]: answer },
      at: { node_id: nodeId, step: { ok: branch !== null, branch: branch ?? undefined } },
      error: branch
        ? s.error
        : outcome.ok
          ? `A Condição por IA respondeu "${answer.trim().slice(0, 80)}"; esperava sim ou nao.`
          : (outcome.error ?? 'A Condição por IA falhou.')
    }
  }

  const session = sessionFor(s, node, opts.sessionMode)
  const outcome = await callStep(opts, {
    kind: 'passo',
    node,
    iteration,
    prompt: fill(node.prompt ?? '', s, node, opts),
    session,
    budgetUsd: budget,
    runCostUsd: s.costUsd,
    memberSessions: memberSessions(s)
  })
  s = { ...s, costUsd: s.costUsd + (outcome.costUsd ?? 0) }
  if (opts.signal?.aborted) return finish(s, 'cancelada')
  const output = outcome.output ?? outcome.error ?? ''
  return {
    ...s,
    sessions: withMemberSessions(nextSessions(s.sessions, node, outcome), outcome.memberSessions),
    outputs: { ...s.outputs, [nodeId]: output },
    last: { ok: outcome.ok, output },
    at: { node_id: nodeId, step: { ok: outcome.ok } },
    error: outcome.ok ? null : (outcome.error ?? 'O passo falhou.')
  }
}

function sessionFor(
  s: EngineState,
  node: WorkflowNode,
  mode: WorkflowSessionMode
): EngineStepRequest['session'] {
  const wanted = resolveSessionMode(node, mode)
  const source =
    node.type === 'membro'
      ? node.member_id != null
        ? s.sessions.members[node.member_id]
        : undefined
      : s.sessions.last
  const id = wanted === 'nova' ? null : (source ?? null)
  return {
    mode: id ? wanted : 'nova',
    id,
    previousIdentity: id ? (s.sessions.identities[id] ?? null) : null
  }
}

function nextSessions(
  sessions: EngineState['sessions'],
  node: WorkflowNode,
  outcome: EngineStepOutcome
): EngineState['sessions'] {
  const id = outcome.sessionId
  if (!id) return sessions
  return {
    last: id,
    members:
      node.type === 'membro' && node.member_id != null
        ? { ...sessions.members, [node.member_id]: id }
        : sessions.members,
    identities: outcome.identity
      ? { ...sessions.identities, [id]: outcome.identity }
      : sessions.identities
  }
}

function memberSessions(s: EngineState): Record<number, MemberSession> {
  return Object.fromEntries(
    Object.entries(s.sessions.members).map(([member, id]) => [
      member,
      { id, identity: s.sessions.identities[id] ?? null }
    ])
  )
}

function withMemberSessions(
  sessions: EngineState['sessions'],
  updates: Record<number, MemberSession> | undefined
): EngineState['sessions'] {
  if (!updates) return sessions
  const members = { ...sessions.members }
  const identities = { ...sessions.identities }
  for (const [member, session] of Object.entries(updates)) {
    members[Number(member)] = session.id
    if (session.identity) identities[session.id] = session.identity
  }
  return { ...sessions, members, identities }
}

export interface StepClock {
  hold: () => () => void
  stop: () => void
}

/** Tempo limite que pode ser parado enquanto o passo espera um filho. */
export function createStepClock(ms: number, onExpire: () => void): StepClock {
  let left = ms
  let started = Date.now()
  let holds = 0
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | null = setTimeout(onExpire, ms)
  return {
    hold() {
      if (holds++ === 0 && timer) {
        clearTimeout(timer)
        timer = null
        left -= Date.now() - started
      }
      let released = false
      return () => {
        if (released) return
        released = true
        if (--holds === 0 && !stopped) {
          started = Date.now()
          timer = setTimeout(onExpire, Math.max(0, left))
        }
      }
    },
    stop() {
      stopped = true
      if (timer) clearTimeout(timer)
      timer = null
    }
  }
}

async function callStep(
  opts: EngineOptions,
  req: Omit<EngineStepRequest, 'signal' | 'timeoutSeconds' | 'hold'>
): Promise<EngineStepOutcome> {
  const ctrl = new AbortController()
  let timedOut = false
  const clock = createStepClock(opts.stepTimeoutSeconds * 1000, () => {
    timedOut = true
    ctrl.abort()
  })
  const cancel = (): void => ctrl.abort()
  opts.signal?.addEventListener('abort', cancel, { once: true })
  let outcome: EngineStepOutcome
  try {
    outcome = await opts.runStep({
      ...req,
      timeoutSeconds: opts.stepTimeoutSeconds,
      signal: ctrl.signal,
      hold: clock.hold
    })
  } catch (err) {
    outcome = { ok: false, error: err instanceof Error ? err.message : String(err) }
  } finally {
    clock.stop()
    opts.signal?.removeEventListener('abort', cancel)
  }
  if (!timedOut) return outcome
  const minutes = Math.round(opts.stepTimeoutSeconds / 60)
  return { ...outcome, ok: false, error: `O passo passou do tempo limite de ${minutes} min.` }
}

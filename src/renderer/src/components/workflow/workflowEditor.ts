import type {
  Agent,
  Team,
  TeamMember,
  Workflow,
  WorkflowCondition,
  WorkflowEdge,
  WorkflowGraph,
  WorkflowNode,
  WorkflowNodeType,
  WorkflowSessionMode
} from '@shared/types'
import {
  DEFAULT_MAX_LOOPS,
  canConnect,
  resolveSessionMode,
  type Connection,
  type ResolvedSession,
  type WorkflowGraphContext
} from '@shared/workflowGraph'

export const GRID = 16

export const PALETTE_DRAG_TYPE = 'application/x-crafytask-wf'

export type AddableNodeType = Exclude<WorkflowNodeType, 'inicio'>

export type PaletteItem =
  | { kind: 'node'; type: AddableNodeType }
  | { kind: 'agent'; id: number }
  | { kind: 'member'; id: number }
  | { kind: 'skill'; id: number }

export type Selection = { kind: 'node'; id: string } | { kind: 'edge'; id: string } | null

export const NODE_LABELS: Record<WorkflowNodeType, string> = {
  inicio: 'Início',
  membro: 'Membro',
  agente: 'Agente',
  instrucao: 'Instrução',
  condicao: 'Condição',
  fim: 'Fim'
}

export const NODE_HINTS: Record<AddableNodeType, string> = {
  agente: 'Roda um agente com um prompt, sem cargo; não delega',
  membro: 'Chama um membro do time: o agente dele, com cargo e chefe; pode delegar',
  instrucao: 'Claude Code sem agente: use uma skill, um subagente ou uma ferramenta',
  condicao: 'Escolhe Sim ou Não pela saída anterior',
  fim: 'Encerra a execução como ok ou falhou'
}

const STEPS: WorkflowNodeType[] = ['membro', 'agente', 'instrucao']
export const isStep = (node: WorkflowNode): boolean => STEPS.includes(node.type)

export const nodeTitle = (node: WorkflowNode): string =>
  node.title?.trim() || NODE_LABELS[node.type]

const snap = (v: number): number => Math.round(v / GRID) * GRID

function nextId(used: readonly string[], prefix: string): string {
  let i = used.length + 1
  while (used.includes(`${prefix}${i}`)) i += 1
  return `${prefix}${i}`
}

export function createNode(
  graph: WorkflowGraph,
  item: Exclude<PaletteItem, { kind: 'skill' }>,
  at: { x: number; y: number },
  name?: string
): WorkflowNode {
  const base = {
    id: nextId(
      graph.nodes.map((n) => n.id),
      'n'
    ),
    position: { x: snap(at.x), y: snap(at.y) }
  }
  if (item.kind === 'agent')
    return { ...base, type: 'agente', title: name, agent_id: item.id, prompt: '' }
  if (item.kind === 'member')
    return { ...base, type: 'membro', title: name, member_id: item.id, prompt: '' }
  switch (item.type) {
    case 'agente':
      return { ...base, type: 'agente', agent_id: null, prompt: '' }
    case 'membro':
      return { ...base, type: 'membro', member_id: null, prompt: '' }
    case 'instrucao':
      return { ...base, type: 'instrucao', prompt: '' }
    case 'condicao':
      return { ...base, type: 'condicao', condition: { type: 'regra', rule: 'deu_certo' } }
    case 'fim':
      return { ...base, type: 'fim', result: 'ok' }
  }
}

export type ConnectResult = { graph: WorkflowGraph; loop: boolean } | { error: string }

export function connect(graph: WorkflowGraph, conn: Connection): ConnectResult {
  const check = canConnect(graph, conn)
  if (!check.ok) return { error: check.reason }
  const edge: WorkflowEdge = {
    id: nextId(
      graph.edges.map((e) => e.id),
      'e'
    ),
    source: conn.source,
    target: conn.target,
    ...(conn.output ? { output: conn.output } : {}),
    ...(check.loop ? { max_loops: DEFAULT_MAX_LOOPS } : {})
  }
  const edges = graph.edges.filter((e) => e.id !== check.replaces)
  return { graph: { ...graph, edges: [...edges, edge] }, loop: check.loop }
}

export function removeSelection(graph: WorkflowGraph, selection: Selection): WorkflowGraph {
  if (!selection) return graph
  if (selection.kind === 'edge')
    return { ...graph, edges: graph.edges.filter((e) => e.id !== selection.id) }
  const node = graph.nodes.find((n) => n.id === selection.id)
  if (!node || node.type === 'inicio') return graph
  return {
    nodes: graph.nodes.filter((n) => n.id !== node.id),
    edges: graph.edges.filter((e) => e.source !== node.id && e.target !== node.id)
  }
}

export function updateNode(
  graph: WorkflowGraph,
  id: string,
  patch: Partial<WorkflowNode>
): WorkflowGraph {
  return { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }
}

export function addSkill(
  graph: WorkflowGraph,
  nodeId: string,
  skillId: number,
  agents: readonly Agent[]
): WorkflowGraph | null {
  const node = graph.nodes.find((n) => n.id === nodeId)
  if (node?.type !== 'agente') return null
  const agent = agents.find((a) => a.id === node.agent_id)
  const extras = node.skill_ids ?? []
  if (extras.includes(skillId) || agent?.skill_ids.includes(skillId)) return null
  return updateNode(graph, nodeId, { skill_ids: [...extras, skillId] })
}

function previousStep(graph: WorkflowGraph, id: string): WorkflowNode | null {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const seen = new Set<string>([id])
  let frontier = [id]
  while (frontier.length > 0) {
    const sources = graph.edges
      .filter((e) => e.max_loops === undefined && frontier.includes(e.target))
      .map((e) => e.source)
      .filter((s) => !seen.has(s))
    sources.forEach((s) => seen.add(s))
    const step = sources.map((s) => byId.get(s)).find((n) => n && isStep(n))
    if (step) return step
    frontier = sources
  }
  return null
}

export interface StepSession {
  mode: ResolvedSession
  opens: boolean
  inherited: boolean
  owner: WorkflowNode | null
  agentNote: boolean
}

export function stepSessions(
  graph: WorkflowGraph,
  workflowMode: WorkflowSessionMode
): Map<string, StepSession> {
  const sessions = new Map<string, StepSession>()
  const ordered = graph.nodes
    .filter((n) => isStep(n) && n.type !== 'membro')
    .sort((a, b) => a.position.x - b.position.x)
  for (const node of ordered) {
    const prev = previousStep(graph, node.id)
    const mode = resolveSessionMode(node, workflowMode)
    const owner = prev && mode !== 'nova' ? (sessions.get(prev.id)?.owner ?? prev) : null
    sessions.set(node.id, {
      mode: prev ? mode : 'nova',
      opens: !prev,
      inherited: !node.session || node.session === 'padrao',
      owner,
      agentNote:
        node.type === 'agente' &&
        owner?.type === 'agente' &&
        owner.id !== node.id &&
        owner.agent_id !== node.agent_id
    })
  }
  return sessions
}

export interface ModelSource {
  model: string
  from: string
}

export function effectiveModel(
  node: WorkflowNode,
  levels: { agent?: string | null; workflow?: string | null; team?: string | null },
  withNode = true
): ModelSource {
  const chain: [string | null | undefined, string][] = [
    [withNode ? node.model : null, 'do nó'],
    [levels.agent, 'do agente'],
    [levels.workflow, 'do workflow'],
    [levels.team, 'do time']
  ]
  const found = chain.find(([m]) => m?.trim())
  return found
    ? { model: (found[0] as string).trim(), from: found[1] }
    : { model: 'padrão', from: 'do Claude Code' }
}

const RULE_TEXT = {
  deu_certo: 'O passo anterior deu certo',
  falhou: 'O passo anterior falhou',
  contem: 'A saída contém o texto',
  regex: 'A saída casa com a regex'
} as const

export const CONDITION_RULES = Object.entries(RULE_TEXT).map(([value, label]) => ({
  value: value as keyof typeof RULE_TEXT,
  label
}))

export function conditionText(c: WorkflowCondition | undefined): string {
  if (!c) return 'Sem regra'
  if (c.type === 'ia') return `Por IA: ${c.criterion.trim() || 'sem critério'}`
  if (c.rule === 'contem') return `Saída contém “${c.value || '…'}”`
  if (c.rule === 'regex') return `Saída casa com /${c.value || '…'}/`
  return c.rule ? RULE_TEXT[c.rule] : 'Sem regra'
}

export function graphContext(
  workflow: Pick<Workflow, 'team_id'>,
  agents: readonly Agent[],
  members: readonly TeamMember[]
): WorkflowGraphContext {
  return {
    teamId: workflow.team_id,
    agentIds: agents.map((a) => a.id),
    memberIds: members.filter((m) => m.team_id === workflow.team_id).map((m) => m.id)
  }
}

export const visibleTo = (item: { team_id: number | null }, teamId: number | null): boolean =>
  item.team_id === null || item.team_id === teamId

export const teamOf = (teams: readonly Team[], id: number | null): Team | null =>
  teams.find((t) => t.id === id) ?? null

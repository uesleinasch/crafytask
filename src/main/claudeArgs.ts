import type {
  Agent,
  Team,
  TeamMember,
  Workflow,
  WorkflowNode,
  WorkflowStepSessionMode
} from '@shared/types'
import { effectiveRunSettings, FULL_ACCESS, resolveModel } from '@shared/workflowGraph'
import { memberIdentity } from '@shared/teamTree'

export { FULL_ACCESS, memberIdentity }

export const MCP_SERVER_NAME = 'pamis'
export const MCP_SERVER_TOOLS = `mcp__${MCP_SERVER_NAME}`
const LEGACY_TOOL_PREFIX = /^mcp__(crafytask|ticktask)(?=__|$)/

export const currentMcpTool = (tool: string): string =>
  tool.replace(LEGACY_TOOL_PREFIX, MCP_SERVER_TOOLS)
export const DELEGATE_TOOL = `${MCP_SERVER_TOOLS}__delegate_to_member`

export interface MemberContext {
  member: TeamMember
  teamName: string
  boss: TeamMember | null
  reports: TeamMember[]
  delegationBlocked?: boolean
}

export interface StepSession {
  mode: WorkflowStepSessionMode
  id: string | null
  previousIdentity?: string | null
}

/** MAX_ARG_STRLEN do Linux (32 páginas, com o NUL final): argumento maior falha com E2BIG. */
export const MAX_ARG_BYTES = 32 * 4096 - 1

export interface ClaudeStepInput {
  mcpConfigPath: string
  agentsFile?: string | null
  node?: WorkflowNode | null
  agent?: Agent | null
  member?: MemberContext | null
  workflow?: Pick<Workflow, 'default_model' | 'permission_mode'> | null
  team?: Pick<Team, 'default_model' | 'permission_mode'> | null
  pluginDir?: string | null
  session?: StepSession | null
  budget?: { stepUsd?: number | null; runRemainingUsd?: number | null }
}

export function canDelegate(input: ClaudeStepInput): boolean {
  const ctx = input.member
  if (!ctx || ctx.delegationBlocked) return false
  return ctx.member.can_delegate && input.node?.can_delegate !== false && ctx.reports.length > 0
}

function agentFlags(agent: Agent | null | undefined): { name: string; json: string | null } | null {
  if (!agent) return null
  if (agent.source === 'claude') {
    return agent.external_name?.trim() ? { name: agent.external_name.trim(), json: null } : null
  }
  const name = `crafytask-agent-${agent.id}`
  const definition = {
    description: agent.description.trim() || agent.name,
    prompt: agent.instructions
  }
  return { name, json: JSON.stringify({ [name]: definition }) }
}

/** JSON do --agents que não cabe num argumento: vai para arquivo (o CLI aceita o caminho com -p). */
export function oversizedAgentsJson(agent: Agent | null | undefined): string | null {
  const json = agentFlags(agent)?.json
  return json && Buffer.byteLength(json) > MAX_ARG_BYTES ? json : null
}

export function stepIdentity(input: ClaudeStepInput): string {
  const agent = agentFlags(input.agent)
  const identity = input.member ? memberIdentity(input.member, canDelegate(input)) : null
  return JSON.stringify([agent?.name ?? null, agent?.json ?? null, identity])
}

function stepBudget(budget: ClaudeStepInput['budget']): number | null {
  const limits = [budget?.stepUsd, budget?.runRemainingUsd].filter(
    (v): v is number => typeof v === 'number' && Number.isFinite(v)
  )
  return limits.length ? Math.max(0, Math.min(...limits)) : null
}

export function buildClaudeArgs(input: ClaudeStepInput): string[] {
  const args = ['-p', '--output-format', 'stream-json', '--verbose']

  const model = resolveModel({
    node: input.node?.model,
    agent: input.agent?.model,
    workflow: input.workflow?.default_model,
    team: input.team?.default_model
  })
  if (model) args.push('--model', model)

  args.push('--mcp-config', input.mcpConfigPath, '--strict-mcp-config')

  const session = input.session
  if (session && session.mode !== 'nova' && session.id) {
    args.push('--resume', session.id)
    if (session.mode === 'bifurcar') args.push('--fork-session')
    if (session.previousIdentity !== stepIdentity(input)) {
      args.push('--system-prompt-snapshot', 'off')
    }
  }

  const agent = agentFlags(input.agent)
  if (agent?.json) args.push('--agents', input.agentsFile ?? agent.json)
  if (agent) args.push('--agent', agent.name)

  if (input.pluginDir) args.push('--plugin-dir', input.pluginDir)

  const delegate = canDelegate(input)
  if (input.member) args.push('--append-system-prompt', memberIdentity(input.member, delegate))

  if (effectiveRunSettings(input.workflow, input.team).fullAccess) {
    args.push('--dangerously-skip-permissions')
  } else {
    const allowed = new Set([
      MCP_SERVER_TOOLS,
      ...(input.agent?.allowed_tools ?? [])
        .filter((tool) => !tool.trim().startsWith('-'))
        .map(currentMcpTool)
    ])
    args.push('--permission-mode', 'default', '--allowedTools', ...allowed)
  }

  if (!delegate) args.push('--disallowedTools', DELEGATE_TOOL)

  const budget = stepBudget(input.budget)
  if (budget !== null) args.push('--max-budget-usd', String(budget))

  return args
}

export function stepMcpConfig(opts: { url: string; token: string; timeoutMs: number }): string {
  return JSON.stringify({
    mcpServers: {
      [MCP_SERVER_NAME]: {
        type: 'http',
        url: opts.url,
        headers: { Authorization: `Bearer ${opts.token}` },
        timeout: opts.timeoutMs
      }
    }
  })
}

import { execFile } from 'node:child_process'
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { BrowserWindow } from 'electron'
import type {
  Agent,
  AgentUsage,
  AgentSkill,
  ClaudeDiscovery,
  ClaudeStatus,
  Team,
  TeamMember,
  TeamOrgSaved,
  TeamSummary,
  TaskHistoryOrigin,
  Workflow,
  WorkflowEditorContext,
  WorkflowRun,
  WorkflowRunDetail,
  WorkflowRunOrigin,
  WorkflowRunSummary,
  WorkflowUsage
} from '@shared/types'
import { discoverClaude } from './claudeDiscovery'
import { addTaskHistory, getTask, workflowDb } from './database'
import { isMcpRunning } from './mcp/transport'
import { claudeBinary, cancelRun, enqueueRun, resumeLoop, runsDir } from './workflowRunner'
import * as wq from './workflowQueries'
import * as tq from './teamQueries'
import {
  CREATE_AGENT,
  CREATE_SKILL,
  CREATE_TEAM,
  CREATE_WORKFLOW,
  ID,
  parseInput,
  RESUME_ACTION,
  RUN_FILTERS,
  RUN_INPUT,
  TEAM_ORG,
  UPDATE_AGENT,
  UPDATE_SKILL,
  UPDATE_TEAM,
  UPDATE_WORKFLOW
} from './workflowSchemas'

const CLI_TIMEOUT_MS = 15_000
const run = promisify(execFile)

function send(channel: string): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel)
  }
}

export const refreshWorkflows = (): void => send('workflows:refresh')

function required<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`${what} não encontrado.`)
  return value
}

export function runRoute(runId: number): string {
  return `/workflows/runs/${runId}`
}

// ===================== AGENTES E SKILLS =====================

export const listAgents = (): Agent[] => wq.listAgents(workflowDb())

export const getAgent = (id: unknown): Agent =>
  required(wq.getAgent(workflowDb(), parseInput(ID, id)), 'Agente')

export function createAgent(input: unknown): Agent {
  const agent = wq.createAgent(workflowDb(), parseInput(CREATE_AGENT, input))
  refreshWorkflows()
  return agent
}

export function updateAgent(id: unknown, input: unknown): Agent {
  const agent = getAgent(id)
  wq.updateAgent(workflowDb(), agent.id, parseInput(UPDATE_AGENT, input))
  refreshWorkflows()
  return getAgent(agent.id)
}

export const listAgentUsage = (): AgentUsage[] => wq.listAgentUsage(workflowDb())

export function deleteAgent(id: unknown): void {
  wq.deleteAgent(workflowDb(), getAgent(id).id)
  refreshWorkflows()
}

export const listSkills = (): AgentSkill[] => wq.listSkills(workflowDb())

export const getSkill = (id: unknown): AgentSkill =>
  required(wq.getSkill(workflowDb(), parseInput(ID, id)), 'Skill')

export function createSkill(input: unknown): AgentSkill {
  const skill = wq.createSkill(workflowDb(), parseInput(CREATE_SKILL, input))
  refreshWorkflows()
  return skill
}

export function updateSkill(id: unknown, input: unknown): AgentSkill {
  const skill = getSkill(id)
  wq.updateSkill(workflowDb(), skill.id, parseInput(UPDATE_SKILL, input))
  refreshWorkflows()
  return getSkill(skill.id)
}

export function deleteSkill(id: unknown): void {
  wq.deleteSkill(workflowDb(), getSkill(id).id)
  refreshWorkflows()
}

// ===================== WORKFLOWS =====================

export const listWorkflows = (): Workflow[] => wq.listWorkflows(workflowDb())

export const getWorkflow = (id: unknown): Workflow =>
  required(wq.getWorkflow(workflowDb(), parseInput(ID, id)), 'Workflow')

// ===================== TIMES =====================

export const listTeams = (): TeamSummary[] => tq.listTeamSummaries(workflowDb())

export const getTeam = (id: unknown): Team =>
  required(tq.getTeam(workflowDb(), parseInput(ID, id)), 'Time')

export function createTeam(input: unknown): Team {
  const team = tq.createTeam(workflowDb(), parseInput(CREATE_TEAM, input))
  refreshWorkflows()
  return team
}

export function updateTeam(id: unknown, input: unknown): Team {
  const team = getTeam(id)
  tq.updateTeam(workflowDb(), team.id, parseInput(UPDATE_TEAM, input))
  refreshWorkflows()
  return getTeam(team.id)
}

export function deleteTeam(id: unknown): void {
  tq.deleteTeam(workflowDb(), getTeam(id).id)
  refreshWorkflows()
}

export const listMembers = (teamId: unknown): TeamMember[] =>
  tq.listMembers(workflowDb(), getTeam(teamId).id)

export function saveTeamOrg(teamId: unknown, input: unknown): TeamOrgSaved {
  const saved = tq.saveOrg(workflowDb(), getTeam(teamId).id, parseInput(TEAM_ORG, input))
  refreshWorkflows()
  return saved
}

export const memberUsage = (id: unknown): WorkflowUsage[] =>
  tq.memberUsage(workflowDb(), parseInput(ID, id))

export function workflowEditorContext(): WorkflowEditorContext {
  const db = workflowDb()
  const teams = tq.listTeams(db)
  return { teams, members: teams.flatMap((t) => tq.listMembers(db, t.id)) }
}

export function createWorkflow(input: unknown): Workflow {
  const workflow = wq.createWorkflow(workflowDb(), parseInput(CREATE_WORKFLOW, input))
  refreshWorkflows()
  return workflow
}

export function updateWorkflow(id: unknown, input: unknown): Workflow {
  const workflow = getWorkflow(id)
  wq.updateWorkflow(workflowDb(), workflow.id, parseInput(UPDATE_WORKFLOW, input))
  refreshWorkflows()
  return getWorkflow(workflow.id)
}

export function deleteWorkflow(id: unknown): void {
  const runIds = wq.deleteWorkflow(workflowDb(), getWorkflow(id).id)
  for (const runId of runIds)
    rmSync(join(runsDir(), String(runId)), { recursive: true, force: true })
  refreshWorkflows()
}

/** A cópia nasce com a agenda desligada, para não disparar duas vezes. */
export function duplicateWorkflow(id: unknown): Workflow {
  const source = getWorkflow(id)
  const copy = wq.createWorkflow(workflowDb(), {
    name: `${source.name} (cópia)`,
    team_id: source.team_id,
    project_id: source.project_id,
    description: source.description,
    graph: source.graph,
    default_model: source.default_model,
    session_mode: source.session_mode,
    working_dir: source.working_dir,
    permission_mode: source.permission_mode,
    step_timeout_seconds: source.step_timeout_seconds,
    step_budget_usd: source.step_budget_usd,
    schedule: source.schedule,
    schedule_enabled: false
  })
  refreshWorkflows()
  return copy
}

// ===================== RUNS =====================

/** Põe a run na fila. Com task, grava no histórico dela o link da execução. */
export function runWorkflow(
  input: unknown,
  origin: WorkflowRunOrigin,
  historyOrigin: TaskHistoryOrigin
): WorkflowRun {
  const { workflow_id, task_id, input: text } = parseInput(RUN_INPUT, input)
  const workflow = getWorkflow(workflow_id)
  if (task_id != null && !getTask(task_id)) throw new Error(`Task ${task_id} não existe.`)
  const created = enqueueRun({ workflow_id, origin, task_id, input: text })
  if (task_id != null) {
    addTaskHistory(
      {
        task_id,
        kind: 'operation',
        summary: `Workflow "${workflow.name}" disparado: execução #${created.id} (${runRoute(created.id)}).`
      },
      historyOrigin
    )
    send('tasks:refresh')
  }
  return created
}

export const listRuns = (filters: unknown = {}): WorkflowRunSummary[] =>
  wq.listRuns(workflowDb(), parseInput(RUN_FILTERS, filters))

export function getRunDetail(id: unknown): WorkflowRunDetail {
  const db = workflowDb()
  const found = required(wq.getRun(db, parseInput(ID, id)), 'Execução')
  return {
    ...found,
    steps: wq.runStepTree(wq.listRunSteps(db, found.id)),
    parent_run_id:
      found.parent_step_id !== null
        ? (wq.getRunStep(db, found.parent_step_id)?.run_id ?? null)
        : null,
    sub_runs: wq.listRuns(db, { parent_run_id: found.id })
  }
}

/** O stream-json do passo, como o Claude Code escreveu; null se o log não existe (ou foi podado). */
export function readStepLog(runId: unknown, stepId: unknown): string | null {
  const step = wq.getRunStep(workflowDb(), parseInput(ID, stepId))
  if (!step || step.run_id !== parseInput(ID, runId)) throw new Error('Passo não encontrado.')
  try {
    return readFileSync(join(runsDir(), String(step.run_id), `${step.id}.jsonl`), 'utf8')
  } catch {
    return null
  }
}

export function cancelWorkflowRun(id: unknown): void {
  cancelRun(parseInput(ID, id))
}

export function resumeWorkflowRun(id: unknown, action: unknown): void {
  resumeLoop(parseInput(ID, id), parseInput(RESUME_ACTION, action))
}

// ===================== CLAUDE CODE =====================

export async function claudeStatus(): Promise<ClaudeStatus> {
  const status: ClaudeStatus = {
    binary: claudeBinary(),
    version: null,
    logged_in: false,
    login_expires_at: null,
    mcp_running: isMcpRunning(),
    error: null
  }
  if (!status.binary) {
    status.error = 'Não achei o Claude Code em ~/.local/bin/claude nem no PATH.'
    return status
  }
  try {
    const opts = { timeout: CLI_TIMEOUT_MS, cwd: homedir() }
    const version = await run(status.binary, ['--version'], opts)
    status.version = version.stdout.trim().split(/\s/)[0] || null
    const auth = await run(status.binary, ['auth', 'status'], opts).catch(
      (err: { stdout?: string }) => {
        if (!err.stdout) throw err
        return { stdout: err.stdout }
      }
    )
    const parsed = JSON.parse(auth.stdout) as { loggedIn?: unknown; loginExpiresAt?: unknown }
    status.logged_in = parsed.loggedIn === true
    status.login_expires_at =
      typeof parsed.loginExpiresAt === 'string' ? parsed.loginExpiresAt : null
  } catch (err) {
    status.error = err instanceof Error ? err.message : String(err)
  }
  return status
}

export function discoverClaudeItems(projectDir?: unknown): ClaudeDiscovery {
  const dir = typeof projectDir === 'string' && projectDir.trim() ? projectDir.trim() : null
  return discoverClaude({
    home: homedir(),
    projectDir: dir,
    fs: {
      readDir: (path) => {
        try {
          return readdirSync(path)
        } catch {
          return []
        }
      },
      readFile: (path) => {
        try {
          return readFileSync(path, 'utf8')
        } catch {
          return null
        }
      }
    }
  })
}

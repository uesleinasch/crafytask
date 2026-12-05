import { join } from 'node:path'
import type { AgentSkill, WorkflowRunStatus } from '@shared/types'
import { MAX_CONCURRENT_RUNS } from '@shared/workflowGraph'

export const SKILL_PLUGIN_NAME = 'crafytask'

export interface QueuedRun {
  id: number
  workflow_id: number
  team_id: number | null
  status: WorkflowRunStatus
  parent_step_id?: number | null
}

const lane = (r: QueuedRun): string => (r.team_id != null ? `t${r.team_id}` : `w${r.workflow_id}`)

/**
 * Runs da fila que podem começar agora, na ordem de chegada: uma por time, uma por workflow fora
 * de time, no máximo `max` rodando no app. Run pausada segura a vez do time ou do workflow, mas não
 * ocupa vaga no app. Sub-run (disparada por um passo, que espera por ela) não passa pela fila.
 */
export function runsToStart(all: QueuedRun[], max = MAX_CONCURRENT_RUNS): number[] {
  const runs = all.filter((r) => r.parent_step_id == null)
  const busy = new Set(
    runs.filter((r) => r.status === 'rodando' || r.status === 'pausada').map(lane)
  )
  let running = runs.filter((r) => r.status === 'rodando').length
  const start: number[] = []
  for (const r of runs.filter((r) => r.status === 'fila').sort((a, b) => a.id - b.id)) {
    if (running >= max) break
    if (busy.has(lane(r))) continue
    busy.add(lane(r))
    running++
    start.push(r.id)
  }
  return start
}

export function findClaudeBinary(
  home: string,
  pathEnv: string,
  isExecutable: (path: string) => boolean
): string | null {
  const candidates = [
    join(home, '.local', 'bin', 'claude'),
    ...pathEnv
      .split(':')
      .filter(Boolean)
      .map((dir) => join(dir, 'claude'))
  ]
  return candidates.find(isExecutable) ?? null
}

function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Arquivos do plugin que leva as skills locais ao Claude Code (`--plugin-dir`). */
export function skillPluginFiles(skills: AgentSkill[]): { path: string; content: string }[] {
  const files = [
    {
      path: join('.claude-plugin', 'plugin.json'),
      content: JSON.stringify({ name: SKILL_PLUGIN_NAME, version: '1.0.0' }, null, 2)
    }
  ]
  const used = new Set<string>()
  for (const skill of skills.filter((s) => s.source === 'local')) {
    let name = slug(skill.name) || `skill-${skill.id}`
    if (used.has(name)) name = `${name}-${skill.id}`
    used.add(name)
    const description = (skill.description.trim() || skill.name).replace(/\s+/g, ' ')
    files.push({
      path: join('skills', name, 'SKILL.md'),
      content: `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n${skill.body.trim()}\n`
    })
  }
  return files
}

export interface RunDirs {
  task: string | null
  workflow: string | null
  project: string | null
  team: string | null
}

export function runWorkingDir(dirs: RunDirs, home: string): string {
  return dirs.task || dirs.workflow || dirs.project || dirs.team || home
}

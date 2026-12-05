import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentSkill } from '@shared/types'
import {
  findClaudeBinary,
  runWorkingDir,
  runsToStart,
  skillPluginFiles,
  type QueuedRun
} from './workflowRunPlan'

const run = (
  id: number,
  status: QueuedRun['status'],
  workflow_id: number,
  team_id: number | null = null
): QueuedRun => ({ id, status, workflow_id, team_id })

describe('runsToStart', () => {
  it('começa na ordem de chegada, no máximo 2 no app', () => {
    expect(runsToStart([run(3, 'fila', 3), run(1, 'fila', 1), run(2, 'fila', 2)])).toEqual([1, 2])
  })

  it('uma run por vez por workflow fora de time', () => {
    expect(runsToStart([run(1, 'rodando', 1), run(2, 'fila', 1), run(3, 'fila', 2)])).toEqual([3])
    expect(runsToStart([run(1, 'fila', 1), run(2, 'fila', 1)])).toEqual([1])
  })

  it('uma run por vez por time, qualquer que seja o workflow', () => {
    expect(
      runsToStart([run(1, 'rodando', 1, 9), run(2, 'fila', 2, 9), run(3, 'fila', 3, 8)])
    ).toEqual([3])
  })

  it('run pausada segura a vez do time mas não ocupa vaga no app', () => {
    expect(
      runsToStart([
        run(1, 'pausada', 1, 9),
        run(2, 'pausada', 5),
        run(3, 'fila', 2, 9),
        run(4, 'fila', 3),
        run(5, 'fila', 4)
      ])
    ).toEqual([4, 5])
  })

  it('sub-run não entra na fila nem ocupa a vez do time', () => {
    const sub = { ...run(2, 'rodando', 2, 9), parent_step_id: 40 }
    expect(
      runsToStart([run(1, 'fila', 1, 9), sub, { ...run(3, 'fila', 3), parent_step_id: 41 }])
    ).toEqual([1])
  })

  it('não começa nada com o app cheio', () => {
    expect(runsToStart([run(1, 'rodando', 1), run(2, 'rodando', 2), run(3, 'fila', 3)])).toEqual([])
  })
})

describe('findClaudeBinary', () => {
  it('prefere ~/.local/bin e depois procura no PATH', () => {
    const local = join('/home/u', '.local', 'bin', 'claude')
    expect(findClaudeBinary('/home/u', '/usr/bin', (p) => p === local)).toBe(local)
    expect(findClaudeBinary('/home/u', '/a::/usr/bin', (p) => p === '/usr/bin/claude')).toBe(
      '/usr/bin/claude'
    )
    expect(findClaudeBinary('/home/u', '', () => false)).toBeNull()
  })
})

describe('skillPluginFiles', () => {
  const skill = (id: number, name: string, extra: Partial<AgentSkill> = {}): AgentSkill => ({
    id,
    team_id: null,
    name,
    description: '',
    body: 'Faça assim.',
    source: 'local',
    external_name: null,
    created_at: '',
    updated_at: '',
    ...extra
  })

  it('gera o plugin.json e um SKILL.md por skill local, com nomes únicos', () => {
    const files = skillPluginFiles([
      skill(1, 'Revisão de Código', { description: 'Revisa\n"o diff"' }),
      skill(2, 'revisão de código'),
      skill(3, 'Do Claude', { source: 'claude', external_name: 'x' })
    ])
    expect(files.map((f) => f.path)).toEqual([
      join('.claude-plugin', 'plugin.json'),
      join('skills', 'revisao-de-codigo', 'SKILL.md'),
      join('skills', 'revisao-de-codigo-2', 'SKILL.md')
    ])
    expect(JSON.parse(files[0].content).name).toBe('crafytask')
    expect(files[1].content).toBe(
      '---\nname: revisao-de-codigo\ndescription: "Revisa \\"o diff\\""\n---\n\nFaça assim.\n'
    )
    expect(files[2].content).toContain('description: "revisão de código"')
  })
})

describe('runWorkingDir', () => {
  const none = { task: null, workflow: null, project: null, team: null }

  it('segue task, workflow, projeto, time e por fim a pasta pessoal', () => {
    const all = { task: '/t', workflow: '/w', project: '/p', team: '/time' }
    expect(runWorkingDir(all, '/home')).toBe('/t')
    expect(runWorkingDir({ ...all, task: null }, '/home')).toBe('/w')
    expect(runWorkingDir({ ...all, task: null, workflow: null }, '/home')).toBe('/p')
    expect(runWorkingDir({ ...none, team: '/time' }, '/home')).toBe('/time')
    expect(runWorkingDir(none, '/home')).toBe('/home')
  })
})

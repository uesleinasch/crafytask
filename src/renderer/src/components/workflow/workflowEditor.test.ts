import { describe, expect, it } from 'vitest'
import type { Agent, TeamMember, WorkflowGraph, WorkflowNode } from '@shared/types'
import {
  PASTE_OFFSET,
  addSkill,
  arrangeGraph,
  conditionText,
  connect,
  copySelection,
  createNode,
  markCopies,
  effectiveModel,
  pasteClip,
  removeSelection,
  selectNodes,
  stepSessions
} from './workflowEditor'

const at = { x: 0, y: 0 }
const node = (
  id: string,
  type: WorkflowNode['type'],
  extra: Partial<WorkflowNode> = {}
): WorkflowNode => ({
  id,
  type,
  position: at,
  ...extra
})

const graph = (): WorkflowGraph => ({
  nodes: [
    node('inicio', 'inicio'),
    node('exec', 'agente', { agent_id: 1, prompt: 'faça', position: { x: 100, y: 0 } }),
    node('rev', 'agente', { agent_id: 2, prompt: 'revise', position: { x: 200, y: 0 } }),
    node('cond', 'condicao', { condition: { type: 'regra', rule: 'deu_certo' } }),
    node('fim', 'fim')
  ],
  edges: [
    { id: 'e1', source: 'inicio', target: 'exec' },
    { id: 'e2', source: 'exec', target: 'rev' },
    { id: 'e3', source: 'rev', target: 'cond' },
    { id: 'e4', source: 'cond', target: 'fim', output: 'sim' }
  ]
})

describe('createNode', () => {
  it('gera id livre e encaixa na grade', () => {
    const n = createNode(graph(), { kind: 'node', type: 'fim' }, { x: 21, y: 9 })
    expect(n).toMatchObject({ id: 'n6', type: 'fim', result: 'ok', position: { x: 16, y: 16 } })
  })

  it('nó de agente da paleta já vem com o agente e o nome', () => {
    const n = createNode(graph(), { kind: 'agent', id: 3 }, at, 'Revisor')
    expect(n).toMatchObject({ type: 'agente', agent_id: 3, title: 'Revisor', prompt: '' })
  })
})

describe('connect', () => {
  it('laço pela Condição ganha o limite padrão', () => {
    const r = connect(graph(), { source: 'cond', target: 'exec', output: 'nao' })
    expect('graph' in r && r.loop).toBe(true)
    if ('graph' in r) expect(r.graph.edges.at(-1)).toMatchObject({ output: 'nao', max_loops: 3 })
  })

  it('recusa ligar no Início e troca o destino de uma saída já ligada', () => {
    expect(connect(graph(), { source: 'exec', target: 'inicio' })).toEqual({
      error: 'Nada liga no Início.'
    })
    const r = connect(graph(), { source: 'exec', target: 'fim' })
    if (!('graph' in r)) throw new Error(r.error)
    expect(r.graph.edges.filter((e) => e.source === 'exec').map((e) => e.target)).toEqual(['fim'])
  })
})

describe('removeSelection', () => {
  it('apaga o nó com as ligações e mantém o Início', () => {
    const g = removeSelection(graph(), { kind: 'node', id: 'rev' })
    expect(g.nodes.map((n) => n.id)).not.toContain('rev')
    expect(g.edges.map((e) => e.id)).toEqual(['e1', 'e4'])
    expect(removeSelection(graph(), { kind: 'node', id: 'inicio' }).nodes).toHaveLength(5)
  })

  it('apaga vários nós de uma vez sem levar o Início', () => {
    const g = graph()
    const all = selectNodes(g.nodes.map((n) => n.id))
    expect(all).toMatchObject({ kind: 'nodes' })
    const left = removeSelection(g, all)
    expect(left.nodes.map((n) => n.id)).toEqual(['inicio'])
    expect(left.edges).toEqual([])
  })
})

describe('copySelection e pasteClip', () => {
  it('copia os nós escolhidos com as ligações entre eles, sem o Início', () => {
    const clip = copySelection(graph(), { kind: 'nodes', ids: ['inicio', 'exec', 'rev'] })
    expect(clip?.nodes.map((n) => n.id)).toEqual(['exec', 'rev'])
    expect(clip?.edges.map((e) => e.id)).toEqual(['e2'])
    expect(copySelection(graph(), { kind: 'node', id: 'inicio' })).toBeNull()
    expect(copySelection(graph(), { kind: 'edge', id: 'e1' })).toBeNull()
  })

  it('cola com ids novos, ligações religadas e deslocamento', () => {
    const g = graph()
    const clip = copySelection(g, { kind: 'nodes', ids: ['exec', 'rev'] })
    if (!clip) throw new Error('sem cópia')
    const r = pasteClip(g, clip, PASTE_OFFSET)
    expect(r.ids).toEqual(['n6', 'n7'])
    const pasted = r.graph.nodes.slice(-2)
    expect(pasted.map((n) => n.position)).toEqual([
      { x: 100 + PASTE_OFFSET, y: PASTE_OFFSET },
      { x: 200 + PASTE_OFFSET, y: PASTE_OFFSET }
    ])
    expect(pasted[0]).toMatchObject({ type: 'agente', agent_id: 1, prompt: 'faça' })
    expect(r.graph.edges.at(-1)).toEqual({ id: 'e5', source: 'n6', target: 'n7' })
    expect(g.nodes).toHaveLength(5)
  })

  it('colar de novo não cai em cima da cópia anterior', () => {
    const clip = copySelection(graph(), { kind: 'node', id: 'exec' })
    if (!clip) throw new Error('sem cópia')
    const once = pasteClip(graph(), clip, PASTE_OFFSET).graph
    const twice = pasteClip(once, clip, PASTE_OFFSET)
    expect(twice.graph.nodes.at(-1)?.position).toEqual({
      x: 100 + 2 * PASTE_OFFSET,
      y: 2 * PASTE_OFFSET
    })
  })
})

describe('markCopies', () => {
  it('marca o título da cópia e deixa sem título quem não tinha', () => {
    const clip = copySelection(
      { nodes: [node('a', 'agente', { title: 'Revisor' }), node('b', 'fim')], edges: [] },
      { kind: 'nodes', ids: ['a', 'b'] }
    )
    if (!clip) throw new Error('sem cópia')
    expect(markCopies(clip).nodes.map((n) => n.title)).toEqual(['Revisor (cópia)', undefined])
  })
})

describe('arrangeGraph', () => {
  const size = (): { width: number; height: number } => ({ width: 232, height: 120 })

  it('organiza da esquerda para a direita, na grade, ignorando o laço', () => {
    const g = graph()
    g.edges.push({ id: 'e5', source: 'cond', target: 'exec', output: 'nao', max_loops: 3 })
    const pos = new Map(arrangeGraph(g, 'horizontal', size).nodes.map((n) => [n.id, n.position]))
    const xs = ['inicio', 'exec', 'rev', 'cond', 'fim'].map((id) => pos.get(id)?.x ?? NaN)
    expect(xs).toEqual([...xs].sort((a, b) => a - b))
    expect(new Set(xs).size).toBe(5)
    for (const p of pos.values()) expect([p.x % 16, p.y % 16]).toEqual([0, 0])
  })

  it('na vertical, cada nível desce', () => {
    const pos = new Map(
      arrangeGraph(graph(), 'vertical', size).nodes.map((n) => [n.id, n.position])
    )
    expect(pos.get('exec')!.y).toBeGreaterThan(pos.get('inicio')!.y)
    expect(pos.get('exec')!.x).toBe(pos.get('inicio')!.x)
  })
})

describe('addSkill', () => {
  const agents = [{ id: 1, skill_ids: [7] }] as Agent[]
  it('acrescenta skill só do passo e ignora a que o agente já tem', () => {
    expect(addSkill(graph(), 'exec', 7, agents, [])).toBeNull()
    expect(addSkill(graph(), 'exec', 8, agents, [])?.nodes[1].skill_ids).toEqual([8])
    expect(addSkill(graph(), 'cond', 8, agents, [])).toBeNull()
  })

  it('no nó Membro, ignora a skill que o agente do cargo já tem', () => {
    const members = [{ id: 5, agent_id: 1 }] as TeamMember[]
    const g = graph()
    g.nodes.push(node('mb', 'membro', { member_id: 5 }))
    expect(addSkill(g, 'mb', 7, agents, members)).toBeNull()
    expect(addSkill(g, 'mb', 8, agents, members)?.nodes.at(-1)?.skill_ids).toEqual([8])
  })
})

describe('stepSessions', () => {
  it('primeiro passo abre; o seguinte continua e avisa a troca de agente', () => {
    const s = stepSessions(graph(), 'unica')
    expect(s.get('exec')).toMatchObject({ opens: true, mode: 'nova', agentNote: false })
    expect(s.get('rev')).toMatchObject({ opens: false, mode: 'continuar', agentNote: true })
    expect(s.get('rev')?.owner?.id).toBe('exec')
  })

  it('nova sessão por passo não avisa troca de agente', () => {
    expect(stepSessions(graph(), 'nova').get('rev')).toMatchObject({
      mode: 'nova',
      agentNote: false
    })
  })
})

describe('effectiveModel e conditionText', () => {
  it('herda na ordem nó, agente, workflow, time', () => {
    const n = node('a', 'agente', { model: null })
    expect(effectiveModel(n, { agent: null, workflow: 'sonnet', team: 'opus' })).toEqual({
      model: 'sonnet',
      from: 'do workflow'
    })
    expect(effectiveModel(n, {})).toEqual({ model: 'padrão', from: 'do Claude Code' })
  })

  it('descreve a regra', () => {
    expect(conditionText({ type: 'regra', rule: 'contem', value: 'OK' })).toBe('Saída contém “OK”')
    expect(conditionText({ type: 'ia', criterion: '' })).toBe('Por IA: sem critério')
  })
})

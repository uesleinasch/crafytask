import { describe, expect, it } from 'vitest'
import type { Agent, WorkflowGraph, WorkflowNode } from '@shared/types'
import {
  addSkill,
  conditionText,
  connect,
  createNode,
  effectiveModel,
  removeSelection,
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
})

describe('addSkill', () => {
  const agents = [{ id: 1, skill_ids: [7] }] as Agent[]
  it('acrescenta skill só do passo e ignora a que o agente já tem', () => {
    expect(addSkill(graph(), 'exec', 7, agents)).toBeNull()
    expect(addSkill(graph(), 'exec', 8, agents)?.nodes[1].skill_ids).toEqual([8])
    expect(addSkill(graph(), 'cond', 8, agents)).toBeNull()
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

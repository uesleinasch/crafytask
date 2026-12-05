import { describe, expect, it } from 'vitest'
import {
  CREATE_AGENT,
  CREATE_WORKFLOW,
  RESUME_ACTION,
  RUN_FILTERS,
  UPDATE_WORKFLOW,
  WORKFLOW_GRAPH,
  parseInput
} from './workflowSchemas'

const graph = {
  nodes: [
    { id: 'inicio', type: 'inicio', position: { x: 0, y: 0 } },
    { id: 'a', type: 'agente', position: { x: 1, y: 0 }, agent_id: 2, session: 'nova' },
    {
      id: 'c',
      type: 'condicao',
      position: { x: 2, y: 0 },
      condition: { type: 'regra', rule: 'contem', value: 'ok' }
    },
    { id: 'f', type: 'fim', position: { x: 3, y: 0 }, result: 'ok' }
  ],
  edges: [
    { id: 'e1', source: 'inicio', target: 'a' },
    { id: 'e2', source: 'c', target: 'a', output: 'nao', max_loops: 3 }
  ]
}

describe('workflowSchemas', () => {
  it('aceita um grafo bem formado', () => {
    expect(parseInput(WORKFLOW_GRAPH, graph)).toEqual(graph)
  })

  it('recusa nó de tipo desconhecido e diz onde', () => {
    const bad = { ...graph, nodes: [{ id: 'x', type: 'robo', position: { x: 0, y: 0 } }] }
    expect(() => parseInput(WORKFLOW_GRAPH, bad)).toThrow(/em nodes\.0\.type/)
  })

  it('recusa laço acima do limite', () => {
    const bad = { ...graph, edges: [{ id: 'e', source: 'c', target: 'a', max_loops: 99 }] }
    expect(() => parseInput(WORKFLOW_GRAPH, bad)).toThrow(/edges\.0\.max_loops/)
  })

  it('recusa ferramenta permitida que começa com "-"', () => {
    expect(parseInput(CREATE_AGENT, { name: 'A', allowed_tools: ['Read'] })).toMatchObject({
      allowed_tools: ['Read']
    })
    for (const tool of ['--dangerously-skip-permissions', ' -p']) {
      expect(() => parseInput(CREATE_AGENT, { name: 'A', allowed_tools: [tool] })).toThrow(
        /allowed_tools/
      )
    }
  })

  it('valida permission_mode e session_mode do workflow', () => {
    expect(parseInput(CREATE_WORKFLOW, { name: ' W ', permission_mode: 'total' })).toMatchObject({
      name: 'W',
      permission_mode: 'total'
    })
    expect(parseInput(UPDATE_WORKFLOW, { permission_mode: null })).toEqual({
      permission_mode: null
    })
    expect(() => parseInput(UPDATE_WORKFLOW, { permission_mode: 'bypass' })).toThrow(
      /permission_mode/
    )
    expect(() => parseInput(CREATE_WORKFLOW, { name: 'W', session_mode: 'x' })).toThrow(
      /session_mode/
    )
    expect(() => parseInput(CREATE_WORKFLOW, { name: '  ' })).toThrow(/name/)
  })

  it('valida estados no filtro e a ação do laço', () => {
    expect(parseInput(RUN_FILTERS, { status: ['fila', 'ok'] })).toEqual({ status: ['fila', 'ok'] })
    expect(() => parseInput(RUN_FILTERS, { status: ['parada'] })).toThrow(/status\.0/)
    expect(parseInput(RESUME_ACTION, { type: 'continuar', loops: 2 })).toEqual({
      type: 'continuar',
      loops: 2
    })
    expect(() => parseInput(RESUME_ACTION, { type: 'continuar', loops: 0 })).toThrow(/loops/)
    expect(() => parseInput(RESUME_ACTION, { type: 'pular' })).toThrow()
  })
})

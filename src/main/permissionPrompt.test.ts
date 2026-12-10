import { describe, expect, it } from 'vitest'
import type { FeedItem, WorkflowGraph } from '@shared/types'
import {
  permissionDecision,
  permissionInputText,
  permissionReplyPrompt,
  permissionRule,
  withNodeTool
} from './permissionPrompt'

const item = (patch: Partial<FeedItem>): FeedItem =>
  ({ ask_state: 'respondida', answer: null, expired_reason: null, ...patch }) as FeedItem

describe('permissionRule', () => {
  it('Bash vira prefixo do comando e do subcomando', () => {
    expect(permissionRule('Bash', { command: 'npm test' })).toBe('Bash(npm test:*)')
    expect(permissionRule('Bash', { command: 'git status --short' })).toBe('Bash(git status:*)')
    expect(permissionRule('Bash', { command: 'ls -la src' })).toBe('Bash(ls:*)')
    expect(permissionRule('Bash', { command: 'pwd' })).toBe('Bash(pwd:*)')
    expect(permissionRule('Bash', { command: 'cat foo.txt' })).toBe('Bash(cat:*)')
  })

  it('comando composto fica exato, para a regra não liberar mais do que foi pedido', () => {
    expect(permissionRule('Bash', { command: 'git push && rm -rf x' })).toBe(
      'Bash(git push && rm -rf x)'
    )
    expect(permissionRule('Bash', { command: 'echo $(id)' })).toBe('Bash(echo $(id))')
  })

  it('WebFetch vira o domínio; o resto, o nome da ferramenta', () => {
    expect(permissionRule('WebFetch', { url: 'https://www.electronjs.org/docs/x' })).toBe(
      'WebFetch(domain:www.electronjs.org)'
    )
    expect(permissionRule('WebFetch', { url: 'não é url' })).toBe('WebFetch')
    expect(permissionRule('WebSearch', { query: 'gtd' })).toBe('WebSearch')
    expect(permissionRule('Bash', {})).toBe('Bash')
  })
})

describe('permissionInputText', () => {
  it('mostra o campo legível ou o JSON cortado', () => {
    expect(permissionInputText({ command: 'npm test', description: 'x' })).toBe('npm test')
    expect(permissionInputText({ file_path: '/a/b.ts', content: 'longo' })).toBe('/a/b.ts')
    expect(permissionInputText({ a: 1 })).toBe('{"a":1}')
    expect(permissionInputText({ a: 'x'.repeat(2000) })).toHaveLength(1001)
  })
})

describe('permissionDecision', () => {
  const input = { command: 'npm test' }

  it('permitir e sempre liberam com a entrada original', () => {
    for (const answer of ['permitir', 'sempre']) {
      expect(permissionDecision(item({ answer }), input)).toEqual({
        behavior: 'allow',
        updatedInput: input
      })
    }
  })

  it('negar, expirar ou parar recusam com mensagem', () => {
    expect(permissionDecision(item({ answer: 'negar' }), input).behavior).toBe('deny')
    const expired = permissionDecision(
      item({ ask_state: 'expirada', expired_reason: 'A execução foi cancelada.' }),
      input
    )
    expect(expired).toEqual({
      behavior: 'deny',
      message: 'O pedido expirou sem resposta: A execução foi cancelada.'
    })
    expect(permissionDecision(null, input).behavior).toBe('deny')
  })
})

describe('permissionReplyPrompt', () => {
  it('diz a ferramenta e se foi permitida', () => {
    const base = { permission_tool: 'Bash', permission_input: 'npm test' }
    const allowed = permissionReplyPrompt({ ...base, answer: 'sempre' })
    expect(allowed).toContain('Ferramenta: Bash')
    expect(allowed).toContain('Entrada: npm test')
    expect(allowed).toContain('O usuário permitiu')
    expect(permissionReplyPrompt({ ...base, answer: 'negar' })).toContain('O usuário negou')
  })
})

describe('withNodeTool', () => {
  const graph: WorkflowGraph = {
    nodes: [
      { id: 'a', type: 'agente', position: { x: 0, y: 0 } },
      { id: 'b', type: 'agente', position: { x: 0, y: 0 }, allowed_tools: ['WebSearch'] }
    ],
    edges: []
  }

  it('acrescenta a regra só no nó pedido', () => {
    const next = withNodeTool(graph, 'b', 'Bash(npm test:*)')
    expect(next?.nodes[1].allowed_tools).toEqual(['WebSearch', 'Bash(npm test:*)'])
    expect(next?.nodes[0]).toBe(graph.nodes[0])
    expect(withNodeTool(graph, 'a', 'WebSearch')?.nodes[0].allowed_tools).toEqual(['WebSearch'])
  })

  it('devolve null para nó que sumiu ou regra repetida', () => {
    expect(withNodeTool(graph, 'x', 'WebSearch')).toBeNull()
    expect(withNodeTool(graph, 'b', 'WebSearch')).toBeNull()
  })
})

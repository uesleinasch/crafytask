import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { at, edge, type Json } from './harness'

type Mcp = (name: string, args: Json) => Promise<Json>

/** inicio → a (instrucao) → fim */
export const linear = (prompt: string): Json => ({
  nodes: [
    { id: 'inicio', type: 'inicio', position: at(0) },
    { id: 'a', type: 'instrucao', position: at(280), prompt },
    { id: 'fim', type: 'fim', position: at(560) }
  ],
  edges: [edge('inicio', 'a'), edge('a', 'fim')]
})

/** inicio → membro → fim */
export const ofMember = (memberId: number, prompt = '{{entrada}}', node: Json = {}): Json => ({
  nodes: [
    { id: 'inicio', type: 'inicio', position: at(0) },
    { id: 'membro', type: 'membro', position: at(280), member_id: memberId, prompt, ...node },
    { id: 'fim', type: 'fim', position: at(560) }
  ],
  edges: [edge('inicio', 'membro'), edge('membro', 'fim')]
})

/** inicio → agente → fim */
export const ofAgent = (agentId: number, prompt: string, node: Json = {}): Json => ({
  nodes: [
    { id: 'inicio', type: 'inicio', position: at(0) },
    { id: 'a', type: 'agente', position: at(280), agent_id: agentId, prompt, ...node },
    { id: 'fim', type: 'fim', position: at(560) }
  ],
  edges: [edge('inicio', 'a'), edge('a', 'fim')]
})

/** inicio → a → fim marcado como falha */
export const failing = (): Json => ({
  nodes: [
    { id: 'inicio', type: 'inicio', position: at(0) },
    { id: 'a', type: 'instrucao', position: at(280), prompt: 'x' },
    { id: 'fim', type: 'fim', position: at(560), result: 'falhou' }
  ],
  edges: [edge('inicio', 'a'), edge('a', 'fim')]
})

/** inicio → a → c (contém ECO, sempre sim) -sim→ a (max_loops n); -nao→ fim */
export const loop = (n: number, prompt = 'volta'): Json => ({
  nodes: [
    { id: 'inicio', type: 'inicio', position: at(0) },
    { id: 'a', type: 'instrucao', position: at(280), prompt },
    {
      id: 'c',
      type: 'condicao',
      position: at(560),
      condition: { type: 'regra', rule: 'contem', value: 'ECO' }
    },
    { id: 'fim', type: 'fim', position: at(840) }
  ],
  edges: [
    edge('inicio', 'a'),
    edge('a', 'c'),
    { ...edge('c', 'a', 'sim'), max_loops: n },
    edge('c', 'fim', 'nao')
  ]
})

/** inicio → q (Pergunta confirmar) -sim→ a → fim; -nao→ fim */
export const asking = (prompt: string): Json => ({
  nodes: [
    { id: 'inicio', type: 'inicio', position: at(0) },
    { id: 'q', type: 'pergunta', position: at(280), prompt: 'Seguir?', ask: 'confirmar' },
    { id: 'a', type: 'instrucao', position: at(560), prompt },
    { id: 'fim', type: 'fim', position: at(840) }
  ],
  edges: [edge('inicio', 'q'), edge('q', 'a', 'sim'), edge('q', 'fim', 'nao'), edge('a', 'fim')]
})

/** Faz as duas chamadas do confirm_token: o preview e a confirmação. */
export async function confirmed(mcp: Mcp, fail: Mcp, name: string, args: Json): Promise<Json> {
  const preview = await fail(name, args)
  if (preview.code !== 'needs_confirmation') {
    throw new Error(`${name} devia pedir confirmação: ${JSON.stringify(preview)}`)
  }
  return mcp(name, { ...args, confirm_token: preview.confirm_token })
}

export const tempDir = (prefix = 'pamis-e2e-pasta-'): string => mkdtempSync(join(tmpdir(), prefix))

/** Linhas da saída do Claude falso com CHAMAR: [{ ok, ...payload }] na ordem das chamadas. */
export const toolReplies = (output: string): Json[] =>
  output
    .split('\n')
    .filter((line) => /^(TOOL|ERRO) /.test(line))
    .map((line) => ({ ok: line.startsWith('TOOL '), ...JSON.parse(line.slice(5)) }))

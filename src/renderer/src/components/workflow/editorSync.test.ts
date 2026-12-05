import { describe, expect, it } from 'vitest'
import {
  createSaveTracker,
  notFoundAsNull,
  remoteDecision,
  sameData,
  type SaveState
} from './editorSync'

function tracker(): { states: SaveState[]; t: ReturnType<typeof createSaveTracker> } {
  const states: SaveState[] = []
  return { states, t: createSaveTracker((s) => states.push(s)) }
}

describe('createSaveTracker', () => {
  it('fica salvo quando a escrita termina sem edição no meio', () => {
    const { states, t } = tracker()
    t.edit()
    t.begin()
    t.end(true)
    expect(states.at(-1)).toBe('saved')
  })

  it('volta a sujo quando houve edição durante a escrita', () => {
    const { states, t } = tracker()
    t.begin()
    t.edit()
    t.end(true)
    expect(states.at(-1)).toBe('dirty')
  })

  it('a escrita seguinte leva a edição e termina salva', () => {
    const { states, t } = tracker()
    t.begin()
    t.edit()
    t.begin()
    t.end(true)
    expect(states.at(-1)).toBe('saving')
    t.end(true)
    expect(states.at(-1)).toBe('saved')
  })

  it('falha deixa sujo mesmo com outra escrita depois', () => {
    const { states, t } = tracker()
    t.begin()
    t.begin()
    t.end(false)
    expect(states.at(-1)).toBe('dirty')
    t.end(true)
    expect(states.at(-1)).toBe('dirty')
  })

  it('reset volta a salvo só sem escrita em andamento', () => {
    const { states, t } = tracker()
    t.edit()
    t.reset()
    expect(states.at(-1)).toBe('saved')
    t.begin()
    t.reset()
    expect(states.at(-1)).toBe('saving')
  })
})

describe('sameData', () => {
  it('ignora a ordem das chaves e campos undefined', () => {
    expect(sameData({ a: 1, b: { c: [1, 2] } }, { b: { c: [1, 2] }, a: 1, d: undefined })).toBe(
      true
    )
  })

  it('acha diferença em valor, lista e null', () => {
    expect(sameData({ a: [1, 2] }, { a: [2, 1] })).toBe(false)
    expect(sameData({ a: null }, { a: {} })).toBe(false)
    expect(sameData([], {})).toBe(false)
    expect(sameData({ a: 1 }, { a: 1, b: 2 })).toBe(false)
  })
})

describe('remoteDecision', () => {
  const same = (a: { n: number }, b: { n: number }): boolean => a.n === b.n

  it('nada quando o banco está igual ao que a tela conhece', () => {
    expect(remoteDecision({ n: 1 }, { n: 1 }, true, same)).toBe('nada')
  })

  it('recarrega sem edição pendente', () => {
    expect(remoteDecision({ n: 1 }, { n: 2 }, false, same)).toBe('recarregar')
  })

  it('pergunta com edição pendente', () => {
    expect(remoteDecision({ n: 1 }, { n: 2 }, true, same)).toBe('conflito')
  })

  it('sumiu quando o banco não tem mais', () => {
    expect(remoteDecision({ n: 1 }, null, false, same)).toBe('sumiu')
  })
})

describe('notFoundAsNull', () => {
  it('troca "não encontrado" por null e repassa outros erros', async () => {
    await expect(
      notFoundAsNull(Promise.reject(new Error('Workflow não encontrado')))
    ).resolves.toBe(null)
    await expect(notFoundAsNull(Promise.reject(new Error('banco travado')))).rejects.toThrow(
      'banco travado'
    )
    await expect(notFoundAsNull(Promise.resolve(3))).resolves.toBe(3)
  })
})

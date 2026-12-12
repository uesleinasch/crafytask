import { describe, expect, it } from 'vitest'
import { replyFrame } from './protocol'

const ok = '{"jsonrpc":"2.0","id":7,"result":{}}'

describe('replyFrame', () => {
  it('repassa a resposta 2xx', () => {
    expect(replyFrame(7, 200, 'application/json', ok)).toBe(ok)
    expect(replyFrame(7, 200, 'text/event-stream', `event: message\ndata: ${ok}\n\n`)).toBe(ok)
  })

  it.each([
    [500, ''],
    [404, ''],
    [406, '{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":"Not Acceptable"}}'],
    [200, '']
  ])('responde HTTP %i com erro JSON-RPC no id do pedido', (status, body) => {
    expect(JSON.parse(replyFrame(7, status, 'application/json', body) ?? '')).toEqual({
      jsonrpc: '2.0',
      id: 7,
      error: { code: -32000, message: `A Pamis respondeu HTTP ${status} sem uma resposta válida.` }
    })
  })

  it('não responde notificação', () => {
    expect(replyFrame(null, 202, '', '')).toBeNull()
    expect(replyFrame(null, 500, '', '')).toBeNull()
  })
})

import { describe, expect, it, vi } from 'vitest'
import { mcpStartSettled } from './startGate'

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

describe('mcpStartSettled', () => {
  it('libera na hora, sem subir o MCP, quando ele está desligado', async () => {
    const start = vi.fn(() => Promise.resolve())
    await mcpStartSettled(false, start, vi.fn())
    expect(start).not.toHaveBeenCalled()
  })

  it('só libera depois de o MCP terminar de subir', async () => {
    let finish = (): void => undefined
    const start = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
    let released = false
    void mcpStartSettled(true, start, vi.fn()).then(() => (released = true))

    await flush()
    expect(start).toHaveBeenCalledOnce()
    expect(released).toBe(false)

    finish()
    await flush()
    expect(released).toBe(true)
  })

  it('libera e reporta o erro quando a subida falha', async () => {
    const error = new Error('EADDRINUSE')
    const onError = vi.fn()
    await expect(mcpStartSettled(true, () => Promise.reject(error), onError)).resolves.toBe(
      undefined
    )
    expect(onError).toHaveBeenCalledWith(error)
  })
})

import { describe, expect, test, vi } from 'vitest'
import { AgentMemoryContext } from './agent-memory-context'

function response(memory: string) {
  return {
    schemaVersion: 1 as const,
    updatedAt: '2026-07-27T02:00:00.000Z',
    memory,
  }
}

describe('AgentMemoryContext', () => {
  test('starts empty and adopts a successful confirmed-memory response', async () => {
    const cache = new AgentMemoryContext(async () => response('已确认记忆'))

    expect(cache.current()).toBe('')
    await expect(cache.refresh()).resolves.toBe('已确认记忆')
    expect(cache.current()).toBe('已确认记忆')
  })

  test('keeps the last good value when Agent is offline', async () => {
    const loader = vi.fn()
      .mockResolvedValueOnce(response('上一次成功的记忆'))
      .mockRejectedValueOnce(new Error('offline'))
    const cache = new AgentMemoryContext(loader)

    await cache.refresh()
    await expect(cache.refresh()).resolves.toBe('上一次成功的记忆')
    expect(cache.current()).toBe('上一次成功的记忆')
  })

  test('coalesces concurrent refreshes', async () => {
    let resolve!: (value: ReturnType<typeof response>) => void
    const loader = vi.fn(() => new Promise<ReturnType<typeof response>>(
      (done) => { resolve = done },
    ))
    const cache = new AgentMemoryContext(loader)

    const first = cache.refresh()
    const second = cache.refresh()
    resolve(response('同一次请求'))

    expect(first).toBe(second)
    await expect(first).resolves.toBe('同一次请求')
    expect(loader).toHaveBeenCalledOnce()
  })
})

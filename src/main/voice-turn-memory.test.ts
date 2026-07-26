import { describe, expect, test, vi } from 'vitest'
import type { AgentCapture } from '../shared/agent-bridge'
import { VoiceTurnMemory } from './voice-turn-memory'

const deps = {
  uuid: () => '12345678-1234-1234-1234-123456789abc',
  now: () => new Date('2026-07-27T02:00:00.000Z'),
}

describe('VoiceTurnMemory', () => {
  test('submits one strict capture for a completed turn', async () => {
    const submit = vi.fn<[AgentCapture], Promise<void>>(async () => undefined)
    const memory = new VoiceTurnMemory(submit, deps)

    memory.begin(' 第一句 ')
    await expect(memory.complete(' 第一条回复 ')).resolves.toBe(true)

    expect(submit).toHaveBeenCalledOnce()
    const capture = submit.mock.calls[0][0]
    expect(JSON.parse(capture.content)).toEqual({
      userText: '第一句',
      assistantText: '第一条回复',
    })
  })

  test('interrupted response submits no partial turn', async () => {
    const submit = vi.fn<[AgentCapture], Promise<void>>(async () => undefined)
    const memory = new VoiceTurnMemory(submit, deps)

    memory.begin('会被打断')
    memory.interrupt()

    await expect(memory.complete('迟到的回复')).resolves.toBe(false)
    expect(submit).not.toHaveBeenCalled()
  })

  test('ignores blank transcripts and preserves pending user text', async () => {
    const submit = vi.fn<[AgentCapture], Promise<void>>(async () => undefined)
    const memory = new VoiceTurnMemory(submit, deps)

    expect(memory.begin(' ')).toBe(false)
    memory.begin('有效用户文本')
    await expect(memory.complete(' ')).resolves.toBe(false)
    await expect(memory.complete('有效助手文本')).resolves.toBe(true)

    expect(submit).toHaveBeenCalledOnce()
  })

  test('pairs queued turns in FIFO order', async () => {
    const submit = vi.fn<[AgentCapture], Promise<void>>(async () => undefined)
    const memory = new VoiceTurnMemory(submit, {
      uuid: vi.fn()
        .mockReturnValueOnce('12345678-1234-1234-1234-123456789abc')
        .mockReturnValueOnce('12345678-1234-1234-1234-123456789abd'),
      now: deps.now,
    })

    memory.begin('第一句')
    memory.begin('第二句')
    await memory.complete('第一条回复')
    await memory.complete('第二条回复')

    expect(submit.mock.calls.map(([capture]) => JSON.parse(capture.content)))
      .toEqual([
        { userText: '第一句', assistantText: '第一条回复' },
        { userText: '第二句', assistantText: '第二条回复' },
      ])
  })
})

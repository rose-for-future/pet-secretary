import { describe, expect, test, vi } from 'vitest'
import { registerAgentIpc } from './agent-ipc'
import { buildAgentCapture } from '../shared/agent-bridge'

class FakeIpcMain {
  readonly handlers = new Map<string, (...args: unknown[]) => unknown>()

  handle(channel: string, handler: (...args: unknown[]) => unknown): void {
    this.handlers.set(channel, handler)
  }

  invoke(channel: string, ...args: unknown[]): unknown {
    const handler = this.handlers.get(channel)
    if (!handler) throw new Error(`missing handler: ${channel}`)
    return handler({}, ...args)
  }
}

function bridgeMock() {
  return {
    capture: vi.fn(async (capture) => ({
      id: capture.id,
      deliveryStatus: 'queued' as const,
      processingStatus: 'queued' as const,
      duplicate: false,
      redacted: false,
      retryable: true,
      errorCode: 'AGENT_OFFLINE',
    })),
    flush: vi.fn(async () => ({ pending: 1 })),
    snapshot: vi.fn(async () => ({ marker: 'snapshot' })),
    reviewCandidate: vi.fn(async () => ({ marker: 'reviewed' })),
    updatePreparation: vi.fn(async () => ({ marker: 'prepared' })),
  }
}

function validCapture() {
  return buildAgentCapture(
    '只把这条明确批准的记录交给 Agent',
    'manual-paste',
    undefined,
    {
      uuid: () => '12345678-1234-1234-1234-123456789abc',
      now: () => new Date('2026-07-26T02:00:00.000Z'),
    },
  )
}

describe('registerAgentIpc', () => {
  test('invalid renderer capture never reaches AgentBridge', async () => {
    const ipc = new FakeIpcMain()
    const bridge = bridgeMock()
    registerAgentIpc(ipc, bridge)

    await expect(
      ipc.invoke('agent:capture', { content: '绕过契约' }),
    ).rejects.toThrow('invalid agent capture')
    expect(bridge.capture).not.toHaveBeenCalled()
  })

  test('capture returns the durable delivery state', async () => {
    const ipc = new FakeIpcMain()
    const bridge = bridgeMock()
    registerAgentIpc(ipc, bridge)

    await expect(
      ipc.invoke('agent:capture', validCapture()),
    ).resolves.toMatchObject({
      deliveryStatus: 'queued',
      errorCode: 'AGENT_OFFLINE',
    })
  })

  test('validates review and preparation ids and enums', async () => {
    const ipc = new FakeIpcMain()
    const bridge = bridgeMock()
    registerAgentIpc(ipc, bridge)

    await expect(
      ipc.invoke('agent:review-candidate', '../candidate', 'promote'),
    ).rejects.toThrow('invalid candidate id')
    await expect(
      ipc.invoke('agent:review-candidate', 'candidate_1', 'maybe'),
    ).rejects.toThrow('invalid review decision')
    await expect(
      ipc.invoke('agent:update-preparation', 'prep_1', 'running'),
    ).rejects.toThrow('invalid preparation status')
    expect(bridge.reviewCandidate).not.toHaveBeenCalled()
    expect(bridge.updatePreparation).not.toHaveBeenCalled()
  })

  test('typed bridge failures propagate instead of becoming result objects', async () => {
    const ipc = new FakeIpcMain()
    const bridge = bridgeMock()
    const failure = Object.assign(new Error('candidate gone'), {
      code: 'NOT_FOUND',
      retryable: false,
    })
    bridge.reviewCandidate.mockRejectedValueOnce(failure)
    registerAgentIpc(ipc, bridge)

    await expect(
      ipc.invoke('agent:review-candidate', 'candidate_1', 'reject'),
    ).rejects.toBe(failure)
  })

  test('registering twice is rejected', () => {
    const ipc = new FakeIpcMain()
    registerAgentIpc(ipc, bridgeMock())

    expect(() => registerAgentIpc(ipc, bridgeMock())).toThrow(
      'agent IPC already registered',
    )
  })
})

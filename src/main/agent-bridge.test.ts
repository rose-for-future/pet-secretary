import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { mkdtemp, rm } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { AgentBridge, AgentBridgeClientError } from './agent-bridge'
import { AgentOutbox } from './agent-outbox'
import { buildAgentCapture } from '../shared/agent-bridge'

let dir: string

function capture(n = 1) {
  return buildAgentCapture(
    `第 ${n} 条需要交给 Agent 的记录`,
    'manual-paste',
    undefined,
    {
      uuid: () => `12345678-1234-1234-1234-${String(n).padStart(12, '0')}`,
      now: () => new Date('2026-07-26T02:00:00.000Z'),
    },
  )
}

function accepted(id: string) {
  return new Response(JSON.stringify({
    id,
    deliveryStatus: 'accepted',
    processingStatus: 'queued',
    duplicate: false,
    redacted: false,
  }), {
    status: 202,
    headers: { 'content-type': 'application/json' },
  })
}

function snapshotResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'agent-bridge-'))
})

afterEach(async () => {
  vi.useRealTimers()
  await rm(dir, { recursive: true, force: true })
})

describe('AgentBridge capture delivery', () => {
  test('enqueues before POST and acknowledges only after 202', async () => {
    const outbox = new AgentOutbox(dir)
    const event = capture()
    const fetchImpl = vi.fn(async () => {
      expect(await outbox.count()).toBe(1)
      return accepted(event.id)
    })
    const bridge = new AgentBridge({
      baseUrl: 'http://127.0.0.1:8765/api/v1/bridge',
      outbox,
      fetchImpl,
    })

    const result = await bridge.capture(event)

    expect(result.deliveryStatus).toBe('accepted')
    expect(await outbox.count()).toBe(0)
    expect(fetchImpl).toHaveBeenCalledOnce()
  })

  test('offline service leaves the item queued with retry time', async () => {
    const outbox = new AgentOutbox(dir)
    const bridge = new AgentBridge({
      baseUrl: 'http://127.0.0.1:8765/api/v1/bridge',
      outbox,
      now: () => new Date('2026-07-26T02:00:00.000Z'),
      fetchImpl: vi.fn(async () => {
        throw new TypeError('fetch failed')
      }),
    })

    const result = await bridge.capture(capture())
    const [queued] = await outbox.list()

    expect(result).toMatchObject({
      deliveryStatus: 'queued',
      processingStatus: 'queued',
      retryable: true,
      errorCode: 'AGENT_OFFLINE',
    })
    expect(queued.attemptCount).toBe(1)
    expect(queued.nextAttemptAt).toBe('2026-07-26T02:00:05.000Z')
  })

  test('timeout aborts delivery and leaves it queued', async () => {
    const outbox = new AgentOutbox(dir)
    const fetchImpl = vi.fn((_url: URL | RequestInfo, init?: RequestInit) => (
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('aborted', 'AbortError'))
        })
      })
    ))
    const bridge = new AgentBridge({
      baseUrl: 'http://127.0.0.1:8765/api/v1/bridge',
      outbox,
      fetchImpl,
      timeoutMs: 20,
      now: () => new Date('2026-07-26T02:00:00.000Z'),
    })

    const pending = bridge.capture(capture())

    await expect(pending).resolves.toMatchObject({
      deliveryStatus: 'queued',
      errorCode: 'AGENT_TIMEOUT',
    })
    expect(await outbox.count()).toBe(1)
  })

  test('409 conflict is permanent and remains visible', async () => {
    const outbox = new AgentOutbox(dir)
    const bridge = new AgentBridge({
      baseUrl: 'http://127.0.0.1:8765/api/v1/bridge',
      outbox,
      fetchImpl: vi.fn(async () => new Response(JSON.stringify({
        error: {
          code: 'CAPTURE_ID_CONFLICT',
          message: 'conflict',
          retryable: false,
        },
      }), { status: 409 })),
    })

    const result = await bridge.capture(capture())
    const [queued] = await outbox.list()

    expect(result).toMatchObject({
      deliveryStatus: 'queued',
      processingStatus: 'failed',
      retryable: false,
      errorCode: 'CAPTURE_ID_CONFLICT',
    })
    expect(queued.nextAttemptAt).toBe('9999-12-31T23:59:59.999Z')
  })

  test('flush is single-flight and stops after a network failure', async () => {
    const outbox = new AgentOutbox(dir)
    await outbox.enqueue(capture(1))
    await outbox.enqueue(capture(2))
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('offline')
    })
    const bridge = new AgentBridge({
      baseUrl: 'http://127.0.0.1:8765/api/v1/bridge',
      outbox,
      fetchImpl,
      now: () => new Date('2026-07-26T02:00:01.000Z'),
    })

    const first = bridge.flush()
    const second = bridge.flush()

    expect(first).toBe(second)
    await expect(first).resolves.toEqual({ pending: 2 })
    expect(fetchImpl).toHaveBeenCalledOnce()
  })
})

test('snapshot rejects an invalid response contract', async () => {
  const bridge = new AgentBridge({
    baseUrl: 'http://127.0.0.1:8765/api/v1/bridge',
    outbox: new AgentOutbox(dir),
    fetchImpl: vi.fn(async () => snapshotResponse({
      schemaVersion: 2,
      profile: {},
    })),
  })

  await expect(bridge.snapshot()).rejects.toMatchObject({
    code: 'INVALID_RESPONSE',
    retryable: false,
  } satisfies Partial<AgentBridgeClientError>)
})

test('context posts a bounded JSON request and validates the response', async () => {
  const fetchImpl = vi.fn(
    async (_url: URL | RequestInfo, init?: RequestInit) => {
      expect(init?.method).toBe('POST')
      expect(JSON.parse(String(init?.body))).toEqual({
        query: '',
        maxBytes: 4096,
      })
      return snapshotResponse({
        schemaVersion: 1,
        updatedAt: '2026-07-27T02:00:00.000Z',
        memory: '用户喜欢简洁回答',
      })
    },
  )
  const bridge = new AgentBridge({
    baseUrl: 'http://127.0.0.1:8765/api/v1/bridge',
    outbox: new AgentOutbox(dir),
    fetchImpl,
  })

  await expect(bridge.context()).resolves.toEqual({
    schemaVersion: 1,
    updatedAt: '2026-07-27T02:00:00.000Z',
    memory: '用户喜欢简洁回答',
  })
  expect(fetchImpl).toHaveBeenCalledWith(
    'http://127.0.0.1:8765/api/v1/bridge/context',
    expect.any(Object),
  )
})

test('context rejects an invalid response contract', async () => {
  const bridge = new AgentBridge({
    baseUrl: 'http://127.0.0.1:8765/api/v1/bridge',
    outbox: new AgentOutbox(dir),
    fetchImpl: vi.fn(async () => snapshotResponse({
      schemaVersion: 1,
      updatedAt: '2026-07-27T02:00:00.000Z',
      memory: 42,
    })),
  })

  await expect(bridge.context()).rejects.toMatchObject({
    code: 'INVALID_RESPONSE',
    retryable: false,
  } satisfies Partial<AgentBridgeClientError>)
})

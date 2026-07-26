import {
  AgentBridgeError,
  AgentBridgeSnapshot,
  AgentCapture,
  AgentCaptureReceipt,
  AgentPreparation,
  AgentRuntimeContext,
  isAgentBridgeSnapshot,
  isAgentCaptureReceipt,
  isAgentPreparation,
  isAgentRuntimeContext,
} from '../shared/agent-bridge'
import { AgentOutbox, AgentOutboxItem } from './agent-outbox'

export interface AgentBridgeDeps {
  baseUrl: string
  outbox: AgentOutbox
  fetchImpl?: typeof fetch
  now?: () => Date
  timeoutMs?: number
}

type DeliveryOutcome =
  | { receipt: AgentCaptureReceipt; stopFlush: false }
  | { receipt: AgentCaptureReceipt; stopFlush: boolean }

const RETRY_DELAYS_MS = [
  5_000,
  30_000,
  2 * 60_000,
  10 * 60_000,
  30 * 60_000,
]
const NEVER_RETRY = '9999-12-31T23:59:59.999Z'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseError(value: unknown, status: number): AgentBridgeError {
  if (isRecord(value) && isRecord(value.error)) {
    const error = value.error
    if (
      typeof error.code === 'string'
      && typeof error.message === 'string'
      && typeof error.retryable === 'boolean'
    ) {
      return {
        code: error.code,
        message: error.message,
        retryable: error.retryable,
      }
    }
  }
  return {
    code: `HTTP_${status}`,
    message: `Agent bridge returned HTTP ${status}`,
    retryable: status >= 500,
  }
}

export class AgentBridgeClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message)
    this.name = 'AgentBridgeClientError'
  }
}

export class AgentBridge {
  private readonly baseUrl: string
  private readonly outbox: AgentOutbox
  private readonly fetchImpl: typeof fetch
  private readonly now: () => Date
  private readonly timeoutMs: number
  private flushPromise: Promise<{ pending: number }> | null = null

  constructor(deps: AgentBridgeDeps) {
    this.baseUrl = deps.baseUrl.replace(/\/+$/, '')
    this.outbox = deps.outbox
    this.fetchImpl = deps.fetchImpl ?? fetch
    this.now = deps.now ?? (() => new Date())
    this.timeoutMs = deps.timeoutMs ?? 2_000
  }

  async capture(capture: AgentCapture): Promise<AgentCaptureReceipt> {
    await this.outbox.enqueue(capture)
    const item = (await this.outbox.list()).find(
      (candidate) => candidate.capture.id === capture.id,
    )
    if (!item) {
      throw new AgentBridgeClientError(
        'OUTBOX_WRITE_FAILED',
        'Capture was not found after durable enqueue',
        false,
      )
    }
    return (await this.deliver(item)).receipt
  }

  flush(): Promise<{ pending: number }> {
    if (this.flushPromise) return this.flushPromise
    this.flushPromise = this.runFlush().finally(() => {
      this.flushPromise = null
    })
    return this.flushPromise
  }

  async snapshot(): Promise<AgentBridgeSnapshot> {
    const value = await this.requestJson('/snapshot')
    if (!isAgentBridgeSnapshot(value)) {
      throw new AgentBridgeClientError(
        'INVALID_RESPONSE',
        'Agent snapshot did not match schema version 1',
        false,
      )
    }
    return value
  }

  async context(
    query = '',
    maxBytes = 4096,
  ): Promise<AgentRuntimeContext> {
    const value = await this.requestJson('/context', {
      method: 'POST',
      body: JSON.stringify({ query, maxBytes }),
    })
    if (!isAgentRuntimeContext(value)) {
      throw new AgentBridgeClientError(
        'INVALID_RESPONSE',
        'Agent context did not match schema version 1',
        false,
      )
    }
    return value
  }

  async reviewCandidate(
    candidateId: string,
    decision: 'promote' | 'reject',
  ): Promise<AgentBridgeSnapshot> {
    const value = await this.requestJson(
      `/memory-candidates/${encodeURIComponent(candidateId)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({ decision }),
      },
    )
    if (!isAgentBridgeSnapshot(value)) {
      throw new AgentBridgeClientError(
        'INVALID_RESPONSE',
        'Agent review response did not match schema version 1',
        false,
      )
    }
    return value
  }

  async updatePreparation(
    preparationId: string,
    status: 'prepared' | 'dismissed',
  ): Promise<AgentPreparation> {
    const value = await this.requestJson(
      `/preparations/${encodeURIComponent(preparationId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
    )
    if (!isAgentPreparation(value)) {
      throw new AgentBridgeClientError(
        'INVALID_RESPONSE',
        'Agent preparation response did not match schema version 1',
        false,
      )
    }
    return value
  }

  private async runFlush(): Promise<{ pending: number }> {
    const due = await this.outbox.due(this.now())
    for (const item of due) {
      const result = await this.deliver(item)
      if (result.stopFlush) break
    }
    return { pending: await this.outbox.count() }
  }

  private async deliver(item: AgentOutboxItem): Promise<DeliveryOutcome> {
    let response: Response
    try {
      response = await this.fetchWithTimeout(`${this.baseUrl}/captures`, {
        method: 'POST',
        body: JSON.stringify(item.capture),
      })
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'AbortError'
      const code = timedOut ? 'AGENT_TIMEOUT' : 'AGENT_OFFLINE'
      await this.scheduleRetry(item, code)
      return {
        receipt: this.localReceipt(item.capture, true, code),
        stopFlush: true,
      }
    }

    const value = await this.readJson(response)
    if (response.status === 202) {
      if (
        !isAgentCaptureReceipt(value)
        || value.deliveryStatus !== 'accepted'
        || value.id !== item.capture.id
      ) {
        await this.markPermanent(item, 'INVALID_RESPONSE')
        return {
          receipt: this.localReceipt(
            item.capture,
            false,
            'INVALID_RESPONSE',
          ),
          stopFlush: false,
        }
      }
      await this.outbox.ack(item.capture.id)
      return { receipt: value, stopFlush: false }
    }

    const failure = parseError(value, response.status)
    const retryable = failure.retryable || response.status >= 500
    if (retryable) {
      await this.scheduleRetry(item, failure.code)
    } else {
      await this.markPermanent(item, failure.code)
    }
    return {
      receipt: this.localReceipt(item.capture, retryable, failure.code),
      stopFlush: retryable,
    }
  }

  private localReceipt(
    capture: AgentCapture,
    retryable: boolean,
    errorCode: string,
  ): AgentCaptureReceipt {
    return {
      id: capture.id,
      deliveryStatus: 'queued',
      processingStatus: retryable ? 'queued' : 'failed',
      duplicate: false,
      redacted: false,
      retryable,
      errorCode,
    }
  }

  private async scheduleRetry(
    item: AgentOutboxItem,
    code: string,
  ): Promise<void> {
    const delay = RETRY_DELAYS_MS[
      Math.min(item.attemptCount, RETRY_DELAYS_MS.length - 1)
    ]
    await this.outbox.markAttempt(
      item.capture.id,
      new Date(this.now().getTime() + delay).toISOString(),
      code,
    )
  }

  private async markPermanent(
    item: AgentOutboxItem,
    code: string,
  ): Promise<void> {
    await this.outbox.markAttempt(item.capture.id, NEVER_RETRY, code)
  }

  private async requestJson(
    path: string,
    init: RequestInit = {},
  ): Promise<unknown> {
    let response: Response
    try {
      response = await this.fetchWithTimeout(`${this.baseUrl}${path}`, init)
    } catch (error) {
      const timedOut = error instanceof DOMException && error.name === 'AbortError'
      throw new AgentBridgeClientError(
        timedOut ? 'AGENT_TIMEOUT' : 'AGENT_OFFLINE',
        timedOut ? 'Agent bridge request timed out' : 'Agent bridge is offline',
        true,
      )
    }
    const value = await this.readJson(response)
    if (!response.ok) {
      const failure = parseError(value, response.status)
      throw new AgentBridgeClientError(
        failure.code,
        failure.message,
        failure.retryable,
        response.status,
      )
    }
    return value
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      return await this.fetchImpl(url, {
        ...init,
        headers: {
          ...init.headers,
          'content-type': 'application/json',
        },
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    try {
      return await response.json()
    } catch {
      return null
    }
  }
}

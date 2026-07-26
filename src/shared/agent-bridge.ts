export type AgentCaptureKind =
  | 'conversation.note'
  | 'conversation.turn'
  | 'conversation.decision'
  | 'research.interest'
  | 'task.intent'
  | 'profile.signal'

export type AgentPrivacy = 'private' | 'work' | 'shareable'
export type AgentCaptureStatus =
  | 'queued'
  | 'processing'
  | 'processed'
  | 'failed'
  | 'dismissed'

export interface AgentCapture {
  schemaVersion: 1
  id: string
  kind: AgentCaptureKind
  source: 'desktop-assistant'
  content: string
  createdAt: string
  tags: string[]
  privacy: AgentPrivacy
  trace: {
    origin: 'manual-paste' | 'task-detail' | 'voice-turn'
    excerpt: string
    desktopTaskId?: string
  }
}

export interface AgentCaptureReceipt {
  id: string
  deliveryStatus: 'accepted' | 'queued'
  processingStatus: AgentCaptureStatus
  duplicate: boolean
  redacted: boolean
  retryable?: boolean
  errorCode?: string
}

export interface AgentProfileFact {
  id: string
  kind: string
  text: string
  confidence: number
  status: 'confirmed' | 'candidate'
  evidenceCaptureIds: string[]
}

export interface AgentPreparation {
  id: string
  captureId: string
  title: string
  why: string
  status: 'queued' | 'prepared' | 'dismissed'
  createdAt: string
  updatedAt: string
}

export interface AgentCaptureView {
  id: string
  kind: AgentCaptureKind
  privacy: AgentPrivacy
  processingStatus: AgentCaptureStatus
  attemptCount: number
  createdAt: string
  receivedAt: string
  processedAt: string | null
  errorCode: string | null
  redacted: boolean
}

export interface AgentBridgeSnapshot {
  schemaVersion: 1
  updatedAt: string
  profile: {
    confirmed: AgentProfileFact[]
    candidates: AgentProfileFact[]
  }
  preparations: AgentPreparation[]
  captures: AgentCaptureView[]
}

export interface AgentBridgeError {
  code: string
  message: string
  retryable: boolean
}

export interface AgentRuntimeContext {
  schemaVersion: 1
  updatedAt: string
  memory: string
}

const kinds = new Set<AgentCaptureKind>([
  'conversation.note',
  'conversation.turn',
  'conversation.decision',
  'research.interest',
  'task.intent',
  'profile.signal',
])
const privacyLevels = new Set<AgentPrivacy>([
  'private',
  'work',
  'shareable',
])
const captureStatuses = new Set<AgentCaptureStatus>([
  'queued',
  'processing',
  'processed',
  'failed',
  'dismissed',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function exactKeys(
  value: Record<string, unknown>,
  required: string[],
  optional: string[] = [],
): boolean {
  const allowed = new Set([...required, ...optional])
  return required.every((key) => key in value)
    && Object.keys(value).every((key) => allowed.has(key))
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string'
    && value.length > 0
    && Number.isFinite(Date.parse(value))
}

function utf8Length(value: string): number {
  return new TextEncoder().encode(value).length
}

export function isAgentCapture(value: unknown): value is AgentCapture {
  if (!isRecord(value)) return false
  if (!exactKeys(value, [
    'schemaVersion',
    'id',
    'kind',
    'source',
    'content',
    'createdAt',
    'tags',
    'privacy',
    'trace',
  ])) return false
  if (
    value.schemaVersion !== 1
    || typeof value.id !== 'string'
    || !/^evt_[A-Za-z0-9_-]{20,80}$/.test(value.id)
    || typeof value.kind !== 'string'
    || !kinds.has(value.kind as AgentCaptureKind)
    || value.source !== 'desktop-assistant'
    || typeof value.content !== 'string'
    || value.content.trim() !== value.content
    || utf8Length(value.content) < 1
    || utf8Length(value.content) > 16_000
    || !isIsoDate(value.createdAt)
    || !Array.isArray(value.tags)
    || value.tags.length > 20
    || value.tags.some(
      (tag) => typeof tag !== 'string' || tag.length < 1 || tag.length > 40,
    )
    || typeof value.privacy !== 'string'
    || !privacyLevels.has(value.privacy as AgentPrivacy)
    || !isRecord(value.trace)
  ) return false
  const trace = value.trace
  if (!exactKeys(trace, ['origin', 'excerpt'], ['desktopTaskId'])) return false
  const commonTraceIsValid = (
    (
      trace.origin === 'manual-paste'
      || trace.origin === 'task-detail'
      || trace.origin === 'voice-turn'
    )
    && typeof trace.excerpt === 'string'
    && trace.excerpt.length >= 1
    && trace.excerpt.length <= 200
    && value.content.includes(trace.excerpt)
    && (
      trace.desktopTaskId === undefined
      || (
        typeof trace.desktopTaskId === 'string'
        && trace.desktopTaskId.length >= 1
        && trace.desktopTaskId.length <= 128
      )
    )
  )
  if (!commonTraceIsValid) return false
  if (value.kind === 'conversation.turn') {
    if (trace.origin !== 'voice-turn') return false
    let turn: unknown
    try {
      turn = JSON.parse(value.content)
    } catch {
      return false
    }
    return (
      isRecord(turn)
      && exactKeys(turn, ['userText', 'assistantText'])
      && typeof turn.userText === 'string'
      && turn.userText.trim().length > 0
      && typeof turn.assistantText === 'string'
      && turn.assistantText.trim().length > 0
    )
  }
  return trace.origin !== 'voice-turn'
}

export interface CaptureBuilderDeps {
  uuid(): string
  now(): Date
}

export function buildAgentCapture(
  content: string,
  origin: 'manual-paste' | 'task-detail',
  desktopTaskId?: string,
  deps: CaptureBuilderDeps = {
    uuid: () => globalThis.crypto.randomUUID(),
    now: () => new Date(),
  },
): AgentCapture {
  const cleaned = content.trim()
  const capture: AgentCapture = {
    schemaVersion: 1,
    id: `evt_${deps.uuid().replaceAll('-', '')}`,
    kind: origin === 'task-detail' ? 'task.intent' : 'conversation.note',
    source: 'desktop-assistant',
    content: cleaned,
    createdAt: deps.now().toISOString(),
    tags: origin === 'task-detail' ? ['task-detail'] : ['manual'],
    privacy: 'private',
    trace: {
      origin,
      excerpt: cleaned.slice(0, 200),
      ...(desktopTaskId ? { desktopTaskId } : {}),
    },
  }
  if (!isAgentCapture(capture)) {
    throw new Error('Invalid Agent capture content')
  }
  return capture
}

export function buildVoiceTurnCapture(
  userText: string,
  assistantText: string,
  deps: CaptureBuilderDeps = {
    uuid: () => globalThis.crypto.randomUUID(),
    now: () => new Date(),
  },
): AgentCapture {
  const turn = {
    userText: userText.trim(),
    assistantText: assistantText.trim(),
  }
  const content = JSON.stringify(turn)
  const capture: AgentCapture = {
    schemaVersion: 1,
    id: `evt_${deps.uuid().replaceAll('-', '')}`,
    kind: 'conversation.turn',
    source: 'desktop-assistant',
    content,
    createdAt: deps.now().toISOString(),
    tags: ['voice', 'automatic'],
    privacy: 'private',
    trace: {
      origin: 'voice-turn',
      excerpt: content.slice(0, 200),
    },
  }
  if (!isAgentCapture(capture)) {
    throw new Error('Invalid Agent voice turn')
  }
  return capture
}

export function isAgentRuntimeContext(
  value: unknown,
): value is AgentRuntimeContext {
  return (
    isRecord(value)
    && exactKeys(value, ['schemaVersion', 'updatedAt', 'memory'])
    && value.schemaVersion === 1
    && isIsoDate(value.updatedAt)
    && typeof value.memory === 'string'
  )
}

function isProfileFact(value: unknown): value is AgentProfileFact {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string'
    && typeof value.kind === 'string'
    && typeof value.text === 'string'
    && typeof value.confidence === 'number'
    && value.confidence >= 0
    && value.confidence <= 1
    && (value.status === 'confirmed' || value.status === 'candidate')
    && Array.isArray(value.evidenceCaptureIds)
    && value.evidenceCaptureIds.every((id) => typeof id === 'string')
  )
}

export function isAgentPreparation(
  value: unknown,
): value is AgentPreparation {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string'
    && typeof value.captureId === 'string'
    && typeof value.title === 'string'
    && typeof value.why === 'string'
    && (
      value.status === 'queued'
      || value.status === 'prepared'
      || value.status === 'dismissed'
    )
    && isIsoDate(value.createdAt)
    && isIsoDate(value.updatedAt)
  )
}

function isCaptureView(value: unknown): value is AgentCaptureView {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string'
    && typeof value.kind === 'string'
    && kinds.has(value.kind as AgentCaptureKind)
    && typeof value.privacy === 'string'
    && privacyLevels.has(value.privacy as AgentPrivacy)
    && typeof value.processingStatus === 'string'
    && captureStatuses.has(value.processingStatus as AgentCaptureStatus)
    && Number.isInteger(value.attemptCount)
    && (value.attemptCount as number) >= 0
    && isIsoDate(value.createdAt)
    && isIsoDate(value.receivedAt)
    && (value.processedAt === null || isIsoDate(value.processedAt))
    && (value.errorCode === null || typeof value.errorCode === 'string')
    && typeof value.redacted === 'boolean'
  )
}

export function isAgentBridgeSnapshot(
  value: unknown,
): value is AgentBridgeSnapshot {
  if (!isRecord(value) || value.schemaVersion !== 1) return false
  if (!isIsoDate(value.updatedAt) || !isRecord(value.profile)) return false
  const profile = value.profile
  return (
    Array.isArray(profile.confirmed)
    && profile.confirmed.every(isProfileFact)
    && Array.isArray(profile.candidates)
    && profile.candidates.every(isProfileFact)
    && Array.isArray(value.preparations)
    && value.preparations.every(isAgentPreparation)
    && Array.isArray(value.captures)
    && value.captures.every(isCaptureView)
  )
}

export function isAgentCaptureReceipt(
  value: unknown,
): value is AgentCaptureReceipt {
  if (!isRecord(value)) return false
  return (
    typeof value.id === 'string'
    && (
      value.deliveryStatus === 'accepted'
      || value.deliveryStatus === 'queued'
    )
    && typeof value.processingStatus === 'string'
    && captureStatuses.has(value.processingStatus as AgentCaptureStatus)
    && typeof value.duplicate === 'boolean'
    && typeof value.redacted === 'boolean'
    && (value.retryable === undefined || typeof value.retryable === 'boolean')
    && (value.errorCode === undefined || typeof value.errorCode === 'string')
  )
}

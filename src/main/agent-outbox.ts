import {
  copyFile,
  mkdir,
  open,
  readFile,
  rename,
} from 'fs/promises'
import { join } from 'path'
import {
  AgentCapture,
  isAgentCapture,
} from '../shared/agent-bridge'

export interface AgentOutboxItem {
  capture: AgentCapture
  attemptCount: number
  nextAttemptAt: string
  lastErrorCode?: string
}

interface AgentOutboxFile {
  schemaVersion: 1
  items: AgentOutboxItem[]
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function isOutboxItem(value: unknown): value is AgentOutboxItem {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const item = value as Record<string, unknown>
  const keys = Object.keys(item)
  return (
    keys.every((key) => [
      'capture',
      'attemptCount',
      'nextAttemptAt',
      'lastErrorCode',
    ].includes(key))
    && isAgentCapture(item.capture)
    && Number.isInteger(item.attemptCount)
    && (item.attemptCount as number) >= 0
    && isIsoDate(item.nextAttemptAt)
    && (
      item.lastErrorCode === undefined
      || typeof item.lastErrorCode === 'string'
    )
  )
}

function parseOutbox(raw: string): AgentOutboxFile | null {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>
    if (
      typeof value !== 'object'
      || value === null
      || value.schemaVersion !== 1
      || !Array.isArray(value.items)
      || !value.items.every(isOutboxItem)
    ) {
      return null
    }
    return value as unknown as AgentOutboxFile
  } catch {
    return null
  }
}

export class AgentOutbox {
  private readonly filePath: string
  private readonly backupPath: string
  private readonly tempPath: string
  private mutationChain: Promise<void> = Promise.resolve()

  constructor(private readonly baseDir: string) {
    this.filePath = join(baseDir, 'agent-bridge-outbox.json')
    this.backupPath = `${this.filePath}.bak`
    this.tempPath = `${this.filePath}.tmp`
  }

  async enqueue(capture: AgentCapture): Promise<void> {
    return this.mutate(async () => {
      const data = await this.load()
      const existing = data.items.find((item) => item.capture.id === capture.id)
      if (existing) {
        if (JSON.stringify(existing.capture) !== JSON.stringify(capture)) {
          throw new Error(`outbox id conflict: ${capture.id}`)
        }
        return
      }
      if (!isAgentCapture(capture)) {
        throw new Error('invalid outbox capture')
      }
      data.items.push({
        capture,
        attemptCount: 0,
        nextAttemptAt: capture.createdAt,
      })
      await this.persist(data)
    })
  }

  async ack(id: string): Promise<void> {
    return this.mutate(async () => {
      const data = await this.load()
      const items = data.items.filter((item) => item.capture.id !== id)
      if (items.length === data.items.length) return
      await this.persist({ schemaVersion: 1, items })
    })
  }

  async markAttempt(
    id: string,
    nextAttemptAt: string,
    lastErrorCode?: string,
  ): Promise<void> {
    if (!isIsoDate(nextAttemptAt)) {
      throw new Error('invalid next attempt date')
    }
    return this.mutate(async () => {
      const data = await this.load()
      const item = data.items.find((candidate) => candidate.capture.id === id)
      if (!item) return
      item.attemptCount += 1
      item.nextAttemptAt = nextAttemptAt
      if (lastErrorCode) item.lastErrorCode = lastErrorCode
      else delete item.lastErrorCode
      await this.persist(data)
    })
  }

  async list(): Promise<AgentOutboxItem[]> {
    await this.mutationChain
    return structuredClone((await this.load()).items)
  }

  async due(now: Date): Promise<AgentOutboxItem[]> {
    const timestamp = now.getTime()
    return (await this.list()).filter(
      (item) => Date.parse(item.nextAttemptAt) <= timestamp,
    )
  }

  async count(): Promise<number> {
    return (await this.list()).length
  }

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutationChain.then(operation)
    this.mutationChain = result.then(
      () => undefined,
      () => undefined,
    )
    return result
  }

  private async load(): Promise<AgentOutboxFile> {
    const primary = await this.readValid(this.filePath)
    if (primary) return primary
    const backup = await this.readValid(this.backupPath)
    if (backup) return backup
    return { schemaVersion: 1, items: [] }
  }

  private async readValid(path: string): Promise<AgentOutboxFile | null> {
    try {
      return parseOutbox(await readFile(path, 'utf8'))
    } catch {
      return null
    }
  }

  private async persist(data: AgentOutboxFile): Promise<void> {
    await mkdir(this.baseDir, { recursive: true })
    const handle = await open(this.tempPath, 'w')
    try {
      await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }

    if (await this.readValid(this.filePath)) {
      await copyFile(this.filePath, this.backupPath)
    }
    await rename(this.tempPath, this.filePath)
  }
}

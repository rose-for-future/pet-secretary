import {
  buildVoiceTurnCapture,
} from '../shared/agent-bridge'
import type {
  AgentCapture,
  CaptureBuilderDeps,
} from '../shared/agent-bridge'

type CaptureSubmitter = (capture: AgentCapture) => Promise<unknown>

const defaultDeps: CaptureBuilderDeps = {
  uuid: () => globalThis.crypto.randomUUID(),
  now: () => new Date(),
}

export class VoiceTurnMemory {
  private pendingUsers: string[] = []

  constructor(
    private readonly submit: CaptureSubmitter,
    private readonly deps: CaptureBuilderDeps = defaultDeps,
  ) {}

  begin(userText: string): boolean {
    const cleaned = userText.trim()
    if (!cleaned) return false
    this.pendingUsers.push(cleaned)
    return true
  }

  interrupt(): void {
    this.pendingUsers = []
  }

  async complete(assistantText: string): Promise<boolean> {
    const cleaned = assistantText.trim()
    if (!cleaned) return false
    const userText = this.pendingUsers.shift()
    if (!userText) return false
    await this.submit(
      buildVoiceTurnCapture(userText, cleaned, this.deps),
    )
    return true
  }
}

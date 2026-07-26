import type { AgentRuntimeContext } from '../shared/agent-bridge'

type ContextLoader = () => Promise<AgentRuntimeContext>

export class AgentMemoryContext {
  private memory = ''
  private refreshPromise: Promise<string> | null = null

  constructor(private readonly load: ContextLoader) {}

  current(): string {
    return this.memory
  }

  refresh(): Promise<string> {
    if (this.refreshPromise) return this.refreshPromise
    const pending = this.load()
      .then((context) => {
        this.memory = context.memory
        return this.memory
      })
      .catch(() => this.memory)
    const finalized = pending.finally(() => {
      if (this.refreshPromise === finalized) this.refreshPromise = null
    })
    this.refreshPromise = finalized
    return finalized
  }
}

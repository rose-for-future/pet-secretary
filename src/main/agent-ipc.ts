import {
  AgentCapture,
  AgentCaptureReceipt,
  isAgentCapture,
} from '../shared/agent-bridge'

interface IpcMainLike {
  handle(
    channel: string,
    listener: (event: unknown, ...args: unknown[]) => unknown,
  ): void
}

export interface AgentBridgeLike {
  capture(capture: AgentCapture): Promise<AgentCaptureReceipt>
  flush(): Promise<unknown>
  snapshot(): Promise<unknown>
  reviewCandidate(id: string, decision: 'promote' | 'reject'): Promise<unknown>
  updatePreparation(
    id: string,
    status: 'prepared' | 'dismissed',
  ): Promise<unknown>
}

const registered = new WeakSet<object>()
const SAFE_ID = /^[A-Za-z0-9_-]{1,128}$/

function validId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID.test(value)
}

export function registerAgentIpc(
  ipcMain: IpcMainLike,
  bridge: AgentBridgeLike,
): void {
  if (registered.has(ipcMain)) {
    throw new Error('agent IPC already registered')
  }
  registered.add(ipcMain)

  ipcMain.handle('agent:capture', async (_event, value) => {
    if (!isAgentCapture(value)) {
      throw new Error('invalid agent capture')
    }
    return bridge.capture(value)
  })

  ipcMain.handle('agent:flush', async () => bridge.flush())
  ipcMain.handle('agent:snapshot', async () => bridge.snapshot())

  ipcMain.handle(
    'agent:review-candidate',
    async (_event, candidateId, decision) => {
      if (!validId(candidateId)) {
        throw new Error('invalid candidate id')
      }
      if (decision !== 'promote' && decision !== 'reject') {
        throw new Error('invalid review decision')
      }
      return bridge.reviewCandidate(candidateId, decision)
    },
  )

  ipcMain.handle(
    'agent:update-preparation',
    async (_event, preparationId, status) => {
      if (!validId(preparationId)) {
        throw new Error('invalid preparation id')
      }
      if (status !== 'prepared' && status !== 'dismissed') {
        throw new Error('invalid preparation status')
      }
      return bridge.updatePreparation(preparationId, status)
    },
  )
}

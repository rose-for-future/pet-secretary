import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { AgentOutbox } from './agent-outbox'
import { buildAgentCapture } from '../shared/agent-bridge'

let dir: string

function capture(n: number) {
  return buildAgentCapture(
    `第 ${n} 条桌面助手与 Agent 协作记录`,
    'manual-paste',
    undefined,
    {
      uuid: () => `12345678-1234-1234-1234-${String(n).padStart(12, '0')}`,
      now: () => new Date('2026-07-26T02:00:00.000Z'),
    },
  )
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'agent-outbox-'))
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('AgentOutbox', () => {
  test('persists enqueued capture across instances', async () => {
    const first = new AgentOutbox(dir)
    await first.enqueue(capture(1))

    const reopened = new AgentOutbox(dir)

    expect((await reopened.list()).map((item) => item.capture.id)).toEqual([
      capture(1).id,
    ])
  })

  test('ack removes only the exact accepted id', async () => {
    const outbox = new AgentOutbox(dir)
    await outbox.enqueue(capture(1))
    await outbox.enqueue(capture(2))

    await outbox.ack(capture(1).id)

    expect((await outbox.list()).map((item) => item.capture.id)).toEqual([
      capture(2).id,
    ])
  })

  test('same payload is idempotent but same id conflict throws', async () => {
    const outbox = new AgentOutbox(dir)
    const original = capture(1)
    await outbox.enqueue(original)
    await outbox.enqueue(original)

    await expect(
      outbox.enqueue({ ...original, content: '被修改的内容' }),
    ).rejects.toThrow('outbox id conflict')
    expect(await outbox.count()).toBe(1)
  })

  test('corrupt primary recovers from backup', async () => {
    const outbox = new AgentOutbox(dir)
    await outbox.enqueue(capture(1))
    await outbox.enqueue(capture(2))
    await writeFile(join(dir, 'agent-bridge-outbox.json'), '{ bad', 'utf8')

    const recovered = new AgentOutbox(dir)

    expect((await recovered.list()).map((item) => item.capture.id)).toEqual([
      capture(1).id,
    ])
  })

  test('concurrent mutations serialize without dropping captures', async () => {
    const outbox = new AgentOutbox(dir)

    await Promise.all(
      Array.from({ length: 20 }, (_, index) => outbox.enqueue(capture(index))),
    )

    expect(await outbox.count()).toBe(20)
    const raw = JSON.parse(
      await readFile(join(dir, 'agent-bridge-outbox.json'), 'utf8'),
    )
    expect(raw.schemaVersion).toBe(1)
    expect(raw.items).toHaveLength(20)
  })
})

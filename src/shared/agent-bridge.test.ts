import { describe, expect, test } from 'vitest'
import {
  buildAgentCapture,
  buildVoiceTurnCapture,
  isAgentBridgeSnapshot,
  isAgentCapture,
  isAgentRuntimeContext,
} from './agent-bridge'
import captureFixture from './fixtures/bridge-capture-v1.json'
import snapshotFixture from './fixtures/bridge-snapshot-v1.json'

const validCapture = {
  schemaVersion: 1,
  id: 'evt_01J5T9M6EV4H8C3D7K2QPX0RZN',
  kind: 'research.interest',
  source: 'desktop-assistant',
  content: '我想了解桌面助手怎么和自制 Agent 连接。',
  createdAt: '2026-07-26T10:00:00+08:00',
  tags: ['agent'],
  privacy: 'private',
  trace: {
    origin: 'manual-paste',
    excerpt: '桌面助手怎么和自制 Agent 连接',
  },
}

describe('agent bridge capture contract', () => {
  test('accepts the shared golden fixtures', () => {
    expect(isAgentCapture(captureFixture)).toBe(true)
    expect(isAgentBridgeSnapshot(snapshotFixture)).toBe(true)
  })

  test('accepts the version 1 fixture', () => {
    expect(isAgentCapture(validCapture)).toBe(true)
  })

  test('rejects unknown version, missing trace, and unrelated excerpt', () => {
    expect(isAgentCapture({ ...validCapture, schemaVersion: 2 })).toBe(false)
    const { trace: _trace, ...missingTrace } = validCapture
    expect(isAgentCapture(missingTrace)).toBe(false)
    expect(
      isAgentCapture({
        ...validCapture,
        trace: { ...validCapture.trace, excerpt: '不存在' },
      }),
    ).toBe(false)
  })

  test('builds stable-shape captures without timestamp-only ids', () => {
    const capture = buildAgentCapture(
      '  桌面助手连接 Agent  ',
      'manual-paste',
      undefined,
      {
        uuid: () => '12345678-1234-1234-1234-123456789abc',
        now: () => new Date('2026-07-26T02:00:00.000Z'),
      },
    )
    expect(capture.id).toBe('evt_12345678123412341234123456789abc')
    expect(capture.content).toBe('桌面助手连接 Agent')
    expect(capture.createdAt).toBe('2026-07-26T02:00:00.000Z')
    expect(isAgentCapture(capture)).toBe(true)
  })

  test('builds a strict automatic voice-turn capture', () => {
    const capture = buildVoiceTurnCapture(
      ' 我喜欢简洁回答 ',
      ' 好，我会说短一点。 ',
      {
        uuid: () => '12345678-1234-1234-1234-123456789abc',
        now: () => new Date('2026-07-27T02:00:00.000Z'),
      },
    )

    expect(capture.kind).toBe('conversation.turn')
    expect(capture.trace.origin).toBe('voice-turn')
    expect(capture.tags).toEqual(['voice', 'automatic'])
    expect(JSON.parse(capture.content)).toEqual({
      userText: '我喜欢简洁回答',
      assistantText: '好，我会说短一点。',
    })
    expect(isAgentCapture(capture)).toBe(true)
  })

  test('voice-turn contract rejects malformed or mismatched payloads', () => {
    const capture = buildVoiceTurnCapture('用户文本', '助手文本', {
      uuid: () => '12345678-1234-1234-1234-123456789abc',
      now: () => new Date('2026-07-27T02:00:00.000Z'),
    })

    expect(isAgentCapture({
      ...capture,
      content: JSON.stringify({ userText: '缺少助手' }),
    })).toBe(false)
    expect(isAgentCapture({
      ...capture,
      trace: { ...capture.trace, origin: 'manual-paste' },
    })).toBe(false)
    expect(() => buildVoiceTurnCapture(' ', '助手文本')).toThrow(
      'Invalid Agent voice turn',
    )
  })
})

test('runtime context guard is exact and bounded to the v1 shape', () => {
  const context = {
    schemaVersion: 1,
    updatedAt: '2026-07-27T02:00:00.000Z',
    memory: '用户喜欢简洁回答',
  }

  expect(isAgentRuntimeContext(context)).toBe(true)
  expect(isAgentRuntimeContext({ ...context, schemaVersion: 2 })).toBe(false)
  expect(isAgentRuntimeContext({ ...context, extra: true })).toBe(false)
  expect(isAgentRuntimeContext({ ...context, memory: 1 })).toBe(false)
})

test('snapshot guard validates nested status enums', () => {
  const snapshot = {
    schemaVersion: 1,
    updatedAt: '2026-07-26T02:00:00.000Z',
    profile: {
      confirmed: [],
      candidates: [
        {
          id: 'candidate-1',
          kind: 'goal',
          text: '建立协作方式',
          confidence: 0.8,
          status: 'candidate',
          evidenceCaptureIds: [validCapture.id],
        },
      ],
    },
    preparations: [
      {
        id: 'prep-1',
        captureId: validCapture.id,
        title: '整理方案',
        why: '用户需要',
        status: 'queued',
        createdAt: '2026-07-26T02:00:00.000Z',
        updatedAt: '2026-07-26T02:00:00.000Z',
      },
    ],
    captures: [
      {
        id: validCapture.id,
        kind: 'research.interest',
        privacy: 'private',
        processingStatus: 'processed',
        attemptCount: 1,
        createdAt: '2026-07-26T02:00:00.000Z',
        receivedAt: '2026-07-26T02:00:01.000Z',
        processedAt: '2026-07-26T02:00:02.000Z',
        errorCode: null,
        redacted: false,
      },
    ],
  }
  expect(isAgentBridgeSnapshot(snapshot)).toBe(true)
  expect(
    isAgentBridgeSnapshot({
      ...snapshot,
      preparations: [{ ...snapshot.preparations[0], status: 'running' }],
    }),
  ).toBe(false)
})

import { describe, expect, test } from 'vitest'
import { captureStatusLabel, deliveryStatusLabel } from './agent-view'

describe('Agent panel labels', () => {
  test('distinguishes local queue from Agent acceptance', () => {
    expect(deliveryStatusLabel({
      id: 'evt_12345678901234567890',
      deliveryStatus: 'queued',
      processingStatus: 'queued',
      duplicate: false,
      redacted: false,
      retryable: true,
      errorCode: 'AGENT_OFFLINE',
    })).toBe('已安全保存在本机，Agent 恢复后可重试')
    expect(deliveryStatusLabel({
      id: 'evt_12345678901234567890',
      deliveryStatus: 'accepted',
      processingStatus: 'queued',
      duplicate: false,
      redacted: true,
    })).toBe('Agent 已接收，并已隐藏敏感信息')
    expect(deliveryStatusLabel({
      id: 'evt_12345678901234567890',
      deliveryStatus: 'accepted',
      processingStatus: 'queued',
      duplicate: false,
      redacted: false,
    })).toBe('Agent 已接收，等待处理')
  })

  test('uses readable capture states', () => {
    expect(captureStatusLabel('processed')).toBe('已处理')
    expect(captureStatusLabel('failed')).toBe('处理失败')
  })
})

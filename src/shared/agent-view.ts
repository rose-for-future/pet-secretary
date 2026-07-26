import type {
  AgentCaptureReceipt,
  AgentCaptureStatus,
} from './agent-bridge'

export function captureStatusLabel(status: AgentCaptureStatus): string {
  return {
    queued: '等待处理',
    processing: '处理中',
    processed: '已处理',
    failed: '处理失败',
    dismissed: '已忽略',
  }[status]
}

export function deliveryStatusLabel(receipt: AgentCaptureReceipt): string {
  if (receipt.deliveryStatus === 'queued') {
    if (receipt.retryable) {
      return '已安全保存在本机，Agent 恢复后可重试'
    }
    return `已保存在本机，但 Agent 拒绝接收（${receipt.errorCode ?? '未知错误'}）`
  }
  if (receipt.redacted) {
    return 'Agent 已接收，并已隐藏敏感信息'
  }
  if (receipt.duplicate) return 'Agent 已接收过这条记录'
  return receipt.processingStatus === 'queued'
    ? 'Agent 已接收，等待处理'
    : 'Agent 已接收'
}

import { describe, it, expect } from 'vitest'
import { networkHint } from './error-hint'

// 把底层错误翻成给用户的可读提示：连接级失败（多半是本机代理把 dashscope 挡了）给明确可操作提示，
// 其它错误给通用提示，且【不能】把非网络错误误报成代理。
describe('networkHint', () => {
  describe('连接级失败 → 提示疑似代理', () => {
    const conn = [
      'SSL_connect: ECONNRESET',
      'write EPROTO ... SSL routines',
      'Omni 连接超时',
      'Omni 所有真实 IP 均连接失败',
      'fetch failed',
      'getaddrinfo ENOTFOUND dashscope.aliyuncs.com',
      'connect ETIMEDOUT 8.140.0.1:443',
      'socket hang up'
    ]
    it.each(conn)('「%s」→ 含"代理"提示', (m) => {
      expect(networkHint(new Error(m))).toContain('代理')
    })
  })

  describe('非网络错误 → 通用提示，不误报代理', () => {
    it('JSON 解析错误', () => {
      const m = networkHint(new Error('Unexpected token < in JSON'))
      expect(m).not.toContain('代理')
      expect(m.length).toBeGreaterThan(0)
    })
    it('HTTP 401 鉴权（是 key 问题，不是代理）', () => {
      expect(networkHint(new Error('brain HTTP 401: invalid_api_key'))).not.toContain('代理')
    })
  })

  it('非 Error 入参也不崩', () => {
    expect(typeof networkHint('fetch failed')).toBe('string')
    expect(typeof networkHint(null)).toBe('string')
  })
})

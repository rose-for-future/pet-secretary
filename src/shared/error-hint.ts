// 把底层网络/连接错误翻成给用户的可读提示。
// 连接级失败（TLS 被 reset、超时、DNS 失败、所有真实 IP 连不上…）在本机几乎都是代理(VPN)
// 把 dashscope 分流到境外/挡掉导致的 → 给明确可操作提示；其它错误（HTTP 4xx、解析等）给通用提示。
const CONN_KEYS = [
  'fetch failed', 'econnreset', 'etimedout', 'enotfound', 'ehostunreach',
  'econnrefused', 'eai_again', 'eproto', 'socket hang up', 'ssl', 'tls',
  'network', 'timeout', '连接超时', '连接失败', 'getaddrinfo'
]

/** 给用户听/看的错误提示：疑似代理 → 明确指路；否则通用。 */
export function networkHint(err: unknown): string {
  const msg = (err instanceof Error ? err.message : String(err ?? '')).toLowerCase()
  if (CONN_KEYS.some((k) => msg.includes(k))) {
    return '连不上服务器喵…多半是代理(VPN)把阿里云 dashscope 挡了，关掉 TUN 或给它加直连再试～'
  }
  return '呜，刚才那条没弄成，再说一次试试喵？'
}

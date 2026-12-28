export function keywords(topic: string) {
  const text = topic.trim().replace(/^(?:如何评价|怎么看待|怎么看|聊聊|搜一下|查一下)\s*/u, '').replace(/[？?！!。]+$/u, '')
  return text.replace(/鸣朝/gu, '鸣潮')
    .replace(/^(?:评价一下|评价|点评)\s+|\s+(?:评价|点评|怎么看|怎么样|如何评价)$/gu, '')
    .replace(/(流水榜|流水|畅销榜|榜单|强度|卡池|配队|剧情)\s*(?:下滑|下降|上涨|暴跌|掉了?|如何|怎么样)?$/u, ' $1')
    .trim().replace(/\s+/gu, ' ') || topic.trim()
}

const origin = 'https://tieba.baidu.com'

export function searchUrl(bar: string, query: string) {
  const url = new URL('/f/search/res', origin)
  url.search = new URLSearchParams({ ie: 'utf-8', isnew: '1', kw: bar.trim(), qw: query.trim() }).toString()
  return url.href
}

export function threadId(value: string) {
  if (/^[1-9]\d{0,19}$/.test(value)) return value
  const link = URL.parse(value)
  const tid = link?.pathname.match(/^\/p\/([1-9]\d{0,19})\/?$/)?.[1]
  if (!tid || link?.origin !== origin || link.username || link.password) throw new Error('Invalid Tieba ID or thread URL')
  return tid
}

export function browserSearch(forum: string, topic: string) {
  const bar = forum.trim()
  const query = keywords(topic)
  if (!bar || bar.length > 60 || !query || query.length > 80) throw new Error('Invalid forum or topic')
  return { status: 'sidebar_requested', bar, query, browserUrl: searchUrl(bar, query) }
}
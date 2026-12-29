export function keywords(topic: string) {
  return topic.trim().replace(/\s+/gu, ' ')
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
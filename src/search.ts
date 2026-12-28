import { parse } from 'node-html-parser'

export type Hit = { tid: string, title: string, url: string, snippet: string }
export type SearchPage = {
  status: 'ok' | 'blocked' | 'unavailable'
  reason?: 'verification' | 'login' | 'forbidden' | 'rate_limit' | 'redirect' | 'http_error' | 'unknown_page' | 'network' | 'too_large'
  hits: Hit[]
}

export function keywords(topic: string) {
  const text = topic.trim().replace(/^(?:如何评价|怎么看待|怎么看|聊聊|搜一下|查一下)\s*/u, '').replace(/[？?！!。]+$/u, '')
  return text.replace(/鸣朝/gu, '鸣潮')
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

export function parseSearch(html: string, forum: string): SearchPage {
  const doc = parse(html)
  const title = doc.querySelector('title')?.text ?? ''
  if (/安全验证|访问验证/u.test(title)) return { status: 'blocked', reason: 'verification', hits: [] }
  if (/登录百度|百度登录/u.test(title)) return { status: 'blocked', reason: 'login', hits: [] }
  const rows = doc.querySelectorAll('.s_post')
  const hits = new Map<string, Hit>()
  let recognized = false
  for (const row of rows) {
    const anchor = row.querySelector('.p_title a, a.p_title')
    const href = anchor?.getAttribute('href')
    const label = anchor?.text.trim()
    const bar = row.querySelector('a.p_forum, .p_forum a, a[href*="/f?kw="]')
    if (!label || !href || !bar) continue
    const link = URL.parse(href, origin)
    const tid = link?.pathname.match(/^\/p\/([1-9]\d{0,19})\/?$/)?.[1]
    if (!tid || link?.origin !== origin) continue
    recognized = true
    const name = URL.parse(bar.getAttribute('href') ?? '', origin)?.searchParams.get('kw') || bar.text.trim()
    if (![forum, `${forum}吧`].some(value => value.toLowerCase() === name.toLowerCase())) continue
    if (!hits.has(tid)) hits.set(tid, { tid, title: label.slice(0, 160), url: `${origin}/p/${tid}`,
      snippet: (row.querySelector('.p_content')?.text ?? '').replace(/\s+/gu, ' ').trim().slice(0, 220) })
  }
  const empty = !rows.length && /没有找到相关|没有搜到相关|未找到相关|抱歉，没有找到/u.test(doc.text)
  if (!recognized && !empty) return { status: 'unavailable', reason: 'unknown_page', hits: [] }
  return { status: 'ok', hits: [...hits.values()] }
}

export async function searchForum(bar: string, query: string, cookie: string): Promise<SearchPage> {
  const url = new URL(searchUrl(bar, query))
  try {
    const response = await fetch(url, { headers: { Cookie: cookie }, redirect: 'manual', signal: AbortSignal.timeout(4500) })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      const status = response.status
      if (status === 401) return { status: 'blocked', reason: 'login', hits: [] }
      if (status === 403) return { status: 'blocked', reason: 'forbidden', hits: [] }
      if (status === 429) return { status: 'blocked', reason: 'rate_limit', hits: [] }
      return { status: 'unavailable', reason: status >= 300 && status < 400 ? 'redirect' : 'http_error', hits: [] }
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.byteLength
      if (size > 1_500_000) return { status: 'unavailable', reason: 'too_large', hits: [] }
      chunks.push(Buffer.from(chunk))
    }
    return parseSearch(Buffer.concat(chunks).toString('utf8'), bar)
  } catch {
    return { status: 'unavailable', reason: 'network', hits: [] }
  }
}
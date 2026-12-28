import { parse } from 'node-html-parser'

export type Hit = { tid: string, title: string, url: string, snippet: string }
export type SearchPage = { status: 'ok' | 'blocked' | 'unavailable', hits: Hit[] }

export function keywords(topic: string) {
  const text = topic.trim().replace(/^(?:如何评价|怎么看待|怎么看|聊聊|搜一下|查一下)\s*/u, '').replace(/[？?！!。]+$/u, '')
  return text.replace(/(流水|强度|卡池|配队|剧情)(?:下滑|下降|上涨|暴跌|如何|怎么样)?$/u, ' $1').trim().replace(/\s+/gu, ' ') || topic.trim()
}

const origin = 'https://tieba.baidu.com'

export function parseSearch(html: string, forum: string): SearchPage {
  const doc = parse(html)
  const title = doc.querySelector('title')?.text ?? ''
  if (/安全验证|访问验证|登录百度/u.test(title)) return { status: 'blocked', hits: [] }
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
  return { status: recognized || empty ? 'ok' : 'unavailable', hits: [...hits.values()] }
}

export async function searchForum(bar: string, query: string, cookie: string): Promise<SearchPage> {
  const url = new URL('/f/search/res', origin)
  url.search = new URLSearchParams({ ie: 'utf-8', isnew: '1', kw: bar, qw: query, pn: '1', rn: '20', only_thread: '0' }).toString()
  try {
    const response = await fetch(url, { headers: { Cookie: cookie }, redirect: 'manual', signal: AbortSignal.timeout(4500) })
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      return { status: [301, 302, 401, 403, 429].includes(response.status) ? 'blocked' : 'unavailable', hits: [] }
    }
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.byteLength
      if (size > 1_500_000) return { status: 'unavailable', hits: [] }
      chunks.push(Buffer.from(chunk))
    }
    return parseSearch(Buffer.concat(chunks).toString('utf8'), bar)
  } catch {
    return { status: 'unavailable', hits: [] }
  }
}
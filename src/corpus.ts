import type { createTieba } from './tieba.ts'
import { keywords, searchUrl, type Hit } from './search.ts'

type Client = ReturnType<typeof createTieba>
type Thread = Pick<Hit, 'title' | 'url' | 'tid'> & { snippet?: string }
type Turn = { floor: number, text: string, replies: string[] }
type Sample = { title: string, url: string, collectedAt: string, turns: Turn[], snippet?: string }

const adminTitle = /^(?:【|\[)?(?:本吧|新版|最新)?[吧版]规|[吧版]规(?:与公告|汇总|公示|修订|及处罚)|吧务(?:公告|公示|招募)|举报申诉|申诉专[帖贴]|公告汇总|水楼签到|签到专[帖贴]/u
const adminLine = /本层预留|请勿回复|举报申诉专[帖贴]|省流摘要及补充说明|公告链接|本吧禁止|违反吧规/u
const filler = /^(?:支持|智齿|顶+|水|签到|打卡|回复|路过|前排|蹲|插眼|\+1|[\s\p{P}]+)$/u

function expression(text: string) {
  return text.replace(/\[[^\[\]\s]{1,8}\]/gu, ' ').replace(/^回复\s*[:：]\s*/u, '').trim()
}

function conversational(text: string) {
  const plain = expression(text)
  return plain.length > 0 && !filler.test(plain) && !adminLine.test(plain)
}

function clean(text: string) {
  return text.replace(/\[图片\]|https?:\/\/\S+|@[^\s:：]+/gu, ' ').replace(/\s+/gu, ' ').trim().replace(/^回复\s*[:：]\s*/u, '').slice(0, 220)
}

async function sample(client: Client, thread: Thread) {
  const { posts } = await client.read(thread.tid)
  const turns: Turn[] = []
  const seen = new Set<string>()
  let attempted = false
  let partial = false
  for (const post of posts) {
    const text = clean(post.content)
    if (!conversational(text) || seen.has(text)) continue
    seen.add(text)
    const replies: string[] = []
    if (!attempted && post.subReplyCount && post.id) {
      attempted = true
      try {
        const nested = await client.replies(thread.tid, post.id)
        for (const reply of nested.replies) {
          const content = clean(reply.content)
          if (!conversational(content) || seen.has(content)) continue
          seen.add(content)
          replies.push(content)
          if (replies.length === 4) break
        }
      } catch { partial = true }
    }
    turns.push({ floor: post.floor, text, replies })
  }
  return { partial, data: { title: thread.title, url: thread.url, collectedAt: new Date().toISOString(), turns,
    ...(thread.snippet ? { snippet: clean(thread.snippet) } : {}) } }
}

function lines(sample: Sample) {
  return sample.turns.flatMap(turn => [turn.text, ...turn.replies])
}

function exchanges(item: Sample, matches: (text: string) => boolean) {
  const pairs = item.turns.flatMap(turn => turn.replies.map(reply => ({
    floor: turn.floor, prompt: turn.text, reply,
  })))
  const candidates = pairs.length ? pairs : item.turns.filter(turn => turn.floor > 1).map(turn => ({
    floor: turn.floor, prompt: item.title, reply: turn.text,
  }))
  const score = (pair: typeof candidates[number]) =>
    Number(matches(pair.prompt) || matches(pair.reply)) * 2 + Number(pair.reply.length <= 60)
  return candidates.sort((left, right) => score(right) - score(left)).slice(0, 2)
}

function describe(samples: Sample[], topic: string) {
  const phrases = new Map<string, number>()
  let count = 0
  for (const item of samples) {
    const snippets = lines(item)
    count += snippets.length
    const parts = snippets.flatMap(text => expression(text).split(/[\s，。！？、,.!?；：]+/u))
    for (const part of new Set(parts)) {
      if (part.length >= 2 && part.length <= 10 && !filler.test(part)) phrases.set(part, (phrases.get(part) ?? 0) + 1)
    }
  }
  const matches = matcher(topic)
  const relevant = samples.filter(item => matches(`${item.title} ${item.snippet ?? ''}`) ||
    item.turns.some(turn => matches([item.title, turn.text, ...turn.replies].join(' '))))
  const styleExamples = []
  for (const item of topic && relevant.length ? relevant : samples) {
    const dialogue = exchanges(item, matches)
    if (dialogue.length) styleExamples.push({ url: item.url, dialogue })
    if (styleExamples.length === 5) break
  }
  return {
    sampledThreads: samples.length, sampledMessages: count,
    repeatedAcrossThreads: [...phrases].filter(([, total]) => total > 1).sort((left, right) => right[1] - left[1]).slice(0, 10),
    styleExamples,
    matchingThreads: relevant.length,
    discussions: relevant.slice(0, 4).map(item => ({ ...item, turns: item.turns.slice().sort((left, right) =>
      Number(matches([item.title, right.text, ...right.replies].join(' '))) - Number(matches([item.title, left.text, ...left.replies].join(' '))),
    ).slice(0, 5).sort((left, right) => left.floor - right.floor) })),
  }
}

function matcher(topic: string) {
  const aliases: Record<string, string[]> = {
    鸣潮: ['鸣潮', '鸣朝', 'wuthering waves'],
    流水: ['流水', '畅销榜', '氪金榜', '收入榜', '营收'],
    流水榜: ['流水榜', '畅销榜', '氪金榜', '收入榜', '流水排名', '流水排行'],
    畅销榜: ['畅销榜', '流水榜', '收入榜', '氪金榜'],
    榜单: ['榜单', '流水榜', '畅销榜', '氪金榜', '收入榜', '排行榜'],
  }
  const groups = topic.toLowerCase().split(/\s+/u).map(word => Object.hasOwn(aliases, word) ? aliases[word]! : [word])
  return (text: string) => {
    const normalized = text.toLowerCase()
    return groups.every(group => group.some(word => normalized.includes(word)))
  }
}

export async function lookup(client: Client, bar: string, topic: string) {
  const query = keywords(topic)
  const matches = matcher(query)
  const queries: string[] = []
  const found = new Map<string, Thread>()
  const add = (items: Thread[]) => {
    for (const item of items) {
      if (!adminTitle.test(item.title) && !found.has(item.tid)) found.set(item.tid, item)
    }
  }
  const direct = (item: Thread) => matches(`${item.title} ${item.snippet ?? ''}`)
  const first = await client.search(bar, query)
  if (!first.skipped) queries.push(query)
  let status = first.status
  let reason = first.reason
  add(first.hits)
  const words = query.split(' ')
  const shorter = words[0]!
  if (status === 'ok' && words.length > 1 && ![...found.values()].some(direct)) {
    queries.push(shorter)
    const second = await client.search(bar, shorter)
    status = second.status
    reason = second.reason
    add(second.hits)
  }
  const lists: string[] = []
  const failedLists: string[] = []
  if (![...found.values()].some(direct)) {
    let latest: Thread[] = []
    for (const sort of ['latest', 'hot'] as const) {
      try {
        const rows = await client.list(bar, sort)
        lists.push(sort)
        if (sort === 'latest') {
          latest = rows
          if (rows.some(row => !adminTitle.test(row.title) && direct(row))) break
        } else {
          for (let index = 0; index < Math.max(latest.length, rows.length); index++) {
            add(latest.slice(index, index + 1))
            add(rows.slice(index, index + 1))
          }
        }
      } catch { failedLists.push(sort) }
    }
    add(latest)
  }
  const subject = matcher(shorter)
  const rank = (item: Thread) => Number(direct(item)) * 10 + Number(subject(`${item.title} ${item.snippet ?? ''}`))
  const candidates = [...found.values()].filter(item => words.length === 1 || rank(item) > 0)
    .sort((left, right) => rank(right) - rank(left))
  const hits = candidates.filter(direct).slice(0, 10)
  const outcome = hits.length ? 'found' : status === 'ok' && !failedLists.length ? 'no_match' : 'limited'
  const browserUrl = outcome === 'found' ? undefined : searchUrl(bar, shorter)
  return { search: { status, reason, outcome, browserUrl, cooldown: first.skipped, queries, lists, failedLists, hits }, candidates }
}

export function createCorpus(client: Client) {
  const forums = new Map<string, Map<string, Sample>>()
  return async (bar: string, topic = '', refresh = false) => {
    const name = bar.trim()
    const keyword = keywords(topic)
    if (!name || name.length > 60 || keyword.length > 80) throw new Error('Invalid forum or topic')
    const store = forums.get(name) ?? new Map<string, Sample>()
    const current = () => [...store.values()].reverse()
    const recent = current().some(item => Date.now() - Date.parse(item.collectedAt) < 300_000)
    const previous = describe(current(), keyword)
    if (!refresh && recent && previous.matchingThreads) return { bar: name, cached: true, ...previous }
    let received = 0
    const lookupResult = keyword ? await lookup(client, name, keyword) : undefined
    const search = lookupResult?.search
    let incomplete = search?.failedLists.length ?? 0
    try {
      const threads = lookupResult?.candidates ?? (await client.list(name, 'hot')).filter(thread => !adminTitle.test(thread.title))
      const selected = threads.filter(thread => !store.has(thread.url) || search?.hits.some(hit => hit.tid === thread.tid))
      for (const thread of (selected.length ? selected : threads).slice(0, 3)) {
        try {
          const { data, partial } = await sample(client, thread)
          if (partial || !data.turns.length) incomplete++
          if (!data.turns.length) continue
          received++
          store.delete(data.url)
          store.set(data.url, data)
        } catch { incomplete++ }
      }
    } catch (error) {
      if (!store.size) throw error
      return { bar: name, cached: true, warning: 'Refresh failed. Historical samples only.', ...previous }
    }
    if (!store.size && !search) throw new Error('No readable text from Tieba. Do not invent forum knowledge.')
    if (!received && store.size) return { bar: name, cached: true, search, incomplete, warning: 'No new readable posts. Historical samples only.', ...previous }
    while (store.size > 100) store.delete(store.keys().next().value!)
    if (store.size) forums.set(name, store)
    if (forums.size > 10) forums.delete(forums.keys().next().value!)
    const summary = describe(current(), keyword)
    if (search && summary.matchingThreads) search.outcome = 'found'
    return { bar: name, cached: false, search, incomplete, ...summary }
  }
}
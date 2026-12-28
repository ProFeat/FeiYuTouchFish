import type { createTieba } from './tieba.ts'
import { keywords } from './search.ts'

type Client = ReturnType<typeof createTieba>
type Thread = Awaited<ReturnType<Client['list']>>[number]
type Turn = { floor: number, text: string, replies: string[] }
type Sample = { title: string, url: string, collectedAt: string, turns: Turn[] }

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
  return { partial, data: { title: thread.title, url: thread.url, collectedAt: new Date().toISOString(), turns } }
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
  const relevant = samples.filter(item => matches(item.title) ||
    item.turns.some(turn => matches([item.title, turn.text, ...turn.replies].join(' '))))
  const styleExamples = []
  for (const item of new Set([...relevant, ...samples])) {
    const dialogue = exchanges(item, matches)
    if (dialogue.length) styleExamples.push({ url: item.url, dialogue })
    if (styleExamples.length === 5) break
  }
  return {
    sampledThreads: samples.length, sampledMessages: count,
    repeatedAcrossThreads: [...phrases].filter(([, total]) => total > 1).sort((left, right) => right[1] - left[1]).slice(0, 10),
    styleExamples,
    matchingThreads: relevant.length,
    discussions: relevant.slice(0, 5).map(item => ({ ...item, turns: item.turns.slice().sort((left, right) =>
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

export function createCorpus(client: Client) {
  const forums = new Map<string, Map<string, Sample>>()
  function save(name: string, store: Map<string, Sample>) {
    while (store.size > 100) store.delete(store.keys().next().value!)
    forums.set(name, store)
    if (forums.size > 10) forums.delete(forums.keys().next().value!)
  }
  function remember(bar: string, title: string, url: string, posts: { floor: number, text: string }[]) {
    const name = bar.trim()
    const heading = clean(title)
    if (!name || name.length > 60 || !heading || adminTitle.test(heading)) return
    const turns = posts.map(post => ({ floor: post.floor, text: clean(post.text), replies: [] as string[] }))
      .filter(turn => conversational(turn.text))
    if (!turns.length) return
    const store = forums.get(name) ?? new Map<string, Sample>()
    const existing = store.get(url)
    if (existing?.turns.some(turn => turn.replies.length)) return
    store.delete(url)
    store.set(url, { title: heading, url, collectedAt: new Date().toISOString(), turns })
    save(name, store)
  }
  async function lookup(bar: string, topic = '', refresh = false) {
    const name = bar.trim()
    const keyword = keywords(topic)
    if (!name || name.length > 60 || keyword.length > 80) throw new Error('Invalid forum or topic')
    const store = forums.get(name) ?? new Map<string, Sample>()
    const current = () => [...store.values()].reverse()
    const recent = current().filter(item => Date.now() - Date.parse(item.collectedAt) < 300_000)
    const previous = describe(current(), keyword)
    if (!refresh && recent.length) {
      const fresh = describe(recent, keyword)
      if (fresh.matchingThreads) return { bar: name, cached: true, ...fresh }
    }
    const received: Sample[] = []
    let incomplete = 0
    const stats = { listed: 0, eligible: 0, titleMatches: 0, entityMatches: 0, selected: 0, readable: 0 }
    try {
      const listed = await client.list(name, 'hot', '', keyword ? 100 : 30)
      const threads = listed.filter(thread => !adminTitle.test(thread.title))
      stats.listed = listed.length
      stats.eligible = threads.length
      const matches = matcher(keyword)
      const entity = matcher(keyword.split(' ')[0] ?? '')
      const exact = keyword ? threads.filter(thread => matches(thread.title)) : []
      const related = keyword ? threads.filter(thread => entity(thread.title) && !matches(thread.title)) : []
      stats.titleMatches = exact.length
      stats.entityMatches = related.length
      const unseen = threads.filter(thread => !store.has(thread.url))
      const hot = unseen.length ? unseen : threads
      const selected = keyword ? [...exact, ...related].slice(0, 5) : hot.slice(0, 5)
      if (keyword && selected.length < 3) {
        const extras = [...new Set([...hot, ...threads])].filter(thread => !selected.includes(thread))
        selected.push(...extras.slice(0, 3 - selected.length))
      }
      stats.selected = selected.length
      for (const thread of selected) {
        try {
          const { data, partial } = await sample(client, thread)
          if (partial || !data.turns.length) incomplete++
          if (!data.turns.length) continue
          received.push(data)
        } catch { incomplete++ }
      }
    } catch (error) {
      if (keyword) return { bar: name, cached: !!store.size, stats, warning: '列表请求失败，未取得新样本', ...previous }
      if (!store.size) throw error
      return { bar: name, cached: true, warning: 'Refresh failed. Historical samples only.', ...previous }
    }
    if (!received.length && !store.size && !keyword) throw new Error('No readable text from Tieba. Do not invent forum knowledge.')
    if (!received.length) return { bar: name, cached: !!store.size, stats, incomplete, warning: !stats.listed ? '列表为空' : !stats.eligible ? '过滤后无候选帖' : '未读到有效对话', ...previous }
    for (const data of received.reverse()) {
      store.delete(data.url)
      store.set(data.url, data)
    }
    save(name, store)
    stats.readable = received.length
    const data = describe(current(), keyword)
    const warning = keyword && !data.matchingThreads ? '未找到相关讨论，语气样本不能作为话题依据' : undefined
    return { bar: name, cached: false, stats, incomplete, warning, ...data }
  }
  return { lookup, remember }
}
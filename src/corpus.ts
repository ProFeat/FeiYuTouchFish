import type { createTieba } from './tieba.ts'

type Client = ReturnType<typeof createTieba>
type Thread = Awaited<ReturnType<Client['list']>>[number]
type Turn = { floor: number, text: string, replies: string[] }
type Sample = { title: string, url: string, collectedAt: string, turns: Turn[] }

function clean(text: string) {
  return text.replace(/\[图片\]|https?:\/\/\S+|@\S+/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 220)
}

async function sample(client: Client, thread: Thread) {
  const { posts } = await client.read(thread.tid)
  const turns: Turn[] = []
  const seen = new Set<string>()
  let attempted = false
  let partial = false
  for (const post of posts) {
    const text = clean(post.content)
    if (!text || seen.has(text)) continue
    seen.add(text)
    const replies: string[] = []
    if (!attempted && post.subReplyCount && post.id) {
      attempted = true
      try {
        const nested = await client.replies(thread.tid, post.id)
        for (const reply of nested.replies) {
          const content = clean(reply.content)
          if (!content || seen.has(content)) continue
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
    const parts = snippets.flatMap(text => text.split(/[\s，。！？、,.!?；：]+/u))
    for (const part of new Set(parts)) {
      if (part.length >= 2 && part.length <= 10) phrases.set(part, (phrases.get(part) ?? 0) + 1)
    }
  }
  const matches = (text: string) => text.toLowerCase().includes(topic.toLowerCase())
  const relevant = samples.filter(item => matches(item.title) || lines(item).some(matches))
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
    discussions: relevant.slice(0, 4).map(item => ({ ...item, turns: item.turns.slice().sort((left, right) =>
      Number([right.text, ...right.replies].some(matches)) - Number([left.text, ...left.replies].some(matches)),
    ).slice(0, 5).sort((left, right) => left.floor - right.floor) })),
  }
}

export function createCorpus(client: Client) {
  const forums = new Map<string, Map<string, Sample>>()
  return async (bar: string, topic = '', refresh = false) => {
    const name = bar.trim()
    const keyword = topic.trim()
    if (!name || name.length > 60 || keyword.length > 80) throw new Error('Invalid forum or topic')
    const store = forums.get(name) ?? new Map<string, Sample>()
    const current = () => [...store.values()].reverse()
    const recent = current().some(item => Date.now() - Date.parse(item.collectedAt) < 300_000)
    const previous = describe(current(), keyword)
    if (!refresh && recent && previous.matchingThreads) return { bar: name, cached: true, ...previous }
    let incomplete = 0
    let received = 0
    try {
      const threads = await client.list(name, 'hot')
      const priority = (thread: Thread) => Number(thread.title.toLowerCase().includes(keyword.toLowerCase()))
      threads.sort((left, right) => priority(right) - priority(left))
      const selected = threads.filter(thread => !store.has(thread.url) || (keyword && priority(thread)))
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
    if (!store.size) throw new Error('No readable text from Tieba. Do not invent forum knowledge.')
    if (!received) return { bar: name, cached: true, warning: 'No new readable posts. Historical samples only.', ...previous }
    while (store.size > 100) store.delete(store.keys().next().value!)
    forums.set(name, store)
    if (forums.size > 10) forums.delete(forums.keys().next().value!)
    return { bar: name, cached: false, incomplete, ...describe(current(), keyword) }
  }
}
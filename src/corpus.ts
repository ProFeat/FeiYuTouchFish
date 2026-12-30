import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, statSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import type { createTieba } from './tieba.ts'
import { keywords } from './search.ts'
import { semanticIndex, createInference, type Encoder } from './semantic.ts'
import { voiceProfile, type VoiceProfile } from './profile.ts'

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

function collectAnswers(samples: Sample[], matches: (text: string) => boolean) {
  type Answer = Omit<Sample, 'turns'> & { floor: number, prompt: string, reply: string, matchScope: 'reply' | 'context' | 'combined' }
  const candidates: { score: number, answer: Answer }[] = []
  const relevant: Sample[] = []
  for (const item of samples) {
    const { title, url, collectedAt } = item
    const opening = item.turns.find(turn => turn.floor === 1)?.text
    const subject = opening && opening !== title ? `${title} ${opening}` : title
    const turns: Turn[] = []
    for (const { floor, text, replies } of item.turns) {
      const context = floor === 1 ? subject : `${subject} ${text}`
      const direct = floor > 1 && matches(context)
      const nested = replies.filter(reply => matches(`${context} ${reply}`))
      if (!direct && !nested.length) continue
      turns.push({ floor, text, replies: nested })
      const add = (prompt: string, reply: string, background: string) => {
        const matchScope = matches(reply) ? 'reply' : matches(background) ? 'context' : 'combined'
        const question = /[?？]$|第几|多少|怎么|如何|[吗么]$/u.test(expression(reply))
        const score = (matchScope === 'reply' ? 4 : matches(`${prompt} ${reply}`) ? 2 : 0)
          + Number(prompt !== title) + Number(matches(title)) - Number(question) * 3
        candidates.push({ score, answer: { title, url, collectedAt, floor, prompt, reply, matchScope, ...(opening && { opening }) } })
      }
      if (direct) add(title, text, subject)
      for (const reply of nested) add(text, reply, context)
    }
    if (turns.length) relevant.push({ ...item, turns })
  }
  const seen = new Set<string>()
  const answers = []
  for (const { answer } of candidates.sort((left, right) => right.score - left.score)) {
    if (seen.has(answer.reply)) continue
    seen.add(answer.reply)
    answers.push(answer)
    if (answers.length === 15) break
  }
  return { answers, relevant }
}

type Scores = Map<string, { relevance: number, tone: number }>

function describe(samples: Sample[], query: ReturnType<typeof retrieval>, scores: Scores) {
  const { matches, score, topic } = query
  const { answers, relevant } = collectAnswers(samples, matches)
  const related = []
  if (topic) {
    const matched = new Set(relevant.map(item => item.url))
    for (const item of samples) {
      if (matched.has(item.url)) continue
      const semantic = scores.get(item.url)?.relevance ?? 0
      if (answers.length && semantic < 0.4) continue
      const opening = item.turns.find(turn => turn.floor === 1)?.text ?? ''
      const ranked = item.turns.map(turn => ({ turn, rank: score([item.title, opening, turn.text, ...turn.replies].join(' ')) }))
        .filter(entry => entry.rank > 0 || semantic >= 0.4).sort((left, right) => right.rank - left.rank)
      if (!ranked.length) continue
      const turns = ranked.slice(0, 4).map(entry => entry.turn).sort((left, right) => left.floor - right.floor)
      related.push({ ...item, opening, turns, rank: ranked[0]!.rank + Math.max(0, semantic) })
    }
    related.sort((left, right) => right.rank - left.rank)
  }
  const phrases = new Map<string, number>()
  let count = 0
  for (const item of samples) {
    const snippets = lines(item)
    count += snippets.length
    if (topic) continue
    const parts = snippets.flatMap(text => expression(text).split(/[\s，。！？、,.!?；：]+/u))
    for (const part of new Set(parts)) {
      if (part.length >= 2 && part.length <= 10 && !filler.test(part)) phrases.set(part, (phrases.get(part) ?? 0) + 1)
    }
  }
  const styleExamples = []
  const examples = scores.size ? samples.filter(item => scores.has(item.url))
    .sort((left, right) => scores.get(right.url)!.tone - scores.get(left.url)!.tone)
    : topic ? (answers.length ? [] : samples) : relevant
  for (const item of examples) {
    const dialogue = exchanges(item, matches)
    if (dialogue.length) styleExamples.push({ url: item.url, dialogue })
    if (styleExamples.length === 5) break
  }
  return {
    answers: topic ? answers : [],
    related: related.slice(0, 5),
    sampledThreads: samples.length, sampledMessages: count,
    repeatedAcrossThreads: [...phrases].filter(([, total]) => total > 1).sort((left, right) => right[1] - left[1]).slice(0, 10),
    styleExamples,
    matchingThreads: relevant.length,
    discussions: topic ? [] : relevant.slice(0, 5).map(item => ({ ...item, turns: item.turns.slice(0, 5) })),
  }
}

function retrieval(topic: string, variants: string[]) {
  const phrases = topic ? [topic, ...variants.slice(0, 3).map(value => value.trim().slice(0, 80)).filter(Boolean)] : []
  const groups = phrases.map(phrase => phrase.normalize('NFKC').toLowerCase().split(/\s+/u))
  const fragments = new Set(groups.flat().flatMap(word => {
    const chars = Array.from(word)
    return chars.length > 2 && /^\p{Script=Han}+$/u.test(word)
      ? chars.slice(1).map((char, index) => chars[index]! + char) : [word]
  }))
  function score(text: string) {
    if (!topic) return 2
    const normalized = text.normalize('NFKC').toLowerCase()
    if (groups.some(words => words.every(word => normalized.includes(word)))) return 2
    let hits = 0
    for (const part of fragments) if (normalized.includes(part)) hits++
    return hits / fragments.size
  }
  return { topic, score, matches: (text: string) => score(text) === 2 }
}

let generation = 0

export function createCorpus(client: Client, credential: string, encode?: Encoder, limit = Number(process.env.FEIYU_MAX_THREADS)) {
  const capacity = Number.isSafeInteger(limit) && limit > 0 ? limit : 5000
  const account = createHash('sha256').update(credential).digest('hex')
  const directory = resolve(process.env.FEIYU_DATA_DIR || join(homedir(), '.feiyu'))
  const file = join(directory, 'tieba.sqlite')
  async function openFolder() {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const manager = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
    const child = spawn(manager, [directory], { stdio: 'ignore' })
    await once(child, 'spawn')
    child.unref()
  }
  function database<Result>(action: (db: DatabaseSync) => Result) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const db = new DatabaseSync(file)
    try {
      db.exec(`PRAGMA busy_timeout=3000;
        PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS threads (
          account TEXT, bar TEXT, url TEXT, collected TEXT, content TEXT, sample TEXT,
          hits INTEGER NOT NULL DEFAULT 0, last_used TEXT,
          PRIMARY KEY(account, bar, url)
        );
        CREATE INDEX IF NOT EXISTS recent ON threads(account, bar, collected DESC)`)
      const columns = db.prepare('PRAGMA table_info(threads)').all()
      if (!columns.some(column => column.name === 'hits')) db.exec('ALTER TABLE threads ADD COLUMN hits INTEGER NOT NULL DEFAULT 0')
      if (!columns.some(column => column.name === 'last_used')) db.exec('ALTER TABLE threads ADD COLUMN last_used TEXT')
      return action(db)
    } finally { db.close() }
  }
  const ownedInference = encode ? undefined : createInference()
  const index = semanticIndex(database, account, encode ?? ownedInference!.encode)
  const recent = new Map<string, { bar: string, expires: number, samples: Sample[] }>()
  let writes = 0
  const indexing = new Map<string, Promise<void>>()
  const enabled = () => credential && process.env.FEIYU_SEMANTIC !== '0'
  function updateIndex(name: string) {
    const started = generation
    const key = `${started}:${name}`
    const running = indexing.get(key)
    if (running) return running
    const task = index.update(name, () => started === generation).finally(() => indexing.delete(key))
    indexing.set(key, task)
    return task
  }
  let cachedProfile: { name: string, revision: number, writes: number, value: VoiceProfile } | undefined
  function profile(bar: string) {
    const name = bar.trim()
    if (!credential || !name || !existsSync(file)) return voiceProfile([])
    if (cachedProfile?.name === name && cachedProfile.revision === generation && cachedProfile.writes === writes) return cachedProfile.value
    const threads = database(db => db.prepare(`SELECT sample FROM threads WHERE account = ? AND bar = ?
      ORDER BY collected DESC, rowid DESC LIMIT 100`).all(account, name).map(row => {
      const item: Sample = JSON.parse(String(row.sample))
      return item.turns.flatMap(turn => turn.floor === 1 ? turn.replies : [turn.text, ...turn.replies])
    }))
    const value = voiceProfile(threads)
    cachedProfile = { name, revision: generation, writes, value }
    return value
  }
  function stats(bar: string) {
    const empty = { threads: 0, floors: 0, replies: 0, bytes: 0, updated: '', exists: false }
    if (!existsSync(file)) return empty
    const totals = database(db => db.prepare(`SELECT count(DISTINCT url) AS threads, count(*) AS floors,
      sum(json_array_length(turn.value, '$.replies')) AS replies, max(collected) AS updated
      FROM threads, json_each(sample, '$.turns') AS turn WHERE account = ? AND bar = ?`).get(account, bar.trim())!)
    return { threads: Number(totals.threads), floors: Number(totals.floors), replies: Number(totals.replies),
      updated: String(totals.updated ?? ''), bytes: statSync(file).size, exists: true }
  }
  function clear(bar: string) {
    generation++
    recent.clear()
    if (existsSync(file)) database(db => db.prepare('DELETE FROM threads WHERE account = ? AND bar = ?').run(account, bar.trim()))
  }
  function remove() {
    generation++
    recent.clear()
    if (existsSync(file)) unlinkSync(file)
  }
  async function collect(bar: string, limit: 30 | 100, signal: AbortSignal, progress: (done: number, total: number, saved: number, failed: number) => void) {
    const name = bar.trim()
    const started = generation
    const threads = (await client.list(name, 'latest', '', limit)).filter(thread => !adminTitle.test(thread.title))
    let saved = 0
    let failed = 0
    progress(0, threads.length, saved, failed)
    for (const [index, thread] of threads.entries()) {
      if (index) await delay(500, undefined, { signal })
      if (signal.aborted || started !== generation) return
      let result
      try { result = await sample(client, thread) } catch { result = undefined }
      if (signal.aborted || started !== generation) return
      if (result?.data.turns.length && !result.partial) {
        save(name, [result.data])
        saved++
      } else failed++
      progress(index + 1, threads.length, saved, failed)
    }
    if (saved && enabled()) void updateIndex(name).catch(() => {})
  }
  function load(name: string, query: ReturnType<typeof retrieval>) {
    const store = new Map<string, Sample>()
    if (!credential || !existsSync(file)) return store
    database(db => {
      const select = 'SELECT sample FROM threads WHERE account = ? AND bar = ?'
      const add = (rows: Record<string, unknown>[]) => {
        for (const row of rows) {
          const item: Sample = JSON.parse(String(row.sample))
          store.set(item.url, item)
        }
      }
      if (query.topic) {
        db.function('relevance', value => query.score(String(value)))
        add(db.prepare(`${select} AND relevance(content) > 0 ORDER BY relevance(content) DESC, collected DESC LIMIT 200`).all(account, name))
      }
      add(db.prepare(`${select} ORDER BY collected DESC LIMIT 30`).all(account, name))
    })
    return store
  }
  function save(name: string, samples: Sample[]) {
    if (!credential) return []
    const evicted = new Set<string>()
    database(db => {
      const insert = db.prepare(`INSERT OR REPLACE INTO threads (account, bar, url, collected, content, sample, hits, last_used)
        SELECT ?, ?, ?, ?, ?, ?, coalesce(max(hits), 0), max(last_used) FROM threads WHERE account = ? AND bar = ? AND url = ?`)
      db.exec('BEGIN IMMEDIATE')
      for (const item of samples) {
        insert.run(account, name, item.url, item.collectedAt, [item.title, ...lines(item)].join(' ').toLowerCase(), JSON.stringify(item), account, name, item.url)
      }
      const count = db.prepare('SELECT count(*) AS total FROM threads WHERE account = ? AND bar = ?').get(account, name)!
      const excess = Number(count.total) - capacity
      if (excess > 0) {
        const removed = db.prepare(`DELETE FROM threads WHERE rowid IN (
          SELECT rowid FROM threads WHERE account = ? AND bar = ?
          ORDER BY (min(20, json_array_length(sample, '$.turns') * 4) + min(10, length(content) / 50)
            + min(40, hits * 8)
            + max(0, 30 - max(0, julianday('now') - julianday(max(collected, coalesce(last_used, collected)))))) ASC,
            collected ASC, rowid ASC LIMIT ?
        ) RETURNING url`).all(account, name, excess)
        for (const row of removed) evicted.add(String(row.url))
      }
      db.exec('COMMIT')
    })
    writes++
    for (const [key, entry] of recent) if (entry.bar === name) recent.delete(key)
    return samples.filter(item => !evicted.has(item.url))
  }
  function remember(bar: string, title: string, url: string, posts: { floor: number, text: string }[]) {
    const name = bar.trim()
    const heading = clean(title)
    if (!name || name.length > 60 || !heading || adminTitle.test(heading)) return
    const turns = posts.map(post => ({ floor: post.floor, text: clean(post.text), replies: [] as string[] }))
      .filter(turn => conversational(turn.text))
    if (!turns.length) return
    const existing = database(db => {
      const row = db.prepare('SELECT sample FROM threads WHERE account = ? AND bar = ? AND url = ?').get(account, name, url)
      return row ? JSON.parse(String(row.sample)) as Sample : undefined
    })
    if (existing?.turns.some(turn => turn.replies.length)) return
    save(name, [{ title: heading, url, collectedAt: new Date().toISOString(), turns }])
  }
  async function lookup(bar: string, topic = '', refresh = false, variants: string[] = [], utterance = '', sessionId = '') {
    const revision = generation
    const result = await retrieve(bar, topic, refresh, variants, utterance, sessionId)
    if (credential && revision === generation && result.answers.length && existsSync(file)) {
      const urls = [...new Set(result.answers.map(answer => answer.url))]
      database(db => db.prepare(`UPDATE threads SET hits = hits + 1, last_used = ?
        WHERE account = ? AND bar = ? AND url IN (SELECT value FROM json_each(?))`)
        .run(new Date().toISOString(), account, result.bar, JSON.stringify(urls)))
    }
    const byThread = new Map<string, string[]>()
    for (const { url, reply } of result.answers) {
      const texts = byThread.get(url) ?? []
      texts.push(reply)
      byThread.set(url, texts)
    }
    return { ...result, profile: profile(result.bar), topicProfile: byThread.size ? voiceProfile([...byThread.values()]) : undefined }
  }
  async function retrieve(bar: string, topic: string, refresh: boolean, variants: string[], utterance: string, sessionId: string) {
    const started = generation
    const snapshot = writes
    const name = bar.trim()
    const keyword = keywords(topic)
    if (!name || name.length > 60 || keyword.length > 80) throw new Error('Invalid forum or topic')
    const query = retrieval(keyword, variants)
    const key = credential && sessionId && keyword ? JSON.stringify([sessionId, name]) : ''
    const now = Date.now()
    for (const [id, entry] of recent) if (entry.expires <= now) recent.delete(id)
    const memory = recent.get(key)
    if (memory && !refresh) {
      const match = describe(memory.samples, query, new Map())
      if (match.answers.length) {
        recent.delete(key)
        recent.set(key, memory)
        return { bar: name, cached: true, shortTerm: true, semantic: 'inactive', ...match }
      }
    }
    recent.delete(key)
    function rememberAnswers(samples: Sample[], data: ReturnType<typeof describe>) {
      if (!key || generation !== started || !data.answers.length) return
      const urls = new Set(data.answers.map(answer => answer.url))
      recent.set(key, { bar: name, expires: Date.now() + 300_000, samples: samples.filter(item => urls.has(item.url)) })
      if (recent.size > 32) recent.delete(recent.keys().next().value!)
    }
    const store = load(name, query)
    const scores: Scores = new Map()
    let semantic = 'inactive'
    async function searchIndex() {
      let timer: NodeJS.Timeout | undefined
      try {
        const lookupVectors = async () => {
          await updateIndex(name)
          return index.search(name, keyword, utterance.slice(0, 220), () => started === generation)
        }
        const rows = await Promise.race([lookupVectors(), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Index pending')), 5000)
        })])
        for (const row of rows) {
          const item: Sample = JSON.parse(String(row.sample))
          store.set(item.url, item)
          scores.set(item.url, { relevance: Number(row.relevance), tone: Number(row.tone) })
        }
        semantic = 'ready'
      } catch { semantic = 'fallback' } finally { clearTimeout(timer) }
    }
    if (keyword && store.size && enabled()) await searchIndex()
    const current = () => [...store.values()].sort((left, right) => right.collectedAt.localeCompare(left.collectedAt))
    const previous = { ...describe(current(), query, scores), semantic }
    if (!refresh && previous.matchingThreads && (keyword || current().some(item => Date.now() - Date.parse(item.collectedAt) < 300_000))) {
      if (snapshot === writes) rememberAnswers(current(), previous)
      return { bar: name, cached: true, ...previous }
    }
    const received: Sample[] = []
    let incomplete = 0
    const stats = { listed: 0, eligible: 0, titleMatches: 0, entityMatches: 0, selected: 0, readable: 0 }
    try {
      const listed = await client.list(name, 'hot', '', keyword ? 100 : 30)
      const threads = listed.filter(thread => !adminTitle.test(thread.title))
      stats.listed = listed.length
      stats.eligible = threads.length
      const { matches, score } = query
      const exact = keyword ? threads.filter(thread => matches(thread.title)) : []
      const related = keyword ? threads.filter(thread => score(thread.title) > 0 && !matches(thread.title))
        .sort((left, right) => score(right.title) - score(left.title)) : []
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
    for (const data of received) scores.delete(data.url)
    let retained: Sample[] = []
    if (started === generation) {
      retained = save(name, received)
      if (enabled()) {
        if (keyword && !store.size) await searchIndex()
        else void updateIndex(name).catch(() => {})
      }
    }
    for (const data of received) store.delete(data.url)
    stats.readable = received.length
    const samples = [...received, ...current()]
    const data = describe(samples, query, scores)
    if (writes === snapshot + 1 && retained.length) rememberAnswers(retained, data)
    const warning = keyword && !data.matchingThreads ? (data.related.length ? '仅找到候选原文，核对是否同一话题后再引用' : '未找到相关讨论，语气样本不能作为话题依据') : undefined
    return { bar: name, cached: false, stats, incomplete, warning, semantic, ...data }
  }
  return { lookup, remember, collect, stats, profile, clear, remove, openFolder, capacity,
    dispose: () => ownedInference?.dispose(), revision: () => generation }
}
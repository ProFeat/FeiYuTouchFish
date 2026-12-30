import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import https from 'node:https'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { runInNewContext } from 'node:vm'
import { apply, Config } from '../dist/index.js'
import { createCorpus } from '../src/corpus.ts'
import { voiceProfile } from '../src/profile.ts'
import { createInference, semanticIndex } from '../src/semantic.ts'

const secret = 'feiyu-test-only'
function fixture(context, pages, reply = '回复 :才第一天啊', opening = '本层预留给其他公告链接，请勿回复。') {
  const directory = mkdtempSync(join(tmpdir(), 'feiyu-'))
  const previous = process.env.FEIYU_DATA_DIR
  const semantic = process.env.FEIYU_SEMANTIC
  process.env.FEIYU_SEMANTIC = '0'
  process.env.FEIYU_DATA_DIR = directory
  context.after(() => {
    if (semantic === undefined) delete process.env.FEIYU_SEMANTIC
    else process.env.FEIYU_SEMANTIC = semantic
    if (previous === undefined) delete process.env.FEIYU_DATA_DIR
    else process.env.FEIYU_DATA_DIR = previous
    rmSync(directory, { recursive: true, force: true })
  })
  const settings = { forum: '星穹铁道内鬼', enabled: true, memes: 0, length: 'long', autoLearn: false, autoUpdate: true, bduss: secret }
  const tools = new Map()
  let library
  apply({ provide(name, service) { if (name === 'feiyuLibrary') library = service }, effect(callback) { context.after(callback()) }, tools: { register: tool => tools.set(tool.name, tool) } },
    Object.fromEntries(Object.keys(settings).map(key => [key, { get: () => settings[key] }])))
  const run = (name, args) => tools.get(name).execute(args, {})
  const chat = async args => JSON.parse((await run('tieba_context', args)).split('\n')[1])
  const paths = []
  context.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected fetch'))
  context.mock.method(https, 'get', (options, callback) => {
    assert.equal(options.headers.Cookie, `BDUSS=${secret}`)
    const url = new URL(options.path, 'https://tieba.baidu.com')
    paths.push(url.pathname)
    const payload = {
      '/c/f/frs/page': { thread_list: pages?.(Number(url.searchParams.get('pn'))) ?? [
        { id: '1', title: '本吧吧规与公告：鸣潮流水话题', reply_num: 999 },
        { id: '42', title: '鸣潮畅销榜下滑', reply_num: 9 }, { id: '18', title: '其他游戏流水榜' },
      ] },
      '/c/f/pb/page': { post_list: [
        { id: '8', floor: 1, content: opening, sub_post_number: 3 },
        { id: '9', floor: 2, content: '支持 [欢呼]' },
        { id: '23', floor: 3, content: '开池第几天了 [呵呵]', sub_post_number: 2 },
      ] },
      '/c/f/pb/floor': { subpost_list: [{ content: '[欢呼]' }, { content: reply }] },
    }[url.pathname]
    assert.ok(payload)
    const response = Readable.from([JSON.stringify(payload)])
    response.statusCode = 200
    callback(response)
    return Object.assign(new EventEmitter(), { setTimeout() {} })
  })
  syncBuiltinESMExports()
  context.after(() => { context.mock.restoreAll(); syncBuiltinESMExports() })
  return { settings, tools, run, chat, paths, library }
}

test('openFolder launches the file manager for the configured directory without creating a database', async context => {
  const { library } = fixture(context)
  const launch = context.mock.method(childProcess, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), { unref() {} })
    queueMicrotask(() => child.emit('spawn'))
    return child
  })
  syncBuiltinESMExports()
  const initial = await library.manage('status', '')
  const result = await library.manage('openFolder', initial.token)
  assert.equal(result.exists, false)
  assert.equal(launch.mock.callCount(), 1)
  const [command, args] = launch.mock.calls[0].arguments
  if (process.platform === 'win32') assert.equal(command, 'explorer.exe')
  assert.deepEqual(args, [process.env.FEIYU_DATA_DIR])
})

test('initial collection after saving credentials only starts once for an empty forum', async context => {
  const { library, paths, settings } = fixture(context, () => [{ id: '42', title: '鸣潮流水' }])
  settings.bduss = undefined
  const empty = await library.manage('status', '')
  assert.equal((await library.manage('initial', empty.token)).running, false)
  settings.bduss = secret
  const { token } = await library.manage('status', '')
  const login = context.mock.method(globalThis, 'fetch', (url, options) => {
    assert.equal(url, 'https://tieba.baidu.com/dc/common/tbs')
    assert.equal(options.headers.Cookie, `BDUSS=${secret}`)
    return Response.json({ is_login: 1 })
  })
  assert.equal((await library.manage('initial', token)).running, true)
  await library.manage('initial', token)
  await new Promise(resolve => setImmediate(resolve))
  const info = await library.manage('initial', token)
  assert.equal(login.mock.callCount(), 1)
  assert.equal(info.running, false)
  assert.equal(info.saved, 1)
  assert.equal(paths.filter(path => path.endsWith('/frs/page')).length, 7)
})

test('invalid login prevents initial collection', async context => {
  const { library, paths } = fixture(context)
  context.mock.method(globalThis, 'fetch', () => Response.json({ is_login: 0 }))
  const { token } = await library.manage('status', '')
  await library.manage('initial', token)
  await new Promise(resolve => setImmediate(resolve))
  const info = await library.manage('status', '')
  assert.match(info.message, /BDUSS 无效/)
  assert.equal(info.running, false)
  assert.equal(paths.length, 0)
})

test('library collects, updates, reports counts and guards destructive actions', async context => {
  const { library, paths, settings, chat } = fixture(context, () => [{ id: '42', title: '鸣潮流水' }])
  const initial = await library.manage('status', '')
  assert.equal(initial.exists, false)
  for (const [operation, pages] of [['collect', 7], ['update', 2]]) {
    paths.length = 0
    assert.equal((await library.manage(operation, initial.token)).running, true)
    await new Promise(resolve => setImmediate(resolve))
    const info = await library.manage('status', '')
    assert.deepEqual([info.threads, info.floors, info.replies, info.saved], [1, 1, 1, 1])
    assert.ok(info.bytes > 0)
    assert.equal(paths.filter(path => path.endsWith('/frs/page')).length, pages)
    assert.equal((await chat({ topic: '鸣潮 流水' })).cached, true)
  }
  settings.forum = '其他'
  await assert.rejects(library.manage('clear', initial.token))
  settings.forum = '星穹铁道内鬼'
  const info = await library.manage('status', '')
  const empty = await library.manage('clear', info.token)
  assert.equal(empty.threads, 0)
  assert.equal(empty.exists, true)
  assert.equal((await library.manage('remove', empty.token)).exists, false)
})

test('scheduled updates respect the live switch and never overlap or restore a deleted database', async context => {
  let tick
  context.mock.method(globalThis, 'setInterval', (callback, milliseconds) => {
    assert.equal(milliseconds, 30 * 60_000)
    tick = callback
    return { unref() {} }
  })
  const { library, settings, paths } = fixture(context, () => [{ id: '42', title: '鸣潮流水' }])
  settings.autoUpdate = false
  tick()
  assert.equal(paths.length, 0)
  settings.autoUpdate = true
  tick()
  tick()
  await new Promise(resolve => setImmediate(resolve))
  const info = await library.manage('status', '')
  assert.equal(info.saved, 1)
  assert.equal(paths.filter(path => path.endsWith('/frs/page')).length, 2)
  tick()
  await assert.rejects(library.manage('remove', info.token), /停止/)
  await library.manage('stop', info.token)
  await library.manage('remove', info.token)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await library.manage('status', '')).exists, false)
})

test('DSH registration, credential isolation, pagination and content', async context => {
  const { settings, tools, run, paths } = fixture(context)
  assert.equal(Config.dict.bduss.meta.role, 'secret')
  assert.deepEqual([...tools.keys()], ['tieba_context', 'tieba_search', 'tieba_list', 'tieba_read_links', 'tieba_read', 'tieba_replies'])
  settings.bduss = undefined
  await assert.rejects(run('tieba_list', { bar: 'test' }), /BDUSS/)
  settings.bduss = 'BDUSS=invalid; other=invalid'
  await assert.rejects(run('tieba_list', { bar: 'test' }), /仅填写/)
  settings.bduss = secret
  await assert.rejects(run('tieba_read', { tid: '42', page: 0 }), /Invalid page/)
  await assert.rejects(run('tieba_replies', { tid: '42', pid: 'abc' }), /Invalid Tieba ID/)
  assert.equal(paths.length, 0)
  const result = await run('tieba_list', { bar: 'test', hot: true, keyword: '畅销榜' })
  assert.ok(!result.includes(secret) && !result.includes('其他游戏'))
  assert.equal(result.split('https://tieba.baidu.com/p/42').length, 2)
  assert.match(await run('tieba_read', { tid: '42', page: 2 }), /开池/)
  assert.match(await run('tieba_replies', { tid: '42', pid: '23' }), /才第一天/)
  assert.equal(paths.length, 4)
})

test('without credentials chat stays quiet and explicit search still opens the sidebar', async context => {
  const { settings, run, chat, paths } = fixture(context)
  settings.bduss = undefined
  const data = await chat({ topic: '如何评价鸣朝？' })
  assert.equal(data.search, undefined)
  const search = JSON.parse(await run('tieba_search', { topic: '如何评价鸣朝？' }))
  assert.equal(search.status, 'sidebar_requested')
  assert.equal(new URL(search.browserUrl).searchParams.get('qw'), '如何评价鸣朝？')
  assert.equal(new URL(search.browserUrl).searchParams.get('kw'), settings.forum)
  assert.deepEqual(data.discussions, [])
  settings.bduss = secret
  const response = await run('tieba_search', { bar: '显卡', topic: 'A&B #1' })
  assert.ok(!response.includes(secret))
  const link = new URL(JSON.parse(response).browserUrl)
  assert.equal(link.origin, 'https://tieba.baidu.com')
  assert.equal(link.searchParams.get('kw'), '显卡')
  assert.equal(link.searchParams.get('qw'), 'A&B #1')
  await assert.rejects(run('tieba_search', { topic: '  ' }))
  assert.equal(paths.length, 0)
  assert.equal(globalThis.fetch.mock.callCount(), 0)
})

test('forum lookup preserves names and directions unless an explicit variant is supplied', async context => {
  fixture(context)
  const corpus = createCorpus({ list: async () => [] }, secret)
  corpus.remember('商户', '鸣潮 门店流水上涨', 'up', [{ floor: 2, text: '客流增加了' }])
  corpus.remember('商户', '鸣朝 门店流水下滑', 'down', [{ floor: 2, text: '闭店装修' }])
  assert.deepEqual((await corpus.lookup('商户', '鸣朝 流水下滑')).answers.map(item => item.url), ['down'])
  assert.deepEqual((await corpus.lookup('商户', '鸣朝 流水上涨')).answers, [])
  const expanded = await corpus.lookup('商户', '鸣朝 流水上涨', false, ['鸣潮 流水上涨'])
  assert.deepEqual(expanded.answers.map(item => item.url), ['up'])
})

test('match scope identifies where the words matched without imposing an answer format', async context => {
  fixture(context)
  const corpus = createCorpus({ list: async () => [] }, secret)
  for (const [topic, title, reply, scope] of [
    ['RTX5090 功耗', 'RTX5090 功耗多少？', '575W', 'context'],
    ['老库', '这次更新', '老库这回听劝了？', 'reply'],
    ['鸣潮 排名', '鸣潮', '排名比昨天低', 'combined'],
  ]) {
    corpus.remember('test', title, topic, [{ floor: 2, text: reply }])
    const result = await corpus.lookup('test', topic)
    assert.deepEqual(result.answers.map(answer => [answer.reply, answer.matchScope]), [[reply, scope]])
  }
})

test('topic chat separates extra style samples from evidence and reuses the cache', async context => {
  const { tools, run, chat, settings, paths } = fixture(context)
  settings.autoLearn = true
  for (const name of ['tieba_context', 'tieba_search']) {
    const args = { topic: '如何评价鸣朝' }
    const value = await run(name, args)
    const message = tools.get(name).output.render(args, value)[0].text
    assert.doesNotMatch(message, /computer-use|搜索尚未完成/)
    assert.ok(message.endsWith(value))
  }
  assert.equal(tools.get('tieba_context').output.render({}, 'sample')[0].text, 'sample')
  const guide = tools.get('tieba_context').guidance.text(['tieba_context'])
  assert.match(guide, /禁止轮询/)
  assert.doesNotMatch(guide, /空结果也直接接话/)
  assert.match(guide, /别称分开放进 variants/)
  assert.match(guide, /matchScope.*reply.*context.*combined/)
  assert.match(guide, /answers 为空或答非所问/)
  assert.match(guide, /查证后仍按约定语气和长度回答/)
  assert.match(guide, /仅从真正回答用户问题的 reply 里取观点/)
  assert.match(guide, /不要假设用户见过检索结果/)
  assert.deepEqual(paths, [...Array(7).fill('/c/f/frs/page'), '/c/f/pb/page', '/c/f/pb/floor', '/c/f/pb/page', '/c/f/pb/floor'])
  const follow = await chat({ topic: '鸣潮 流水', variants: ['鸣潮 畅销榜'] })
  assert.equal(follow.cached, true)
  assert.equal(follow.matchingThreads, 1)
  assert.equal(follow.answers[0].reply, '才第一天啊')
  assert.deepEqual(follow.styleExamples, [])
  assert.deepEqual(follow.discussions, [])
  assert.doesNotMatch(JSON.stringify(follow), /其他游戏/)
  assert.equal(paths.length, 11)
})

test('topic chat ranks full matches on page seven and verifies partial titles with replies', async context => {
  const pages = page => Array.from({ length: 15 }, (_, index) => {
    const id = (page - 1) * 15 + index + 1
    return { id: String(id), title: id === 100 ? '鸣朝营收' : id <= 6 ? '鸣潮卡池' : '其他话题', reply_num: 110 - id }
  })
  const { chat, paths } = fixture(context, pages, '这期流水有来源吗')
  const data = await chat({ topic: '鸣潮 流水 下滑', variants: ['鸣朝 营收', '鸣潮 流水'] })
  assert.deepEqual(data.stats, { listed: 100, eligible: 100, titleMatches: 1, entityMatches: 6, selected: 5, readable: 5 })
  assert.equal(data.matchingThreads, 5)
  assert.equal(data.answers[0].title, '鸣朝营收')
  assert.equal(data.answers.filter(answer => answer.reply === '这期流水有来源吗').length, 1)
  assert.equal(paths.length, 17)
})

test('explicit topic qualifiers separate similar discussions and retain the parent floor', async context => {
  const { chat, paths, settings } = fixture(context, () => [
    { id: '10', title: '鸣潮直播大赏流水' }, { id: '11', title: '鸣潮卡池流水' },
  ])
  const data = await chat({ topic: '鸣潮 卡池 流水' })
  assert.equal(data.answers.length, 2)
  assert.doesNotMatch(JSON.stringify(data), /直播大赏/)
  assert.ok(data.answers.every(answer => answer.url.endsWith('/11')))
  assert.equal(data.answers[0].reply, '才第一天啊')
  assert.equal(data.answers[0].prompt, '开池第几天了 [呵呵]')
  assert.equal(data.answers[0].matchScope, 'context')
  settings.bduss = undefined
  assert.deepEqual((await chat({ topic: '鸣潮 流水' })).answers, [])
  settings.bduss = secret
  const count = paths.length
  assert.deepEqual((await chat({ topic: '鸣潮 卡池 流水' })).answers, data.answers)
  assert.ok((await chat({ topic: '鸣潮 直播 流水' })).answers.some(answer => answer.url.endsWith('/10')))
  assert.equal(paths.length, count)
})

test('memory retention protects used and detailed posts across refreshes and isolates partitions', async context => {
  fixture(context)
  const client = { list: async () => [] }
  const corpus = createCorpus(client, secret, undefined, 2)
  const other = createCorpus(client, 'another-account', undefined, 2)
  const short = [{ floor: 2, text: '明天开服' }]
  other.remember('test', '其他账号', 'used', short)
  corpus.remember('other', '其他贴吧', 'used', short)
  corpus.remember('test', '开服时间', 'used', short)
  assert.equal((await corpus.lookup('test', '开服时间')).answers[0].url, 'used')
  corpus.remember('test', '开服时间', 'used', [{ floor: 2, text: '后天开服' }])
  corpus.remember('test', '版本预告', 'long', [...short, { floor: 3, text: '下周更新新地图和新剧情' }])
  corpus.remember('test', '抽卡结果', 'brief', short)
  assert.equal(corpus.stats('test').threads, 2)
  assert.equal((await corpus.lookup('test', '开服时间')).answers[0].reply, '后天开服')
  assert.equal((await corpus.lookup('test', '版本预告')).answers[0].url, 'long')
  assert.equal(corpus.stats('other').threads, 1)
  assert.equal(other.stats('test').threads, 1)
})

test('memory retention upgrades old tables, counts unique answer hits and removes stale vectors', async context => {
  let db
  context.after(() => db?.close())
  fixture(context)
  process.env.FEIYU_SEMANTIC = '1'
  const file = join(process.env.FEIYU_DATA_DIR, 'tieba.sqlite')
  db = new DatabaseSync(file)
  db.exec(`CREATE TABLE threads (account TEXT, bar TEXT, url TEXT, collected TEXT, content TEXT, sample TEXT,
    PRIMARY KEY(account, bar, url))`)
  const corpus = createCorpus({ list: async () => [] }, secret, async texts => texts.map(() => new Float32Array(512)), 2)
  const posts = [{ floor: 2, text: '明天开服' }, { floor: 3, text: '后天才能开服' }]
  corpus.remember('test', '开服时间', 'keep', posts)
  corpus.remember('test', '版本预告', 'stale', posts)
  db.exec(`UPDATE threads SET collected = '2020-01-01' WHERE url = 'stale'`)
  const result = await corpus.lookup('test', '开服时间')
  assert.equal(result.answers.length, 2)
  assert.equal(db.prepare(`SELECT hits FROM threads WHERE url = 'keep'`).get().hits, 1)
  assert.equal(db.prepare('SELECT count(*) AS total FROM embeddings').get().total, 2)
  corpus.remember('test', '地图更新', 'new', posts.slice(0, 1))
  assert.deepEqual(db.prepare('SELECT url FROM embeddings').all().map(row => row.url), ['keep'])
  assert.deepEqual(db.prepare('SELECT url FROM threads ORDER BY url').all().map(row => row.url), ['keep', 'new'])
})

test('voice profile compares two equal batches and counts a phrase only once per thread', () => {
  const threads = Array.from({ length: 100 }, (_, index) => index < 50 ? ['好家伙！', '好家伙！'] : ['不会吧？'])
  threads[0].push('只出现一次', '只出现一次')
  assert.deepEqual(voiceProfile(threads.slice(0, 99)).rising, [])
  const profile = voiceProfile(threads)
  assert.deepEqual(profile.rising, ['好家伙'])
  assert.deepEqual(profile.phrases, ['好家伙', '不会吧'])
  assert.equal(profile.questionRate, 33)
  assert.equal(profile.exclamationRate, 66)
  assert.deepEqual(voiceProfile([['HiFi2', '2026'], ['HiFi2', '2026']]).phrases, ['HiFi2'])
})

test('voice profile includes nested replies in library statistics and topic results', async context => {
  const { library, chat, tools } = fixture(context, () => [{ id: '42', title: '鸣潮流水' }], '难道不是吗？[滑稽]')
  const result = await chat({ topic: '鸣潮流水' })
  const info = await library.manage('status', '')
  assert.deepEqual(info.profile, result.profile)
  assert.equal(info.profile.replies, 2)
  assert.equal(info.profile.questionRate, 50)
  assert.equal(result.topicProfile.replies, result.answers.length)
  assert.match(tools.get('tieba_context').guidance.text(['tieba_context']), /topicProfile/)
})

test('voice profile learns from replies across distinct threads and follows edits and clearing', async context => {
  fixture(context)
  const corpus = createCorpus({ list: async () => [] }, secret)
  const posts = [
    { floor: 1, text: '主楼不算？' },
    { floor: 2, text: '未来可期！[滑稽]' },
    { floor: 3, text: '真的吗？' },
  ]
  corpus.remember('test', '版本讨论', 'one', posts)
  assert.deepEqual(corpus.profile('test').phrases, [])
  corpus.remember('test', '版本更新', 'two', posts)
  const profile = corpus.profile('test')
  assert.equal(profile.replies, 4)
  assert.equal(profile.questionRate, 50)
  assert.equal(profile.emojiRate, 50)
  assert.ok(profile.phrases.includes('未来可期'))
  assert.deepEqual(profile.emojis, ['[滑稽]'])
  assert.equal(corpus.profile('other').replies, 0)
  assert.equal(createCorpus({}, 'other').profile('test').replies, 0)
  const result = await corpus.lookup('test', '版本')
  assert.deepEqual(result.profile, profile)
  corpus.remember('test', '版本更新', 'two', [{ floor: 2, text: '重新下载' }])
  assert.deepEqual(corpus.profile('test').phrases, [])
  corpus.clear('test')
  assert.equal(corpus.profile('test').replies, 0)
})

test('short-term memory uses DSH session identity, expires and clears with the forum', async context => {
  const { tools, library, settings } = fixture(context, () => [{ id: '42', title: '鸣潮流水' }])
  const ask = async (id, bar = settings.forum) => JSON.parse((await tools.get('tieba_context').execute(
    { topic: '鸣潮流水', bar }, id ? { agent: { id } } : {},
  )).split('\n')[1])
  const now = Date.now()
  context.mock.method(Date, 'now', () => now)
  assert.ok((await ask('one')).answers.length)
  assert.equal((await ask('one')).shortTerm, true)
  assert.ok(!(await ask('two')).shortTerm)
  assert.ok(!(await ask('one', '其他吧')).shortTerm)
  assert.ok(!(await ask()).shortTerm)
  Date.now.mock.mockImplementation(() => now + 300_000)
  assert.ok(!(await ask('one')).shortTerm)
  assert.equal((await ask('one')).shortTerm, true)
  const { token } = await library.manage('status', '')
  await library.manage('clear', token)
  assert.ok(!(await ask('one')).shortTerm)
})

test('short-term memory rechecks follow-ups and skips repeat embeddings only in the same session', async context => {
  fixture(context)
  process.env.FEIYU_SEMANTIC = '1'
  let searches = 0
  const corpus = createCorpus({ list: async () => [] }, secret, async texts => {
    if (texts[0].startsWith('为这个句子')) searches++
    return texts.map(() => new Float32Array(512))
  })
  corpus.remember('test', '新版本', 'news', [{ floor: 2, text: '明天开服' }, { floor: 3, text: '下周开放地图' }])
  const ask = (topic, session, refresh = false) => corpus.lookup('test', topic, refresh, [], topic, session)
  await ask('新版本', 'one')
  const follow = await ask('新版本 地图', 'one')
  assert.deepEqual(follow.answers.map(answer => answer.floor), [3])
  assert.equal(searches, 1)
  assert.equal(follow.shortTerm, true)
  await ask('新版本 地图', 'two')
  await ask('新版本 地图', 'two', true)
  assert.equal(searches, 3)
  corpus.remember('test', '新版本', 'news', [{ floor: 2, text: '地图延期' }])
  assert.equal((await ask('新版本 地图', 'one')).answers[0].reply, '地图延期')
  assert.equal(searches, 4)
  assert.deepEqual((await ask('其他游戏', 'one')).answers, [])
  assert.equal(searches, 5)
})

test('inference shares one child, waits for close and cannot restart after disposal', async context => {
  const child = Object.assign(new EventEmitter(), { send: context.mock.fn(), kill: context.mock.fn() })
  const launch = context.mock.method(childProcess, 'fork', () => child)
  syncBuiltinESMExports()
  context.after(() => { context.mock.restoreAll(); syncBuiltinESMExports() })
  const inference = createInference()
  assert.equal(launch.mock.callCount(), 0)
  const first = inference.encode(['one'])
  const second = inference.encode(['two'])
  assert.equal(launch.mock.callCount(), 1)
  const request = child.send.mock.calls[1].arguments[0]
  child.emit('message', { id: request.id, data: new Float32Array(512).fill(2) })
  assert.equal((await second)[0][0], 2)
  const interrupted = assert.rejects(first, /stopped/)
  let finished = false
  const closing = inference.dispose().then(() => { finished = true })
  await interrupted
  assert.equal(child.kill.mock.callCount(), 1)
  assert.equal(finished, false)
  child.emit('close')
  await closing
  await assert.rejects(inference.encode(['late']), /stopped/)
  assert.equal(launch.mock.callCount(), 1)
})

test('Int8 index converts legacy vectors without re-encoding and preserves signed cosine scores', async context => {
  const db = new DatabaseSync(':memory:')
  context.after(() => db.close())
  db.exec(`CREATE TABLE threads (account TEXT, bar TEXT, url TEXT, collected TEXT, sample TEXT, PRIMARY KEY(account,bar,url))`)
  const vector = Float32Array.from({ length: 512 }, (_, index) => Math.sin(index + 1) / 16)
  const negative = vector.map(value => -value)
  const zero = new Float32Array(512)
  let encoded = 0
  const index = semanticIndex(action => action(db), 'account', async texts => {
    if (texts[0].startsWith('为这个句子')) return [vector, vector]
    encoded += texts.length
    return [zero, vector]
  })
  const active = () => true
  await index.update('test', active)
  for (const bar of ['test', 'other']) {
    db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?)').run('account', bar, 'old', '2025', 'old')
    db.prepare('INSERT INTO embeddings VALUES (?, ?, ?, ?, ?, ?)').run('account', bar, 'old',
      'Xenova/bge-small-zh-v1.5:q8:cls:1', Buffer.from(vector.buffer), Buffer.from(negative.buffer))
  }
  db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?)').run('account', 'test', 'new', '2026', JSON.stringify({ title: 'new', turns: [] }))
  await index.update('test', active)
  await index.update('test', active)
  assert.equal(encoded, 2)
  const sizes = db.prepare('SELECT length(knowledge) + length(style) AS bytes FROM embeddings WHERE bar = ?')
  assert.deepEqual(sizes.all('test').map(row => row.bytes), [1024, 1024])
  assert.equal(sizes.get('other').bytes, 4096)
  const rows = await index.search('test', 'query', '', active)
  const old = rows.find(row => row.sample === 'old')
  const fresh = rows.find(row => row.sample !== 'old')
  assert.ok(Math.abs(old.relevance - 1) < 0.002 && Math.abs(old.tone + 1) < 0.002)
  assert.equal(fresh.relevance, 0)
  assert.ok(Math.abs(fresh.tone - 1) < 0.002)
})

test('semantic retrieval indexes existing posts, isolates style, invalidates edits and falls back offline', async context => {
  fixture(context)
  const client = { list: async () => [] }
  const original = createCorpus(client, secret)
  original.remember('test', '即将停服', 'news', [{ floor: 2, text: '再见了' }])
  original.remember('test', '今晚吃啥', 'food', [{ floor: 2, text: '面条' }])
  process.env.FEIYU_SEMANTIC = '1'
  let indexed = 0
  const corpus = createCorpus(client, secret, async texts => {
    if (!texts[0].startsWith('为这个句子')) indexed += texts.length / 2
    return texts.map(text => {
      const vector = new Float32Array(512)
      vector[/吃|晚餐/u.test(text) ? 1 : 0] = 1
      return vector
    })
  })
  const result = await corpus.lookup('test', '还能玩多久', false, [], '晚餐推荐')
  assert.equal(result.semantic, 'ready')
  assert.deepEqual(result.answers, [])
  assert.deepEqual(result.related.map(item => item.url), ['news'])
  assert.equal(result.styleExamples[0].url, 'food')
  const exact = await corpus.lookup('test', '停服', false, [], '晚餐推荐')
  assert.equal(exact.answers[0].url, 'news')
  assert.equal(exact.styleExamples[0].url, 'food')
  assert.equal(indexed, 2)
  corpus.remember('test', '吃点别的', 'news', [{ floor: 2, text: '饺子' }])
  assert.deepEqual((await corpus.lookup('test', '还能玩多久')).related, [])
  assert.equal(indexed, 3)
  const offline = createCorpus(client, secret, async () => { throw new Error('offline') })
  const fallback = await offline.lookup('test', '今晚吃啥')
  assert.equal(fallback.semantic, 'fallback')
  assert.equal(fallback.answers[0].reply, '面条')
  corpus.clear('test')
  assert.deepEqual((await corpus.lookup('test', '晚餐')).styleExamples, [])
})

test('topic chat distinguishes opening post matches from related context', async context => {
  const opening = '[滑稽] 伊冯这货被罚1w了'
  const { chat, run, settings, paths } = fixture(context, () => [], undefined, opening)
  const bar = settings.forum
  await run('tieba_read_links', { bar, links: ['https://tieba.baidu.com/p/42'], titles: ['还敢黑库叠吗'] })
  const count = paths.length
  const exact = await chat({ topic: '伊冯 被罚 1w' })
  assert.equal(exact.answers[0].opening, opening)
  assert.equal(exact.answers[0].floor, 3)
  const rewritten = await chat({ topic: '伊冯 罚钱', variants: ['伊冯 罚'] })
  assert.equal(rewritten.answers[0].opening, opening)
  assert.equal(paths.length, count)
  for (const topic of ['伊冯 罚钱', '伊冯 罚款', '如何评价 伊冯被罚钱']) {
    const result = await chat({ topic })
    assert.deepEqual(result.answers, [], topic)
    assert.equal(result.related[0].turns[0].text, opening, topic)
  }
})

test('topic chat reports empty lists without claiming a cache hit', async context => {
  const { chat, paths } = fixture(context, () => [])
  const data = await chat({ topic: '鸣潮 流水' })
  assert.equal(data.stats.listed, 0)
  assert.equal(data.cached, false)
  assert.equal(data.warning, '列表为空')
  assert.deepEqual(paths, ['/c/f/frs/page'])
})

test('verified linked floors inform follow-ups only in the same forum and account', async context => {
  const { run, chat, settings, paths } = fixture(context)
  const bar = settings.forum
  const url = 'https://tieba.baidu.com/p/42'
  const links = [url + '?share=test', url]
  const titles = ['鸣潮畅销榜下滑', '重复结果']
  await assert.rejects(run('tieba_read_links', { bar, links, titles: ['错位'] }), /标题数量/)
  await run('tieba_read_links', { bar, links, titles })
  const follow = await chat({ topic: '鸣潮 流水', variants: ['鸣潮 畅销榜'] })
  assert.equal(follow.cached, true)
  assert.equal(follow.matchingThreads, 1)
  assert.equal(follow.answers[0].url, url)
  assert.equal(follow.answers[0].title, titles[0])
  assert.deepEqual(follow.answers.map(answer => answer.floor), [3])
  assert.equal((await chat({ bar: '其他', topic: '鸣潮' })).cached, false)
  settings.bduss = undefined
  assert.match(await run('tieba_read_links', { bar, links, titles }), /未读到正文/)
  assert.equal((await chat({ topic: '鸣潮' })).sampledThreads, 0)
  assert.deepEqual(paths, ['/c/f/pb/page', ...Array(7).fill('/c/f/frs/page'), '/c/f/pb/page', '/c/f/pb/floor', '/c/f/pb/page', '/c/f/pb/floor'])
})

test('packaged client opens only live searches in the current session and reuses its tabs', () => {
  let plugin
  const loader = { load({ factory }) { plugin = factory(() => ({})) } }
  runInNewContext(readFileSync(new URL('../dist/client.js', import.meta.url), 'utf8'), {
    window: { __ModuleLoader__: loader }, URL, URLSearchParams,
  })
  const observable = initial => {
    let value = initial
    const listeners = new Set()
    return { getSnapshot: () => value, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      emit(next) { value = next; for (const listener of [...listeners]) listener() } }
  }
  const mounted = observable('one')
  const sources = { one: observable(), two: observable() }
  const tabs = []
  const docks = []
  const cleanup = []
  const host = {
    configForms: { get: () => observable({ value: { forum: '显卡' } }) },
    inject: (_, callback) => callback(host), effect: callback => cleanup.push(callback()),
    slots: { inject() {} }, sidebarRightTabs: { get: kind => kind === 'browser' },
    sessions: { binding: id => ({ eventSource: sources[id] }) },
    sidebarRight: { mounted, openTabs: observable(tabs), dockIn: (...args) => docks.push(args),
      openTabIn(sessionId, kind, { params }) {
        const tabId = `tab-${tabs.length}`
        tabs.push({ sessionId, tabId, kind, url: params.url })
        return tabId
      } },
  }
  plugin.apply(host)
  function emit(source, name, args, kind = 'append') {
    source.emit({ change: { kind, entries: [{ type: 'event', event: { type: 'tool/call', data: { name, arguments: args } } }] } })
  }
  const args = JSON.stringify({ topic: '新卡' })
  emit(sources.one, 'tieba_context', '{}')
  emit(sources.one, 'tieba_search', '{')
  emit(sources.one, 'other', args)
  emit(sources.one, 'tieba_search', args, 'replace')
  assert.equal(tabs.length, 0)
  emit(sources.one, 'tieba_context', args)
  assert.equal(tabs.length, 0)
  emit(sources.one, 'tieba_search', args)
  emit(sources.one, 'tieba_search', args)
  assert.equal(tabs.length, 1)
  assert.equal(tabs[0].kind, 'browser')
  assert.equal(new URL(tabs[0].url).searchParams.get('kw'), '显卡')
  assert.deepEqual(docks, [['one', 'tab-0', true]])
  mounted.emit('two')
  emit(sources.one, 'tieba_search', JSON.stringify({ topic: '旧会话' }))
  emit(sources.two, 'tieba_search', args)
  assert.equal(tabs[1].sessionId, 'two')
  tabs.pop()
  emit(sources.two, 'tieba_search', args)
  assert.equal(tabs.length, 2)
  for (const dispose of cleanup) dispose?.()
  emit(sources.two, 'tieba_search', args)
  assert.equal(docks.length, 1)
})

test('browser links are validated before fetching, deduplicated, capped and stripped of sharing parameters', async context => {
  const { run, paths } = fixture(context)
  const url = 'https://tieba.baidu.com/p/'
  await assert.rejects(run('tieba_read_links', { links: [url + '1', 'https://example.org/p/2'] }))
  await assert.rejects(run('tieba_read', { tid: 'https://tieba.baidu.com/f/search' }), /Invalid Tieba ID/)
  assert.equal(paths.length, 0)
  const links = ['1?share=discard', '1#reply', '2', '3', '4'].map(value => url + value)
  const reply = await run('tieba_read_links', { links })
  assert.deepEqual(JSON.parse(reply.split('\n')[1]).threads.map(item => item.url), [url + '1', url + '2', url + '3'])
  assert.equal(paths.length, 3)
  assert.equal(globalThis.fetch.mock.callCount(), 0)
  assert.doesNotMatch(reply, /discard/)
})

test('persona guidance responds to live settings without exposing credentials', context => {
  const { settings, tools } = fixture(context)
  const guide = () => tools.get('tieba_context').guidance.text(['tieba_context'])
  assert.doesNotMatch(guide(), /玩梗频率|抽象程度|庆功宴/)
  assert.match(guide(), /展开聊/)
  assert.match(guide(), /不要主动检索贴吧/)
  assert.ok(!guide().includes(secret))
  settings.enabled = false
  assert.match(guide(), /人格已关闭/)
  assert.doesNotMatch(guide(), /玩梗频率/)
})

test('chat ignores moderation posts and filler and reuses only relevant history', async context => {
  const { paths, chat } = fixture(context)
  assert.equal((await chat({ bar: 'chat' })).sampledThreads, 2)
  const data = await chat({ bar: 'chat', topic: '鸣朝 流水 掉', variants: ['鸣潮 畅销榜'] })
  assert.equal(paths.length, 6)
  assert.equal(data.matchingThreads, 1)
  assert.equal(data.search, undefined)
  assert.equal(data.answers[0].floor, 3)
  assert.equal(data.answers[0].reply, '才第一天啊')
  assert.doesNotMatch(JSON.stringify(data.repeatedAcrossThreads), /呵呵|欢呼|支持|回复/)
  assert.doesNotMatch(JSON.stringify(data.answers), /吧规|预留/)
})

test('forum chat preserves nested context, counts across threads and isolates forums', async context => {
  const { settings, paths, chat } = fixture(context)
  const data = await chat({ bar: 'one' })
  assert.equal(data.sampledThreads, 2)
  assert.equal(data.sampledMessages, 4)
  assert.deepEqual(data.discussions[0].turns[0], { floor: 3, text: '开池第几天了 [呵呵]', replies: ['才第一天啊'] })
  assert.deepEqual(data.repeatedAcrossThreads[0], ['开池第几天了', 2])
  assert.equal((await chat({ bar: 'one' })).cached, true)
  assert.equal(paths.length, 6)
  const unrelated = await chat({ bar: 'two', topic: 'absent' })
  assert.equal(unrelated.matchingThreads, 0)
  assert.deepEqual(unrelated.discussions, [])
  assert.equal(unrelated.styleExamples.length, 2)
  assert.equal(unrelated.stats.readable, 2)
  assert.deepEqual(paths.slice(6), [...Array(7).fill('/c/f/frs/page'), '/c/f/pb/page', '/c/f/pb/floor', '/c/f/pb/page', '/c/f/pb/floor'])
  assert.equal((await chat({})).bar, '星穹铁道内鬼')
  settings.bduss = undefined
  await assert.rejects(chat({ bar: 'one' }), /BDUSS/)
  await assert.rejects(chat({ bar: 'fresh' }), /BDUSS/)
})
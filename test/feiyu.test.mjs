import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { apply, Config } from '../dist/index.js'

const tools = new Map()
let bduss
apply({ tools: { register: tool => tools.set(tool.name, tool) } }, { bduss: { get: () => bduss } })
const run = (name, args) => tools.get(name).execute(args, {})
const secret = 'feiyu-test-only'
test('DSH marks BDUSS as a secret', () => {
  assert.equal(Config.dict.bduss.meta.role, 'secret')
})

function fakeTieba(context, fixture, search = async () => new Response('', { status: 403 })) {
  const paths = []
  context.mock.method(globalThis, 'fetch', search)
  context.mock.method(https, 'get', (options, respond) => {
    assert.equal(options.headers.Cookie, `BDUSS=${secret}`)
    const url = new URL(options.path, 'https://tieba.baidu.com')
    paths.push(url.pathname)
    const payload = fixture?.(url) ?? {
      '/c/f/frs/page': { thread_list: [{ id: '42', title: 'demo', reply_num: 9 }, { id: '18', title: 'other' }] },
      '/c/f/pb/page': { post_list: [{ id: '23', floor: 1, content: 'body', sub_post_number: 1 }] },
      '/c/f/pb/floor': { subpost_list: [{ id: '89', content: 'nested' }] },
    }[url.pathname]
    assert.ok(payload)
    const response = Readable.from([JSON.stringify(payload)])
    response.statusCode = 200
    respond(response)
    return Object.assign(new EventEmitter(), { setTimeout() {} })
  })
  syncBuiltinESMExports()
  context.after(() => { context.mock.restoreAll(); syncBuiltinESMExports() })
  return paths
}

test('DSH registration, credential isolation, pagination and content', async context => {
  const paths = fakeTieba(context)
  assert.deepEqual([...tools.keys()], ['tieba_context', 'tieba_search', 'tieba_list', 'tieba_read_links', 'tieba_read', 'tieba_replies'])
  await assert.rejects(run('tieba_list', { bar: 'test' }), /BDUSS/)
  bduss = 'BDUSS=invalid; other=invalid'
  await assert.rejects(run('tieba_list', { bar: 'test' }), /仅填写/)
  bduss = secret
  context.after(() => { bduss = undefined })
  await assert.rejects(run('tieba_read', { tid: '42', page: 0 }), /Invalid page/)
  await assert.rejects(run('tieba_replies', { tid: '42', pid: 'abc' }), /Invalid Tieba ID/)
  assert.equal(paths.length, 0)
  const result = await run('tieba_list', { bar: 'test', hot: true, keyword: 'demo' })
  assert.ok(!result.includes(secret) && !result.includes('other'))
  assert.equal(result.split('https://tieba.baidu.com/p/42').length, 2)
  assert.match(await run('tieba_read', { tid: '42', page: 2 }), /body/)
  assert.match(await run('tieba_replies', { tid: '42', pid: '23' }), /nested/)
  assert.equal(paths.length, 4)
})

test('direct questions use the default forum, broaden empty searches and exclude other forums', async context => {
  const queries = []
  const paths = fakeTieba(context, undefined, async (url, options) => {
    queries.push([url.searchParams.get('kw'), url.searchParams.get('qw'), options.redirect])
    if (queries.length === 1) return new Response('没有找到相关帖子')
    const row = (bar, tid) => `<div class="s_post"><span class="p_title"><a href="/p/${tid}">鸣潮新池</a></span><a class="p_forum" href="/f?kw=${bar}">${bar}</a><div class="p_content">这次流水如何</div></div>`
    return new Response(row('其他', 11) + row('星穹铁道内鬼', 42) + row('星穹铁道内鬼', 42))
  })
  bduss = secret
  context.after(() => { bduss = undefined })
  const data = JSON.parse((await run('tieba_context', { topic: '如何评价鸣潮流水下滑？' })).split('\n')[1])
  assert.deepEqual(queries, [['星穹铁道内鬼', '鸣潮 流水', 'manual'], ['星穹铁道内鬼', '鸣潮', 'manual']])
  assert.deepEqual(data.search.hits.map(hit => hit.tid), ['42'])
  assert.equal(data.discussions[0].url, 'https://tieba.baidu.com/p/42')
  assert.deepEqual(paths, ['/c/f/pb/page', '/c/f/pb/floor'])
  assert.match(tools.get('tieba_context').guidance.text([]), /有具体话题就先调用/)
})

test('empty results remain distinct from a verification page or an unknown response', async context => {
  const pages = ['没有找到相关帖子', '<title>百度安全验证</title>', '<html>error</html>']
  fakeTieba(context, undefined, async () => new Response(pages.shift()))
  bduss = secret
  context.after(() => { bduss = undefined })
  for (const status of ['ok', 'blocked', 'unavailable']) {
    const data = JSON.parse((await run('tieba_search', { bar: `测试${status}`, topic: '未知' })).split('\n')[1])
    assert.equal(data.status, status)
    assert.deepEqual(data.hits, [])
    assert.deepEqual(data.lists, ['latest', 'hot'])
  }
})

test('limited search provides a credential-free browser link and accepts only Tieba thread URLs', async context => {
  const paths = fakeTieba(context, url => {
    if (url.pathname.endsWith('/pb/page')) return { post_list: [{ id: '1', content: url.searchParams.get('kz') }] }
  })
  bduss = secret
  context.after(() => { bduss = undefined })
  const data = JSON.parse((await run('tieba_context', { bar: '星穹铁道内鬼', topic: '鸣潮 流水', refresh: true })).split('\n')[1])
  assert.equal(data.search.browserUrl, 'https://tieba.baidu.com/f/search/res?ie=utf-8&isnew=1&kw=%E6%98%9F%E7%A9%B9%E9%93%81%E9%81%93%E5%86%85%E9%AC%BC&qw=%E9%B8%A3%E6%BD%AE')
  assert.equal(data.search.outcome, 'limited')
  const before = paths.length
  await assert.rejects(run('tieba_read', { tid: 'https://example.com/p/42' }), /Invalid Tieba ID/)
  await assert.rejects(run('tieba_read', { tid: data.search.browserUrl }), /Invalid Tieba ID/)
  assert.equal(paths.length, before)
  const post = await run('tieba_read', { tid: 'https://tieba.baidu.com/p/12345?share=ignored#reply' })
  assert.match(post, /12345/)
  assert.doesNotMatch(post, /ignored/)
})

test('browser links are validated before fetching, deduplicated, capped and stripped of sharing parameters', async context => {
  const paths = fakeTieba(context)
  bduss = secret
  context.after(() => { bduss = undefined })
  const url = 'https://tieba.baidu.com/p/'
  await assert.rejects(run('tieba_read_links', { links: [url + '1', 'https://example.org/p/2'] }))
  assert.equal(paths.length, 0)
  const links = ['1?share=discard', '1#reply', '2', '3', '4'].map(value => url + value)
  const reply = await run('tieba_read_links', { links })
  assert.deepEqual(JSON.parse(reply.split('\n')[1]).threads.map(item => item.url), [url + '1', url + '2', url + '3'])
  assert.equal(paths.length, 3)
  assert.equal(globalThis.fetch.mock.callCount(), 0)
  assert.doesNotMatch(reply, /discard/)
})

test('browser handoff separates redirects from access controls without exposing location or credentials', async context => {
  const codes = [302, 401, 403, 429]
  fakeTieba(context, undefined, async () => new Response(null, { status: codes.shift(), headers: { Location: `https://example.org/?token=${secret}` } }))
  bduss = secret
  context.after(() => { bduss = undefined })
  for (const reason of ['redirect', 'login', 'forbidden', 'rate_limit']) {
    const reply = await run('tieba_search', { bar: reason, topic: '鸣潮' })
    assert.ok(!reply.includes(secret))
    const data = JSON.parse(reply.split('\n')[1])
    assert.equal(data.reason, reason)
    assert.equal(data.status, reason === 'redirect' ? 'unavailable' : 'blocked')
    assert.equal(new URL(data.browserUrl).hostname, 'tieba.baidu.com')
  }
  assert.match(tools.get('tieba_context').guidance.text([]), /读右侧贴吧搜索结果/)
})

test('blocked search finds the requested game on the grossing chart without reading unrelated threads', async context => {
  const paths = fakeTieba(context, url => {
    if (url.pathname.endsWith('/frs/page')) return { thread_list: [
      { id: '10', title: '其他游戏流水榜', reply_num: 999 },
      { id: '12', title: '鸣潮畅销榜下滑' },
    ] }
  })
  bduss = secret
  context.after(() => { bduss = undefined })
  const chat = async topic => JSON.parse((await run('tieba_context', { bar: 'charts', topic })).split('\n')[1])
  const initial = await chat('鸣潮 流水 掉')
  assert.equal(initial.search.status, 'blocked')
  assert.equal(initial.search.outcome, 'found')
  assert.deepEqual(initial.search.hits.map(hit => hit.tid), ['12'])
  assert.equal(initial.discussions[0].title, '鸣潮畅销榜下滑')
  assert.equal((await chat('鸣朝 流水榜')).cached, true)
  const before = paths.length
  const followup = JSON.parse((await run('tieba_search', { bar: 'charts', topic: '鸣潮 榜单' })).split('\n')[1])
  assert.equal(followup.cooldown, true)
  assert.equal(followup.outcome, 'found')
  assert.equal(globalThis.fetch.mock.callCount(), 1)
  assert.equal(paths.length, before)
  assert.equal(paths.filter(path => path.endsWith('/pb/page')).length, 1)
})

test('blocked search still finds a hot topic when latest fails', async context => {
  fakeTieba(context, url => {
    if (url.pathname.endsWith('/frs/page')) return url.searchParams.has('sort_type')
      ? { error_code: '1', error_msg: 'list failed' }
      : { thread_list: [{ id: '78', title: '白银之城新活动' }] }
  })
  bduss = secret
  context.after(() => { bduss = undefined })
  const reply = await run('tieba_context', { bar: 'fallback', topic: '白银' })
  const data = JSON.parse(reply.split('\n')[1])
  assert.equal(data.search.status, 'blocked')
  assert.deepEqual(data.search.failedLists, ['latest'])
  assert.equal(data.incomplete, 1)
  assert.equal(data.discussions[0].title, '白银之城新活动')
})

test('persona guidance responds to live settings without exposing credentials', () => {
  const settings = { enabled: true, memes: 0, length: 'long', autoLearn: false, bduss: secret }
  const registered = new Map()
  apply({ tools: { register: tool => registered.set(tool.name, tool) } },
    Object.fromEntries(Object.keys(settings).map(key => [key, { get: () => settings[key] }])))
  const guide = () => registered.get('tieba_context').guidance.text(['tieba_context'])
  assert.match(guide(), /不用梗/)
  assert.match(guide(), /展开聊/)
  assert.match(guide(), /不要为了学语气主动访问/)
  assert.ok(!guide().includes(secret))
  settings.enabled = false
  assert.match(guide(), /人格已关闭/)
  assert.doesNotMatch(guide(), /玩梗频率/)
})

test('chat ignores moderation posts and filler while retaining actual exchanges', async context => {
  const paths = fakeTieba(context, url => {
    if (url.pathname.endsWith('/frs/page')) return { thread_list: [
      { id: '1', title: '本吧吧规与公告：鸣潮流水话题', reply_num: 999 },
      { id: '2', title: '鸣潮这期池子的流水' }, { id: '3', title: '这条吧规合理吗？' },
    ] }
    if (url.pathname.endsWith('/pb/page')) return { post_list: [
      { id: '8', floor: 1, content: '本层预留给其他公告链接，请勿回复。', sub_post_number: 3 },
      { id: '9', floor: 2, content: '支持 [欢呼]' },
      { id: '10', floor: 3, content: '开池第几天了 [呵呵]', sub_post_number: 2 },
    ] }
    return { subpost_list: [{ content: '[欢呼]' }, { content: '回复 :才第一天啊' }] }
  })
  bduss = secret
  context.after(() => { bduss = undefined })
  const data = JSON.parse((await run('tieba_context', { bar: 'chat', topic: '鸣潮 流水' })).split('\n')[1])
  assert.equal(paths.length, 4)
  assert.equal(data.sampledThreads, 1)
  assert.equal(data.matchingThreads, 1)
  assert.equal(data.styleExamples[0].dialogue[0].floor, 3)
  assert.equal(data.styleExamples[0].dialogue[0].reply, '才第一天啊')
  assert.doesNotMatch(JSON.stringify(data.repeatedAcrossThreads), /呵呵|欢呼|支持|回复/)
  assert.doesNotMatch(JSON.stringify(data), /吧规|预留/)
})

test('forum chat preserves nested context, counts across threads and isolates forums', async context => {
  const paths = fakeTieba(context)
  bduss = secret
  context.after(() => { bduss = undefined })
  const chat = async args => JSON.parse((await run('tieba_context', args)).split('\n')[1])
  const data = await chat({ bar: 'one', topic: 'nested' })
  assert.equal(data.sampledThreads, 2)
  assert.equal(data.sampledMessages, 4)
  assert.deepEqual(data.styleExamples[0].dialogue, [{ floor: 1, prompt: 'body', reply: 'nested' }])
  assert.deepEqual(data.discussions[0].turns[0], { floor: 1, text: 'body', replies: ['nested'] })
  assert.deepEqual(data.repeatedAcrossThreads[0], ['body', 2])
  assert.equal((await chat({ bar: 'one' })).cached, true)
  assert.equal(paths.length, 8)
  const unrelated = await chat({ bar: 'two', topic: 'absent' })
  assert.equal(unrelated.search.status, 'blocked')
  assert.equal(unrelated.matchingThreads, 0)
  assert.deepEqual(unrelated.discussions, [])
  assert.equal(unrelated.styleExamples.length, 2)
  assert.equal(paths.length, 16)
  assert.equal((await chat({})).bar, '星穹铁道内鬼')
  bduss = undefined
  await assert.rejects(chat({ bar: 'one' }), /BDUSS/)
  await assert.rejects(run('tieba_context', { bar: 'fresh' }), /BDUSS/)
})


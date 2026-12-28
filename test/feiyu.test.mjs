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

function fakeTieba(context) {
  const paths = []
  context.mock.method(https, 'get', (options, respond) => {
    assert.equal(options.headers.Cookie, `BDUSS=${secret}`)
    const url = new URL(options.path, 'https://tieba.baidu.com')
    paths.push(url.pathname)
    const payload = {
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
  assert.deepEqual([...tools.keys()], ['tieba_context', 'tieba_list', 'tieba_read', 'tieba_replies'])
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
  assert.equal(paths.length, 6)
  const unrelated = await chat({ bar: 'two', topic: 'absent' })
  assert.equal(unrelated.matchingThreads, 0)
  assert.deepEqual(unrelated.discussions, [])
  assert.equal(unrelated.styleExamples.length, 2)
  assert.equal(paths.length, 12)
  assert.equal((await chat({})).bar, '星穹铁道内鬼')
  bduss = undefined
  await assert.rejects(chat({ bar: 'one' }), /BDUSS/)
  await assert.rejects(run('tieba_context', { bar: 'fresh' }), /BDUSS/)
})


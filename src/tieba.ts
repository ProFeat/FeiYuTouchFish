import * as service from '../../workerTouchFish/src/tiebaService.ts'
import { threadId } from './search.ts'

function id(value: string) {
  if (!/^[1-9]\d{0,19}$/.test(value)) throw new Error('Invalid Tieba ID')
  return value
}

function checkedPage(page: number) {
  if (!Number.isInteger(page) || page < 1 || page > 1000) throw new Error('Invalid page (1-1000)')
  return page
}

export function createTieba(secret: () => string, api = service) {
  function credential() {
    const value = secret().trim()
    if (!value) throw new Error('请在「肥鱼今天吃什么」插件设置中填写贴吧 BDUSS，请勿将凭据发到聊天中。')
    if (!/^[\x21-\x7e]+$/.test(value) || value.includes(';') || /^BDUSS=/i.test(value)) throw new Error('请仅填写 BDUSS 的值，不要粘贴完整 Cookie。')
    return `BDUSS=${value}`
  }

  return {
    async loggedIn(signal: AbortSignal) {
      const response = await fetch('https://tieba.baidu.com/dc/common/tbs', {
        headers: { Cookie: credential() }, redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      })
      if (!response.ok) throw new Error('Login check failed')
      const data = await response.json() as { is_login?: number | string }
      if (data.is_login === 0 || data.is_login === '0') return false
      if (data.is_login === 1 || data.is_login === '1') return true
      throw new Error('Unknown login status')
    },
    async list(bar: string, sort: service.ThreadSortMode = 'latest', keyword = '', limit: 30 | 100 = 30) {
      const name = bar.trim()
      if (!name || name.length > 60 || !['latest', 'hot'].includes(sort)) throw new Error('Invalid forum or sort')
      const cookie = credential()
      const threads = await api.fetchThreads(name, cookie, limit, Math.ceil(limit / 15), sort)
      return threads.filter(thread => thread.title.includes(keyword.trim())).map(thread => ({
        ...thread, url: `https://tieba.baidu.com/p/${id(thread.tid)}`,
      }))
    },
    async read(tid: string, page = 1) {
      return api.fetchThreadPostPage(threadId(tid), credential(), checkedPage(page), 15)
    },
    async replies(tid: string, pid: string, page = 1) {
      return api.fetchSubReplies(threadId(tid), id(pid), credential(), checkedPage(page))
    },
  }
}
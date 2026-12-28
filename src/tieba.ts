import * as service from '../../workerTouchFish/src/tiebaService.ts'
import { searchForum, threadId } from './search.ts'

function id(value: string) {
  if (!/^[1-9]\d{0,19}$/.test(value)) throw new Error('Invalid Tieba ID')
  return value
}

function checkedPage(page: number) {
  if (!Number.isInteger(page) || page < 1 || page > 1000) throw new Error('Invalid page (1-1000)')
  return page
}

export function createTieba(secret: () => string, api = service) {
  const limited = new Map<string, { until: number, reason: string | undefined, lists: Map<service.ThreadSortMode, service.TiebaThread[]> }>()
  function cooldown(bar: string) {
    const entry = limited.get(bar)
    if (entry && entry.until > Date.now()) return entry
    limited.delete(bar)
    return undefined
  }

  function credential() {
    const value = secret().trim()
    if (!value) throw new Error('请在「肥鱼今天吃什么」插件设置中填写贴吧 BDUSS，请勿将凭据发到聊天中。')
    if (!/^[\x21-\x7e]+$/.test(value) || value.includes(';') || /^BDUSS=/i.test(value)) throw new Error('请仅填写 BDUSS 的值，不要粘贴完整 Cookie。')
    return `BDUSS=${value}`
  }

  return {
    async search(bar: string, topic: string) {
      if (!bar.trim() || bar.length > 60 || !topic.trim() || topic.length > 80) throw new Error('Invalid forum or topic')
      const name = bar.trim()
      const cookie = credential()
      const recent = cooldown(name)
      if (recent) return { status: 'blocked' as const, reason: recent.reason, hits: [], skipped: true }
      const page = await searchForum(name, topic.trim(), cookie)
      if (page.status === 'blocked') {
        limited.set(name, { until: Date.now() + 60_000, reason: page.reason, lists: new Map() })
        if (limited.size > 10) limited.delete(limited.keys().next().value!)
      }
      return { ...page, skipped: false }
    },
    async list(bar: string, sort: service.ThreadSortMode = 'latest', keyword = '') {
      const name = bar.trim()
      if (!name || name.length > 60 || !['latest', 'hot'].includes(sort)) throw new Error('Invalid forum or sort')
      const cookie = credential()
      const recent = cooldown(name)
      const threads = recent?.lists.get(sort) ?? await api.fetchThreads(name, cookie, 30, 2, sort)
      recent?.lists.set(sort, threads)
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
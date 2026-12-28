import * as service from '../../workerTouchFish/src/tiebaService.ts'
import { searchForum } from './search.ts'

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
    async search(bar: string, topic: string) {
      if (!bar.trim() || bar.length > 60 || !topic.trim() || topic.length > 80) throw new Error('Invalid forum or topic')
      return searchForum(bar.trim(), topic.trim(), credential())
    },
    async list(bar: string, sort: service.ThreadSortMode = 'latest', keyword = '') {
      const name = bar.trim()
      if (!name || name.length > 60 || !['latest', 'hot'].includes(sort)) throw new Error('Invalid forum or sort')
      const threads = await api.fetchThreads(name, credential(), 30, 2, sort)
      return threads.filter(thread => thread.title.includes(keyword.trim())).map(thread => ({
        ...thread, url: `https://tieba.baidu.com/p/${id(thread.tid)}`,
      }))
    },
    async read(tid: string, page = 1) {
      return api.fetchThreadPostPage(id(tid), credential(), checkedPage(page), 15)
    },
    async replies(tid: string, pid: string, page = 1) {
      return api.fetchSubReplies(id(tid), id(pid), credential(), checkedPage(page))
    },
  }
}
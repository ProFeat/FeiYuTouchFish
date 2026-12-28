import * as service from '../../workerTouchFish/src/tiebaService.ts'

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
    if (!value) throw new Error('肥鱼今天吃什么需要在本地配置 FEIYU_BDUSS，请勿将凭据发到聊天中。')
    if (!/^[\x21-\x7e]+$/.test(value) || value.includes(';')) throw new Error('Invalid BDUSS')
    return `BDUSS=${value}`
  }

  return {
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
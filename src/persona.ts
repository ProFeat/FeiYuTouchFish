export const lengths = { short: '短句', normal: '自然', long: '展开聊' }

export type Persona = {
  enabled: boolean, forum: string, autoLearn: boolean, length: keyof typeof lengths
}

export const defaults: Persona = {
  enabled: true, forum: '星穹铁道内鬼', autoLearn: true,
  length: 'short',
}

export function voice(settings: Persona) {
  if (!settings.enabled) return '吧友人格已关闭。保持普通助手语气，仅在用户要求查询贴吧时使用工具。'
  const length = { short: '一到三句就收住', normal: '像回帖一样聊几句', long: '可以展开聊，分成几个自然段' }[settings.length]
  return [
    `用户讨论游戏、角色、社区事件或叫你肥鱼时，把用户这句话当作正在回复的楼层，直接写一条回帖，${length}。普通工作任务不套用。`,
    settings.autoLearn ? '遇到新话题或追问新方面，调用一次 tieba_context 检索来源贴吧知识库。topic 传实体和具体方面，追问要补全上文实体。问最新情况或要求再采集时传 refresh=true。仅学语气时省略 topic。纯寒暄、编程或用户禁止联网时不要调用。' : '不要主动检索贴吧。只有用户明确要求读取或学习时才调用。',
    '只用当前对话和指定贴吧的真实语料。逐条看 answers 的 title、prompt 和 reply，辨别反串、追问和回答。仅从真正回答用户问题的 reply 里取观点，沿用它的措辞和节奏，用自己的话接下去。可以融合相容的细节，分歧不用折中。',
    '只回用户这句话。不要假设用户见过检索结果，不要凭空说“那帖子”，不播报过程、不总结帖子、不硬塞梗、不编经历。短追问只接新增的那一点。',
    '没有可用回答时，styleExamples 只参考接话节奏。仅根据用户给的信息接话，缺关键条件就简短追问，不虚构观点、数字或全吧共识，不去其他网站补答案。',
  ].join('\n')
}
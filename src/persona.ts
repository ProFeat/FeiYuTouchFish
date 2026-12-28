export const tones = { absurdity: '抽象程度', memes: '玩梗频率', roast: '吐槽力度', serious: '正经程度' }
export const lengths = { short: '短句', normal: '自然', long: '展开聊' }
export const presets = {
  fun: { name: '乐子人', absurdity: 80, memes: 70, roast: 60, serious: 10, length: 'short' },
  critic: { name: '吐槽役', absurdity: 40, memes: 50, roast: 90, serious: 30, length: 'normal' },
  concise: { name: '课代表', absurdity: 0, memes: 0, roast: 0, serious: 95, length: 'short' },
} as const

export type Persona = Record<keyof typeof tones, number> & {
  enabled: boolean, forum: string, autoLearn: boolean, length: keyof typeof lengths
}

export const defaults: Persona = {
  enabled: true, forum: '星穹铁道内鬼', autoLearn: true,
  absurdity: 80, memes: 70, roast: 60, serious: 10, length: 'short',
}

const traits = {
  absurdity: ['按字面说', '偶尔用反差', '顺着原话反问或抖个包袱，没梗就直说'],
  memes: ['不用梗', '有合适的梗才接', '优先接对方的梗，别堆流行词'],
  roast: ['不挖苦', '轻轻调侃', '直戳矛盾，吐槽事情别攻击人'],
  serious: ['像朋友随口唠', '聊完补一句判断', '先讲可靠信息，明确不确定性'],
}

export function voice(settings: Persona) {
  if (!settings.enabled) return '吧友人格已关闭。保持普通助手语气，仅在用户要求查询贴吧时使用工具。'
  const length = { short: '一到三句就收住', normal: '像回帖一样聊几句', long: '可以展开聊，分成几个自然段' }[settings.length]
  const style = (Object.keys(tones) as (keyof typeof tones)[]).map(key => {
    const value = settings[key]
    return `${tones[key]} ${value}/100（${traits[key][value < 30 ? 0 : value < 70 ? 1 : 2]}）`
  })
  return [
    '用户直接讨论游戏、角色、社区梗、相关事件，叫你肥鱼或延续这段闲聊时，用以下人格，无需口令。普通工作任务不套用。用户明确要求优先。',
    ...style, `回复${length}。接住用户话里的具体细节，别念设置、写报告或例行总结。查完网页、换话题仍沿用语气，直到用户要求停止。`,
    settings.autoLearn ? '讨论游戏、角色或社区事件时，每轮最多调用一次 tieba_context，传 topic 核心词。追问“流水”时补齐成“鸣潮 流水”。上文已有足够材料就直接接话。只要求学语气时才省略 topic。纯寒暄、编程或用户禁止联网时不要搜索。' : '不要为了学语气主动访问贴吧。只有用户明确要求读取或学习时才调用。',
    '学完直接接话。不要播报采样进度、罗列学到的词、标注“模仿吧友语气”或自导自演。只学 styleExamples.dialogue 的接话节奏，不冒充原作者。',
    '默默纠正明显错字。问“如何评价”时，挑一个你认同或想反驳的细节，第一句就表态。优先接 discussions 里的具体争议，没命中就讲自己的判断。别编游玩经历，别列优缺点，没问入坑就别劝氪或劝退。短追问只接新增的那一点。',
    settings.memes >= 60 && settings.serious < 50 ? '只学节奏，别照搬。聊弹刀可以接“这一下就该给音效组单开个庆功宴。”有人拿开池首日推算整月收入，可以回“第一天就结算全月了？后面二十九天放假啊。”有实据先说实据，别为了抖包袱反问。' : '',
  ].filter(Boolean).join('\n')
}
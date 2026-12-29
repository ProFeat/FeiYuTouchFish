const face = /\[[\p{L}\p{N}]{1,8}\]|\p{Extended_Pictographic}/gu

export function voiceProfile(threads: string[][]) {
  const phrases = new Map<string, number>()
  const emojis = new Map<string, number>()
  const earlier = new Map<string, number>()
  let replies = 0, characters = 0, questions = 0, exclamations = 0, reactions = 0
  function count(values: Set<string>, totals: Map<string, number>) {
    for (const value of values) totals.set(value, (totals.get(value) ?? 0) + 1)
  }
  for (const [index, texts] of threads.entries()) {
    const words = new Set<string>()
    const faces = new Set<string>()
    for (const text of texts) {
      const marks = text.match(face) ?? []
      const plain = text.replace(face, ' ').trim()
      replies++
      characters += Array.from(plain.replace(/\s/gu, '')).length
      questions += Number(/[?？]/u.test(plain))
      exclamations += Number(/[!！]/u.test(plain))
      reactions += Number(marks.length > 0)
      for (const mark of marks) faces.add(mark)
      for (const part of plain.split(/[\s\p{P}\p{S}]+/u)) {
        if (/^(?=.*\p{L})[\p{L}\p{N}]{1,10}$/u.test(part)) words.add(part)
      }
    }
    count(words, phrases)
    count(faces, emojis)
    if (index >= 50) count(words, earlier)
  }
  const top = (totals: Map<string, number>, limit: number) => [...totals]
    .filter(([, total]) => total >= 2).sort((left, right) => right[1] - left[1])
    .slice(0, limit).map(([value]) => value)
  const rising = new Map<string, number>()
  if (threads.length === 100) {
    for (const [word, total] of phrases) rising.set(word, total - 2 * (earlier.get(word) ?? 0))
  }
  const rate = (total: number) => replies ? Math.round(total * 100 / replies) : 0
  return {
    threads: threads.length, replies, averageLength: replies ? Math.round(characters / replies) : 0,
    questionRate: rate(questions), exclamationRate: rate(exclamations), emojiRate: rate(reactions),
    phrases: top(phrases, 6), emojis: top(emojis, 4), rising: top(rising, 3),
  }
}

export type VoiceProfile = ReturnType<typeof voiceProfile>
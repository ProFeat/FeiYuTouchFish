import { homedir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'

const model = 'Xenova/bge-small-zh-v1.5'
const version = `${model}:q8:cls:1`
const dimensions = 512

async function load() {
  const { pipeline } = await import('@huggingface/transformers')
  return pipeline('feature-extraction', model, {
    dtype: 'q8', device: 'cpu', cache_dir: join(homedir(), '.feiyu', 'models'),
  })
}

let pending: ReturnType<typeof load> | undefined
export async function embed(texts: string[]) {
  pending ??= load().catch(error => { pending = undefined; throw error })
  const extract = await pending
  const output = await extract(texts, { pooling: 'cls', normalize: true })
  if (output.dims[1] !== dimensions) throw new Error('Unexpected embedding dimensions')
  const data = output.data as Float32Array
  return texts.map((_, index) => data.slice(index * dimensions, (index + 1) * dimensions))
}

type Thread = { title: string, turns: { floor: number, text: string, replies: string[] }[] }
type Database = <Result>(action: (db: DatabaseSync) => Result) => Result

export function semanticIndex(database: Database, account: string, encode = embed) {
  async function update(bar: string, active: () => boolean) {
    while (active()) {
      const rows = database(db => {
        db.exec(`CREATE TABLE IF NOT EXISTS embeddings (
          account TEXT, bar TEXT, url TEXT, version TEXT, knowledge BLOB, style BLOB,
          PRIMARY KEY(account, bar, url),
          FOREIGN KEY(account, bar, url) REFERENCES threads(account, bar, url) ON DELETE CASCADE)`)
        return db.prepare(`SELECT url, sample FROM threads AS source WHERE account = ? AND bar = ?
          AND NOT EXISTS (SELECT 1 FROM embeddings AS saved WHERE saved.account = source.account
            AND saved.bar = source.bar AND saved.url = source.url AND saved.version = ?)
          ORDER BY collected DESC LIMIT 8`).all(account, bar, version)
      })
      if (!rows.length) return
      const texts = rows.flatMap(row => {
        const item: Thread = JSON.parse(String(row.sample))
        const opening = item.turns.find(turn => turn.floor === 1)?.text ?? ''
        const prompt = item.turns.find(turn => turn.replies.length)?.text ?? item.title
        const replies = item.turns.flatMap(turn => turn.floor === 1 ? turn.replies : [turn.text, ...turn.replies])
        return [[item.title, opening, ...replies].join(' ').slice(0, 500), prompt]
      })
      const vectors = await encode(texts)
      if (!active()) return
      database(db => {
        const insert = db.prepare(`INSERT OR REPLACE INTO embeddings (account,bar,url,version,knowledge,style)
          SELECT account,bar,url,?,?,? FROM threads WHERE account = ? AND bar = ? AND url = ? AND sample = ?`)
        db.exec('BEGIN IMMEDIATE')
        rows.forEach((row, index) => insert.run(version, Buffer.from(vectors[index * 2]!.buffer as ArrayBuffer),
          Buffer.from(vectors[index * 2 + 1]!.buffer as ArrayBuffer), account, bar, String(row.url), String(row.sample)))
        db.exec('COMMIT')
      })
    }
  }

  async function search(bar: string, topic: string, utterance: string, active: () => boolean) {
    const [knowledge, style] = await encode([`为这个句子生成表示以用于检索相关文章：${topic}`, utterance || topic])
    if (!active()) return []
    return database(db => {
      const similarity = (query: Float32Array) => (blob: unknown) => {
        if (!(blob instanceof Uint8Array) || blob.byteLength !== dimensions * 4) return 0
        const vector = new Float32Array(blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength))
        let sum = 0
        for (let index = 0; index < dimensions; index++) sum += query[index]! * vector[index]!
        return sum
      }
      db.function('knowledge_score', similarity(knowledge!))
      db.function('style_score', similarity(style!))
      const select = `SELECT url, knowledge_score(knowledge) AS relevance, style_score(style) AS tone
        FROM embeddings WHERE account = ? AND bar = ? AND version = ?`
      return db.prepare(`WITH ranked AS MATERIALIZED (${select}),
        facts AS (SELECT * FROM ranked ORDER BY relevance DESC LIMIT 20),
        examples AS (SELECT * FROM ranked ORDER BY tone DESC LIMIT 10)
        SELECT sample, relevance, tone FROM (SELECT * FROM facts UNION SELECT * FROM examples)
        JOIN threads USING(url) WHERE account = ? AND bar = ?`).all(account, bar, version, account, bar)
    })
  }
  return { update, search }
}
import { fork } from 'node:child_process'
import { setImmediate as yieldTurn } from 'node:timers/promises'
import type { DatabaseSync } from 'node:sqlite'

const model = 'Xenova/bge-small-zh-v1.5'
const floatVersion = `${model}:q8:cls:1`
const version = `${floatVersion}:int8`
const dimensions = 512

function quantize(vector: Float32Array) {
  if (vector.length !== dimensions) throw new Error('Unexpected embedding dimensions')
  let peak = 0
  for (const value of vector) peak = Math.max(peak, Math.abs(value))
  const bytes = Buffer.alloc(dimensions)
  if (peak > 0) {
    for (let index = 0; index < dimensions; index++) bytes.writeInt8(Math.round(vector[index]! * 127 / peak), index)
  }
  return bytes
}

function similarity(query: Float32Array) {
  const norm = Math.hypot(...query)
  return (blob: unknown) => {
    if (!norm || !(blob instanceof Uint8Array) || blob.byteLength !== dimensions) return 0
    const vector = new Int8Array(blob.buffer, blob.byteOffset, dimensions)
    let dot = 0, squared = 0
    for (let index = 0; index < dimensions; index++) {
      const value = vector[index]!
      dot += query[index]! * value
      squared += value * value
    }
    return squared ? dot / (norm * Math.sqrt(squared)) : 0
  }
}

export function createInference() {
  let stopped = false
  let worker: ReturnType<typeof launch> | undefined
  function launch() {
    const entry = new URL(import.meta.url.endsWith('.ts') ? './inference.ts' : './inference.js', import.meta.url)
    const child = fork(entry, [], {
      serialization: 'advanced', execArgv: [], windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    })
    let sequence = 0
    const requests = new Map<number, { resolve(data: Float32Array): void, reject(error: Error): void }>()
    child.on('message', ({ id, data }: { id: number, data?: Float32Array }) => {
      const request = requests.get(id)
      if (!request) return
      requests.delete(id)
      if (data instanceof Float32Array) request.resolve(data)
      else request.reject(new Error('Embedding failed'))
    })
    function fail(error: Error) {
      for (const request of requests.values()) request.reject(error)
      requests.clear()
    }
    child.on('error', fail)
    const closed = new Promise<void>(resolve => child.once('close', () => {
      fail(new Error('Inference process closed'))
      worker = undefined
      resolve()
    }))
    async function run(texts: string[]) {
      const id = ++sequence
      try {
        const data = await new Promise<Float32Array>((resolve, reject) => {
          requests.set(id, { resolve, reject })
          child.send({ id, texts }, error => { if (error) reject(error) })
        })
        if (data.length !== texts.length * dimensions) throw new Error('Unexpected embedding dimensions')
        return texts.map((_, index) => data.subarray(index * dimensions, (index + 1) * dimensions))
      } finally { requests.delete(id) }
    }
    return { run, close() {
      fail(new Error('Inference stopped'))
      child.kill()
      return closed
    } }
  }
  async function encode(texts: string[]) {
    if (stopped) throw new Error('Inference stopped')
    worker ??= launch()
    return worker.run(texts)
  }
  async function dispose() {
    stopped = true
    await worker?.close()
  }
  return { encode, dispose }
}

export type Encoder = ReturnType<typeof createInference>['encode']

type Thread = { title: string, turns: { floor: number, text: string, replies: string[] }[] }
type Database = <Result>(action: (db: DatabaseSync) => Result) => Result

export function semanticIndex(database: Database, account: string, encode: Encoder) {
  async function update(bar: string, active: () => boolean) {
    let migrating = true
    while (active()) {
      const rows = database(db => {
        db.exec(`CREATE TABLE IF NOT EXISTS embeddings (
          account TEXT, bar TEXT, url TEXT, version TEXT, knowledge BLOB, style BLOB,
          PRIMARY KEY(account, bar, url),
          FOREIGN KEY(account, bar, url) REFERENCES threads(account, bar, url) ON DELETE CASCADE)`)
        if (migrating) {
          db.function('pack_vector', blob => {
            if (!(blob instanceof Uint8Array)) throw new Error('Invalid embedding')
            return quantize(new Float32Array(Uint8Array.from(blob).buffer))
          })
          const batch = 128
          const converted = db.prepare(`UPDATE embeddings SET knowledge = pack_vector(knowledge),
            style = pack_vector(style), version = ? WHERE rowid IN (
              SELECT rowid FROM embeddings WHERE account = ? AND bar = ? AND version = ?
                AND typeof(knowledge) = 'blob' AND typeof(style) = 'blob'
                AND length(knowledge) = ? AND length(style) = ? LIMIT ?
            )`).run(version, account, bar, floatVersion, dimensions * 4, dimensions * 4, batch)
          migrating = converted.changes === batch
          if (migrating) return
        }
        return db.prepare(`SELECT url, sample FROM threads AS source WHERE account = ? AND bar = ?
          AND NOT EXISTS (SELECT 1 FROM embeddings AS saved WHERE saved.account = source.account
            AND saved.bar = source.bar AND saved.url = source.url AND saved.version = ?)
          ORDER BY collected DESC LIMIT 8`).all(account, bar, version)
      })
      if (!rows) {
        await yieldTurn()
        continue
      }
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
        rows.forEach((row, index) => insert.run(version, quantize(vectors[index * 2]!),
          quantize(vectors[index * 2 + 1]!), account, bar, String(row.url), String(row.sample)))
        db.exec('COMMIT')
      })
    }
  }

  async function search(bar: string, topic: string, utterance: string, active: () => boolean) {
    const [knowledge, style] = await encode([`为这个句子生成表示以用于检索相关文章：${topic}`, utterance || topic])
    if (!active()) return []
    return database(db => {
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
import { homedir } from 'node:os'
import { join } from 'node:path'

process.once('disconnect', () => process.exit(0))

async function load() {
  const { pipeline } = await import('@huggingface/transformers')
  return pipeline('feature-extraction', 'Xenova/bge-small-zh-v1.5', {
    dtype: 'q8', device: 'cpu', cache_dir: join(homedir(), '.feiyu', 'models'),
  })
}

let pending: ReturnType<typeof load> | undefined
process.on('message', async ({ id, texts }: { id: number, texts: string[] }) => {
  try {
    pending ??= load().catch(error => { pending = undefined; throw error })
    const extract = await pending
    const output = await extract(texts, { pooling: 'cls', normalize: true })
    if (output.dims[1] !== 512) throw new Error('Unexpected embedding dimensions')
    if (process.connected) process.send?.({ id, data: output.data })
  } catch {
    if (process.connected) process.send?.({ id })
  }
})
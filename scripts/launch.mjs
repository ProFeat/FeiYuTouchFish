import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve('node_modules/@deepseek-ai/dsh')
const { bin } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const temp = mkdtempSync(join(tmpdir(), 'feiyu-'))
try {
  const patch = join(temp, 'feiyu.yml')
  writeFileSync(patch, JSON.stringify([{ insert: [{ id: 'feiyu', name: resolve('dist/index.js') }] }]))
  const child = spawnSync(process.execPath, [join(root, typeof bin === 'string' ? bin : bin.dsh),
    'web', '--patch', patch, ...process.argv.slice(2)], { stdio: 'inherit' })
  if (child.error) throw child.error
  process.exitCode = child.status ?? 1
} finally {
  rmSync(temp, { recursive: true, force: true })
}
// Run from the repository root with node docs/codebase/refresh.mjs.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'

const cwd = fileURLToPath(new URL('../../', import.meta.url))
function git(args, input) {
  return execFileSync('git', args, { cwd, input, maxBuffer: 128 * 1024 * 1024 })
}

function category(path) {
  if (/^(docs|assets|references|\.dsh)\//.test(path)) return
  if (/(^|\/)(generated|vendor|dist|lib|node_modules|tests\/fixtures)\/|\.(generated|min)\./.test(path)) return
  if (!/\.(?:[cm]?[jt]sx?|py|cpp|hpp|css|sh|pine)$/.test(path) && !path.startsWith('.githooks/')) return
  if (/^e2e\/|(^|\/)(tests?|__tests__)\/|\.(spec|test)\./.test(path)) return 'test'
  if (/(^|\/)(scripts|\.githooks)\/|\.config\.|^apps\/docs\//.test(path)) return 'tool'
  return 'src'
}

// A line-oriented estimate. Only strip comments starting at the first
// non-whitespace character. Code followed by a comment counts once.
function count(source, extension) {
  const hash = ['.py', '.sh', ''].includes(extension)
  const lines = source.split(/\r\n?|\n/)
  if (lines.at(-1) === '') lines.pop()
  let block = false, comments = 0, blank = 0
  for (const line of lines) {
    let text = line.trim()
    if (!text) {
      blank++
      continue
    }
    if (hash) {
      if (text.startsWith('#')) comments++
      continue
    }
    while (block || text.startsWith('/*')) {
      const end = text.indexOf('*/', block ? 0 : 2)
      block = end < 0
      if (block) break
      text = text.slice(end + 2).trimStart()
    }
    if (block || !text || text.startsWith('//') || /^\{\/\*.*\*\/\}$/.test(text)) comments++
  }
  return [lines.length - comments - blank, comments, blank]
}

// Load each distinct blob only once across all days. Read sizes as bytes,
// so paths and source containing non-ASCII characters stay intact.
const cache = new Map()
function loadBlobs(missing) {
  const ids = [...missing.keys()]
  for (let i = 0; i < ids.length; i += 500) {
    const batch = ids.slice(i, i + 500)
    const data = git(['cat-file', '--batch'], batch.join('\n') + '\n')
    let offset = 0
    for (const id of batch) {
      const start = data.indexOf(10, offset) + 1
      const [sha, type, size] = data.toString('ascii', offset, start - 1).split(' ')
      const end = start + Number(size)
      if (sha !== id || type !== 'blob' || data[end] !== 10) throw Error('Invalid Git blob ' + id)
      const source = data.toString('utf8', start, end)
      for (const ext of missing.get(id)) cache.set(id + ext, count(source, ext))
      offset = end + 1
    }
  }
}

function inventory(commit) {
  const files = []
  const missing = new Map()
  for (const record of git(['ls-tree', '-rz', commit]).toString().split('\0')) {
    if (!record.startsWith('100')) continue // no symlinks or submodules
    const [meta, path] = record.split('\t')
    const kind = category(path)
    if (!kind) continue
    const id = meta.split(' ')[2], ext = extname(path)
    files.push([path, kind, id + ext])
    if (cache.has(id + ext)) continue
    if (!missing.has(id)) missing.set(id, new Set())
    missing.get(id).add(ext)
  }
  loadBlobs(missing)
  return files.map(([path, kind, key]) => [path, kind, ...cache.get(key)])
}

// Sample the last first-parent commit of each calendar day in UTC+8.
const log = git(['log', '--first-parent', '--format=%H %ct', 'HEAD']).toString().trim()
const commits = log.split('\n').map(row => {
  const [id, seconds] = row.split(' ')
  return { id, day: new Date((Number(seconds) + 28800) * 1000).toISOString().slice(0, 10) }
})
const head = commits[0]
const history = []
let files
for (let ago = 30; ago >= 0; ago--) {
  const day = new Date(Date.parse(head.day) - ago * 86400000).toISOString().slice(0, 10)
  const commit = commits.find(c => c.day <= day)
  if (!commit) continue
  if (history.at(-1)?.id !== commit.id) files = inventory(commit.id)
  const totals = { day, id: commit.id, src: 0, test: 0, tool: 0, files: files.length }
  for (const [, kind, code] of files) totals[kind] += code
  history.push(totals)
}

// Classic script works on file:// without a server or a fetch request.
const rows = files.map(row => JSON.stringify(row)).join(',\n')
writeFileSync(new URL('snapshot.js', import.meta.url),
  `const snapshot = {history:${JSON.stringify(history, null, 2)},files:[\n${rows}\n]}\n`)
console.table(history)

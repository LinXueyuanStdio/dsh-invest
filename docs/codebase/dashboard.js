const $ = id => document.getElementById(id)
const fmt = n => n.toLocaleString('en-US')
const pct = n => n > 0 && n < .001 ? '<0.1%' : (n * 100).toFixed(1) + '%'
const esc = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const colors = ['#3065f1', '#0eae91', '#8863e6', '#f5a235', '#92a4c2']
const labels = { total: '代码总量', src: '源码', test: '测试', tool: '工程', files: '代码文件' }
const days = snapshot.history.map(d => ({ ...d, total: d.src + d.test + d.tool }))
const head = days.at(-1)
const paths = {
  commit: 'M2 12h5m10 0h5 M7 12a5 5 0 1 0 10 0a5 5 0 1 0 -10 0',
  calendar: 'M4 5h16v16H4z M8 3v4m8-4v4M4 10h16',
  info: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0 M12 11v5m0-9v.5',
  total: 'm3 7 9-5 9 5-9 5z M3 12l9 5 9-5M3 17l9 5 9-5',
  src: 'm7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16',
  test: 'M9 3h6M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3 M8 14h8',
  files: 'M6 3h8l5 5v13H6zM14 3v6h5M9 13h7m-7 4h5',
  export: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',
  search: 'M4 10a6.5 6.5 0 1 0 13 0a6.5 6.5 0 1 0 -13 0M15 15l6 6',
  folder: 'M3 5h7l2 3h9v12H3zM3 11h18',
  prev: 'm15 6-6 6 6 6', next: 'm9 6 6 6-6 6', close: 'M6 6l12 12M6 18 18 6',
}
function icon(name, size = 16) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`
}
$('version').innerHTML = icon('commit') + head.id.slice(0, 9)
$('date').innerHTML = icon('calendar') + head.day
for (const id of ['export', 'prev', 'next', 'close', 'help']) {
  $(id).insertAdjacentHTML('afterbegin', icon(id === 'help' ? 'info' : id))
}
$('help').onclick = () => document.querySelector('dialog').showModal()
$('query').insertAdjacentHTML('beforebegin', icon('search'))

function tabs(id, change) {
  $(id).onclick = e => {
    const active = e.target.closest('button')
    if (!active) return
    for (const b of $(id).children) b.setAttribute('aria-pressed', b === active)
    change(active.dataset.key)
  }
}

let period = days, series = 'total'
function line(values, left, top, width, height, low, high) {
  const points = values.map((v, i) => [
    left + width * i / Math.max(values.length - 1, 1),
    top + height * (high - v) / (high - low || 1),
  ])
  return {
    points,
    path: 'M' + points.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join(' L'),
  }
}
function area(path, bottom, id, color, thickness) {
  return `<defs><linearGradient id="${id}" x2="0" y2="1">
    <stop stop-color="${color}" stop-opacity=".21"/><stop offset="1" stop-color="${color}" stop-opacity=".015"/>
    </linearGradient></defs><path d="${path} ${bottom}Z" fill="url(#${id})"/>
    <path d="${path}" fill="none" stroke="${color}" stroke-width="${thickness}" stroke-linejoin="round" stroke-linecap="round"/>`
}
function metrics() {
  $('metrics').innerHTML = ['total', 'src', 'test', 'files'].map((key, i) => {
    const data = period.map(d => d[key])
    const base = data[0], delta = head[key] - base
    const { path } = line(data, 1, 2, 94, 35, Math.min(...data), Math.max(...data))
    const diff = base ? (delta < 0 ? '↘ ' : delta ? '↗ ' : '') + esc(pct(Math.abs(delta) / base)) : '—'
    const title = ['代码总行数', '源码行数', '测试行数', '代码文件数'][i]
    return `<article class="panel metric" style="--accent:${colors[i]}">
      <div class="row"><span class="symbol">${icon(key, 18)}</span>${title}</div>
      <div class="value">${fmt(head[key])}</div>
      <div class="change" title="${period[0].day} · ${fmt(base)}"><b>${diff}</b><span>较 ${period.length - 1} 天前</span></div>
      <svg class="spark" viewBox="0 0 96 42" aria-hidden="true">${area(path, 'V42 H1', key, colors[i], 2)}</svg>
    </article>`
  }).join('')
}

const plot = $('plot')
let points, cursor
function draw() {
  hideTip()
  const start = period[0]
  const delta = head[series] - start[series]
  $('interval').textContent = `${start.day} 至 ${head.day}　·　净${delta < 0 ? '减少' : '增加'} ${fmt(Math.abs(delta))} 行`
  const w = plot.clientWidth, h = plot.clientHeight, left = 47, bottom = h - 29
  const values = period.map(d => d[series])
  const min = Math.min(...values), max = Math.max(...values)
  const span = max - min || Math.max(max * .05, 5)
  const power = 10 ** Math.floor(Math.log10(span / 4))
  const step = [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= span / 5)
  const low = Math.max(0, Math.floor((min - span * .04) / step) * step)
  const high = Math.ceil((max + span * .04) / step) * step
  const color = colors[['total','src','test','tool'].indexOf(series)]
  const curve = line(values, left, 10, w - left - 21, bottom - 10, low, high)
  points = curve.points
  let svg = ''
  for (let v = low; v <= high; v += step) {
    const y = bottom - (bottom - 10) * (v - low) / (high - low)
    svg += `<text x="0" y="${y+4}">${v >= 10000 ? v / 10000 + '万' : fmt(v)}</text>
      <path stroke="#dfe6f1" stroke-dasharray="4 4" d="M${left} ${y}H${w-15}"/>`
  }
  const ticks = Math.min(Math.floor((w - left) / 75), period.length - 1)
  for (let n = 0; n <= ticks; n++) {
    const i = Math.round(n * (period.length - 1) / (ticks || 1))
    svg += `<text x="${points[i][0]}" y="${h-4}" text-anchor="middle">${period[i].day.slice(5).replace('-', '/')}</text>`
  }
  const [x, y] = points.at(-1)
  $('graph').innerHTML = svg + area(curve.path, `V${bottom} H${left}`, 'fill', color, 2.8) + `
    <circle cx="${x}" cy="${y}" r="8" fill="${color}" opacity=".15"/>
    <circle cx="${x}" cy="${y}" r="4.5" fill="${color}" stroke="white" stroke-width="2"/>
    <g id="cursor" visibility="hidden"><path stroke="${color}" stroke-dasharray="3 3" d="M0 6V${bottom}"/>
      <circle r="5" stroke="white" stroke-width="2" fill="${color}"/></g>`
  $('graph').setAttribute('aria-label', `${labels[series]}从 ${fmt(start[series])} 行到 ${fmt(head[series])} 行`)
}
function hideTip() {
  cursor = null
  $('tip').hidden = true
  $('cursor')?.setAttribute('visibility', 'hidden')
}
function showTip(i) {
  cursor = i
  const d = period[i], [x, y] = points[i]
  $('cursor').setAttribute('visibility', 'visible')
  $('cursor').setAttribute('transform', `translate(${x},0)`)
  $('cursor').lastElementChild.setAttribute('cy', y)
  $('tip').innerHTML = `<strong>${d.day}</strong>` + ['total','src','test','tool'].map(key =>
    `<div>${labels[key]}<b>${fmt(d[key])}</b></div>`).join('')
  $('tip').hidden = false
  $('tip').style.left = (x + 181 < plot.clientWidth ? x + 14 : Math.max(0, x - 179)) + 'px'
}
plot.onpointermove = plot.onpointerdown = e => {
  const x = e.clientX - plot.getBoundingClientRect().left
  showTip(points.reduce((a, [px], i) => Math.abs(x - px) < Math.abs(x - points[a][0]) ? i : a, 0))
}
plot.onpointerleave = plot.onblur = hideTip
plot.onkeydown = e => {
  if (e.key === 'Escape') hideTip()
  if (!['ArrowLeft','ArrowRight'].includes(e.key)) return
  e.preventDefault()
  const i = (cursor ?? period.length - 1) + (e.key === 'ArrowLeft' ? -1 : 1)
  showTip(Math.max(0, Math.min(i, period.length - 1)))
}
tabs('series', key => { series = key; draw() })
for (const b of $('range').children) b.disabled = +b.dataset.key >= days.length && b.dataset.key !== '30'
tabs('range', key => { period = days.slice(-Number(key) - 1); metrics(); draw() })
new ResizeObserver(draw).observe(plot)
metrics()

const languages = {
  ts: 'TypeScript', mts: 'TypeScript', tsx: 'TSX', js: 'JavaScript', mjs: 'JavaScript',
  py: 'Python', hpp: 'C++', cpp: 'C++', css: 'CSS', sh: 'Shell', pine: 'Pine Script',
}
function modulePath(path) {
  const parts = path.split('/')
  if (parts.length === 1) return '根目录'
  if (/^packages\/(api|core|client|session|strategy)\//.test(path)) return parts.slice(0, 3).join('/')
  return ['apps', 'packages', 'integrations'].includes(parts[0]) ? parts.slice(0, 2).join('/') : parts[0]
}
const files = snapshot.files.map(([path, kind, total, comments, blank]) => {
  const root = path.split('/')[0]
  return {
    path, kind, total, comments, blank, physical: total + comments + blank,
    dir: ['packages', 'integrations', 'e2e', 'apps'].includes(root) ? root : '其他',
    module: modulePath(path), language: root === '.githooks' ? 'Shell' : languages[path.split('.').at(-1)] || '其他',
  }
})
function groupBy(key) {
  const groups = new Map()
  for (const file of files) {
    const name = file[key]
    if (!groups.has(name)) groups.set(name, { path: name, files: 0, src: 0, test: 0, tool: 0, total: 0 })
    const row = groups.get(name)
    row.files++
    row[file.kind] += file.total
    row.total += file.total
  }
  return [...groups.values()].sort((a, b) => b.total - a.total)
}
function composition(key) {
  const groups = groupBy(key)
  let offset = 0
  const stops = []
  $('legend').innerHTML = groups.map(({path, total}, i) => {
    const ratio = total / head.total, end = offset + ratio * 360
    const color = key === 'kind' ? colors[['src','test','tool'].indexOf(path) + 1] : colors[i]
    stops.push(`${color} ${offset}deg ${end - Math.min(.95, ratio * 90)}deg, white 0 ${end}deg`)
    offset = end
    return `<div><i style="background:${color}"></i>${labels[path] || path}<b>${fmt(total)}</b><span>${esc(pct(ratio))}</span></div>`
  }).join('')
  $('ring').style.background = `conic-gradient(${stops.join(',')})`
  $('ring').innerHTML = `<div class="hole"><b>${fmt(head.total)}</b>代码行</div>`
}
tabs('dimension', composition)
composition('dir')

const groups = { module: groupBy('module'), language: groupBy('language'), file: files }
const columns = {
  group: { path: '模块路径', total: '代码行数', files: '文件数', src: '源码行', test: '测试行', tool: '工程行' },
  file: { path: '文件路径', total: '代码行数', kind: '用途', physical: '物理行', comments: '注释行', blank: '空行' },
}
const size = 10
let mode = 'module', scope = null, sort = 'total', direction = -1, page = 1, results
function schema() {
  if (mode === 'file') return columns.file
  return { ...columns.group, path: mode === 'module' ? '模块路径' : '语言 / 文件类型' }
}
function cell(row, key, index) {
  if (key === 'path') {
    if (mode !== 'file') return `<td><button class="entry" data-index="${index}">${icon(mode === 'module' ? 'folder' : 'src')}${esc(row.path)}</button></td>`
    const split = row.path.lastIndexOf('/') + 1
    return `<td class="file">${esc(row.path.slice(split))}<small>${esc(row.path.slice(0, split))}</small></td>`
  }
  if (key === 'kind') return `<td>${labels[row.kind]}</td>`
  if (key === 'total') return `<td><b>${fmt(row.total)}</b></td>`
  return `<td>${fmt(row[key])}</td>`
}
function render() {
  const fields = schema(), keys = Object.keys(fields)
  const pages = Math.max(1, Math.ceil(results.length / size)), start = (page - 1) * size
  $('columns').innerHTML = '<tr>' + keys.map(key => {
    const arrow = direction === -1 ? '↓' : '↑'
    const order = sort === key ? `aria-sort="${direction === -1 ? 'descending' : 'ascending'}"` : ''
    return `<th ${order}><button data-sort="${key}">${fields[key]} ${sort === key ? arrow : ''}</button></th>`
  }).join('') + '<th>占全仓</th></tr>'
  $('rows').innerHTML = results.slice(start, start + size).map((row, i) => {
    const ratio = row.total / head.total
    return '<tr>' + keys.map(key => cell(row, key, start + i)).join('') +
      `<td><span class="track"><i style="width:${ratio * 100}%"></i></span><span class="percent">${esc(pct(ratio))}</span></td></tr>`
  }).join('') || '<tr><td colspan="7">未找到匹配项，请调整关键词。</td></tr>'
  $('summary').textContent = `共 ${fmt(results.length)} 项 · ${fmt(results.reduce((sum, row) => sum + row.total, 0))} 行`
  $('page').textContent = `${page} / ${pages}`
  $('prev').disabled = page === 1
  $('next').disabled = page === pages
  $('export').disabled = !results.length
}
function filter() {
  const query = $('query').value.trim().toLowerCase()
  results = groups[mode].filter(row =>
    (!scope || row[scope.key] === scope.name) && row.path.toLowerCase().includes(query))
  results.sort((a, b) => direction * (typeof a[sort] === 'string'
    ? a[sort].localeCompare(b[sort]) : a[sort] - b[sort]))
  page = 1
  render()
}
function switchMode(key, group = null) {
  mode = key
  scope = group
  sort = 'total'
  direction = -1
  $('query').value = ''
  $('query').placeholder = { module: '搜索模块', file: '搜索文件路径', language: '搜索语言' }[mode]
  $('scope').hidden = !scope
  if (scope) $('clear').innerHTML = esc(scope.name) + icon('close', 14)
  for (const b of $('mode').children) b.setAttribute('aria-pressed', b.dataset.key === mode)
  filter()
}
tabs('mode', switchMode)
$('clear').onclick = () => switchMode('file')
$('rows').onclick = e => {
  const b = e.target.closest('button')
  if (b) switchMode('file', { key: mode, name: results[b.dataset.index].path })
}
$('columns').onclick = e => {
  const key = e.target.closest('button')?.dataset.sort
  if (!key) return
  direction = key === sort ? -direction : ['path','kind'].includes(key) ? 1 : -1
  sort = key
  filter()
  $('columns').querySelector('[aria-sort] button').focus()
}
$('query').oninput = filter
$('prev').onclick = () => { page--; render() }
$('next').onclick = () => { page++; render() }
$('export').onclick = () => {
  const fields = schema()
  const csv = [[...Object.values(fields), '占全仓']]
  for (const row of results) {
    const cells = Object.keys(fields).map(key => key === 'kind' ? labels[row.kind] : row[key])
    csv.push([...cells, (100 * row.total / head.total).toFixed(5) + '%'])
  }
  const content = csv.map(row => row.map(value => {
    if (typeof value === 'number') return value
    const text = /^[=+@\-\t\r]/.test(value) ? "'" + value : value
    return '"' + text.replaceAll('"', '""') + '"'
  }).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff', content], { type: 'text/csv;charset=utf-8' }))
  a.download = `dsh-invest-${mode}-${head.day}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
switchMode('module')
const sum = key => fmt(files.reduce((n, f) => n + f[key], 0))
$('physical').textContent = `物理行 ${sum('physical')}　·　注释行 ${sum('comments')}　·　空行 ${sum('blank')}`

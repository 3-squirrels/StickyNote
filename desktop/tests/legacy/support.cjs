const fs = require('node:fs')
const path = require('node:path')
const { edgeHeight } = require('../../src/topEdges.mjs')

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const textItem = item => record(item) && typeof item.id === 'string' && item.id.length > 0 &&
  typeof item.title === 'string' && typeof item.text === 'string'
const planItem = item => record(item) && typeof item.id === 'string' &&
  typeof item.title === 'string' && typeof item.date === 'string' && typeof item.time === 'string'

function validStudio(value) {
  return record(value) && record(value.settings) &&
    Array.isArray(value.notes) && value.notes.every(note => textItem(note) &&
      Array.isArray(note.stickers) && note.stickers.every(record) &&
      (note.checks == null || Array.isArray(note.checks))) &&
    new Set(value.notes.map(note => note.id)).size === value.notes.length &&
    Array.isArray(value.books) && value.books.every(textItem) &&
    record(value.planner) && Array.isArray(value.planner.tasks) && Array.isArray(value.planner.events) &&
    value.planner.tasks.every(planItem) && value.planner.events.every(planItem)
}

function validGeometry(value) {
  return record(value) && Object.values(value).every(rect => record(rect) &&
    [rect.x, rect.y, rect.width, rect.height].every(n => Number.isInteger(n) && Math.abs(n) < 2 ** 30) &&
    rect.width > 0 && rect.height > 0)
}

// Keep the last known good revision even if the primary JSON was damaged.
function jsonStore(file, validate = record) {
  const backup = file + '.bak'
  let healthy = false
  let writable = false
  return {
    read() {
      writable = healthy = false
      let failure
      for (const source of [file, backup]) {
        try {
          const value = JSON.parse(fs.readFileSync(source, 'utf8'))
          if (!validate(value)) throw Error('数据格式不正确')
          healthy = source === file
          writable = true
          return value
        } catch (err) {
          if (err.code !== 'ENOENT') failure = err
        }
      }
      if (failure) throw failure
      writable = true
      return null
    },
    write(value) {
      if (!writable) throw Error('原数据无法读取，未覆盖已有文件')
      if (!validate(value)) throw Error('数据格式不正确，未覆盖已有文件')
      fs.writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600, flush: true })
      if (healthy) {
        fs.copyFileSync(file, backup + '.tmp')
        fs.renameSync(backup + '.tmp', backup)
      }
      fs.renameSync(file + '.tmp', file)
      healthy = true
    }
  }
}

const clamp = (v, min, max) => Math.min(max, Math.max(min, Math.round(v)))
function fit(rect, area, minWidth = 260, minHeight = 200) {
  const width = clamp(rect.width, minWidth, area.width)
  const height = clamp(rect.height, minHeight, area.height)
  return {
    width, height,
    x: clamp(rect.x, area.x, area.x + area.width - width),
    y: clamp(rect.y, area.y, area.y + area.height - height)
  }
}

function sideAt(rect, area, tolerance) {
  if (rect.x <= area.x + tolerance) return 'left'
  if (rect.x + rect.width >= area.x + area.width - tolerance) return 'right'
  if (rect.y <= area.y + tolerance) return 'top'
  return null
}

function topDockHit(point, rect, display, edge) {
  if (edge) {
    const left = rect.x + edge.left
    return point.x >= left && point.x < left + edge.width &&
      point.y >= rect.y && point.y < rect.y + edgeHeight
  }
  if (point.x < rect.x || point.x >= rect.x + rect.width) return false
  return point.y >= display.y && point.y < rect.y + rect.height
}

// Try the gaps alongside existing notes first. When the screen is full,
// choose the least covered spot so the new note still has a grab area.
function placeNote(area, occupied, size, saved) {
  const initial = fit({ ...size, x: area.x + area.width - size.width - 28, y: area.y + 28 }, area)
  if (saved && !occupied.some(r => Math.abs(r.x - saved.x) < 44 && Math.abs(r.y - saved.y) < 44)) return saved
  const xs = [initial.x], ys = [initial.y]
  for (const r of occupied) {
    xs.push(r.x - initial.width, r.x + r.width)
    ys.push(r.y + r.height, r.y - initial.height)
  }
  xs.push(area.x + 20, area.x)
  ys.push(area.y + 20, area.y)
  let best = initial, score = Infinity
  for (const y of new Set(ys)) for (const x of new Set(xs)) {
    const rect = fit({ ...initial, x, y }, area)
    const cost = occupied.reduce((sum, other) => {
      const w = Math.min(rect.x + rect.width, other.x + other.width) - Math.max(rect.x, other.x)
      const h = Math.min(rect.y + rect.height, other.y + other.height) - Math.max(rect.y, other.y)
      return sum + Math.max(0, w) * Math.max(0, h)
    }, 0)
    if (!cost) return rect
    if (cost < score) { score = cost; best = rect }
  }
  if (occupied.some(r => r.x === best.x && r.y === best.y)) {
    const gap = 36 * (1 + occupied.length % 5)
    return fit({ ...best, x: best.x + (best.x > area.x + gap ? -gap : gap),
      y: best.y + (best.y > area.y + gap ? -gap : gap) }, area)
  }
  return best
}

function bookmarkRect(side, area, count, expanded, y) {
  const width = Math.min(area.width, expanded ? 198 : 12)
  const height = Math.min(Math.floor(area.height * .9), count * 40 + 8)
  return { width, height, x: side === 'left' ? area.x : area.x + area.width - width,
    y: clamp(y ?? area.y, area.y, area.y + area.height - height) }
}

const mime = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }
const MB = 1024 * 1024

function readBounded(file, limit) {
  const stat = fs.statSync(file)
  if (!stat.isFile() || stat.size > limit) throw Error('文件太大或格式不受支持')
  return fs.readFileSync(file)
}

function imageURI(file, limit = 8 * MB) {
  const ext = path.extname(file).slice(1).toLowerCase()
  if (!Object.hasOwn(mime, ext)) throw Error('不支持的图片格式')
  return 'data:' + mime[ext] + ';base64,' + readBounded(file, limit).toString('base64')
}

function openMarkdown(file) {
  const text = readBounded(file, 4 * MB).toString('utf8').replace(/^\uFEFF/, '')
  const base = fs.realpathSync(path.dirname(file))
  const images = Object.create(null)
  let budget = 24 * MB
  // Only embed raster images inside the selected document's directory tree.
  const links = /(?:!\[[^\]\r\n]*\]\(|^[ \t]*\[[^\]\r\n]+\]:)[ \t]*(?:<([^>\r\n]+)>|([^\s)]+))/gm
  let count = 0
  for (const match of text.matchAll(links)) {
    if (++count > 256 || budget <= 0) break
    const key = match[1] || match[2]
    if (Object.hasOwn(images, key)) continue
    try {
      const relative = decodeURIComponent(key.split(/[?#]/, 1)[0])
      if (/^[/\\]|:|(^|[/\\])\.\.([/\\]|$)/.test(relative)) continue
      const file = fs.realpathSync(path.resolve(base, relative))
      const inside = path.relative(base, file)
      if (path.isAbsolute(inside) || inside.startsWith('..' + path.sep)) continue
      const data = imageURI(file, Math.min(8 * MB, budget))
      images[key] = data
      budget -= data.length
    } catch {
      // Missing images stay unresolved so the preview can use alt text.
    }
  }
  return { name: path.basename(file), text, images: { ...images } }
}

module.exports = { jsonStore, validStudio, validGeometry, fit, sideAt, topDockHit, placeNote, bookmarkRect, imageURI, openMarkdown, readBounded, imageExtensions: Object.keys(mime) }

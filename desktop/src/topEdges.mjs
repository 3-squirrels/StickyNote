// Browser equivalent of src-tauri/src/geometry.rs, using paper-relative offsets.
export const edgeHeight = 10

export function topEdges(rects) {
  const sorted = rects.map(({ id, x, width }) => {
    const inset = Math.min(24, Math.floor(width / 4)) // horizontal padding of .mini-window
    return { id, x, start: x + inset, end: x + width - inset, center: x + width / 2 }
  }).sort((a, b) => a.center - b.center)
  const edges = new Map()
  // Reserve room on the right before splitting overlapping strips. This also
  // separates notes with identical centers without moving their full windows.
  for (let min = 96; min > 0; min -= min > 8 ? 4 : 1) {
    const gap = Math.min(6, min - 1)
    let limit = Infinity
    for (let i = sorted.length - 1; i >= 0; i--) {
      const item = sorted[i]
      item.limit = Math.min(item.end, limit)
      limit = item.limit - min - gap
    }
    let left = -Infinity
    for (const [i, item] of sorted.entries()) {
      left = Math.max(left, item.start)
      if (item.limit - left < min) break
      const next = sorted[i + 1]
      const split = next ? Math.floor((item.center + next.center - gap) / 2) : item.end
      const right = Math.min(item.limit, Math.max(left + min, split))
      edges.set(item.id, { left: left - item.x, width: right - left })
      left = right + gap
    }
    if (edges.size === rects.length) return edges
    edges.clear()
  }
  // More notes than available pixels.
  for (const item of sorted) edges.set(item.id, { left: item.start - item.x, width: item.end - item.start })
  return edges
}

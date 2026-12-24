// Work in the sticker's 112-unit viewBox, with room for its rotated diagonal.
const half = 56
export const radius = Math.ceil(half * Math.SQRT2)

export function snowProfile(mask, angle) {
  const radians = angle * Math.PI / 180
  const cos = Math.cos(radians), sin = Math.sin(radians)
  const top = new Float32Array(2 * radius + 1).fill(Infinity)
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] < 96) continue
    const x = i % 112 + .5 - half, y = Math.floor(i / 112) + .5 - half
    const col = radius + Math.round(x * cos - y * sin)
    top[col] = Math.min(top[col], x * sin + y * cos)
  }

  // Trace continuous ridges. A sudden height change (e.g. ear to cheek)
  // breaks the ridge so snow never bridges the empty space.
  const ridges = []
  for (let start = 0; start < top.length;) {
    if (!Number.isFinite(top[start])) { start++; continue }
    let end = start
    while (Math.abs(top[end+1] - top[end]) <= 4) end++
    if (end - start >= 6) {
      const points = []
      for (let i = start; i <= end; i++) {
        const a = Math.max(start, i-3), b = Math.min(end, i+3)
        let sum = 0, weight = 0
        for (let j = a; j <= b; j++) {
          const w = 4-Math.abs(j-i)
          sum += top[j]*w
          weight += w
        }
        const slope = (top[b] - top[a]) / (b-a)
        const taper = Math.min(1, (i-start)/8, (end-i)/8)
        const depth = taper * (5.6 + Math.sin(i*.19) + .45*Math.sin(i*.47)) / (1 + slope*slope)
        points.push({x:i-radius, y:sum/weight, depth})
      }
      if (points.some(p => p.depth > 1.4)) ridges.push(points)
    }
    start = end + 1
  }
  return {top, ridges}
}

// Both edges stay anchored to the contour while the single layer thickens.
export function snowPath(ridges, amount) {
  let d = ''
  for (const ridge of ridges) {
    d += 'M'
    for (const p of ridge) d += p.x + ',' + (p.y - p.depth*amount*.72).toFixed(1) + ' '
    for (let i=ridge.length-1; i>=0; i--) {
      const p = ridge[i]
      d += p.x + ',' + (p.y + p.depth*amount*.28).toFixed(1) + ' '
    }
    d += 'Z'
  }
  return d
}

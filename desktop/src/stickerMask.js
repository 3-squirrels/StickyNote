import guoSheet from './guoxiaosu.png'
import jellySheet from './jelly.webp'
import bikiniSheet from './bikini.webp'
import moonSheet from './moon.webp'

const size = 112
const sheets = new Set([guoSheet, jellySheet, bikiniSheet, moonSheet])
const masks = new Map()

async function readMask(svg) {
  const image = new Image()
  const sprite = svg.querySelector('image')
  let bounds = [0, 0, size, size]
  if (sprite) {
    // A standalone SVG image cannot load a nested sheet. Crop its frame directly.
    const src = sprite.getAttribute('href')
    if (!sheets.has(src)) throw new Error('Unknown sticker sheet')
    const frame = sprite.ownerSVGElement
    const {x, y, width, height} = frame.viewBox.baseVal
    bounds = [x, y, width, height, frame.x.baseVal.value, frame.y.baseVal.value,
      frame.width.baseVal.value, frame.height.baseVal.value]
    image.src = src
  } else {
    // Preserve the sticker's own definitions and filters, without the page's CSS shadow.
    const copy = svg.cloneNode(true)
    copy.setAttribute('width', size)
    copy.setAttribute('height', size)
    const xml = new XMLSerializer().serializeToString(copy)
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(xml)
  }
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, ...bounds)
  const {data} = ctx.getImageData(0, 0, size, size)
  const mask = new Uint8Array(size * size)
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3]
  if (!mask.some(Boolean)) throw new Error('Empty sticker mask')
  return mask
}

// Concurrent copies of a sticker share the decode, independently of rotation and scale.
export async function stickerMask(type, svg) {
  if (!masks.has(type)) {
    masks.set(type, readMask(svg).catch(error => {
      masks.delete(type)
      throw error
    }))
  }
  return masks.get(type)
}

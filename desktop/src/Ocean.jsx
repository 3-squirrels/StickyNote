import React from 'react'
import family from './bikini.webp'
import moon from './moon.webp'

// Source squares include just the transparent padding around each toy. The
// snow mask reads the same viewBox and destination rect as the visible art.
const frames = {
  'bikini-cool': [40, 21, 402],
  'bikini-limp': [389, 7, 412],
  'bikini-dazed': [817, 17, 404],
  'bikini-dopey': [59, 450, 338],
  'bikini-flat': [428, 430, 396],
  'bikini-work': [820, 428, 400],
  'bikini-sardines': [419, 833, 414],
  'moon-wave': [36, 37, 490],
  'moon-sail': [546, 37, 488],
  'moon-night': [1039, 51, 476],
  'moon-boat': [73, 595, 384],
  'moon-tide': [560, 561, 416],
  'moon-star': [1107, 602, 334],
}

export function OceanSprite({ type, size = 112, ...props }) {
  const [x, y, side] = frames[type]
  const fish = type.startsWith('bikini-')
  return <svg viewBox={`${x} ${y} ${side} ${side}`} width={size} height={size} overflow="hidden" aria-hidden="true" {...props}>
    <image href={fish ? family : moon} width={fish ? 1254 : 1536} height={fish ? 1254 : 1024}/>
  </svg>
}

export const oceanStickers = Object.fromEntries(Object.keys(frames).map(type => [type, <OceanSprite type={type}/>]))

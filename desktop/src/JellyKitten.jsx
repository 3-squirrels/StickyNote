import React, { useId } from 'react'
import sheet from './jelly.webp'

// One transparent sheet keeps the same face and markings at every size.
const frames = {
  portrait: '0 0 627 627',
  nap: '627 0 627 627',
  sit: '0 627 627 627',
  ruff: '627 627 627 627',
  tail: '990 650 264 400',
}

function Sprite({ pose, ...props }) {
  return <svg viewBox={frames[pose]} style={{overflow:'hidden'}} aria-hidden="true" {...props}>
    <image href={sheet} width="1254" height="1254"/>
  </svg>
}

export function JellyAvatar() {
  return <Sprite pose="portrait" className="doodle-sticker"/>
}

export function JellySticker({ pose }) {
  return <Sprite pose={pose} x="2" y="2" width="108" height="108"/>
}

const portrait = { x: 10, y: 2, width: 160, height: 160 }

export function JellyKitten() {
  return <svg className="doodle-kitten" viewBox="0 0 200 138" aria-hidden="true">
    <g className="jelly-hop">
      <g className="jelly-tail">
        <Sprite pose="tail" x="121" y="42" width="69" height="105"/>
      </g>
      <Sprite pose="portrait" {...portrait}/>
    </g>
  </svg>
}

export function JellyPaws() {
  // The card sits between the cat and its two mittens. Match the portrait's
  // coordinates so the paws meet the chest exactly after the jump.
  const clip = useId()
  return <svg className="doodle-paws" viewBox="0 122 200 38" aria-hidden="true">
    <svg {...portrait} viewBox={frames.portrait}>
      <defs>
        <clipPath id={clip}>
          <path d="M177 566C166 483 293 471 314 542C337 472 461 489 450 565L442 589L314 610L182 590Z"/>
        </clipPath>
      </defs>
      <image href={sheet} width="1254" height="1254" clipPath={`url(#${clip})`}/>
    </svg>
  </svg>
}

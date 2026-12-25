import React, { useId, useLayoutEffect, useRef } from 'react'
import { OceanSprite } from './Ocean'
import sailor from './sailor.webp'
import dancer from './dazed.webp'
import './ocean.css'

// Both reminders have a complete still pose, including when the OS setting
// changes mid-preview. Animate only the SVG, without re-rendering the task list.
function useScene(animate, prepare) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const draw = prepare(ref.current)
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    let frame
    function play() {
      cancelAnimationFrame(frame)
      if (!animate || reduced.matches) return draw(null)
      const start = performance.now()
      const tick = now => {
        draw(Math.max(0, now - start) / 1000)
        frame = requestAnimationFrame(tick)
      }
      tick(start)
    }
    play()
    reduced.addEventListener('change', play)
    return () => {
      cancelAnimationFrame(frame)
      reduced.removeEventListener('change', play)
    }
  }, [animate, prepare])
  return ref
}

const { sin, cos, PI } = Math
const move = (el,x,y,angle=0) => el.setAttribute('transform',`translate(${x} ${y}) rotate(${angle})`)

function dance(svg) {
  const body = svg.querySelector('.dance-body')
  const head = svg.querySelector('.dance-head')
  const arms = svg.querySelectorAll('.dance-arm')
  const cup = svg.querySelector('.dance-cup')
  const legs = svg.querySelectorAll('.dance-leg')
  return time => {
    const beat = (time ?? .12) * PI * 1.18
    const sway = sin(beat)
    const hips = 130 + 7 * sway
    const bounce = 105 + 4 * cos(beat * 2)
    const lean = 13 * sin(beat - .65)
    move(body, hips, bounce, lean)
    move(head, 0, -65, 8 * sin(beat - 1.35))
    for (const [i, side] of [-1,1].entries()) {
      // The supporting foot stays planted while the other takes a short step.
      const lift = Math.max(0, -side * sway)
      const toe = 130 + side * (12 + lift * 6)
      move(legs[i], toe, 138 - lift * 9, (hips + side*9 - toe) * 1.5)
      // Pivot the short plush fins inside the cuffs. The cup follows the
      // end of the left fin but stays upright as the body sways.
      const swing = sin(beat - 1.05)
      const angle = side < 0 ? 38 - 23 * swing : -69 - 55 * swing
      move(arms[i], side * 18, -29, angle)
      if (side < 0) {
        const rad = angle * PI / 180
        move(cup, -18 - 15 * sin(rad), -29 + 15 * cos(rad), -lean + 4 * sway)
      }
    }
  }
}

function Plush({ box, x, y, size }) {
  return <svg x={x} y={y} width={size} height={size} viewBox={box} overflow="hidden">
    <image href={dancer} width="1536" height="1024"/>
  </svg>
}

export function BikiniScene({ animate }) {
  const ref = useScene(animate, dance)
  return <svg ref={ref} viewBox="0 0 260 138" preserveAspectRatio="xMidYMax meet" className="ocean-scene bikini-scene" aria-hidden="true">
    {[[24,86,6],[211,38,7],[60,34,4],[235,85,3],[36,77,3]].map(([x,y,r],i) =>
      <g key={i} className="bikini-bubble" style={{animationDelay:`${-.78*i}s`}}>
        <circle cx={x} cy={y} r={r} fill="#c2f0e8" fillOpacity=".6" stroke="#79b2ad" strokeOpacity=".6"/>
        <circle cx={x-r*.3} cy={y-r*.35} r={r*.25} fill="white"/>
      </g>
    )}
    <g transform="rotate(14 206 116)"><Plush box="1097 574 378 378" x={188} y={101} size={38}/></g>
    {[-1,1].map(side => <g className="dance-leg" key={side}>
      <Plush box="64 558 414 414" x={-18} y={-36} size={36}/>
    </g>)}
    <g className="dance-body">
      {[0,1].map(i => <g className="dance-arm" key={i}>
        <Plush box="1077 54 430 430" x={-15} y={-7} size={30}/>
      </g>)}
      <Plush box="552 43 449 449" x={-24} y={-43} size={48}/>
      <g className="dance-head"><Plush box="56 61 432 432" x={-31} y={-31} size={62}/></g>
      <g className="dance-cup"><Plush box="615 602 318 318" x={-3.5} y={-12} size={22}/></g>
    </g>
  </svg>
}

// The swell moves right as the boat sails left. Sample the same surface at
// the bow and stern for the hull's height and pitch, including the fast entry.
function sail(svg) {
  const ship = svg.querySelector('.moon-ship')
  const crest = svg.querySelector('.moon-crest')
  const rollers = svg.querySelectorAll('.moon-roller')
  const spray = svg.querySelectorAll('.moon-spray circle')
  const wake = svg.querySelector('.moon-wake')
  return time => {
    const t = time ?? 3
    const travel = Math.max(0, 1 - t / 2.8)
    const x = 139 + 194 * travel * travel + 7 * sin(1.6 * t)
    const surface = u => 119 + 6 * sin(u * .043 - t * 3.1) + 2 * sin(u * .09 - t * 4)
    const bow = surface(x - 25), stern = surface(x + 25)
    const pitch = Math.atan2(stern - bow, 50)
    move(ship, x, (bow+stern)/2 + 5, pitch * 180 / PI + 2 * travel)
    let d = ''
    for (let u = 0; u <= 300; u += 4) d += (u ? 'L' : 'M') + u + ' ' + surface(u).toFixed(2)
    crest.setAttribute('d', d + 'V146H0Z')
    rollers.forEach((el,i) => {
      // Wrap each 99px swell only once both edges are outside the scene.
      const dx = (i * 116 + 68 * t + 45) % (rollers.length * 116) - 110
      move(el, dx, surface(dx+48) - 50 - 10 * sin(i*2+t*2.6), 5 * sin(2*t+i))
    })
    move(wake, x+26, stern, -2)
    // A short spray at the leading edge, trailing back with the wake.
    spray.forEach((el,i) => {
      const age = (t * 1.9 + i * .37) % 1
      const dx = x - 39 + (i % 3 - 1) * 10 + age * (i % 2 ? 22 : -18)
      el.setAttribute('cx', dx)
      el.setAttribute('cy', surface(dx) - (14 + i * 2.6) * 4 * age * (1-age))
      el.setAttribute('opacity', 1-age*age)
    })
  }
}

export function MoonScene({ animate }) {
  const ref = useScene(animate, sail)
  const id = useId()
  return <svg ref={ref} viewBox="0 0 300 138" preserveAspectRatio="xMidYMax meet" className="ocean-scene moon-scene" aria-hidden="true">
    <defs>
      <linearGradient id={id+'-sea'} x2="0" y2="1">
        <stop stopColor="#ebffff"/><stop offset=".32" stopColor="#95d9e9"/><stop offset="1" stopColor="#59a7d0"/>
      </linearGradient>
      <linearGradient id={id+'-mist'}>
        <stop stopColor="white" stopOpacity="0"/><stop offset=".15" stopColor="white"/>
        <stop offset=".85" stopColor="white"/><stop offset="1" stopColor="white" stopOpacity="0"/>
      </linearGradient>
      <mask id={id+'-edge'}><rect width="300" height="150" fill={`url(#${id}-mist)`}/></mask>
    </defs>
    <path fill="#ffda85" d="M77 11a25 25 0 1 0 21 39A26 26 0 0 1 77 11Z" opacity=".86"/>
    <OceanSprite type="moon-star" x="213" y="26" size={29} className="moon-spark"/>
    <OceanSprite type="moon-star" x="32" y="63" size={15} className="moon-spark" style={{animationDelay:'-2s'}}/>
    <g mask={`url(#${id}-edge)`}>
      {[0,1,2,3].map(i => <g className="moon-roller" key={i}>
        <OceanSprite type="moon-tide" size={99}/>
      </g>)}
      <g className="moon-ship">
        <image href={sailor} transform="scale(-1 1)" x="-57" y="-114" width="114" height="114"/>
      </g>
      <path className="moon-crest" fill={`url(#${id}-sea)`} stroke="#f1ffff" strokeWidth="2"/>
      <g className="moon-wake" stroke="#ffffff" strokeWidth="2" fill="none" strokeLinecap="round">
        <path d="M0 2q10 -8 23 0t25 0m8 0 8 -1M9 7q10 3 18 1" opacity=".8"/>
      </g>
      <g className="moon-spray" fill="#f8ffff" stroke="#a1d5e3" strokeWidth=".7">
        {[2,3,1.4,2.3,1.6,1,1.8].map((r,i) => <circle key={i} r={r}/>)}
      </g>
    </g>
  </svg>
}

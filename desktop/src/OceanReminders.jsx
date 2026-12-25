import React, { useId, useLayoutEffect, useRef } from 'react'
import { OceanSprite } from './Ocean'
import sailor from './sailor.webp'
import dancer from './dazed.webp'
import './ocean.css'

// Animate the waves without re-rendering the task list.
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

// One shared phase carries the wave from the weight-bearing foot up to the
// fins. Two sways per loop, with slightly different timing on the second one.
const danceDuration = 4800
const turn = angle => `rotate(${angle}deg)`
const pose = (x, y, angle) => `translate(${x / 2.6}%,${y / 1.38}%) ${turn(angle)}`

function seaweedPose(progress) {
  const t = progress * 4 * PI
  const beat = t + .1 * sin(2*t) + .16 * sin(.5*t)
  const weight = sin(beat)
  const hips = 130 + 11 * weight
  const height = 107 - 2.6 * cos(2*beat - .35)
  const lean = -23 * sin(beat - .85)
  const head = -21 * sin(beat - 1.65)
  const joints = {
    body: pose(hips, height, lean),
    head: pose(0, -38, head - lean),
  }
  for (const side of [-1, 1]) {
    // The toes stay planted. The trailing heel only rises once its weight
    // has shifted, with zero velocity when it touches the floor again.
    const lift = Math.max(0, -side * weight) ** 2
    const x = 130 + side * 14
    const y = 133 - 3 * lift
    const tilt = lean * PI / 180
    const dx = hips + side * 9 * cos(tilt) - x
    const dy = y - height - side * 9 * sin(tilt)
    joints['leg'+side] = pose(x, y, Math.atan2(dx, dy) * 180 / PI)
    // Keep each fin intact, pivoting inside its sleeve as the shoulders roll.
    const shoulder = -side * (103 + 3 * cos(2*beat)) - 15 * sin(beat - 1.45)
    const bend = -side * 16 - 10 * sin(beat - 2.25 + side * .16)
    joints['arm'+side] = pose(side * 14, -30, shoulder)
    joints['fin'+side] = pose(0, 6, bend)
  }
  return joints
}

function useDance(animate) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const joints = [...ref.current.querySelectorAll('[data-joint]')]
    const reduced = matchMedia('(prefers-reduced-motion: reduce)')
    const still = seaweedPose(.025)
    let players = []
    function stop() {
      players.forEach(player => player.cancel())
      players = []
    }
    function play() {
      stop()
      for (const el of joints) el.style.transform = still[el.dataset.joint]
      if (!animate || reduced.matches) return
      // Sample one seamless loop once. The compositor interpolates these
      // transforms on the same timeline, independent of JS and reminder work.
      const poses = Array.from({length:121}, (_, i) => seaweedPose(i / 120))
      players = joints.map(el => el.animate(
        poses.map(frame => ({transform:frame[el.dataset.joint]})),
        {duration:danceDuration, iterations:Infinity}
      ))
    }
    play()
    reduced.addEventListener('change', play)
    return () => {
      stop()
      reduced.removeEventListener('change', play)
    }
  }, [animate])
  return ref
}

function Plush({ box, x, y, size, className }) {
  return <svg className={className} style={{position:'absolute', left:x/2.6+'%', top:y/1.38+'%'}}
    width={size/2.6+'%'} height={size/1.38+'%'} viewBox={box} overflow="hidden">
    <image href={dancer} width="1536" height="1024"/>
  </svg>
}

export function BikiniScene({ animate }) {
  const ref = useDance(animate)
  return <div ref={ref} className="ocean-scene bikini-scene" aria-hidden="true">
    <div className="dance-stage">
      <svg viewBox="0 0 260 138" width="100%" height="100%">
        {[[24,86,6],[211,38,7],[60,34,4],[235,85,3],[36,77,3]].map(([x,y,r],i) =>
          <g key={i} className="bikini-bubble" style={{animationDelay:`${-.78*i}s`}}>
            <circle cx={x} cy={y} r={r} fill="#c2f0e8" fillOpacity=".6" stroke="#79b2ad" strokeOpacity=".6"/>
            <circle cx={x-r*.3} cy={y-r*.35} r={r*.25} fill="white"/>
          </g>
        )}
      </svg>
      <Plush box="615 602 318 318" x={50} y={108} size={32}/>
      <Plush box="1097 574 378 378" x={188} y={101} size={38} className="dance-star"/>
      {[-1,1].map(side => <div key={side} data-joint={'leg'+side} className="dance-leg">
        <Plush box="64 558 414 414" x={-18} y={-31} size={36}/>
      </div>)}
      <div className="dance-body" data-joint="body">
        {[-1,1].map(side => <div key={side} className="dance-arm" data-joint={'arm'+side}>
          <div className="dance-fin" data-joint={'fin'+side}>
            <Plush box="1077 54 430 430" x={-15} y={-5} size={30}/>
          </div>
          <div className="dance-sleeve"/>
        </div>)}
        <Plush box="552 43 449 449" x={-24} y={-43} size={48} className="dance-shirt"/>
        <div className="dance-head" data-joint="head">
          <Plush box="56 61 432 432" x={-31} y={-56} size={62}/>
        </div>
      </div>
    </div>
  </div>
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

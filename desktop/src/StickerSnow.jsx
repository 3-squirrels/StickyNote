import React, {memo, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react'
import {stickerMask} from './stickerMask'
import {snowPath, snowProfile} from './snowProfile'

export default memo(function StickerSnow({surfaces, type, angle}) {
  const ref = useRef(null)
  const edge = useRef(null)
  const [mask, setMask] = useState(null)
  const profile = useMemo(() => mask && snowProfile(mask, angle), [mask, angle])
  const layer = useRef({depth:0, target:0})
  useEffect(() => {
    let active = true
    const art = ref.current.parentElement.querySelector('.doodle-sticker')
    stickerMask(type, art).then(result => {
      if (active) setMask(result)
    }).catch(error => console.warn('无法读取贴纸轮廓', type, error))
    return () => { active = false }
  }, [type])
  useLayoutEffect(() => {
    if (!profile) return
    const el = ref.current
    layer.current.top = profile.top
    layer.current.paint = depth => {
      edge.current.setAttribute('d', snowPath(profile.ridges, depth))
    }
    layer.current.paint(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : layer.current.depth)
    surfaces.set(el, layer.current)
    return () => { surfaces.delete(el) }
  }, [surfaces, profile])

  return <svg ref={ref} className="sticker-snow" viewBox="-56 -56 112 112"
    style={{transform:`rotate(${-angle}deg)`}} aria-hidden="true">
    <path ref={edge}/>
  </svg>
})

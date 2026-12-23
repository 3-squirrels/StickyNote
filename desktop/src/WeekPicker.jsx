import React, { useEffect, useRef, useState } from 'react'
import { CaretLeft, CaretRight } from '@phosphor-icons/react'
import { clockMinutes, dateKey, localDay, selectTimeRange, weekOf } from './plannerModel.js'

const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const hours = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + ':00')
const hourHeight = 44
const dayLabel = day => Number(day.slice(5, 7)) + '月' + Number(day.slice(8)) + '日'

function slot(item) {
  const start = clockMinutes(item.time)
  const end = item.endTime ? clockMinutes(item.endTime) : Math.min(1440, start + 30)
  return { top: start / 60 * hourHeight, height: Math.max(2, (end - start) / 60 * hourHeight) }
}

function minutesAt(lane, y) {
  return (y - lane.getBoundingClientRect().top) * 60 / hourHeight
}

export default function WeekPicker({ draft, events, onChange, onPicked }) {
  const scroll = useRef(null)
  const drag = useRef(null)
  const [preview, setPreview] = useState(null)
  const active = preview || draft
  const days = weekOf(draft.date)
  const today = dateKey()
  const current = new Date()
  const time = active.time && (active.time + (active.endTime ? ' – ' + active.endTime : ''))
  const selected = time && slot(active)
  const week = amount => onChange({date: dateKey(localDay(draft.date, amount * 7))})
  // Wait until the parent dialog is open and its scroll viewport has size.
  useEffect(() => {
    const first = events.filter(ev => ev.date === draft.date && ev.time)
      .reduce((start, ev) => Math.min(start, clockMinutes(ev.time)), 1440)
    const hour = draft.date === today ? current.getHours() : first < 1440 ? Math.floor(first / 60) : 9
    scroll.current.scrollTop = ((draft.time ? clockMinutes(draft.time) / 60 : hour) - 1) * hourHeight
    return () => cancelAnimationFrame(drag.current?.frame)
  }, [])

  function selection(d) {
    const end = minutesAt(d.lane, d.y)
    return { date: d.date, ...selectTimeRange(d.start, end) }
  }

  function autoScroll() {
    const d = drag.current
    if (!d) return
    const el = scroll.current
    const bounds = el.getBoundingClientRect()
    const delta = d.y < bounds.top + 12 ? -4 : d.y > bounds.bottom - 12 ? 4 : 0
    const old = el.scrollTop
    el.scrollTop += delta
    if (old !== el.scrollTop) {
      setPreview(selection(d))
      d.frame = requestAnimationFrame(autoScroll)
    }
  }

  function begin(e, date) {
    if (e.button !== 0 || drag.current) return
    e.preventDefault()
    const lane = e.currentTarget
    lane.setPointerCapture(e.pointerId)
    drag.current = { id: e.pointerId, lane, date, start: minutesAt(lane, e.clientY), y: e.clientY }
    setPreview(selection(drag.current))
  }

  function move(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    d.y = e.clientY
    setPreview(selection(d))
    cancelAnimationFrame(d.frame)
    d.frame = requestAnimationFrame(autoScroll)
  }

  function finish(e) {
    const d = drag.current
    if (d?.id !== e.pointerId) return
    cancelAnimationFrame(d.frame)
    drag.current = null
    setPreview(null)
    if (e.type === 'pointerup') {
      onChange(selection({ ...d, y: e.clientY }))
      onPicked()
    }
  }

  return <div className="sp-week" style={{ '--hour': hourHeight + 'px' }}>
    <div className="sp-range-row">
      <output aria-live="polite">{dayLabel(active.date)} {time || '· 拖动选择时段'}</output>
      <button type="button" aria-label="上一周" title="上一周" onClick={() => week(-1)}><CaretLeft size={15}/></button>
      <button type="button" onClick={() => onChange({ date: today })}>今天</button>
      <button type="button" aria-label="下一周" title="下一周" onClick={() => week(1)}><CaretRight size={15}/></button>
    </div>
    <div className="sp-week-header">
      <small>{draft.date.slice(0,4)}</small>
      {days.map((date, i) => <button type="button" key={date} aria-label={date}
        aria-current={date === today ? 'date' : undefined} aria-pressed={date === active.date}
        onClick={() => onChange({ date })}>
        <small>{weekdays[i]}</small><b>{Number(date.slice(-2))}</b>
      </button>)}
    </div>
    <div ref={scroll} className="sp-week-scroll" role="group" aria-label="日历时段">
      <div className="sp-week-body">
        <div className="sp-week-hours" aria-hidden>
          {hours.map(h => <span key={h}>{h}</span>)}
        </div>
        {days.map(date => <div key={date} className="sp-week-lane" data-day={date}
          data-active={active.date === date} onPointerDown={e => begin(e, date)}
          onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
          {events.filter(ev => ev.id !== draft.id && ev.date === date && ev.time).map(ev =>
            <span key={ev.id} style={slot(ev)} className="sp-week-event"
              title={ev.time + (ev.endTime ? ' – ' + ev.endTime : '') + ' ' + ev.title}>
              {ev.title}
            </span>)}
          {date === today && <i className="sp-now" style={{ top: (current.getHours() + current.getMinutes()/60) * hourHeight }}/>}
          {date === active.date && selected && <span className="sp-week-selection" style={selected}>
            {selected.height >= 17 && active.time}
            {selected.height >= 34 && <span>{active.endTime}</span>}
          </span>}
        </div>)}
      </div>
    </div>
  </div>
}

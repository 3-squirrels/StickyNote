import React, {useState} from 'react'
import {Bell, BellSlash, X} from '@phosphor-icons/react'
import {dateKey, DEFAULT_EVENT_MINUTES, scheduledAt} from './plannerModel'
import {afterMinutes, lineReminderAt, setLineReminder} from './lineReminders'
import DateTimeField from './DateTimeField'

function reminderText(alarm) {
  const at=lineReminderAt(alarm)
  if(!at)return ''
  const day=dateKey(at)===dateKey()?'今天':(at.getMonth()+1)+'月'+at.getDate()+'日'
  return day+' '+at.toTimeString().slice(0,5)+' 提醒'
}

export function LineAlarm({alarm, done, open}) {
  const paused = alarm.sent || done
  const status = alarm.sent ? '提醒已结束' : done ? '提醒已暂停' : '修改提醒'
  const title = status + ' · ' + alarm.date + ' ' + alarm.time + ' 开始 · ' + reminderText(alarm)
  const Glyph = paused ? BellSlash : Bell
  return <button type="button" className={'line-alarm'+(paused?' paused':'')}
    title={title} aria-label={title} aria-haspopup="dialog" onClick={open}>
    <Glyph size={13} weight={paused?'regular':'fill'}/>
    <time>{alarm.time}</time>
  </button>
}

export default function LineReminder({note, index, apply, close}) {
  const alarm = note.lineReminders?.[index]
  const line = note.text.split('\n')[index]?.trim()
  const [draft, setDraft] = useState(() => alarm && !alarm.sent
    ? {...alarm,minutes:alarm.minutes??0} : {...afterMinutes(15),minutes:alarm?.minutes??DEFAULT_EVENT_MINUTES})
  const [error, showError] = useState('')
  const blocked = !line ? '请先写下这一行的内容' : note.checks[index] ? '这项已完成，请先取消勾选' : ''
  const warning = blocked || error || (scheduledAt(draft)<=new Date()?'请选择将来的时间':
    lineReminderAt(draft)<=new Date()?'提醒时间已过，请缩短提前时间':'')
  function choose(value) {
    setDraft(value)
    showError('')
  }
  function save(e) {
    e.preventDefault()
    try { apply(setLineReminder(note, index, draft)) }
    catch (err) { showError(err.message) }
  }
  return <form className="line-reminder" role="dialog" aria-label="清单提醒" tabIndex={-1} onSubmit={save}
    onKeyDown={e=>{
      if(e.key==='Escape'){ e.stopPropagation(); close() }
    }}>
    <div className="alarm-heading">
      <Bell size={16} weight="fill"/>
      <strong>{alarm?.sent?'再次提醒':alarm?'修改提醒':'设置提醒'}</strong>
      <span title={line}>{line}</span>
      <button type="button" className="ico" aria-label="关闭清单提醒" onClick={close}><X size={16}/></button>
    </div>
    <div className="alarm-label">事项开始时间</div>
    <div className="alarm-fields">
      <DateTimeField type="date" label="事项日期" value={draft.date} min={dateKey()} disabled={!!blocked}
        onChange={date=>choose({...draft,date})}/>
      <DateTimeField type="time" label="事项时间" value={draft.time} disabled={!!blocked}
        onChange={time=>choose({...draft,time})}/>
    </div>
    <div className="alarm-shortcuts" role="group" aria-label="提前提醒">
      {[0,5,10].map(minutes=><button key={minutes} type="button" disabled={!!blocked}
        aria-pressed={draft.minutes===minutes} onClick={()=>choose({...draft,minutes})}>
        {minutes?'提前 '+minutes+' 分钟':'准时'}
      </button>)}
    </div>
    {warning?<div className="alarm-error" role="alert">{warning}</div>:
      <div className="alarm-hint" aria-live="polite"><Bell size={13}/>{reminderText(draft)}</div>}
    <div className="alarm-actions">
      {alarm&&<button type="button" className="soft danger" onClick={()=>apply(setLineReminder(note,index,null))}>取消提醒</button>}
      <button type="submit" className="primary" disabled={!!warning}>保存提醒</button>
    </div>
  </form>
}

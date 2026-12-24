import {dateKey, reminderAt, scheduledAt} from './plannerModel.js'

export function afterMinutes(minutes, now = new Date()) {
  const d = new Date(+now + minutes * 60000)
  return {date: dateKey(d), time: d.toTimeString().slice(0, 5)}
}

// Older alarms store the exact notification time. Zero means on time for a
// checklist entry; cancelling a reminder removes the entry altogether.
export function lineReminderAt(alarm) {
  return alarm.minutes ? reminderAt(alarm) : scheduledAt(alarm)
}

export function setLineReminder(note, index, when, now = new Date()) {
  const lines = note.text.split('\n')
  const alarms = lines.map((_, i) => note.lineReminders?.[i] ?? null)
  if (when) {
    if (!lines[index]?.trim()) throw Error('请先写下这一行的内容')
    if (note.checks[index]) throw Error('这项已完成，请先取消勾选')
    const at = scheduledAt(when)
    if (!at || dateKey(at) !== when.date || at.toTimeString().slice(0,5) !== when.time)
      throw Error('请选择有效的日期和时间')
    const minutes = when.minutes ?? 0
    if (![0,5,10].includes(minutes)) throw Error('请选择提前提醒时间')
    if (at <= now) throw Error('请选择将来的时间')
    if (lineReminderAt(when) <= now) throw Error('提醒时间已过，请缩短提前时间')
    alarms[index] = {id: crypto.randomUUID(), date: when.date, time: when.time, minutes}
  } else {
    alarms[index] = null
  }
  return {lineReminders: alarms.some(Boolean) ? alarms : null}
}

// A split at the beginning inserts rows *before* the original item. Keep
// both the checkbox and its alarm on the item, including for multiline paste.
export function editListRow(note, index, parts, insertedBefore) {
  const lines = note.text.split('\n')
  const keep = insertedBefore ? parts.length - 1 : 0
  const checks = lines.map((_, i) => !!note.checks[i])
  checks.splice(index, 1, ...parts.map((_, i) => i === keep && checks[index]))
  lines.splice(index, 1, ...parts)
  const patch = {text: lines.join('\n'), checks}
  if (note.lineReminders && (parts.length !== 1 || (!parts[0].trim() && note.lineReminders[index]))) {
    const alarms = note.lineReminders.slice()
    alarms.splice(index, 1, ...parts.map((text, i) => i === keep && text.trim() ? alarms[index] : null))
    patch.lineReminders = alarms.some(Boolean) ? alarms : null
  }
  return patch
}

// In plain text mode the checklist is paused. Retain alarms on unmodified
// lines on either side of a free-form edit, even when the row count changes.
export function editPlainText(note, text) {
  if (!note.lineReminders) return {text}
  const before = note.text.split('\n'), after = text.split('\n')
  let start = 0, end = 0
  while (start < before.length && before[start] === after[start]) start++
  while (end < Math.min(before.length, after.length) - start &&
    before[before.length-1-end] === after[after.length-1-end]) end++
  const alarms = after.map((_, i) => i < start ? note.lineReminders[i] :
    i >= after.length - end ? note.lineReminders[i + before.length - after.length] : null)
  return {text, lineReminders: alarms.some(Boolean) ? alarms : null}
}

// A desktop editor can submit an insertion before it receives the latest
// delivery status. A delivered ID must never be rearmed by that older edit.
export function retainSent(previous, next) {
  const sent = new Set(previous.filter(a => a?.sent).map(a => a.id))
  return next.map(a => a && !a.sent && sent.has(a.id) ? {...a, sent: true} : a)
}

export function toggleLineCheck(note, index, now = new Date()) {
  const checks = note.text.split('\n').map((_, i) => i===index ? !note.checks[i] : !!note.checks[i])
  const alarm = note.lineReminders?.[index]
  if (!checks[index] && alarm && !alarm.sent && lineReminderAt(alarm) <= now) {
    const lineReminders = note.lineReminders.slice()
    lineReminders[index] = {...alarm, sent:true}
    return {checks, lineReminders}
  }
  return {checks}
}

// These are live views of the checklist rows. Never copy them into planner
// tasks: edits, delivery and completion should each have just one owner.
export function scheduledLines(notes) {
  return notes.flatMap(note => {
    if (note.deleted || !note.checks || !note.lineReminders) return []
    const lines = note.text.split('\n')
    return note.lineReminders.flatMap((alarm, i) => {
      const title = lines[i]?.trim()
      return alarm && title ? [{...alarm, title, kind:'line', done:!!note.checks[i],
        noteId:note.id, noteTitle:note.title, index:i}] : []
    })
  })
}

export function pollLineReminders(notes, now = new Date()) {
  const due = []
  let value = notes
  notes.forEach((note, n) => {
    if (!note.lineReminders) return
    let alarms = note.lineReminders
    let lines
    alarms.forEach((alarm, i) => {
      if (!alarm || alarm.sent) return
      const at = lineReminderAt(alarm)
      if (!at || at > now) return
      // Hidden and archived notes still remind. Expire paused reminders
      // silently, so restoring a deleted note or unchecking won't replay one.
      if (!note.deleted && note.checks && !note.checks[i]) {
        lines ??= note.text.split('\n')
        const title = lines[i]?.trim()
        const minutes = Math.max(0, Math.ceil((scheduledAt(alarm)-now)/60000))
        if (title) due.push({...alarm, kind: 'line', title, minutes})
      }
      if (alarms === note.lineReminders) alarms = alarms.slice()
      alarms[i] = {...alarm, sent: true}
    })
    if (alarms !== note.lineReminders) {
      if (value === notes) value = notes.slice()
      value[n] = {...note, lineReminders: alarms}
    }
  })
  return {value, due}
}

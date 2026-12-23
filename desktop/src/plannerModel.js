// Dates are local calendar days. Store the clock reading separately so a task
// doesn't silently move to the previous day when the plan is serialized.
export const DEFAULT_EVENT_MINUTES = 5

export function emptyPlanner() {
  return { events: [], tasks: [] }
}

const pad = n => String(n).padStart(2, '0')

export function dateKey(date = new Date()) {
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-')
}

export function localDay(day, days = 0) {
  const result = new Date(day + 'T12:00:00')
  result.setDate(result.getDate() + days)
  return result
}

export function weekOf(day) {
  const monday = (localDay(day).getDay() + 6) % 7
  return Array.from({ length: 7 }, (_, i) => dateKey(localDay(day, i - monday)))
}

export function clockMinutes(time) {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

const clock = minutes => pad(Math.floor(minutes / 60)) + ':' + pad(minutes % 60)
const quarter = minutes => Math.max(0, Math.min(1440, Math.round(minutes / 15) * 15))

// Both ends are boundaries, not inclusive cells. 24:00 denotes the end of
// this day, while 00:00 is always a valid start at the top of the grid.
export function selectTimeRange(from, to = from) {
  const start = Math.min(1425, quarter(Math.min(from, to)))
  const end = quarter(Math.max(from, to))
  return { time: clock(start), endTime: clock(end > start ? end : Math.min(start + 30, 1440)) }
}

export function scheduledAt(item) {
  if (!item.time) return null
  const date = new Date(item.date + 'T' + item.time + ':00')
  return Number.isFinite(+date) ? date : null
}

export function reminderAt(item) {
  const time = scheduledAt(item)
  if (!time || !item.minutes) return null
  return new Date(time.getTime() - item.minutes * 60000)
}

function sameTiming(a, b) {
  return a && a.date === b.date && a.time === b.time && a.minutes === b.minutes
}

function upsert(items, item) {
  const index = items.findIndex(i => i.id === item.id)
  if (index < 0) return [...items, item]
  const next = items.slice()
  next[index] = item
  return next
}

export function getFollowersAtRisk(value, event, now) {
  return value.tasks.filter(task => {
    if (task.eventId !== event.id || !task.follow || !task.minutes) return false
    const next = { ...task, date: event.date, time: event.time }
    return !sameTiming(task, next) && (!event.time || reminderAt(next) <= now)
  })
}

export function saveItem(value, kind, draft, now = new Date(), clearConflicts = false) {
  const title = draft.title.trim()
  if (!title) throw new Error(kind === 'event' ? '请写下日程内容' : '请写下要做的事')
  const id = draft.id || crypto.randomUUID()
  const source = kind === 'task' && value.events.find(e => e.id === draft.eventId)
  const follow = Boolean(source && draft.follow)
  const { date, time = '' } = follow ? source : draft
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || dateKey(localDay(date)) !== date) {
    throw new Error('请检查日期')
  }
  const validTime = /^([01]\d|2[0-3]):[0-5]\d$/
  if (time && (!validTime.test(time) || !scheduledAt({ date, time }))) {
    throw new Error('请检查时间')
  }
  const isEvent = kind === 'event'
  const old = (isEvent ? value.events : value.tasks).find(item => item.id === id)
  // Only a new event with no explicit choice gets a default. In particular,
  // editing a pre-reminder event must not opt it in.
  const automatic = isEvent && !draft.id && draft.minutes == null
  const requested = automatic ? DEFAULT_EVENT_MINUTES : draft.minutes ?? (isEvent ? old?.minutes : 0)
  const minutes = [5, 10].includes(requested) ? requested : 0
  const item = { id, title, date, time, minutes: isEvent && !time ? 0 : minutes }
  const same = sameTiming(old, item)
  if (item.minutes && !same) {
    if (!time) throw new Error('先选择具体时间，再设置提前提醒')
    if (reminderAt(item) <= now) {
      if (!automatic) throw new Error('提醒时间已过，请调整时间或选择“不提醒”')
      item.minutes = 0
    }
  }
  // Read the live flag, not the draft. A reminder may have fired while editing.
  item.sent = Boolean(same && old.sent)

  if (isEvent) {
    if (draft.endTime) {
      if (!time) throw new Error('请先选择开始时间')
      if (draft.endTime !== '24:00' && !validTime.test(draft.endTime)) throw new Error('请检查结束时间')
      if (draft.endTime <= time) throw new Error('结束时间应晚于开始时间')
      item.endTime = draft.endTime
    }
    const conflicts = getFollowersAtRisk(value, item, now)
    if (conflicts.length && !clearConflicts) {
      throw new Error('请确认是否关闭无法按时触发的提醒')
    }
    const tasks = value.tasks.map(task => {
      if (task.eventId !== id || !task.follow || (task.time === time && task.date === date)) return task
      return { ...task, date, time, minutes: conflicts.includes(task) ? 0 : task.minutes, sent: false }
    })
    return { ...value, events: upsert(value.events, item), tasks }
  }

  const task = {
    ...item,
    eventId: source?.id || null,
    follow,
    done: old?.done || false,
  }
  return { ...value, tasks: upsert(value.tasks, task) }
}

export function removeItem(value, kind, id) {
  if (kind === 'task') return { ...value, tasks: value.tasks.filter(t => t.id !== id) }
  return {
    ...value,
    events: value.events.filter(e => e.id !== id),
    tasks: value.tasks.map(t => t.eventId !== id ? t : {
      ...t, eventId: null, follow: false,
      minutes: t.follow ? 0 : t.minutes, sent: t.follow ? false : t.sent,
    }),
  }
}

export function toggleTask(value, id, now = new Date()) {
  const tasks = value.tasks.map(task => {
    if (task.id !== id) return task
    const reminder = reminderAt(task)
    // Undoing completion after the reminder time mustn't produce a late notification.
    if (task.done && reminder && reminder <= now) {
      return { ...task, done: false, minutes: 0, sent: false }
    }
    return { ...task, done: !task.done }
  })
  return { ...value, tasks }
}

export function pollReminders(value, nowDate = new Date()) {
  const due = []
  function poll(items, kind) {
    let next = items
    items.forEach((item, index) => {
      if (item.done || !item.minutes || item.sent || !item.time) return
      const reminder = reminderAt(item)
      if (!reminder || nowDate < reminder) return
      // After sleep, mark expired reminders as handled but only display
      // items that have not started yet.
      const remaining = scheduledAt(item) - nowDate
      if (remaining > 0) {
        const { id, title, date, time } = item
        const notice = { id, title, date, time, minutes: Math.ceil(remaining / 60000) }
        if (kind === 'event') notice.kind = 'event'
        due.push(notice)
      }
      if (next === items) next = items.slice()
      next[index] = { ...item, sent: true }
    })
    return next
  }
  const events = poll(value.events, 'event')
  const tasks = poll(value.tasks, 'task')
  const changed = events !== value.events || tasks !== value.tasks
  return { value: changed ? { ...value, events, tasks } : value, due }
}

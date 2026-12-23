import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_EVENT_MINUTES, clockMinutes, dateKey, emptyPlanner, localDay, pollReminders, reminderAt, removeItem, saveItem,
  selectTimeRange, toggleTask, weekOf,
} from '../src/plannerModel.js'

const date = '2026-12-23'
const at = time => new Date(date + 'T' + time + ':00')
const now = at('13:00')

test('周历从周一开始，可跨月跨年', () => {
  const days = weekOf('2027-01-03')
  assert.equal(days.length, 7)
  assert.equal(days[0], '2026-12-28')
  assert.equal(days.at(-1), '2027-01-03')
  assert.equal(weekOf('2027-01-04')[0], '2027-01-04')
})

test('向上或向下拖动按十五分钟选择时段，单击默认半小时', () => {
  const start = clockMinutes('09:13')
  const end = clockMinutes('10:31')
  const range = { time: '09:15', endTime: '10:30' }
  assert.deepEqual(selectTimeRange(start, end), range)
  assert.deepEqual(selectTimeRange(end, start), range)
  assert.deepEqual(selectTimeRange(start), { time: '09:15', endTime: '09:45' })
  assert.deepEqual(selectTimeRange(-15, 15), { time: '00:00', endTime: '00:15' })
  assert.deepEqual(selectTimeRange(1439, 1456), { time: '23:45', endTime: '24:00' })
  const event = saveItem(emptyPlanner(),'event',{ date, title: 'A', ...range },now).events[0]
  assert.equal(event.endTime, range.endTime)
})

test('结束时间可留空，也可精确到分钟，仅修改结束时间不会重置关联提醒', () => {
  const plan = meeting()
  const initial = plan.events[0]
  assert.equal(initial.endTime, undefined)
  const precise = saveItem(plan,'event',{ ...initial, endTime: '16:13' },now)
  assert.equal(precise.events[0].endTime,'16:13')
  assert.deepEqual(precise.tasks, plan.tasks)
  for (const endTime of ['14:30', '15:00', '24:01', '23:60']) {
    assert.throws(() => saveItem(plan,'event',{ ...initial, endTime },now), /结束时间/)
  }
  assert.throws(() => saveItem(plan,'event',{ ...initial, time: '', endTime: '16:00' },now), /开始时间/)
  assert.equal(saveItem(plan,'event',{ ...initial, endTime: '24:00' },now).events[0].endTime, '24:00')
})

function meeting() {
  let plan = saveItem(emptyPlanner(), 'event', { title: '设计评审', date, time: '15:00', minutes: 0 }, now)
  const task = { title: '带电脑', eventId: plan.events[0].id, follow: true }
  for (const minutes of [5, 10]) plan = saveItem(plan, 'task', { ...task, minutes }, now)
  return plan
}

test('新建有时间的日程无需待办默认提前五分钟提醒，保存重启后不会重复', () => {
  const plan = saveItem(emptyPlanner(), 'event', { date, title: '评审', time: '15:00' }, now)
  const [event] = plan.events
  assert.equal(DEFAULT_EVENT_MINUTES, 5)
  assert.equal(event.minutes, 5)
  assert.equal(event.sent, false)
  assert.equal(+reminderAt(event), +at('14:55'))
  assert.equal(pollReminders(plan, at('14:54')).value, plan)
  const { value, due } = pollReminders(plan, at('14:55'))
  assert.deepEqual(due, [{ kind: 'event', id: event.id, title: event.title, date, time: '15:00', minutes: 5 }])
  assert.equal(value.tasks, plan.tasks)
  assert.equal(value.tasks.length, 0)
  assert.equal(value.events[0].sent, true)
  assert.equal(event.sent, false)
  const restored = JSON.parse(JSON.stringify(value))
  assert.deepEqual(pollReminders(restored, at('14:56')).due, [])
})

test('日程可指定不提醒或提前五、十分钟，清空时间后自动关闭', () => {
  for (const minutes of [0, 5, 10]) {
    const draft = { date, title: '评审', time: '15:00', minutes }
    const plan = saveItem(emptyPlanner(), 'event', draft, now)
    assert.equal(plan.events[0].minutes, minutes)
    assert.equal(pollReminders(plan, at('14:55')).due.length, minutes ? 1 : 0)
    const untimed = saveItem(plan, 'event', { ...plan.events[0], time: '' }, now)
    assert.equal(untimed.events[0].minutes, 0)
    assert.equal(reminderAt(untimed.events[0]), null)
    assert.equal(pollReminders(untimed, at('14:55')).value, untimed)
  }
})

test('日程未定时间或默认提醒时间已过时允许保存，手动打开过期提醒需先调整', () => {
  const draft = { date, title: '记录' }
  for (const time of ['', '12:59', '13:04', '13:05']) {
    const plan = saveItem(emptyPlanner(), 'event', { ...draft, time }, now)
    assert.equal(plan.events[0].minutes, 0)
    assert.equal(pollReminders(plan, now).value, plan)
  }
  for (const minutes of [5, 10]) {
    assert.throws(() => saveItem(emptyPlanner(), 'event', { ...draft, time: '13:04', minutes }, now), /已过/)
  }
})

test('旧日程缺少提醒设置时不会自动打开，手动设置后才生效', () => {
  const legacy = { id: 'legacy', date, title: '记录', time: '15:00' }
  const plan = { events: [legacy], tasks: [] }
  assert.equal(pollReminders(plan, at('14:55')).value, plan)
  const edited = saveItem(plan, 'event', { ...legacy, title: '更名' }, now)
  assert.equal(edited.events[0].minutes, 0)
  const enabled = saveItem(edited, 'event', { ...edited.events[0], minutes: 10 }, now)
  assert.equal(pollReminders(enabled, at('14:50')).due.length, 1)
})

test('编辑期间已触发的日程不因修改标题或结束时间而重复，改期后重新计时', () => {
  const plan = saveItem(emptyPlanner(), 'event', { date, title: '讨论', time: '15:00' }, now)
  const stale = plan.events[0]
  const fired = pollReminders(plan, at('14:55')).value
  const edited = saveItem(fired, 'event', { ...stale, title: '更名', endTime: '16:30' }, at('14:56'))
  assert.equal(edited.events[0].sent, true)
  assert.equal(pollReminders(edited, at('14:57')).value, edited)
  const moved = saveItem(edited, 'event', { ...edited.events[0], time: '16:00' }, at('14:57'))
  assert.equal(moved.events[0].sent, false)
  assert.equal(pollReminders(moved, at('15:55')).due[0].time, '16:00')
})

test('日程与关联待办按各自设置同时触发，关闭日程提醒不会影响待办', () => {
  const plan = meeting()
  const enabled = saveItem(plan, 'event', { ...plan.events[0], minutes: 5 }, now)
  assert.deepEqual(enabled.tasks, plan.tasks)
  const first = pollReminders(enabled, at('14:50'))
  assert.deepEqual(first.due.map(item => item.id), [plan.tasks[1].id])
  const both = pollReminders(first.value, at('14:55'))
  assert.deepEqual(both.due.map(item => [item.id, item.kind]),
    [[plan.events[0].id, 'event'], [plan.tasks[0].id, undefined]])
  assert.equal(pollReminders(both.value, at('14:56')).value, both.value)
  const disabled = saveItem(first.value, 'event', { ...enabled.events[0], minutes: 0 }, at('14:52'))
  assert.deepEqual(pollReminders(disabled, at('14:55')).due.map(item => item.id), [plan.tasks[0].id])
})

test('日程可跨年提前提醒，休眠后仅补发仍未开始的日程，已过期的标记为结束', () => {
  let plan = emptyPlanner()
  for (const time of ['00:00', '00:02', '00:04']) {
    plan = saveItem(plan, 'event', { date: '2027-01-01', title: time, time }, now)
  }
  assert.equal(+reminderAt(plan.events[1]), +new Date('2026-12-31T23:57:00'))
  const { due, value } = pollReminders(plan, new Date('2027-01-01T00:00:15'))
  assert.deepEqual(due.map(item => [item.time, item.minutes]), [['00:02', 2], ['00:04', 4]])
  assert.ok(value.events.every(event => event.sent))
  assert.equal(pollReminders(value, new Date('2027-01-01T00:01:00')).value, value)
})

test('同名待办独立提醒，保存重启后不会重复通知', () => {
  const plan = meeting()
  const [five, ten] = plan.tasks
  assert.notEqual(five.id, ten.id)
  assert.equal(pollReminders(plan, at('14:40')).value, plan)
  const first = pollReminders(plan, at('14:50'))
  assert.deepEqual(first.due, [{ id: ten.id, title: ten.title, date, time: '15:00', minutes: 10 }])
  assert.equal(plan.tasks[1].sent, false)
  const restored = JSON.parse(JSON.stringify(first.value))
  assert.equal(pollReminders(restored, at('14:51')).value, restored)
  const second = pollReminders(restored, at('14:55'))
  assert.deepEqual(second.due.map(t => t.id), [five.id])
  assert.deepEqual(pollReminders(second.value, at('14:56')).due, [])
})

test('恢复时同时补发未到点的提醒，显示实际剩余时间，逾期不再弹窗', () => {
  const plan = meeting()
  const { value, due } = pollReminders(plan, at('14:58'))
  assert.deepEqual(due.map(t => t.minutes), [2, 2])
  assert.deepEqual(value.tasks.map(t => t.minutes), [5, 10])
  assert.deepEqual(pollReminders(plan, at('15:00')).due, [])
  assert.deepEqual(pollReminders(plan, at('15:01')).due, [])
})

test('跟随日程改期，独立设置不变，删除日程保留所有待办', () => {
  const plan = meeting()
  const independent = saveItem(plan, 'task', { ...plan.tasks[0], follow: false, time: '14:30' }, now)
  const revised = saveItem(independent, 'event', { ...plan.events[0], time: '16:00' }, now)
  assert.deepEqual(revised.tasks.map(t => t.time), ['14:30', '16:00'])
  assert.deepEqual(pollReminders(revised, at('14:50')).due, [])
  assert.deepEqual(pollReminders(revised, at('15:50')).due.map(t => t.id), [plan.tasks[1].id])
  const removed = removeItem(revised, 'event', plan.events[0].id)
  assert.deepEqual(removed.tasks.map(t => t.minutes), [5, 0])
  assert.deepEqual(removed.tasks.map(t => t.eventId), [null, null])
})

test('完成、关闭和删除都会停用提醒，撤销完成只恢复尚未到时的提醒', () => {
  const plan = meeting()
  const task = plan.tasks[1]
  const done = toggleTask(plan, task.id, now)
  assert.deepEqual(pollReminders(done, at('14:50')).due, [])
  assert.equal(toggleTask(done, task.id, now).tasks[1].minutes, 10)
  assert.equal(toggleTask(done, task.id, at('14:51')).tasks[1].minutes, 0)
  const off = saveItem(plan, 'task', { ...task, minutes: 0 }, now)
  assert.deepEqual(pollReminders(off, at('14:50')).due, [])
  assert.deepEqual(pollReminders(removeItem(plan, 'task', task.id), at('14:50')).due, [])
})

test('改到元旦凌晨，自上一年最后一天提醒，跨日独立完成状态保留', () => {
  const plan = meeting()
  const task = plan.tasks[1]
  const moved = saveItem(toggleTask(plan, plan.tasks[0].id, now), 'task', {
    ...task, follow: false, date: '2027-01-01', time: '00:05',
  }, now)
  const restored = JSON.parse(JSON.stringify(moved))
  const before = new Date('2026-12-31T23:55:00')
  assert.equal(+reminderAt(restored.tasks[1]), +before)
  assert.deepEqual(pollReminders(restored, before).due.map(t => t.id), [task.id])
  assert.deepEqual(restored.tasks.map(t => [t.date, t.done]), [[date, true], ['2027-01-01', false]])
  assert.equal(dateKey(localDay('2027-01-01', -1)), '2026-12-31')
})

test('允许未定时间，阻止无效、过期提醒，清除关联日程时间前要求确认', () => {
  const plan = meeting()
  const task = { title: '记得报销', date }
  assert.equal(saveItem(plan, 'task', task, now).tasks[2].time, '')
  assert.throws(() => saveItem(plan, 'task', { ...task, minutes: 10 }, now), /具体时间/)
  assert.throws(() => saveItem(plan, 'task', { ...task, time: '13:01', minutes: 10 }, now), /已过/)
  assert.throws(() => saveItem(plan, 'task', { ...task, title: '  ' }, now))
  assert.throws(() => saveItem(plan, 'task', { ...task, date: '2026-02-29' }, now))
  const noTime = { ...plan.events[0], time: '' }
  assert.throws(() => saveItem(plan, 'event', noTime, now), /确认/)
  assert.deepEqual(saveItem(plan, 'event', noTime, now, true).tasks.map(t => t.minutes), [0, 0])
})

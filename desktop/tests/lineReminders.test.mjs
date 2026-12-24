import test from 'node:test'
import assert from 'node:assert/strict'
import {changeNote, toggleList} from '../src/model.js'
import {afterMinutes, editListRow, editPlainText, lineReminderAt, pollLineReminders, setLineReminder} from '../src/lineReminders.js'

const now = new Date('2026-12-31T23:55:00')
const midnight = new Date('2027-01-01T00:00:00')
const when = {date: '2027-01-01', time: '00:00', minutes: 0}
const note = {id: 'note', text: '买苹果\n寄礼物', checks: [false, false]}
const schedule = (n, i) => ({...n, ...setLineReminder(n, i, when, now)})

test('跨年按本地时间计算，拒绝无效、已过、空白和已完成的提醒', () => {
  assert.deepEqual(afterMinutes(5, now), {date: when.date, time: when.time})
  for (const invalid of [{...when, date: '2027-02-29'}, {...when, time: '24:00'}, {...when, time: ''}]) {
    assert.throws(() => setLineReminder(note, 0, invalid, now), /日期|时间/)
  }
  assert.throws(() => setLineReminder(note, 0, when, midnight), /将来/)
  assert.throws(() => setLineReminder(note, 0, {...when, minutes: 3}, now), /提前提醒/)
  assert.throws(() => schedule({...note, text: '  '}, 0), /内容/)
  assert.throws(() => schedule({...note, checks: [true]}, 0), /完成/)
})

test('提前 5 或 10 分钟跨年提醒，提醒时刻必须晚于当前时间，到点仅提醒一次', () => {
  for (const minutes of [5, 10]) {
    const item = {...when, minutes}
    const at = new Date('2026-12-31T23:' + (60 - minutes) + ':00')
    assert.deepEqual(lineReminderAt(item), at)
    for (const late of [at, new Date(+at + 1000)]) {
      assert.throws(() => setLineReminder(note, 1, item, late), /提醒时间已过/)
    }
    const before = new Date(+at - 1000)
    const notes = [{...note, ...setLineReminder(note, 1, item, before)}]
    const alarm = notes[0].lineReminders[1]
    assert.deepEqual([alarm.date, alarm.time, alarm.minutes], [when.date, when.time, minutes])
    assert.equal(pollLineReminders(notes, before).value, notes)
    const {value, due} = pollLineReminders(notes, at)
    assert.deepEqual(due, [{...alarm, kind: 'line', title: '寄礼物', minutes}])
    assert.deepEqual(pollLineReminders(value, midnight).due, [])
    // A delayed poll reports the actual remaining time, not the selected offset.
    assert.equal(pollLineReminders(notes, new Date(+at + 65000)).due[0].minutes, minutes - 1)
  }
})

test('旧提醒未记录提前分钟数时仍准时提醒', () => {
  const old = {id: 'old', date: when.date, time: when.time}
  const notes = [{...note, lineReminders: [old, null]}]
  assert.deepEqual(pollLineReminders(notes, now).due, [])
  assert.deepEqual(pollLineReminders(notes, midnight).due, [{...old, kind: 'line', title: '买苹果', minutes: 0}])
})

test('到点前不改动数据，侧边和收起的便签同一刻可提醒多行，重开后不重发', () => {
  const hidden = schedule(schedule({...note, hidden: 'right'}, 0), 1)
  const archived = schedule({...note, id: 'other', text: '写贺卡', archived: true}, 0)
  const notes = [hidden, archived]
  assert.equal(pollLineReminders(notes, now).value, notes)
  const {value, due} = pollLineReminders(notes, midnight)
  assert.deepEqual(due.map(d => d.title), ['买苹果', '寄礼物', '写贺卡'])
  assert.ok(due.every(d => d.kind === 'line'))
  assert.equal(new Set(due.map(d => d.id)).size, 3)
  assert.ok(!hidden.lineReminders[0].sent)
  assert.deepEqual(pollLineReminders(JSON.parse(JSON.stringify(value)), midnight).due, [])
})

test('已完成、已删除、空行及普通正文暂停提醒，恢复时不补发过期项', () => {
  const n = schedule(note, 0)
  for (const patch of [{checks: [true, false]}, {deleted: true}, {text: '   '}, toggleList(n)]) {
    const {value, due} = pollLineReminders([{...n, ...patch}], midnight)
    assert.deepEqual(due, [])
    assert.deepEqual(pollLineReminders([{...n, lineReminders: value[0].lineReminders}], midnight).due, [])
  }
})

test('行首粘贴、删行、改字与取消提醒时保持勾选和提醒归属', () => {
  const n = schedule(schedule(note, 0), 1)
  const [apple, gift] = n.lineReminders
  const insert = editListRow({...n, checks: [true, false]}, 0, ['新行', '', '买苹果'], true)
  assert.deepEqual(insert.checks, [false, false, true, false])
  assert.deepEqual(insert.lineReminders, [null, null, apple, gift])
  const removed = {...n, ...editListRow({...n, ...insert}, 1, [])}
  assert.deepEqual(removed.lineReminders, [null, apple, gift])
  const edited = {...removed, ...editListRow(removed, 2, ['寄包裹'])}
  assert.deepEqual(pollLineReminders([edited], midnight).due.map(d => d.title), ['寄包裹'])
  const cancelled = {...edited, ...setLineReminder(edited, 2, null)}
  assert.deepEqual(cancelled.lineReminders, [null, apple, null])
  assert.equal(editListRow(cancelled, 1, ['']).lineReminders, null)
})

test('普通正文改动保留前后未改的行，避免将提醒移给新内容', () => {
  const n = schedule(schedule(note, 0), 1)
  const plain = {...n, ...toggleList(n)}
  const [apple, gift] = n.lineReminders
  assert.deepEqual(editPlainText(plain, '买苹果\n新行\n寄礼物').lineReminders, [apple, null, gift])
  assert.deepEqual(editPlainText(plain, '买苹果\n新行').lineReminders, [apple, null])
})

test('子窗口较晚送达的插行保留已发送状态，重新设置的提醒可再次触发', () => {
  const n = schedule(note, 1)
  const pending = editListRow(n, 0, ['买苹果', ''])
  const {value} = pollLineReminders([n], midnight)
  const merged = changeNote(value, n.id, pending)
  assert.equal(merged[0].lineReminders[2].sent, true)
  assert.ok(!pending.lineReminders[2].sent)
  assert.deepEqual(pollLineReminders(merged, midnight).due, [])
  const later = setLineReminder(merged[0], 2, {...afterMinutes(10, midnight), minutes: 5}, midnight)
  const rescheduled = changeNote(merged, n.id, later)
  assert.equal(pollLineReminders(rescheduled, new Date('2027-01-01T00:05:00')).due.length, 1)
})

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Bell, BellRinging, CalendarBlank, CaretDown, CaretLeft, CaretRight, Check,
  Clock, LinkSimple, ListChecks, Microphone, PencilSimple, Plus, Trash, X,
} from '@phosphor-icons/react'
import {
  DEFAULT_EVENT_MINUTES, dateKey, emptyPlanner, getFollowersAtRisk, localDay, reminderAt, removeItem,
  saveItem, scheduledAt, toggleTask,
} from './plannerModel.js'
import WeekPicker from './WeekPicker.jsx'
import './planner.css'

const weekdays = ['日', '一', '二', '三', '四', '五', '六']
const dayText = date => (date.getMonth() + 1) + '月' + date.getDate() + '日'
const clockText = date => date.toTimeString().slice(0, 5)
const byTime = (a, b) => (a.time || '24:00').localeCompare(b.time || '24:00')

function IconButton({ icon: Icon, label, onClick, className = '', ...props }) {
  return (
    <button type="button" className={'sp-icon ' + className} onClick={onClick}
      aria-label={label} title={label} {...props}>
      <Icon size={17} weight="regular" aria-hidden="true" />
    </button>
  )
}

function DatePicker({ day, today, value, onSelect, expanded, onExpand }) {
  const current = localDay(day)
  const year = current.getFullYear()
  const month = current.getMonth()
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const first = dateKey(new Date(year, month, 1))
  const week = Math.floor((offset + current.getDate() - 1) / 7)
  const marked = new Set([...value.events, ...value.tasks].map(item => item.date))
  function selectDay(next) {
    onSelect(next)
    onExpand(false)
  }
  const move = direction => {
    const last = new Date(year, month + direction + 1, 0).getDate()
    onSelect(dateKey(new Date(year, month + direction, Math.min(current.getDate(), last))))
  }
  return (
    <div className="sp-calendar">
      <div className="sp-month">
        <strong>{year}年{month + 1}月</strong>
        <button type="button" className="sp-compact sp-month-toggle" aria-expanded={expanded}
          title={expanded ? '收起月历' : '展开月历和提醒'} onClick={() => onExpand(!expanded)}>
          {expanded ? year + '年' + (month + 1) + '月' : dayText(current)}
          <CaretDown size={14} weight="bold" />
        </button>
        <IconButton label="上个月" className="sp-month-step" icon={CaretLeft} onClick={() => move(-1)} />
        <IconButton label="前一天" className="sp-compact sp-day-step" icon={CaretLeft}
          onClick={() => selectDay(dateKey(localDay(day, -1)))} />
        <button className="sp-compact sp-today" type="button" onClick={() => selectDay(dateKey())}>今天</button>
        <IconButton label="后一天" className="sp-compact sp-day-step" icon={CaretRight}
          onClick={() => selectDay(dateKey(localDay(day, 1)))} />
        <IconButton label="下个月" className="sp-month-step" icon={CaretRight} onClick={() => move(1)} />
      </div>
      <div className="sp-grid">
        {['一', '二', '三', '四', '五', '六', '日'].map(weekday =>
          <span key={weekday}>{weekday}</span>
        )}
        {Array.from({ length: 42 }, (_, index) => {
          const d = localDay(first, index - offset)
          const key = dateKey(d)
          return (
            <button key={key} type="button" onClick={() => selectDay(key)} aria-pressed={day === key}
              data-week={Math.floor(index / 7) === week}
              className={d.getMonth() === month ? '' : 'sp-other-month'}
              aria-label={key + (marked.has(key) ? ' 有安排' : '')}
              aria-current={key === today ? 'date' : undefined}>
              {d.getDate()}{marked.has(key) && <i />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Upcoming({ value, now, onShow }) {
  const upcoming = [...value.events, ...value.tasks].filter(t => !t.done && !t.sent && reminderAt(t) > now)
    .sort((a, b) => reminderAt(a) - reminderAt(b)).slice(0, 3)
  return (
    <div className="sp-upcoming">
      <h3><Bell size={17} />接下来的提醒</h3>
      {upcoming.length === 0 && <p>暂无即将到来的提醒。</p>}
      {upcoming.map(item => {
        const when = reminderAt(item)
        return (
          <button type="button" key={item.id} onClick={() => onShow(item)}>
            <time>{dateKey(when) === dateKey(now) ? '今天' : dayText(when)} {clockText(when)}</time>
            <span>{item.title}</span>
          </button>
        )
      })}
    </div>
  )
}

function ItemEditor({ value, kind, initial, onCancel, onSave }) {
  const [draft, setDraft] = useState(initial)
  const [error, setError] = useState('')
  const [voice, setVoice] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const dialog = useRef(null)
  const titleInput = useRef(null)
  const isTask = kind === 'task'
  const [calendar, setCalendar] = useState(!isTask && !initial.id)
  const source = isTask && value.events.find(e => e.id === draft.eventId)
  const label = isTask ? '待办' : '日程'
  // Leave an untouched default implicit so untimed or last-minute events can still be saved.
  const automatic = !isTask && !initial.id && draft.minutes == null
  const minutes = automatic ? DEFAULT_EVENT_MINUTES : draft.minutes ?? 0
  const when = reminderAt({ ...draft, minutes })
  const affected = !isTask && initial.id ? getFollowersAtRisk(value, draft, new Date()) : []
  const linked = !isTask && value.tasks.some(t => t.eventId === initial.id)
  const update = changes => {
    setDraft(current => ({ ...current, ...changes }))
    setError('')
    setConfirmClear(false)
  }
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    titleInput.current.focus()
    return () => el.close()
  }, [])

  function submit(e) {
    e.preventDefault()
    if (deleting || e.nativeEvent.isComposing) return
    try {
      onSave(saveItem(value, kind, draft, new Date(), confirmClear), draft.date)
    } catch (err) {
      setError(err.message)
      if (!draft.title.trim()) titleInput.current.focus()
    }
  }

  const reminderHint = () => {
    if (!minutes) return null
    if (draft.done) return '待办已完成，提醒已暂停。'
    if (!when) return isTask ? '请先设定具体时间。' : '设置开始时间后生效'
    const stamp = (calendar ? dayText(when) : dateKey(when).replaceAll('-', '/')) + ' ' + clockText(when)
    const stored = (isTask ? value.tasks : value.events).find(item => item.id === draft.id)
    if (stored?.sent && +reminderAt(stored) === +when) return stamp + ' 的提醒已结束'
    if (automatic && when <= new Date()) return '提醒时间已过，保存后不提醒'
    if (when <= new Date()) return '提醒时间已过，请调整时间或选择“不提醒”。'
    return '将于 ' + stamp + ' 提醒'
  }

  return (
    <dialog ref={dialog} className={'sp-editor' + (calendar && !deleting ? ' sp-calendar-editor' : '')} aria-labelledby="sp-editor-heading"
      onCancel={e => { e.preventDefault(); deleting ? setDeleting(false) : onCancel() }}>
      <form onSubmit={submit}>
        <header>
          <h2 id="sp-editor-heading">{deleting ? '删除' : initial.id ? '编辑' : '添加'}{label}</h2>
          {!isTask && !deleting && <button type="button" className="sp-time-mode" onClick={() => {
            if (!draft.date) update({ date: initial.date })
            setCalendar(!calendar)
          }}>{calendar ? <Clock size={15}/> : <CalendarBlank size={15}/>}{calendar ? '手动选时' : '日历选时'}</button>}
          <IconButton icon={X} label="关闭" onClick={onCancel} />
        </header>
        {deleting ? (
          <>
            <p>确认删除“{initial.title}”吗？{linked && '关联的待办会保留，跟随这条日程的提醒将关闭。'}</p>
            <footer>
              <button type="button" className="sp-secondary" onClick={() => setDeleting(false)}>返回</button>
              <button type="button" className="sp-primary sp-danger"
                onClick={() => onSave(removeItem(value, kind, initial.id))}>确认删除</button>
            </footer>
          </>
        ) : (
          <>
            <div className="sp-title-field">
              <input ref={titleInput} type="text" value={draft.title} placeholder={isTask ? '写下要做的事' : '有什么安排？'}
                aria-label={label + '内容'} onChange={e => update({ title: e.target.value })} />
              <IconButton label="微信语音输入" icon={Microphone} aria-pressed={voice}
                onMouseDown={e => e.preventDefault()}
                onClick={() => { setVoice(!voice); titleInput.current.focus() }} />
            </div>
            {voice && <p className="sp-helper" role="status">
              {window.stickyHost?.platform === 'darwin'
                ? '将光标放在要插入的位置，使用微信输入法中设置的语音快捷键说话。'
                : <>将光标放在要插入的位置，长按 <kbd>Ctrl</kbd> + <kbd>Win</kbd> 说话。以微信输入法设置的快捷键为准。</>}
            </p>}
            {source && (
              <div className="sp-follow">
                <span><LinkSimple size={16} />{source.title}</span>
                <label>
                  <input type="checkbox" checked={draft.follow}
                    onChange={e => update(e.target.checked ?
                      { follow: true, date: source.date, time: source.time } : { follow: false })} />
                  跟随日程时间
                </label>
              </div>
            )}
            {calendar ? <WeekPicker draft={draft} events={value.events} onChange={update}
              onPicked={() => titleInput.current?.focus({preventScroll:true})}/> :
            <div className={'sp-when' + (!isTask ? ' sp-event-time' : '')}>
              <label>日期
                <input type="date" aria-label="日期" min="1000-01-01" max="9999-12-31" required
                  value={draft.date} onChange={e => update({ date: e.target.value, follow: false })} />
              </label>
              <div>
                <div className="sp-time-label">
                  <label htmlFor="sp-time">{isTask ? '时间（可选）' : '开始时间'}</label>
                  {draft.time && <button type="button" aria-label="清除时间"
                    onClick={() => update({ time: '', endTime: '', follow: false, minutes: automatic ? undefined : 0 })}>清除</button>}
                </div>
                <input id="sp-time" type="time" aria-label="时间" value={draft.time}
                  onChange={e => update({ time: e.target.value, endTime: e.target.value ? draft.endTime : '', follow: false })} />
              </div>
              {!isTask && <label>结束时间{draft.endTime === '24:00' ? '（次日）' : '（可选）'}
                <input type="time" aria-label="结束时间" value={draft.endTime === '24:00' ? '00:00' : draft.endTime || ''}
                  disabled={!draft.time} onChange={e => update({ endTime: e.target.value === '00:00' ? '24:00' : e.target.value })}/>
              </label>}
            </div>}
            <fieldset className="sp-remind" aria-label="提前提醒">
              {!calendar && <legend>提前提醒</legend>}
              <div>
                {[0, 5, 10].map(option =>
                  <button type="button" key={option} aria-pressed={minutes === option}
                    onClick={() => update({ minutes: option })}>
                    {option === 0 ? '不提醒' : '提前 ' + option + ' 分钟'}
                  </button>
                )}
              </div>
              {!calendar && minutes > 0 && <p aria-live="polite" className="sp-helper">{reminderHint()}</p>}
            </fieldset>
            {affected.length > 0 && (
              <label className="sp-conflict">
                <input type="checkbox" checked={confirmClear} onChange={e => {
                  setError('')
                  setConfirmClear(e.target.checked)
                }}/>
                同意关闭改期后无法按时触发的 {affected.length} 项提醒
              </label>
            )}
            {error && <p className="sp-alert" role="alert">{error}</p>}
            <footer>
              {initial.id && <IconButton icon={Trash} label={'删除' + label} className="sp-remove" onClick={() => setDeleting(true)} />}
              {calendar && minutes > 0 && <span className="sp-reminder-time" aria-live="polite"><Bell size={14}/>{reminderHint()}</span>}
              <button type="button" className="sp-secondary" onClick={onCancel}>取消</button>
              <button type="submit" className="sp-primary">保存</button>
            </footer>
          </>
        )}
      </form>
    </dialog>
  )
}

function ReminderButton({ item, onEdit }) {
  const active = item.minutes && !item.done
  const reminder = active ? '提前 ' + item.minutes + ' 分钟' : '设置提醒'
  return (
    <button type="button" className={'sp-bell' + (active ? ' sp-active' : '')}
      title={reminder} aria-label={item.title + '，' + reminder} onClick={onEdit}>
      {active ? <><BellRinging size={16} />{item.sent ? '已结束' : item.minutes + ' 分钟'}</> : <Bell size={17} />}
    </button>
  )
}

function TaskRow({ item, source, now, onToggle, onEdit }) {
  const time = scheduledAt(item)
  const overdue = !item.done && time && time < now
  return (
    <div className={'sp-task' + (item.done ? ' sp-done' : '')} data-item={item.id}>
      <button type="button" className="sp-check" role="checkbox" aria-checked={item.done}
        aria-label={item.title} onClick={onToggle}>
        {item.done && <Check size={14} weight="bold" />}
      </button>
      <button type="button" className="sp-title" onClick={onEdit}>
        <span>{item.title}</span>
        {(source || time) && <small>
          {time && <span className={overdue ? 'sp-overdue' : ''}>
            <Clock size={14} />{item.time}{overdue && ' 已逾期'}
          </span>}
          {source && <span><LinkSimple size={14} />{source.title}</span>}
        </small>}
      </button>
      <ReminderButton item={item} onEdit={onEdit} />
      <IconButton icon={PencilSimple} label={'编辑待办 ' + item.title} className="sp-pencil" onClick={onEdit} />
    </div>
  )
}

export default function Planner({ value = emptyPlanner(), onChange, focusItem, onFocusHandled }) {
  const [day, setDay] = useState(() => dateKey())
  const [expanded, setExpanded] = useState(false)
  const [editor, setEditor] = useState(null)
  const [now, setNow] = useState(() => new Date())
  const [highlight, setHighlight] = useState(null)
  const scroll = useRef(null)
  const today = dateKey(now)
  const current = localDay(day)
  const events = value.events.filter(item => item.date === day).sort(byTime)
  const tasks = value.tasks.filter(item => item.date === day).sort(byTime)
  const completed = tasks.filter(item => item.done).length
  const previous = days => setDay(dateKey(localDay(day, days)))
  const edit = (kind, initial) => setEditor({ kind, initial })
  const addEvent = () => edit('event', { title: '', date: day, time: '' })
  const addTask = source => edit('task', {
    title: '', date: day, time: source?.time || '', minutes: 0,
    eventId: source?.id || null, follow: Boolean(source),
  })
  function showItem(item) {
    setExpanded(false)
    setDay(item.date)
    setHighlight({ id: item.id })
  }

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (!focusItem || editor) return
    const items = focusItem.kind === 'event' ? value.events : value.tasks
    const target = items.find(item => item.id === focusItem.id)
    if (target) showItem(target)
    onFocusHandled?.()
  }, [focusItem, editor, onFocusHandled, value])
  useLayoutEffect(() => {
    scroll.current.scrollTop = 0
  }, [day])
  useEffect(() => {
    if (!highlight) return
    const row = [...scroll.current.querySelectorAll('[data-item]')].find(el => el.dataset.item === highlight.id)
    if (row) {
      row.scrollIntoView({ block: 'nearest' })
      row.classList.add('sp-highlight')
      const timer = setTimeout(() => setHighlight(null), 2400)
      return () => { clearTimeout(timer); row.classList.remove('sp-highlight') }
    }
  }, [highlight, day])

  return (
    <section className="sn-plan" aria-label="每日计划">
      <aside className="sp-aside" data-expanded={expanded}>
        <DatePicker value={value} day={day} today={today} onSelect={setDay}
          expanded={expanded} onExpand={setExpanded} />
        <Upcoming value={value} now={now} onShow={showItem} />
      </aside>
      <div className="sp-page">
        <header className="sp-day">
          <h2>
            {dayText(current)} <span>星期{weekdays[current.getDay()]}</span>
            <input type="date" value={day} min="1000-01-01" max="9999-12-31"
              title="跳转到日期" aria-label="跳转到日期"
              onChange={e => {
                if (e.target.value && e.target.validity.valid) setDay(e.target.value)
              }} />
          </h2>
          <div>
            <IconButton label="前一天" icon={CaretLeft} onClick={() => previous(-1)} />
            <button type="button" onClick={() => setDay(dateKey())}>今天</button>
            <IconButton label="后一天" icon={CaretRight} onClick={() => previous(1)} />
          </div>
        </header>
        <div className="sp-scroll" ref={scroll}>
          <section>
            <div className="sp-heading">
              <CalendarBlank size={20} weight="duotone" />
              <h3>日程</h3>
              <button type="button" className="sp-add" onClick={addEvent}><Plus size={15} weight="bold" />添加日程</button>
            </div>
            {events.map(item => (
              <div key={item.id} className="sp-event" data-item={item.id}>
                <time>{item.time || '待定'}{item.endTime && <span>{item.endTime}</span>}</time>
                <i />
                <button type="button" className="sp-title" onClick={() => edit('event', item)}>
                  <span>{item.title}</span>
                </button>
                <ReminderButton item={item} onEdit={() => edit('event', item)} />
                <button type="button" className="sp-link" onClick={() => addTask(item)}>
                  <Plus size={13} weight="bold" />加待办
                </button>
                <IconButton icon={PencilSimple} className="sp-pencil" label={'编辑日程 ' + item.title}
                  onClick={() => edit('event', item)} />
              </div>
            ))}
            {!events.length && <button type="button" className="sp-empty" onClick={addEvent}>
              <Clock size={18} />{today === day ? '今天' : '这天'}有哪些安排？
            </button>}
          </section>
          <section>
            <div className="sp-heading">
              <ListChecks size={21} weight="duotone" />
              <h3>计划单</h3>
              {tasks.length > 0 && <span className="sp-progress" aria-live="polite">
                已完成 {completed}/{tasks.length}
              </span>}
              <button type="button" className="sp-add" onClick={() => addTask()}><Plus size={15} weight="bold" />添加待办</button>
            </div>
            {tasks.length > 0 && <progress max={tasks.length} value={completed} aria-label="计划进度" />}
            {tasks.map(item =>
              <TaskRow item={item} key={item.id} now={now} source={value.events.find(e => e.id === item.eventId)}
                onEdit={() => edit('task', item)} onToggle={() => onChange(toggleTask(value, item.id))} />
            )}
            {!tasks.length && <button type="button" className="sp-empty" onClick={() => addTask()}>
              <PencilSimple size={18} />写下第一件要做的事
            </button>}
          </section>
        </div>
      </div>
      {editor && <ItemEditor value={value} {...editor} onCancel={() => setEditor(null)}
        onSave={(next, date) => {
          onChange(next)
          if (date) setDay(date)
          setEditor(null)
        }} />}
    </section>
  )
}

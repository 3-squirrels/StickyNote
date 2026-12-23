import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  ArrowLeft, CheckSquare, Code, Eye, FolderOpen, ImageBroken, LinkSimple, ListBullets,
  MagnifyingGlass, NotePencil, PencilSimple, Plus, Quotes, StarFour, TextB, TextH,
  TextItalic, TextStrikethrough, Trash, X,
} from '@phosphor-icons/react'
import './notebook.css'

const pad = n => String(n).padStart(2, '0')
function modified(stamp, detailed = false) {
  const date = new Date(stamp)
  const now = new Date()
  const clock = pad(date.getHours()) + ':' + pad(date.getMinutes())
  if (!detailed && now.toDateString() === date.toDateString()) return clock
  const year = detailed || now.getFullYear() !== date.getFullYear() ? date.getFullYear() + '年' : ''
  return year + (date.getMonth() + 1) + '月' + date.getDate() + '日' + (detailed ? ' ' + clock : '')
}

function titleOf(book) {
  const first = book.text.trimStart().split('\n', 1)[0].replace(/^#{1,6}\s+/, '')
  return book.title.trim() || first.slice(0, 100) || '未命名笔记'
}

function summaryOf(book) {
  const body = book.text.trim().slice(0, 320)
  const rest = book.title.trim() ? body : body.slice(body.indexOf('\n') < 0 ? body.length : body.indexOf('\n'))
  return rest.replace(/^#{1,6}\s+/gm, '').replace(/\s+/g, ' ').trim() || '暂无更多内容'
}

function NotebookButton({ label, icon: Icon, ...props }) {
  return (
    <button className="nb-icon" type="button" title={label} aria-label={label} {...props}>
      <Icon size={18} />
    </button>
  )
}

function Welcome({ onCreate, onOpen }) {
  return (
    <div className="nb-welcome">
      <div className="nb-illustration" aria-hidden="true">
        <i /><span /><b />
        <StarFour weight="fill" size={26} /><StarFour weight="fill" size={15} />
      </div>
      <h2>写下第一篇笔记</h2>
      <p>随手记下灵感，也可以打开 Markdown 文件阅读。</p>
      <div>
        <button type="button" className="primary" onClick={onCreate}><Plus size={17} />新建笔记</button>
        <button type="button" className="soft" onClick={onOpen}><FolderOpen size={17} />打开 Markdown 文件</button>
      </div>
    </div>
  )
}

function NotebookList({ books, active, onSelect, onCreate, onOpen }) {
  const [query, setQuery] = useState('')
  const term = query.trim().toLocaleLowerCase()
  const items = books.filter(b => !term || b.title.toLocaleLowerCase().includes(term) ||
    b.text.toLocaleLowerCase().includes(term))
  return (
    <aside className="nb-list">
      <div className="nb-list-title">
        <h2>笔记 <span>{books.length}</span></h2>
        <button type="button" className="nb-icon nb-compose" aria-label="新建笔记" title="新建笔记"
          onClick={() => { setQuery(''); onCreate() }}>
          <NotePencil size={18} /><span>新建笔记</span>
        </button>
      </div>
      <div className="nb-search">
        <MagnifyingGlass size={16} />
        <input type="search" placeholder="搜索笔记" aria-label="搜索笔记" value={query}
          onChange={e => setQuery(e.target.value)} />
      </div>
      <div className="nb-results">
        {!items.length && <p>没有找到相关笔记</p>}
        {items.map(book => (
          <button key={book.id} type="button" className="nb-item" aria-current={book.id === active}
            onClick={() => onSelect(book.id)}>
            <strong>{titleOf(book)}</strong>
            <span>{summaryOf(book)}</span>
            <time>{modified(book.updatedAt)}</time>
          </button>
        ))}
      </div>
      <button type="button" className="nb-open" onClick={onOpen}>
        <FolderOpen size={17} />打开 Markdown 文件
      </button>
    </aside>
  )
}

function decodePath(path) {
  try { return decodeURIComponent(path) } catch { return path }
}

function Picture({ src = '', alt, title, images }) {
  const [requested, setRequested] = useState(false)
  const [failed, setFailed] = useState(false)
  const local = images.get(decodePath(src))
  const caption = alt || decodePath(src) || '图片'
  const remote = /^https?:\/\//i.test(src)
  if (!local && remote && window.stickyHost) {
    return <button type="button" className="nb-remote" onClick={() => window.stickyHost.openExternal(src)}>在浏览器中查看图片 · {caption}</button>
  }
  if (!local && remote && !requested) {
    return <button type="button" className="nb-remote" onClick={() => setRequested(true)}>加载网络图片 · {caption}</button>
  }
  if (failed || (!local && !remote)) {
    return <span className="nb-missing"><ImageBroken size={16} />图片不可用 · {caption}</span>
  }
  return <img src={local || src} alt={caption} title={title} loading="lazy"
    referrerPolicy="no-referrer" onError={() => setFailed(true)} />
}

function Link({ href, children, title }) {
  if (!/^https?:\/\//i.test(href || '')) return <span title={href}>{children}</span>
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" title={title} onClick={e => {
      if (!window.stickyHost?.openExternal) return
      e.preventDefault()
      window.stickyHost.openExternal(href)
    }}>{children}</a>
  )
}

const plugins = [remarkGfm]
function Preview({ text, images }) {
  const components = useMemo(() => {
    const paths = new Map(Object.entries(images || {}).map(([path, data]) => [decodePath(path), data]))
    return {
      a: Link,
      img: props => <Picture {...props} key={props.src} images={paths} />,
      table: ({ children }) => <div className="nb-table"><table>{children}</table></div>,
    }
  }, [images])
  return (
    <article className="nb-markdown">
      {text.trim() ? <Markdown remarkPlugins={plugins} components={components} skipHtml>{text}</Markdown>
        : <p className="nb-muted">还没有正文</p>}
    </article>
  )
}

const formats = [
  { label: '标题', icon: TextH, start: '## ', line: true },
  { label: '加粗', icon: TextB, start: '**', end: '**', key: 'b' },
  { label: '斜体', icon: TextItalic, start: '*', end: '*', key: 'i' },
  { label: '删除线', icon: TextStrikethrough, start: '~~', end: '~~' },
  { label: '列表', icon: ListBullets, start: '- ', line: true },
  { label: '任务列表', icon: CheckSquare, start: '- [ ] ', line: true },
  { label: '引用', icon: Quotes, start: '> ', line: true },
  { label: '代码', icon: Code, start: '`', end: '`' },
  { label: '链接', icon: LinkSimple, start: '[', end: '](https://)' },
]

function Writer({ book, onEdit, onRemove, isNew, onBack, onCreate }) {
  const [preview, setPreview] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const title = useRef(null)
  const body = useRef(null)
  const pendingSelection = useRef(null)
  const previousField = useRef(null)
  useLayoutEffect(() => {
    if (isNew) title.current.focus()
  }, [book.id])
  useLayoutEffect(() => {
    if (!preview && previousField.current) previousField.current.focus()
  }, [preview])
  useLayoutEffect(() => {
    if (!pendingSelection.current) return
    body.current.focus()
    body.current.setSelectionRange(...pendingSelection.current)
    pendingSelection.current = null
  }, [book.text])

  function format({ start, end = '', line }) {
    const input = body.current
    const { selectionStart: left, selectionEnd: right, value } = input
    const from = line ? value.slice(0, left).lastIndexOf('\n') + 1 : left
    const raw = value.slice(from, right)
    const content = line ? raw.replace(/\n(?!$)/g, '\n' + start) : raw
    pendingSelection.current = [from + start.length, from + start.length + content.length]
    onEdit({ text: value.slice(0, from) + start + content + end + value.slice(right) })
  }

  function onKey(e) {
    if (e.nativeEvent.isComposing || !(e.ctrlKey || e.metaKey)) return
    const target = formats.find(f => f.key === e.key.toLowerCase())
    if (target) {
      e.preventDefault()
      format(target)
    }
  }

  return (
    <div className="nb-writer">
      <div className="nb-topbar">
        <button type="button" className="nb-list-back" onClick={onBack} aria-label="返回笔记列表">
          <ArrowLeft size={16} />列表
        </button>
        <div className="nb-toggle">
          <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
            <PencilSimple size={15} />编辑
          </button>
          <button type="button" aria-pressed={preview} onClick={() => setPreview(true)}>
            <Eye size={16} />预览
          </button>
        </div>
        <div className="nb-formats" hidden={preview} aria-label="Markdown 格式">
          {formats.map(item => (
            <NotebookButton key={item.label} label={item.label} icon={item.icon}
              onMouseDown={e => e.preventDefault()} onClick={() => format(item)} />
          ))}
        </div>
        <NotebookButton label="新建笔记" className="nb-icon nb-quick-create" icon={NotePencil} onClick={onCreate} />
        <NotebookButton label="删除笔记" icon={Trash} onClick={() => setConfirm(true)} />
      </div>
      {confirm && (
        <div className="nb-question" role="alert">
          <span>删除这篇笔记？</span>
          <button className="soft" type="button" onClick={() => setConfirm(false)}>取消</button>
          <button className="nb-delete" type="button" onClick={onRemove}>确认删除</button>
        </div>
      )}
      <div className="nb-edit" hidden={preview}>
        <input ref={title} aria-label="笔记标题" placeholder="标题" value={book.title}
          onFocus={e => { previousField.current = e.target }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) body.current.focus()
          }}
          onChange={e => onEdit({ title: e.target.value })} />
        <textarea ref={body} aria-label="笔记正文" value={book.text}
          onFocus={e => { previousField.current = e.target }}
          placeholder="开始书写，支持 Markdown 排版…" spellCheck={false}
          onKeyDown={onKey} onChange={e => onEdit({ text: e.target.value })} />
      </div>
      {preview && (
        <div className="nb-read">
          {book.title.trim() && <h1 className="nb-paper-title">{book.title}</h1>}
          <Preview text={book.text} images={book.images} />
        </div>
      )}
      <footer>
        <span>编辑于 {modified(book.updatedAt, true)}</span><span>{book.text.length} 个字符</span>
      </footer>
    </div>
  )
}

function FileReaderView({ file, onBack, onCopy }) {
  return (
    <div className="nb-file">
      <div className="nb-topbar">
        <NotebookButton label="返回笔记" icon={ArrowLeft} onClick={onBack} />
        <strong title={file.name}>{file.name}</strong>
        <span>只读</span>
        <button type="button" className="primary" onClick={onCopy}><NotePencil size={16} />另存为笔记</button>
      </div>
      <div className="nb-read">
        <Preview text={file.text} images={file.images} />
      </div>
    </div>
  )
}

export default function Notebook({ books = [], onChange }) {
  const [selection, setSelection] = useState(null)
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const picker = useRef(null)
  const created = useRef(null)
  const sorted = useMemo(() => [...books].sort((a, b) => b.updatedAt - a.updatedAt), [books])
  const current = books.find(b => b.id === selection) || sorted[0]

  function create(copy) {
    const book = {
      id: crypto.randomUUID(), title: copy ? copy.name.replace(/\.(md|markdown)$/i, '') : '',
      text: copy?.text || '', updatedAt: Date.now(), images: copy?.images,
    }
    created.current = book.id
    onChange([book, ...books])
    setSelection(book.id)
    setFile(null)
    setError('')
  }

  function edit(patch) {
    const next = { ...current, ...patch, updatedAt: Date.now() }
    onChange([next, ...books.filter(b => b.id !== current.id)])
  }

  function remove() {
    onChange(books.filter(b => b.id !== current.id))
    setSelection(null)
  }

  async function openFile() {
    setError('')
    if (!window.stickyHost?.openMarkdown) {
      picker.current.click()
      return
    }
    try {
      const source = await window.stickyHost.openMarkdown()
      if (source) setFile(source)
    } catch {
      setError('无法打开文件，请检查文件权限、格式和大小。')
    }
  }

  async function readBrowserFile(e) {
    const source = e.target.files[0]
    e.target.value = ''
    if (!source) return
    try {
      setFile({ name: source.name, text: await source.text() })
    } catch {
      setError('无法读取这个文件，请重新选择。')
    }
  }

  return (
    <section className="sn-notebook" aria-label="笔记">
      <input type="file" hidden ref={picker} accept=".md,.markdown" onChange={readBrowserFile} />
      <div className="nb-layout" hidden={Boolean(file)} data-writing={Boolean(selection)}>
        {current ? (
          <>
            <NotebookList books={sorted} active={current.id} onSelect={setSelection}
              onCreate={() => create()} onOpen={openFile} />
            <Writer key={current.id} book={current} onEdit={edit} onRemove={remove}
              onBack={() => setSelection(null)} onCreate={() => create()}
              isNew={created.current === current.id} />
          </>
        ) : <Welcome onCreate={() => create()} onOpen={openFile} />}
      </div>
      {file && <FileReaderView file={file} onBack={() => setFile(null)} onCopy={() => create(file)} />}
      {error && (
        <div className="nb-error" role="alert">
          {error}<NotebookButton label="关闭" icon={X} onClick={() => setError('')} />
        </div>
      )}
    </section>
  )
}

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight } from '@phosphor-icons/react'
import { Sticker } from './Doodles'
import { host } from './Paper'
import { updateHighlights } from './updateNotes'
import './updates.css'

const messages = {
  unsupported: ['当前版本不支持更新', '预览版和便携版不会联网检查。安装正式版后即可收到提醒。'],
  macDownload: ['发现新版本', '下载 Apple 芯片版后，退出 StickyNote Studio，将新版拖入「应用程序」文件夹并替换旧版。', '前往下载'],
  checking: ['正在检查更新', '正在连接 GitHub Releases…'],
  latest: ['已是最新版本', '有新版本时，会在这里提醒你。'],
  available: ['发现新版本', '下载完成后将自动保存并重启。便签、笔记和设置都会保留。', '立即更新'],
  ready: ['更新已下载', '重启后即可使用新版本，便签和设置都会保留。', '重启更新'],
  downloading: ['正在下载更新', '想继续写便签？可先在后台下载，稍后从「检查更新」里安装。'],
  installing: ['正在安装更新', '正在保存便签，即将重启。'],
  'save-error': ['更新已暂停', '便签还没保存好，请稍后重试。若仍然失败，请检查磁盘空间和写入权限。', '重试保存'],
  error: ['暂时无法更新', '仍可继续使用当前版本。请检查网络，或稍后再试。', '重新检查'],
  draft: ['先保存正在编辑的内容', '保存或取消编辑后，再从「检查更新」中继续。']
}

function Prompt({ state }) {
  const dialog = useRef(null)
  useLayoutEffect(() => {
    const el = dialog.current
    el.showModal()
    return () => el.close()
  }, [])
  const { phase, current, version, progress } = state
  const blocked = !state.manualDownload && ['available', 'ready', 'save-error'].includes(phase) &&
    document.querySelector('.sp-editor[open], .preferences[data-changed="true"]')
  const [title, text, action] = messages[blocked ? 'draft' : state.manualDownload && phase === 'available' ? 'macDownload' : phase]
  const items = !blocked && (phase === 'available' || phase === 'ready') ? updateHighlights(state.notes) : []
  const summary = items.length > 0
  const hint = summary && phase === 'available'
    ? (state.manualDownload ? '下载后退出应用，将新版拖入「应用程序」并替换旧版。' : '自动保存便签和设置，更新后重启。')
    : text
  const dismiss = () => host.update('dismiss')
  return <dialog ref={dialog} className="update-dialog" aria-labelledby="update-title"
    aria-describedby={summary ? 'update-notes update-info' : 'update-info'}
    onCancel={e => { e.preventDefault(); dismiss() }}>
    <header>
      <div className="update-sticker" aria-hidden><Sticker type="cat"/></div>
      <div aria-live="polite">
        <h2 id="update-title">{title}</h2>
        <div className="update-version">v{current}
          {version && <><ArrowRight size={14}/><strong>v{version}</strong></>}
        </div>
      </div>
    </header>
    {summary && <ul id="update-notes" aria-label="本次更新">
      {items.map((item, index) => <li key={index}>{item}</li>)}
    </ul>}
    <p id="update-info">{hint}</p>
    {phase === 'downloading' && <div className="update-progress">
      <progress aria-label="下载进度" value={progress} max={100}/>{progress}%
    </div>}
    {phase !== 'installing' && <div className="update-actions">
      <button className="soft" onClick={dismiss}>
        {blocked ? '返回编辑' : phase === 'downloading' ? '稍后安装' : action ? '稍后再说' : '关闭'}
      </button>
      {action && <button className="primary" onClick={() => host.update(phase === 'error' ? 'check' : 'install')}>
        {action}
      </button>}
    </div>}
  </dialog>
}

export default function UpdateDialog() {
  const [state, setState] = useState(null)
  useEffect(() => {
    const off = host.subscribe(event => {
      if (event.type === 'update-status') setState(event.data)
    })
    host.update('status').then(initial => setState(active => active || initial))
    return off
  }, [])
  return state?.visible ? <Prompt state={state}/> : null
}

import {invoke, isTauri} from '@tauri-apps/api/core'
import {getCurrentWebviewWindow} from '@tauri-apps/api/webviewWindow'

// Serialize editor actions within a window. A slow save must never overwrite a
// newer one, and a drag must always finish after its last move.
export async function connectDesktop() {
  if (!isTauri()) return
  const listeners = new Set()
  const queued = []
  let sequence = Promise.resolve()
  const call = (method, input = null) => invoke('desktop', {method,input})
  // Match Rust's WebviewWindow target. A global listener also receives other
  // windows' snapshots, e.g. a bookmark group splitting during a drag.
  await getCurrentWebviewWindow().listen('sticky', ({payload}) => {
    if (payload.type === 'drain') {
      // Wait for pending edits even if a large image is still being saved.
      sequence.then(() => call('drained',payload.token))
      return
    }
    if (!listeners.size) queued.push(payload)
    else listeners.forEach(listener => listener(payload))
  })
  const {role,id,platform} = await call('identity')
  const ordered = method => input => {
    const task = sequence.then(() => call(method,input))
    sequence = task.catch(error => console.error('桌面操作失败',method,error))
    return task
  }
  const bridge = {
    role, id, platform,
    subscribe(fn) {
      listeners.add(fn)
      // React mounts nested subscriptions (including the update dialog)
      // before the main editor. Deliver startup events to the whole tree.
      queueMicrotask(() => {
        if (listeners.size) for (const message of queued.splice(0)) {
          listeners.forEach(listener => listener(message))
        }
      })
      return () => listeners.delete(fn)
    }
  }
  for (const method of ['load','layout','save','gesture','bookmark','popover','window','send','remind']) {
    bridge[method] = ordered(method)
  }
  for (const method of ['pickImage','openMarkdown','importLegacy','openExternal','update','autostart']) {
    bridge[method] = input => call(method,input)
  }
  if (role === 'main') document.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return
    const bar = event.target.closest('.panel-bar,.mode-panel .pop-title,.pref-head')
    if (!bar || event.target.closest('button,input,select,textarea,a,[contenteditable]')) return
    event.preventDefault()
    const send = (action,p) => bridge.gesture({action,x:p.screenX,y:p.screenY})
    const move = p => send('change',p)
    const end = p => {
      if (p.pointerId !== event.pointerId) return
      bar.removeEventListener('pointermove',move)
      for (const type of ['pointerup','pointercancel','lostpointercapture']) bar.removeEventListener(type,end)
      send(p.type === 'pointerup' ? 'end' : 'cancel',p)
    }
    bar.setPointerCapture(event.pointerId)
    send('move',event)
    bar.addEventListener('pointermove',move)
    for (const type of ['pointerup','pointercancel','lostpointercapture']) bar.addEventListener(type,end)
  })
  window.stickyHost = bridge
  return bridge
}

const { contextBridge, ipcRenderer } = require('electron')

const argument = key => decodeURIComponent(process.argv.find(v => v.startsWith(key))?.slice(key.length) || '')
const invoke = method => value => ipcRenderer.invoke('sticky:' + method, value)
const role = argument('--sticky-role=')

// On Windows, transparent windows may lack a native resize border even after
// setResizable(true). Keep the grip outside the React root and gate it again
// in the main process before applying the requested bounds.
if (role === 'main' || role === 'note') {
  let grip
  ipcRenderer.on('sticky:resize-handle', (_, enabled) => {
    if (!enabled) {
      grip?.remove()
      grip = null
      return
    }
    if (grip) return
    grip = document.createElement('div')
    grip.title = '拖动调整大小'
    grip.style.cssText = 'position:fixed;bottom:4px;right:4px;width:16px;height:16px;cursor:nwse-resize;-webkit-app-region:no-drag;z-index:2147483647;clip-path:polygon(100% 0,100% 100%,0 100%);background:repeating-linear-gradient(135deg,transparent 0 3px,#26413777 3px 4px)'
    grip.onpointerdown = event => {
      if (event.button !== 0) return
      event.preventDefault()
      const x = event.screenX - window.innerWidth
      const y = event.screenY - window.innerHeight
      grip.setPointerCapture(event.pointerId)
      grip.onpointermove = e => ipcRenderer.send('sticky:resize', { width: e.screenX - x, height: e.screenY - y })
      grip.onlostpointercapture = () => { if (grip) grip.onpointermove = null }
    }
    document.body.appendChild(grip)
  })
}

if (role === 'edge') {
  // Button clicks shouldn't keep the whole drawer open after the pointer leaves.
  document.addEventListener('focusin', event => {
    const node = event.target
    const editing = node.isContentEditable || node.matches('input:not([type=button]):not([type=checkbox]),textarea,select')
    ipcRenderer.send('sticky:editing', editing)
  })
  document.addEventListener('focusout', () => ipcRenderer.send('sticky:editing', false))
}

contextBridge.exposeInMainWorld('stickyHost', {
  role,
  id: argument('--sticky-id='),
  load: invoke('load'),
  save: invoke('save'),
  update: invoke('update'),
  layout: invoke('layout'),
  window: invoke('window'),
  remind: invoke('remind'),
  openMarkdown: invoke('openMarkdown'),
  importLegacy: invoke('importLegacy'),
  pickImage: invoke('pickImage'),
  openExternal: invoke('openExternal'),
  send: invoke('send'),
  subscribe(listener) {
    const forward = (_, message) => listener(message)
    ipcRenderer.on('sticky:event', forward)
    return () => ipcRenderer.removeListener('sticky:event', forward)
  }
})

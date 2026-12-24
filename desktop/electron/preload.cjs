const { contextBridge, ipcRenderer } = require('electron')

const argument = key => decodeURIComponent(process.argv.find(v => v.startsWith(key))?.slice(key.length) || '')
const invoke = method => value => ipcRenderer.invoke('sticky:' + method, value)
const role = argument('--sticky-role=')

contextBridge.exposeInMainWorld('stickyHost', {
  role,
  platform: process.platform,
  id: argument('--sticky-id='),
  load: invoke('load'),
  save: invoke('save'),
  update: invoke('update'),
  layout: invoke('layout'),
  gesture: invoke('gesture'),
  popover: invoke('popover'),
  bookmark: invoke('bookmark'),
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

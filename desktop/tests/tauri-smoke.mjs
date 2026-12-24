// Exercise the actual debug WebViews without touching a user's notes, tray,
// shortcuts, clipboard or release channel. Only this Vite server injects the test.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtemp, readFile, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join, resolve} from 'node:path'
import {createServer} from 'vite'

async function exercise() {
  const report = (step, detail) => fetch('/__native_result', {
    method:'POST', body: JSON.stringify({step,detail})
  })
  const wait = async (fn, label) => {
    const until = Date.now() + 90000
    do {
      const result = await fn()
      if (result) return result
      await new Promise(resolve => setTimeout(resolve,100))
    } while (Date.now() < until)
    throw Error('Timeout: ' + label)
  }
  const el = selector => wait(() => document.querySelector(selector), selector)
  const click = async selector => (await el(selector)).click()
  const check = (value,label) => { if (!value) throw Error(label) }
  window.addEventListener('error', e => report('error',e.message))
  try {
    const host = await wait(() => window.stickyHost,'native bridge')
    const {role} = host
    await report('connected',role)
    if (role === 'main') {
      await el('.mode-mini .mini-window')
      const state = await wait(async () => (await host.load())?.front && host.load(),'initial snapshot')
      check(state.notes.length === 1 && !state.notes[0].text,'fresh isolated profile')
      check((await document.fonts.load('20px '+state.settings.font)).length,'handwriting font')
      await host.gesture({action:'resize',x:100,y:200})
      await host.gesture({action:'end',x:140,y:250})
      const popover = await host.popover(50)
      check(popover.height === 374,'resized native window')
      await host.popover(0)
      document.querySelector('.mini-date').click()
      await el('.mode-panel .panel-bar')
      document.querySelector('.mini-back').click()
      await el('.mode-mini .mini-window')
      await click('[aria-label="设置"]')
      await click('.pref-character')
      await click('.character-options [aria-label="圣诞老人"]')
      await click('.pref-save')
      await wait(async () => (await host.load()).settings.character === 'santa','save reminder character')
      await el('.mini-window .snow-toggle[aria-pressed="false"]')
      await report('editor')
      document.querySelector('.mini-top [aria-label="新建便签"]').click()
      const child = await wait(async () => (await host.load()).notes.find(n => n.title==='restored'),'bookmark restore')
      check(child.desktop && !child.hidden && child.snow,'independent child with snow')
      const opened = new Promise(resolve => host.subscribe(event => {
        if (event.type === 'focus-item' && event.id === child.id) resolve()
      }))
      await host.remind([{id:child.id, kind:'event', title:'test', time:'12:00'}])
      await report('main')
      await opened
      await host.window('quit')
    } else if (role === 'note') {
      await el('.mini-window')
      const {note} = await host.load()
      const title = note.title === 'saved' ? 'restored' : 'saved'
      if (title === 'saved') {
        const snow = await el('.snow-toggle[aria-pressed="false"]')
        snow.click()
        await wait(async () => (await host.load()).note.snow,'child snow saved')
        for (const name of ['圣诞老人','圣诞围巾']) {
          await click('.tools [aria-label="贴纸"]')
          await click('.sticker-groups [data-group="christmas"]')
          await click(`.choose-sticker [aria-label="${name}"]`)
          await click('.sticker-edit [aria-label="完成"]')
        }
        const scarf = await el('.decal[data-type="santa-scarf"]')
        scarf.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true, cancelable:true, clientX:innerWidth-5, clientY:innerHeight-5}))
        const menu = await el('[role="menu"][aria-label="贴纸层级"]')
        const rect = menu.getBoundingClientRect()
        check(rect.right <= innerWidth && rect.bottom <= innerHeight,'layer menu fits')
        Array.from(menu.children).find(btn => btn.textContent==='置于底层').click()
        await wait(async () => (await host.load()).note.stickers[0]?.type==='santa-scarf','save layer order')
      }
      check(document.querySelector('.decal').dataset.type==='santa-scarf','scarf remains behind Santa')
      await el('.snow-cap')
      await el('.decal[data-type="santa"] .sticker-snow path[d^="M"]')
      const source = crypto.randomUUID()
      await host.send({type:'patch-note',id:note.id,patch:{title},source,seq:1})
      await wait(async () => (await host.load()).acks?.[note.id]?.[source]===1,'child edit acknowledgement')
      if (title === 'saved') {
        await report('child',screen.availWidth)
        await host.gesture({action:'move',x:100,y:100})
        await host.gesture({action:'end',x:screen.availWidth-1,y:100})
        await report('docked')
      } else {
        await report('restored')
      }
    } else if (role === 'bookmarks') {
      check(host.id === 'right','right bookmark')
      const button = await el('.bookmarks-root .bookmark-tab')
      check(button.textContent.includes('saved'),'bookmark preview')
      await host.bookmark({expand:true})
      await report('bookmark')
      button.click()
    } else if (role === 'reminder') {
      await el('.doodle-reminder[data-character="santa"] .santa-scene')
      await report('reminder')
      const {due} = await host.load()
      await host.send({type:'focus-item',kind:'event',id:due[0].id})
    }
  } catch (error) { await report('error',String(error)) }
}

const profile = await mkdtemp(join(tmpdir(),'sticky-tauri-'))
const expected = new Set(['editor','child','bookmark','restored','main','reminder'])
let child, timer, server
try {
  const finished = new Promise((resolve,reject) => {
    timer = setTimeout(() => reject(Error('Missing ' + [...expected].join(', '))),180000)
    const plugin = {
      name: 'native-smoke',
      transformIndexHtml: {order:'post',handler() {
        return [{tag:'script',children:'('+exercise.toString()+')()',injectTo:'body'}]
      }},
      configureServer(vite) {
        vite.middlewares.use('/__native_result',async (req,res) => {
          let body = ''
          for await (const chunk of req) body += chunk
          res.end()
          const {step,detail} = JSON.parse(body)
          console.log(new Date().toLocaleTimeString(),step,detail??'')
          if (step === 'error') return reject(Error(detail))
          expected.delete(step)
          if (!expected.size) resolve()
        })
      }
    }
    start(plugin).catch(reject)
    async function start(plugin) {
      server = await createServer({server:{host:'127.0.0.1',port:5188,strictPort:true,hmr:false},plugins:[plugin]})
      await server.listen()
      const binary = process.platform === 'win32' ? 'sticky-note-studio.exe' : 'sticky-note-studio'
      child = spawn(resolveBinary(binary),[],{
        env:{...process.env,STICKY_USER_DATA:profile,STICKY_TEST:'1',
          WEBVIEW2_USER_DATA_FOLDER:join(profile,'webview')},stdio:'inherit',windowsHide:true
      })
      child.on('error',reject)
      child.on('exit',code => reject(Error('Native process exited: '+code)))
    }
  })
  await finished
  clearTimeout(timer)
  if (child.exitCode === null) await new Promise((resolve,reject) => {
    timer = setTimeout(() => reject(Error('Quit did not flush and exit')),20000)
    child.once('exit',resolve)
  })
  assert.equal(child.exitCode,0)
  const read = async name => JSON.parse(await readFile(join(profile,name),'utf8'))
  const state = await read('studio.json')
  const positions = await read('windows.json')
  assert.equal(state.notes.length,2)
  assert.equal(state.acks,undefined)
  const [main,other] = state.notes.map(n => positions[n.id])
  assert.equal(main.height,374)
  assert.ok(main.x !== other.x || main.y !== other.y)
  assert.equal(state.notes[1].title,'restored')
  assert.equal(state.notes[0].snow,false)
  assert.equal(state.notes[1].snow,true)
  assert.deepEqual(state.notes[1].stickers.map(s => s.type),['santa-scarf','santa'])
  assert.equal(state.settings.character,'santa')
  console.log('Tauri desktop smoke passed')
} finally {
  clearTimeout(timer)
  if (child?.pid && child.exitCode === null) {
    const exited = new Promise(resolve => child.once('exit',resolve))
    child.kill()
    await exited
  }
  await server?.close()
  await rm(profile,{recursive:true,force:true,maxRetries:3})
}
function resolveBinary(name) {
  return resolve(process.env.CARGO_TARGET_DIR || 'src-tauri/target','debug',name)
}

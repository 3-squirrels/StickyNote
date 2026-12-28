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
  window.addEventListener('error', e => report('error',e.error?.stack || e.message))
  try {
    if (location.pathname.endsWith('/tray.html')) {
      const menu = await el('.tray-menu')
      check(menu.querySelectorAll('button').length===7,'tray actions')
      check(!menu.querySelector('kbd'),'unavailable shortcut stays hidden')
      check(menu.scrollHeight===menu.clientHeight,'tray fits the native viewport')
      await window.__TAURI_INTERNALS__.invoke('desktop',{method:'tray',input:'dismiss'})
      await report('tray')
      return
    }
    const host = await wait(() => window.stickyHost,'native bridge')
    const {role} = host
    await report('connected',role)
    if (role === 'main') {
      await el('.mode-mini .mini-window')
      const state = await wait(async () => (await host.load())?.front && host.load(),'initial snapshot')
      check(state.notes.length === 1 && !state.notes[0].text,'fresh isolated profile')
      check(state.settings.leftTabs === true,'left tabs default enabled')
      const firstTab = await el('.note-tabs .note-tab[aria-current="true"]')
      firstTab.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
      const tabMenu = await el('.tab-menu')
      tabMenu.querySelector('[aria-label="薄荷"]').click()
      await wait(async () => (await host.load()).notes[0].tabColor === 'mint','save left tab color')
      check(firstTab.dataset.color === 'mint','left tab reflects chosen color')
      // Creating a note in tabbed mode switches pages in place without spawning a child window or moving the window.
      const beforeAdd = {x:screenX,y:screenY,w:innerWidth,h:innerHeight}
      await click('.note-tabs .note-tab-add')
      await wait(async () => {
        const s = await host.load()
        return s.notes.length === 2 && s.front === s.notes[1].id && s.notes[0].archived && !s.notes[1].desktop
      },'in-place new tab from left rail')
      check(document.querySelectorAll('.note-tabs .note-tab').length === 2,'two tabs after in-place add')
      check(Math.abs(screenX-beforeAdd.x)<=1 && Math.abs(screenY-beforeAdd.y)<=1 &&
        Math.abs(innerWidth-beforeAdd.w)<=1 && Math.abs(innerHeight-beforeAdd.h)<=1,'in-place add keeps window bounds')
      document.querySelectorAll('.note-tabs .note-tab')[0].click()
      await wait(async () => {
        const s = await host.load()
        return s.front === s.notes[0].id && !s.notes[0].archived && s.notes[1].archived
      },'switch back to first tab in place')
      const tempTab = document.querySelectorAll('.note-tabs .note-tab')[1]
      tempTab.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
      const removeMenu = await el('.tab-menu')
      removeMenu.querySelector('.tab-menu-action.danger').click()
      await wait(async () => (await host.load()).notes[1]?.deleted === true,'delete temporary tab')
      check(document.querySelectorAll('.note-tabs .note-tab').length === 1,'deleted tab removed from rail')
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
      const toolbarPanelFits = picker => {
        const bar = document.querySelector('.mini-window .tools').getBoundingClientRect()
        const panel = picker.getBoundingClientRect()
        return innerHeight>popover.height+1 && panel.top>=bar.bottom && panel.bottom<=innerHeight && picker.scrollHeight<=picker.clientHeight
          && Math.abs(panel.left+panel.width/2-bar.left-bar.width/2)<1
      }
      for (const [name,type] of [['样式','style'],['字体和字号','font']]) {
        await click(`.tools [aria-label="${name}"]`)
        const picker = await el(`.paper-pop[data-popup="${type}"]`)
        await wait(() => toolbarPanelFits(picker),name+' below toolbar')
        if (type==='font') {
          const height = innerHeight
          await click('.note-font-trigger')
          const list = await el('.note-font-menu')
          await wait(() => toolbarPanelFits(picker) && list.getBoundingClientRect().bottom<=innerHeight
            && list.getBoundingClientRect().top>=picker.getBoundingClientRect().top,'font list below toolbar')
          list.querySelector('[role="option"]').click()
          await wait(() => Math.abs(innerHeight-height)<=1 && toolbarPanelFits(picker),'collapse font list')
        }
        picker.querySelector('[aria-label="关闭"]').click()
        await wait(() => Math.abs(innerHeight-popover.height)<=1,'restore native height after '+name)
      }
      await click('[aria-label="打开菜单"]')
      const menu = await el('.mini-menu')
      await wait(() => {
        const paper = document.querySelector('.mini-window .sheet').getBoundingClientRect()
        const rect = menu.getBoundingClientRect()
        return (rect.left>=paper.right || rect.right<=paper.left) && rect.left>=0 && rect.right<=innerWidth
      },'menu outside paper')
      await click('.mini-menu [aria-label="设置"]')
      const prefDialog = await el('.pref-dialog')
      const autoStart = await el('.preferences [role="switch"][aria-label="开机自动启动"]:not(:disabled)')
      check(autoStart.getAttribute('aria-checked') === 'true','auto-start defaults to enabled')
      await wait(() => prefDialog.scrollHeight <= prefDialog.clientHeight + 1,'settings dialog fits without scrolling')
      for (const [name,scene] of [['比奇堡家族','.bikini-scene'],['月光引航','.moon-scene']]) {
        await click('.pref-character')
        await click(`.character-options [aria-label="${name}"]`)
        await click('[aria-label="预览提醒"]')
        const art = await el('.doodle-reminder '+scene)
        check(art.getBoundingClientRect().height>0,'reminder visible: '+name)
        await click('.doodle-reminder [aria-label="关闭提醒"]')
        await wait(() => !document.querySelector('.doodle-reminder'),'close '+name)
      }
      await click('.pref-character')
      await click('.character-options [aria-label="圣诞老人"]')
      autoStart.click()
      await wait(() => autoStart.getAttribute('aria-checked') === 'false','toggle auto-start off')
      await click('.pref-save')
      await wait(async () => (await host.load()).settings.character === 'santa','save reminder character')
      check(await host.autostart('status') === false,'save auto-start disabled')
      await click('[aria-label="打开菜单"]')
      await click('.mini-menu [aria-label="设置"]')
      const autoStartReopened = await el('.preferences [role="switch"][aria-label="开机自动启动"]:not(:disabled)')
      check(autoStartReopened.getAttribute('aria-checked') === 'false','reopened auto-start stays disabled')
      const leftTabsToggle = await el('.preferences [role="switch"][aria-label="左侧索引标签"]')
      check(leftTabsToggle.getAttribute('aria-checked') === 'true','left tabs toggle defaults to on')
      autoStartReopened.click()
      await wait(() => autoStartReopened.getAttribute('aria-checked') === 'true','toggle auto-start on before cancel')
      await click('.pref-foot button:first-child')
      await wait(() => !document.querySelector('.preferences'),'close settings after cancel')
      check(await host.autostart('status') === false,'cancel keeps auto-start disabled')
      // Toggle left tabs off to exercise independent multi-window child mode.
      await click('[aria-label="打开菜单"]')
      await click('.mini-menu [aria-label="设置"]')
      const toggleOff = await el('.preferences [role="switch"][aria-label="左侧索引标签"]')
      toggleOff.click()
      await wait(() => toggleOff.getAttribute('aria-checked') === 'false','toggle left tabs off')
      await click('.pref-save')
      await wait(() => !document.querySelector('.note-tabs'),'left tabs hidden when disabled')
      await el('.mini-window .snow-toggle[aria-pressed="false"]')
      await report('editor')
      const opened = new Promise(resolve => host.subscribe(event => {
        if (event.type === 'focus-item' && event.kind === 'event' && event.id === state.front) resolve()
      }))
      await host.remind([{id:state.front, kind:'event', title:'test', time:'12:00'}])
      await opened
      await click('.mode-panel .mini-back')
      await el('.mode-mini .mini-window')
      document.querySelector('.mini-top [aria-label="新建便签"]').click()
      // The child writes this title only after opening the real line reminder.
      const child = await wait(async () => (await host.load()).notes.find(n => n.title==='restored'),'focus restored line')
      check(child.desktop && !child.hidden && child.snow,'independent child with snow')
      check(child.lineReminders[1].sent,'line reminder delivered')
      // Add three temporary tabs only to this isolated native profile. The
      // editor will replace the fixture when the moved tab asks to reopen.
      const saved = await host.load()
      const tabs = ['upper','middle','lower'].map(id => ({
        ...saved.notes[0],id,hidden:'right',title:id
      }))
      const reopened = new Promise(resolve => host.subscribe(event => {
        if (event.type==='restore-note' && event.id==='middle') resolve()
      }))
      check(await host.save({...saved,notes:[...saved.notes,...tabs]}),'three adjacent tabs')
      await reopened
      await host.save(saved)
      // Re-enable left tabs and verify the independent child collapses cleanly into the single tabbed window.
      await click('[aria-label="打开菜单"]')
      await click('.mini-menu [aria-label="设置"]')
      const toggleOn = await el('.preferences [role="switch"][aria-label="左侧索引标签"]')
      toggleOn.click()
      await wait(() => toggleOn.getAttribute('aria-checked') === 'true','toggle left tabs on')
      await click('.pref-save')
      await wait(() => document.querySelectorAll('.note-tabs .note-tab').length === 2,'left tabs restored with two active notes')
      await wait(async () => {
        const s = await host.load()
        const restoredNote = s.notes.find(n => n.title === 'restored')
        return s.settings.leftTabs === true && restoredNote && !restoredNote.desktop && restoredNote.archived
      },'re-enabling left tabs collapses child into tab')
      // Top-docked in tabbed mode: clicking "+" and switching tabs reuses the top-docked frame in place.
      const topSwitched = new Promise(resolve => host.subscribe(event => {
        if (event.type === 'patch-note' && event.patch?.title === 'top-switched') resolve()
      }))
      await click('.mini-top [data-dock="top"]')
      await wait(async () => (await host.load()).notes[0].hidden === 'top','dock first note to top in tabbed mode')
      await host.window({focusNote: state.notes[0].id})
      await topSwitched
      await wait(async () => (await host.load()).front === state.notes[0].id && !(await host.load()).notes[0].hidden,'undock after top tabbed switch')
      await report('main')
      await host.window('quit')
    } else if (role === 'note') {
      const initial = await host.load()
      if (initial.settings?.leftTabs !== false && initial.note?.hidden === 'top') {
        await el('.mini-window .note-tabs .note-tab[aria-current="true"]')
        const firstId = initial.note.id
        const beforeTop = {x:screenX,y:screenY,w:innerWidth,h:innerHeight}
        document.querySelectorAll('.note-tabs .note-tab')[1].click()
        await wait(async () => (await host.load()).note.title === 'restored','top-docked in-place switch to second tab')
        check(Math.abs(screenX-beforeTop.x)<=1 && Math.abs(screenY-beforeTop.y)<=1 &&
          Math.abs(innerWidth-beforeTop.w)<=1 && Math.abs(innerHeight-beforeTop.h)<=1,'top-docked tab switch keeps exact bounds')
        await click('.note-tabs .note-tab-add')
        await wait(async () => {
          const cur = (await host.load()).note
          return cur.id !== firstId && cur.title === '' && cur.hidden === 'top'
        },'top-docked in-place add keeps top-docked frame')
        check(Math.abs(screenX-beforeTop.x)<=1 && Math.abs(screenY-beforeTop.y)<=1 &&
          Math.abs(innerWidth-beforeTop.w)<=1 && Math.abs(innerHeight-beforeTop.h)<=1,'top-docked add keeps exact bounds')
        const addedTab = document.querySelectorAll('.note-tabs .note-tab')[2]
        addedTab.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))
        const rm = await el('.tab-menu')
        rm.querySelector('.tab-menu-action.danger').click()
        await wait(async () => (await host.load()).note.title === 'restored','deleting active top-docked tab falls back to neighbor')
        document.querySelectorAll('.note-tabs .note-tab')[0].click()
        await wait(async () => (await host.load()).note.id === firstId,'switch top-docked frame back to first tab')
        await host.send({type:'patch-note',id:firstId,patch:{title:'top-switched',hidden:null},source:'top-test',seq:1})
        return
      }
      await el('.mini-window')
      const {note} = initial
      const source = crypto.randomUUID()
      let seq = 0
      async function edit(patch) {
        await host.send({type:'patch-note',id:note.id,patch,source,seq:++seq})
        await wait(async () => (await host.load()).acks?.[note.id]?.[source]===seq,'child edit acknowledgement')
      }
      const restored = note.title === 'saved'
      if (!restored) {
        const snow = await el('.snow-toggle[aria-pressed="false"]')
        snow.click()
        await wait(async () => (await host.load()).note.snow,'child snow saved')
        const noteHeight = innerHeight
        const noteWidth = innerWidth
        const sheet = await el('.mini-window .sheet')
        for (const name of ['圣诞老人','圣诞围巾']) {
          const atBottom = name==='圣诞围巾'
          if (atBottom) {
            await host.gesture({action:'move',x:100,y:100})
            await host.gesture({action:'end',x:100,y:screen.availHeight})
            await wait(() => Math.abs(screenY+innerHeight-screen.availTop-screen.availHeight)<=2,'bottom edge')
          }
          const original = sheet.getBoundingClientRect()
          const x = screenX + original.left
          const y = screenY + original.top
          // Catch even brief reflows during the asynchronous WebView resize.
          let jumped = false
          const sample = () => {
            const r = sheet.getBoundingClientRect()
            if (Math.abs(r.height-original.height)>1 || Math.abs(r.width-original.width)>1 ||
              Math.abs(screenX+r.left-x)>1 || Math.abs(screenY+r.top-y)>1) jumped = true
          }
          const observer = new ResizeObserver(sample)
          observer.observe(sheet)
          // A resize event registered here precedes the picker's own handler.
          // Sample the resulting layout before paint, after both have run.
          observer.observe(document.documentElement)
          if (atBottom) {
            await click('.mini-top [aria-label="打开菜单"]')
            await wait(() => document.querySelector('.mini-menu')?.style.visibility==='visible','open side menu')
            sample()
            // Hidden test windows may skip a paint between clearing styles and resizing.
            const closing = new MutationObserver(() => {
              const r = sheet.getBoundingClientRect()
              if (Math.abs(r.width-original.width)>1 || Math.abs(r.height-original.height)>1) jumped = true
            })
            closing.observe(sheet.closest('.mini-window'),{attributeFilter:['style']})
            window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))
            await wait(() => !document.querySelector('.mini-menu') && Math.abs(innerHeight-noteHeight)<=1 &&
              Math.abs(innerWidth-noteWidth)<=1,'restore native menu window')
            closing.disconnect()
            sample()
            check(!jumped,'side menu moved or resized the paper')
          }
          await click('.tools [aria-label="贴纸"]')
          const picker = await el('.paper-pop[data-popup="stickers"]')
          await wait(() => {
            const paper = sheet.getBoundingClientRect()
            const rect = picker.getBoundingClientRect()
            if (getComputedStyle(picker).visibility==='hidden'||rect.bottom>innerHeight||rect.right>innerWidth)return false
            return atBottom ? rect.right<=paper.left || rect.left>=paper.right || rect.bottom<=paper.top
              : rect.top>=paper.bottom
          },atBottom?'stickers beside bottom note':'stickers below paper')
          sample()
          await click('.sticker-groups [data-group="christmas"]')
          await click(`.choose-sticker [aria-label="${name}"]`)
          const selected = (await el('.decal.editing')).getBoundingClientRect()
          const rotate = (await el('.decal-angle')).getBoundingClientRect()
          const remove = (await el('.decal-delete')).getBoundingClientRect()
          const resize = (await el('.decal-size')).getBoundingClientRect()
          check(rotate.left < selected.left && rotate.bottom > selected.bottom,'rotate bottom left')
          check(remove.right > selected.right && remove.top < selected.top,'delete top right')
          check(resize.right > selected.right && resize.bottom > selected.bottom,'resize bottom right')
          await click('.sticker-edit [aria-label="完成"]')
          await wait(() => Math.abs(innerHeight-noteHeight)<=1 && Math.abs(innerWidth-noteWidth)<=1,'restore native sticker window')
          sample()
          observer.disconnect()
          check(!jumped,'sticker picker moved or resized the paper')
        }
        const scarf = await el('.decal[data-type="santa-scarf"]')
        scarf.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true, cancelable:true, clientX:innerWidth-5, clientY:innerHeight-5}))
        const menu = await el('[role="menu"][aria-label="贴纸层级"]')
        const rect = menu.getBoundingClientRect()
        check(rect.right <= innerWidth && rect.bottom <= innerHeight,'layer menu fits')
        Array.from(menu.children).find(btn => btn.textContent==='置于底层').click()
        await wait(async () => (await host.load()).note.stickers[0]?.type==='santa-scarf','save layer order')
        await click('.sticker-edit [aria-label="完成"]')
        // A top drop must stay at the screen edge until the editor acknowledges
        // it. The previous desktop position is only used when undocking.
        const previous = {x:screenX,y:screenY}
        const drop = {x:Math.round(screen.availLeft+screen.availWidth/2),y:screen.availTop}
        await host.gesture({action:'move',x:screenX+Math.round(innerWidth/2),y:screenY+30})
        await host.gesture({action:'change',...drop})
        const atTop = () => Math.abs(screenY-drop.y)<=1 && Math.abs(screenX+innerWidth/2-drop.x)<=2
        await wait(atTop,'drag to top edge')
        await host.gesture({action:'end',...drop})
        check(atTop(),'top drop flashed back to its previous position')
        await el('.top-dock-trigger[aria-expanded="false"]')
        check(atTop(),'folded window moved')
        await edit({hidden:null})
        await el('.mini-window:not([data-sliding])')
        await wait(() => Math.abs(screenX-previous.x)<=1 && Math.abs(screenY-previous.y)<=1,'restore desktop position')
      }
      check(document.querySelector('.decal').dataset.type==='santa-scarf','scarf remains behind Santa')
      await el('.snow-cap')
      await el('.decal[data-type="santa"] .sticker-snow path[d^="M"]')
      const second = '[aria-label="清单第 2 行"]'
      if (!restored) {
        await edit({title:'saved',text:'第一项\n带上礼物'})
        await wait(() => document.querySelector('.paper-body')?.value==='第一项\n带上礼物','child text rendered')
        await click('.tools [aria-label="清单模式"]')
        const row = await el(second)
        const start = Date.now()
        row.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:innerWidth-5,clientY:innerHeight-5}))
        const form = await el('.line-reminder')
        const rect = form.getBoundingClientRect()
        check(rect.left>=0 && rect.top>=0 && rect.right<=innerWidth && rect.bottom<=innerHeight,'line reminder fits')
        Array.from(form.querySelectorAll('.alarm-shortcuts button')).find(btn => btn.textContent==='提前 10 分钟').click()
        await click('.alarm-actions .primary')
        const alarm = await wait(async () => (await host.load()).note.lineReminders?.[1],'line reminder saved')
        const at = +new Date(alarm.date+'T'+alarm.time)
        check(alarm.id && alarm.minutes===10 && at >= start+14*60000 && at <= Date.now()+15*60000,'ten minutes before default time')
        await report('child',screen.availWidth)
        await host.gesture({action:'move',x:100,y:100})
        const right = screen.availLeft+screen.availWidth
        const atRight = () => Math.abs(screenX+innerWidth-right)<=2
        await host.gesture({action:'change',x:right-1,y:100})
        await wait(atRight,'drag to right edge')
        await host.gesture({action:'end',x:right-1,y:100})
        check(atRight(),'side drop flashed back to its previous position')
        await report('docked')
      } else {
        const alarm = note.lineReminders[1]
        const row = await el(second)
        check(!note.lineReminders[0] && alarm.minutes===10 && !alarm.sent && row.value==='带上礼物','restored second line')
        check(row.parentElement.querySelector('.line-alarm time')?.textContent===alarm.time,'restored alarm badge')
        document.querySelector('.paper-list textarea').focus()
        // Place the event ten minutes ahead so the real native poll delivers its reminder now.
        const eventTime = new Date(Date.now()+10*60000)
        const local = new Date(+eventTime-eventTime.getTimezoneOffset()*60000).toISOString()
        await edit({lineReminders:[null,{...alarm,date:local.slice(0,10),time:local.slice(11,16)}]})
        await wait(() => document.activeElement===row,'open reminder focuses second line')
        await report('restored')
        await edit({title:'restored'})
      }
    } else if (role === 'bookmarks') {
      check(host.id === 'right','right bookmark')
      const button = await el('.bookmarks-root .bookmark-tab')
      const viewportWidth = innerWidth
      if (host.platform==='win32') {
        check(!button.title && !document.title,'no Windows tooltip or title over the preview')
        // Fractional display scales can round the CSS viewport up by a pixel.
        check(Math.abs(viewportWidth-198)<=1,'Windows bookmark has a full viewport before hover')
      }
      const {notes} = await host.load()
      if (notes[0].id==='upper' || notes[0].id==='lower') {
        if (notes.length===1) return
        const middle = document.querySelectorAll('.bookmark-tab')[1]
        check(middle.textContent.includes('middle'),'middle tab')
        const top = middle.getBoundingClientRect().top
        await host.bookmark({expand:true})
        for (const [action,y] of [['start',60],['change',160],['change',240],['end',280]]) {
          await host.bookmark({move:{action,id:'middle',top,y}})
        }
        await wait(() => document.querySelectorAll('.bookmark-tab').length===1,'isolated moving tab')
        check(document.querySelector('.bookmark-tab')===middle,'drag kept original element')
        await report('independent-drag')
        middle.click()
        return
      }
      check(button.textContent.includes('saved'),'bookmark preview')
      button.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))
      await el('.bookmark-tab[data-peek]')
      if (host.platform==='win32') {
        const width = Math.ceil(button.getBoundingClientRect().width)
        check(innerWidth===viewportWidth && width>12 && width<innerWidth,'preview fits the label')
        button.dispatchEvent(new PointerEvent('pointerout',{bubbles:true}))
        await wait(()=>!button.hasAttribute('data-peek'),'collapse on leave')
        check(innerWidth===viewportWidth && button.offsetWidth===12,'only the tip remains on leave')
        button.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}))
        await el('.bookmark-tab[data-peek]')
      }
      await report('bookmark')
      button.click()
    } else if (role === 'reminder') {
      await el('.doodle-reminder[data-character="santa"] .santa-scene')
      const {due} = await host.load()
      const open = await el('.doodle-open')
      if (due[0].kind === 'line') {
        check(open.textContent.trim()==='查看便签' && document.querySelector('.doodle-task').textContent==='带上礼物','line reminder content')
        await report('line-reminder')
      } else {
        check(open.textContent.trim()==='查看日程','event reminder content')
        await report('reminder')
      }
      open.click()
    }
  } catch (error) { await report('error',String(error)) }
}

const profile = await mkdtemp(join(tmpdir(),'sticky-tauri-'))
const expected = new Set(['editor','child','bookmark','restored','main','reminder','line-reminder','independent-drag'])
if (process.platform==='win32') expected.add('tray')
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
  const at = id => positions['@bookmark:right:'+id].y
  assert.equal(at('lower')-at('upper'),80)
  assert.equal(at('middle')-at('upper'),40+220)
  assert.equal(state.notes.length,4)
  assert.equal(state.notes[1].deleted,true)
  assert.equal(state.notes[3].deleted,true)
  assert.equal(state.acks,undefined)
  const [main,other] = [state.notes[0],state.notes[2]].map(n => positions[n.id])
  assert.equal(main.height,374)
  assert.ok(main.x !== other.x || main.y !== other.y)
  assert.equal(state.notes[0].title,'top-switched')
  assert.equal(state.notes[2].title,'restored')
  assert.equal(state.notes[2].text,'第一项\n带上礼物')
  assert.equal(state.notes[2].lineReminders[0],null)
  assert.equal(state.notes[2].lineReminders[1].minutes,10)
  assert.equal(state.notes[2].lineReminders[1].sent,true)
  assert.equal(state.notes[0].snow,false)
  assert.equal(state.notes[2].snow,true)
  assert.deepEqual(state.notes[2].stickers.map(s => s.type),['santa-scarf','santa'])
  assert.equal(state.notes[0].tabColor,'mint')
  assert.equal(state.settings.character,'santa')
  assert.equal(state.settings.leftTabs,true)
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

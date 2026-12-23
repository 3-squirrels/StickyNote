const {spawn} = require('node:child_process')
const path = require('node:path')
const os = require('node:os')
const electron = require('electron')

async function preview() {
  const {createServer} = await import('vite')
  const server = await createServer({server: {host:'127.0.0.1', port:5177}})
  await server.listen()
  try {
    server.printUrls()
    const env = {
      ...process.env,
      VITE_DEV_SERVER_URL:server.resolvedUrls.local[0],
      STICKY_USER_DATA:path.join(process.env.LOCALAPPDATA || os.homedir(), 'StickyNote Studio Preview')
    }
    delete env.ELECTRON_RUN_AS_NODE
    delete env.STICKY_TEST
    const child=spawn(electron,['.'],{env,stdio:'inherit'})
    process.exitCode=await new Promise((resolve,reject)=>{
      child.once('error',reject)
      child.once('exit',code=>resolve(code ?? 1))
    })
  } finally {
    await server.close()
  }
}
preview().catch(error=>{ console.error(error); process.exitCode=1 })

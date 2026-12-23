const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { packager } = require('@electron/packager')
const { version: electronVersion } = require('electron/package.json')
const { name, productName, version, main, author, description } = require('../package.json')

const root = path.resolve(__dirname, '..')
const out = path.join(root, 'release')

async function build() {
  // Vite has bundled the renderer. The main process uses only Electron and Node.
  // Stage just these files so no working copies, tests or local profiles ship.
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'stickynote-package-'))
  try {
    for (const folder of ['dist', 'electron']) {
      await fs.cp(path.join(root, folder), path.join(dir, folder), { recursive: true })
    }
    const icon = path.join(dir, 'dist', 'app.ico')
    await fs.access(icon)
    await fs.access(path.join(dir, 'dist', 'index.html'))
    await fs.access(path.join(dir, main))
    await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({
      name, productName, version, main, author, description
    }, null, 2))

    const [folder] = await packager({
      dir, out, icon,
      name: 'StickyNote',
      executableName: 'StickyNote',
      platform: 'win32',
      arch: 'x64',
      electronVersion,
      electronZipDir: process.env.STICKY_ZIP_DIR || undefined,
      appVersion: version,
      win32metadata: { ProductName: productName, CompanyName: author, FileDescription: description },
      prune: false,
      overwrite: true
    })
    const exe = path.join(folder, 'StickyNote.exe')
    await fs.access(exe)
    console.log('已生成 ' + exe)
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

build().catch(error => {
  console.error(error)
  process.exitCode = 1
})

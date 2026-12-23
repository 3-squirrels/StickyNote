// Only the installed Windows build has a GitHub feed and the updater dependency.
// The renderer can request actions but cannot supply a URL, a version or a file.
function createUpdates({ updater, current, notify, prepareInstall }) {
  let state = { current, phase: updater ? 'idle' : 'unsupported', visible: false }
  let installAfterDownload = false
  let promptOnResult = false

  function publish(patch) {
    state = { ...state, ...patch }
    notify(state)
  }

  function fail() {
    publish({ phase: 'error' })
  }

  if (updater) {
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.allowPrerelease = false
    updater.allowDowngrade = false
    updater.disableWebInstaller = true
    updater.on('download-progress', ({ percent }) => {
      if (state.phase !== 'downloading' || !Number.isFinite(percent)) return
      const progress = Math.max(0, Math.min(100, Math.floor(percent)))
      if (progress !== state.progress) publish({ progress })
    })
    // Check and download errors also reject their promises. Installation
    // errors can arrive only as events, after quitAndInstall has returned.
    updater.on('error', () => {
      if (state.phase === 'installing') fail()
    })
  }

  async function check(manual = false) {
    if (!manual && state.visible) return
    if (manual) promptOnResult = true
    if (!updater || ['checking', 'downloading', 'ready', 'save-error', 'installing'].includes(state.phase)) {
      if (manual) publish({ visible: true })
      return
    }
    if (state.phase === 'available' && manual) return publish({ visible: true })
    promptOnResult = true
    publish({ phase: 'checking', visible: manual, version: null })
    try {
      const result = await updater.checkForUpdates()
      if (!result) return fail()
      if (!result.isUpdateAvailable) return publish({ phase: 'latest' })
      const { version, files } = result.updateInfo
      // This channel publishes exactly one stable x64 installer and a SHA-512
      // checksum. electron-updater verifies the bytes before resolving.
      if (!/^\d+\.\d+\.\d+$/.test(version) || files?.length !== 1 ||
          files[0].url !== `StickyNote-Setup-${version}.exe` || !files[0].sha512) return fail()
      publish({ phase: 'available', version, visible: promptOnResult })
    } catch {
      fail()
    }
  }

  async function install() {
    if (!updater || !state.visible || !['available', 'ready', 'save-error'].includes(state.phase)) return
    try {
      if (state.phase === 'available') {
        installAfterDownload = true
        publish({ phase: 'downloading', progress: 0 })
        await updater.downloadUpdate()
        if (!installAfterDownload) return publish({ phase: 'ready' })
      }
      publish({ phase: 'installing' })
      // NSIS can launch before Electron fires before-quit.
      if (!prepareInstall()) return publish({ phase: 'save-error' })
      updater.quitAndInstall(true, true)
    } catch {
      fail()
    }
  }

  return {
    check,
    command(action) {
      switch (action) {
        case 'status': return state
        case 'check': return check(true)
        case 'install': return install()
        case 'dismiss':
          if (state.phase === 'installing') return
          promptOnResult = false
          installAfterDownload = false
          publish({ visible: false })
      }
    }
  }
}

module.exports = { createUpdates }

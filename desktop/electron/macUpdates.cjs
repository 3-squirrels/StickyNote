const repo = '3-squirrels/StickyNote'

async function fetchRelease() {
  // Keep the renderer's local-only network policy intact.
  const { session } = require('electron')
  const client = session.fromPartition('mac-updates', { cache: false })
  const response = await client.fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { Accept: 'application/vnd.github+json' },
    credentials: 'omit',
    signal: AbortSignal.timeout(15000)
  })
  if (!response.ok) throw Error('Release unavailable')
  return response.json()
}

function newer(version, current) {
  const installed = current.split('.').map(Number)
  for (const [i, part] of version.split('.').entries()) {
    if (Number(part) !== installed[i]) return Number(part) > installed[i]
  }
  return false
}

const assetName = version => `StickyNote-${version}-mac-arm64.dmg`
const openExternal = url => require('electron').shell.openExternal(url)

// Ad-hoc signed builds offer a manual download. Only construct a URL for a
// stable version from this repository, never open a URL from the API or IPC.
function createMacUpdates({ current, notify, fetchLatest = fetchRelease, open = openExternal }) {
  let state = { current, phase: 'idle', visible: false, manualDownload: true }
  let promptOnResult = false
  function publish(patch) {
    state = { ...state, ...patch }
    notify(state)
  }

  async function check(manual = false) {
    if (!manual && state.visible) return
    if (state.phase === 'checking') {
      if (manual) {
        promptOnResult = true
        publish({ visible: true })
      }
      return
    }
    promptOnResult = true
    publish({ phase: 'checking', version: null, visible: manual })
    try {
      const release = await fetchLatest()
      const version = /^v(\d{1,9}\.\d{1,9}\.\d{1,9})$/.exec(release.tag_name)?.[1]
      if (release.draft || release.prerelease || !version) return publish({ phase: 'error' })
      if (!newer(version, current)) return publish({ phase: 'latest' })
      if (!release.assets?.some(asset =>
        asset.name === assetName(version) && asset.state === 'uploaded' && asset.size > 0
      )) return publish({ phase: 'error' })
      publish({ phase: 'available', version, visible: promptOnResult })
    } catch {
      publish({ phase: 'error' })
    }
  }

  async function download() {
    if (!state.visible || state.phase !== 'available') return
    const { version } = state
    publish({ visible: false })
    try {
      await open(`https://github.com/${repo}/releases/download/v${version}/${assetName(version)}`)
    } catch {
      if (state.phase === 'available' && state.version === version) publish({ phase: 'error', visible: true })
    }
  }

  return {
    check,
    command(action) {
      switch (action) {
        case 'status': return state
        case 'check': return check(true)
        case 'install': return download()
        case 'dismiss':
          promptOnResult = false
          publish({ visible: false })
      }
    }
  }
}

module.exports = { createMacUpdates }

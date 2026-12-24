import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createMacUpdates } from '../electron/macUpdates.cjs'

const release = {
  tag_name: 'v0.10.0',
  assets: [{ name: 'StickyNote-0.10.0-mac-arm64.dmg', state: 'uploaded', size: 123,
    browser_download_url: 'https://example.invalid/file' }]
}

function setup(fetchLatest = async () => release) {
  const urls = []
  const updates = createMacUpdates({
    current: '0.9.9', notify() {}, fetchLatest, open: async url => urls.push(url)
  })
  return { ...updates, urls, status: () => updates.command('status') }
}

test('macOS prompts for a newer DMG and opens only the canonical URL on user action', async () => {
  const u = setup()
  await u.check()
  assert.deepEqual(u.status(), {
    current: '0.9.9', phase: 'available', version: '0.10.0', visible: true, manualDownload: true
  })
  assert.deepEqual(u.urls, [])
  await u.command('install')
  await u.command('install')
  assert.deepEqual(u.urls, ['https://github.com/3-squirrels/StickyNote/releases/download/v0.10.0/StickyNote-0.10.0-mac-arm64.dmg'])
  assert.equal(u.status().visible, false)
})

test('macOS never offers an equal or older version', async () => {
  for (const tag_name of ['v0.9.9', 'v0.8.10']) {
    const u = setup(async () => ({ tag_name }))
    await u.check()
    assert.equal(u.status().phase, 'latest')
    assert.equal(u.status().visible, false)
  }
})

test('macOS keeps background errors silent and refuses incomplete or unsafe releases', async () => {
  for (const overrides of [{ draft: true }, { prerelease: true }, { tag_name: 'v1.0.0/extra' },
    { assets: [] }, { assets: [{ ...release.assets[0], state: 'open' }] }, { assets: [{ ...release.assets[0], size: 0 }] }, null]) {
    const u = setup(async () => {
      if (!overrides) throw Error('offline')
      return { ...release, ...overrides }
    })
    await u.check()
    assert.equal(u.status().visible, false)
    await u.command('check')
    assert.equal(u.status().phase, 'error')
    assert.equal(u.status().visible, true)
    await u.command('install')
    assert.deepEqual(u.urls, [])
  }
})

test('macOS coalesces overlapping checks and respects dismissal while checking', async () => {
  let finish
  let calls = 0
  const u = setup(() => new Promise(resolve => { calls++; finish = resolve }))
  const pending = u.check()
  await u.command('check')
  assert.equal(calls, 1)
  assert.equal(u.status().visible, true)
  u.command('dismiss')
  finish(release)
  await pending
  assert.equal(u.status().visible, false)
  await u.command('install')
  assert.deepEqual(u.urls, [])
})

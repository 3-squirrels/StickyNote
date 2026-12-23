import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createUpdates } from '../electron/updates.cjs'

const release = {
  isUpdateAvailable: true,
  updateInfo: {
    version: '0.4.1',
    files: [{ url: 'StickyNote-Setup-0.4.1.exe', sha512: 'test' }]
  }
}

function run() {
  const events = []
  const updater = Object.assign(new EventEmitter(), {
    async checkForUpdates() { events.push('check'); return release },
    async downloadUpdate() { events.push('download') },
    quitAndInstall(...args) { events.push(['install', ...args]) }
  })
  const updates = createUpdates({
    current: '0.4.0', updater, notify() {},
    prepareInstall() { events.push('save'); return !updater.diskFull }
  })
  return { updater, events, ...updates, status: () => updates.command('status') }
}

test('应用启动只检查正式版，用户确认才下载，保存成功才静默安装和重启', async () => {
  const { updater, events, check, command, status } = run()
  assert.equal(updater.autoDownload, false)
  assert.equal(updater.autoInstallOnAppQuit, false)
  assert.equal(updater.allowPrerelease, false)
  assert.equal(updater.allowDowngrade, false)
  assert.equal(updater.disableWebInstaller, true)
  await command('install')
  await Promise.all([check(), check()])
  assert.equal(status().phase, 'available')
  assert.equal(status().visible, true)
  command('dismiss')
  await command('install')
  assert.equal(status().visible, false)
  assert.deepEqual(events, ['check'])
  await command('check')
  await Promise.all([command('install'), command('install')])
  assert.deepEqual(events, ['check', 'download', 'save', ['install', true, true]])
})

test('后台检查无更新或断网时不弹窗，手动检查显示结果且允许重试', async () => {
  const { updater, check, command, status, events } = run()
  updater.checkForUpdates = async () => { throw Error('offline') }
  await check()
  assert.equal(status().visible, false)
  await command('check')
  assert.equal(status().phase, 'error')
  assert.equal(status().visible, true)
  command('dismiss')
  updater.checkForUpdates = async () => ({ isUpdateAvailable: false })
  await check()
  assert.equal(status().visible, false)
  await command('check')
  assert.equal(status().visible, true)
  assert.equal(status().phase, 'latest')
  await command('install')
  assert.deepEqual(events, [])
})

test('手动查看正在进行的自动检查，关闭后不重新弹出同一结果', async () => {
  const { check, command, status, events } = run()
  const background = check()
  command('check')
  assert.equal(status().visible, true)
  command('dismiss')
  await background
  assert.equal(status().visible, false)
  assert.equal(status().phase, 'available')
  assert.deepEqual(events, ['check'])
})

test('拒绝非正式版本、外部下载地址和缺少校验值的清单', async () => {
  const { updater, command, status, events } = run()
  for (const info of [
    { version: '1.0.0-beta', files: [{ url: 'StickyNote-Setup-1.0.0-beta.exe', sha512: 'test' }] },
    { version: '0.4.1', files: [{ url: 'https://example.org/other.exe', sha512: 'test' }] },
    { version: '0.4.1', files: [{ url: 'StickyNote-Setup-0.4.1.exe' }] }
  ]) {
    updater.checkForUpdates = async () => ({ isUpdateAvailable: true, updateInfo: info })
    await command('check')
    assert.equal(status().phase, 'error')
    await command('install')
  }
  assert.deepEqual(events, [])
})

test('下载时选择稍后安装，后台检查不会覆盖待安装的版本', async () => {
  const { updater, events, check, command, status } = run()
  await check()
  const task = command('install')
  updater.emit('download-progress', { percent: 48.8 })
  assert.equal(status().progress, 48)
  command('dismiss')
  await task
  await check()
  assert.equal(status().phase, 'ready')
  assert.equal(status().visible, false)
  assert.deepEqual(events, ['check', 'download'])
  await command('check')
  await command('install')
  assert.deepEqual(events, ['check', 'download', 'save', ['install', true, true]])
})

test('下载失败不执行安装，失败后允许重新检查', async () => {
  const { updater, events, check, command, status } = run()
  updater.downloadUpdate = async () => {
    const error = Error('checksum mismatch')
    updater.emit('error', error)
    throw error
  }
  await check()
  await command('install')
  assert.equal(status().phase, 'error')
  await command('check')
  assert.equal(status().phase, 'available')
  assert.deepEqual(events, ['check', 'check'])
})

test('保存失败暂停安装，重试保存不重复下载，安装器报错时允许重试', async () => {
  const { updater, events, check, command, status } = run()
  updater.diskFull = true
  await check()
  await command('install')
  assert.equal(status().phase, 'save-error')
  assert.deepEqual(events, ['check', 'download', 'save'])
  updater.diskFull = false
  await command('install')
  assert.deepEqual(events, ['check', 'download', 'save', 'save', ['install', true, true]])
  updater.emit('error', Error('cannot launch installer'))
  assert.equal(status().phase, 'error')
})

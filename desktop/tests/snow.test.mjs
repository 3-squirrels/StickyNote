import test from 'node:test'
import assert from 'node:assert/strict'
import {radius, snowProfile, snowPath} from '../src/snowProfile.js'

function rectangle(mask, x, y, w, h) {
  for (let row=y; row<y+h; row++) mask.fill(255, row*112+x, row*112+x+w)
}

test('平滑的贴纸顶端只铺一层雪，边缘收细，旋转后仍朝上', () => {
  const mask = new Uint8Array(112*112)
  rectangle(mask, 28, 16, 56, 64)
  const {ridges, top} = snowProfile(mask, 0)
  assert.equal(ridges.length, 1)
  assert.equal(top[radius], -39.5)
  assert.equal(ridges[0][0].depth, 0)
  assert.equal(ridges[0].at(-1).depth, 0)
  assert.ok(ridges[0][24].depth > 0)
  assert.notEqual(snowPath(ridges, .2), snowPath(ridges, 1))
  assert.equal(snowProfile(mask, 90).top[radius], -27.5)
  assert.equal(snowProfile(mask, 180).top[radius], -23.5)
})

test('两侧分开的贴纸轮廓不会在镂空处连成雪桥', () => {
  const mask = new Uint8Array(112*112)
  rectangle(mask, 12, 25, 32, 30)
  rectangle(mask, 68, 25, 32, 30)
  mask[56] = 12
  const {ridges, top} = snowProfile(mask, 0)
  assert.equal(top[radius], Infinity)
  assert.equal(ridges.length, 2)
  assert.ok(ridges[0].every(p => p.x < 0))
  assert.ok(ridges[1].every(p => p.x > 0))
})

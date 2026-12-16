// Which documents `src/frame_guard.js` stops. Run: node tests/frame_guard.test.mjs
// The live check, in the real app with real frames: 08_DOCS/proof/desktop-live/frames.mjs (quewd-hq).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'

const guard = readFileSync(new URL('../src/frame_guard.js', import.meta.url), 'utf8')
function stopped(url, { framed = true } = {}) {
  const { origin, protocol } = new URL(url)
  const calls = []
  const window = { stop: () => calls.push('stop') }
  window.top = framed ? {} : window
  vm.runInNewContext(guard, { window, location: { origin, protocol, replace: (to) => calls.push(to) } })
  return calls.join(' ') === 'stop about:blank'
}

test('stops every page of the site in a frame', () => {
  for (const path of ['', 'app/', 'app/teleprompter.html', 'pricing']) assert.ok(stopped(`https://quewd.com/${path}`))
})
test('never stops the app page itself', () => assert.ok(!stopped('https://quewd.com/app/', { framed: false })))
test('leaves other sites and our own blob, srcdoc and local frames alone', () => {
  for (const url of ['https://www.youtube-nocookie.com/embed/x', 'https://quewd.com.example/', 'blob:https://quewd.com/1', 'about:srcdoc', 'http://localhost:3009/app/'])
    assert.ok(!stopped(url), url)
})

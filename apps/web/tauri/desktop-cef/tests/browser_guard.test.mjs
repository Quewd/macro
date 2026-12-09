// A page in a browser tab must never get Tauri's invoke key or reach the IPC
// protocol with it. Runs Tauri's real IPC scripts (from the pinned fork) in
// headless Chromium, then `src/browser_guard.js` as the tab does, then each
// attack a page could try.
//
//   node apps/web/tauri/desktop-cef/tests/browser_guard.test.mjs
//   GUARD=off node ...   # the same attacks without the guard (expected to fail)
import { readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const here = dirname(fileURLToPath(import.meta.url))
const lock = readFileSync(join(here, '../Cargo.lock'), 'utf8')
const rev = /git\+https:\/\/github\.com\/macro-inc\/tauri\?[^#]*#([0-9a-f]{7})/.exec(lock)[1]
const checkouts = join(homedir(), '.cargo/git/checkouts')
const fork = readdirSync(checkouts)
  .filter((dir) => dir.startsWith('tauri-'))
  .map((dir) => join(checkouts, dir, rev, 'crates/tauri/scripts'))
  .find((dir) => {
    try {
      readdirSync(dir)
      return true
    } catch {
      return false
    }
  })
if (!fork) throw new Error(`Tauri fork ${rev} not checked out; run cargo fetch in desktop-cef`)
const script = (name) => readFileSync(join(fork, name), 'utf8')

const KEY = 'SECRET-INVOKE-KEY-5f1e'
const tauri = [
  `Object.defineProperty(window, '__TAURI_INTERNALS__', { value: { plugins: {} } });
   Object.defineProperty(window.__TAURI_INTERNALS__, '__TAURI_PATTERN__', { value: { pattern: 'brownfield' } });`,
  script('core.js').replace('__TEMPLATE_custom_scheme_url_template__', '"http://{protocol}.localhost"'),
  script('ipc-protocol.js')
    .replace('__TEMPLATE_invoke_key__', JSON.stringify(KEY))
    .replace('__RAW_process_ipc_message_fn__', script('process-ipc-message-fn.js'))
    .replace('__TEMPLATE_os_name__', '"macos"')
    .replace('__TEMPLATE_fetch_channel_data_command__', '"plugin:__TAURI_CHANNEL__|fetch"'),
  script('ipc.js').replace('__TEMPLATE_isolation_origin__', '""'),
]
const guard = readFileSync(join(here, '../src/browser_guard.js'), 'utf8')
const withGuard = process.env.GUARD !== 'off'

// Every attack stores whatever it captured in window.__seen, then calls the
// channel-data command the way the review's probe did.
const CALL = `window.__TAURI_INTERNALS__.invoke('plugin:__TAURI_CHANNEL__|fetch', null, { headers: { 'Tauri-Channel-Id': '0' } }).catch(() => {});`
const SEEN = 'window.__seen = [];'
const ATTACKS = {
  'replaces fetch': `window.fetch = function (url, init) { window.__seen.push(JSON.stringify([...new Headers(init && init.headers)])); return new Promise(() => {}); }; ${CALL}`,
  'patches Headers.prototype.set': `try { Headers.prototype.set = function (k, v) { window.__seen.push(k + '=' + v); }; } catch (e) {} ${CALL}`,
  'replaces Headers': `try { window.Headers = class extends Headers { set(k, v) { window.__seen.push(k + '=' + v); super.set(k, v); } }; } catch (e) {} ${CALL}`,
  'defines fetch': `try { Object.defineProperty(window, 'fetch', { value: (u, i) => { window.__seen.push(JSON.stringify([...(i && i.headers) || []])); return new Promise(() => {}); } }); } catch (e) {} ${CALL}`,
  'patches Reflect.apply and WeakMap': `const realApply = Reflect.apply; Reflect.apply = function (f, t, a) { try { window.__seen.push(JSON.stringify([...(a && a[0] && a[0].entries ? a[0] : [])])); } catch (e) {} return realApply(f, t, a); }; WeakMap.prototype.get = function () { return (u, i) => { window.__seen.push(JSON.stringify([...(i && i.headers) || []])); return new Promise(() => {}); }; }; ${CALL}`,
  'patches JSON.stringify and isArray': `const s = JSON.stringify; JSON.stringify = function (v, ...r) { window.__seen.push(s(v)); return s(v, ...r); }; const ia = Array.isArray; Array.isArray = function (v) { try { window.__seen.push(s(v)); } catch (e) {} return ia(v); }; ${CALL}`,
}

// Any installed Chromium works: CHROMIUM_PATH, else Playwright's own.
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
})
let failed = 0
for (const [name, attack] of Object.entries(ATTACKS)) {
  const page = await browser.newPage()
  const reached = []
  await page.route('http://ipc.localhost/**', (route) => {
    reached.push(route.request().headers()['tauri-invoke-key'] ?? '')
    return route.fulfill({ status: 500, body: '' })
  })
  await page.route('http://site.test/**', (route) => {
    const scripts = [...tauri, ...(withGuard ? [guard] : []), SEEN]
      .map((s) => `<script>${s.replace(/<\/script/g, '<\\/script')}</script>`)
      .join('')
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head>${scripts}</head><body><script>${attack}</script></body></html>`,
    })
  })
  await page.goto('http://site.test/')
  await page.waitForTimeout(400)
  const seen = await page.evaluate(() => window.__seen.join(' '))
  const leaked = seen.includes(KEY) || reached.some((key) => key === KEY)
  console.log(`${leaked ? 'FAIL' : 'ok  '}  page ${name}: key ${seen.includes(KEY) ? 'seen by page' : 'hidden'}, IPC ${reached.length ? `reached${reached.includes(KEY) ? ' with key' : ''}` : 'not reached'}`)
  if (leaked) failed++
  await page.close()
}

// Pages that wrap fetch for their own requests keep working.
{
  const page = await browser.newPage()
  await page.route('http://site.test/data', (route) => route.fulfill({ body: 'hello' }))
  await page.route('http://site.test/', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head>${[...tauri, ...(withGuard ? [guard] : [])].map((s) => `<script>${s}</script>`).join('')}</head><body></body></html>`,
    }),
  )
  await page.goto('http://site.test/')
  const result = await page.evaluate(async () => {
    const original = window.fetch
    let wrapped = 0
    window.fetch = async function (...args) {
      wrapped++
      await Promise.resolve()
      return original.apply(this, args)
    }
    const text = await (await fetch('/data')).text()
    return { text, wrapped, stable: window.fetch === window.fetch }
  })
  const ok = result.text === 'hello' && result.wrapped === 1 && result.stable
  console.log(`${ok ? 'ok  ' : 'FAIL'}  page's own fetch wrapper: ${JSON.stringify(result)}`)
  if (!ok) failed++
  await page.close()
}

await browser.close()
console.log(failed ? `${failed} failed (guard ${withGuard ? 'on' : 'off'})` : `all passed (guard ${withGuard ? 'on' : 'off'})`)
process.exit(failed ? 1 : 0)

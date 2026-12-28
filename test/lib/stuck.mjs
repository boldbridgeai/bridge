// What a page was doing when a long wait on it ran out. A test that waited 15 seconds for a button
// only says the button wasn't there: not whether the page was still loading, showed something else,
// or had stopped answering. So the page's address, its text, its unanswered requests, its last
// messages and a picture are kept in test/.out/stuck, which GitHub keeps with a failed run, and one
// line goes in the log. The wait still fails as it did.
import fs from 'node:fs'
import path from 'node:path'

const LONG = 8000 // a shorter wait is often one a test expects to run out
const MOST = 4 // for each suite: the first few say it
const ANSWER = 5000 // how long the page gets to say anything
const pages = new WeakMap()
let kept = 0

const within = (work, ms) => {
  let t
  return Promise.race([
    Promise.resolve().then(work).then((value) => ({ value }), (e) => ({ why: String(e?.message || e).split('\n')[0] })),
    new Promise((r) => { t = setTimeout(() => r({ why: `no answer in ${ms / 1000} s` }), ms) }),
  ]).finally(() => clearTimeout(t))
}
// An address without what follows "?" or "#": those can carry a key.
const place = (url) => String(url).split(/[?#]/)[0]

function watch(p) {
  if (pages.has(p)) return
  const seen = { open: new Map(), said: [] }
  pages.set(p, seen)
  const say = (line) => { seen.said.push(line.slice(0, 300)); if (seen.said.length > 30) seen.said.shift() }
  p.on('request', (r) => seen.open.set(r, Date.now()))
  p.on('requestfinished', (r) => seen.open.delete(r))
  p.on('requestfailed', (r) => { seen.open.delete(r); say(`didn't load: ${r.method()} ${place(r.url())} (${r.failure()?.errorText || 'no reason given'})`) })
  // Where a page starts over: what's said before it was about the page before.
  p.on('framenavigated', (f) => { if (f === p.mainFrame()) say(`-- went to ${place(f.url())}`) })
  // (An error about a file names it only in where it came from.)
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) say(`${m.type()}: ${m.text()}${m.location()?.url ? ` (${place(m.location().url)})` : ''}`) })
  p.on('pageerror', (e) => say(`page error: ${e.message}`))
  p.on('crash', () => say('the page crashed'))
}

export async function keep(p, { out, what, waited }) {
  if (kept >= MOST || !p || p.isClosed()) return null
  const n = ++kept
  const dir = path.join(out, 'stuck')
  const name = `${path.basename(process.argv[1] || 'suite', '.mjs')}-${process.pid}-${n}`
  const seen = pages.get(p) || { open: new Map(), said: [] }
  const now = Date.now()
  const open = [...seen.open].map(([r, at]) => `${((now - at) / 1000).toFixed(1)} s ${r.method()} ${place(r.url())}`)
  const page = await within(() => p.evaluate(() => ({ state: document.readyState, shown: document.visibilityState, text: (document.body?.innerText || '').slice(0, 6000),
    // A page with nothing on it: whether the app's own files came, and whether it drew anything.
    drawn: document.getElementById('root')?.childElementCount ?? null,
    // What its boxes hold, by how many letters (never the words): one that should have something and
    // is empty is told from one that has it while the page doesn't know.
    boxes: [...document.querySelectorAll('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')].filter((e) => e.getClientRects().length).slice(0, 12)
      .map((e) => `${e.tagName.toLowerCase()} "${(e.getAttribute('aria-label') || e.placeholder || e.name || '').slice(0, 40)}": ${e.value.length} letters${e.disabled ? ', off' : ''}${e === document.activeElement ? ', has the focus' : ''}${window.__heardInput?.(e) ? `, last typed in ${Math.round((performance.timeOrigin + performance.now() - window.__heardInput(e)) / 100) / 10} s ago` : ', nothing typed in it'}`),
    worker: !!navigator.serviceWorker?.controller,
    files: performance.getEntriesByType('resource').filter((e) => /\.(m?js|css)$/.test(e.name.split(/[?#]/)[0])).map((e) => `${Math.round(e.startTime)}-${Math.round(e.responseEnd)} ms ${e.responseStatus ?? ''} ${e.name.split(/[?#]/)[0]}`).slice(-40) })), ANSWER)
  // Bridge AI inside another page (the phone's relay page): its text is in the frame.
  const frames = []
  if (page.value) for (const f of p.frames().filter((x) => x !== p.mainFrame()).slice(0, 4)) {
    const got = await within(() => f.evaluate(() => (document.body?.innerText || '').slice(0, 3000)), ANSWER)
    frames.push(`${place(f.url())}: ${got.why || got.value.replace(/\s+/g, ' ').trim() || '(nothing)'}`)
  }
  fs.mkdirSync(dir, { recursive: true })
  const picture = await within(() => p.screenshot({ path: path.join(dir, `${name}.png`), timeout: ANSWER }), ANSWER + 500)
  const answered = page.value ? `the page answered (${page.value.state}, ${page.value.text.trim().length} characters shown)` : `the page didn't answer: ${page.why}`
  fs.writeFileSync(path.join(dir, `${name}.txt`), [
    `Waited ${(waited / 1000).toFixed(1)} s: ${what}`, `At ${place(p.url())}`, answered,
    picture.why ? `No picture: ${picture.why}` : `Picture: ${name}.png`,
    '', `Requests without an answer (${open.length}):`, ...open,
    '', 'Last errors and warnings:', ...seen.said,
    '', `Drawn by the app: ${page.value?.drawn ?? 'no #root'}; a service worker controls it: ${page.value?.worker ?? '?'}`,
    '', 'Its scripts and styles:', ...(page.value?.files || []),
    '', 'Its boxes:', ...(page.value?.boxes || []),
    '', 'Text on the page:', page.value?.text ?? '(none)', '', 'Text in its frames:', ...frames, '',
  ].join('\n'))
  const line = `a wait ran out after ${Math.round(waited / 1000)} s: ${answered}; ${open.length} request${open.length === 1 ? '' : 's'} open; kept in test/.out/stuck/${name}.txt`
  console.log(line)
  // Said in the log too, so it can be read there without fetching the run's files.
  for (const r of open.slice(0, 12)) console.log(`  no answer yet: ${r}`)
  for (const x of seen.said.slice(-8)) console.log(`  ${x}`)
  for (const x of page.value?.boxes || []) console.log(`  a box: ${x}`)
  if (page.value) console.log(`  on the page: ${page.value.text.replace(/\s+/g, ' ').trim().slice(0, 1500)}`)
  if (page.value && !page.value.text.trim()) {
    console.log(`  nothing on it: drawn by the app ${page.value.drawn ?? 'no #root'}, service worker ${page.value.worker}, ${page.value.files.length} scripts and styles`)
    for (const f of page.value.files.slice(-10)) console.log(`    ${f}`)
  }
  for (const f of frames) console.log(`  in a frame: ${f.slice(0, 1200)}`)
  return { name, line }
}

const WAITS = {
  locator: ['waitFor', 'click', 'dblclick', 'tap', 'fill', 'press', 'hover', 'check', 'uncheck', 'selectOption', 'innerText', 'textContent', 'getAttribute', 'inputValue'],
  page: ['waitForSelector', 'waitForFunction', 'click', 'tap', 'fill', 'press', 'hover'],
}
// WebKit's fill gives the box the focus, then types into whatever has it. On a busy computer that can
// be nothing yet, and the words are dropped with no error: Send stayed gray for 30 s (bots-routing),
// a message was never sent (busy-queue). So where no input reached the box and it doesn't hold them,
// they're typed again, once, and the log says so. A box that got them and emptied itself is left be:
// that's the app's doing, which a test should see.
const HEARD = () => { const at = new WeakMap(); window.__heardInput = (el) => at.get(el) || 0; document.addEventListener('input', (e) => at.set(e.composedPath()[0], performance.timeOrigin + performance.now()), true) }
async function reached(what, fill, args, page, from) {
  const loc = typeof what.fill === 'function' && typeof what.evaluate === 'function' && what !== page ? what : page.locator(args[0])
  const text = what === page ? args[1] : args[0]
  if (!text || page.context().browser()?.browserType().name() !== 'webkit') return
  const lost = await loc.evaluate((el, x) => 'value' in el && el.value !== x.text && !!window.__heardInput && window.__heardInput(el) < x.from - 20, { text: String(text), from }, { timeout: 5000 }).catch((e) => { console.log(`(couldn't tell whether what was typed into ${String(loc).slice(0, 160)} got there: ${String(e.message).split('\n')[0].slice(0, 120)})`); return false })
  if (!lost) return
  console.log(`(the test browser dropped what was typed into ${String(loc).slice(0, 160)}: typed again)`)
  await fill.apply(what, args)
}
const wrapped = new WeakSet()
function wrap(proto, names, pageOf, out) {
  if (!proto || wrapped.has(proto)) return
  wrapped.add(proto)
  for (const m of names) {
    const own = proto[m]
    if (typeof own !== 'function') continue
    proto[m] = async function (...a) {
      const from = Date.now()
      try {
        const r = await own.apply(this, a)
        if (m === 'fill' && a.length) await reached(this, own, a, pageOf(this), from)
        return r
      } catch (e) {
        const waited = Date.now() - from
        if (e?.name === 'TimeoutError' && waited >= LONG) await keep(pageOf(this), { out, what: String(e.message).split('\n').slice(0, 3).join(' ').slice(0, 400), waited }).catch(() => {})
        throw e
      }
    }
  }
}
// Every page of ctx from here on.
export function watchStuck(ctx, out) {
  ctx.addInitScript(HEARD).catch(() => {})
  ctx.on('page', (p) => {
    watch(p)
    wrap(Object.getPrototypeOf(p), WAITS.page, (x) => x, out)
    wrap(Object.getPrototypeOf(p.locator('body')), WAITS.locator, (x) => x.page(), out)
  })
}

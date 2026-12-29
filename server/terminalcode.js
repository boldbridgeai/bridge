// With no Bridge AI app on this computer (npm start, Docker) there's no window of its to do what only
// you may do in (a bot's tokens, Create, a phone removed), and its page can't be told from a program's. So
// besides a phone paired and kept, the page takes a code: Bridge AI shows it in the terminal it runs in, you
// type it on the page (or where bridge-ai asks for it, in another terminal), and whoever typed it may do that
// one thing, for a quarter of an hour. A program can ask for one too, as often as it likes, and nothing it does
// may keep yours from you: each thing that can be asked for has a code, shown to whoever asks, with no count of
// askers or of tries to use up. That's what its length is for: eight of 28 letters and digits is 378 thousand
// million, more than can be guessed at in the ten minutes it's good. Only where there's a terminal to show it in
// (or a container's log): written to a file, any program here could read it.
import { randomInt, randomUUID } from 'node:crypto'
import fs from 'node:fs'

const CODE_MS = 10 * 60_000 // a code, from when it's shown
const FRESH_MS = 5 * 60_000 // shown again to whoever asks, so it's never one about to end
const GRANT_MS = 15 * 60_000 // the page that typed it, from when it last used it
const LETTERS = '23456789BCDFGHJKLMNPQRSTVWXZ' // (no vowels, so no words, and no 0 or 1)
const inDocker = !!process.env.BRIDGE_DOCKER || fs.existsSync('/.dockerenv')
const inTerminal = process.stdout.isTTY === true || inDocker || process.env.BRIDGE_TEST_TERMINAL === '1'
export const shows = inTerminal
export const where = inDocker && !process.stdout.isTTY ? 'in its container\'s log (docker logs)' : 'in the terminal it runs in'
let codes = [] // [{ id, action, code, at }], the newest last
const grants = new Map() // a page's pass -> { until, action }
const clear = () => { const now = Date.now(); codes = codes.filter((c) => now - c.at < CODE_MS) }

// Shows a code for one thing (action), said as what: the one shown already, while it's fresh. Its id comes
// back, to take it with; null when there's nowhere to show one. action is one of the few things there are to
// ask for (index.js pageCode), never what a request makes up, so they can't be asked for without end.
export function show(action, what, name = 'this computer') {
  if (!inTerminal) return null
  clear()
  const now = Date.now()
  let c = codes.findLast((x) => x.action === action && now - x.at < FRESH_MS)
  if (!c) {
    c = { id: randomUUID(), action, code: Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join(''), at: now }
    codes.push(c)
    const said = String(what).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').slice(0, 160) // eslint-disable-line no-control-regex
    console.log(`\nBridge AI on ${name} is asked, on its page or with bridge-ai in a terminal, to ${said}.\nIf that's you, type this code there: ${c.code.slice(0, 4)} ${c.code.slice(4)} (good for ten minutes, for that and nothing else). If it isn't, do nothing.\n`)
  }
  return { id: c.id }
}
// The code typed on the page, by whoever was given ask: a pass for what it was shown for, or why not.
export function take(typed, ask) {
  clear()
  const c = codes.find((x) => x.id === String(ask))
  if (!c) throw Object.assign(new Error('That code is no longer good. Press the button again for a new one.'), { status: 409, code: 'codeOver' })
  if (String(typed || '').toUpperCase().replace(/[^A-Z0-9]/g, '') !== c.code) throw Object.assign(new Error('That isn\'t the code shown in the terminal for this.'), { status: 400, code: 'codeWrong' })
  // (Good once, whoever else asked for the same.)
  codes = codes.filter((x) => x.action !== c.action)
  const pass = randomUUID()
  grants.set(pass, { until: Date.now() + GRANT_MS, action: c.action })
  return pass
}
// passes: what a page has been given, as it sends them.
export function granted(passes, action) {
  for (const [k, g] of grants) if (g.until < Date.now()) grants.delete(k)
  const g = String(passes || '').split(',').slice(0, 20).map((p) => grants.get(p.trim())).find((x) => x?.action === action)
  if (!g) return false
  g.until = Date.now() + GRANT_MS
  return true
}

// With no Bridge AI app on this computer (npm start, Docker) there's no window of its to do what only
// you may do in (a bot's tokens, Create, a phone removed), and its page can't be told from a program's. So
// besides a phone paired and kept, the page takes a code: Bridge AI shows it in the terminal it runs in, you
// type it on the page (or where bridge-ai asks for it, in another terminal), and whoever typed it may do that
// one thing, for a quarter of an hour. Whoever asks has tries of their own (ask), so a program guessing never
// uses up yours. Only where there's a terminal to show it in (or a container's log): written to a file, any
// program here could read it.
import { randomInt, randomUUID } from 'node:crypto'
import fs from 'node:fs'

const CODE_MS = 10 * 60_000 // a code, from when it's shown
const GRANT_MS = 15 * 60_000 // the page that typed it, from when it last used it
const NEXT_MS = 60_000 // between one code and the next for the same thing
const TRIES = 5 // each asker's
const ASKS = 10 // askers a code
const LIVE = 6 // codes shown and good at once, each for something else
const inDocker = !!process.env.BRIDGE_DOCKER || fs.existsSync('/.dockerenv')
const inTerminal = process.stdout.isTTY === true || inDocker || process.env.BRIDGE_TEST_TERMINAL === '1'
export const shows = inTerminal
export const where = inDocker && !process.stdout.isTTY ? 'in its container\'s log (docker logs)' : 'in the terminal it runs in'
const codes = new Map() // what's asked for -> [{ digits, at, asks: Map(ask -> tries left) }], the newest last
const grants = new Map() // a page's pass -> { until, action }
const clear = () => { const now = Date.now(); for (const [k, l] of codes) { const good = l.filter((c) => now - c.at < CODE_MS); if (good.length) codes.set(k, good); else codes.delete(k) } }

// Shows a code for one thing (action), said as what: the one shown already, while it's good. Its asker's
// own id comes back, to take it with; { busy } while there are too many; null when there's nowhere to show one.
export function show(action, what, name = 'this computer') {
  if (!inTerminal) return null
  clear()
  const now = Date.now()
  const list = codes.get(action) || []
  let code = list.at(-1)
  if (!code || code.asks.size >= ASKS) {
    if (code && now - code.at < NEXT_MS) return { busy: true }
    // (Too many at once: the oldest makes room once whoever asked has had a while to type it.)
    if ([...codes.values()].flat().length >= LIVE) {
      const [k, l] = [...codes].sort((a, b) => a[1][0].at - b[1][0].at)[0]
      if (now - l[0].at < 2 * NEXT_MS) return { busy: true }
      l.shift()
      if (!l.length) codes.delete(k)
    }
    code = { digits: String(randomInt(0, 100_000_000)).padStart(8, '0'), at: now, asks: new Map() }
    codes.set(action, [...(codes.get(action) || []), code])
    const said = String(what).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').slice(0, 160) // eslint-disable-line no-control-regex
    console.log(`\nBridge AI on ${name} is asked, on its page or with bridge-ai in a terminal, to ${said}.\nIf that's you, type this code there: ${code.digits.slice(0, 4)} ${code.digits.slice(4)} (good for ten minutes, for that and nothing else). If it isn't, do nothing.\n`)
  }
  const id = randomUUID()
  code.asks.set(id, TRIES)
  return { id }
}
// The code typed on the page, by whoever was given ask: a pass for what it was shown for, or why not.
export function take(typed, ask) {
  clear()
  const said = String(typed || '').replace(/\D/g, '')
  const [action, list] = [...codes].find(([, l]) => l.some((c) => c.asks.has(String(ask)))) || []
  const code = list?.find((c) => c.asks.has(String(ask)))
  const left = code?.asks.get(String(ask)) || 0
  if (left <= 0) throw Object.assign(new Error('That code is no longer good. Press the button again for a new one, a minute after the last.'), { status: 409, code: 'codeOver' })
  if (said !== code.digits) {
    code.asks.set(String(ask), left - 1)
    throw Object.assign(new Error(left > 1 ? 'That isn\'t the code shown in the terminal for this.' : 'That isn\'t the code, five times now. Press the button again to have another go.'), { status: 400, code: left > 1 ? 'codeWrong' : 'codeOver' })
  }
  // (Good once, whoever else asked for the same.)
  const rest = list.filter((c) => c !== code)
  if (rest.length) codes.set(action, rest)
  else codes.delete(action)
  const pass = randomUUID()
  grants.set(pass, { until: Date.now() + GRANT_MS, action })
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

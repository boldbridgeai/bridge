// With no Bridge AI app on this computer (npm start, Docker) there's no window of its to do what only
// you may do in (a bot's tokens, Create), and its page can't be told from a program's. So besides a
// phone paired and kept, the page takes a code: Bridge AI shows it in the terminal it runs in, you type
// it on the page, and that page may for a quarter of an hour. Only where there's a terminal to show it
// in (or a container's log): written to a file, any program here could read it.
import { randomInt, randomUUID } from 'node:crypto'
import fs from 'node:fs'

const CODE_MS = 10 * 60_000 // a code, from when it's shown
const GRANT_MS = 15 * 60_000 // the page that typed it, from when it last used it
const NEXT_MS = 60_000 // between one code and the next
const TRIES = 5
const inDocker = !!process.env.BRIDGE_DOCKER || fs.existsSync('/.dockerenv')
const inTerminal = process.stdout.isTTY === true || inDocker || process.env.BRIDGE_TEST_TERMINAL === '1'
export const where = inDocker && !process.stdout.isTTY ? 'in its container\'s log (docker logs)' : 'in the terminal it runs in'
let code = null // { digits, at, left }
const grants = new Map() // a page's pass -> until

// Shows a code for what's asked for (the one shown already, while it's good): false when there's nowhere to.
export function show(what, name = 'this computer') {
  if (!inTerminal) return false
  const now = Date.now()
  if (code && now - code.at < (code.left > 0 ? CODE_MS : NEXT_MS)) return true
  code = { digits: String(randomInt(0, 100_000_000)).padStart(8, '0'), at: now, left: TRIES }
  const said = String(what).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').slice(0, 160) // eslint-disable-line no-control-regex
  console.log(`\nBridge AI's page on ${name} asks to ${said}.\nIf that's you, type this code there: ${code.digits.slice(0, 4)} ${code.digits.slice(4)} (good for ten minutes). If it isn't, do nothing.\n`)
  return true
}
// The code typed on the page: its pass, or why not.
export function take(typed) {
  const said = String(typed || '').replace(/\D/g, '')
  if (!code || code.left <= 0 || Date.now() - code.at > CODE_MS) throw Object.assign(new Error('That code is no longer good. Press the button again for a new one, a minute after the last.'), { status: 409, code: 'codeOver' })
  if (said !== code.digits) {
    code.left--
    throw Object.assign(new Error(code.left > 0 ? 'That isn\'t the code shown in the terminal.' : 'That isn\'t the code, five times now. Press the button again in a minute for a new one.'), { status: 400, code: code.left > 0 ? 'codeWrong' : 'codeOver' })
  }
  code = null
  const pass = randomUUID()
  grants.set(pass, Date.now() + GRANT_MS)
  return pass
}
export function granted(pass) {
  for (const [k, until] of grants) if (until < Date.now()) grants.delete(k)
  if (typeof pass !== 'string' || !grants.has(pass)) return false
  grants.set(pass, Date.now() + GRANT_MS)
  return true
}

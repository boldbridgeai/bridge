// What Bridge AI itself is allowed on a Mac, kept clear of what Bridge AI Screen holds (main.js
// keepOwnGrantsOff). Every agent Bridge AI starts runs as Bridge AI's, as far as macOS is concerned
// (it counts a program as the app responsible for it, as one started in Terminal counts as
// Terminal's), so Screen Recording, Accessibility or Input Monitoring left on Bridge AI would be the
// agent's to use. Bridge AI's own features use Bridge AI Screen for them (screenhelper.js), so Bridge
// AI never needs them, and has them taken off:
//   moving    the first time a version with Bridge AI Screen runs, all four of macOS's answers for
//             Bridge AI (ScreenCapture, Accessibility, PostEvent, ListenEvent) are forgotten, by its
//             own bundle id (tccutil reset <service> <id>: no password, no other app touched).
//             Said, when it had any of them on: what moved, and that Bridge AI Screen is asked when a
//             feature first needs it.
//   after     Screen Recording or Accessibility on for Bridge AI again (looked at without asking:
//             only someone turning it on in System Settings does that, as a program run under
//             Bridge AI asked for it, and macOS named Bridge AI in its question) is taken off again,
//             and said.
// Nothing is ever turned on here. Input Monitoring and PostEvent can't be looked at from the app
// without a helper of its own running as Bridge AI, so they're forgotten when moving only.
// check({ id, screen(), accessibility(), tccutil(args) -> Promise<bool>, file, version }): resolves
// { said, title, body, log, reset } when anything was taken off, else null.
const fs = require('node:fs')
const path = require('node:path')

const SERVICES = { screen: ['ScreenCapture'], accessibility: ['Accessibility', 'PostEvent'], listen: ['ListenEvent'] }
const NAMES = { screen: 'Screen Recording', accessibility: 'Accessibility', listen: 'Input Monitoring' }
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

const read = (file) => { try { const v = JSON.parse(fs.readFileSync(file, 'utf8')); return v && typeof v === 'object' ? v : {} } catch { return {} } }
function write(file, v) {
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`, { mode: 0o600 }) } catch { /* said next time */ }
}

async function check({ id, screen = () => false, accessibility = () => false, tccutil, file, version = null, now = () => new Date().toISOString() }) {
  if (!id || typeof tccutil !== 'function') return null
  const kept = read(file)
  const on = { screen: !!safe(screen), accessibility: !!safe(accessibility) }
  const moving = !kept.moved
  const kinds = moving ? ['screen', 'accessibility', 'listen'] : Object.keys(on).filter((k) => on[k])
  if (!kinds.length) return null
  const reset = []
  for (const k of kinds) for (const s of SERVICES[k]) if (await Promise.resolve(tccutil(['reset', s, id])).catch(() => false)) reset.push(s)
  const had = Object.keys(on).filter((k) => on[k]).map((k) => NAMES[k])
  write(file, { ...kept, ...(moving ? { moved: version || true, movedAt: now() } : {}), last: { at: now(), reset, had } })
  if (moving && !had.length) return { said: false, reset, log: `Bridge AI Screen holds Screen Recording, Accessibility and Input Monitoring from now on: macOS's answers for Bridge AI itself (${id}) were cleared (${reset.join(', ') || 'none to clear'}).` }
  const what = list(had)
  if (moving) {
    return {
      said: true, reset,
      title: `${what} moved to Bridge AI Screen`,
      body: `So agents can't use ${had.length > 1 ? 'them' : 'it'}, Bridge AI's screen and keyboard features now run in its helper, Bridge AI Screen. macOS asks about it the first time one needs it.`,
      log: `${what} taken off Bridge AI itself (${id}: ${reset.join(', ')}): Bridge AI Screen holds ${had.length > 1 ? 'them' : 'it'} for Bridge AI's own features, and agents, which run as Bridge AI, don't.`,
    }
  }
  return {
    said: true, reset,
    title: `Bridge AI took ${what} off itself`,
    body: `It was turned on for Bridge AI, which agents run as, after a program Bridge AI started asked for it. Bridge AI's own features use Bridge AI Screen; turn on that one when a feature asks.`,
    log: `${what} was on for Bridge AI itself (${id}) and was taken off again (${reset.join(', ')}): something run under Bridge AI asked macOS for it, and it was turned on in System Settings.`,
  }
}
function safe(fn) { try { return fn() } catch { return false } }

module.exports = { check, SERVICES }

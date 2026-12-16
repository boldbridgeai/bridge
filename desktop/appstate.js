// What the app alone decides and keeps from one run to the next:
//   handed       which of Screen Recording, Accessibility and Input Monitoring Bridge AI has handed
//                to Bridge AI Screen (owngrants.js): from then on Bridge AI's own is taken off unless
//                Bridge AI Screen answers without it while it's on for Bridge AI (left on, and said),
//                or the person chose to keep it (tied); one Bridge AI Screen doesn't answer for, after
//                the first moments of a run, is taken off and said. Only ever grows.
//   suspects     when, in the last 30 days, a reset of Bridge AI's own seemed to take one off Bridge
//                AI Screen too (a checked probe just after): two ask the person (owngrants.js ask)
//   tied         which ones the person chose, at the computer, to keep on Bridge AI itself (main.js
//                bridge:screen-tied: never while an agent has the screen with nobody at it, never
//                set by a program); Clear Bridge AI's Entry Again in Settings takes one out
//   pendingSince when the hand-over started waiting for you, to say so if it's still waiting a day on
//   managedSaid  which ones a management profile keeps on Bridge AI, said once already
//   control      "Let my other devices control this computer", as you chose it in the app itself
//                (remote.js): what the app lets the server press keys for
// Kept twice, each where no other program can write it:
//   - in a file sealed by safeStorage (macOS's Keychain key; windowauth.js keeps the app's keys the
//     same way), for this data folder and this app profile (profile, userData): another program can't
//     make one up or change one without macOS asking, but could delete it or put an older copy back;
//   - with Bridge AI Screen, which keeps it in the keychain as an item of its own and answers only the
//     Bridge AI app (keeper: screenhelper.js kept/keep, native/bridgescreen.swift): what an older
//     copy of the file is checked against. Each save counts up (n): the newer of the two wins, and
//     what's been handed is never forgotten (both put together).
// Until it's been checked with Bridge AI Screen this run (trusted), only the safe answers are taken
// from it. Damaged (taken as every one handed, control off, and written so): a file that doesn't open
// or isn't for this data folder and profile; on an install that kept one before, none kept with Bridge
// AI Screen; or main.js says so (Bridge AI Screen out of reach too long to check it).
const fs = require('node:fs')
const path = require('node:path')

const GROUPS = ['screen', 'accessibility', 'listen']
const union = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])]
function joinHanded(a, b) {
  const out = {}
  for (const g of GROUPS) { const x = Number(a?.[g]) || 0, y = Number(b?.[g]) || 0; if (x || y) out[g] = x && y ? Math.min(x, y) : x || y }
  return out
}

function stateAt(file, safeStorage, { profile = null, userData = null, now = Date.now } = {}) {
  const can = (() => { try { return !!safeStorage?.isEncryptionAvailable() } catch { return false } })()
  let v = {}
  let damaged = false
  let there = false
  let trusted = false
  let keeper = null
  try { there = fs.lstatSync(file) != null } catch { /* none kept here */ }
  const ours = (j) => j && typeof j === 'object' && !Array.isArray(j) && (!profile || j.profile === profile) && (!userData || j.userData === userData)
  if (there) {
    try {
      if (!can) throw new Error('no keychain')
      const j = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))
      if (!ours(j)) throw new Error('not this data folder\'s, or this profile\'s')
      v = j
    } catch { damaged = true }
  }
  const sealed = () => JSON.stringify({ ...v, profile, userData })
  const saveFile = () => {
    if (!can) return false
    const tmp = `${file}.${process.pid}.${now()}.tmp`
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(tmp, safeStorage.encryptString(sealed()), { mode: 0o600, flag: 'wx' })
      fs.renameSync(tmp, file)
      there = true
      return true
    } catch { try { fs.rmSync(tmp, { force: true }) } catch { /* none */ } return false }
  }
  const saveKept = () => (keeper && trusted ? Promise.resolve(keeper.keep(sealed())).catch(() => false) : Promise.resolve(false))
  const save = () => { v.n = (Number(v.n) || 0) + 1; const ok = saveFile(); saveKept(); return ok }
  const breakDown = () => {
    damaged = true
    v = { ...v, handed: Object.fromEntries(GROUPS.map((g) => [g, Number(v.handed?.[g]) || now()])), control: false }
    save()
  }
  return {
    get: (k) => v[k],
    set(k, x) { if (x === undefined) delete v[k]; else v[k] = x; return save() },
    get damaged() { return damaged },
    get trusted() { return trusted },
    get kept() { return can },
    // Checked with Bridge AI Screen's copy (keeper: { kept, keep }): 'ok', 'damaged', or 'unknown'
    // when Bridge AI Screen can't be asked now.
    async confirm(k) {
      keeper = k
      const r = await Promise.resolve(k.kept()).catch(() => null)
      if (!r) return trusted ? 'ok' : 'unknown'
      let K = null
      if (typeof r.v === 'string') { try { K = JSON.parse(r.v) } catch { K = false } }
      trusted = true
      if (K === false || (K && !ours(K))) { breakDown(); return 'damaged' }
      if (!K) {
        // None kept with Bridge AI Screen: a new install (or one from before this kept it) has none
        // in the file either; one that had a file has had Bridge AI Screen's taken away.
        if (there || damaged) { breakDown(); return 'damaged' }
        save()
        return 'ok'
      }
      const kn = Number(K.n) || 0, vn = Number(v.n) || 0
      const newer = kn >= vn || damaged ? K : v
      const was = JSON.stringify(v)
      const mine = damaged ? {} : v
      const firstPending = [K.pendingSince, mine.pendingSince].map(Number).filter((x) => x > 0)
      // (Put together: what's been handed and said only grows; control stays off if either says
      // off, unless Bridge AI Screen's is the newer; waiting since the earlier.)
      v = {
        ...newer,
        handed: joinHanded(K.handed, mine.handed),
        managedSaid: union(K.managedSaid, mine.managedSaid),
        control: kn >= vn ? K.control : (K.control === false || mine.control === false ? false : mine.control),
        ...(firstPending.length ? { pendingSince: Math.min(...firstPending) } : {}),
        n: Math.max(kn, vn),
      }
      if (v.control === undefined) delete v.control
      delete v.profile
      delete v.userData
      if (damaged) { damaged = false }
      if (was !== JSON.stringify(v) || kn !== vn) save()
      return 'ok'
    },
    // Taken as damaged (Bridge AI Screen out of reach too long to check this against).
    damage() { breakDown() },
  }
}

module.exports = { stateAt, joinHanded }

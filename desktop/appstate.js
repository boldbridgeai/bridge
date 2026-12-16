// What the app alone decides and keeps from one run to the next:
//   handed       which of Screen Recording, Accessibility and Input Monitoring Bridge AI has handed
//                to Bridge AI Screen (owngrants.js): from then on Bridge AI's own is taken off unless
//                Bridge AI Screen answers without it while it's on for Bridge AI (left on, and said),
//                or the person chose to keep it (tied); one Bridge AI Screen doesn't answer for, after
//                the first moments of a run, is taken off and said. Only ever grows.
//   suspects     when, in the last 30 days, a reset of Bridge AI's own seemed to take one off Bridge
//                AI Screen too (a checked probe just after): two ask the person (owngrants.js ask)
//   tied         which ones the person chose, at the computer, to keep on Bridge AI itself (owngrants.js
//                choose: Touch ID or the login password, never while an agent has the screen with
//                nobody at it or while Bridge AI's own Accessibility may be on, never set by a
//                program); Clear Bridge AI's Entry Again in Settings takes one out. Saved in both
//                copies (saveBoth) before it's said done; on checking, one counts only where both
//                copies have it, and an older copy bringing one back that the newer cleared is damage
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

function stateAt(file, safeStorage, { profile = null, userData = null, now = Date.now, retryMs = 5000 } = {}) {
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
  // Bridge AI Screen's copy: tried again a few times (every few seconds, the latest each time) when it
  // isn't saved; keptN is the save it has.
  let keptN = null
  let retry = null
  const keepNow = async () => {
    if (!keeper || !trusted) return false
    const n = v.n
    const ok = await Promise.resolve(keeper.keep(sealed())).catch(() => false) === true
    if (ok && (keptN == null || n > keptN)) keptN = n
    return ok && keptN >= v.n
  }
  // (behind: a narrowing, Clear or Try Again, not yet in Bridge AI Screen's copy: tried again for the
  // rest of the run, every few seconds, until it is; said meanwhile: main.js.)
  let behind = false
  const saveKept = (tries = 6) => {
    clearTimeout(retry)
    if (!keeper || !trusted) return Promise.resolve(false)
    return keepNow().then((ok) => {
      if (ok) behind = false
      else if (behind || tries > 1) { retry = setTimeout(() => saveKept(behind ? tries : tries - 1), retryMs); retry.unref?.() }
      return ok
    })
  }
  const save = () => { v.n = (Number(v.n) || 0) + 1; const ok = saveFile(); saveKept(); return ok }
  const breakDown = () => {
    damaged = true
    v = { ...v, handed: Object.fromEntries(GROUPS.map((g) => [g, Number(v.handed?.[g]) || now()])), control: false }
    save()
  }
  let why = null
  let checking = null
  return {
    get: (k) => v[k],
    set(k, x) { if (x === undefined) delete v[k]; else v[k] = x; return save() },
    // Set and saved in both copies (the file, and Bridge AI Screen's, tried again a few times): true
    // only once both have it. undo: when Bridge AI Screen's copy doesn't take it (a widening: Keep),
    // what was there before is put back, in memory and the file, so "not kept" is so. Otherwise (a
    // narrowing: Clear, Try Again) it stays, and Bridge AI Screen's copy is tried again for the rest
    // of the run until it has it (behind).
    async saveBoth(changes, { tries = 3, gap = 1000, undo = false } = {}) {
      const was = Object.fromEntries(Object.keys(changes || {}).map((k) => [k, v[k]]))
      for (const [k, x] of Object.entries(changes || {})) { if (x === undefined) delete v[k]; else v[k] = x }
      v.n = (Number(v.n) || 0) + 1
      const fileOk = saveFile()
      clearTimeout(retry)
      for (let i = 0; i < tries; i++) {
        if (await keepNow()) return fileOk
        if (i < tries - 1) await new Promise((r) => setTimeout(r, gap))
      }
      if (undo) {
        for (const [k, x] of Object.entries(was)) { if (x === undefined) delete v[k]; else v[k] = x }
        save()
        return false
      }
      behind = true
      saveKept()
      return false
    },
    // A Clear or Try Again not yet in Bridge AI Screen's copy (it may come back until it is).
    get behind() { return behind },
    // Why it was taken as damaged, for the app's log.
    get why() { return why },
    get damaged() { return damaged },
    get trusted() { return trusted },
    get kept() { return can },
    // Checked with Bridge AI Screen's copy (keeper: { kept, keep }): 'ok', 'damaged', or 'unknown'
    // when Bridge AI Screen can't be asked now.
    confirm(k) {
      // (One check at a time: a second asked while one runs gets that one's answer.)
      checking ||= this.confirmNow(k).finally(() => { checking = null })
      return checking
    },
    async confirmNow(k) {
      keeper = k
      const r = await Promise.resolve(k.kept()).catch(() => null)
      if (!r) return trusted ? 'ok' : 'unknown'
      let K = null
      if (typeof r.v === 'string') { try { K = JSON.parse(r.v) } catch { K = false } }
      trusted = true
      if (K === false || (K && !ours(K))) { why = 'Bridge AI Screen\'s copy isn\'t this data folder\'s'; breakDown(); return 'damaged' }
      if (!K) {
        // None kept with Bridge AI Screen: a new install (or one from before this kept it) has none
        // in the file either; one that had a file has had Bridge AI Screen's taken away.
        if (there || damaged) { why = 'none kept with Bridge AI Screen, though this install had kept one'; breakDown(); return 'damaged' }
        save()
        return 'ok'
      }
      const kn = Number(K.n) || 0, vn = Number(v.n) || 0
      const newer = kn >= vn || damaged ? K : v
      // Kept on Bridge AI (tied, the person's choice) only where both copies have it, so Clear holds
      // once either has it. The file older than Bridge AI Screen's copy and bringing back one that
      // copy had cleared was put back by something: taken as damaged, and said. (Bridge AI Screen's
      // copy older, a Clear that reached only the file, is just that: it's cleared in both.)
      const tiedK = K.tied && typeof K.tied === 'object' ? K.tied : {}
      const tiedV = !damaged && v.tied && typeof v.tied === 'object' ? v.tied : {}
      if (!damaged && vn < kn && Object.keys(tiedV).some((g) => tiedV[g] && !tiedK[g])) { why = 'an older copy of it was put back, bringing back a permission kept on Bridge AI that had been cleared'; breakDown(); return 'damaged' }
      const tiedBoth = Object.fromEntries(Object.keys(tiedK).filter((g) => tiedK[g] && tiedV[g]).map((g) => [g, Math.max(Number(tiedK[g]) || 0, Number(tiedV[g]) || 0)]))
      const was = JSON.stringify(v)
      const mine = damaged ? {} : v
      const firstPending = [K.pendingSince, mine.pendingSince].map(Number).filter((x) => x > 0)
      // (Put together: what's been handed and said only grows; control stays off if either says
      // off, unless Bridge AI Screen's is the newer; waiting since the earlier.)
      v = {
        ...newer,
        handed: joinHanded(K.handed, mine.handed),
        managedSaid: union(K.managedSaid, mine.managedSaid),
        tied: tiedBoth,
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

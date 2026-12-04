// What the app alone decides and keeps from one run to the next, sealed by safeStorage (macOS's
// Keychain, Windows' DPAPI, a Linux secret service) as the app's keys are (windowauth.js), so no
// other program can make one up or change it: agents run as Bridge AI's and can write its data
// folder, but can't open or seal this without asking macOS, naming the program asking.
//   handed       which of Screen Recording, Accessibility and Input Monitoring Bridge AI has handed
//                to Bridge AI Screen (owngrants.js): from then on Bridge AI's own is always taken off,
//                whether Bridge AI Screen answers or not
//   pendingSince when the hand-over started waiting for you, to say so if it's still waiting a day on
//   managedSaid  which ones a management profile keeps on Bridge AI, said once already
//   control      "Let my other devices control this computer", as turned on in the app's own window
//                (remote.js): what the app lets the server press keys for
// A file there that doesn't open (damaged, made up, sealed for another data folder, or the keychain
// unavailable this time) is damaged: whoever reads it takes the safe answer (handed: all of them;
// control: off), and the next save writes a good one. One that isn't there is a new start.
const fs = require('node:fs')
const path = require('node:path')

function stateAt(file, safeStorage, { profile = null } = {}) {
  const can = (() => { try { return !!safeStorage?.isEncryptionAvailable() } catch { return false } })()
  let v = {}
  let damaged = false
  let there = false
  try { there = fs.lstatSync(file) != null } catch { /* a new start */ }
  if (there) {
    try {
      if (!can) throw new Error('no keychain')
      const j = JSON.parse(safeStorage.decryptString(fs.readFileSync(file)))
      if (!j || typeof j !== 'object' || Array.isArray(j) || (profile && j.profile !== profile)) throw new Error('not this data folder\'s')
      v = j
    } catch { damaged = true }
  }
  const save = () => {
    if (!can) return false
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(tmp, safeStorage.encryptString(JSON.stringify({ ...v, profile })), { mode: 0o600, flag: 'wx' })
      fs.renameSync(tmp, file)
      damaged = false
      return true
    } catch { try { fs.rmSync(tmp, { force: true }) } catch { /* none */ } return false }
  }
  return {
    get: (k) => v[k],
    set(k, x) { if (x === undefined) delete v[k]; else v[k] = x; return save() },
    get damaged() { return damaged },
    get kept() { return can },
  }
}

module.exports = { stateAt }

// Numbers that take a while to work out (a year of agents' logs), kept as they last were, so a page
// that shows them opens at once: what's kept is given straight away, and when it's older than ttl it's
// worked out again behind it (updating), for the page's next look. Only the first time ever, and when
// asked to (force: Refresh), does anyone wait. Kept in the data folder's insights/, readable by you
// only, written whole or not at all, so it's there after Bridge AI starts again too.
//
//   kept(name, work, { ttl, v, still }).get({ force }) -> { value, at, updating, behind }
//
// work({ quiet, last }): works it out; quiet: nobody is waiting for it; last: the value kept, or null.
// v: how it's worked out, one more when that changes, so what's kept from before isn't shown. behind:
// why it couldn't be worked out again last time (the error), while an older one is still shown: the
// page says so. still(value): whether what's kept can still be shown (another day's "today" can't).
import fs from 'node:fs'
import path from 'node:path'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'

const AGAIN = 60 * 1000 // after one that failed, not tried again behind a page before this

export function kept(name, work, { ttl = 10 * 60 * 1000, v = 1, still = () => true } = {}) {
  const file = () => dataFile('insights', `${name}.json`)
  let hit // undefined: not looked for yet; null: none
  let going = null
  let behind = null // { error, at }
  const look = () => {
    if (hit !== undefined) return hit
    hit = null
    try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); if (j && j.v === v && Number.isFinite(j.at) && j.value && typeof j.value === 'object') hit = { at: Math.min(j.at, Date.now()), value: j.value } } catch { /* none, or not one of ours: worked out afresh */ }
    return hit
  }
  // (One at a time: asked for again meanwhile, it's the same one.)
  const run = (quiet) => {
    going ||= (async () => {
      try {
        const value = await work({ quiet, last: look()?.value || null })
        hit = { at: Date.now(), value }
        behind = null
        try { ensureDir(path.dirname(file())); writeFileAtomic(file(), JSON.stringify({ v, ...hit }), { mode: 0o600 }) } catch { /* shown from memory until the disk takes it */ }
        return hit
      } catch (error) { behind = { error, at: Date.now() }; throw error } finally { going = null }
    })()
    return going
  }
  return {
    async get({ force = false } = {}) {
      const is = look()
      if (force || !is || !still(is.value)) return { ...(await run(false)), updating: false, behind: null }
      if (Date.now() - is.at >= ttl && !going && !(behind && Date.now() - behind.at < AGAIN)) run(true).catch(() => {})
      return { ...is, updating: !!going, behind: behind?.error || null }
    },
    // Whatever there is, never waited for (null: none yet, and it's being worked out).
    now() {
      const is = look()
      if ((!is || Date.now() - is.at >= ttl) && !going && !(behind && Date.now() - behind.at < AGAIN)) run(true).catch(() => {})
      return { value: is?.value || null, updating: !!going }
    },
    // Ahead of time, with nobody looking: when it's older than this.
    renew: async (age = ttl) => { const is = look(); if (!is || Date.now() - is.at >= age) await run(true) },
    at: () => look()?.at || 0,
  }
}

// Room left on the disk a meeting is recorded to (the data folder's), for meetings.js: looked at as
// a recording starts and every few seconds while it records, so a disk filling up is said before it's
// full and the recording stops by itself, keeping what was recorded, rather than failing to write.
//   low    under LOW_BYTES: said on the recording bar, the floating card and the meeting's page
//   full   under FULL_BYTES: a recording stops (one doesn't start), saying so
// A meeting's sound is small (Opus: about 11 MB an hour for each of your mic and the call; WAV,
// without ffmpeg, about 115 MB), a video of the screen much bigger, so a gigabyte is warning enough,
// and 250 MB keeps room for the transcript, the notes and the system's own.
// BRIDGE_TEST_DISK_FREE (tests only, with BRIDGE_FIX_DRYRUN): a file holding the bytes free,
// read at each look in place of the disk's own figure, so a test can fill a disk without filling one.
import fs from 'node:fs'
import fsp from 'node:fs/promises'

export const LOW_BYTES = 1024 ** 3
export const FULL_BYTES = 250 * 1024 ** 2
const STAND_IN = process.env.BRIDGE_FIX_DRYRUN ? process.env.BRIDGE_TEST_DISK_FREE || null : null

// Bytes free for this app on the disk dir is on, or null when it can't be told.
export async function free(dir) {
  if (STAND_IN) {
    try { const n = Number(fs.readFileSync(STAND_IN, 'utf8').trim()); return Number.isFinite(n) && n >= 0 ? n : null } catch { return null }
  }
  const s = await fsp.statfs(dir).catch(() => null)
  return s ? Number(s.bavail) * Number(s.bsize) : null
}

// The same at once, for what can't wait (a recording starting).
export function freeNow(dir) {
  if (STAND_IN) {
    try { const n = Number(fs.readFileSync(STAND_IN, 'utf8').trim()); return Number.isFinite(n) && n >= 0 ? n : null } catch { return null }
  }
  try { const s = fs.statfsSync(dir); return Number(s.bavail) * Number(s.bsize) } catch { return null }
}

const roomOf = (n) => ({ free: n, low: n != null && n < LOW_BYTES, full: n != null && n < FULL_BYTES })
// { free, low, full } for dir now; free null (and neither) when it can't be told.
export const room = async (dir) => roomOf(await free(dir))
export const roomNow = (dir) => roomOf(freeNow(dir))

// "180 MB", "1.4 GB": the room left, as it's said.
export const size = (n) => (n == null ? '' : n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${Math.max(0, Math.round(n / 1024 ** 2))} MB`)

// A write that failed for want of room.
export const noRoom = (e) => e?.code === 'ENOSPC' || e?.code === 'EDQUOT' || /No space left on device|Disk quota exceeded/i.test(String(e?.message || e || ''))

// Which of these folders a path is in (or is), however it's spelled: through a link, in another case
// where the disk takes either, with "..", or by another way to the same disk (macOS's
// /System/Volumes/Data). The disk is asked: each folder on the way up is the same one, or isn't.
// A path that isn't there is asked of the nearest folder above it that is.
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { DATA } from './paths.js'

// What Bridge AI keeps out of, whoever asks: its own folder, which holds the keys your devices' links are
// made with, your keys' folders, and what you deleted (trash.js).
export const KEPT_OUT = [DATA, ...['.ssh', '.gnupg', path.join('Library', 'Keychains')].map((d) => path.join(os.homedir(), d))]
export const DELETED = ['', 'meetings', 'boards', 'dictations'].map((d) => path.join(DATA, d, '.trash'))

const idOf = async (p) => { const s = await fsp.stat(p, { bigint: true }).catch(() => null); return s?.ino ? `${s.dev}:${s.ino}` : null }
async function realOf(p) {
  for (let at = path.resolve(p); ; at = path.dirname(at)) {
    const real = await fsp.realpath(at).catch(() => null)
    if (real || path.dirname(at) === at) return real || at
  }
}
const under = (p, dir) => p === dir || p.startsWith(dir.endsWith(path.sep) ? dir : dir + path.sep)
export async function holding(p, dirs) {
  const real = await realOf(p)
  const up = [real]
  while (path.dirname(up.at(-1)) !== up.at(-1)) up.push(path.dirname(up.at(-1)))
  const [on, ids, reals] = await Promise.all([up, dirs].map((x) => Promise.all(x.map(idOf))).concat(Promise.all(dirs.map((d) => fsp.realpath(d).catch(() => path.resolve(d))))))
  return dirs.filter((d, i) => (ids[i] && on.includes(ids[i])) || under(real, reals[i]))
}

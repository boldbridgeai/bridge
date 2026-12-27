// Which of the disks in /Volumes are yours to open or back up to, for Studio's Locations (explorer.js)
// and Back Up & Move (backupfolder.js), as macOS itself says and never by a look inside one: not the
// system's own parts (Recovery and the like, which macOS keeps out of Finder too), nor an app's
// installer, a disk image opened to be read only. A disk that can only be read (a CD, a Windows drive)
// is still one of yours. A folder of a test's stands in for /Volumes with BRIDGE_VOLUMES, and what macOS
// says about what's in it with BRIDGE_TEST_DISKS, a folder with what mount and hdiutil print.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { IS_MAC } from './paths.js'

export const VOLUMES = process.env.BRIDGE_VOLUMES || '/Volumes'
const SYSTEM_VOLUMES = ['Recovery', 'Preboot', 'VM', 'Update', 'xarts', 'iSCPreboot', 'Hardware', 'Macintosh HD', 'Macintosh HD - Data']

// What `mount` prints, a disk a line: [where it is, what macOS says of it].
const mounts = (said) => [...String(said).matchAll(/^.+? on (\/.+) \(([^()]*)\)$/gm)].map((m) => [m[1], m[2].split(', ')])
// The disks macOS keeps out of Finder (nobrowse), such as its own system parts, which can have any name.
export const hiddenDisks = (said) => new Set(mounts(said).filter(([, is]) => is.includes('nobrowse')).map(([dir]) => dir))
// The disk images open just now that can't be written to, from what `hdiutil info` prints: each image's
// own part, with where its disks are at the ends of its last lines.
export const readOnlyImages = (said) => new Set(String(said).split(/^=+$/m).filter((x) => /^writeable\s*:\s*false\s*$/im.test(x)).flatMap((x) => [...x.matchAll(/^\/dev\/[^\t\n]+\t[^\t\n]*\t(\/.+)$/gm)].map((m) => m[1])))

const ask = (cmd, args) => new Promise((done) => {
  if (process.env.BRIDGE_TEST_DISKS) return fs.readFile(path.join(process.env.BRIDGE_TEST_DISKS, path.basename(cmd)), 'utf8', (e, out) => done(e ? '' : out))
  if (!IS_MAC || process.env.BRIDGE_VOLUMES) return done('')
  execFile(cmd, args, { timeout: 5000, maxBuffer: 4 * 1024 * 1024 }, (e, out) => done(e ? '' : String(out)))
})
// Whether a disk there isn't one of yours, by its path: (path) => true for one to leave out. With
// nothing said by macOS (it couldn't be asked), by its name alone.
export async function notYours() {
  const said = await ask('/sbin/mount', [])
  const out = hiddenDisks(said)
  // (Asked only when a disk here can't be written to.)
  if (mounts(said).some(([dir, is]) => dir.startsWith(VOLUMES + path.sep) && is.includes('read-only') && !out.has(dir))) for (const dir of readOnlyImages(await ask('/usr/bin/hdiutil', ['info']))) out.add(dir)
  return (dir) => {
    const name = path.basename(dir)
    return name.startsWith('.') || /^com\.apple\./.test(name) || (IS_MAC && SYSTEM_VOLUMES.includes(name)) || out.has(dir)
  }
}

// What Settings › You › Appearance asks of this computer (src/wallpaper.js, src/termFont.js): the
// Mac's desktop picture, as a small JPEG, for the wallpaper; and every monospace font installed, for
// the terminal's font. Both are read, never changed, and ask macOS for nothing: the picture's file is
// found through AppKit in osascript (no Apple Events to another app, so no question about it) and
// made smaller by sips, and the fonts are listed by AppKit (fontconfig on Linux).
const { execFile } = require('node:child_process')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const run = (cmd, args) => new Promise((resolve) => {
  execFile(cmd, args, { timeout: 10000, maxBuffer: 4 * 1024 * 1024 }, (err, out) => resolve(err ? null : String(out)))
})
const jxa = (src) => run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', src])

// The main screen's desktop picture.
const PICTURE = 'ObjC.import("AppKit"); const s = $.NSScreen.mainScreen; const u = s.isNil() ? null : $.NSWorkspace.sharedWorkspace.desktopImageURLForScreen(s); (u && !u.isNil() && !u.path.isNil()) ? u.path.js : ""'
// known: the picture the page has already (its key, below): none is made again if it's the same.
async function desktopPicture({ known = null } = {}) {
  if (process.platform !== 'darwin') return { error: 'The desktop picture is only on a Mac.' }
  const file = (await jxa(PICTURE))?.trim()
  if (!file) return { error: "This Mac didn't say which picture is on its desktop." }
  let st
  try { st = fs.statSync(file) } catch { return { error: "This Mac's desktop picture can't be read." } }
  if (!st.isFile()) return { error: "This Mac's desktop isn't one picture (a folder of them, or a moving one), so it can't be used. Pick a picture instead." }
  // Which picture, as it is now (where it is never leaves this computer, nor the page: only this).
  const key = crypto.createHash('sha256').update(`${file}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 24)
  if (known === key) return { same: true, key }
  const out = path.join(os.tmpdir(), `bridge-desktop-${process.pid}-${crypto.randomBytes(4).toString('hex')}.jpg`)
  try {
    await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', '960', file, '--out', out])
    const data = fs.readFileSync(out)
    if (!data.length) throw new Error('empty')
    return { key, data: data.toString('base64') }
  } catch {
    return { error: "This Mac's desktop picture couldn't be made into one Bridge AI can show (a moving one can't). Pick a picture instead." }
  } finally {
    fs.rm(out, { force: true }, () => {})
  }
}

// Every installed font whose letters are all one width, by family (none whose name starts with a
// dot: the system's own, hidden ones).
const FIXED = 'ObjC.import("AppKit"); const n = $.NSFontManager.sharedFontManager.availableFontNamesWithTraits($.NSFixedPitchFontMask); const out = new Set(); for (let i = 0; i < n.count; i++) { const f = $.NSFont.fontWithNameSize(n.objectAtIndex(i), 12); if (!f.isNil()) out.add(f.familyName.js) } JSON.stringify([...out])'
let fonts = null
function monoFonts() {
  fonts ||= (async () => {
    let list = []
    if (process.platform === 'darwin') { try { list = JSON.parse((await jxa(FIXED)) || '[]') } catch { list = [] } }
    else if (process.platform === 'linux') list = String((await run('fc-list', [':spacing=mono', 'family'])) || '').split('\n').map((l) => l.split(',')[0].trim())
    return [...new Set(list.filter((x) => typeof x === 'string' && x && !x.startsWith('.') && x.length <= 60))].sort()
  })()
  return fonts
}

module.exports = { desktopPicture, monoFonts }

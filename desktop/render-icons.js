// Renders the app icon (build/icon.png; electron-builder makes the macOS, Windows and Linux formats
// from it), the web app's home-screen icons, and Bridge AI's in the menu bar (desktop/menubar.js).
//   public/icon.svg       the full app icon: a rounded tile with Apple's standard margin and shadow
//                         already drawn in, so it's rendered edge to edge, not shrunk again.
//   public/mark.svg       the tile alone, for home-screen icons, which should fill their square; its
//                         sphere alone, for the system tray on Windows and Linux.
//   desktop/tray/menubar.svg  the menu bar's glyph on a Mac: black on clear, a template image that
//                         macOS colours for a light or dark menu bar.
const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const path = require('node:path')

const PUB = path.join(__dirname, '..', 'public')
const BUILD = path.join(__dirname, 'build')
const TRAY = path.join(__dirname, 'tray')
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8')

// On Linux the icons are drawn in software: a build machine's virtual display (xvfb) can't always
// start Chromium's graphics, and the capture then fails ("UnknownVizError").
if (process.platform === 'linux') app.disableHardwareAcceleration()

// The mark's sphere without its tile, its glow around it or its shadow under it, cut to the sphere:
// the tray's icon. (A mark drawn some other way: the whole mark, tile and all.)
function sphereOf(svg) {
  const out = svg.replace(/viewBox="100 100 824 824"/, 'viewBox="218 218 588 588"')
    .replace(/<rect x="100" y="100" width="824" height="824" rx="185" fill="url\(#bg\)"\/>/, '')
    .replace(/<rect x="101\.5"[^>]*\/>/, '')
    .replace('<g clip-path="url(#pc)">', '<g>')
    .replace(/<circle cx="512" cy="512" r="340" fill="url\(#halo\)"\/>/, '')
    .replace(/<ellipse cx="512" cy="790"[^>]*\/>/, '')
  return /"url\(#(bg|halo|rim)\)"|clip-path="url\(#pc\)"/.test(out) || !out.includes('viewBox="218 218 588 588"') ? svg : out
}

// The menu bar's and the tray's picture while agents or tools are at work: the same, with a small dot at
// its lower right. The Mac's one colour glyph is clear around it, so it reads at 18 points; the
// coloured sphere has a light ring there (desktop/menubar.js).
function atWork(svg, fill, ring = null) {
  const [, x, y, w] = /viewBox="([\d.]+) ([\d.]+) ([\d.]+) /.exec(svg).map(Number)
  const k = (n) => Math.round(n * 10) / 10
  const cx = k(x + w * 0.83), cy = k(y + w * 0.83)
  const dot = `<circle cx="${cx}" cy="${cy}" r="${k(w * 0.15)}" fill="${fill}"${ring ? ` stroke="${ring}" stroke-width="${k(w * 0.06)}"` : ''}/>`
  const from = svg.indexOf('>', svg.indexOf('<svg')) + 1, to = svg.lastIndexOf('</svg>')
  if (ring) return `${svg.slice(0, to)}${dot}</svg>`
  const box = `x="${x}" y="${y}" width="${w}" height="${w}"`
  return `${svg.slice(0, from)}<mask id="room" maskUnits="userSpaceOnUse" ${box}><rect ${box} fill="#fff"/><circle cx="${cx}" cy="${cy}" r="${k(w * 0.235)}" fill="#000"/></mask><g mask="url(#room)">${svg.slice(from, to)}</g>${dot}</svg>`
}

async function render(win, svg, size, bg = 'transparent') {
  const html = `<html><body style="margin:0;width:${size}px;height:${size}px;overflow:hidden;background:${bg}">${svg.replace('<svg ', `<svg width="${size}" height="${size}" style="display:block" `)}</body></html>`
  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`)
  await new Promise((r) => setTimeout(r, 120))
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size })
  return img.resize({ width: size, height: size }).toPNG()
}

app.whenReady().then(async () => {
  fs.mkdirSync(BUILD, { recursive: true })
  const win = new BrowserWindow({ width: 1024, height: 1024, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } })
  win.webContents.setZoomFactor(1)
  fs.writeFileSync(path.join(BUILD, 'icon.png'), await render(win, read('icon.svg'), 1024))
  // Home-screen icons are square; the phone rounds the corners itself.
  fs.writeFileSync(path.join(PUB, 'apple-touch-icon.png'), await render(win, read('mark.svg'), 180, '#0b0d11'))
  fs.writeFileSync(path.join(PUB, 'icon-512.png'), await render(win, read('mark.svg'), 512, '#0b0d11'))
  // The phone apps (mobile/): square too, rounded or masked by the phone.
  const MOBILE = path.join(__dirname, '..', 'mobile')
  fs.writeFileSync(path.join(MOBILE, 'ios', 'BridgeAI', 'Assets.xcassets', 'AppIcon.appiconset', 'icon-1024.png'), await render(win, read('mark.svg'), 1024, '#0b0d11'))
  const RES = path.join(MOBILE, 'android', 'app', 'src', 'main', 'res')
  for (const [dpi, scale] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
    fs.mkdirSync(path.join(RES, `mipmap-${dpi}`), { recursive: true })
    fs.writeFileSync(path.join(RES, `mipmap-${dpi}`, 'ic_launcher.png'), await render(win, read('mark.svg'), 48 * scale, '#0b0d11'))
    fs.writeFileSync(path.join(RES, `mipmap-${dpi}`, 'ic_launcher_foreground.png'), await render(win, read('mark.svg'), 108 * scale, '#0b0d11'))
  }
  // In the menu bar (desktop/menubar.js): a Mac's glyph at 18 points and @2x (its name ending in
  // Template, so macOS takes it as one), and the sphere at 16 and 32 pixels for Windows and Linux.
  const glyph = fs.readFileSync(path.join(TRAY, 'menubar.svg'), 'utf8')
  fs.writeFileSync(path.join(TRAY, 'menubarTemplate.png'), await render(win, glyph, 18))
  fs.writeFileSync(path.join(TRAY, 'menubarTemplate@2x.png'), await render(win, glyph, 36)) // private-ok: a picture's @2x name, not an address
  fs.writeFileSync(path.join(TRAY, 'orb.png'), await render(win, sphereOf(read('mark.svg')), 16))
  fs.writeFileSync(path.join(TRAY, 'orb@2x.png'), await render(win, sphereOf(read('mark.svg')), 32)) // private-ok: a picture's @2x name, not an address
  // ...and each with its dot, while something's at work.
  fs.writeFileSync(path.join(TRAY, 'menubarWorkTemplate.png'), await render(win, atWork(glyph, '#000'), 18))
  fs.writeFileSync(path.join(TRAY, 'menubarWorkTemplate@2x.png'), await render(win, atWork(glyph, '#000'), 36)) // private-ok: a picture's @2x name, not an address
  fs.writeFileSync(path.join(TRAY, 'orb-work.png'), await render(win, atWork(sphereOf(read('mark.svg')), '#8b6cf0', '#fff'), 16))
  fs.writeFileSync(path.join(TRAY, 'orb-work@2x.png'), await render(win, atWork(sphereOf(read('mark.svg')), '#8b6cf0', '#fff'), 32)) // private-ok: a picture's @2x name, not an address
  app.quit()
}).catch((e) => {
  // Fail rather than wait: an error here left Electron running with nothing to do, and the build
  // waited on it for hours.
  console.error(`render-icons: ${e?.stack || e}`)
  app.exit(1)
})

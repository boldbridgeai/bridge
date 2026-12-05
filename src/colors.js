// Colors and their contrast, as WCAG measures it (text 4.5:1 or more on what it's on), for the look
// (appearance.js) and the tests that check it (test/suites/look.mjs reads this file as it is). Nothing
// here touches the page.

export const validHex = (s) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(s || '').trim())
// #abc as #aabbcc, lower case; anything else as it was.
export const longHex = (s) => {
  const h = String(s || '').trim().toLowerCase()
  return /^#[0-9a-f]{3}$/.test(h) ? `#${h.slice(1).split('').map((c) => c + c).join('')}` : h
}
export const rgb = (hex) => {
  const f = longHex(hex).replace('#', '')
  return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16))
}
export const hexOf = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`
export const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
// a, with t of b over it.
export const mixed = (a, b, t) => hexOf(rgb(a).map((v, i) => v * (1 - t) + rgb(b)[i] * t))
// c moved toward `to` only as far as ok() needs.
export const toward = (c, to, ok) => { for (let i = 0; i <= 100; i++) { const x = mixed(c, to, i / 100); if (ok(x)) return x } return to }

// The colors a look (appearance.js) resolves to in a mode: the frame (null: Bridge AI's own) and the
// accent (null: Bridge AI's own); null for the plain Bridge look. themes: appearance.js THEMES. A
// theme with one color is that in both modes; with two, the second is dark mode's. Your accent (a
// color, or { light, dark }) is over any theme's.
export function resolveLook(a, themes, dark) {
  const t = a.theme === 'custom'
    ? { chrome: [a.custom?.chrome, a.custom?.chromeDark].filter(validHex), accent: [a.custom?.accent, a.custom?.accentDark].filter(validHex) }
    : themes.find((x) => x.id === a.theme) || themes[0]
  const pick = (pair) => (pair?.length ? longHex((dark && pair[1]) || pair[0]) : null)
  const mine = typeof a.accent === 'string' ? a.accent : a.accent && ((dark && a.accent.dark) || a.accent.light)
  const chrome = pick(t.chrome)
  const accent = validHex(mine) ? longHex(mine) : pick(t.accent)
  return chrome || accent ? { chrome, accent } : null
}

// What text sits on (styles.css): pane, pane-2, pane-3 and the window behind them, light and dark.
export const PANES = { light: ['#ffffff', '#f6f7f9', '#eceef2', '#eef0f3'], dark: ['#16191f', '#1c2027', '#242932', '#0f1115'] }
// The window behind the panes, Bridge AI's own frame: what a wallpaper is tinted with in the plain look.
export const BASE_FRAME = { light: '#eef0f3', dark: '#0f1115' }
// How much accent its soft fill (a picked tab, a chip) has.
export const SOFT = { light: 0.11, dark: 0.16 }
// Links and accented text: 4.5:1 on every pane, and on its own soft fill over the two lightest (4.6
// here, as the browser's blend of that fill can round a little differently). Any color: one too light
// for light mode is made darker, one too dark for dark mode lighter, only as far as that needs.
export const textAccent = (c, dark) => {
  const m = dark ? 'dark' : 'light'
  return toward(c, dark ? '#ffffff' : '#000000', (x) => PANES[m].every((p, i) => contrast(x, p) >= 4.6 && (i > 1 || contrast(x, mixed(p, x, SOFT[m])) >= 4.6)))
}
// A filled control (a primary button, a badge, your message): its text 4.5:1 on it. White text, on
// the color made darker as far as that takes; a very light color keeps dark text instead. dark (light
// or dark mode, when it's said): the fill 3:1 on the panes too, so it shows as a button at all (a
// white accent's isn't white on a white pane; a black one's is lightened on a dark one).
export function fillFor(c, dark = null) {
  const panes = dark == null ? null : PANES[dark ? 'dark' : 'light'].slice(0, 3)
  const shows = (x) => !panes || panes.every((p) => contrast(x, p) >= 3.05)
  if (luminance(c) > 0.5 && contrast('#12151b', c) >= 4.5 && shows(c)) return { fill: c, on: '#12151b' }
  const fill = toward(c, '#000000', (x) => contrast('#ffffff', x) >= 4.6)
  if (shows(fill)) return { fill, on: '#ffffff' }
  const lighter = toward(fill, '#ffffff', (x) => shows(x) && contrast('#ffffff', x) >= 4.6)
  return contrast('#ffffff', lighter) >= 4.6 ? { fill: lighter, on: '#ffffff' } : { fill: toward(fill, '#ffffff', (x) => shows(x) && contrast('#12151b', x) >= 4.6), on: '#12151b' }
}
// The frame's quiet text, ink at an alpha over the chrome: as see-through as still reads at 4.5:1
// (or `need`), on the frame's darkest (or lightest) fill too. Each alpha tried as it's given to the
// page, to two places.
export const alphaFor = (ink, under, from, need = 4.5) => {
  for (let k = 0; from + k * 0.02 < 1; k++) { const a = Math.round((from + k * 0.02) * 100) / 100; if (contrast(mixed(under, ink, a), under) >= need) return a }
  return 1
}

// The frame (top bar, sidebar, tab strip) in a color: its ink, and how see-through its quieter text
// is. wall: a wallpaper under it ({ light, dark }: its lightest and darkest color, wallpaper.js). Over
// one, the picture is first veiled (white under a light frame's dark text, black under a dark one's
// white text: `veil`), then the frame's color laid over it (`tint`), each as little as still keeps
// every one of the frame's texts 4.5:1 over the picture's lightest and darkest, on its selected row's
// fill too, with its quiet text still the quieter one (no more than 0.84 of its ink). The veil does
// most of it, so more of the picture's own colors show than under the frame's color alone. Without
// a wallpaper, the color as it is (tint 1).
// Home's tiles as glass over the wallpaper (Appearance › Home's Tiles): Home's pane is the wallpaper
// (the same blurred-once copy the frame has) under a veil of Home's own colour, and each tile is the
// pane's colour at `glass` over that. The least veil, then the most see-through tile, that keep every
// kind of text (the quietest, --ink-3, too) 4.5:1 or more over the picture's lightest and darkest
// parts: Home's heading on the veil, and a tile's words on the tile. Drawn once: no backdrop-filter.
export const GLASS = [0.55, 0.62, 0.7, 0.78, 0.86, 0.94, 1]
export const INKS = { light: ['#12151b', '#4a5263', '#666c7a'], dark: ['#e9ebf0', '#a9b0bf', '#8a92a3'] }
export function homeGlass(wall, dark) {
  const [pane, , , bg] = PANES[dark ? 'dark' : 'light']
  const inks = INKS[dark ? 'dark' : 'light']
  const reads = (under) => inks.every((i) => contrast(i, under) >= 4.6)
  for (let v = 20; v <= 100; v += 4) {
    const unders = [wall.light, wall.dark].map((p) => mixed(p, bg, v / 100))
    if (!unders.every(reads)) continue
    for (const glass of GLASS) if (unders.every((u) => reads(mixed(u, pane, glass)))) return { veil: v / 100, glass, veilColor: bg }
  }
  return { veil: 1, glass: 1, veilColor: bg }
}
export const FRAME_TINTS = [0.3, 0.45, 0.6, 0.75, 0.9, 1]
export function frameLook(chrome, wall = null) {
  const lightFrame = luminance(chrome) > 0.4
  const ink = lightFrame ? '#12151b' : '#ffffff'
  const fill = lightFrame ? 0.1 : 0.16 // the selected row's (its most inked fill)
  const from = lightFrame ? 0.52 : 0.6
  if (!wall) {
    const under = mixed(chrome, ink, fill)
    return { lightFrame, ink, tint: 1, veil: 0, quiet: alphaFor(ink, under, from), shown: chrome }
  }
  const veilColor = lightFrame ? '#ffffff' : '#000000'
  const over = (p, veil, tint) => mixed(mixed(p, veilColor, veil), chrome, tint)
  // (4.6 here: the browser lays three layers over a picture, each blend rounded its own way.)
  const quietOver = (veil, tint) => Math.max(...[wall.light, wall.dark].map((p) => alphaFor(ink, mixed(over(p, veil, tint), ink, fill), from, 4.6)))
  for (const tint of FRAME_TINTS) {
    for (let v = 0; v <= 100; v += 2) {
      const veil = v / 100
      const quiet = quietOver(veil, tint)
      if (quiet <= 0.84) return { lightFrame, ink, tint, veil, veilColor, quiet, shown: over(wall.avg || wall.light, veil, tint) }
    }
  }
  return { lightFrame, ink, tint: 1, veil: 1, veilColor, quiet: quietOver(1, 1), shown: chrome }
}

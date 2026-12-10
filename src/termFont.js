// The terminal's font and size, as Settings › You › Appearance has them: appearance.js puts them on
// the page (--term-family, --term-font), and every terminal reads them here: an agent's Terminal tab
// (Terminal.jsx), a terminal of your own (LiveShell.jsx), herdr (HerdrView.jsx) and the smaller ones
// that show a pane (ShellTab.jsx, Terminals.jsx). The size is the least an agent's terminal shows
// (Terminal.jsx fits wider panes from there), one step smaller on a phone.

// Bridge AI's own, shipped with it (styles.css), and what comes after any font picked, so a name
// that isn't on this device still gets a monospace one.
export const BUILT_IN = 'JetBrains Mono'
const STACK = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace'
// A font's name as it may be kept: what font names are made of, nothing that could end the CSS
// it goes in.
export const fontName = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
export const goodFontName = (s) => { const n = fontName(s); return n.length > 0 && n.length <= 60 && /^[\p{L}\p{N} ._+&-]+$/u.test(n) }
// The CSS for it: SF Mono by its name where it's installed, else as Safari has it (ui-monospace).
export function familyCss(name) {
  const n = fontName(name)
  if (!n || n === BUILT_IN || !goodFontName(n)) return STACK
  return `"${n}", ${n === 'SF Mono' ? 'ui-monospace, ' : ''}${STACK}`
}

const css = () => getComputedStyle(document.documentElement)
export const termFont = () => {
  const n = parseFloat(css().getPropertyValue('--term-font')) || 13
  return window.innerWidth < 700 ? Math.max(12, n - 1) : n
}
export const termFamily = () => css().getPropertyValue('--term-family').trim() || css().getPropertyValue('--font-mono').trim() || 'monospace'

// ---------- what's on this device ----------
// Whether the browser has a font by this name, and whether its letters are all one width: measured
// as it draws, beside fallbacks it can't be.
let ctx = null
const width = (font, s) => { ctx ||= document.createElement('canvas').getContext('2d'); ctx.font = font; return ctx.measureText(s).width }
const SAMPLE = 'mmmmmmmmmmlli1WQ@#'
const byName = (n) => ['serif', 'sans-serif'].some((g) => width(`72px "${n}", ${g}`, SAMPLE) !== width(`72px ${g}`, SAMPLE))
// (Safari's SF Mono is there as ui-monospace, not by its name.)
const asSafari = (n) => n === 'SF Mono' && !byName(n) && width('72px ui-monospace, serif', SAMPLE) !== width('72px serif', SAMPLE)
export function installed(name) {
  const n = fontName(name)
  return goodFontName(n) && (n === BUILT_IN || byName(n) || asSafari(n))
}
export function monospace(name) {
  const n = fontName(name)
  const f = asSafari(n) ? '72px ui-monospace, serif' : `72px "${n}", serif`
  return Math.abs(width(f, 'iiiiiiiiii') - width(f, 'WWWWWWWWWW')) < 0.5
}
// Monospace fonts often installed, by system: looked for on any device, as a browser can't list them.
const OFTEN = ['SF Mono', 'Menlo', 'Monaco', 'Courier New', 'Andale Mono', 'PT Mono', 'Consolas', 'Cascadia Mono', 'Cascadia Code', 'Lucida Console', 'DejaVu Sans Mono', 'Liberation Mono', 'Ubuntu Mono', 'Noto Sans Mono', 'Fira Code', 'Fira Mono', 'Source Code Pro', 'IBM Plex Mono', 'Hack', 'Roboto Mono', 'Inconsolata', 'Iosevka', 'Victor Mono', 'Geist Mono', 'Berkeley Mono', 'Commit Mono', 'Monaspace Neon', 'Monaspace Argon', 'Intel One Mono', 'Maple Mono', 'Red Hat Mono', 'Space Mono', 'Anonymous Pro', 'Operator Mono', 'Input Mono', 'Droid Sans Mono', 'Meslo LG S', 'MesloLGS NF', 'JetBrainsMono Nerd Font', 'FiraCode Nerd Font', 'Hack Nerd Font']
// Every monospace font this device has: the app's list from the system (desktop/look.js: every
// installed one) with the often-installed ones, each checked here. Bridge AI's own isn't in it.
let found = null
export function monoFonts() {
  found ||= (async () => {
    let fromSystem = []
    try { fromSystem = (await window.bridgeApp?.monoFonts?.()) || [] } catch { /* the browser's own look, then */ }
    const names = [...new Set([...fromSystem, ...OFTEN].map(fontName).filter(goodFontName))].filter((n) => n !== BUILT_IN && !n.startsWith('.'))
    return names.filter((n) => installed(n) && monospace(n)).sort((a, b) => a.localeCompare(b))
  })()
  return found
}

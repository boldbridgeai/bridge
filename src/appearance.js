import { useSyncExternalStore } from 'react'
import { store } from './components/layout.jsx'
import { tx } from './i18n/index.js'
import { textAccent, fillFor, frameLook, homeGlass, resolveLook, SOFT, BASE_FRAME } from './colors.js'
import { readWall, hrefOf, keep, canDesktop, desktopWall, WALL_KEY, PICTURE_KEY } from './wallpaper.js'
import { familyCss } from './termFont.js'

// Appearance, Slack style: a color mode, a theme that tints the window frame (top bar, sidebar,
// tab strip) and sets the accent, an accent of your own over any theme, a wallpaper behind the frame,
// plus text size, density and font, and the terminal's font and size. Saved per browser.

export const KEY = 'cc-appearance'

// chrome = the window frame; accent = buttons, links, your message bubbles. A theme with one
// entry is used as is in both modes; with two, the second is the dark-mode version.
export const THEMES = [
  { id: 'bridge', name: 'Default', chrome: null, accent: null },
  { id: 'aubergine', name: 'Aubergine', chrome: ['#3f0e40', '#2b0a2c'], accent: ['#1264a3', '#3d8fd1'] },
  { id: 'midnight', name: 'Midnight', chrome: ['#1d2433', '#141924'], accent: ['#4e82ef'] },
  { id: 'ocean', name: 'Ocean', chrome: ['#0b4f6c', '#08374b'], accent: ['#1d9bd1', '#38b2e6'] },
  { id: 'forest', name: 'Forest', chrome: ['#1d4b3c', '#13342a'], accent: ['#1f9d6b', '#3cc48d'] },
  { id: 'indigo', name: 'Indigo', chrome: ['#2e2a6b', '#1f1c4a'], accent: ['#6d5dfc', '#8a7dff'] },
  { id: 'berry', name: 'Berry', chrome: ['#6b1f45', '#4a1530'], accent: ['#d6336c', '#ea5a8c'] },
  { id: 'ember', name: 'Ember', chrome: ['#b4441b', '#6e2a11'], accent: ['#c2410c', '#f07a3d'] },
  { id: 'graphite', name: 'Graphite', chrome: ['#2b2f36', '#1b1e23'], accent: ['#5b6474', '#8b95a7'] },
  { id: 'sand', name: 'Sand', chrome: ['#e9e1d3', '#2e2a24'], accent: ['#9a5b20', '#d49a5c'] },
  { id: 'mint', name: 'Mint', chrome: ['#d9f0e6', '#1c3129'], accent: ['#0f8a5f', '#3cc48d'] },
  { id: 'sky', name: 'Sky', chrome: ['#dbe9fb', '#1a2638'], accent: ['#2563eb', '#5b8ff5'] },
]
// The themes' names, for the translation packs (Settings › Appearance shows each with t()). They stay
// plain in THEMES, where the contrast check (test/suites/app-ui.mjs) reads each theme.
export const THEME_NAMES = [tx('Default'), tx('Aubergine'), tx('Midnight'), tx('Ocean'), tx('Forest'), tx('Indigo'), tx('Berry'), tx('Ember'), tx('Graphite'), tx('Sand'), tx('Mint'), tx('Sky')]

export const TEXT_SIZES = [
  { id: 's', name: tx('Small'), body: 12.5, chat: 13, input: 13.5, term: 12 },
  { id: 'm', name: tx('Default'), body: 13.5, chat: 14, input: 14.5, term: 13 },
  { id: 'l', name: tx('Large'), body: 14.5, chat: 15.5, input: 16, term: 14 },
  { id: 'xl', name: tx('Larger'), body: 15.5, chat: 17, input: 17, term: 15 },
]

// Geist is the font's own name; System and Rounded say what they are, so they're translated.
export const FONTS = [
  { id: 'geist', name: 'Geist', css: '"Geist Variable", Geist, ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  { id: 'system', name: tx('System'), css: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' },
  { id: 'rounded', name: tx('Rounded'), css: 'ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, sans-serif' },
]

// Accents to pick from in one click (any other is yours to pick too: Appearance.jsx).
export const ACCENTS = ['#2f6fe0', '#c2410c', '#1f9d55', '#7c5fe6', '#d64550', '#0e7490']
// The terminal's text: a size of its own (0: Appearance's text size, TEXT_SIZES' term), from 9 to 24;
// these offered.
export const TERM_SIZES = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24]
export const termSizeOf = (n) => (Number.isInteger(n) && n >= 9 && n <= 24 ? n : 0)

// homeTiles: Home's tiles, solid (the default) or glass over the wallpaper (Home's own, colors.js homeGlass).
// Older builds kept only the color mode, under cc-theme. accent: yours, over any theme's (a color, or
// { light, dark }), or null for the theme's own. wallpaper: wallpaper.js KINDS. termFont: a
// monospace font's name ('' for Bridge AI's own, JetBrains Mono); termSize: TERM_SIZES, or 0.
export const DEFAULTS = { mode: store.get('cc-theme', 'system'), theme: 'bridge', custom: { chrome: '#3f0e40', accent: '#1264a3' }, accent: null, wallpaper: 'none', homeTiles: 'solid', text: 'm', density: 'comfortable', font: 'geist', termFont: '', termSize: 0 }

export const load = () => ({ ...DEFAULTS, ...store.get(KEY, {}) })

const darkMQ = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null
export const isDark = (mode) => mode === 'dark' || (mode === 'system' && !!darkMQ?.matches)

// Contrast, as WCAG measures it: text 4.5:1 or more on what it's on. A theme's colors, and any accent
// of yours, are kept as far as that allows, each moved toward black or white only until it reads
// (colors.js).
export { luminance, validHex, contrast, textAccent, fillFor } from './colors.js'

// The colors a look resolves to in a mode: the frame (null: Bridge AI's own) and the accent (null:
// Bridge AI's own); null for the plain Bridge look.
export const resolve = (a, dark = isDark(a.mode)) => resolveLook(a, THEMES, dark)

const FRAME_VARS = ['--home-veil', '--home-glass', '--chrome', '--chrome-ink', '--chrome-ink-2', '--chrome-ink-3', '--chrome-line', '--chrome-line-2', '--chrome-fill', '--chrome-fill-2', '--chrome-fill-3', '--accent', '--accent-fill', '--accent-soft', '--on-accent', '--user-bubble', '--wall-img', '--wall-tint', '--wall-veil']

export function apply(a = load()) {
  const root = document.documentElement
  const s = root.style
  if (a.mode === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', a.mode)

  const dark = isDark(a.mode)
  const c = resolve(a, dark)
  // A wallpaper: under the frame, which is then its theme's color (or Bridge AI's own) laid over it.
  const wall = readWall(a.wallpaper)
  const chrome = c?.chrome || (wall ? BASE_FRAME[dark ? 'dark' : 'light'] : null)
  FRAME_VARS.forEach((v) => s.removeProperty(v))
  let shown = null
  if (chrome) {
    const look = frameLook(chrome, wall)
    const { lightFrame, quiet } = look
    const ink = lightFrame ? '18 21 27' : '255 255 255'
    root.setAttribute('data-chrome', lightFrame ? 'light' : 'dark')
    s.setProperty('--chrome', chrome)
    s.setProperty('--chrome-ink', look.ink)
    s.setProperty('--chrome-ink-2', `rgb(${ink} / ${Math.max(lightFrame ? 0.74 : 0.82, Math.min(1, quiet + 0.14))})`)
    s.setProperty('--chrome-ink-3', `rgb(${ink} / ${quiet})`)
    s.setProperty('--chrome-line', `rgb(${ink} / .1)`)
    s.setProperty('--chrome-line-2', `rgb(${ink} / .18)`)
    s.setProperty('--chrome-fill', `rgb(${ink} / ${lightFrame ? 0.07 : 0.1})`)
    s.setProperty('--chrome-fill-2', `rgb(${ink} / ${lightFrame ? 0.05 : 0.07})`)
    s.setProperty('--chrome-fill-3', `rgb(${ink} / ${lightFrame ? 0.1 : 0.16})`)
    if (wall) {
      s.setProperty('--wall-img', `url("${hrefOf(wall)}")`)
      s.setProperty('--wall-veil', `rgb(${look.veilColor === '#ffffff' ? '255 255 255' : '0 0 0'} / ${look.veil})`)
      s.setProperty('--wall-tint', `color-mix(in srgb, ${chrome} ${Math.round(look.tint * 100)}%, transparent)`)
      root.setAttribute('data-wall', wall.kind)
    }
    shown = look.shown
  } else {
    root.removeAttribute('data-chrome')
  }
  if (!wall) root.removeAttribute('data-wall')
  // Home's tiles as glass over the wallpaper: only with one, and not with Reduce Transparency (the
  // system's, or the iPhone app's), where they're solid.
  if (wall && a.homeTiles === 'glass' && !lessGlass()) {
    const g = homeGlass(wall, dark)
    const c = g.veilColor.slice(1).match(/../g).map((x) => parseInt(x, 16)).join(' ')
    if (!chrome) s.setProperty('--wall-img', `url("${hrefOf(wall)}")`)
    s.setProperty('--home-veil', `rgb(${c} / ${g.veil})`)
    s.setProperty('--home-glass', `color-mix(in srgb, var(--pane) ${Math.round(g.glass * 100)}%, transparent)`)
    root.setAttribute('data-home-tiles', 'glass')
  } else root.removeAttribute('data-home-tiles')
  if (c?.accent) {
    const accent = textAccent(c.accent, dark)
    const { fill, on } = fillFor(c.accent, dark)
    s.setProperty('--accent', accent)
    s.setProperty('--accent-fill', fill)
    s.setProperty('--accent-soft', `color-mix(in srgb, ${accent} ${(dark ? SOFT.dark : SOFT.light) * 100}%, transparent)`)
    s.setProperty('--on-accent', on)
    s.setProperty('--user-bubble', on === '#ffffff' && dark ? `color-mix(in srgb, ${fill} 88%, #000)` : fill)
  }

  const size = TEXT_SIZES.find((x) => x.id === a.text) || TEXT_SIZES[1]
  s.setProperty('--text-size', `${size.body}px`)
  s.setProperty('--chat-size', `${size.chat}px`)
  s.setProperty('--input-size', `${size.input}px`)
  // The terminal's: its own size, or the text size's; and its font (termFont.js).
  s.setProperty('--term-font', String(termSizeOf(a.termSize) || size.term))
  s.setProperty('--term-family', familyCss(a.termFont))
  root.setAttribute('data-text', size.id)
  root.setAttribute('data-density', a.density)
  s.setProperty('--font', (FONTS.find((x) => x.id === a.font) || FONTS[0]).css)

  // The browser's own toolbar color (PWA, Safari) follows the frame.
  const frame = shown || BASE_FRAME[dark ? 'dark' : 'light']
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute('content', frame))
}

// Reduce Transparency: Home's tiles solid whatever's picked.
const glassMQ = typeof window !== 'undefined' ? window.matchMedia('(prefers-reduced-transparency: reduce)') : null
export const lessGlass = () => !!glassMQ?.matches || !!(typeof window !== 'undefined' && window.bridgeNative?.reduceTransparency)
// Re-resolve when the OS flips between light and dark (themes have a dark-mode frame), or Reduce
// Transparency is turned on or off.
darkMQ?.addEventListener('change', () => apply(get()))
glassMQ?.addEventListener?.('change', () => apply(get()))

// One shared copy for every component that reads it; saving re-applies and re-renders them.
let current = null
const subs = new Set()
export function get() { return current || (current = load()) }
export function save(patch) {
  current = { ...get(), ...patch }
  store.set(KEY, current)
  apply(current)
  subs.forEach((fn) => fn())
}
export function useAppearance() {
  const a = useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn) }, get)
  return [a, save]
}
// The Mac's desktop picture as the wallpaper: looked at again once as the app's window opens (it may
// have changed since), and made again only if it did. Nothing is watched after that.
export async function freshDesktop() {
  if (get().wallpaper !== 'desktop' || !canDesktop()) return
  try {
    const rec = await desktopWall(readWall('desktop')?.src || null)
    if (rec && get().wallpaper === 'desktop') { keep(rec); save({}) }
  } catch { /* the copy kept stays; Appearance says why if there's none */ }
}
// Changed in another window of the app (the main one, while the floating card is open, say): here
// too, a wallpaper as well. Each window applies it once when it opens, and the card stays open for hours.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (![KEY, 'cc-theme', WALL_KEY, PICTURE_KEY, null].includes(e.key)) return
    current = null
    apply(get())
    subs.forEach((fn) => fn())
  })
}

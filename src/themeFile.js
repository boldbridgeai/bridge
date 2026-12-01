import { validHex, longHex } from './colors.js'

// Your look in a small file (Settings › You › Appearance › Theme File): exported to keep, edit or
// share, and imported back, here or on another device. Nothing here touches the page, so the tests
// read it as it is (test/suites/look.mjs). Format 1, every field but bridgeTheme optional; importing
// changes only what's in the file:
//   {
//     "bridgeTheme": 1,                 this is a Bridge AI theme file, format 1
//     "name": "Ember",                  what it's called (said as it's imported)
//     "mode": "system",                 light, dark or system
//     "frame": { "light": "#b4441b", "dark": "#6e2a11" },
//                                       the top bar, sidebar and tab strip: a color, or one for light
//                                       mode and one for dark; null for Bridge AI's own
//     "accent": "#c2410c",              buttons, links and your messages: a color, or light and dark
//                                       as for frame; null for the theme's own. Made darker or
//                                       lighter where it's text, as far as reading it needs
//     "wallpaper": "sunset",            none, sunset, lake, meadow or desktop (the Mac's desktop
//                                       picture, in the app on a Mac). A picture of your own stays on
//                                       your device, so a file never has one
//     "font": "geist",                  geist, system or rounded
//     "textSize": "m",                  s, m, l or xl
//     "density": "comfortable",         comfortable or compact
//     "terminal": { "font": "JetBrains Mono", "size": "auto" }
//                                       any monospace font's name, and a size from 9 to 24, or auto
//                                       for Appearance's text size
//   }
// What's wrong with a file is said, field by field, and nothing of it is used then.

export const FORMAT = 1
export const MAX_BYTES = 64 * 1024
const FIELDS = ['bridgeTheme', 'name', 'mode', 'frame', 'accent', 'wallpaper', 'font', 'textSize', 'density', 'terminal']
const MODES = ['light', 'dark', 'system']
const DENSITIES = ['comfortable', 'compact']
const BUILT_IN = 'JetBrains Mono'

// A color, or light and dark ones, as { light, dark }; null for none.
const pairOf = (list) => {
  const l = (list || []).filter(Boolean).map(longHex)
  return l.length ? { light: l[0], dark: l[1] || l[0] } : null
}
const asColor = (p) => (!p ? null : p.light === p.dark ? p.light : { light: p.light, dark: p.dark })
const same = (a, b) => (!a && !b) || (!!a && !!b && a.light === b.light && a.dark === b.dark)
// A theme's own colors (custom: yours), as pairs.
const ownOf = (themes, id, custom) => {
  if (id === 'custom') return { frame: pairOf([custom?.chrome, custom?.chromeDark || custom?.chrome]), accent: pairOf([custom?.accent, custom?.accentDark || custom?.accent]) }
  const th = themes.find((x) => x.id === id) || themes[0]
  return { frame: pairOf(th.chrome), accent: pairOf(th.accent) }
}
// Your accent as a pair: one color for both, or { light, dark }.
const accentPair = (x) => (typeof x === 'string' && validHex(x) ? pairOf([x]) : x && validHex(x.light) ? pairOf([x.light, validHex(x.dark) ? x.dark : x.light]) : null)

// The file for the look `a` (appearance.js). themes: appearance.js's THEMES.
export function themeFile(a, { themes }) {
  const own = ownOf(themes, a.theme, a.custom)
  const mine = accentPair(a.accent)
  const named = a.theme !== 'custom' && themes.find((x) => x.id === a.theme)
  const out = {
    bridgeTheme: FORMAT,
    name: named && !mine ? named.name : 'My Theme',
    mode: MODES.includes(a.mode) ? a.mode : 'system',
    frame: asColor(own.frame),
    accent: asColor(mine || own.accent),
  }
  // (Your own picture stays on your device.)
  if (a.wallpaper && a.wallpaper !== 'picture') out.wallpaper = a.wallpaper
  Object.assign(out, { font: a.font, textSize: a.text, density: a.density, terminal: { font: a.termFont || BUILT_IN, size: a.termSize || 'auto' } })
  return out
}
// The file's name: the theme's, made safe for a file.
export const fileName = (file) => `bridge-theme-${String(file.name || 'my theme').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'mine'}.json`

// What a file changes, for appearance.js save(): { patch, wallpaper (a kind to show, or null), name },
// or { errors } (each a sentence), with nothing to use. a: the look now. lists: the choices there are
// ({ themes, fonts, sizes, wallpapers }: ids). t: the words, in your language.
export function readThemeFile(text, a, lists, t = (s, v = {}) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? `{${k}}`)) {
  const { themes, fonts, sizes, wallpapers } = lists
  const fail = (...errors) => ({ errors })
  const src = String(text ?? '')
  if (src.length > MAX_BYTES) return fail(t('This file is {size} KB; a theme file is under 64 KB.', { size: Math.round(src.length / 1024) }))
  // A theme string from before (bridge-theme:#frame,#accent), from Share a Theme.
  const old = /^\s*bridge-theme:\s*(#[0-9a-f]{3,6})\s*,\s*(#[0-9a-f]{3,6})\s*$/i.exec(src)
  if (old && validHex(old[1]) && validHex(old[2])) return { patch: { theme: 'custom', custom: { ...a.custom, chrome: longHex(old[1]), chromeDark: undefined, accent: longHex(old[2]), accentDark: undefined }, accent: null }, wallpaper: null, name: null }
  let f
  try { f = JSON.parse(src) } catch (e) { return fail(t("This file isn't JSON ({why}).", { why: String(e?.message || e).replace(/^JSON\.parse: /, '').slice(0, 120) })) }
  if (!f || typeof f !== 'object' || Array.isArray(f)) return fail(t('This file isn\'t a Bridge AI theme: it should be one { … } with "bridgeTheme": 1 in it.'))
  if (!('bridgeTheme' in f)) return fail(t('This file isn\'t a Bridge AI theme: it has no "bridgeTheme": 1 in it.'))
  if (!Number.isInteger(f.bridgeTheme) || f.bridgeTheme < 1) return fail(t('"bridgeTheme" is {value}; it should be 1.', { value: JSON.stringify(f.bridgeTheme) }))
  if (f.bridgeTheme > FORMAT) return fail(t('This theme is from a newer Bridge AI (format {n}). Update Bridge AI to use it.', { n: f.bridgeTheme }))

  const errors = []
  const val = (v) => JSON.stringify(v)?.slice(0, 60)
  for (const k of Object.keys(f)) if (!FIELDS.includes(k)) errors.push(t('"{key}" isn\'t a field of a theme file (it has bridgeTheme, name, mode, frame, accent, wallpaper, font, textSize, density and terminal).', { key: k.slice(0, 40) }))
  const one = (k, list) => {
    if (!(k in f)) return undefined
    if (list.includes(f[k])) return f[k]
    errors.push(t('"{key}" is {value}; it can be {list}.', { key: k, value: val(f[k]), list: list.join(', ') }))
    return undefined
  }
  // A color, or { light, dark }.
  const color = (k) => {
    if (!(k in f)) return undefined
    const v = f[k]
    if (v === null) return null
    if (typeof v === 'string' && validHex(v)) return pairOf([v])
    if (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).every((x) => x === 'light' || x === 'dark') && validHex(v.light) && (v.dark === undefined || validHex(v.dark))) return pairOf([v.light, v.dark || v.light])
    errors.push(t('"{key}" is {value}; it should be a color like "#c2410c", or {"light": "#…", "dark": "#…"}, or null.', { key: k, value: val(v) }))
    return undefined
  }
  if ('name' in f && (typeof f.name !== 'string' || f.name.length > 80)) errors.push(t('"name" should be words, 80 letters at most.'))
  const mode = one('mode', MODES)
  const frame = color('frame')
  const accent = color('accent')
  let wallpaper = null
  if ('wallpaper' in f) {
    if (f.wallpaper === 'picture') errors.push(t('"wallpaper" is "picture", but a picture of your own stays on your device, so a theme file can\'t bring one. It can be {list}.', { list: wallpapers.join(', ') }))
    else wallpaper = one('wallpaper', wallpapers) ?? null
  }
  const font = one('font', fonts)
  const textSize = one('textSize', sizes)
  const density = one('density', DENSITIES)
  let termFont, termSize
  if ('terminal' in f) {
    const tm = f.terminal
    if (!tm || typeof tm !== 'object' || Array.isArray(tm)) errors.push(t('"terminal" should be { "font": "…", "size": … }.'))
    else {
      for (const k of Object.keys(tm)) if (k !== 'font' && k !== 'size') errors.push(t('"terminal" has "{key}"; it can have font and size.', { key: k.slice(0, 40) }))
      if ('font' in tm) {
        const n = typeof tm.font === 'string' ? tm.font.replace(/\s+/g, ' ').trim() : ''
        if (n && n.length <= 60 && /^[\p{L}\p{N} ._+&-]+$/u.test(n)) termFont = n === BUILT_IN ? '' : n
        else errors.push(t('"terminal" › "font" is {value}; it should be a font\'s name, like "JetBrains Mono" or "Menlo".', { value: val(tm.font) }))
      }
      if ('size' in tm) {
        if (tm.size === 'auto') termSize = 0
        else if (Number.isInteger(tm.size) && tm.size >= 9 && tm.size <= 24) termSize = tm.size
        else errors.push(t('"terminal" › "size" is {value}; it should be a whole number from 9 to 24, or "auto".', { value: val(tm.size) }))
      }
    }
  }
  if (errors.length) return { errors }

  const patch = {}
  if (mode !== undefined) patch.mode = mode
  if (font !== undefined) patch.font = font
  if (textSize !== undefined) patch.text = textSize
  if (density !== undefined) patch.density = density
  if (termFont !== undefined) patch.termFont = termFont
  if (termSize !== undefined) patch.termSize = termSize
  // The frame: Bridge AI's own, a theme of its own with those colors, or yours (Custom).
  let theme = a.theme
  let custom = { ...a.custom }
  if (frame !== undefined) {
    if (frame === null) theme = 'bridge'
    else {
      const named = themes.find((x) => x.chrome && same(pairOf(x.chrome), frame))
      if (named) theme = named.id
      else { theme = 'custom'; custom = { ...custom, chrome: frame.light, chromeDark: frame.dark !== frame.light ? frame.dark : undefined } }
    }
    patch.theme = theme
  }
  // The accent: the theme's own, or yours.
  if (accent !== undefined) {
    const own = ownOf(themes, theme, custom).accent
    if (accent === null || same(accent, own)) patch.accent = null
    else if (theme === 'custom') { custom = { ...custom, accent: accent.light, accentDark: accent.dark !== accent.light ? accent.dark : undefined }; patch.accent = null }
    else patch.accent = asColor(accent)
  }
  if (theme === 'custom') patch.custom = custom
  return { patch, wallpaper, name: typeof f.name === 'string' ? f.name.trim().slice(0, 80) : null }
}

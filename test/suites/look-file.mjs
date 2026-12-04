// Look and feel your way, the parts that are plain code (src/colors.js, src/themeFile.js,
// src/termFont.js), read as they are, with no browser. An accent of any color, light and dark: as
// text it's 4.5:1 or more on every pane and on its own soft fill, and filled (a button, your message)
// its text is 4.5:1 on it. The frame over any wallpaper, in any theme's color: its text and its quiet
// text 4.5:1 over the picture's lightest and darkest and every color between, on its selected row
// too. Theme files: every look exported and imported back is the same look, in light and dark, and
// the file is small; a file that isn't right says what's wrong, field by field, and changes nothing;
// a theme string from before still comes in. A terminal font's name can't break out of the CSS it
// goes in. Every terminal takes the terminal's font and size from one place (src/termFont.js), and
// the usage counters for the look are on the public list, counted from the window and never with
// what was picked. look-ui sees the same in the app.
import fs from 'node:fs'
import path from 'node:path'
import { checks, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('look-file')
const C = await import('../../src/colors.js')
const F = await import('../../src/themeFile.js')
const T = await import('../../src/termFont.js')
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8')

// The lists as the app has them (appearance.js and wallpaper.js load the page's words, so they're
// read from their source here).
const appearance = read('src/appearance.js')
const THEMES = new Function(`return ${/export const THEMES = (\[[\s\S]*?\n\])/.exec(appearance)[1]}`)()
const idsOf = (name) => [.../export const NAME = \[([\s\S]*?)\n\]/.exec(appearance.replace(`export const ${name} =`, 'export const NAME ='))[1].matchAll(/\{ id: '([\w-]+)'/g)].map((m) => m[1])
const FONTS = idsOf('FONTS')
const SIZES = idsOf('TEXT_SIZES')
const ACCENTS = JSON.parse(/export const ACCENTS = (\[[^\]]*\])/.exec(appearance)[1].replace(/'/g, '"'))
const PRESETS = [.../export const PRESETS = \[([\s\S]*?)\n\]/.exec(read('src/wallpaper.js'))[1].matchAll(/\{ id: '([\w-]+)'/g)].map((m) => m[1])
const WALLS = ['none', ...PRESETS, 'desktop']
const LISTS = { themes: THEMES, fonts: FONTS, sizes: SIZES, wallpapers: WALLS }
const DEFAULT = { mode: 'system', theme: 'bridge', custom: { chrome: '#3f0e40', accent: '#1264a3' }, accent: null, wallpaper: 'none', text: 'm', density: 'comfortable', font: 'geist', termFont: '', termSize: 0 }
ok(THEMES.length >= 12 && FONTS.length === 3 && SIZES.length === 4 && ACCENTS.length >= 6 && PRESETS.length >= 3, 'the themes, fonts, text sizes, accents and wallpapers are read from the app', { themes: THEMES.length, FONTS, SIZES, ACCENTS, PRESETS })

// A few thousand colors of every kind, the same each run.
let seed = 7
const rand = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 2 ** 32 }
const hex = () => C.hexOf([rand() * 255, rand() * 255, rand() * 255])
const SPECIAL = ['#ffffff', '#000000', '#ffff00', '#00ffff', '#ff00ff', '#ff0000', '#00ff00', '#0000ff', '#808080', '#777777', '#1a1a1a', '#f0f0f0', '#fefefe', '#010101', '#2f6fe0', '#c2410c']
const colors = [...SPECIAL, ...ACCENTS, ...Array.from({ length: 3000 }, hex)]

// ---------- An accent of any color ----------
{
  const bad = []
  for (const c of colors) {
    for (const dark of [false, true]) {
      const m = dark ? 'dark' : 'light'
      const text = C.textAccent(c, dark)
      for (const [i, p] of C.PANES[m].entries()) {
        if (C.contrast(text, p) < 4.5) bad.push(`${c} ${m}: as text on ${p} ${C.contrast(text, p).toFixed(2)}`)
        if (i < 2 && C.contrast(text, C.mixed(p, text, C.SOFT[m])) < 4.5) bad.push(`${c} ${m}: on its soft fill over ${p}`)
      }
      const { fill, on } = C.fillFor(c, dark)
      if (C.contrast(fill, on) < 4.5) bad.push(`${c} ${m}: its text on it filled ${C.contrast(fill, on).toFixed(2)}`)
      for (const p of C.PANES[m].slice(0, 3)) if (C.contrast(fill, p) < 3) bad.push(`${c} ${m}: filled, on ${p} ${C.contrast(fill, p).toFixed(2)}`)
    }
  }
  ok(!bad.length, `an accent of any color (${colors.length}), light and dark: as text 4.5:1 or more on every pane and on its own soft fill, and filled (a button, a badge, your message), its text 4.5:1 on it and it 3:1 on every pane`, bad.slice(0, 8))
  // Kept as far as that allows: one that already reads isn't changed.
  ok(C.textAccent('#174ea6', false) === '#174ea6' && C.textAccent('#8ab4f8', true) === '#8ab4f8', 'an accent that already reads is kept as it is', [C.textAccent('#174ea6', false), C.textAccent('#8ab4f8', true)])
}

// ---------- The frame over any wallpaper ----------
// What's under the frame's text, as the page draws it (styles.css: the picture, the veil, the tint).
{
  const chromes = [...new Set([...THEMES.flatMap((t) => t.chrome || []), C.BASE_FRAME.light, C.BASE_FRAME.dark, ...Array.from({ length: 30 }, hex)])]
  const walls = [{ light: '#ffffff', dark: '#000000' }, { light: '#ffffff', dark: '#ffffff' }, { light: '#000000', dark: '#000000' }, ...Array.from({ length: 40 }, () => { const a = hex(), b = hex(); return C.luminance(a) > C.luminance(b) ? { light: a, dark: b } : { light: b, dark: a } })]
  const bad = []
  let shown = 0
  for (const chrome of chromes) {
    for (const w of walls) {
      const lo = C.rgb(w.dark), hi = C.rgb(w.light)
      // (light and dark as the bound per channel, as wallpaper.js keeps them)
      const wall = { light: C.hexOf(lo.map((v, i) => Math.max(v, hi[i]))), dark: C.hexOf(lo.map((v, i) => Math.min(v, hi[i]))) }
      const f = C.frameLook(chrome, wall)
      const fill = f.lightFrame ? 0.1 : 0.16
      // The picture's lightest, darkest and colors between (each channel anywhere from one to the other).
      const between = [wall.light, wall.dark, ...Array.from({ length: 12 }, () => C.hexOf(C.rgb(wall.dark).map((v, i) => v + (C.rgb(wall.light)[i] - v) * rand())))]
      for (const p of between) {
        const under = C.mixed(C.mixed(p, f.veilColor, f.veil), chrome, f.tint)
        const row = C.mixed(under, f.ink, fill)
        if (C.contrast(f.ink, row) < 4.5) bad.push(`${chrome} over ${p}: its text ${C.contrast(f.ink, row).toFixed(2)}`)
        if (C.contrast(C.mixed(row, f.ink, f.quiet), row) < 4.5) bad.push(`${chrome} over ${p}: its quiet text ${C.contrast(C.mixed(row, f.ink, f.quiet), row).toFixed(2)}`)
      }
      if (f.quiet > 0.84 && f.tint < 1) bad.push(`${chrome}: its quiet text as strong as ${f.quiet}`)
      if ((1 - f.veil) * (1 - f.tint) > 0.15) shown++
    }
  }
  ok(!bad.length, `the frame over any wallpaper, in any theme's color (${chromes.length} colors, ${walls.length} wallpapers): its text and quiet text 4.5:1 or more over the picture's lightest, darkest and every color between, on its selected row too`, bad.slice(0, 8))
  ok(shown > chromes.length * walls.length * 0.5, `and the picture shows through: more than 15% of it under the frame for most (${shown} of ${chromes.length * walls.length})`, shown)
  const plain = THEMES.filter((t) => t.chrome).every((t) => { const f = C.frameLook(t.chrome[0]); return f.tint === 1 && f.veil === 0 && f.shown === t.chrome[0] })
  ok(plain, 'with no wallpaper, a theme\'s frame is its color as before')
}

// ---------- Theme files: every look out and back in ----------
{
  const looks = []
  const customs = [{ chrome: '#123456', accent: '#abcdef' }, { chrome: '#f4e9d8', chromeDark: '#2a2118', accent: '#8a3b12', accentDark: '#e0a070' }, { chrome: '#3f0e40', accent: '#1264a3' }]
  for (const theme of [...THEMES.map((t) => t.id), 'custom']) {
    for (const accent of [null, ACCENTS[3], '#ff00aa', { light: '#225588', dark: '#88bbff' }]) {
      for (const custom of theme === 'custom' ? customs : [DEFAULT.custom]) {
        looks.push({ ...DEFAULT, theme, custom, accent, mode: ['light', 'dark', 'system'][looks.length % 3], wallpaper: WALLS.concat('picture')[looks.length % (WALLS.length + 1)], font: FONTS[looks.length % FONTS.length], text: SIZES[looks.length % SIZES.length], density: looks.length % 2 ? 'compact' : 'comfortable', termFont: ['', 'Menlo', 'Fira Code', 'JetBrains Mono'][looks.length % 4], termSize: [0, 15, 9, 24][looks.length % 4] })
      }
    }
  }
  const bad = []
  let biggest = 0
  for (const a of looks) {
    const file = F.themeFile(a, { themes: THEMES })
    const text = `${JSON.stringify(file, null, 2)}\n`
    biggest = Math.max(biggest, text.length)
    // Imported where the look is quite another one: it becomes this one.
    const from = { ...DEFAULT, theme: 'ocean', accent: '#00aa55', custom: { chrome: '#000000', accent: '#ffffff' } }
    const r = F.readThemeFile(text, from, LISTS)
    if (r.errors) { bad.push(`${a.theme}: its own file had errors: ${r.errors.join(' ')}`); continue }
    const b = { ...from, ...r.patch }
    for (const dark of [false, true]) {
      const x = C.resolveLook(a, THEMES, dark), y = C.resolveLook(b, THEMES, dark)
      if (JSON.stringify(x) !== JSON.stringify(y)) bad.push(`${a.theme} ${JSON.stringify(a.accent)} ${dark ? 'dark' : 'light'}: ${JSON.stringify(x)} came back as ${JSON.stringify(y)}`)
    }
    const want = { mode: a.mode, font: a.font, text: a.text, density: a.density, termFont: a.termFont === 'JetBrains Mono' ? '' : a.termFont, termSize: a.termSize }
    const got = { mode: b.mode, font: b.font, text: b.text, density: b.density, termFont: b.termFont, termSize: b.termSize }
    if (JSON.stringify(want) !== JSON.stringify(got)) bad.push(`${a.theme}: ${JSON.stringify(want)} came back as ${JSON.stringify(got)}`)
    if ((a.wallpaper === 'picture' ? null : a.wallpaper) !== r.wallpaper) bad.push(`${a.theme}: wallpaper ${a.wallpaper} came back as ${r.wallpaper}`)
    if (a.wallpaper === 'picture' && 'wallpaper' in file) bad.push('a picture of your own went into the file')
    if (Object.keys(file)[0] !== 'bridgeTheme' || file.bridgeTheme !== 1) bad.push('the file doesn\'t start with "bridgeTheme": 1')
  }
  ok(looks.length >= 60 && !bad.length, `every look (${looks.length}: each theme and Custom, with no accent of your own, one of the few, any color, or light and dark ones, each wallpaper, mode, font, size and terminal font) exported and imported is the same look in light and dark; your own picture never goes in the file`, bad.slice(0, 6))
  ok(biggest < 1024, `and the file is small (${biggest} bytes at most)`, biggest)
  const named = F.themeFile({ ...DEFAULT, theme: 'ember', mode: 'dark' }, { themes: THEMES })
  ok(named.name === 'Ember' && JSON.stringify(named.frame) === JSON.stringify({ light: '#b4441b', dark: '#6e2a11' }) && F.fileName(named) === 'bridge-theme-ember.json', 'a theme\'s file says its name and its colors, light and dark, and is named for it', { named, file: F.fileName(named) })
  // Only what's in a file changes.
  const r = F.readThemeFile('{ "bridgeTheme": 1, "accent": "#7C5FE6" }', { ...DEFAULT, theme: 'forest', mode: 'dark', termFont: 'Menlo' }, LISTS)
  ok(!r.errors && JSON.stringify(r.patch) === JSON.stringify({ accent: '#7c5fe6' }), 'importing a file with only an accent changes only the accent', r)
  const old = F.readThemeFile('bridge-theme:#3f0e40,#1264a3\n', DEFAULT, LISTS)
  ok(old.patch?.theme === 'custom' && old.patch.custom.chrome === '#3f0e40' && old.patch.custom.accent === '#1264a3', 'a theme string from before (Share a Theme) still comes in, as Custom', old)
}

// ---------- A file that isn't right ----------
{
  const cases = [
    ['nothing at all', '', /isn't JSON/],
    ['words', 'make it orange', /isn't JSON/],
    ['a list', '[1, 2]', /should be one \{ … \}/],
    ['no bridgeTheme', '{ "accent": "#c2410c" }', /no "bridgeTheme": 1/],
    ['a newer format', '{ "bridgeTheme": 2, "accent": "#c2410c" }', /newer Bridge AI \(format 2\)/],
    ['bridgeTheme as words', '{ "bridgeTheme": "1" }', /"bridgeTheme" is "1"/],
    ['a frame that isn\'t a color', '{ "bridgeTheme": 1, "frame": "#zzz" }', /"frame" is "#zzz"; it should be a color like "#c2410c"/],
    ['an accent with a third shade', '{ "bridgeTheme": 1, "accent": { "light": "#ffffff", "dusk": "#000000" } }', /"accent" is .*dusk/],
    ['a mode there isn\'t', '{ "bridgeTheme": 1, "mode": "dim" }', /"mode" is "dim"; it can be light, dark, system/],
    ['your own picture', '{ "bridgeTheme": 1, "wallpaper": "picture" }', /stays on your device/],
    ['a wallpaper there isn\'t', '{ "bridgeTheme": 1, "wallpaper": "beach" }', /"wallpaper" is "beach"; it can be none, sunset/],
    ['a font there isn\'t', '{ "bridgeTheme": 1, "font": "comic" }', /"font" is "comic"; it can be geist, system, rounded/],
    ['a text size there isn\'t', '{ "bridgeTheme": 1, "textSize": "xxl" }', /"textSize" is "xxl"/],
    ['a density there isn\'t', '{ "bridgeTheme": 1, "density": "tight" }', /"density" is "tight"/],
    ['a terminal font that would break out of its CSS', '{ "bridgeTheme": 1, "terminal": { "font": "Menlo\\"; color: red" } }', /"terminal" › "font" is .*a font's name/],
    ['a terminal size too big', '{ "bridgeTheme": 1, "terminal": { "size": 40 } }', /"size" is 40; it should be a whole number from 9 to 24/],
    ['a terminal with something else', '{ "bridgeTheme": 1, "terminal": { "size": 13, "colour": "green" } }', /"terminal" has "colour"/],
    ['a field there isn\'t', '{ "bridgeTheme": 1, "acent": "#c2410c" }', /"acent" isn't a field of a theme file/],
    ['too big', `{ "bridgeTheme": 1, "name": "${'x'.repeat(70000)}" }`, /\d+ KB; a theme file is under 64 KB/],
  ]
  const bad = []
  for (const [what, text, want] of cases) {
    const r = F.readThemeFile(text, DEFAULT, LISTS)
    if (!r.errors?.length || r.patch || !r.errors.some((e) => want.test(e))) bad.push(`${what}: ${JSON.stringify(r).slice(0, 200)}`)
  }
  ok(!bad.length, `a file that isn't right (${cases.length} kinds) says what's wrong, and nothing of it is used`, bad)
  const two = F.readThemeFile('{ "bridgeTheme": 1, "mode": "dim", "accent": "orange", "font": "geist" }', DEFAULT, LISTS)
  ok(two.errors?.length === 2 && !two.patch, 'with more than one thing wrong, each is said', two)
}

// ---------- The terminal's font ----------
{
  const good = ['JetBrains Mono', 'Fira Code', 'Iosevka Term SS04', 'MesloLGS NF', 'Sarasa Mono SC', '等距更纱黑体 SC', 'SF Mono']
  const badNames = ['', 'Menlo"; color: red', 'a{b}', 'x;y', 'x'.repeat(61), '<script>']
  ok(good.every(T.goodFontName) && !badNames.some(T.goodFontName), 'a terminal font\'s name is letters, numbers, spaces and a few marks, never what could end the CSS it goes in', { good: good.filter((n) => !T.goodFontName(n)), bad: badNames.filter(T.goodFontName) })
  const css = T.familyCss('Menlo"; color: red')
  ok(T.familyCss('') === T.familyCss('JetBrains Mono') && /^"JetBrains Mono Variable"/.test(T.familyCss('')) && !/red/.test(css) && /^"Fira Code", "JetBrains Mono Variable"/.test(T.familyCss('Fira Code')) && /^"SF Mono", ui-monospace,/.test(T.familyCss('SF Mono')), 'its CSS: Bridge AI\'s own for none, the name first with Bridge AI\'s after it, SF Mono as Safari has it too, and nothing from a name that isn\'t one', { none: T.familyCss(''), fira: T.familyCss('Fira Code'), bad: css })
  // Every terminal takes its font and size from termFont.js: none sets its own.
  const dir = path.join(ROOT, 'src', 'components')
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsx')).map((f) => [f, read(`src/components/${f}`)]).filter(([, s]) => /new XTerm\(/.test(s))
  const off = files.filter(([, s]) => !/from '\.\.\/termFont\.js'/.test(s) || [...s.matchAll(/new XTerm\(\{([\s\S]*?)\}\)/g)].some((m) => !/fontFamily: (termFamily\(\)|family)(?!\w)/.test(m[1]))).map(([f]) => f)
  const sized = ['Terminal.jsx', 'LiveShell.jsx', 'HerdrView.jsx', 'Terminals.jsx'].filter((f) => !/fontSize: termFont\(\)|fontSize[,\s]/.test(read(`src/components/${f}`)) || !/termFont\(\)/.test(read(`src/components/${f}`)))
  ok(files.length >= 5 && !off.length && !sized.length, `every terminal (${files.map(([f]) => f).join(', ')}) takes the terminal's font from Appearance, and each sized as a terminal its size too`, { off, sized })
  ok(/s\.setProperty\('--term-font', String\(termSizeOf\(a\.termSize\) \|\| size\.term\)\)/.test(appearance) && /s\.setProperty\('--term-family', familyCss\(a\.termFont\)\)/.test(appearance), 'the terminal\'s size is its own or Appearance\'s text size\'s, and its font is set beside it')
}

// ---------- Usage counters ----------
{
  const SCHEMA = JSON.parse(read('shared/telemetry-schema.json'))
  const NAMES = ['look.accent.on', 'look.wallpaper.on', 'look.theme.imported', 'look.terminal.font']
  const gate = new RegExp(/export const fromWindow = \(name\) => \((\/.*\/)\.test/.exec(read('server/counts.js'))[1].slice(1, -1))
  ok(NAMES.every((n) => SCHEMA.counters[n] && /never/.test(SCHEMA.counters[n])) && NAMES.every((n) => gate.test(n)) && !gate.test('look.accent.#c2410c') && !gate.test('look.terminal.font.Menlo'), 'the look\'s usage counters (an accent or a wallpaper turned on, a theme imported, the terminal\'s font changed) are on the public list, each saying what it never has, and the window may count them, never with a color or a font in them', NAMES.filter((n) => !SCHEMA.counters[n] || !gate.test(n)))
  const raw = read('shared/telemetry-schema.json')
  ok(raw === `${JSON.stringify(SCHEMA, null, 2)}\n`, 'the list keeps its formatting (two spaces, a newline at the end)')
}

process.exit(done().fail ? 1 : 0)

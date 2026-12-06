import { useEffect, useMemo, useRef, useState } from 'react'
import { useMedia } from './layout.jsx'
import { THEMES, TEXT_SIZES, FONTS, DEFAULTS, ACCENTS, TERM_SIZES, termSizeOf, useAppearance, resolve, isDark, validHex, luminance } from '../appearance.js'
import { PRESETS, KINDS, gradientCss, canDesktop, readWall, readPicture, keep, presetWall, pictureWall, desktopWall } from '../wallpaper.js'
import { BUILT_IN, monoFonts, installed, monospace, goodFontName, fontName } from '../termFont.js'
import { themeFile, fileName, readThemeFile } from '../themeFile.js'
import { download, canDownload } from '../download.js'
import * as counts from '../counts.js'
import { PINS, usePins, setPin } from '../pins.js'
import { cloudOnly } from '../api.js'
import { t, tx, LANGS, chosen, setLang } from '../i18n/index.js'
import { Advanced, More } from './settings/Advanced.jsx'

// Preferences › Appearance, laid out like Slack's: color mode, theme, accent, wallpaper, Home's tiles
// (solid, or glass over the wallpaper), density (chat, the sidebar and Home), text size and language;
// under Advanced, the font, the terminal's font and size, the theme file, what's in the top bar and
// Reset.
const MODES = [
  { id: 'light', name: tx('Light') },
  { id: 'dark', name: tx('Dark') },
  { id: 'system', name: tx('Sync with system') },
]
const BASE = { light: { bg: '#eef0f3', pane: '#ffffff', line: '#dfe2e8' }, dark: { bg: '#0f1115', pane: '#1c2027', line: '#2a2f38' } }
// The accents to pick in one click, by name (appearance.js ACCENTS).
const ACCENT_NAMES = [tx('Blue'), tx('Orange'), tx('Green'), tx('Violet'), tx('Red'), tx('Teal')]
const OWN_ACCENT = '#d6487e' // where Any color starts (none of the ones above)

// A tiny window: frame (top bar and sidebar), a content pane, one accent bubble.
function Mini({ frame, accent, dark, split }) {
  const b = BASE[dark ? 'dark' : 'light']
  const f = frame || b.bg
  return (
    <svg className="ap-mini" viewBox="0 0 120 72" aria-hidden="true">
      {split ? (
        <>
          <rect width="60" height="72" fill={BASE.light.bg} />
          <rect x="60" width="60" height="72" fill={BASE.dark.bg} />
          <rect x="30" y="16" width="30" height="50" rx="4" fill={BASE.light.pane} />
          <rect x="60" y="16" width="54" height="50" rx="4" fill={BASE.dark.pane} />
        </>
      ) : (
        <>
          <rect width="120" height="72" fill={f} />
          <rect x="30" y="16" width="84" height="50" rx="4" fill={b.pane} stroke={frame ? 'none' : b.line} />
        </>
      )}
      <g fill={frame && !split ? (luminance(frame) > 0.4 ? 'rgb(18 21 27 / .45)' : 'rgb(255 255 255 / .55)') : '#8a92a3'} opacity={split ? 0.5 : 1}>
        <rect x="6" y="20" width="16" height="3" rx="1.5" />
        <rect x="6" y="28" width="12" height="3" rx="1.5" opacity=".7" />
        <rect x="6" y="36" width="14" height="3" rx="1.5" opacity=".7" />
      </g>
      <rect x="6" y="6" width="22" height="4" rx="2" fill={accent || '#2f6fe0'} opacity=".9" />
      <rect x="70" y="26" width="38" height="9" rx="4.5" fill={accent || '#2f6fe0'} />
      <rect x="38" y="42" width="44" height="4" rx="2" fill={dark ? '#3a404b' : '#d5d9e0'} />
      <rect x="38" y="50" width="30" height="4" rx="2" fill={dark ? '#3a404b' : '#d5d9e0'} />
    </svg>
  )
}

function Seg({ value, options, onChange, label }) {
  return (
    <div className="seg ap-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{t(o.name)}</button>
      ))}
    </div>
  )
}

function ColorField({ label, value, onChange }) {
  const [text, setText] = useState(value)
  useEffect(() => setText(value), [value])
  return (
    <label className="ap-color">
      <span className="ap-swatch" style={{ background: value }}>
        <input type="color" value={value.length === 4 ? `#${value.slice(1).split('').map((c) => c + c).join('')}` : value} onChange={(e) => onChange(e.target.value)} aria-label={t('{name} color', { name: label })} />
      </span>
      <span className="ap-color-text">
        <small>{label}</small>
        <input value={text} spellCheck={false} aria-label={label} onChange={(e) => { setText(e.target.value); if (validHex(e.target.value)) onChange(e.target.value.toLowerCase()) }} onBlur={() => setText(value)} />
      </span>
    </label>
  )
}

// Accent: the theme's own, one of a few, or any color (the system's color picker, or its hex typed).
// Where it's text, appearance.js makes it a shade darker or lighter as far as reading it needs.
function Accent({ a, save, dark }) {
  const mine = typeof a.accent === 'string' ? a.accent : a.accent?.light || null
  const own = !!mine && !ACCENTS.includes(mine)
  const theirs = resolve({ ...a, accent: null }, dark)?.accent || (dark ? '#6e99f2' : '#2a63c7')
  const pick = (c) => {
    if (c && !a.accent) counts.add('look.accent.on')
    save({ accent: c })
  }
  return (
    <section className="ap-sec" data-setting="accent">
      <h4>{t('Accent')}</h4>
      <p className="muted small">{t('Buttons, links and your messages, over any theme.')} <More>{t('Pick any color. Where it\'s text, it\'s made a shade darker or lighter as far as reading it needs, in light and dark.')}</More></p>
      <div className="ap-accents" role="radiogroup" aria-label={t('Accent')}>
        <button type="button" role="radio" aria-checked={!mine} className={`ap-acc-theme ${!mine ? 'on' : ''}`} onClick={() => pick(null)}>
          <span className="ap-dot" style={{ background: theirs }} />{t("Theme's")}
        </button>
        {ACCENTS.map((c, i) => (
          <button key={c} type="button" role="radio" aria-checked={mine === c} className={`ap-acc ${mine === c ? 'on' : ''}`} style={{ '--c': c }} aria-label={t(ACCENT_NAMES[i])} title={t(ACCENT_NAMES[i])} onClick={() => pick(c)} />
        ))}
        <label className={`ap-acc any ${own ? 'on' : ''}`} style={own ? { '--c': mine } : undefined} title={t('Any color')}>
          <input type="color" value={own ? mine : OWN_ACCENT} aria-label={t('Any color')} onChange={(e) => pick(e.target.value)} onClick={() => { if (!own) pick(OWN_ACCENT) }} />
        </label>
      </div>
      {own && <div className="ap-custom"><ColorField label={t('Your accent')} value={mine} onChange={pick} /></div>}
    </section>
  )
}

// Wallpaper: none, one of Bridge AI's, the Mac's desktop picture, or a picture of yours.
function Wallpaper({ a, save }) {
  const fileIn = useRef(null)
  const [busy, setBusy] = useState(null) // what it's doing: a kind
  const [error, setError] = useState(null)
  const [tick, setTick] = useState(0)
  const kind = KINDS.includes(a.wallpaper) ? a.wallpaper : 'none'
  const picture = useMemo(readPicture, [tick, a.wallpaper]) // eslint-disable-line react-hooks/exhaustive-deps
  const desk = useMemo(() => readWall('desktop'), [tick, a.wallpaper]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => readWall(kind), [tick, kind])
  const desktop = canDesktop()
  const show = (k) => {
    if (k !== 'none' && kind === 'none') counts.add('look.wallpaper.on')
    save({ wallpaper: k })
    setTick((n) => n + 1)
  }
  const make = async (k, how) => {
    setError(null)
    setBusy(k)
    try {
      const rec = await how()
      if (rec) keep(rec)
      show(k)
    } catch (e) {
      setError(e?.message || String(e))
    } finally { setBusy(null) }
  }
  const choose = (k) => {
    if (k === 'none') { setError(null); show('none'); return }
    if (k === 'picture') { if (picture) { setError(null); show('picture') } else fileIn.current?.click(); return }
    if (k === 'desktop') { make('desktop', () => desktopWall(null)); return }
    make(k, async () => presetWall(k))
  }
  const tile = (k, name, pic, o = {}) => (
    <button key={k} type="button" {...(o.radio === false ? {} : { role: 'radio', 'aria-checked': kind === k })} className={`ap-wall ${kind === k ? 'on' : ''} ${o.cls || ''}`} onClick={o.onClick || (() => choose(k))} disabled={!!busy} title={o.title}>
      <span className="ap-wall-pic" style={pic}>{o.inside}</span>
      <span className="ap-wall-name">{busy === k ? t('Making…') : name}</span>
    </button>
  )
  return (
    <section className="ap-sec" data-setting="wallpaper">
      <h4>{t('Wallpaper')}</h4>
      <p className="muted small">{t('Behind the sidebar and top bar, which let it show through.')} <More>{t('A picture behind the window\'s frame, blurred once as it\'s picked, with the frame see-through over it as far as its text still reads over the picture\'s lightest and darkest parts. Your own picture stays on this device, and only a small blurred copy of it is kept.')}</More></p>
      <div className="ap-walls" role="radiogroup" aria-label={t('Wallpaper')}>
        {tile('none', t('None'), null, { cls: 'none' })}
        {PRESETS.map((p) => tile(p.id, t(p.name), { background: gradientCss(p) }))}
        {desktop && tile('desktop', t('Desktop'), desk ? { backgroundImage: `url("${desk.url}")` } : null, { cls: desk ? '' : 'desk', title: t("This Mac's desktop picture") })}
        {picture && tile('picture', t('Your picture'), { backgroundImage: `url("${picture.url}")` })}
        {tile('add', picture ? t('Another…') : t('Picture…'), null, { cls: 'add', inside: '+', radio: false, onClick: () => fileIn.current?.click(), title: t('A picture of yours') })}
        <input ref={fileIn} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) make('picture', () => pictureWall(f)) }} />
      </div>
      {error ? <p className="error-text small" role="alert">{error}</p>
        : kind !== 'none' && !shown && !busy ? <p className="error-text small" role="alert">{t("This wallpaper's picture isn't kept in this browser any more, so there's none behind the frame. Pick it again.")}</p>
          : null}
    </section>
  )
}

// The terminal's font (Bridge AI's own, one this device has, or any by its name) and its text size
// (Appearance's, or one of its own), with how a terminal looks in them.
function TerminalFont({ a, save }) {
  const [fonts, setFonts] = useState(null) // null: still looking
  useEffect(() => { let on = true; monoFonts().then((f) => { if (on) setFonts(f) }); return () => { on = false } }, [])
  const name = fontName(a.termFont)
  const list = fonts || (name ? [name] : [])
  const [wantOther, setWantOther] = useState(false)
  // Another font: picked so, or one this device doesn't list (typed, or from a theme file).
  const other = wantOther || (!!fonts && !!name && !fonts.includes(name))
  const [typed, setTyped] = useState(name)
  useEffect(() => setTyped(name), [name])
  const [bad, setBad] = useState(null)
  // (Typed and Use pressed, it's set as the box loses focus and again as it's sent: changed once.)
  const last = useRef(a.termFont)
  const set = (n) => {
    if (n === last.current) return
    last.current = n
    counts.add('look.terminal.font')
    save({ termFont: n })
  }
  useEffect(() => { last.current = a.termFont }, [a.termFont])
  const commit = () => {
    const n = fontName(typed)
    if (!n) { setBad(null); return }
    if (!goodFontName(n)) { setBad(t('A font\'s name is letters, numbers, spaces and . _ + & - (60 at most).')); return }
    setBad(null)
    set(n === BUILT_IN ? '' : n)
  }
  const size = TEXT_SIZES.find((x) => x.id === a.text) || TEXT_SIZES[1]
  const note = !name ? null
    : !installed(name) ? t('{name} isn\'t on this device, so terminals use JetBrains Mono until it is.', { name })
      : !monospace(name) ? t('{name} isn\'t monospace, so columns won\'t line up in a terminal.', { name })
        : null
  return (
    <div className="ap-term" data-setting="terminal-font">
      <div className="ap-row">
        <div><h4>{t('Terminal Font')}</h4><p className="muted small">{t('Agents\' terminals and your own.')} <More>{t('The font and its size in every terminal: an agent\'s Terminal tab, a terminal of your own and herdr. The size is the least an agent\'s terminal shows; a wider pane fits its columns from there. Text size is Appearance\'s Text Size above.')}</More></p></div>
        <div className="ap-term-pick">
          <select className="st-input" aria-label={t('Terminal font')} value={other ? 'other' : name} onChange={(e) => { const v = e.target.value; if (v === 'other') { setWantOther(true); setTyped(other ? name : '') } else { setWantOther(false); setBad(null); set(v) } }}>
            <option value="">{t('JetBrains Mono (built in)')}</option>
            {list.map((f) => <option key={f} value={f}>{f}</option>)}
            <option value="other">{t('Another font…')}</option>
          </select>
          <select className="st-input ap-term-size" aria-label={t('Terminal text size')} value={termSizeOf(a.termSize)} onChange={(e) => save({ termSize: Number(e.target.value) })}>
            <option value={0}>{t('Text size ({n})', { n: size.term })}</option>
            {[...new Set([...TERM_SIZES, termSizeOf(a.termSize)])].filter(Boolean).sort((x, y) => x - y).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>
      {other && (
        <form className="ap-term-other" onSubmit={(e) => { e.preventDefault(); commit() }}>
          <input className="st-input" value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={commit} placeholder={t("A monospace font's name, like Fira Code")} aria-label={t("Terminal font's name")} spellCheck={false} maxLength={60} />
          <button className="ghost-btn strong" disabled={!fontName(typed) || fontName(typed) === name}>{t('Use')}</button>
        </form>
      )}
      {(bad || note) && <p className={bad ? 'error-text small' : 'muted small'} role={bad ? 'alert' : 'status'}>{bad || note}</p>}
      <pre className="ap-term-preview" aria-hidden="true"><b>~/bridge</b> $ npm test{'\n'}<i>✓</i> 214 passed  <span>0 failed</span></pre>
    </div>
  )
}

// Theme File: your look exported to a small JSON file, and one imported (themeFile.js says what's
// in it). What's wrong with a file is said, field by field.
function ThemeFile({ a, save }) {
  const fileIn = useRef(null)
  const [said, setSaid] = useState(null) // { ok, text, list }
  const exportIt = () => {
    const file = themeFile(a, { themes: THEMES })
    download(`${JSON.stringify(file, null, 2)}\n`, fileName(file), 'application/json')
    setSaid({ ok: true, text: a.wallpaper === 'picture' ? t('Exported {file}. Your own picture stays on this device, so the file has everything else.', { file: fileName(file) }) : t('Exported {file}.', { file: fileName(file) }) })
  }
  const importIt = async (f) => {
    setSaid(null)
    let text
    try { text = await f.text() } catch (e) { setSaid({ ok: false, text: t("{file} couldn't be read: {why}", { file: f.name, why: e?.message || String(e) }) }); return }
    const r = readThemeFile(text, a, { themes: THEMES, fonts: FONTS.map((x) => x.id), sizes: TEXT_SIZES.map((x) => x.id), wallpapers: KINDS.filter((k) => k !== 'picture') }, t)
    if (r.errors) { setSaid({ ok: false, text: t("{file} wasn't imported:", { file: f.name }), list: r.errors.slice(0, 6) }); return }
    save(r.patch)
    counts.add('look.theme.imported')
    const notes = []
    if (r.wallpaper === 'none') save({ wallpaper: 'none' })
    else if (r.wallpaper === 'desktop') {
      if (!canDesktop()) notes.push(t('The desktop picture is only in the Bridge AI app on a Mac, so the wallpaper stays as it was.'))
      else {
        try { const rec = await desktopWall(null); if (rec) keep(rec); save({ wallpaper: 'desktop' }) } catch (e) { notes.push(t("The wallpaper stays as it was: {why}", { why: e?.message || String(e) })) }
      }
    } else if (r.wallpaper) {
      try { keep(presetWall(r.wallpaper)); save({ wallpaper: r.wallpaper }) } catch (e) { notes.push(t("The wallpaper stays as it was: {why}", { why: e?.message || String(e) })) }
    }
    const tf = r.patch.termFont
    if (tf && !installed(tf)) notes.push(t('{name} isn\'t on this device, so terminals use JetBrains Mono until it is.', { name: tf }))
    setSaid({ ok: true, text: r.name ? t('Imported “{name}”.', { name: r.name }) : t('Imported {file}.', { file: f.name }), list: notes })
  }
  return (
    <section className="ap-sec" data-setting="theme-file">
      <h4>{t('Theme File')}</h4>
      <p className="muted small">{t('Your look in a small file, to keep, edit or share.')} <More>{t('Its colors, wallpaper, fonts and sizes as JSON, which you can edit. Importing one changes only what\'s in it. Your own picture stays on this device.')}</More></p>
      <div className="ap-file">
        {canDownload && <button type="button" className="ghost-btn strong" onClick={exportIt}>{t('Export')}</button>}
        <button type="button" className="ghost-btn strong" onClick={() => fileIn.current?.click()}>{t('Import…')}</button>
        <input ref={fileIn} type="file" accept=".json,application/json,text/plain" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importIt(f) }} />
      </div>
      {said && (
        <div className={`ap-said ${said.ok ? '' : 'bad'}`} role={said.ok ? 'status' : 'alert'}>
          <p className={said.ok ? 'muted small' : 'error-text small'}>{said.text}</p>
          {!!said.list?.length && <ul className={said.ok ? 'muted small' : 'error-text small'}>{said.list.map((x) => <li key={x}>{x}</li>)}</ul>}
        </div>
      )}
    </section>
  )
}

// In the Top Bar: the Status menu's pins (src/pins.js) as one list, so they're found outside the
// menu too. Only where there's the desktop's top bar: a phone's keeps to what needs you now.
function TopBarPins() {
  const pins = usePins()
  return (
    <section className="ap-sec" id="st-topbar" data-setting="topbar">
      <h4>{t('In the Top Bar')}</h4>
      <p className="muted small">{t('Each is in the Status menu too, with a pin that does the same.')} <More>{t('What shows in the top bar beside what needs you, search and the next meeting. Each is in the Status menu too, with a pin that does the same. On a smaller window they become icons first, then move into Status.')}</More></p>
      <div className="ap-pins">
        {PINS.map((x) => (
          <label key={x.id} className="st-check"><input type="checkbox" role="switch" checked={!!pins[x.id]} onChange={(e) => setPin(x.id, e.target.checked)} />
            <span><b>{t(x.label)}</b> <span className="muted small">{t(x.hint)}</span></span></label>
        ))}
      </div>
    </section>
  )
}

// Home's tiles: solid (on Home's own colour, under every theme) or glass, letting the wallpaper show
// through them, over the same blurred-once picture the frame uses, with a veil that keeps their words
// 4.5:1 (colors.js homeGlass). Glass with no wallpaper picks the first of Bridge AI's own. And
// Density, for chat, the sidebar and Home: Comfortable keeps tiles roomy, Compact fits more of them.
function HomeLook({ a, save }) {
  const [err, setErr] = useState(null)
  const glass = a.homeTiles === 'glass'
  const pick = (v) => {
    setErr(null)
    if (v === 'glass' && (!a.wallpaper || a.wallpaper === 'none' || !readWall(a.wallpaper))) {
      try { keep(presetWall(PRESETS[0].id)); save({ homeTiles: 'glass', wallpaper: PRESETS[0].id }) } catch (e) { setErr(e.message); return }
    } else save({ homeTiles: v })
    counts.add(`look.homeTiles.${v}`)
  }
  return (
    <section className="ap-sec ap-rows">
      <div className="ap-row" data-setting="home-tiles">
        <div><h4>{t("Home's Tiles")}</h4><p className="muted small">{glass ? t('Glass lets the wallpaper show through Home\'s tiles.') : t('Solid, on Home\'s own colour.')} <More>{t('Glass lets the wallpaper show through Home\'s tiles, over the same blurred picture the frame uses, with a veil that keeps their words easy to read. Picking it with no wallpaper picks {name}. With Reduce Transparency on, they stay solid.', { name: t(PRESETS[0].name) })}</More></p></div>
        <Seg label={t("Home's Tiles")} value={glass ? 'glass' : 'solid'} options={[{ id: 'solid', name: tx('Solid') }, { id: 'glass', name: tx('Glass') }]} onChange={pick} />
      </div>
      {err && <p className="error-text small" role="alert">{err}</p>}
      <div className="ap-row" data-setting="density">
        <div><h4>{t('Density')}</h4><p className="muted small">{t('Compact fits more messages, sidebar rows and tiles on Home.')}</p></div>
        <Seg label={t('Density')} value={a.density} options={[{ id: 'comfortable', name: tx('Comfortable') }, { id: 'compact', name: tx('Compact') }]} onChange={(v) => { save({ density: v }); counts.add(`look.density.${v}`) }} />
      </div>
    </section>
  )
}

// The Appearance panel; Settings shows it as one of its sections, and opens it at In the Top Bar
// from the Status menu (search.js: topbar).
export default function Appearance() {
  const [a, save] = useAppearance()
  const bar = useMedia('(min-width: 900px)') && !cloudOnly // the desktop's top bar (App.jsx's wide)
  const dark = isDark(a.mode)

  const current = resolve(a) || {}
  const accentNow = current.accent || (dark ? '#4e82ef' : '#2f6fe0')

  return (
    <div className="appearance">

        <section className="ap-sec" data-setting="color-mode">
          <h4>{t('Color Mode')}</h4>
          <div className="ap-modes">
            {MODES.map((m) => (
              <button key={m.id} type="button" className={`ap-tile ${a.mode === m.id ? 'on' : ''}`} aria-pressed={a.mode === m.id} onClick={() => save({ mode: m.id })}>
                <Mini dark={m.id === 'dark'} split={m.id === 'system'} accent={accentNow} />
                <span>{t(m.name)}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="ap-sec" data-setting="theme">
          <h4>{t('Theme')}</h4>
          <p className="muted small">{t('The window frame and the accent, light and dark.')} <More>{t('Colors the window frame (top bar, sidebar and tabs) and the accent. Each theme has its own dark-mode shade.')}</More></p>
          <div className="ap-themes">
            {THEMES.map((th) => {
              const c = resolve({ ...a, theme: th.id }, dark)
              return (
                <button key={th.id} type="button" className={`ap-tile ${a.theme === th.id ? 'on' : ''}`} aria-pressed={a.theme === th.id} onClick={() => save({ theme: th.id })}>
                  <Mini frame={c?.chrome} accent={c?.accent} dark={dark} />
                  <span>{t(th.name)}</span>
                </button>
              )
            })}
            <button type="button" className={`ap-tile ${a.theme === 'custom' ? 'on' : ''}`} aria-pressed={a.theme === 'custom'} onClick={() => save({ theme: 'custom' })}>
              <Mini frame={resolve({ ...a, theme: 'custom' }, dark)?.chrome} accent={resolve({ ...a, theme: 'custom' }, dark)?.accent} dark={dark} />
              <span>{t('Custom')}</span>
            </button>
          </div>
          {a.theme === 'custom' && (
            <div className="ap-custom">
              <ColorField label={t('Frame')} value={a.custom.chrome} onChange={(v) => save({ theme: 'custom', custom: { ...a.custom, chrome: v, chromeDark: undefined } })} />
            </div>
          )}
        </section>

        <Accent a={a} save={save} dark={dark} />
        <Wallpaper a={a} save={save} />
        <HomeLook a={a} save={save} />

        <section className="ap-sec ap-rows">
          <div className="ap-row" data-setting="text-size">
            <div><h4>{t('Text Size')}</h4><p className="muted small">{t('⌘+ and ⌘− zoom everything.')} <More>{t('Chat, the message box and the terminal. ⌘+ and ⌘− zoom everything.')}</More></p></div>
            <Seg label={t('Text Size')} value={a.text} options={TEXT_SIZES} onChange={(v) => save({ text: v })} />
          </div>
          <div className="ap-row" data-setting="language">
            <div><h4>{t('Language')}</h4><p className="muted small">{t('Not every screen is translated yet.')} <More>{t('Bridge AI\'s own words. Not every screen is translated yet; the rest shows in English.')}</More></p></div>
            <select className="st-input ap-lang" aria-label={t('Language')} value={chosen()} onChange={(e) => setLang(e.target.value)}>
              <option value="auto">{t('Match this computer')}</option>
              {LANGS.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
        </section>

        <Advanced order={10}>
          <section className="ap-sec ap-rows">
            <div className="ap-row" data-setting="font">
              <div><h4>{t('Font')}</h4><p className="muted small">{t('Code stays monospace; terminals have a font of their own, below.')}</p></div>
              <Seg label={t('Font')} value={a.font} options={FONTS} onChange={(v) => save({ font: v })} />
            </div>
            <TerminalFont a={a} save={save} />
          </section>
          <ThemeFile a={a} save={save} />
        </Advanced>

        {bar && <Advanced order={20}><TopBarPins /></Advanced>}

        <Advanced order={30}>
          <footer className="ap-foot">
            <button type="button" className="ghost-btn" onClick={() => save({ ...DEFAULTS, mode: 'system' })}>{t('Reset appearance')}</button>
          </footer>
        </Advanced>
    </div>
  )
}

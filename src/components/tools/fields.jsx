import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, onThisComputer } from '../../api.js'
import { t } from '../../i18n/index.js'
import { tildePath } from '../Rail.jsx'
import { extOf } from '../../tools.js'

// The fields a tool's form and a job's form are made of (src/tools.js opts and fields): a choice (a
// list, or buttons), a check, a number, a line, lines to paste, a password, a language; a folder on
// the computer; files or a folder, as picked. A choice can carry a line for some of its values (warn:
// Black Out Part's, for Pixelate and Blur).

export function Field({ o, v, set, langs }) {
  const id = `tl-${o.id}`
  // (A number on a slider, its value beside its name: Password Generator's length.)
  if (o.type === 'number' && o.slider) {
    return (
      <div className="na-field tl-field tl-slider">
        <label className="na-label" htmlFor={id}>{t(o.label)} <b>{v}</b></label>
        <input id={id} type="range" min={o.min} max={o.max} step={1} value={v} onChange={(e) => set(Number(e.target.value))} />
      </div>
    )
  }
  if (o.type === 'check') return <label className="tl-check"><input type="checkbox" checked={!!v} onChange={(e) => set(e.target.checked)} /> <span>{t(o.label)}</span></label>
  if (o.type === 'choice' && o.buttons) return <Buttons o={o} v={v} set={set} />
  const input = o.type === 'choice' ? <select id={id} value={v} onChange={(e) => set(e.target.value)}>{o.choices.map(([c, l]) => <option key={c} value={c}>{t(l)}</option>)}</select>
    : o.type === 'language' ? <select id={id} value={v} onChange={(e) => set(e.target.value)}><option value="">{t('Pick a language')}</option>{langs.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select>
      : o.type === 'lines' || o.type === 'paste' ? <textarea id={id} rows={o.rows || (o.type === 'paste' ? 5 : 3)} value={v} placeholder={o.placeholder ? t(o.placeholder) : ''} onChange={(e) => set(e.target.value)} spellCheck="false" autoCapitalize="off" autoCorrect="off" className={o.mono ? 'mono' : undefined} />
        : <input id={id} type={o.type === 'password' ? 'password' : o.type === 'number' ? 'number' : 'text'} value={v} min={o.min} max={o.max} placeholder={o.placeholder ? t(o.placeholder) : ''} autoComplete={o.type === 'password' ? 'new-password' : 'off'} spellCheck="false" autoCapitalize="off" autoCorrect="off" className={o.mono ? 'mono' : undefined} onChange={(e) => set(e.target.value)} />
  return (
    <div className="na-field tl-field">
      <label className="na-label" htmlFor={id}>{t(o.label)}</label>
      {input}
      {o.help && <span className="muted small">{t(o.help)}</span>}
      {o.warn?.on.includes(v) && <span className="tl-field-warn muted small" role="note"><Icon name="alert" size={12} /><span>{t(o.warn.text)}</span></span>}
    </div>
  )
}

// A choice as buttons side by side (Change Case's styles), wrapping on a narrow screen.
export function Buttons({ o, v, set }) {
  return (
    <div className="na-field tl-field">
      <span className="na-label" id={`tl-${o.id}-l`}>{t(o.label)}</span>
      <div className="seg tl-seg" role="radiogroup" aria-labelledby={`tl-${o.id}-l`}>
        {o.choices.map(([c, l]) => <button key={c} type="button" role="radio" aria-checked={v === c} className={v === c ? 'on' : ''} onClick={() => set(c)}>{t(l)}</button>)}
      </div>
    </div>
  )
}

// What's at a folder's path as it's typed (/api/dirs): whether it's there, whether macOS has let
// Bridge AI in, and the folders in it or that start so.
function useDirs(value, on = true) {
  const [dirs, setDirs] = useState({ dirs: [], exists: true, path: null })
  useEffect(() => {
    if (!on) return undefined
    const tm = setTimeout(() => api(`/dirs?q=${encodeURIComponent(value || '~/')}`).then(setDirs).catch(() => setDirs({ dirs: [], exists: true, path: null })), 120)
    return () => clearTimeout(tm)
  }, [value, on])
  return dirs
}
// The desktop app's own picker, only when this window is on the computer the job runs on.
const folderPicker = () => (onThisComputer() ? window.bridgeApp?.pickFolder : null)

// A folder on the computer: typed, with the folders under what's typed to pick from (as New Agent
// has them, so it works the same from a browser, a phone and another computer), or chosen in
// Finder in the desktop app. onState: whether it's there ({ exists, denied }).
export function FolderField({ f, value, set, onState }) {
  const id = `tl-${f.id}`
  const [open, setOpen] = useState(false)
  const dirs = useDirs(value)
  const ref = useRef(null)
  const pick = folderPicker()
  const missing = !!value.trim() && !dirs.exists
  useEffect(() => { onState?.({ exists: !value.trim() || dirs.exists, denied: !!dirs.denied }) }, [value, dirs.exists, dirs.denied]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="na-field tl-field">
      <label className="na-label" htmlFor={id}>{t(f.label)}{!f.required && <i>{t('optional')}</i>}</label>
      <div className={`na-dir${missing ? ' bad' : ''}`}>
        <Icon name="folder" size={13} />
        <input ref={ref} id={id} className="mono" value={value} placeholder={f.placeholder ? t(f.placeholder) : '~/Documents/…'} title={f.title || undefined} spellCheck="false" autoCapitalize="off" autoCorrect="off" autoComplete="off"
          onChange={(e) => { set(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => { if (e.key === 'Tab' && open && dirs.dirs[0] && !e.shiftKey && dirs.dirs[0] !== value) { e.preventDefault(); set(dirs.dirs[0]) } else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false) } }} />
        {pick && <button type="button" className="btn small na-pick" onClick={async () => { const p = await pick(dirs.path || undefined).catch(() => null); if (p) { set(tildePath(p)); setOpen(false) } }}>{t('Choose…')}</button>}
        {open && dirs.dirs.length > 0 && (
          <ul className="na-dirs" role="listbox" aria-label={t('Folders')}>
            {dirs.dirs.map((d) => <li key={d}><button type="button" onMouseDown={(e) => { e.preventDefault(); set(d); ref.current?.focus() }}>{d}</button></li>)}
          </ul>
        )}
      </div>
      {missing && <span className="na-warn">{dirs.denied ? t('macOS hasn\'t let Bridge AI into that folder yet: open it once in Files on this computer.') : t('There\'s no folder there.')}</span>}
      {f.help && <span className="muted small">{t(f.help)}</span>}
    </div>
  )
}

// Files or a folder, as picked (a right-click, a drop), each to take off; with none, a path typed
// (with the folders under it to pick from) or, in the desktop app on this computer, files or a
// folder chosen in Finder. value: { list: [{ name, path, root, rel }], typed }.
export function PathsField({ f, value, set }) {
  const id = `tl-${f.id}`
  const pickRef = useRef(null)
  const [open, setOpen] = useState(false)
  const dirs = useDirs(value.typed, !value.list.length)
  const here = onThisComputer() && !!window.bridgeApp?.pathOf
  const pick = folderPicker()
  const accept = f.takes ? f.takes.map((x) => `.${x}`).join(',') : undefined
  const odd = f.takes && [...value.list.map((x) => x.name), value.typed.trim()].filter(Boolean).find((n) => !f.takes.includes(extOf(n)))
  const choose = (e) => {
    const l = [...(e.target.files || [])].map((b) => ({ name: b.name, path: window.bridgeApp.pathOf(b) })).filter((x) => x.path)
    e.target.value = ''
    if (l.length) set({ list: f.one ? l.slice(0, 1) : [...value.list, ...l.filter((x) => !value.list.some((y) => y.path === x.path))], typed: '' })
  }
  return (
    <div className="na-field tl-field">
      <span className="na-label" id={`${id}-l`}>{t(f.label)}</span>
      {value.list.length > 0 ? (
        <ul className="tl-file-list" aria-labelledby={`${id}-l`}>
          {value.list.map((x) => (
            <li key={x.path || `${x.root}:${x.rel}`} className="tl-file">
              <Icon name={x.dir ? 'folder' : 'file'} size={13} />
              <span className="tl-file-name" title={x.path || x.name}>{x.name}</span>
              <button type="button" className="win-btn" onClick={() => set({ ...value, list: value.list.filter((y) => y !== x) })} aria-label={t('Remove {name}', { name: x.name })} title={t('Remove')}><Icon name="x" size={12} /></button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="na-dir">
          <Icon name={f.one ? 'file' : 'folder'} size={13} />
          <input id={id} aria-labelledby={`${id}-l`} className="mono" value={value.typed} placeholder={f.one ? '~/Downloads/….zip' : '~/Documents/…'} spellCheck="false" autoCapitalize="off" autoCorrect="off" autoComplete="off"
            onChange={(e) => { set({ ...value, typed: e.target.value }); setOpen(true) }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
          {open && dirs.dirs.length > 0 && (
            <ul className="na-dirs" role="listbox" aria-label={t('Folders')}>
              {dirs.dirs.map((d) => <li key={d}><button type="button" onMouseDown={(e) => { e.preventDefault(); set({ ...value, typed: d }) }}>{d}</button></li>)}
            </ul>
          )}
        </div>
      )}
      {(here || (pick && !f.one)) && (!f.one || !value.list.length) && (
        <div className="tl-add">
          {here && <button type="button" className="btn small" onClick={() => pickRef.current?.click()}><Icon name="plus" size={12} /> {f.one ? t('Choose a file…') : value.list.length ? t('Add files…') : t('Choose files…')}</button>}
          {pick && !f.one && !value.list.length && <button type="button" className="btn small" onClick={async () => { const p = await pick().catch(() => null); if (p) set({ list: [{ name: p.split(/[\\/]/).filter(Boolean).pop() || p, path: tildePath(p), dir: true }], typed: '' }) }}><Icon name="folder" size={12} /> {t('Choose a folder…')}</button>}
          {here && <input ref={pickRef} type="file" hidden multiple={!f.one} accept={accept} onChange={choose} />}
        </div>
      )}
      {odd && <span className="na-warn">{t('{name} isn\'t one of the kinds it opens ({kinds}).', { name: odd.split(/[\\/]/).pop(), kinds: f.takes.slice(0, 6).map((x) => `.${x}`).join(', ') })}</span>}
      {!value.list.length && !here && <span className="muted small">{f.one ? t('Type where it is, or pick it in Studio\'s folders and use Tools there.') : t('Type where they are, or pick them in Studio\'s folders and use Tools there.')}</span>}
    </div>
  )
}
// Whether a paths field's files are all of a kind it takes.
export const pathsOk = (f, value) => !f.takes || [...value.list.map((x) => x.name), value.typed.trim()].filter(Boolean).every((n) => f.takes.includes(extOf(n)))

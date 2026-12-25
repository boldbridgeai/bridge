import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { AcctDot } from '../AccountMenu.jsx'
import ProviderIcon, { AgentIcon } from '../settings/ProviderIcon.jsx'
import { useMedia } from '../layout.jsx'
import { modKey } from '../../enter.js'
import { searchRows, VALID_MODEL } from '../../models.js'
import { useFavorites } from './favorites.js'
import { t } from '../../i18n/index.js'
import './picker.css'
import { hereSaid } from '../models/says.js'

// The model picker: one place for the agent, its account, its model and its effort, in Home's
// message box, New Agent and a chat's message box (LaunchPicker.jsx, ModelChip.jsx), and as a plain
// list of models wherever only a model is picked (ModelSelect.jsx). On a computer it opens over the
// button; on a phone it's a sheet with the same things in it.
//
// sources: what's down the side, in order, each:
//   { key, kind (an agent's) | provider | icon, letter (its account's, when there are several),
//     label, sub (the account), plan, dim (not installed, or signed out),
//     rows (src/models.js; null while they load), load(), on: the id in use,
//     top: a row above the list ({ id, name, sub }), or several, setup: what to do before it can be used,
//     note: said over the list, none: instead of a list, blocked: why nothing can be picked now
//     (off: nothing can, and it's plain why), tip: what the column says it does, where: the same
//     over its matches when another is searched,
//     find(q): more models by name, typed: a model can be named, more: under the list,
//     effort: { levels, on, name(l), title(l), says, act, pick(l) }, speed: the same,
//     runs: the same, for what a model on this computer runs in (an agent, or a chat of Bridge AI's),
//     foot: how much is left, fav: what a star on one of its models is kept as, pick(row) }
//   gap: a space before it in the column.

const useNarrow = () => {
  const small = useMedia('(max-width: 640px)')
  return small || (typeof document !== 'undefined' && !!document.querySelector('.app.narrow'))
}
const touch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

// What a source is, drawn: the agent's or the provider's mark, with its account's letter on it.
export function SourceMark({ s, size = 22 }) {
  return (
    <span className="mpk-mark">
      {s.kind ? <AgentIcon kind={s.kind} size={size} name={s.kindLabel || s.label} /> : s.provider ? <ProviderIcon id={s.provider} size={size} name={s.label} /> : <Icon name={s.icon || 'layers'} size={Math.round(size * .8)} />}
      {s.letter && <span className="mpk-letter" aria-hidden="true">{s.letter}</span>}
    </span>
  )
}
const fullName = (s) => [s.label, s.sub].filter(Boolean).join(', ')

// Over the button that opened it, above or below as there's room, or up from the bottom of a phone.
// fit: only as tall as what's in it (a plain list of models).
export function PickerFrame({ anchor, onClose, label, className = '', children, tall = 424, wide = 396, fit = false }) {
  const phone = useNarrow()
  const ref = useRef(null)
  const [at, setAt] = useState(null)
  useLayoutEffect(() => {
    const place = () => {
      // A phone's keyboard covers the bottom of the page: the sheet stands on it.
      if (phone) {
        const v = window.visualViewport
        const under = v ? Math.max(0, window.innerHeight - v.height - v.offsetTop) : 0
        setAt({ bottom: under, maxHeight: Math.round((v ? v.height : window.innerHeight) * .86), ...(fit && { height: 'auto' }) })
        return
      }
      const el = anchor?.current
      if (!el) return
      const r = el.getBoundingClientRect()
      const below = window.innerHeight - r.bottom - 14 // (the same height whatever it shows, so nothing jumps under the pointer)
      const above = r.top - 14
      const up = below < tall && above > below
      const height = Math.max(200, Math.min(tall, up ? above : below))
      const width = Math.min(wide, window.innerWidth - 16)
      // (By the button's right edge where its left would put it past what the button is in: a dialog, or the window.)
      const edge = Math.min(window.innerWidth, el.closest('.modal, .panel')?.getBoundingClientRect().right || Infinity) - 8
      const left = r.left + width <= edge ? r.left : Math.min(r.right, window.innerWidth - 8) - width
      setAt({ left: Math.max(8, left), width, ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }), [fit ? 'maxHeight' : 'height']: height })
    }
    place()
    const moved = (e) => { if (!ref.current?.contains(e.target)) place() }
    window.addEventListener('resize', place)
    window.addEventListener('scroll', moved, true)
    window.visualViewport?.addEventListener('resize', place)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', moved, true); window.visualViewport?.removeEventListener('resize', place) }
  }, [phone, anchor, tall, wide, fit])
  // Pressed outside it: closed. A press in it isn't one outside whatever it was opened from (a menu, a
  // panel), so that stays open behind it.
  const closing = useRef(onClose)
  closing.current = onClose
  useEffect(() => {
    const down = (e) => { if (!ref.current?.contains(e.target) && !anchor?.current?.contains(e.target)) closing.current() }
    const el = ref.current?.closest('.mpk-back') || ref.current
    const kept = (e) => { e.stopPropagation(); if (e.type === 'mousedown' && e.target === el && el !== ref.current) closing.current() }
    document.addEventListener('mousedown', down)
    for (const x of ['mousedown', 'pointerdown']) el?.addEventListener(x, kept)
    return () => { document.removeEventListener('mousedown', down); for (const x of ['mousedown', 'pointerdown']) el?.removeEventListener(x, kept) }
  }, [phone]) // eslint-disable-line react-hooks/exhaustive-deps
  // Over what its button is in, when that's over everything already (a dialog of a meeting's, say).
  const [over] = useState(() => { let z = 0; for (let el = anchor?.current; el; el = el.parentElement) z = Math.max(z, Number(getComputedStyle(el).zIndex) || 0); return z >= 215 ? { zIndex: z + 1 } : null })
  const box = (
    <div ref={ref} className={`mpk ${phone ? 'sheet' : ''} ${className}`} role="dialog" aria-label={label} aria-modal={phone || undefined} tabIndex={-1} style={at ? { ...at, ...over } : { opacity: 0 }}>
      {children}
    </div>
  )
  return createPortal(phone ? <div className="mpk-back" style={over || undefined}>{box}</div> : box, document.querySelector('.app') || document.body)
}

// start: the source it opens at. settled: false while the agents or accounts are still being asked for,
// when that can change: it follows it until then, or until another is picked.
export default function ModelPicker({ sources, start, settled = true, anchor, onClose, label, favorites = true, placeholder = null, size = null }) {
  const fav = useFavorites()
  const id = useId()
  const box = useRef(null)
  const input = useRef(null)
  const listRef = useRef(null)
  const [picked, setAt] = useState(settled ? start || sources[0]?.key : null)
  useEffect(() => { if (settled) setAt((x) => x || start) }, [settled]) // eslint-disable-line react-hooks/exhaustive-deps
  const [q, setQ] = useState('')
  const [active, setActive] = useState(null) // the row the arrows are on: `${source} ${id}`
  const [found, setFound] = useState(null) // { q, rows }: more models, by name, from the server
  const starred = useMemo(() => (favorites ? { key: 'favorites', icon: 'star', label: t('Favorites'), rows: [], favorites: true } : null), [favorites])
  const all = starred ? [starred, ...sources] : sources
  // (One that's gone from the column, as an agent's own icon is once it has a second account: that agent still.)
  const at = picked || start
  const kindOf = (key) => String(key || '').split(':')[0]
  const s = all.find((x) => x.key === at) || all.find((x) => x.kind && x.kind === kindOf(at) && (x.on != null || x.usual)) || all.find((x) => x.kind && x.kind === kindOf(at)) || sources[0] || starred
  const close = (back = true) => { onClose(); if (back) anchor?.current?.querySelector('[aria-haspopup]')?.focus() }

  // The models of what's picked at the side; for Favorites, of each with a starred one.
  useEffect(() => {
    if (s?.favorites) { for (const x of sources) if (x.rows === null && fav.list.some((f) => f.startsWith(`${x.fav} `))) x.load?.() } else if (s?.rows === null) s.load?.()
  }, [s?.key, s?.rows, fav.list]) // eslint-disable-line react-hooks/exhaustive-deps

  const query = q.trim()
  // More by name, from a provider's whole list (OpenRouter's hundreds).
  useEffect(() => {
    if (!s?.find || query.length < 2) { setFound(null); return undefined }
    let gone = false
    const wait = setTimeout(() => { s.find(query).then((rows) => { if (!gone) setFound({ q: query, rows }) }, () => { if (!gone) setFound({ q: query, rows: [] }) }) }, 160)
    return () => { gone = true; clearTimeout(wait) }
  }, [query, s?.key]) // eslint-disable-line react-hooks/exhaustive-deps

  // What's listed, as { s, row, head }: the source's models, or its matches, then other sources'.
  const items = useMemo(() => {
    if (!s) return []
    const out = []
    if (s.favorites) {
      for (const f of fav.list) {
        const src = sources.find((x) => x.fav && f.startsWith(`${x.fav} `) && !x.dim && x.usual !== false) || sources.find((x) => x.fav && f.startsWith(`${x.fav} `) && !x.dim)
        const row = src?.rows?.find((r) => r.ids.includes(f.slice(src.fav.length + 1)))
        if (row && (!query || searchRows([row], query).length)) out.push({ s: src, row, from: true })
      }
      return out
    }
    const rows = s.rows || []
    if (!query) {
      for (const row of [s.top].flat()) if (row) out.push({ s, row, top: true })
      rows.forEach((row, i) => out.push({ s, row, head: row.group && row.group.id !== rows[i - 1]?.group?.id ? t(row.group.label) : null }))
      return out
    }
    const hits = searchRows([...[s.top].flat().filter((x) => x?.search), ...rows], query)
    for (const row of hits) out.push({ s, row, maker: true })
    if (found?.q === query) for (const row of found.rows) if (!rows.some((r) => r.ids.includes(row.id))) out.push({ s, row, maker: true })
    // One it doesn't list, by its name as typed.
    if (s.typed && VALID_MODEL.test(query) && !rows.some((r) => r.ids.includes(query)) && (!out.length || /[-\d:/]/.test(query))) out.push({ s, row: { id: query, name: t('Use “{name}”', { name: query }), ids: [query], sub: out.length ? null : t('A model by its own name') }, plain: true })
    for (const x of sources) {
      if (x.key === s.key || x.dim || !x.rows || x.usual === false) continue
      searchRows(x.rows, query).slice(0, 5).forEach((row, i) => out.push({ s: x, row, head: i ? null : x.where || fullName(x), from: true }))
    }
    return out.slice(0, 200)
  }, [s, sources, query, found, fav.list])

  const keyOf = (x) => `${x.s.key} ${x.row.id}`
  const inUse = (x) => x.s.on != null && (x.row.ids ? x.row.ids.includes(x.s.on) || x.row.base === x.s.on : x.row.id === x.s.on)
  const can = (x) => !x.s.blocked && !x.s.off && !x.row.off
  // The arrows start at the one in use (of this source, or the same model on another account), else the first.
  const first = (query ? null : items.find(inUse) || items.find((x) => x.s.like != null && x.row.ids?.includes(x.s.like))) || items[0] || null
  const here = items.find((x) => keyOf(x) === active) || first
  useEffect(() => { setActive(null) }, [s?.key, query])
  useEffect(() => { if (here) document.getElementById(`${id}-${items.indexOf(here)}`)?.scrollIntoView({ block: 'nearest' }) }, [here && keyOf(here), s?.key]) // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (x) => { if (x && can(x)) x.s.pick(x.row) }
  const move = (d) => { if (!items.length) return; const i = items.indexOf(here); setActive(keyOf(items[(i + d + items.length) % items.length])) }
  const go = (key) => { setAt(key); setQ('') }

  // Typing goes to the search at once; on a phone its keyboard would cover the list, so it waits to be tapped.
  useEffect(() => { (touch() ? box.current?.closest('.mpk') : input.current)?.focus({ preventScroll: true }) }, [])
  // Esc and ⌘1 to ⌘9 wherever the focus is, before anything else in the window hears them.
  const latest = useRef(null)
  latest.current = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation()
      if (q) { setQ(''); input.current?.focus() } else close()
      return
    }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && /^Digit[1-9]$/.test(e.code)) {
      e.preventDefault(); e.stopPropagation()
      pick(items[Number(e.code.slice(5)) - 1])
    }
  }
  useEffect(() => {
    const k = (e) => latest.current(e)
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [])
  const rail = () => box.current?.querySelector('.mpk-side [aria-selected="true"]')
  const levels = () => box.current?.querySelector('.mc-lvl[aria-checked="true"]') || box.current?.querySelector('.mc-lvl')
  const onSearchKey = (e) => {
    const el = e.currentTarget
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1) }
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); pick(here) }
    else if (e.key === 'ArrowLeft' && el.selectionStart === 0 && el.selectionEnd === 0 && rail()) { e.preventDefault(); rail().focus() }
    else if (e.key === 'ArrowRight' && el.selectionStart === el.value.length && levels()) { e.preventDefault(); levels().focus() }
  }
  const onSideKey = (e) => {
    const list = [...e.currentTarget.querySelectorAll('button')]
    const i = list.indexOf(document.activeElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const next = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]
      next.focus()
      if (next.dataset.key) go(next.dataset.key)
    } else if (e.key === 'ArrowRight') { e.preventDefault(); input.current?.focus() }
  }

  const row = (x, i) => {
    const on = inUse(x)
    const r = x.row
    const star = x.s.fav && !x.top && !x.plain ? `${x.s.fav} ${r.id}` : null
    const isFav = star && fav.has(x.s.fav, r)
    const sub = x.from ? [fullName(x.s), r.sub].filter(Boolean).join(' · ') : x.maker && r.group ? [t(r.group.label), r.sub].filter(Boolean).join(' · ') : r.sub
    return (
      <div key={keyOf(x)} className={`mpk-row ${here === x ? 'at' : ''} ${on ? 'on' : ''}`} role="presentation" onMouseMove={() => { if (here !== x) setActive(keyOf(x)) }}>
        <button type="button" id={`${id}-${i}`} role="option" aria-selected={on} tabIndex={-1} className={`mpk-item ${x.top || (r.sub && !x.from && !x.maker) || sub ? 'two' : ''}`} data-model={r.id} data-source={x.s.key} disabled={!can(x)} onClick={() => pick(x)}
          title={r.id && r.id !== r.name && !x.top ? `${r.name} (${r.id})` : r.name}>
          <span className="mpk-check">{on && <Icon name="check" size={13} />}</span>
          {x.from ? <SourceMark s={x.s} size={16} /> : r.mark && <SourceMark s={r.mark} size={16} />}
          <span className="mpk-text"><span className="mpk-name">{r.name}</span>{(sub || r.note || r.here) && <span className="mpk-sub">{[sub, r.note, hereSaid(r.here)].filter(Boolean).join(' · ')}</span>}</span>
        </button>
        {star && <button type="button" tabIndex={-1} className={`mpk-star ${isFav ? 'on' : ''}`} aria-pressed={!!isFav} aria-label={isFav ? t('Take {name} out of Favorites', { name: r.name }) : t('Add {name} to Favorites', { name: r.name })} title={isFav ? t('Take out of Favorites') : t('Add to Favorites')} onClick={() => fav.toggle(x.s.fav, r)}><Icon name="star" size={13} /></button>}
        {i < 9 && !touch() && <kbd className="mpk-key" aria-hidden="true">{modKey() === '⌘' ? `⌘${i + 1}` : i + 1}</kbd>}
      </div>
    )
  }
  const lists = !s?.none
  const searching = !!(s?.find && query.length >= 2 && found?.q !== query)
  return (
    <PickerFrame anchor={anchor} onClose={() => close(false)} label={label} {...size}>
      <div className="mpk-body" ref={box}>
        {all.length > 1 && (
          <div className="mpk-side" role="tablist" aria-orientation="vertical" aria-label={t('Agents and accounts')} onKeyDown={onSideKey}>
            {all.map((x) => (
              <button type="button" key={x.key} role="tab" data-key={x.key} aria-selected={s.key === x.key} tabIndex={s.key === x.key ? 0 : -1} className={`mpk-tab ${s.key === x.key ? 'on' : ''} ${x.dim ? 'dim' : ''} ${x.gap ? 'gap' : ''} ${x.on != null && !x.favorites ? 'now' : ''}`}
                aria-label={[x.tip || fullName(x), x.dim].filter(Boolean).join(', ')} title={[x.tip || fullName(x), x.dim].filter(Boolean).join(' · ')} onClick={() => go(x.key)}>
                <SourceMark s={x} />
              </button>
            ))}
          </div>
        )}
        <div className="mpk-main" role={all.length > 1 ? 'tabpanel' : undefined} aria-label={s ? fullName(s) : undefined}>
          {lists && <div className="mpk-search">
            <Icon name="search" size={14} />
            <input ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onSearchKey} placeholder={placeholder || (s?.typed ? t('Search, or type a model name') : t('Search models'))} aria-label={t('Search models')} role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-activedescendant={here ? `${id}-${items.indexOf(here)}` : undefined}
              autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            {q && <button type="button" className="mpk-clear" aria-label={t('Clear search')} onClick={() => { setQ(''); input.current?.focus() }}><Icon name="x" size={12} /></button>}
          </div>}
          <div className="mpk-scroll">
            {s && all.length > 1 && !query && <div className="mpk-head"><span className="mpk-head-name">{s.label}{s.sub && <span className="mpk-head-sub"> · {s.acct && <AcctDot a={s.acct} />}{s.sub}</span>}</span>{s.plan && <span className="plan-tag">{s.plan}</span>}</div>}
            {s?.setup && !query && <div className="mpk-setup">{s.setup}</div>}
            {s?.blocked && <p className="model-note" role="status">{s.blocked}</p>}
            {s?.note && !query && <div className="mpk-says-over">{s.note}</div>}
            {s?.none && !query && <div className="mpk-none">{s.none}</div>}
            {s && !s.none && !s.setup && s.rows === null && <p className="model-note muted" role="status">{t('Looking for its models…')}</p>}
            <div className="mpk-list" ref={listRef} id={`${id}-list`} role="listbox" aria-label={s ? t('Models: {name}', { name: fullName(s) }) : t('Models')}>
              {items.map((x, i) => [x.head && <div key={`h-${x.s.key}-${x.head}`} className="mpk-group" role="presentation">{x.head}</div>, row(x, i)])}
            </div>
            {searching && <p className="model-note muted" role="status">{t('Searching models…')}</p>}
            {query && !items.length && !searching && <p className="model-note muted" role="status">{t('No matching models')}</p>}
            {s?.favorites && !query && !items.length && <p className="model-note muted">{t('Star a model to keep it here.')}</p>}
            {s?.more && !query && <div className="mpk-more">{s.more}</div>}
          </div>
          {!s?.favorites && [['effort', s?.effort], ['speed', s?.speed], ['runs', s?.runs]].map(([what, e]) => e && <Levels key={what} e={e} name={what === 'effort' ? t('Effort') : what === 'speed' ? t('Speed') : t('Run with')} back={() => input.current?.focus()} off={!!s.blocked} />)}
          {s?.foot && <div className="mpk-foot">{s.foot}</div>}
        </div>
      </div>
    </PickerFrame>
  )
}

// Effort, or Codex's speed: one row of levels, the one it's on ticked, and why under it.
function Levels({ e, name, back, off }) {
  const onKeyDown = (ev) => {
    const list = [...ev.currentTarget.querySelectorAll('.mc-lvl')]
    const i = list.indexOf(document.activeElement)
    if (i < 0) return
    if (ev.key === 'ArrowRight') { ev.preventDefault(); list[Math.min(list.length - 1, i + 1)].focus() }
    else if (ev.key === 'ArrowLeft') { ev.preventDefault(); if (i) list[i - 1].focus(); else back() }
    else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); back() }
  }
  return (
    <div className="mpk-effort">
      <span className="mpk-effort-name" aria-hidden="true">{name}</span>
      {e.levels.length > 0 && (
        <div className="mc-levels" role="radiogroup" aria-label={name} onKeyDown={onKeyDown}>
          {e.levels.map((x) => (
            <button type="button" key={x} data-level={x} role="radio" aria-checked={e.on === x} tabIndex={e.on === x || (!e.levels.includes(e.on) && x === e.levels[0]) ? 0 : -1} className={`mc-lvl ${e.on === x ? 'on' : ''}`} disabled={off} onClick={() => e.pick(x)} aria-label={e.name(x)} title={e.title?.(x)}>{e.short?.(x) || e.name(x)}</button>
          ))}
        </div>
      )}
      {(e.says || e.act) && <span className="mpk-says">{e.says}{e.says && e.act ? ' ' : ''}{e.act}</span>}
    </div>
  )
}

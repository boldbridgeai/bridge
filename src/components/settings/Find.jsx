import { useEffect, useRef } from 'react'
import Icon, { Gi } from '../Icon.jsx'
import { findSettings, placeOf } from './search.js'
import { t } from '../../i18n/index.js'

// Settings' search: a box over the list of sections, and, once something's typed, what answers it in
// the list's place (children), best first, by each setting's name and the everyday words beside it
// (search.js, which ⌘K goes by too). It's all in the app: no model is asked and nothing is sent.
// Up and Down go through them, Enter opens the one marked and goes to it, Escape empties the box
// (and closes Settings once it's empty: onEscape); / or ⌘F comes back to it (Ctrl+F). The last row
// asks the same in Help, and is all there is when nothing matches, which it says.
// sections: Settings' own, for each one's icon (color: theirs). mark: the one marked in what's found.
// onPick(setting, { keys }): keys, when it was Enter.
const MOST = 12
export default function Find({ q, setQ, conf, sections, color, mark, setMark, onPick, onEscape, phone = false, children }) {
  const input = useRef(null)
  const list = useRef(null)
  const typed = q.trim()
  const hits = typed ? findSettings(typed, conf).slice(0, MOST) : []
  const asked = typed.length >= 2
  const ask = () => window.dispatchEvent(new CustomEvent('bridge-open-manual', { detail: { q: typed } }))
  const rows = asked ? [...hits.map((x) => x.id), ':help'] : []
  const at = rows.includes(mark) ? mark : rows[0]
  const move = (id) => { setMark(id); list.current?.querySelector(`[data-hit="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' }) }
  const go = (id, how) => { setMark(id); if (id === ':help') ask(); else onPick(hits.find((x) => x.id === id), how) }
  // (Not while you type somewhere else in Settings.)
  useEffect(() => {
    const k = (e) => {
      if (e.defaultPrevented || !input.current || e.target.closest?.('input:not([type=checkbox], [type=radio]), textarea, select, [contenteditable="true"]')) return
      if (e.key === '/' ? !(e.metaKey || e.ctrlKey || e.altKey) : (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') { e.preventDefault(); input.current.focus(); input.current.select() }
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const onKey = (e) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (q) setQ(''); else onEscape?.(); return }
    if (!rows.length) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(rows[(rows.indexOf(at) + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]) }
    if (e.key === 'Enter') { e.preventDefault(); go(at, { keys: true }) }
  }
  const icon = (x) => { const s = sections.find((y) => y.id === x.section || y.tabs?.some((z) => z.id === x.section)); return s && <Gi icon={s.icon} color={color[s.id]} size={phone ? 16 : 12} className={phone ? 'gi-m' : 'gi-s'} /> }
  const row = (id, what) => <button key={id} type="button" role="option" id={`st-hit-${id}`} data-hit={id} aria-selected={at === id} tabIndex={-1} className={`st-hit${at === id ? ' on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => go(id, {})}>{what}</button>
  return (
    <>
      <div className="st-find">
        <Icon name="search" size={14} />
        <input ref={input} type="search" role="combobox" value={q} onChange={(e) => { setQ(e.target.value); setMark(null) }} onKeyDown={onKey} placeholder={t('Search Settings')} aria-label={t('Search Settings')} aria-expanded={asked} aria-controls={asked ? 'st-hits' : undefined} aria-activedescendant={asked ? `st-hit-${at}` : undefined} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck="false" enterKeyHint="search" />
        {q && <button type="button" className="st-find-x" onClick={() => { setQ(''); input.current?.focus() }} aria-label={t('Clear the search')}><Icon name="x" size={phone ? 16 : 12} /></button>}
      </div>
      {!asked ? children : (
        <>
          {!hits.length && <p className="muted small st-none" role="status">{t('Nothing in Settings matches “{q}”. Try another word for it, or ask in Help.', { q: typed })}</p>}
          <div className="st-hits" id="st-hits" role="listbox" aria-label={t('Settings found')} ref={list}>
            {hits.map((x) => row(x.id, <>{icon(x)}<span><b>{t(x.label)}</b><span className="muted small">{placeOf(x)}</span></span></>))}
            {row(':help', <><Icon name="help" size={phone ? 18 : 15} className="st-hit-help" /><span><b>{t('Ask in Help')}</b><span className="muted small">{t('Look for “{q}” in the manual', { q: typed })}</span></span></>)}
          </div>
        </>
      )}
    </>
  )
}

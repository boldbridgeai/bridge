import { useEffect, useId, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, refetch } from '../../api.js'
import { t, tx } from '../../i18n/index.js'

// A meeting's tags (server/meetings.js Tags): who it's with and what it's about, a customer, a
// project or a product. At the top of its page (on a phone, with when it was and who was there),
// each a chip that opens the list of meetings with it, with × to take it off; Add a tag (there, and
// in its ⋯ menu) offers the organizations and projects you have and the tags on your other meetings
// as you type. With tags, its transcript, AI Assist and its notes keep to them, and
// draw on earlier meetings with the same ones.

// Where a tag came from, said on it.
const BY = { you: tx('Added by you'), invite: tx('From the invite'), title: tx("From the meeting's name"), series: tx('From the meeting before it in this series'), summary: tx('From the summary') }

// The list asked for with a tag picked (a tag on a meeting's page, then back to the list).
let pendingTag = null
export const askTag = (name) => { pendingTag = name; window.dispatchEvent(new CustomEvent('bridge-meetings-tag')) }
export const peekTag = () => pendingTag
export const takeTag = () => { const x = pendingTag; pendingTag = null; return x }

// adding: start with the box to add one open (⋯'s Add a tag…); onDone once it's closed.
export function TagChips({ id, tags = [], onOpenTag, onChange, onMsg, adding: asked = false, onDone, disabled = false }) {
  const [adding, setAdding] = useState(null) // what's typed, while a tag is added
  const [offer, setOffer] = useState([]) // what's offered as it's typed
  const [busy, setBusy] = useState(false)
  const listId = useId()
  const change = async (body) => {
    setBusy(true)
    try { await api(`/meetings/${encodeURIComponent(id)}`, { method: 'PATCH', body: { tags: body } }); onChange?.(); refetch('/meetings') } catch (e) { onMsg?.({ error: true, text: e.message }) } finally { setBusy(false) }
  }
  const start = () => {
    setAdding('')
    api('/meetings/tags').then((r) => setOffer((r?.tags || []).map((x) => x.name)), () => setOffer([]))
  }
  useEffect(() => { if (asked) start() }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps
  const stop = () => { setAdding(null); onDone?.() }
  const add = () => {
    const name = String(adding || '').trim()
    stop()
    if (name && !tags.some((x) => x.name.toLowerCase() === name.toLowerCase())) change({ add: [name] })
  }
  const have = new Set(tags.map((x) => x.name.toLowerCase()))
  return (
    <>
      {tags.map((x) => (
        <span key={x.name} className="mt-tag">
          <button type="button" className="mt-tag-name" onClick={() => onOpenTag?.(x.name)} title={`${t('Meetings with {name}', { name: x.name })}\n${t(BY[x.by] || BY.you)}`}>
            <Icon name="tag" size={10} /> <span>{x.name}</span>
          </button>
          {!disabled && <button type="button" className="mt-tag-x" onClick={() => change({ remove: [x.name] })} disabled={busy} aria-label={t('Take off {name}', { name: x.name })} title={t("Take this tag off. It isn't added again by itself.")}><Icon name="x" size={9} /></button>}
        </span>
      ))}
      {!disabled && (adding != null
        ? <>
          <input className="mt-inline mt-tag-in" value={adding} autoFocus list={listId} placeholder={t('A customer, a project…')} onChange={(e) => setAdding(e.target.value)} onBlur={add}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); stop() } }} aria-label={t('Add a tag')} />
          <datalist id={listId}>{offer.filter((n) => !have.has(n.toLowerCase())).slice(0, 50).map((n) => <option key={n} value={n} />)}</datalist>
        </>
        : <button type="button" className="path-chip mt-tag-add" onClick={start} disabled={busy}
          title={t("Who it's with or what it's about: a customer, a project, a product. Its transcript, AI Assist and its notes keep to them, and draw on earlier meetings with the same tags.")}>
          <Icon name="tag" size={10} /> <span>{tags.length ? t('Add a tag') : t('Add tags')}</span>
        </button>)}
    </>
  )
}

// The list's tags to pick from (the ones most of your meetings have), each showing only the meetings
// with it; the one picked again shows them all.
export function TagFilter({ meetings = [], tag, onTag }) {
  const n = new Map()
  for (const m of meetings) for (const x of m.tags || []) { const k = x.name.toLowerCase(); n.set(k, { name: n.get(k)?.name || x.name, count: (n.get(k)?.count || 0) + 1 }) }
  const top = [...n.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8)
  if (tag && !top.some((x) => x.name.toLowerCase() === tag.toLowerCase())) top.push({ name: tag, count: n.get(tag.toLowerCase())?.count || 0 })
  if (!top.length) return null
  return (
    <div className="mt-tagbar" role="group" aria-label={t('Tags')}>
      {top.map((x) => {
        const on = !!tag && x.name.toLowerCase() === tag.toLowerCase()
        return (
          <button key={x.name} type="button" aria-pressed={on} className={on ? 'on' : ''} onClick={() => onTag(on ? null : x.name)} title={on ? t('Show every meeting') : t('Only the meetings with {name}', { name: x.name })}>
            <Icon name="tag" size={11} /> {x.name} <span className="muted">{x.count}</span>
          </button>
        )
      })}
    </div>
  )
}

// A thread that was found (src/finder.js), as ⌘K and History show it: why it matched, with its words
// marked; where it is and how long ago; and, under the list, who's still being asked and what
// couldn't be looked at.
import { t } from '../i18n/index.js'
import { plainOf } from '../../shared/excerpt.js'
import { marks as marksIn } from '../../shared/findwords.js'
import { ago } from './Machines.jsx'
import './found.css'

export function Marked({ text, marks = [] }) {
  const out = []
  let at = 0
  for (const [i, n] of marks) { if (i > at) out.push(text.slice(at, i)); out.push(<mark key={i}>{text.slice(i, i + n)}</mark>); at = i + n }
  out.push(text.slice(at))
  return <>{out}</>
}

// The sentence it matched in, and who said it. Nothing for a name or a place: they're shown already.
export function FoundWhy({ r, more = false }) {
  const w = r.why
  if (!w?.text || w.where === 'name' || w.where === 'place' || (w.where === 'first' && w.text === r.name)) return null
  const line = (x, k) => {
    // (Markdown's signs aren't words: gone, and the marks with where the words are now.)
    const text = plainOf(x.text) || x.text
    const marks = text === x.text ? x.marks || [] : marksIn(text, (x.marks || []).map(([i, n]) => x.text.slice(i, i + n).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()))
    return <span key={k} className="found-why">{x.role === 'user' ? t('You') : t('Agent')}: <Marked text={text} marks={marks} /></span>
  }
  return <>{line(w, 0)}{more && w.more && line(w.more, 1)}</>
}

export const stateOfThread = (r) => (r.state === 'settled' ? t('settled') : r.paneId ? t('open') : t('closed'))
// "Laptop · Billing › invoices · closed · 3d ago"
export const placeOfThread = (r, { many = false } = {}) => [many && r.device, [...new Set([r.workspace, r.project || r.cwd])].filter(Boolean).join(' › '), r.branch, stateOfThread(r), r.last && ago(new Date(r.last).toISOString())].filter(Boolean).join(' · ')

export function FinderNotes({ finder }) {
  const { asking, notes, more } = finder
  if (!asking.length && !notes.length) return null
  return (
    <div className="finder-notes" role="status">
      {asking.length > 0 && <p>{finder.many ? t('Looking on {computers}…', { computers: asking.join(', ') }) : t('Looking through conversations…')}</p>}
      {notes.map((n) => <p key={n.key}>{n.text}</p>)}
      {!asking.length && notes.some((n) => n.more) && <button type="button" className="link-btn" onClick={more}>{t('Look through the rest')}</button>}
    </div>
  )
}

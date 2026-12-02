import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import PermissionFix from '../PermissionFix.jsx'
import { api, refetch, usePoll } from '../../api.js'
import { t } from '../../i18n/index.js'
import { where } from '../settings/search.js'
import './mynotes.css'

// Your own to-dos in Apple Reminders (server/todos.js, reminders.js), on a Mac only: nothing here
// shows elsewhere (r.available). Asked once, on a meeting's action items, the first time it has some
// of yours: "Put your 2 to-dos in Reminders?", with the list (once Bridge AI may see your lists),
// Add and Not now. Add is also when macOS asks its own question, the first time; from a phone, it's
// said where to allow it, with Ask <computer>. After a yes, a meeting's go there by themselves; each
// one says where it is (In Reminders › Work), and one deleted there says so, with Add again.

// Added: in a line, for the meeting's message.
export const addedSaid = (r) => (r.added === 1 ? t('Added {n} to-do to Reminders › {list}.', { n: r.added, list: r.list }) : t('Added {n} to-dos to Reminders › {list}.', { n: r.added, list: r.list }))
export async function toReminders(id, body = {}) {
  const r = await api(`/meetings/${encodeURIComponent(id)}/reminders`, { method: 'POST', body })
  refetch(`/meetings/${encodeURIComponent(id)}/work`)
  refetch('/todos')
  return r
}
// Your lists, once Bridge AI may see them: [{ id, title, default }], or null.
export function useLists(on) {
  const [lists, setLists] = useState(null)
  useEffect(() => { if (on) api('/todos/lists').then(setLists, () => setLists(null)) }, [on])
  return lists
}

// The question, asked once. r: the meeting's Reminders (its /work's reminders); n: how many of yours.
export function RemindersAsk({ id, r, onMsg, onDone }) {
  const granted = r.access === 'granted'
  const lists = useLists(granted)
  const [list, setList] = useState(r.list?.id || '')
  const [busy, setBusy] = useState(null)
  const [need, setNeed] = useState(null) // Reminders isn't allowed: { state, message }
  useEffect(() => { if (lists && !list) setList((lists.find((x) => x.default) || lists[0])?.id || '') }, [lists]) // eslint-disable-line react-hooks/exhaustive-deps
  const add = async () => {
    setBusy('add'); setNeed(null)
    try {
      const out = await toReminders(id, list ? { list } : {})
      onMsg?.({ text: `${addedSaid(out)} ${t('From now on, a meeting\'s to-dos go there by themselves. {place} changes that.', { place: where('todos-reminders') })}` })
      onDone?.()
    } catch (e) {
      if (e.code === 'reminders_access') setNeed({ message: e.message })
      else onMsg?.({ error: true, text: e.message })
    } finally { setBusy(null) }
  }
  const notNow = async () => {
    setBusy('no')
    try { await api('/todos/not-now', { method: 'POST' }); refetch(`/meetings/${encodeURIComponent(id)}/work`); onMsg?.({ text: t('Not now. Each of yours has To Reminders, and {place} turns it on.', { place: where('todos-reminders') }) }); onDone?.() } catch (e) { onMsg?.({ error: true, text: e.message }) } finally { setBusy(null) }
  }
  return (
    <div className="mn-ask" role="group" aria-label={t('Reminders')}>
      <p><b>{r.offer === 1 ? t('Put your {n} to-do in Reminders?', { n: r.offer }) : t('Put your {n} to-dos in Reminders?', { n: r.offer })}</b><br /><span className="muted small">{t('Only the ones that are yours, so they reach your iPhone, Watch and Siri. Asked this once.')}</span></p>
      <div className="mn-ask-row">
        {lists?.length > 0 ? (
          <label className="mn-ask-list"><span className="muted small">{t('List')}</span>{' '}
            <select value={list} onChange={(e) => setList(e.target.value)} aria-label={t('Reminders list')}>{lists.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}</select>
          </label>
        ) : <span className="muted small mn-ask-list">{t('List: your default one, to change after')}</span>}
        <button type="button" className="btn small primary" disabled={!!busy} onClick={add}><Icon name="check" size={12} /> {busy === 'add' ? t('Adding…') : t('Add')}</button>
        <button type="button" className="btn small" disabled={!!busy} onClick={notNow}>{t('Not now')}</button>
      </div>
      {!granted && !need && <p className="muted small">{t('The first time, macOS asks whether Bridge AI may add to Reminders. Nothing else is changed, and never your calendar.')}</p>}
      {need && <PermissionFix pane="reminders" onCheck={add}><p className="small">{need.message}</p></PermissionFix>}
    </div>
  )
}

// How adding a meeting's to-dos went, when it didn't (by themselves, or asked): why, with the fix.
export function RemindersRun({ id, r, onMsg }) {
  const [busy, setBusy] = useState(false)
  const run = r?.run
  if (!run || (!run.error && !run.failed)) return null
  const again = async () => {
    setBusy(true)
    try { const out = await toReminders(id); onMsg?.({ text: addedSaid(out) }) } catch (e) { onMsg?.({ error: true, text: e.message }) } finally { setBusy(false) }
  }
  return (
    <div className="mn-rem-line bad" role="status">
      <Icon name="alert" size={12} />
      <span>{run.error ? t("Your to-dos didn't go to Reminders: {error}", { error: run.error }) : t("{n} of your to-dos didn't go to Reminders.", { n: run.failed })}</span>
      {run.code === 'reminders_access' ? <PermissionFix pane="reminders" onCheck={again} /> : <button type="button" className="link-btn" onClick={again} disabled={busy}>{busy ? t('Trying…') : t('Try again')}</button>}
    </div>
  )
}

// An item's place in Reminders: there (its list), or deleted there (Add again).
export function InReminders({ id, x, onMsg }) {
  const [busy, setBusy] = useState(false)
  const rem = x.reminder
  if (!rem) return null
  if (rem.gone) {
    const again = async () => { setBusy(true); try { const out = await toReminders(id, { keys: [x.key] }); onMsg?.({ text: addedSaid(out) }) } catch (e) { onMsg?.({ error: true, text: e.message }) } finally { setBusy(false) } }
    return <span className="mn-rem gone"><Icon name="alert" size={12} /> <span>{t('Deleted in Reminders')}</span> <button type="button" className="link-btn" onClick={again} disabled={busy}>{t('Add again')}</button></span>
  }
  return <span className="mn-rem" title={t('Ticked off in either place, it\'s ticked in both.')}><Icon name="check" size={12} /> <span>{t('In Reminders › {list}', { list: rem.listTitle || t('Reminders') })}</span></span>
}

// Settings › Meetings & Voice › Meetings › Your To-dos in Reminders, on a Mac with Reminders only: a
// meeting's to-dos of yours going there by themselves (after the yes asked on a meeting, or turned on
// here, which asks macOS then, the first time), and the list.
export function RemindersSettings() {
  const { data: r, refresh } = usePoll('/todos/reminders', 60_000)
  const granted = r?.access === 'granted'
  const lists = useLists(granted)
  const [ask, setAsk] = useState(0)
  const [err, setErr] = useState(null)
  if (!r?.available) return null
  const put = async (body) => { setErr(null); try { await api('/todos/settings', { method: 'PUT', body }); await refresh() } catch (e) { setErr(e.message) } }
  const turn = async (on) => { await put({ on }); if (on && !granted) setAsk((n) => n + 1) }
  return (
    <section className="st-sec" data-setting="todos-reminders">
      <h4>{t('Your To-dos in Reminders')}</h4>
      <label className="st-check">
        <input type="checkbox" checked={!!r.on} onChange={(e) => turn(e.target.checked)} />
        <span><b>{t('Add my to-dos from each meeting to Reminders')}</b> <span className="muted small">{t('The action items that are yours, as each meeting\'s notes are written, so they reach your iPhone, Watch and Siri. Ticked off in either place, they\'re ticked in both.')}{!r.asked ? ` ${t('Not asked yet: a meeting with to-dos of yours asks once.')}` : ''}</span></span>
      </label>
      {lists?.length > 0 && (
        <label className="st-row"><span>{t('Reminders list')}</span>
          <select className="st-input" value={r.list?.id || (lists.find((x) => x.default) || lists[0]).id} onChange={(e) => { const l = lists.find((x) => x.id === e.target.value); put({ list: l.id, listTitle: l.title }) }} aria-label={t('Reminders list')}>
            {lists.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </label>
      )}
      {!granted && (r.on || ask > 0 || r.access === 'denied' || r.access === 'restricted') && <PermissionFix pane="reminders" ask={ask} onCheck={refresh}><p className="small">{t('Bridge AI adds only your own to-dos, to this list. Nothing else in Reminders is changed, and never your calendar.')}</p></PermissionFix>}
      <p className="muted small">{t('The one thing Bridge AI writes outside itself. Your calendar and mail stay read-only.')}</p>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </section>
  )
}

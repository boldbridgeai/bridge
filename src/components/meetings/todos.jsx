import { useState } from 'react'
import Icon from '../Icon.jsx'
import PermissionFix from '../PermissionFix.jsx'
import { NextStep } from '../layout.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { where } from '../settings/search.js'
import { openSettings } from '../SignIn.jsx'
import './mynotes.css'
import { undoable } from '../../undoable.js'
import { did } from '../../undo.js'

// Meetings › To-dos: your own to-dos, the action items that are yours in your meetings of the last two
// months (server/todos.js), the soonest due first: overdue, today, this week, later, no date. Tick one
// off here (on a phone too) and it's ticked on its meeting, and in Reminders when it's there. Plan my
// day places the open ones in the free time between today's meetings (or tomorrow's), in your working
// hours: shown here, and each one in Reminders reminds you then; nothing is written to your calendar.
// On a Mac, where they are in Reminders, and how to put them there; elsewhere, the list as it is.

const DAY = 864e5
const ymd = (d) => new Date(d).toLocaleDateString('en-CA')
const dayOf = (due) => (due ? due.slice(0, 10) : null)
const timeOf = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
const dateOf = (iso) => new Date(iso).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })
const dueText = (due, today) => {
  const d = dayOf(due)
  const at = due.length > 10 ? ` ${new Date(`${due}:00`).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })}` : ''
  if (d === today) return `${t('Today')}${at}`
  if (d === ymd(Date.parse(`${today}T12:00:00`) + DAY)) return `${t('Tomorrow')}${at}`
  return `${new Date(`${d}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short', month: 'short', day: 'numeric' })}${at}`
}
const GROUPS = [['late', tx('Overdue')], ['today', tx('Today')], ['week', tx('This week')], ['later', tx('Later')], ['none', tx('No date')]]
function groupOf(x, today) {
  const d = dayOf(x.due)
  if (!d) return 'none'
  if (d < today) return 'late'
  if (d === today) return 'today'
  return Date.parse(`${d}T12:00:00`) - Date.parse(`${today}T12:00:00`) <= 6 * DAY ? 'week' : 'later'
}
const plain = (s) => { const x = String(s || '').replace(/[*_`~]/g, '').replace(/^\s*(you|me|i)\s*:\s*/i, ''); return x.charAt(0).toUpperCase() + x.slice(1) }

export function TodosView({ onOpen, onMeetings = null }) {
  const { data, error, refresh } = usePoll('/todos', 20_000)
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const [ticks, setTicks] = useState({}) // ticked here, until the list says so too
  const [showDone, setShowDone] = useState(false)
  if (!data) return <div className="td-view">{error ? <p className="error-text small">{error}</p> : <div className="skeleton-rows"><div /><div /></div>}</div>
  const today = data.today || ymd(Date.now())
  const plan = data.plan
  const at = new Map((plan?.items || []).map((x) => [`${x.meeting.id}:${x.key}`, x]))
  const tick = async (x, on, { quiet = false } = {}) => {
    const k = `${x.meeting.id}:${x.key}`
    setTicks((m) => ({ ...m, [k]: on }))
    try {
      const r = await api(`/meetings/${encodeURIComponent(x.meeting.id)}/work/${encodeURIComponent(x.key)}/done`, { method: 'POST', body: { done: on } })
      const name = plain(x.title || x.what || x.text)
      if (!quiet) did({ text: on ? t('Done: {item}', { item: name }) : t('Not done: {item}', { item: name }), back: on ? t('{title} is back.', { title: name }) : t('Done: {item}', { item: name }), undo: () => tick(x, !on, { quiet: true }), redo: () => tick(x, on, { quiet: true }) })
      if (r?.reminders?.error) setMsg({ error: true, text: t("Ticked here. Reminders couldn't be changed: {error}", { error: r.reminders.error }) })
      await refresh()
      refetch(`/meetings/${encodeURIComponent(x.meeting.id)}/work`)
    } catch (e) { if (quiet) throw e; setMsg({ error: true, text: e.message }) } finally { setTicks((m) => { const n = { ...m }; delete n[k]; return n }) }
  }
  const planDay = async (day) => {
    setBusy(day); setMsg(null)
    try {
      const p = await api('/todos/plan', { method: 'POST', body: { day } })
      await refresh()
      if (!p.items.length) setMsg({ text: p.open ? (day === 'today' ? t("None of your {n} open to-dos fit in the free time left today. Plan tomorrow instead.", { n: p.open }) : t('None of your {n} open to-dos fit in the free time tomorrow.', { n: p.open })) : t('No open to-dos to plan.') })
    } catch (e) { setMsg({ error: true, text: e.message }) } finally { setBusy(null) }
  }
  const unplan = async () => { setBusy('clear'); try { await undoable(() => api('/todos/plan', { method: 'DELETE' }), { text: t('Cleared the plan.'), back: t('The plan is back.'), changed: () => refresh() }) } catch (e) { setMsg({ error: true, text: e.message }) } finally { setBusy(null) } }
  const groups = GROUPS.map(([g, label]) => [g, label, data.open.filter((x) => groupOf(x, today) === g)]).filter(([, , xs]) => xs.length)
  const row = (x, done = false) => {
    const k = `${x.meeting.id}:${x.key}`
    const ticked = k in ticks ? ticks[k] : done
    const p = at.get(k)
    const late = !done && dayOf(x.due) && dayOf(x.due) < today
    return (
      <li key={k} className={`td-row${ticked ? ' done' : ''}`} data-key={x.key}>
        <label className="mt-tick-hit"><input type="checkbox" checked={ticked} onChange={(e) => tick(x, e.target.checked)} aria-label={t('Done: {item}', { item: plain(x.what || x.text) })} /></label>
        <div className="td-main">
          <span className="td-text">{plain(x.title || x.what || x.text)}</span>
          <span className="td-meta">
            {p && !done && <span className="td-at"><Icon name="clock" size={11} /> {t('{from} to {to}', { from: timeOf(p.start), to: timeOf(p.end) })}</span>}
            {x.due && <span className={`td-due${late ? ' late' : ''}`}>{late ? t('Was due {when}', { when: dueText(x.due, today) }) : t('Due {when}', { when: dueText(x.due, today) })}{x.dueWhy ? ` (${x.dueWhy})` : ''}</span>}
            <button type="button" onClick={() => onOpen?.(x.meeting.id)} title={t('Open the meeting')}>{x.meeting.title}, {dateOf(x.meeting.startedAt)}</button>
            {x.reminder && !x.reminder.gone && <span className="mn-rem"><Icon name="check" size={11} /> {t('In Reminders › {list}', { list: x.reminder.listTitle || t('Reminders') })}</span>}
            {x.reminder?.gone && <span className="mn-rem gone"><Icon name="alert" size={11} /> {t('Deleted in Reminders')}</span>}
          </span>
        </div>
      </li>
    )
  }
  // Where they are on a Mac: in Reminders, or how they get there; nothing elsewhere.
  const rem = !data.available ? null : data.access === 'denied' || data.access === 'restricted' ? (
    <div className="td-where"><Icon name="check" size={14} /><div><PermissionFix pane="reminders" onCheck={refresh}><p className="small">{data.access === 'restricted' ? t("A profile on this Mac doesn't let apps use Reminders.") : t("Bridge AI isn't allowed to add to Reminders, so your to-dos stay here.")}</p></PermissionFix></div></div>
  ) : data.on && data.list ? (
    <div className="td-where"><Icon name="check" size={14} /><div><p className="small">{t('Yours go to Reminders › {list} as each meeting\'s notes are written, so they reach your iPhone, Watch and Siri. Ticked off in either place, they\'re ticked in both.', { list: data.list.title })}</p>{data.sync?.error && <p className="small error-text">{t("Reminders couldn't be read just now: {error}", { error: data.sync.error })}</p>}</div></div>
  ) : (
    <div className="td-where"><Icon name="check" size={14} /><div><p className="small">{data.asked ? t('On this Mac they can go to Reminders: To Reminders on each one on its meeting, or by themselves in {place}.', { place: where('todos-reminders') }) : t('On this Mac they can go to Reminders, so they reach your iPhone, Watch and Siri: a meeting with some of yours asks once.')} <button type="button" className="link-btn" onClick={() => openSettings('todos-reminders')}>{t('Settings')}</button></p></div></div>
  )
  return (
    <div className="td-view">
      <div className="td-head">
        <p className="muted small">{data.open.length === 1 ? t('{n} to-do of yours from your meetings, the soonest due first.', { n: data.open.length }) : t('{n} to-dos of yours from your meetings, the soonest due first.', { n: data.open.length })}</p>
        <button type="button" className="btn small primary" disabled={!!busy || !data.open.length} onClick={() => planDay('today')}><Icon name="calendar" size={12} /> {busy === 'today' ? t('Planning…') : t('Plan My Day')}</button>
        <button type="button" className="btn small" disabled={!!busy || !data.open.length} onClick={() => planDay('tomorrow')}>{busy === 'tomorrow' ? t('Planning…') : t('Plan Tomorrow')}</button>
      </div>
      {rem}
      {plan && plan.items.length > 0 && (
        <section className="td-plan" aria-label={t('Your day')}>
          <p className="small"><b>{plan.day === today ? t('Today, between your meetings') : t('{day}, between your meetings', { day: dateOf(`${plan.day}T12:00:00`) })}</b></p>
          <ol>{plan.items.map((x) => <li key={`${x.meeting.id}:${x.key}`}><span className="td-slot">{timeOf(x.start)} – {timeOf(x.end)}</span><span>{plain(x.title || x.what || x.text)}</span></li>)}</ol>
          <p className="muted small">
            {plan.calendar?.read ? t('Placed in your working hours, around {n} meetings. Nothing is written to your calendar.', { n: plan.meetings }) : t("Your calendar couldn't be read, so these are placed in your working hours without your meetings.")}
            {plan.items.some((x) => x.alarm) ? ` ${t('Each one in Reminders reminds you then.')}` : ''}
            {plan.left > 0 ? ` ${plan.left === 1 ? t('One more didn\'t fit.') : t('{n} more didn\'t fit.', { n: plan.left })}` : ''}
            {' '}<button type="button" className="link-btn" disabled={busy === 'clear'} onClick={unplan}>{t('Clear the plan')}</button>
          </p>
          {!plan.calendar?.read && plan.calendar?.code === 'calendarAccess' && <PermissionFix pane="calendars" onCheck={() => planDay(plan.which || 'today')} />}
          {plan.errors?.length > 0 && <p className="small error-text">{t("Reminders couldn't set the times: {error}", { error: plan.errors[0] })}</p>}
        </section>
      )}
      {msg && <p className={`small ${msg.error ? 'error-text' : 'muted'}`} role="status">{msg.text}</p>}
      {!data.open.length && (
        <NextStep className="td-empty" icon="check" color="green" title={t('Nothing of yours is open.')}
          actions={onMeetings && <button type="button" className="btn small" onClick={onMeetings}><Icon name="meeting" size={12} /> {t('Show meetings')}</button>}>
          {t('When a meeting\'s notes are written, the action items that are yours ("You: send the quote") come here, due when their words say.')}
        </NextStep>
      )}
      {groups.map(([g, label, xs]) => (
        <section key={g} className="td-group" aria-label={t(label)}>
          <h3 className={g === 'late' ? 'late' : ''}>{t(label)}</h3>
          <ul className="mt-items">{xs.map((x) => row(x))}</ul>
        </section>
      ))}
      {data.done.length > 0 && (
        <section className="td-group">
          <button type="button" className="link-btn small" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>{showDone ? t('Hide the ones done') : t('Show the {n} done lately', { n: data.done.length })}</button>
          {showDone && <ul className="mt-items">{data.done.map((x) => row(x, true))}</ul>}
        </section>
      )}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import Icon, { StatusDot, Gi } from '../Icon.jsx'
import { api, usePoll, onThisComputer, settingsChanged } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { agentName } from '../../agentTitle.js'
import { useMeetings } from '../meetings/recording.jsx'
import { PrepCard } from '../meetings/prep.jsx'
import { useTools, useOffered, groupName, offerTools, openTool, useRunning, fractionOf } from '../tools/toolsapi.js'
import { fmtSize } from '../files/fsapi.js'
import { openSettings } from '../SignIn.jsx'
import { NAMES, LOOK, SWITCHES, ABOUT as ABOUT_LINE } from './tiles.js'
import { plainOf as plain } from '../../../shared/excerpt.js'
import { standing } from '../../../shared/standing.js'
import { useNeeds, agentNeeds, thingsNeed } from '../../needs.js'

// The parts of Home's tiles: each tile's head (its icon, name, a count on the icon, and its menu),
// and the inside of the built-in tiles that aren't one of Home's lists (NeedsHome.jsx draws those).

const fmtTime = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
const mins = (ms) => { const m = Math.max(1, Math.round(ms / 6e4)); return m < 60 ? t('{n} min', { n: m }) : t('{n} h {m} min', { n: Math.floor(m / 60), m: m % 60 }) }

// The app-style icon, shared with the rest of the app (Icon.jsx).
export { Gi }

// A tile's menu (…): its items, each a button or a switch, closing on Escape or a click elsewhere.
export function TileMenu({ name, items }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); box.current?.querySelector('.ht-more')?.focus() } }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key, true) }
  }, [open])
  const list = items.filter(Boolean)
  if (!list.length) return null
  return (
    <span className="ht-menu" ref={box}>
      <button type="button" className="ht-more" aria-haspopup="menu" aria-expanded={open} aria-label={t('{name} menu', { name })} title={t('More')} onClick={() => setOpen(!open)}><Icon name="more" size={14} /></button>
      {open && (
        <div className="ht-pop" role="menu" aria-label={name}>
          {list.map((x, i) => (x === '-' ? <hr key={i} /> : x.note ? <p key={i} className="ht-pop-note">{x.note}</p> : (
            <button key={x.label} type="button" role={x.checked != null ? 'menuitemcheckbox' : 'menuitem'} aria-checked={x.checked != null ? !!x.checked : undefined} className={x.danger ? 'danger' : ''} disabled={!!x.disabled} title={x.title}
              onClick={() => { setOpen(false); x.run() }}>
              {x.icon && <Icon name={x.icon} size={13} />}<span>{x.label}</span>{x.checked != null && <span className={`ht-pop-sw${x.checked ? ' on' : ''}`} aria-hidden="true" />}
            </button>
          )))}
        </div>
      )}
    </span>
  )
}

// A tile's head: its icon (with a count on it), its name, what goes on the right, and its menu.
export function TileHead({ id, icon, color, name, badge = 0, right = null, menu = [], beta = false, mine = false, onOpen = null }) {
  const [ic, c] = icon ? [icon, color] : LOOK[id] || ['sparkle', 'blue']
  const title = name || t(NAMES[id] || id)
  const openIcon = onOpen ? (e) => { e.stopPropagation(); onOpen() } : null
  return (
    <div className="ht-h">
      <Gi icon={ic} color={c} badge={badge} onClick={openIcon} title={onOpen ? t('Open {name}', { name: title }) : undefined} />
      {onOpen ? <button type="button" className="ht-n ht-open" onClick={onOpen} title={t('Open {name}', { name: title })}>{title}</button> : <span className="ht-n">{title}</span>}
      {beta && <span className="ht-beta">{t('Beta')}</span>}
      {mine && <span className="ht-mine" title={t('A widget you made')}><Icon name="sparkle" size={11} /></span>}
      <span className="ht-grow" />
      {right && <span className="ht-r">{right}</span>}
      <TileMenu name={title} items={menu} />
    </div>
  )
}

// A feature's switch, in its tile's menu (… › Turn Off), as it is in its place in Settings: on as the
// server says, as you set it at once, saved behind it, said if it couldn't be.
export function switchItems(id, { conf, setNote, mac, fromApps }) {
  const here = onThisComputer()
  return (SWITCHES[id] || []).filter((s) => (!s.mac || mac) && (!s.apps || fromApps)).map((s) => {
    const on = conf?.features?.[s.id] === true
    return {
      label: on ? t('Turn Off {name}', { name: t(s.label) }) : t('Turn On {name}', { name: t(s.label) }), checked: on, icon: 'power',
      disabled: s.here && !here, title: s.here && !here ? t('Turned on and off at the computer itself.') : undefined,
      run: async () => {
        try { await api('/settings', { method: 'PATCH', body: s.patch(!on) }); settingsChanged() } catch (e) { setNote({ text: t("Couldn't change {name}: {why}", { name: t(s.label), why: e.message }) }) }
      },
    }
  })
}

// ---------- Now ----------
// What the computer says Now shows (shared/now.js): a meeting recording (its time, the last thing
// said, Ask About It, Stop), one within 30 minutes (when, who's coming, Prep Me, Record, Join), an
// agent stopped on you (its question, answered here: card), or a quiet hour (the next meeting,
// what's working, Plan My Day; with no to-do open to plan, Start an Agent and Take Notes instead).
// cal: the page's own look at the calendar ({ read, refresh }), newer than the computer's word on it
// (now.calendar): not read yet, not allowed, a read that failed and none connected are each said as
// what they are, and Connect is offered for the last alone.
// waiting: what needs you as Home's heading counts it (the computers shown, nothing gone quiet), so the
// two never say different numbers.
export function NowBody({ now, card, items, waiting = null, on = null, onOpenMeeting, onCalendar, calendarHere, cal = null, onStart, setNote }) {
  const meet = useMeetings()
  const [prep, setPrep] = useState(false)
  const [busy, setBusy] = useState(null)
  const [tick, setTick] = useState(Date.now())
  useEffect(() => { const id = setInterval(() => setTick(Date.now()), 15000); return () => clearInterval(id) }, [])
  if (!now) return <div className="hn-quiet"><p className="muted small">{t('Looking at your day…')}</p></div>
  if (now.show === 'recording') {
    const m = now.meeting
    const secs = m.startedAt ? Math.max(0, Math.round((tick - Date.parse(m.startedAt)) / 1000)) : 0
    const stop = async () => {
      setBusy('stop')
      try { if (meet?.rec?.id === m.id) await meet.stop(); else await api(`/meetings/${encodeURIComponent(m.id)}/stop`, { method: 'POST' }) } catch (e) { setNote({ text: e.message }) } finally { setBusy(null) }
    }
    return (
      <div className="hn hn-rec" data-now="recording">
        <div className="hn-eyebrow live"><span className="hn-dot rec" />{m.paused ? t('Paused · {time}', { time: mins(secs * 1000) }) : t('Recording · {time}', { time: mins(secs * 1000) })}</div>
        <div className="hn-t">{m.title}</div>
        {m.said?.text && <p className="hn-said if-h2">“{plain(m.said.text)}”{m.said.who && <span className="muted"> {m.said.who}</span>}</p>}
        <div className="hn-btns">
          <button type="button" className="btn small" onClick={() => onOpenMeeting({ machine: null, online: true, meeting: { id: m.id } })}><Icon name="chat" size={12} /> {t('Ask About It')}</button>
          <button type="button" className="btn small hn-stop" disabled={busy === 'stop'} onClick={stop}><Icon name="stop" size={12} /> {t('Stop')}</button>
        </div>
      </div>
    )
  }
  if (now.show === 'soon') {
    const e = now.event
    const wait = Date.parse(e.start) - tick
    const record = async () => {
      setBusy('rec')
      try { await meet.start({ title: e.title, event: { title: e.title, start: e.start, end: e.end, attendees: e.people } }) } catch (x) { setNote({ text: x.message }) } finally { setBusy(null) }
    }
    return (
      <div className="hn hn-soon" data-now="soon">
        <div className="hn-eyebrow"><span className="hn-dot soon" />{now.on || wait <= 0 ? t('On now, until {time}', { time: fmtTime(e.end) }) : t('In {wait} · {time}', { wait: mins(wait), time: fmtTime(e.start) })}</div>
        <div className="hn-t">{e.title}</div>
        {e.count > 1 && <p className="hn-ppl if-h2 muted small">{e.people.length ? t('With {people}', { people: e.people.slice(0, 4).join(', ') }) : t('{n} people', { n: e.count })}{e.count > 4 ? ` ${t('and {n} more', { n: e.count - 4 })}` : ''}</p>}
        {prep && <div className="hn-prep"><PrepCard e={{ ...e, attendees: e.people }} size="compact" invite={false} /></div>}
        <div className="hn-btns">
          {e.count > 1 && <button type="button" className="btn small primary" aria-expanded={prep} onClick={() => setPrep(!prep)}><Icon name="wand" size={12} /> {prep ? t('Hide Prep') : t('Prep Me')}</button>}
          {meet && !meet.rec && <button type="button" className="btn small" disabled={busy === 'rec'} onClick={record}><Icon name="record" size={12} /> {t('Record')}</button>}
          {e.join && <a className="btn small" href={e.join} target="_blank" rel="noopener noreferrer"><Icon name="video" size={12} /> {t('Join')}</a>}
        </div>
      </div>
    )
  }
  if (now.show === 'stuck') {
    const it = items.find((i) => i.id === now.id && (i.machine || null) === (now.machine || null))
    if (it) return <div className="hn hn-stuck" data-now="stuck"><div className="hn-eyebrow"><span className="hn-dot waits" />{t('Waiting on you for {time}', { time: mins(tick - Date.parse(it.since || it.at)) })}</div>{card(it)}</div>
  }
  const q = { ...(now.show === 'quiet' ? now : { next: null, upcoming: [], moreCount: 0, working: [], workingCount: 0, todos: 0, calendar: 'ok' }), ...(waiting != null ? { waiting } : {}) }
  const todayStr = new Date().toDateString()
  const calendar = !calendarHere || cal?.read ? 'ok' : q.calendar
  const look = async () => { setBusy('cal'); try { await cal?.refresh('?refresh=1') } finally { setBusy(null) } }
  const calLine = {
    unread: [t('Looking at your calendar…')],
    access: [t("Bridge AI isn't allowed to see your calendar."), t('Allow It'), onCalendar],
    error: [t("Your calendar couldn't be read just now."), t('Try Again'), look],
    setup: [t('Connect a calendar to see your next meeting here.'), t('Connect'), onCalendar],
  }[q.next ? 'ok' : busy === 'cal' ? 'unread' : calendar]
  const notes = async () => {
    setBusy('rec')
    try { await meet.start({}) } catch (x) { setNote({ text: x.message }) } finally { setBusy(null) }
  }
  const restMeetings = (Array.isArray(q.upcoming) ? q.upcoming : []).slice(1, 4)
  const plan = async () => {
    setBusy('plan')
    try {
      const p = await api('/todos/plan', { method: 'POST', body: { day: 'today' } })
      setNote({ text: p.items?.length ? (p.items.length === 1 ? t('1 to-do placed between your meetings today') : t('{n} to-dos placed between your meetings today', { n: p.items.length })) : p.open ? t("None of your {n} open to-dos fit in the free time left today. Plan tomorrow instead.", { n: p.open }) : t('No open to-dos to plan.') })
    } catch (e) { setNote({ text: e.message }) } finally { setBusy(null) }
  }
  return (
    <div className="hn hn-quiet" data-now="quiet">
      <div className="hn-eyebrow"><span className={`hn-dot ${q.waiting ? 'waits' : 'calm'}`} />{q.waiting ? <span className="hn-words" title={on ? thingsNeed(q.waiting, on) : undefined}>{thingsNeed(q.waiting, on)}</span> : q.next && new Date(q.next.start).toDateString() === todayStr ? t('Free until {time}', { time: fmtTime(q.next.start) }) : t('All quiet')}</div>
      <div className="hn-t">{q.next ? t('Next: {title}', { title: q.next.title }) : t('A quiet hour')}</div>
      <p className="hn-s if-h2 muted small">
        {q.next && <span>{new Date(q.next.start).toDateString() === todayStr ? t('At {time}', { time: fmtTime(q.next.start) }) : t('Tomorrow at {time}', { time: fmtTime(q.next.start) })}</span>}
        {q.workingCount > 0 && <span>{q.workingCount === 1 ? (q.working?.[0]?.title ? t('1 agent working: {name}', { name: q.working[0].title }) : t('1 agent working')) : t('{n} agents working', { n: q.workingCount })}</span>}
        {calLine && <span data-cal={calendar}>{calLine[0]}{calLine[1] && <> <button type="button" className="link-btn" onClick={calLine[2]}>{calLine[1]}</button></>}</span>}
      </p>
      {restMeetings.length > 0 && (
        <ul className="hn-upcoming if-h2">
          {restMeetings.map((e, i) => {
            const isToday = new Date(e.start).toDateString() === todayStr
            return (
              <li key={e.id || `${e.start}-${i}`} className="hn-up-row">
                <span className="hn-up-time">{isToday ? fmtTime(e.start) : `${new Date(e.start).toLocaleDateString(locale(), { weekday: 'short' })} ${fmtTime(e.start)}`}</span>
                <span className="hn-up-title">{e.title}</span>
              </li>
            )
          })}
          {q.moreCount > 0 && <li className="hn-up-more muted small">{t('{n} more', { n: q.moreCount })}</li>}
        </ul>
      )}
      <div className="hn-btns">
        {q.todos === 0 ? (
          <>
            <button type="button" className="btn small primary" onClick={onStart}><Icon name="agent-plus" size={12} /> {t('Start an Agent')}</button>
            {meet && !meet.rec && <button type="button" className="btn small" disabled={busy === 'rec'} onClick={notes}><Icon name="meeting" size={12} /> {busy === 'rec' ? t('Starting…') : t('Take Notes')}</button>}
          </>
        ) : <button type="button" className="btn small primary" disabled={busy === 'plan'} onClick={plan}><Icon name="calendar" size={12} /> {busy === 'plan' ? t('Planning…') : t('Plan My Day')}</button>}
      </div>
    </div>
  )
}

// ---------- Your To-dos ----------
// Yours, soonest due first (server/todos.js), ticked here and so in Reminders, with Plan My Day.
export function TodosBody({ setNote, onOpenMeeting, onEmpty = null }) {
  const { data, error, refresh } = usePoll('/todos', 30_000)
  const [ticks, setTicks] = useState({})
  const isEmpty = !error && !!data && !(data.open || []).length
  useEffect(() => { onEmpty?.(isEmpty) }, [onEmpty, isEmpty])
  if (error && !data) return <Failed what={t('Your to-dos')} why={error} retry={refresh} />
  if (!data) return <Loading />
  const open = data.open || []
  const today = data.today
  const tick = async (x) => {
    const k = `${x.meeting.id}:${x.key}`
    setTicks((m) => ({ ...m, [k]: true }))
    try {
      const r = await api(`/meetings/${encodeURIComponent(x.meeting.id)}/work/${encodeURIComponent(x.key)}/done`, { method: 'POST', body: { done: true } })
      if (r?.reminders?.error) setNote({ text: t("Ticked here. Reminders couldn't be changed: {error}", { error: r.reminders.error }) })
      await refresh()
    } catch (e) { setNote({ text: e.message }) }
    setTicks((m) => { const n = { ...m }; delete n[k]; return n })
  }
  const plan = async () => {
    try {
      const p = await api('/todos/plan', { method: 'POST', body: { day: 'today' } })
      await refresh()
      setNote({ text: p.items?.length ? t('{n} placed between your meetings today', { n: p.items.length }) : t('No open to-dos fit in the free time left today.') })
    } catch (e) { setNote({ text: e.message }) }
  }
  if (!open.length) return <p className="ht-none">{t('Nothing to do from your meetings.')}</p>
  const due = (x) => (!x.due ? null : x.due.slice(0, 10) < today ? t('Overdue') : x.due.slice(0, 10) === today ? t('Today') : new Date(`${x.due.slice(0, 10)}T12:00:00`).toLocaleDateString(locale(), { weekday: 'short' }))
  return (
    <>
      <ul className="ht-list">
        {open.slice(0, 6).map((x, i) => {
          const k = `${x.meeting.id}:${x.key}`
          return (
            <li key={k} className={`ht-row${i >= 1 ? ' if-h2' : ''}${i >= 3 ? ' if-h3' : ''}`}>
              <label className="ht-tick"><input type="checkbox" checked={!!ticks[k]} onChange={() => tick(x)} aria-label={t('Done: {item}', { item: x.title || x.text })} /></label>
              <button type="button" className="ht-row-t" onClick={() => onOpenMeeting({ machine: null, online: true, meeting: { id: x.meeting.id } })} title={x.meeting.title}>
                <span>{x.title || x.what || x.text}</span><small className="muted">{x.meeting.title}</small>
              </button>
              {due(x) && <span className={`ht-tone${x.due.slice(0, 10) < today ? ' bad' : x.due.slice(0, 10) === today ? ' warn' : ''}`}>{due(x)}</span>}
            </li>
          )
        })}
      </ul>
      <div className="ht-foot if-h2">
        <button type="button" className="btn small" onClick={plan}><Icon name="calendar" size={12} /> {t('Plan My Day')}</button>
        {data.on && data.list && <span className="muted small">{t('Ticked here, ticked in Reminders')}</span>}
      </div>
    </>
  )
}

// ---------- Issues ----------
// Issues assigned to you and your agents' pull requests (server/issues.js), with their checks: Fix
// the Checks, Start an Agent, and Merge, which asks first naming the repo, the branch and the commit.
export function IssuesBody({ setNote, onView, onEmpty = null }) {
  const is = usePoll('/issues', 3 * 60_000)
  const pr = usePoll('/issues/prs', 2 * 60_000)
  const [ask, setAsk] = useState(null) // the merge being asked about: { p, d }
  const [busy, setBusy] = useState(null)
  const issuesList = (is.data?.issues || []).filter((i) => i.state !== 'CLOSED')
  const prsList = (pr.data?.prs || []).filter((p) => p.state === 'OPEN')
  const isEmpty = !!is.data && is.data.gh !== false && !is.data.signIn && !!(pr.data || pr.error) && !issuesList.length && !prsList.length
  useEffect(() => { onEmpty?.(isEmpty) }, [onEmpty, isEmpty])
  if ((is.error && !is.data) || (is.data && is.data.gh === false)) return <Failed what={t('Issues')} why={is.data?.gh === false ? t("GitHub's gh tool isn't installed here.") : is.error} retry={is.refresh} />
  if (is.data?.signIn) return <Failed what={t('Issues')} why={t("gh isn't signed in.")} retry={is.refresh} />
  if (!is.data) return <Loading />
  const issues = (is.data.issues || []).filter((i) => i.state !== 'CLOSED')
  const prs = (pr.data?.prs || []).filter((p) => p.state === 'OPEN')
  const fix = async (p) => {
    setBusy(`fix:${p.key}`)
    try { await api('/issues/pr/fix', { method: 'POST', body: { repo: p.repo, number: p.number } }); setNote({ text: t('The failing checks went to the agent on {branch}', { branch: p.branch }) }); pr.refresh() } catch (e) { setNote({ text: e.message }) } finally { setBusy(null) }
  }
  const start = async (i) => {
    setBusy(`start:${i.key}`)
    try { await api('/issues/start', { method: 'POST', body: { repo: i.repo, number: i.number } }); setNote({ text: t('An agent is on #{n}', { n: i.number }) }); is.refresh() } catch (e) { setNote({ text: e.message }) } finally { setBusy(null) }
  }
  const askMerge = async (p) => {
    setBusy(`merge:${p.key}`)
    try { const d = await api(`/issues/pr?repo=${encodeURIComponent(p.repo)}&number=${p.number}`); setAsk({ p, d }) } catch (e) { setNote({ text: e.message }) } finally { setBusy(null) }
  }
  const merge = async () => {
    const { p, d } = ask
    setBusy('merging')
    try {
      await api('/issues/pr/merge', { method: 'POST', body: { repo: p.repo, number: p.number, method: d.mergeWith?.default || 'merge', head: d.head, base: d.base } })
      setNote({ text: t('Merged #{n} into {base}', { n: p.number, base: d.base || p.base }) })
      setAsk(null)
      pr.refresh()
    } catch (e) { setNote({ text: e.message }) } finally { setBusy(null) }
  }
  if (!issues.length && !prs.length) return <p className="ht-none">{t('No issues assigned to you, and no pull requests from your agents.')}</p>
  const rows = [...prs.map((p) => ({ p })), ...issues.map((i) => ({ i }))]
  return (
    <>
      {ask && (
        <div className="ht-ask" role="alertdialog" aria-label={t('Merge #{n}?', { n: ask.p.number })}>
          <p><b>{t('Merge #{n}?', { n: ask.p.number })}</b> {t('{repo}: {branch} into {base}, at commit {commit}.', { repo: ask.p.slug, branch: ask.d.branch || ask.p.branch, base: ask.d.base || ask.p.base, commit: String(ask.d.head || ask.p.head || '').slice(0, 7) })}{ask.p.checks?.fail ? ` ${t('{n} checks are failing.', { n: ask.p.checks.fail })}` : ''}</p>
          <div className="ht-ask-b"><button type="button" className="btn small" onClick={() => setAsk(null)}>{t('Cancel')}</button><button type="button" className="btn small primary" disabled={busy === 'merging'} onClick={merge}><Icon name="git-merge" size={12} /> {t('Merge')}</button></div>
        </div>
      )}
      <ul className="ht-list">
        {rows.slice(0, 6).map((r, n) => (r.p ? (
          <li key={r.p.key} className={`ht-row${n >= 1 ? ' if-h2' : ''}${n >= 3 ? ' if-h3' : ''}`}>
            <a className="ht-row-t" href={r.p.url} target="_blank" rel="noopener noreferrer"><span>#{r.p.number} {r.p.title}</span><small className="muted">{r.p.slug} · {r.p.branch}</small></a>
            <span className={`ht-tone${r.p.checks?.fail ? ' bad' : r.p.checks?.pending ? ' warn' : r.p.checks?.pass ? ' good' : ''}`}>{r.p.checks?.fail ? t('Failing') : r.p.checks?.pending ? t('Running') : r.p.checks?.pass ? t('Passed') : t('Open')}</span>
            <span className="ht-row-b if-roomy">
              {r.p.checks?.fail > 0 && <button type="button" className="btn small" disabled={busy === `fix:${r.p.key}`} onClick={() => fix(r.p)}>{t('Fix the Checks')}</button>}
              <button type="button" className="btn small" disabled={busy === `merge:${r.p.key}`} onClick={() => askMerge(r.p)} title={t('Asks first, naming the repo, branch and commit')}>{t('Merge')}</button>
            </span>
          </li>
        ) : (
          <li key={r.i.key} className={`ht-row${n >= 1 ? ' if-h2' : ''}${n >= 3 ? ' if-h3' : ''}`}>
            <a className="ht-row-t" href={r.i.url} target="_blank" rel="noopener noreferrer"><span>#{r.i.number} {r.i.title}</span><small className="muted">{r.i.slug}{r.i.work ? ` · ${r.i.work.name}` : ''}</small></a>
            {r.i.work ? <span className="ht-tone good">{r.i.work.live ? t('Agent on it') : t('Started')}</span> : <span className="ht-row-b if-roomy"><button type="button" className="btn small" disabled={busy === `start:${r.i.key}`} onClick={() => start(r.i)}>{t('Start an Agent')}</button></span>}
          </li>
        )))}
      </ul>
      {rows.length > 1 && <button type="button" className="ht-more-link if-h2" onClick={() => onView('view:issues')}>{t('All of them in Issues')} <Icon name="chevron" size={11} /></button>}
    </>
  )
}

// ---------- This Week ----------
// What your models cost this week (Usage Across Every Provider): the total, a bar for each day, and
// each provider.
export function WeekBody({ conf, onTurnOn }) {
  const on = conf?.features?.['usage-everywhere'] === true
  const { data, error, refresh } = usePoll(on ? '/home-week' : null, 10 * 60_000)
  if (!on) return <Off what={t('Usage Across Every Provider')} onTurnOn={onTurnOn} />
  if (error && !data) return <Failed what={t('This Week')} why={error} retry={refresh} />
  if (!data) return <Loading />
  const top = Math.max(...data.days, 0.0001)
  const money = (n) => `$${n >= 100 ? Math.round(n) : n.toFixed(2)}`
  return (
    <div className="hw">
      <div className="hw-num"><span className="ht-big">{data.priced ? money(data.total) : '—'}</span><span className="hw-bars if-roomy" aria-hidden="true">{data.days.map((d, i) => <i key={i} style={{ height: `${Math.max(6, Math.round((d / top) * 100))}%` }} />)}</span></div>
      <p className="muted small">{!data.priced ? t('No price is known for the models used this week') : data.providers.length === 1 ? t('This week, on 1 provider') : t('This week, across {n} providers', { n: data.providers.length })}</p>
      <ul className="hw-legend if-h2">{data.providers.slice(0, 4).map((p) => <li key={p.label}><span>{p.label}</span><b>{p.priced ? money(p.cost) : '—'}</b></li>)}</ul>
    </div>
  )
}

// ---------- Agents ----------
// How many are working and waiting, then which.
export function AgentsBody({ fleet, onOpen }) {
  const list = (fleet?.agents || []).filter((a) => !a.chief && !a.shellTab)
  const working = list.filter((a) => standing(a) === 'working').length
  const need = useNeeds()
  const waits = list.filter((a) => agentNeeds(a, need)).length
  if (!fleet) return <Loading />
  if (!list.length) return <p className="ht-none">{t('No agents yet.')}</p>
  return (
    <>
      <p className="ht-big-s"><b>{working}</b> {t('working')}{waits > 0 && <> · <b>{waits}</b> {waits === 1 ? t('needs you') : t('need you')}</>}</p>
      <ul className="ht-list ht-agents if-h2">
        {list.slice(0, 6).map((a, i) => (
          <li key={a.paneId} className={`ht-row${i >= 3 ? ' if-h3' : ''}`}>
            <button type="button" className="ht-row-t" onClick={() => onOpen(a.paneId)}><StatusDot status={standing(a)} size={7} /><span>{[a.project && a.project !== agentName(a) ? a.project : null, agentName(a)].filter(Boolean).join(' · ')}</span></button>
          </li>
        ))}
      </ul>
    </>
  )
}

// ---------- Tools ----------
// An app tile; bigger, its groups and "drop files here": a file dropped on it opens Tools with it.
// While a tool's job runs on this computer (wherever it was started), how far it's got, first: it
// keeps going with the window closed. Each count is the Tools page's (useOffered).
const asFile = (blob) => { const p = window.bridgeApp?.pathOf?.(blob); return p ? { file: p, name: blob.name, size: blob.size } : { blob, name: blob.name, size: blob.size } }
export function ToolsBody({ on, onOpen, onTurnOn }) {
  const cat = useTools()
  const offer = useOffered()
  const run = useRunning({ enabled: !!on })
  const [over, setOver] = useState(false)
  if (!on) return <Off what={t('Tools')} onTurnOn={onTurnOn} />
  const n = (g) => offer.filter((r) => r.x.group === g).length
  const j = run?.running?.[0]
  const f = j ? fractionOf(j) : null
  return (
    <div className={`htl${over ? ' over' : ''}`} onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setOver(true) } }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); if (!e.dataTransfer?.files?.length) return; e.preventDefault(); e.stopPropagation(); offerTools([...e.dataTransfer.files].map(asFile), 'drop') }}>
      {j && (
        <button type="button" className="htl-run" onClick={() => onOpen('all')} title={t('Keeps going with the window closed')}>
          <span className="htl-run-t"><b>{t(j.name)}</b><span className="muted">{f == null ? t('Working…') : `${Math.round(f * 100)}%`}{run.running.length > 1 ? ` · ${t('{n} running', { n: run.running.length })}` : ''}</span></span>
          <span className={`tl-bar${f == null ? ' busy' : ''}`}><i style={f == null ? undefined : { width: `${Math.round(f * 100)}%` }} /></span>
        </button>
      )}
      <div className="htl-g if-h2">
        {['pdf', 'pictures', 'text'].map((g) => <button key={g} type="button" className="htl-chip" onClick={() => onOpen(g)}><Icon name={LOOK[g][0]} size={13} />{groupName(cat, g)}{offer ? ` · ${n(g)}` : ''}</button>)}
      </div>
      <div className="htl-drop if-h2">{over ? t('Drop to pick a tool') : t('Drop files here')}</div>
      {cat?.freed?.bytes > 0 && <Freed freed={cat.freed} />}
    </div>
  )
}

// What came back with What's Using Space's Recommendations this month (in the Trash until it's
// emptied), opening them.
function Freed({ freed }) {
  return (
    <button type="button" className="htl-freed" onClick={(e) => { e.stopPropagation(); openTool('space', [], 'page', { tab: 'recs' }) }}>
      <Icon name="drive" size={13} /><span><b>{t('{size} back this month', { size: fmtSize(freed.bytes) })}</b> <span className="muted">{freed.last?.by ? t('with What\'s Using Space, the last from {name}, in the Trash until it\'s emptied', { name: freed.last.by.name }) : t('with What\'s Using Space, in the Trash until it\'s emptied')}</span></span>
    </button>
  )
}

// ---------- Chief of Staff ----------
// Its helpers at work, and Ask Chief of Staff (started first if it isn't running).
export function ChiefAsk({ fleet, setNote }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const chief = fleet?.agents?.find((a) => a.chief && a.thread?.main) || fleet?.agents?.find((a) => a.chief)
  const send = async (e) => {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    setBusy(true)
    try {
      if (chief) await api(`/agents/${encodeURIComponent(chief.paneId)}/prompt`, { method: 'POST', body: { text: v, typed: 'new' } })
      else { const out = await api('/chief/launch', { method: 'POST' }); await api(`/agents/${encodeURIComponent(out.paneId)}/queue`, { method: 'POST', body: { text: v } }) }
      setText('')
      setNote({ text: t('Sent to Chief of Staff') })
    } catch (x) { setNote({ text: x.message }) } finally { setBusy(false) }
  }
  return (
    <form className="ht-ask-pill" onSubmit={send}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Ask Chief of Staff…')} aria-label={t('Ask Chief of Staff')} disabled={busy} />
      <button type="submit" className="ht-send" disabled={busy || !text.trim()} aria-label={t('Send')}><Icon name="up" size={13} /></button>
    </form>
  )
}
export const helpersOf = (fleet) => (fleet?.agents || []).filter((a) => a.helper)

// ---------- An app's tile ----------
export function AppBody({ line }) {
  return <p className="ht-line">{line}</p>
}

// ---------- What every tile says when it can't ----------
export function Loading() { return <div className="ht-skel" role="status" aria-label={t('Loading…')}><i /><i /></div> }
export function Failed({ what, why, retry, at = null }) {
  return (
    <div className="ht-failed" role="alert">
      <p><Icon name="alert" size={13} /> {t("{what} couldn't load: {why}", { what, why })}</p>
      {at && <p className="muted small">{t('It last worked {when}.', { when: new Date(at).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' }) })}</p>}
      <button type="button" className="link-btn" onClick={retry}>{t('Try again')}</button>
    </div>
  )
}
export function Off({ what, onTurnOn }) {
  return (
    <div className="ht-off">
      <p className="muted small">{t('{what} is turned off.', { what })}</p>
      {onTurnOn && <button type="button" className="link-btn" onClick={onTurnOn}>{t('Turn On')}</button>}
    </div>
  )
}
export const settingsAt = (section) => openSettings(section)

// ---------- An app's line ----------
// Icon, name and one line: its old Your Features line (how it's doing: "3 links open", "2 routines
// on a schedule"), or what it is; Off for a feature that's off (its menu turns it on). Each asked only
// while its tile is on Home. big: a tile bigger than one cell, with a little more.
const count = (n, one, many) => t(n === 1 ? one : many, { n }) // one and many marked tx('…')
export function AppLine({ id, conf, big = false }) {
  const f = conf?.features || {}
  const offOf = { tools: f.tools === false, routines: f.routines === false, links: f['share-links'] === false, remote: f['remote-screen'] !== true, mcp: f['mcp-server'] !== true }
  const ask = (path, on = true) => (on && !offOf[id] ? path : null)
  const tools = useTools()
  const offer = useOffered()
  const run = useRunning({ enabled: id === 'tools' && !offOf.tools })
  const shares = usePoll(id === 'links' ? ask('/shares') : null, 5 * 60_000).data
  const remote = usePoll(id === 'remote' ? ask('/remote') : null, 5 * 60_000).data
  const bots = usePoll(id === 'bots' ? ask('/bots', conf?.features?.bots === true) : null, 5 * 60_000).data
  const mcp = usePoll(id === 'mcp' ? ask('/mcp-server') : null, 10 * 60_000).data
  const routines = usePoll(id === 'routines' ? ask('/routines') : null, 5 * 60_000).data
  const meetings = usePoll(id === 'meetings' ? '/meetings' : null, 5 * 60_000).data
  const meet = useMeetings()
  if (offOf[id]) return <p className="ht-line muted">{t('Off')}</p>
  let line = null
  const job = run?.running?.[0]
  if (id === 'tools' && job) { const f = fractionOf(job); line = t('{name}: {how}', { name: t(job.name), how: f == null ? t('working…') : `${Math.round(f * 100)}%` }) }
  else if (id === 'tools') line = !tools ? null : tools.freed?.bytes > 0 ? t('{size} back this month with What\'s Using Space', { size: fmtSize(tools.freed.bytes) }) : !offer ? null : count(offer.length, tx('{n} tool · drop a file here'), tx('{n} tools · drop a file here'))
  else if (id === 'links' && shares) { const n = (shares.shares || []).filter((x) => !x.ended).length; line = n ? count(n, tx('{n} link open'), tx('{n} links open')) : t('None shared now') }
  else if (id === 'remote' && remote) line = [remote.access ? (remote.access.password ? t('password set') : t('no password')) : null, remote.control?.on ? t('control on') : t('control off')].filter(Boolean).join(' · ')
  else if (id === 'bots' && bots) line = count((bots.bots || []).length, tx('{n} bot'), tx('{n} bots'))
  else if (id === 'mcp' && mcp) { const added = (mcp.apps || []).filter((a) => a.added).map((a) => a.label); line = added.length ? t('Added to {apps}', { apps: added.join(', ') }) : t('Not added to an app yet') }
  else if (id === 'routines' && routines) { const n = (routines.routines || []).filter((r) => r.when && r.auto && !r.paused && r.to !== 'widget').length; line = n ? count(n, tx('{n} routine on a schedule'), tx('{n} routines on a schedule')) : t('None on a schedule yet') }
  else if (id === 'meetings' && meetings) { const n = (meetings.meetings || []).filter((m) => !m.archived && Date.now() - Date.parse(m.startedAt || 0) < 7 * 864e5).length; line = meet?.rec ? t('Recording: {title}', { title: meet.rec.title }) : count(n, tx('{n} this week'), tx('{n} this week')) }
  else if (id === 'insights') line = f['meeting-insights'] ? t('Your meetings and people, added up') : t('On by itself after 5 meetings')
  return (
    <>
      <p className="ht-line">{line || t(ABOUT_LINE[id] || '')}</p>
      {big && id === 'meetings' && meet && !meet.rec && <button type="button" className="btn small ht-rec if-roomy" onClick={() => meet.startNow().catch(() => {})}><Icon name="record" size={12} /> {t('Record Now')}</button>}
      {big && line && ABOUT_LINE[id] && <p className="muted small if-h2">{t(ABOUT_LINE[id])}</p>}
    </>
  )
}

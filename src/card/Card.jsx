import { useEffect, useRef, useState } from 'react'
import Icon, { Gi, StatusDot } from '../components/Icon.jsx'
import { AgentIcon } from '../components/settings/ProviderIcon.jsx'
import { t, locale } from '../i18n/index.js'
import { needWords } from '../needs.js'
import './card.css'

// Bridge AI's one card: what needs you, what's on now, what's working, and the likely next thing in
// one click. The same card, in the same order, under the menu bar's glyph (the system tray's on
// Windows and Linux) and under a phone's top bar. This is how it looks (CardView); what it shows
// and does is given to it.
//
// What the glyph shows comes first, as that's what you clicked: the meeting recording, or a call that
// just started. Then what needs you, the meeting that's on or next, the agents and tools at work, a
// box for the Chief of Staff with Talk, and the quick actions. Nothing going on is one line, not a
// list of empty headings.
//
// What needs you opens one at a time. Nothing in the card has the focus as it opens, so Enter does
// nothing until you've moved to something; and an answer's buttons take a click only once they've
// been where they are for a moment (SETTLE), so the second click of a double click, or one meant for
// what was there before, answers nothing.
const SETTLE = 450
const ROWS = 3 // what needs you: up to this many, else one fewer and the rest counted (at work: four, or two under those)

const clock = (s) => { const n = Math.max(0, Math.floor(s)); const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), ss = String(n % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}` }
const timeOf = (at) => new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
// How long, in a word: "now", "12 min", "2 h".
const lasting = (at, now) => { const m = Math.floor((now - at) / 60000); return m < 1 ? t('now') : m < 60 ? t('{n} min', { n: m }) : t('{n} h', { n: Math.floor(m / 60) }) }

// A meeting's line: until when, or in how long (within the hour), else at what time.
function whenOf(m, now) {
  const start = Date.parse(m.start), end = Date.parse(m.end)
  if (start <= now) return t('Now, until {time}', { time: timeOf(end) })
  const min = Math.round((start - now) / 60000)
  return min <= 60 ? t('In {n} min, at {time}', { n: min, time: timeOf(start) }) : t('Next, at {time}', { time: timeOf(start) })
}

function useSettled(key) {
  const [ok, setOk] = useState(false)
  useEffect(() => { setOk(false); const id = setTimeout(() => setOk(true), SETTLE); return () => clearTimeout(id) }, [key])
  return ok
}

// ---------- the meeting recording, and a call that started ----------
function Recording({ r, act }) {
  const paused = r.status === 'paused'
  return (
    <section className="gc-live" aria-label={paused ? t('Paused') : t('Recording')}>
      <span className={`gc-rec ${paused ? 'paused' : ''}`} aria-hidden="true" />
      <button type="button" className="gc-two" onClick={() => act.openMeeting(r)} title={t('Open the meeting')}>
        <b>{r.title}</b><span className="num">{paused ? t('Paused at {time}', { time: clock(r.seconds) }) : t('Recording, {time}', { time: clock(r.seconds) })}</span>
      </button>
      <button type="button" className="gc-round" onClick={() => act.meeting(paused ? 'resume' : 'pause', r)} aria-label={paused ? t('Resume') : t('Pause')} title={paused ? t('Resume') : t('Pause')}><Icon name={paused ? 'play' : 'pause'} size={14} /></button>
      <button type="button" className="btn small gc-stop" onClick={() => act.meeting('stop', r)}><Icon name="stop" size={12} />{t('Stop')}</button>
    </section>
  )
}

// The call card's one choice (meetings/choice.jsx), in its words.
function Call({ c, act }) {
  return (
    <section className="gc-sec gc-meet" aria-label={t('A call started')}>
      <Gi icon="meeting" color="red" size={14} />
      <span className="gc-two"><b>{t('{app} call started', { app: c.app })}</b><span>{c.title || t('Notes are written on this computer')}</span></span>
      <span className="gc-meet-acts">
        <button type="button" className="btn small primary" onClick={() => act.takeNotesForCall(c)}>{t('Take Notes')}</button>
        <button type="button" className="btn small" onClick={() => act.meeting('dismiss')}>{t('Not This One')}</button>
      </span>
    </section>
  )
}

// ---------- what needs you ----------
const NeedDot = ({ it }) => <span className="gc-dot">{it.type === 'failed' ? <Icon name="alert" size={14} /> : <StatusDot status="blocked" size={8} />}</span>
function NeedOpen({ it, act, here }) {
  const ready = useSettled(it.id)
  const [text, setText] = useState('')
  const hold = (fn) => (e) => { if (ready && !(e.detail > 1)) fn() }
  const reply = (it.type === 'question' || it.type === 'failed') && !it.answers?.length
  return (
    <article className="gc-need open" aria-label={it.agent.title}>
      <div className="gc-need-top">
        <NeedDot it={it} />
        <b>{it.agent.title}</b>
        {it.device && it.device !== here && <span className="gc-on">{it.device}</span>}
        <button type="button" className="gc-round quiet" onClick={() => act.open(it)} aria-label={t('Open {name}', { name: it.agent.title })} title={t('Open')}><Icon name="open" size={13} /></button>
      </div>
      <p className="gc-ask">{it.text}</p>
      {it.about && <code className="gc-about">{it.about}</code>}
      {it.answers?.length > 0 && (
        <div className="gc-acts">
          {it.answers.map((o, i) => <button key={o.n} type="button" className={`btn small ${i === 0 ? 'primary' : ''}`} onClick={hold(() => act.answer(it, o))}>{o.title}</button>)}
        </div>
      )}
      {reply && (
        <form className="gc-reply" onSubmit={(e) => { e.preventDefault(); if (text.trim()) act.reply(it, text.trim()) }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Reply…')} aria-label={t('Reply to {name}', { name: it.agent.title })} />
          <button type="submit" className="gc-round" disabled={!text.trim()} aria-label={t('Send')}><Icon name="send" size={13} /></button>
        </form>
      )}
    </article>
  )
}
function Needs({ needs, act, here }) {
  const items = needs.items
  const [at, setAt] = useState(items[0]?.id)
  const on = items.some((i) => i.id === at) ? at : items[0]?.id
  const all = items.length + (needs.more || 0)
  const show = all > ROWS ? ROWS - 1 : ROWS
  const rest = all - Math.min(show, items.length)
  return (
    <section className="gc-sec gc-needs" aria-label={needWords(all)}>
      <h3>{t('Needs You')}<span className="gc-n">{all}</span></h3>
      {items.slice(0, show).map((it) => (it.id === on ? <NeedOpen key={it.id} it={it} act={act} here={here} /> : (
        <button key={it.id} type="button" className="gc-need" onClick={(e) => { if (e.detail <= 1) setAt(it.id) }} aria-expanded="false">
          <NeedDot it={it} />
          <span className="gc-two"><b>{it.agent.title}</b><span>{it.text}</span></span>
          <Icon name="down" size={13} />
        </button>
      )))}
      {rest > 0 && <button type="button" className="gc-more" onClick={() => act.needs()}>{t('{n} more', { n: rest })}<Icon name="chevron" size={12} /></button>}
    </section>
  )
}

// ---------- the meeting that's on, or next ----------
function Meeting({ m, act, now, recording }) {
  const on = Date.parse(m.start) <= now
  const soon = !on && Date.parse(m.start) - now <= 10 * 60000
  return (
    <section className="gc-sec gc-meet" aria-label={on ? t('On now') : t('Next meeting')}>
      <Gi icon="calendar" color="red" size={14} />
      <button type="button" className="gc-two" onClick={() => act.calendar(m)}><b>{m.title}</b><span>{whenOf(m, now)}</span></button>
      {(on || soon) && (
        <span className="gc-meet-acts">
          {m.join && <button type="button" className="btn small primary" onClick={() => act.join(m)}>{t('Join')}</button>}
          {!recording && <button type="button" className={`btn small ${m.join ? '' : 'primary'}`} onClick={() => act.takeNotes(m)}>{t('Take Notes')}</button>}
        </span>
      )}
    </section>
  )
}

// ---------- at work ----------
function Working({ list, jobs, act, now, here, most = 4 }) {
  const all = [...jobs.map((j) => ({ ...j, job: true })), ...list]
  const shown = all.length <= most ? all : all.slice(0, Math.max(2, most - 1))
  const rest = all.length - shown.length
  return (
    <section className="gc-sec" aria-label={t('Working')}>
      <h3>{t('Working')}<span className="gc-n">{all.length}</span></h3>
      <div className="gc-rows">
        {shown.map((a) => (a.job ? (
          <div key={a.id} className="gc-row">
            <Gi icon="toolbox" color="teal" size={11} className="gi-s" />
            <button type="button" className="gc-two" onClick={() => act.tools()}><b>{a.name}</b><span className="gc-bar" role="progressbar" aria-valuenow={Math.round(a.fraction * 100)} aria-valuemin="0" aria-valuemax="100"><i style={{ width: `${Math.round(a.fraction * 100)}%` }} /></span></button>
            <span className="gc-time num">{Math.round(a.fraction * 100)}%</span>
          </div>
        ) : (
          <button key={a.id} type="button" className="gc-row" onClick={() => act.open(a)}>
            <AgentIcon kind={a.kind} size={20} />
            <span className="gc-two"><b>{a.name}</b><span>{a.device && a.device !== here ? `${a.device} · ${a.doing || t('Working')}` : a.doing || t('Working')}</span></span>
            <span className="gc-time num">{lasting(a.since, now)}</span>
          </button>
        )))}
      </div>
      {rest > 0 && <button type="button" className="gc-more" onClick={() => act.agents()}>{t('{n} more', { n: rest })}<Icon name="chevron" size={12} /></button>}
    </section>
  )
}

// ---------- ask, talk, and the quick actions ----------
function Ask({ act }) {
  const [text, setText] = useState('')
  return (
    <form className="gc-askbox" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { act.ask(text.trim()); setText('') } }}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Ask your Chief of Staff…')} aria-label={t('Ask your Chief of Staff')} />
      {text.trim() ? <button type="submit" className="gc-talk on" aria-label={t('Send')}><Icon name="send" size={14} /></button>
        : <button type="button" className="gc-talk" onClick={() => act.talk()} aria-label={t('Talk to Chief of Staff')}><Icon name="talk-back" size={15} />{t('Talk')}</button>}
    </form>
  )
}
const Quick = ({ list, act }) => (
  <div className="gc-quick" role="group" aria-label={t('Quick Actions')}>
    {list.map((q) => <button key={q.id} type="button" onClick={() => act.quick(q.id)}><Gi icon={q.icon} color={q.color} size={15} className="gi-m" /><span>{q.label}</span></button>)}
  </div>
)

// The menu behind ⋯: a click outside it, or Esc, closes it.
function More({ items }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const down = (e) => { if (!box.current?.contains(e.target)) setOpen(false) }
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('mousedown', down)
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('mousedown', down); window.removeEventListener('keydown', key, true) }
  }, [open])
  return (
    <span className="gc-more-at" ref={box}>
      <button type="button" className="gc-round quiet" onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} aria-label={t('More')} title={t('More')}><Icon name="more" size={15} /></button>
      {open && <div className="menu up" role="menu">{items.map((i, n) => (i === '-' ? <div key={n} className="menu-sep" /> : <button key={i.label} type="button" role="menuitem" className="menu-item" onClick={() => { setOpen(false); i.run() }}><Icon name={i.icon} size={14} />{i.label}</button>))}</div>}
    </span>
  )
}

// d: { here, needs: { items, more }, recording, call, meeting, working, jobs, limit, focus, quick, menu }.
export default function CardView({ d, act, phone = false, now = Date.now() }) {
  const busy = d.working.length + d.jobs.length
  const quiet = !d.needs.items.length && !d.recording && !d.call
  return (
    <div className={`gcard ${phone ? 'phone' : ''}`} role="dialog" aria-label="Bridge AI" tabIndex={-1}>
      <div className="gc-body">
        {d.recording && <Recording r={d.recording} act={act} />}
        {d.call && !d.recording && <Call c={d.call} act={act} />}
        {d.needs.items.length > 0 && <Needs needs={d.needs} act={act} here={d.here} />}
        {quiet && <p className="gc-calm"><Icon name="check" size={14} />{t('Nothing needs you')}</p>}
        {d.meeting && !d.call && <Meeting m={d.meeting} act={act} now={now} recording={!!d.recording} />}
        {busy > 0 && <Working list={d.working} jobs={d.jobs} act={act} now={now} here={d.here} most={d.needs.items.length ? 2 : 4} />}
      </div>
      <div className="gc-do">
        <Ask act={act} />
        <Quick list={d.quick} act={act} />
      </div>
      {d.limit && <button type="button" className="gc-limit" onClick={() => act.usage()}><Icon name="gauge" size={13} /><span>{t('{name}: {n}% left until {time}', { name: d.limit.name, n: d.limit.pct, time: d.limit.resets })}</span></button>}
      <div className="gc-foot">
        {!phone && <button type="button" className="gc-link" onClick={() => act.showApp()}>{t('Open Bridge AI')}</button>}
        <button type="button" className={`gc-focus ${d.focus ? 'on' : ''}`} role="switch" aria-checked={d.focus} onClick={() => act.focus(!d.focus)}><Icon name="focus" size={14} />{d.focus ? t('Focus is on') : t('Focus')}</button>
        <span className="gc-grow" />
        <More items={d.menu} />
      </div>
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon, { Gi, StatusDot } from '../components/Icon.jsx'
import { AgentIcon } from '../components/settings/ProviderIcon.jsx'
import { t, locale } from '../i18n/index.js'
import { needWords } from '../needs.js'
import { howTo, isNo, near } from './cardof.js'
import { SETTLE, drawnOf, useFade, useStill, Whole } from '../components/AllOf.jsx'
import '../components/settings/providers.css'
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
// been where they are for a moment (AllOf.jsx useStill), so the second click of a double click, or one
// meant for what was there before, answers nothing. While the pointer is in the card, nothing new comes in
// over the open question either, and one that's gone (answered somewhere else, say) loses its answers at once
// but keeps its place for as long, saying so (useHeld). A Yes also waits until all of what it's about has been on show
// (Whole): a command of a few lines is, a longer one once you've scrolled to its end, and one that can't
// be shown whole here is read where the agent is (cardof.js howTo). No is there from the start.
//
// What it couldn't find out is said, never shown as nothing: what needs you not known yet, or not to be
// had (Unsure).
// Whether what needs you is answered in the card. false: each opens where it asks instead, and nothing is
// answered from here (the inbox, which has the same rule for a Yes, stays as it is).
const ANSWERS = true
const ROWS = 3 // what needs you: up to this many, else one fewer and the rest counted (at work: four, or two under those)
const rowsOf = (total) => (total > ROWS ? ROWS - 1 : ROWS)

const clock = (s) => { const n = Math.max(0, Math.floor(s)); const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), ss = String(n % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}` }
const timeOf = (at) => new Date(at).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })
// How long, in a word: "now", "12 min", "2 h".
const lasting = (at, now) => { if (!at) return ''; const m = Math.floor((now - at) / 60000); return m < 1 ? t('now') : m < 60 ? t('{n} min', { n: m }) : t('{n} h', { n: Math.floor(m / 60) }) }

// A meeting's line: until when, or in how long (within the hour), else at what time.
function whenOf(m, now) {
  const start = Date.parse(m.start), end = Date.parse(m.end)
  if (start <= now) return t('Now, until {time}', { time: timeOf(end) })
  const min = Math.max(1, Math.round((start - now) / 60000))
  const day = new Date(start), today = new Date(now)
  if (day.toDateString() !== today.toDateString()) {
    const next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1)
    return day.toDateString() === next.toDateString() ? t('Tomorrow, at {time}', { time: timeOf(start) }) : t('{day}, at {time}', { day: day.toLocaleDateString(locale(), { weekday: 'long' }), time: timeOf(start) })
  }
  return min <= 60 ? t('In {n} min, at {time}', { n: min, time: timeOf(start) }) : t('Next, at {time}', { time: timeOf(start) })
}

// ---------- the meeting recording, and a call that started ----------
function Recording({ r, act, old = false }) {
  const paused = r.status === 'paused'
  const still = paused || old // (old: nothing has been heard of it for a while, so its time isn't known)
  // Its time, moving while the card is open: from when it was last said.
  const [, tick] = useState(0)
  const at = useRef({ s: null, when: 0 })
  if (at.current.s !== r.seconds || at.current.still !== still) at.current = { s: r.seconds, when: Date.now(), still }
  useEffect(() => { if (still) return undefined; const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id) }, [still])
  const time = clock(r.seconds + (still ? 0 : (Date.now() - at.current.when) / 1000))
  const over = r.callEnded ? (r.endWhy === 'over' ? t("Its time is up, and it's gone quiet") : r.endWhy === 'quiet' ? t('Nobody has said anything for a while') : t('The call ended')) : null
  return (
    <section className={`gc-live ${over ? 'over' : ''}`} aria-label={paused ? t('Paused') : t('Recording')}>
      <span className={`gc-rec ${paused ? 'paused' : ''}`} aria-hidden="true" />
      <button type="button" className="gc-two" onClick={() => act.openMeeting(r)} title={t('Open the meeting')}>
        <b>{r.title || t('Meeting')}</b><span className="num">{over ? `${over} · ${time}` : paused ? t('Paused at {time}', { time }) : old ? t('Recording, was at {time}', { time }) : t('Recording, {time}', { time })}</span>
      </button>
      {over && <button type="button" className="btn small" onClick={() => act.meeting('keep', r)}>{t('Keep Recording')}</button>}
      {!over && <button type="button" className="gc-round" onClick={() => act.meeting(paused ? 'resume' : 'pause', r)} aria-label={paused ? t('Resume') : t('Pause')} title={paused ? t('Resume') : t('Pause')}><Icon name={paused ? 'play' : 'pause'} size={14} /></button>}
      <button type="button" className="btn small gc-stop" onClick={() => act.meeting('stop', r)}><Icon name="stop" size={12} />{t('Stop')}</button>
      {act.extras?.(r)}
    </section>
  )
}

// The call card's one choice (meetings/choice.jsx), in its words.
function Call({ c, act }) {
  const going = c.go && !c.go.failed && !c.go.late
  return (
    <section className="gc-sec gc-meet" aria-label={t('A call started')}>
      <Gi icon="meeting" color="red" size={14} />
      <span className="gc-two"><b>{c.browser ? t('A call in {app} started', { app: c.app }) : t('{app} call started', { app: c.app })}</b><span>{going ? t('Starting notes…') : c.title || t('Notes are written on this computer')}</span></span>
      {!going && <span className="gc-meet-acts">
        <button type="button" className="btn small primary" onClick={() => act.takeNotesForCall(c)}>{t('Take Notes')}</button>
        <button type="button" className="btn small" onClick={() => act.meeting('dismiss')}>{t('Not This One')}</button>
      </span>}
    </section>
  )
}

// ---------- what needs you ----------
const NeedDot = ({ it }) => <span className="gc-dot">{it.type === 'failed' ? <Icon name="alert" size={14} /> : <StatusDot status="blocked" size={8} />}</span>
const wordsOf = (it) => it.text || (it.type === 'failed' ? t('The run failed.') : t('Waiting on you'))
// What became of one that's gone, quietly (useHeld): with its name in a row, or under what it asked.
const Over = ({ it, name = false }) => <p className="gc-over" role="status"><Icon name="check" size={13} /><b>{it.over.said}</b>{name && <span>{it.agent.title}</span>}</p>
function NeedOpen({ it, act }) {
  const key = `${it.uid}|${it.whole || ''}`
  // (As tall as it was, so nothing under it moves as its answers go.)
  const own = useRef(null)
  const tall = useRef(0)
  useLayoutEffect(() => { if (!it.over) tall.current = own.current?.offsetHeight || 0 })
  const { ref, press } = useStill(key)
  const [text, setText] = useState('')
  const [seen, setSeen] = useState(null) // what has been on show to its end
  const how = howTo(it)
  const h = ANSWERS || how.how === 'off' ? how : { how: 'open', cut: how.cut }
  const read = !h.all || seen === key
  // (Its words are all in what's shown whole: said once.)
  const twice = h.all && !it.about
  if (it.sending) return (
    <article ref={own} className="gc-need open" aria-label={it.agent.title} aria-busy="true"><p className="gc-sent"><Icon name="check" size={13} /><b>{it.sending}</b><span>{it.agent.title}</span></p></article>
  )
  if (it.over) return (
    <article ref={own} className="gc-need open over" aria-label={it.agent.title} style={{ minHeight: tall.current || undefined }}>
      <div className="gc-need-top">
        <span className="gc-dot" aria-hidden="true"><StatusDot status="idle" size={8} /></span>
        <b title={it.agent.title}>{it.agent.title}</b>
        {it.device && <span className="gc-on">{it.device}</span>}
      </div>
      {!twice && <p className="gc-ask">{wordsOf(it)}</p>}
      {(h.all || it.about) && <div className="gc-about"><code>{drawnOf(h.all || it.about)}</code></div>}
      <Over it={it} />
    </article>
  )
  return (
    <article ref={own} className="gc-need open" aria-label={it.agent.title}>
      <div className="gc-need-top">
        <NeedDot it={it} />
        <b title={it.agent.title}>{it.agent.title}</b>
        {it.device && <span className="gc-on">{it.online === false ? t('{name} (offline)', { name: it.device }) : it.device}</span>}
        {h.how !== 'off' && <button type="button" className="gc-round quiet" onClick={() => act.need(it)} aria-label={t('Open {name}', { name: it.agent.title })} title={t('Open')}><Icon name="open" size={13} /></button>}
      </div>
      {it.note && <p className="gc-hint" role="status">{it.note}</p>}
      {!twice && <p className={`gc-ask${h.how === 'pick' ? ' all' : ''}`}>{wordsOf(it)}</p>}
      {h.all ? <Whole key={key} text={h.all} onSeen={() => setSeen(key)} /> : it.about && <div className="gc-about"><code className="cut">{it.about}</code></div>}
      {h.how === 'off' && <p className="gc-hint">{t('It can be answered once {name} is back.', { name: it.device })}</p>}
      {h.how === 'pick' && (
        <div className="gc-acts" ref={ref}>
          {it.answers.map((o, i) => <button key={o.n} type="button" className={`btn small ${i === 0 ? 'primary' : ''}`} disabled={!read && !isNo(o)} {...press(() => act.answer(it, o))}>{o.title}</button>)}
        </div>
      )}
      {(h.how === 'open' || h.how === 'again') && (
        <div className="gc-acts by-words" ref={ref}>
          {h.how === 'again' ? <button type="button" className="btn small primary" {...press(() => act.again(it))}>{t('Try Again')}</button>
            : <button type="button" className="btn small primary" onClick={() => (h.cut ? act.read(it) : act.need(it))}>{it.type === 'signin' ? t('Sign In…') : h.cut ? t('Open to Read It All') : t('Open to Answer')}</button>}
          {h.no && <button type="button" className="btn small" {...press(() => act.answer(it, h.no))}>{h.no.title}</button>}
        </div>
      )}
      {h.how === 'reply' && (
        <form className="gc-reply" onSubmit={(e) => { e.preventDefault(); if (text.trim()) act.reply(it, text.trim()) }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Reply…')} aria-label={t('Reply to {name}', { name: it.agent.title })} />
          <button type="submit" className="gc-round" disabled={!text.trim()} aria-label={t('Send')}><Icon name="send" size={13} /></button>
        </form>
      )}
      {it.said && <p className="gc-said" role="alert">{it.said}</p>}
    </article>
  )
}

// A part's name and how many, which opens all of them. (fresh: how many came while they were held back.)
const Head = ({ n, run, children, fresh = 0, show = null }) => (
  <h3><button type="button" className="gc-head" onClick={run}>{children}{n > 0 && <span className="gc-n">{n}</span>}<Icon name="chevron" size={11} /></button>
    {fresh > 0 && <button type="button" className="gc-new" onClick={show}>{t('Show {n} new', { n: fresh })}</button>}</h3>
)

// Finished work to look over, in Needs You too: said, never counted as something that needs you.
const Review = ({ n, act }) => n > 0 && <button type="button" className="gc-more" onClick={() => act.need(null)}>{t('{n} to review', { n })}<Icon name="chevron" size={12} /></button>

// What a bot, another app or a device asks, in the inbox's own words for it (NeedsYou.jsx), where it's
// answered: what it is, and whose.
const askWords = ({ kind, it }) => (kind === 'letIn' ? [t('New device'), t('{name} waits to be let in', { name: it.name })]
  : kind === 'folders' ? [t('Folder not read'), t('{bot} stopped reading {folder}', { bot: it.bot?.name || t('Your bot'), folder: it.folder })]
    : kind === 'security' ? [t('Post-Quantum Check'), null]
      : kind === 'outside' ? [it.kind === 'send' ? t('Send to an agent') : t('Suggested change'), it.client?.name || t('Another app')]
        : [botWords(it), it.bot?.name || t('Your bot')])
const botWords = (it) => (it.kind === 'push' ? t('A push to approve') : it.kind === 'share' ? t('A link to approve') : it.state === 'screened' ? t('Held before it started') : it.limit?.phase === 'asking' ? t('At its time limit')
  : it.needsOwner ? t('Needs your reply') : it.write?.state === 'waiting' ? t('A change to approve') : t('Answer to check'))
function OtherAsk({ ask, act }) {
  const [what, whose] = askWords(ask)
  return (
    <button type="button" className="gc-need" onClick={() => act.need(null)}>
      <NeedDot it={ask.it} />
      <span className="gc-two"><b>{what}</b>{whose && <span>{whose}</span>}</span>
      <Icon name="chevron" size={13} />
    </button>
  )
}

function Needs({ needs, act }) {
  const { items, total: all, fresh = 0 } = needs
  const [at, setAt] = useState(items[0]?.uid)
  const on = items.some((i) => i.uid === at) ? at : items[0]?.uid
  const list = items.slice(0, needs.rows || rowsOf(all))
  const rest = all - fresh - list.filter((i) => !i.over).length - (needs.ask ? 1 : 0)
  return (
    <section className="gc-sec gc-needs" aria-label={all ? needWords(all) : t('Nothing needs you')}>
      <Head n={all} run={() => act.need(null)} fresh={fresh} show={needs.show}>{t('Needs You')}</Head>
      {list.map((it) => (it.uid === on ? <NeedOpen key={it.uid} it={it} act={act} /> : it.over ? <div key={it.uid} className="gc-need over"><Over it={it} name /></div> : (
        <button key={it.uid} type="button" className="gc-need" onClick={(e) => { if (e.detail <= 1) setAt(it.uid) }} aria-expanded="false">
          <NeedDot it={it} />
          <span className="gc-two"><b>{it.agent.title}</b><span>{it.device ? `${it.device} · ${wordsOf(it)}` : wordsOf(it)}</span></span>
          <Icon name="down" size={13} />
        </button>
      )))}
      {needs.ask && <OtherAsk ask={needs.ask} act={act} />}
      {(rest > 0 || needs.review > 0) && (
        <div className="gc-mores">
          {rest > 0 && <button type="button" className="gc-more" onClick={() => act.need(null)}>{items.length || needs.ask ? t('{n} more', { n: rest }) : t('Open Needs You')}<Icon name="chevron" size={12} /></button>}
          <Review n={needs.review} act={act} />
        </div>
      )}
    </section>
  )
}

// ---------- the meeting that's on, or next ----------
function Meeting({ m, act, now, recording }) {
  const on = Date.parse(m.start) <= now
  const soon = !on && near(m, now)
  return (
    <section className="gc-sec gc-meet" aria-label={on ? t('On now') : t('Next meeting')}>
      <Gi icon="calendar" color="red" size={14} />
      <button type="button" className="gc-two" onClick={() => act.calendar(m)} title={t('Open it in your calendar')}><b>{m.title || t('Meeting')}</b><span>{whenOf(m, now)}</span></button>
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
function Working({ list, jobs, act, now, most = 4, awake = false }) {
  const all = [...jobs.map((j) => ({ ...j, job: true })), ...list]
  const shown = all.length <= most ? all : all.slice(0, Math.max(2, most - 1))
  const rest = all.length - shown.length
  return (
    <section className="gc-sec" aria-label={t('Working')}>
      <Head n={all.length} run={() => act.agents()}>{t('Working')}</Head>
      <div className="gc-rows">
        {shown.map((a) => (a.job ? (
          <div key={a.id} className="gc-row" title={awake ? t("Keeping this computer awake until it's done") : t('Keeps going with the window closed')}>
            <Gi icon="toolbox" color="teal" size={11} className="gi-s" />
            <button type="button" className="gc-two" onClick={() => act.tools()}><b>{a.name}</b>{a.fraction == null ? <span>{t('Working')}</span> : <span className="gc-bar" role="progressbar" aria-label={a.name} aria-valuenow={Math.round(a.fraction * 100)} aria-valuemin="0" aria-valuemax="100"><i style={{ width: `${Math.round(a.fraction * 100)}%` }} /></span>}</button>
            {a.fraction != null && <span className="gc-time num">{Math.round(a.fraction * 100)}%</span>}
            <button type="button" className="gc-round quiet" onClick={() => act.stopJob(a)} aria-label={t('Stop {name}', { name: a.name })} title={t('Stop')}><Icon name="stop" size={12} /></button>
          </div>
        ) : (
          <button key={a.id} type="button" className="gc-row" onClick={() => act.agent(a)}>
            <AgentIcon kind={a.kind} size={20} />
            <span className="gc-two"><b>{a.name}</b><span className="gc-doing"><span>{a.doing || t('Working')}</span>{a.device && <small>{t('on {name}', { name: a.device })}</small>}</span></span>
            <span className="gc-time num">{lasting(a.since, now)}</span>
          </button>
        )))}
      </div>
      {rest > 0 && <button type="button" className="gc-more" onClick={() => act.agents()}>{t('{n} more', { n: rest })}<Icon name="chevron" size={12} /></button>}
    </section>
  )
}

// ---------- ask, talk, and the quick actions ----------
// (A narrow phone has no room for all of its words.)
const narrow = () => typeof window !== 'undefined' && window.innerWidth < 360
function Ask({ act }) {
  const [text, setText] = useState('')
  return (
    <form className="gc-askbox" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { act.ask(text.trim()); setText('') } }}>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={narrow() ? t('Ask…') : t('Ask your Chief of Staff…')} aria-label={t('Ask your Chief of Staff')} />
      {text.trim() ? <button type="submit" className="gc-talk on" aria-label={t('Send')}><Icon name="send" size={14} /></button>
        : act.talkButton?.() || <button type="button" className="gc-talk" onClick={() => act.talk()} aria-label={t('Talk to Chief of Staff')}><Icon name="talk-back" size={15} />{t('Talk')}</button>}
    </form>
  )
}

// A small menu over what opens it: a click outside it, or Esc, closes it (Esc again, the card); the
// arrows go round it. items: { icon, label, run, on } (on: a switch), { head } (a name over the next ones) or '-'.
function Pop({ items, label, className = '', children, button = 'gc-round quiet', title = null }) {
  const [open, setOpen] = useState(0) // how tall it may be: up to its window's top, where it scrolls
  const box = useRef(null)
  const btn = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    box.current?.querySelector('[role^="menuitem"]')?.focus({ preventScroll: true })
    const down = (e) => { if (!box.current?.contains(e.target)) setOpen(0) }
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(0); btn.current?.focus() }
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]
      if (!by) return
      e.preventDefault()
      e.stopPropagation()
      const all = [...box.current.querySelectorAll('[role^="menuitem"]')]
      all[(all.indexOf(document.activeElement) + by + all.length) % all.length]?.focus()
    }
    window.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key, true)
    return () => { window.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key, true) }
  }, [open])
  return (
    <span className={`gc-pop ${className}`} ref={box}>
      <button ref={btn} type="button" className={button} onClick={() => setOpen(open ? 0 : Math.max(120, Math.min(420, btn.current.getBoundingClientRect().top - 14)))} aria-haspopup="menu" aria-expanded={!!open} aria-label={label} title={title || undefined}>{children}</button>
      {!!open && <div className="menu up" role="menu" aria-label={label} style={{ maxHeight: open }}>{items.map((i, n) => (i === '-' ? <div key={n} className="menu-sep" /> : i.head ? <div key={n} className="gc-menu-head">{i.head}</div> : (
        <button key={i.id || i.label} type="button" role={i.on == null ? 'menuitem' : 'menuitemcheckbox'} aria-checked={i.on == null ? undefined : i.on} className="menu-item" onClick={() => { setOpen(0); i.run() }}><Icon name={i.icon} size={14} /><span>{i.label}</span>{i.on && <Icon name="check" size={13} className="gc-tick" />}</button>
      )))}</div>}
    </span>
  )
}
// menu: what one opens rather than does at once (Pass It's devices).
// Each keeps its place whatever is going on. on: the recording it stops; a click meant for Start, just as it
// turned to Stop, stops nothing, and one meant for Stop, just as the recording ended, starts nothing.
function Quick({ list }) {
  const on = list.find((q) => q.on)?.on || ''
  const { ref, press } = useStill(on)
  const turned = useRef({ on, at: -SETTLE })
  if (turned.current.on !== on) turned.current = { on, at: performance.now() }
  const early = () => performance.now() - turned.current.at < SETTLE
  const start = (fn) => ({ onClick: () => { if (!early()) fn() }, 'data-held': early() ? '' : undefined })
  return (
    <div className="gc-quick" role="group" aria-label={t('Quick Actions')} ref={ref}>
      {list.map((q) => {
        const face = <><Gi icon={q.icon} color={q.color} size={15} className="gi-m" /><span>{q.label}</span></>
        return q.menu ? <Pop key={q.id} items={q.menu} label={q.label} button="" className="gc-q">{face}</Pop>
          : <button key={q.id} type="button" className={q.id === 'record' ? 'gc-q-rec' : undefined} {...(q.on ? press(q.run) : q.id === 'record' ? start(q.run) : { onClick: q.run })}>{face}</button>
      })}
    </div>
  )
}

// The first day: nothing to start here yet, so the box and New Agent would each lead to the same setup.
// It comes first; what needs no agent is under it, in its usual place.
const FirstDay = ({ act }) => (
  <section className="gc-first" aria-label={t('Set up your first agent')}>
    <Gi icon="agent-plus" color="blue" size={18} />
    <b>{t('Set up your first agent')}</b>
    <p>{t("Connect Claude Code, Codex or another agent. What it's doing, and what it needs from you, then shows here.")}</p>
    <button type="button" className="btn primary" onClick={() => act.setup()}>{t('Choose an Agent')}</button>
  </section>
)

// What needs you isn't known: being asked for the first time, not to be had, or what's over it is from a
// while ago. (Never "Nothing needs you" for any of them.)
const Unsure = ({ d, act }) => (d.check === 'first' ? <p className="gc-calm asking" role="status">{t('Checking what needs you…')}</p> : (
  <p className="gc-calm unsure" role="alert"><Icon name="alert" size={14} /><span className="gc-calm-of">{d.check === 'old' ? t("Couldn't check again. This is from {time}.", { time: timeOf(d.heard) }) : t("Couldn't check what needs you")}</span><button type="button" className="btn small" onClick={() => act.check()}>{t('Try Again')}</button></p>
))

// While the pointer is in the card and a question is open, what's over its buttons stays as it was: a
// recording or a call that starts, or a new question, comes in once the pointer has left (it's on the
// icon at once, in the number here, and one press away: Show New). For a moment after anything is pressed
// here, all of it shows, so you see what you did.
// A question on show that's gone since, wherever it was answered, is never left as if it were asked: it says
// so in its place (over), for OVER ms at least and as long as the pointer is in the card, so nothing moves
// under a click, and the number leaves it out at once. told: why, of one answered here too late (live.js).
const PRESSED = 2500
const OVER = 2500
const byAgent = (i) => `${i.machine || 'here'}|${i.paneId || i.id}`
function useHeld(d, box) {
  const kept = useRef(d)
  const at = useRef({ in: false, free: 0 })
  const [, again] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return undefined
    const over = (e) => { if (e.pointerType !== 'touch') at.current.in = true }
    const out = () => { if (at.current.in) { at.current.in = false; again((n) => n + 1) } }
    const press = () => { at.current.free = Date.now() + PRESSED }
    el.addEventListener('pointermove', over)
    el.addEventListener('pointerleave', out)
    el.addEventListener('click', press, true)
    return () => { el.removeEventListener('pointermove', over); el.removeEventListener('pointerleave', out); el.removeEventListener('click', press, true) }
  }, [box])
  const was = kept.current
  const now = Date.now()
  const { items: live, told = {} } = d.needs
  // (One whose question hadn't been read yet is the same one once it has.)
  const nowOf = (i) => live.find((x) => x.uid === i.uid || (!i.qid && !i.over && x.id === i.id && byAgent(x) === byAgent(i)))
  const wasOn = was.needs.items.slice(0, was.needs.rows || rowsOf(was.needs.total))
  // (An answer given here to one that was gone already: what's asked now shows with it.)
  if (wasOn.some((i) => !i.over && !nowOf(i) && told[i.uid])) at.current.free = now + PRESSED
  const holds = at.current.in && now > at.current.free && was.needs.items.length > 0
  const overOf = (i) => {
    if (i.over) return holds || (now - i.over.at < OVER && !live.some((x) => byAgent(x) === byAgent(i))) ? i : null
    const again = live.some((x) => byAgent(x) === byAgent(i)) // (it asks something else)
    if (!wasOn.includes(i) || (i.sending && !told[i.uid]) || (!holds && again)) return null
    return { ...i, sending: null, said: null, note: null, over: { at: now, said: told[i.uid] || (again ? t('It has changed since') : t('No longer needs you')) } }
  }
  if (holds) {
    const items = was.needs.items.map((i) => nowOf(i) || overOf(i)).filter(Boolean)
    const more = Math.min(was.needs.more, d.needs.more)
    const fresh = Math.max(0, d.needs.total - items.filter((i) => !i.over).length - more)
    d = { ...d, recording: was.recording && d.recording ? { ...d.recording, callEnded: was.recording.callEnded, endWhy: was.recording.endWhy } : null, call: was.call ? d.call : null,
      needs: { ...d.needs, items, more, ask: was.needs.ask && d.needs.ask, rows: was.needs.rows || rowsOf(was.needs.total), fresh, show: () => { at.current.free = Date.now() + PRESSED; again((n) => n + 1) } } }
  } else {
    const items = [...live]
    was.needs.items.forEach((i, n) => { const o = !nowOf(i) && overOf(i); if (o) items.splice(Math.min(n, items.length), 0, o) })
    if (items.length > live.length) d = { ...d, needs: { ...d.needs, items } }
  }
  kept.current = d
  // (A place that says so goes by itself once the pointer isn't in the card.)
  const over = d.needs.items.reduce((n, i) => Math.max(n, i.over?.at || 0), 0)
  useEffect(() => { if (!over) return undefined; const id = setInterval(() => { if (!at.current.in) again((n) => n + 1) }, 500); return () => clearInterval(id) }, [over])
  return d
}

// Said to a screen reader as the card opens: what it has, in a line.
const sayOf = (d) => ['Bridge AI', d.recording ? (d.recording.status === 'paused' ? t('Paused') : t('Recording')) : null, d.call ? t('A call started') : null, d.needs.total ? needWords(d.needs.total) : d.check === 'first' ? t('Checking what needs you…') : d.check ? t("Couldn't check what needs you") : t('Nothing needs you'), d.working.length + d.jobs.length ? t('{n} working', { n: d.working.length + d.jobs.length }) : null].filter(Boolean).join(', ')

// d: cardof.js's, with quick: [{ id, icon, color, label, run or menu }] and menu: the ⋯ menu's items.
// act: what each part does. note: { text, act: { label, run } }, something said over the box (what went
// wrong, or what to allow). boxRef: the card itself, which takes the focus as it opens.
export default function CardView({ d: latest, act, phone = false, now = Date.now(), note = null, boxRef = null }) {
  const own = useRef(null)
  const box = boxRef || own
  const d = useHeld(latest, box)
  const busy = d.working.length + d.jobs.length
  const asks = d.needs.total > 0 || d.needs.items.length > 0 // (or just did: useHeld)
  const quiet = !asks && !d.recording && !d.call && !d.first
  const fade = useFade('')
  return (
    <div ref={box} className={`gcard ${phone ? 'phone' : ''}`} role="dialog" aria-label={sayOf(d)} tabIndex={-1}>
      <div ref={fade.ref} className={`gc-body gc-fade${fade.edge}`} onScroll={fade.onScroll}>
        {d.recording && <Recording key={d.recording.id} r={d.recording} act={act} old={d.recOld} />}
        {d.call && <Call c={d.call} act={act} />}
        {asks && <Needs needs={d.needs} act={act} />}
        {d.check ? (d.check !== 'first' || quiet) && <Unsure d={d} act={act} />
          : quiet && <p className="gc-calm"><Icon name="check" size={14} /><span className="gc-calm-of">{t('Nothing needs you')}{d.away.length > 0 && <small>{d.away.length === 1 ? t('{name} is offline', { name: d.away[0] }) : t('{n} computers are offline', { n: d.away.length })}</small>}</span><Review n={d.needs.review} act={act} /></p>}
        {d.first && <FirstDay act={act} />}
        {d.meeting && !d.call && <Meeting m={d.meeting} act={act} now={now} recording={!!d.recording} />}
        {d.calendarOut && <button type="button" className="gc-sec gc-out" onClick={() => act.calendar(null)}><Icon name="alert" size={14} /><span>{t("Couldn't read your calendar")}</span><Icon name="chevron" size={12} /></button>}
        {busy > 0 && <Working list={d.working} jobs={d.jobs} act={act} now={now} most={asks ? 2 : 4} awake={d.awake} />}
      </div>
      {note && <div className="gc-note" role="alert"><p>{note.text}</p>{note.act && <button type="button" className="btn small primary" onClick={note.act.run}>{note.act.label}</button>}<button type="button" className="gc-round quiet" onClick={note.close} aria-label={t('Close')}><Icon name="x" size={13} /></button></div>}
      <div className="gc-do">
        {!d.first && <Ask act={act} />}
        <Quick list={d.quick} />
      </div>
      {d.limit && <button type="button" className="gc-limit" onClick={() => act.usage()}><Icon name="gauge" size={13} /><span>{d.limit.resets ? t('{name}: {n}% left until {time}', { name: d.limit.name, n: d.limit.pct, time: d.limit.resets }) : t('{name}: {n}% left', { name: d.limit.name, n: d.limit.pct })}</span></button>}
      <div className="gc-foot">
        {!phone && <button type="button" className="gc-link" onClick={() => act.showApp()}>{t('Open Bridge AI')}</button>}
        <button type="button" className={`gc-focus ${d.focus ? 'on' : ''}`} role="switch" aria-checked={d.focus} onClick={() => act.focus(!d.focus)}><Icon name="focus" size={14} />{d.focus ? t('Focus is on') : t('Focus')}</button>
        <span className="gc-grow" />
        <Pop items={d.menu} label={t('More')} title={t('More')}><Icon name="more" size={15} /></Pop>
      </div>
    </div>
  )
}

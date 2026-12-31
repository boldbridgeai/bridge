import { useCallback, useEffect, useRef, useState } from 'react'
import Icon, { StatusDot } from './Icon.jsx'
import Question, { parseScreen } from './Question.jsx'
import { expectOf, inChat, lets, leftOut, markOf, newAt } from './questionParse.js'
import { hasUnseen, shown as seenAs } from '../../shared/unseen.js'
import { hostApi, machineId, feed } from '../api.js'
import { ago } from './Machines.jsx'
import { t, tx } from '../i18n/index.js'
import { sentTo } from '../sendbox.js'
import { consentAsked, settleConsent } from '../aiconsent.js'
import { guardWhy } from './bots/access.js'
import { split, reason, isQuiet, activeAt, projectOf, asItem, QUIET_DAYS, TOP, ASKS, HERE } from '../../shared/focus.js'
import { howTo, isNo, LOST } from '../card/cardof.js'
import { useShown, useStill, Whole, Exact } from './AllOf.jsx'
import { FileRow } from './bots/BotFiles.jsx'
import { where as placeIn } from './settings/search.js'
import { plainOf, whole } from '../../shared/excerpt.js'
import { NextStep } from './layout.jsx'
import { signInTo } from './SpaceAccounts.jsx'
import SignInButton from './SignIn.jsx'
import { openTool } from './tools/toolsapi.js'
import { openToKeep } from './memory/open.js'
import './needsyou.css'
import { plainError } from '../../shared/failures.js'
import { countOf, needWords, whereWords, ASK_KEY, movedOn, goneWhy, askAt, askedKey, lookAgain } from '../needs.js'
import { undoable, undoableAll } from '../undoable.js'

// The needs-you inbox: everything waiting on you, on this computer, your other devices and the
// cloud agents started from them (server/needsyou.js), in one list. Agents asking for permission or
// asking a question, failed runs and finished work, each answered right there: Yes or No, a reply,
// the question's full card, or open it. The top bar's needs-you chip opens it, and so does a phone
// notification about an agent that needs you.
//
// What needs you now first, by how much it holds up and how recently you or it were on it, the
// first few said with why; what has been quiet for days folded at the end by project, not counted
// (shared/focus.js has the rule, the same for Home, the chip, the badges and the window's title).
//
// The list comes from the device this page is served from (it knows where each device is); each
// answer goes to the device the agent is on, at /m/<id>/ through this one (server/machines.js).

const at = (machine) => (machine ? `/m/${encodeURIComponent(machine)}` : '')
// From a phone, an answer that would go on to an AI provider not allowed yet: asked first, and sent
// again once allowed (aiconsent.js).
export async function onDevice(machine, path, body, asked = []) {
  const res = await fetch(`${at(machine)}/api${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const data = await res.json().catch(() => ({}))
  if (consentAsked(res.status, data, asked)) {
    await settleConsent(`${at(machine)}/api${path}`, data)
    return onDevice(machine, path, body, [...asked, data.consent.provider.id])
  }
  if (!res.ok) throw Object.assign(new Error(plainError(data.error || '', { status: res.status })), { status: res.status })
  return data
}

// An answer, a reply in words and Try Again, each to the device its agent is on: the inbox's and the
// one card's (src/card/live.js), so there's one way to say yes. What it answers: { ok, why }. With it goes
// what was on show (shown: all of what a Yes is for; a cloud agent's, that call's or plan's key), and
// it's given only for that, looked at again there right before (server/notify.js pick, cloud.js).
export const answerIt = (it, o) => (o.n === 'approve'
  ? onDevice(it.machine, `/cloud/agents/${encodeURIComponent(it.paneId)}/approve`, { key: it.qid }).then(() => ({ ok: true }))
  : onDevice(it.machine, '/needs-you/answer', { paneId: it.paneId, seq: it.seq, qid: it.qid, n: o.n, shown: it.whole || null }))
export const replyIt = (it, text) => onDevice(it.machine, `/agents/${encodeURIComponent(it.paneId)}/prompt`, { text, typed: 'reply' })
export const againIt = (it) => onDevice(it.machine, `/agents/${encodeURIComponent(it.paneId)}/restart`, {})

const isAsk = (i) => i.type === 'permission' || i.type === 'question'
// One question of one agent, and all of what it's about, as it's on show.
const askKey = (i) => [i.machine || '', i.id, i.qid || '', i.whole || ''].join('|')

// The list, from the device this page comes from: every few seconds while it's open, less often
// otherwise, and straight away when this window's agents change. failed: how many looks have failed since
// the last that came (at): what isn't known is said, never shown as nothing. Where that device's feed says when
// your other devices or what else waits on you change (this page's own device, api.js feed), it's
// asked then, and once a minute meanwhile while it's closed.
const told = () => !machineId && feed.tells('machines') && feed.tells('needs')
export function useNeedsYou({ fleet, open = false, on = true }) {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(0)
  const at = useRef(0)
  // While it's open, the other devices are asked for their news more often (live).
  const openRef = useRef(open)
  openRef.current = open
  // (An answer to a look made before the last one shown is let go: it's older, and would put back what's gone.)
  const looks = useRef({ asked: 0, shown: 0 })
  const load = useCallback((q = '') => {
    const n = ++looks.current.asked
    const latest = () => { if (n < looks.current.shown) return false; looks.current.shown = n; return true }
    return hostApi(`/needs-you${typeof q === 'string' && q ? q : openRef.current ? '?live=1' : ''}`).then((d) => {
      if (!latest()) return null // (not shown, so nobody goes by it either: lookAgain)
      at.current = Date.now(); setData({ ...d, items: (d?.items || []).map(asItem).filter(Boolean) }); setFailed(0)
      return d
    }).catch(() => { if (latest()) setFailed((x) => x + 1); return null })
  }, [])
  const [tells, setTells] = useState(told)
  useEffect(() => feed.subscribe(() => setTells(told())), [])
  useEffect(() => {
    if (!on) return
    load()
    const id = setInterval(() => { if (!document.hidden) load() }, open ? 3000 : tells ? 60000 : 12000)
    const vis = () => { if (!document.hidden) load() }
    const changed = (e) => { if (tells && (e.detail === 'machines' || e.detail === 'needs')) load() }
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('bridge-changed', changed)
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', vis); window.removeEventListener('bridge-changed', changed) }
  }, [load, open, on, tells])
  const key = (fleet?.agents || []).map((a) => `${a.paneId}:${a.status}:${a.seq}${a.cantReopen ? ':away' : ''}`).join(',')
  useEffect(() => {
    if (!on || !fleet) return
    const id = setTimeout(load, 300)
    return () => clearTimeout(id)
  }, [key, on]) // eslint-disable-line react-hooks/exhaustive-deps
  return { data, refresh: load, failed, at: at.current }
}

// The top bar's chip: what waits on you on every computer (needs.js), the number Home's heading and
// the window's title say; pointed at, on which. review: finished work here, quietly, when nothing
// waits on you at all.
export function NeedsYouChip({ count, counted = null, review = 0, onClick, open }) {
  if (!count && !review) return null
  const label = count ? needWords(count) : t('{n} to review', { n: review })
  const where = count && counted ? whereWords(counted) : ''
  return (
    <button type="button" className={`needs-chip ${count ? '' : 'quiet'}`} onClick={onClick} aria-haspopup="dialog" aria-expanded={!!open} aria-label={where ? `${label}: ${where}` : label} title={where || (count ? t('Open Needs You') : t('Finished work to look over'))}>
      <StatusDot status={count ? 'blocked' : 'done'} size={8} /> {count || review}<span className="needs-word"> {count ? (count === 1 ? t('needs you') : t('need you')) : t('to review')}</span>
    </button>
  )
}

const TYPE = {
  permission: { label: tx('Permission'), status: 'blocked' },
  question: { label: tx('Question'), status: 'blocked' },
  failed: { label: tx('Failed'), status: 'unknown' },
  signin: { label: tx('Signed out'), status: 'blocked' },
  review: { label: tx('Finished'), status: 'done' },
}
// Most urgent: what waits on you (asks and failed runs, in the order shared/focus.js gives them),
// then finished work to review, newest first.
const GROUPS = [['ask', tx('Waiting on you')], ['review', tx('To review')]]
const groupOf = (i) => (i.type === 'review' ? 'review' : 'ask')
const since = (i) => Date.parse(i.since || 0) || 0
export const answerWhy = (r, device) => (r?.why === 'not-taken' ? t("That didn't take. Open it to answer.")
  : r?.why === 'open' ? t('Open it to answer: not all of it was on show here.')
    : r?.status === 404 ? t('Update Bridge AI on {name} to answer from here.', { name: device })
      : r?.message || t("That didn't work. Open it to answer."))

// The question's own card (Question.jsx), read from the agent's screen wherever it is, for what a
// Yes or No can't answer: a menu of choices, an answer of your own, a review of several answers.
function LiveQuestion({ it, onDone }) { // (onDone: once it's answered; with what came of it, when it wasn't)
  const [ansi, setAnsi] = useState(null)
  const [busy, setBusy] = useState(false)
  const q = ansi == null ? null : parseScreen(ansi)
  const still = useStill(q ? markOf(q) : '')
  const load = useCallback(() => onDevice(it.machine, `/agents/${encodeURIComponent(it.paneId)}/screen?lines=60&ask=1`).then((d) => setAnsi(d.ansi || ''), () => setAnsi('')), [it.machine, it.paneId])
  useEffect(() => { load(); const id = setInterval(load, 1200); return () => clearInterval(id) }, [load])
  if (ansi == null) return <div className="ny-live muted small">{t('Loading…')}</div>
  // (One that lets something happen is answered here only under all of what it's about.)
  const some = lets(q) && (q.roles ? leftOut(q.context) || hasUnseen(q.context) : !q.shows?.all)
  if (!q || some) return <div className="ny-live muted small">{t('Nothing to pick here. Open it to answer.')}</div>
  const send = (steps, picked) => (still.ok() ? answer(steps, picked) : false) // (false: not taken yet)
  const answer = async (steps, picked) => {
    setBusy(true)
    const label = picked || steps.map((st) => st.text || (st.keys || []).map((k) => q.options.find((o) => o.n === k)?.label || k).join(' ')).join(', ')
    const expect = expectOf(q, steps)
    try {
      const r = await onDevice(it.machine, `/panes/${encodeURIComponent(it.paneId)}/input`, { steps, expect, label })
      if (r?.changed) onDone?.(r)
    } catch (e) { onDone?.(e) }
    setTimeout(() => { load(); setBusy(false); onDone?.() }, 500)
  }
  return <div className="ny-live" ref={still.ref}><Question key={newAt(q)} q={inChat(q)} send={send} busy={busy} /></div>
}

// Why one of the first few is there (shared/focus.js reason): it stops an agent until you answer,
// and what of it was latest: you on it, in its project or space, a reply to a task, or that it's new
// (when its waiting is what's latest, its age on the line above says when).
export function Why({ it }) {
  const r = reason(it)
  const when = r.at ? ago(r.at) : ''
  const a = it.agent || {}
  const words = r.by === 'you' ? t('You were on this {when}', { when })
    : r.by === 'project' ? t('You were in {name} {when}', { name: a.project || a.workspace || a.title || t('its project'), when })
      : r.by === 'space' ? t('You were in {name} {when}', { name: a.workspace || a.project || a.title || t('its space'), when })
        : r.by === 'replied' ? t('You replied {when}', { when })
          : r.by === 'new' && r.at && Date.now() - Date.parse(r.at) < 36e5 ? t('New')
            : null
  if (!r.blocking && !words) return null
  return (
    <p className="ny-why">
      {r.blocking && <span className="ny-block" title={t('The agent has stopped until you answer')}>{t('Blocking')}</span>}
      {words && <span>{words}</span>}
    </p>
  )
}

// What went wrong with a meeting that needs you (server/meetings.js troubleOf), in a sentence.
export function troubleWords(it) {
  const x = it.trouble?.what
  return x === 'part' ? t("Part of this meeting is missing from the transcript.") : x === 'none' ? t("This meeting wasn't transcribed.")
    : x === 'speech' ? t("It can't be transcribed until the speech model is downloaded.") : x === 'model' ? t("Its summary isn't written: no model is set up to write it.") : t("Its summary couldn't be written.")
}

// What has gone quiet (shared/focus.js): nothing on it from you or from it for 3 days or more. Not
// counted anywhere; folded here, under its project, at the end of what waits on you (the inbox,
// Home). Never dropped: a row opens to its card, to answer or open it as ever, and Clear takes an
// agent's off the list until it has something new (Clear all, asked once more, every one that can).
// card(it): the card a row opens to; uid(it): an item's id with its device's; focus: one to open to
// (a notification's).
export function QuietFold({ items, open, setOpen, card, uid, multi = false, onClearAll = null, focus = null }) {
  const [one, setOne] = useState(focus)
  const [sure, setSure] = useState(false)
  useEffect(() => { if (focus) { setOne(focus); setOpen(true) } }, [focus]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!items.length) return null
  const groups = []
  for (const it of items) {
    const name = it.kind === 'meeting' ? t('Meetings') : projectOf(it) ?? t('Chief of Staff')
    const g = groups.find((x) => x.name === name)
    if (g) g.rows.push(it)
    else groups.push({ name, rows: [it] })
  }
  const clearable = items.filter((i) => i.kind !== 'task' && i.online !== false && !i.old && i.seq != null)
  const row = (it) => {
    const id = uid(it)
    const on = one === id
    const task = it.kind === 'task'
    const ty = TYPE[it.type] || TYPE.question
    const met = it.kind === 'meeting'
    const title = met ? it.meeting.title : task ? it.task.title : it.agent?.title || t('Agent')
    const sub = met ? troubleWords(it) : task ? plainOf(it.task.needs) || t('Waiting on you') : plainOf(it.text) || (it.type === 'failed' ? t('The run failed.') : t('Waiting on you. Open it to answer.'))
    const last = activeAt(it)
    return (
      <li key={id} className={`ny-qrow ${on ? 'open' : ''} ${it.online === false ? 'off' : ''}`}>
        <button type="button" className="ny-qmain" aria-expanded={on} onClick={() => setOne(on ? null : id)}>
          <span className="ny-qico">{task || met ? <Icon name={met ? 'meeting' : 'helm'} size={12} /> : <StatusDot status={ty.status} size={8} />}</span>
          <span className="ny-qbody">
            <span className="ny-ql1"><b>{title}</b><span className="ny-qwhat">{met ? t('Meeting') : task ? t('Chief of Staff task') : t(ty.label)}</span></span>
            <span className="ny-qsub">{sub}</span>
          </span>
          <span className="ny-qwhen">
            {multi && <span className="ny-qdev"><Icon name="laptop" size={10} />{it.device}</span>}
            {last > 0 && <time dateTime={new Date(last).toISOString()} title={t('Last active {when}', { when: new Date(last).toLocaleString() })}>{ago(new Date(last).toISOString())}</time>}
          </span>
        </button>
        {on && <div className="ny-qcard">{card(it)}</div>}
      </li>
    )
  }
  return (
    <section className="ny-quiet" aria-label={t('Quiet for {n}+ days', { n: QUIET_DAYS })}>
      <div className="ny-qhead">
        <button type="button" className="ny-fold" aria-expanded={open} onClick={() => { setOpen(!open); setSure(false) }}>
          <Icon name="chevron" size={12} />{t('Quiet for {n}+ days', { n: QUIET_DAYS })}<span className="fcount">{items.length}</span>
        </button>
        <span className="ny-qhint">{t('not counted: nothing new from you or them in {n} days', { n: QUIET_DAYS })}</span>
        {open && onClearAll && clearable.length > 0 && (sure
          ? <span className="ny-qsure">{t('Clear {n}? Each comes back when it has something new.', { n: clearable.length })}<button type="button" className="btn small" onClick={() => { setSure(false); onClearAll(clearable) }}><Icon name="check" size={12} /> {t('Clear')}</button><button type="button" className="ghost-btn" onClick={() => setSure(false)}>{t('Cancel')}</button></span>
          : <button type="button" className="ghost-btn ny-qclear" onClick={() => setSure(true)}><Icon name="check" size={12} /> {t('Clear all')}</button>)}
      </div>
      {open && groups.map((g) => (
        <div key={g.name} className="ny-qgroup">
          <h4><Icon name="folder" size={11} />{g.name}<span className="fcount">{g.rows.length}</span></h4>
          <ul className="ny-qlist">{g.rows.map(row)}</ul>
        </div>
      ))}
    </section>
  )
}

// One thing waiting, answered right there (the inbox, and Home: NeedsHome.jsx). pin: Home's Pin
// button, at the end of its top line. top: one of the first few that need you now, said with why;
// quiet: one in the quiet fold, which Clear can take off the list whatever it is. Answered by the one
// card's rule (src/card/cardof.js howTo): a Yes under all of what it's for, once that has been on show
// (onShown: it has); what doesn't all show here is read, and answered, in the agent's own view.
export function NeedsItem({ it, focused, onOpen, onGone, setNote, pin = null, top = false, quiet = false, onShown = null }) {
  const h = howTo(it)
  const key = askKey(it)
  const still = useStill(key)
  const [seen, setSeen] = useState(null) // the one whose whole has been on show
  const read = !h.all || seen === key
  const [mode, setMode] = useState(focused && isAsk(it) && !it.answers?.length && !it.old && !it.held && !h.cut ? 'live' : null) // 'reply' | 'live'
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  // The answer tapped, on its way: said so at once, in place of the question (over a slow link the
  // answer takes a while), and the question back, with why, if its device turns it down. That question's
  // alone: the next one, asked in the same wait, can be here before the answer to the first has come back.
  const [sent, setSent] = useState(null) // { key, title }
  const sending = sent?.key === key ? sent.title : null
  const ref = useRef(null)
  useEffect(() => { if (focused) ref.current?.scrollIntoView({ block: 'nearest' }) }, [focused])
  const off = !it.online
  const ty = TYPE[it.type] || TYPE.question
  // What went wrong with an answer, with the question until it's pressed again; one that wasn't asked any
  // more is off the list instead, and said quietly.
  const [problem, setProblem] = useState(null) // { key, text }
  const say = (r) => (movedOn(r) ? onGone(it, goneWhy(r), 'moved') : setProblem({ key, text: answerWhy(r, it.device) }))
  const answer = async (o) => {
    setBusy(true)
    setProblem(null)
    setSent({ key, title: o.title })
    try {
      const r = await answerIt(it, o)
      if (r.ok) onGone(it, t('Answered {answer}', { answer: o.title }))
      else { setSent(null); say(r) }
    } catch (e) { setSent(null); say(e) } finally { setBusy(false) }
  }
  const reply = async (e) => {
    e.preventDefault()
    const v = text.trim()
    if (!v) return
    setBusy(true)
    try {
      const r = await replyIt(it, v)
      setText('')
      setMode(null)
      // In now, or held until it's free: as your computer answered.
      onGone(it, null)
      setNote({ text: sentTo(r, it.agent?.title || t('the agent')) })
    } catch (x) { say(x) } finally { setBusy(false) }
  }
  const clear = async () => {
    const name = it.agent?.title || t('It')
    try { await undoable(() => onDevice(it.machine, '/needs-you/clear', { id: it.id }), { text: t('Cleared {name}.', { name }), back: t('{title} is back.', { title: name }), changed: (back) => onGone(it, null, back ? 'back' : false), ask: (path, body) => onDevice(it.machine, path, body) }) } catch (x) { say(x) }
  }
  // One Bridge AI couldn't reopen after it restarted: opened again from here, as in its chat.
  const again = async () => {
    setBusy(true)
    try { await againIt(it); onGone(it, null) } catch (x) { say(x) } finally { setBusy(false) }
  }
  // A reply for what a message answers: a question in words (Codex's, a cloud agent's), a failed
  // run, finished work. A menu on the screen is answered with its own choices.
  const canReply = !off && !it.reopen && !it.held && it.type !== 'signin' && it.type !== 'permission' && (!isAsk(it) || (!it.qid && !it.old))
  const a = it.agent || {}
  // The project, unless the agent is named as it is (a tab named after its folder): said once.
  const project = a.project && String(a.project).trim().toLowerCase() !== String(a.title || '').trim().toLowerCase() ? a.project : null
  const what = whole(it.text) || (it.type === 'review' ? null : it.type === 'failed' ? t('The run failed.') : t('Waiting on you. Open it to answer.'))
  if (sending) return (
    <article ref={ref} className={`ny-item t-${it.type} sending`} aria-label={`${t(ty.label)}: ${a.title}`} aria-busy="true">
      <p className="ny-text said"><Icon name="check" size={12} /> {sending} · {t('Sending…')} <span className="muted">{a.title}</span></p>
    </article>
  )
  return (
    <article ref={ref} className={`ny-item t-${it.type} ${off ? 'off' : ''} ${focused ? 'focus' : ''} ${top ? 'top' : ''}`} aria-label={`${t(ty.label)}: ${a.title}`}>
      <div className="ny-top">
        <StatusDot status={ty.status} size={8} />
        <span className="ny-kind">{it.limit ? t('Usage limit') : it.reopen ? t('Couldn\'t be reopened') : it.held ? t('Message waiting') : t(ty.label)}</span>
        <span className="ny-age" title={it.since ? new Date(it.since).toLocaleString() : ''}>{it.since ? ago(it.since) : ''}</span>
        <span className="ny-grow" />
        <span className={`ny-device ${it.machine ? '' : 'here'}`} title={off ? (it.asOf ? t('{name} is offline. As of {when}.', { name: it.device, when: ago(it.asOf) }) : t('{name} is offline', { name: it.device })) : t('On {name}', { name: it.device })}>
          <Icon name={a.cloud ? 'cloud' : 'laptop'} size={11} />{it.device}{off && <span className="ny-off"> · {t('offline')}</span>}
        </span>
        {pin}
      </div>
      {top && <Why it={it} />}
      {what && <p className={`ny-text ${it.type === 'review' ? 'said' : it.reopen || it.held || h.how === 'pick' ? 'all' : ''}`}>{what}</p>}
      {h.all ? <Whole key={key} text={h.all} className="ny-about" onSeen={() => { setSeen(key); onShown?.(key) }} /> : it.about && <code className="ny-about">{it.about}</code>}
      <div className="ny-meta">
        <b className="ny-agent">{a.chief && <Icon name="helm" size={11} />}{a.title}</b>
        {project && <span>{project}</span>}
        {a.branch && <span className="ny-branch"><Icon name="branch" size={10} />{a.branch}</span>}
        <span className="muted">{a.cloud ? t('{label} cloud', { label: a.cloud }) : a.kindLabel}{a.account ? ` · ${a.account}` : ''}</span>
      </div>
      {problem?.key === key && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem.text}</p>}
      <div className="ny-acts" ref={still.ref}>
        {h.how === 'pick' && it.answers.map((o, i) => (
          <button key={o.n} type="button" className={`btn small ${i === 0 ? 'primary' : ''}`} disabled={busy || (!read && !isNo(o))} {...still.press(() => answer(o))}>{o.title}</button>
        ))}
        {h.how === 'open' && h.cut && <button type="button" className="btn small primary" onClick={() => onOpen(it, 'read')}>{t('Open to Read It All')}</button>}
        {h.no && <button type="button" className="btn small" disabled={busy} {...still.press(() => answer(h.no))}>{h.no.title}</button>}
        {!off && it.reopen && <button type="button" className="btn small primary" disabled={busy} {...still.press(again)}>{busy ? t('Trying…') : t('Try Again')}</button>}
        {!off && isAsk(it) && it.qid && !it.old && !h.cut && !a.cloud && <button type="button" className="ghost-btn" aria-expanded={mode === 'live'} onClick={() => setMode(mode === 'live' ? null : 'live')}><Icon name="list" size={12} /> {it.answers?.length ? t('More answers…') : t('Answer here…')}</button>}
        {canReply && <button type="button" className="ghost-btn" aria-expanded={mode === 'reply'} onClick={() => setMode(mode === 'reply' ? null : 'reply')}><Icon name="chat" size={12} /> {t('Reply')}</button>}
        {!off && !it.machine && it.signIn?.kind === 'agy' && <SignInButton kind="agy" label={t('Sign In')} />}
        {!off && !it.machine && it.signIn && it.signIn.kind !== 'agy' && <button type="button" className="btn small primary" onClick={() => signInTo(it.signIn.kind, it.signIn)}><Icon name="users" size={12} /> {t('Sign In')}</button>}
        {it.pr && <a className="ghost-btn" href={it.pr} target="_blank" rel="noopener noreferrer"><Icon name="external" size={12} /> {t('Pull request')}</a>}
        <span className="ny-grow" />
        {!off && (it.type === 'review' || it.type === 'failed' || quiet) && !it.old && <button type="button" className="ghost-btn" onClick={clear} title={isAsk(it) ? t('Take it off the list until it has something new. The agent still waits, in the sidebar.') : t('Take it off the list until it has something new')}><Icon name="check" size={12} /> {t('Clear')}</button>}
        {!(h.how === 'open' && h.cut) && <button type="button" className="ghost-btn strong" onClick={() => onOpen(it)} disabled={off}><Icon name="open" size={12} /> {t('Open')}</button>}
      </div>
      {mode === 'reply' && (
        <form className="ny-reply" onSubmit={reply}>
          <input autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Reply to {name}…', { name: a.title })} aria-label={t('Reply to {name}', { name: a.title })} disabled={busy} />
          <button type="submit" className="btn small primary" disabled={busy || !text.trim()}><Icon name="send" size={12} /> {t('Send')}</button>
        </form>
      )}
      {mode === 'live' && !off && <LiveQuestion it={it} onDone={(r) => (r ? say(r) : onGone(it, null, true))} />}
    </article>
  )
}

// What another app asks of you through Bridge AI's MCP server (server/outside.js): a change it
// suggests to a whiteboard or a file, to keep or discard, or a message for one of your agents, to
// send or not. Its own words (its summary, the change, the message) are shown as they came, as
// what it wants, never as Bridge AI's. Nothing happens until you press Keep or Send.
function OutsideChange({ it }) {
  const c = it.change || {}
  if (it.kind === 'send') return <pre className="ny-change">{c.message}</pre>
  if (c.diagram != null) {
    return (
      <details className="ny-change-wrap">
        <summary>{c.mode === 'replace' ? t('In place of what\'s on the board: a {format} diagram', { format: c.format }) : t('Beside what\'s on the board: a {format} diagram', { format: c.format })}</summary>
        <pre className="ny-change">{c.diagram}</pre>
      </details>
    )
  }
  if (c.edits) {
    return (
      <ul className="ny-edits">
        {c.edits.map((e, i) => <li key={i}><del>{e.find}</del><ins>{e.replace || t('(taken out)')}</ins></li>)}
        {c.more > 0 && <li className="muted small">{t('and {n} more', { n: c.more })}</li>}
      </ul>
    )
  }
  return (
    <details className="ny-change-wrap">
      <summary>{t('Its whole new text')}</summary>
      <pre className="ny-change">{c.text}{c.cut ? '\n…' : ''}</pre>
    </details>
  )
}
export function OutsideItem({ it, onDone, setNote }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(it.problem || null)
  const app = it.client?.name || t('Another app')
  const send = it.kind === 'send'
  const decide = async (yes) => {
    setBusy(true)
    try {
      const r = await onDevice(null, `/outside/${encodeURIComponent(it.id)}`, { yes })
      onDone(it)
      setNote({ text: r.item?.note || (yes ? (send ? t('Sent') : t('Kept')) : (send ? t('Not sent') : t('Discarded'))) })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  const what = send ? t('{app} asks to send this to {agent}', { app, agent: it.target?.name || t('an agent') })
    : it.target?.type === 'board' ? t('{app} suggests a change to {what}', { app, what: it.target.name })
      : t('{app} suggests a change to {name} in {place}', { app, name: it.target?.name, place: it.target?.where })
  return (
    <article className={`ny-item t-outside ${send ? 'send' : ''}`} aria-label={what}>
      <div className="ny-top">
        <Icon name={send ? 'send' : 'edit'} size={12} />
        <span className="ny-kind">{send ? t('Send to an agent') : t('Suggested change')}</span>
        <span className="ny-age" title={new Date(it.at).toLocaleString()}>{ago(it.at)}</span>
        <span className="ny-grow" />
        <span className="ny-device here" title={t('Through Bridge AI as an MCP Server ({place})', { place: placeIn('mcp') })}><Icon name="link" size={11} />{app}</span>
      </div>
      <p className="ny-text">{what}{send && it.target?.folder ? ` (${it.target.folder})` : ''}.</p>
      {!send && it.summary && <p className="ny-said">“{it.summary}”</p>}
      <OutsideChange it={it} />
      {problem && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem}</p>}
      <div className="ny-acts">
        <button type="button" className="btn small primary" disabled={busy} onClick={() => decide(true)}><Icon name={send ? 'send' : 'check'} size={12} /> {send ? t('Send') : t('Keep')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => decide(false)}>{send ? t('Don\'t send') : t('Discard')}</button>
        {send && <span className="muted small ny-warn">{t('The agent runs commands on this computer.')}</span>}
      </div>
    </article>
  )
}

// A question put to one of your bots (server/frontdesk.js): the answer an agent drafted, to edit,
// then send or discard; or one nothing could answer, its reply empty for you to write (the asker was
// told it's passed on). The question, and what came after it in the thread while it was answered,
// are the askers' words, shown as theirs; nothing goes to Slack until you press Send. With it: the
// files the answer sends back, why an answer that would have gone without asking waits (it quotes a
// file in a public channel), and a change it made: the diff to approve before a draft pull request
// opens, or the pull request opened already. The same draft is in your Slack direct messages when
// you set You in Slack; whichever you answer first, the other is settled.
// A run at its time limit is a card of its own (LimitItem); one stopped there for want of your
// answer is a draft to write, with Continue as well, for a day.
const sizeOf = (n) => (n == null ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`)
// (A Teams channel by its name alone, as Teams shows it: no # before it.)
const whereOf = (it) => (it.place?.kind === 'dm' ? t('in a direct message') : it.place?.name ? (/^teams:/.test(String(it.place.id || it.conv || '')) ? t('in {place}', { place: it.place.name }) : t('in #{channel}', { channel: it.place.name })) : t('in a channel'))
// Where it was asked, by the platform's own name: Discord's and Teams' places and conversations
// carry their platform before them (server/connector.js), Slack's nothing.
const platformOf = (it) => { const m = /^(discord|teams):/.exec(String(it.place?.id || it.conv || '')); return m ? (m[1] === 'teams' ? 'Microsoft Teams' : 'Discord') : 'Slack' }
const timeOf = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
// A request to a bot that changes files, held before it started, is a card of its own (ScreenItem);
// a change to files with a draft shows in it, with Approve and Send or Deny while it waits, and Undo
// once it's made.
export function SlackItem(props) {
  return props.it.kind === 'push' ? <PushItem {...props} /> : props.it.kind === 'share' ? <ShareItem {...props} /> : props.it.state === 'screened' ? <ScreenItem {...props} /> : props.it.limit?.phase === 'asking' ? <LimitItem {...props} /> : <DraftItem {...props} />
}

// The bot a card is from, which opens its session (Bots › Sessions) or, with none, its page; in the
// session's own Thread, just its name.
function BotLink({ it, bot }) {
  const sid = it.session?.id || (typeof it.session === 'string' ? it.session : null) || it.sid || null
  if (it.inSession) return null
  if (!sid && !it.bot?.id) return <span className="ny-device here"><Icon name="chat" size={11} />{bot}</span>
  const open = () => window.dispatchEvent(sid ? new CustomEvent('bridge-open-bots', { detail: { session: sid } }) : new CustomEvent('bridge-open-bot', { detail: { id: it.bot.id } }))
  return <button type="button" className="ny-device here ny-bot-link" onClick={open} title={sid ? t('Open its session') : t('Open {bot}', { bot })}><Icon name="chat" size={11} />{bot}</button>
}

// A bot's session asking to push its work (server/sessionmcp.js request_push): what it would push,
// and Approve (Bridge AI pushes a branch and opens a draft pull request with your gh; never a
// merge) or Deny (it's told). Nothing leaves this computer until you approve.
export function PushItem({ it, onDone, setNote }) {
  const who = it.from?.name || t('Someone')
  const bot = it.bot?.name || t('Your bot')
  const p = it.push || {}
  return (
    <article className="ny-item t-slack t-push yours" aria-label={t('{bot} asks to push its work {where}', { bot, where: whereOf(it) })} data-setting="ny-push">
      <div className="ny-top">
        <Icon name="branch" size={12} />
        <span className="ny-kind">{t('A push to approve')}</span>
        <span className="ny-age" title={new Date(p.at || it.at).toLocaleString()}>{ago(p.at || it.at)}</span>
        <span className="ny-grow" />
        <BotLink it={it} bot={bot} />
      </div>
      <p className="ny-text">{t('{bot} asks to push its work for {name} {where}:', { bot, name: who, where: whereOf(it) })}</p>
      <PushOf it={it} onDone={onDone} setNote={setNote} />
    </article>
  )
}
// A change to approve: its diff in a box that scrolls. onSeen(text): all of it has been on show, as its
// Approve waits for (null: it's only to read).
function Change({ text, onSeen = null }) {
  const about = seenAs(text)
  const all = useShown(about, { onSeen: () => onSeen?.(text), needs: !!onSeen })
  return <><pre {...all.box} className={`ny-change ${all.cls}`} aria-label={t('The diff')}>{all.top}<Exact text={about} />{all.end}</pre>{all.hint}</>
}
// What a push would send, and Approve (by the head it would push: a branch that moved on is shown
// again) or Deny: a card of its own, or part of a draft that waits too.
function PushOf({ it, onDone, setNote }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const [shownAll, setShownAll] = useState(null) // the diff that has all been on show
  const p = it.push || {}
  const bot = it.bot?.name || t('Your bot')
  const go = async (approve) => {
    setBusy(true)
    setProblem(null)
    try {
      const out = await onDevice(null, `/bots/questions/${encodeURIComponent(it.id)}/push`, approve ? { act: 'approve', hash: p.head || p.hash || null } : { act: 'deny' })
      onDone(it)
      setNote({ text: out.already ? t('That isn\'t waiting any more') : approve ? t('Approved: Bridge AI pushes it and opens a draft pull request with your gh.') : t('Denied: nothing is pushed, and {bot} is told.', { bot }) })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  const files = Array.isArray(p.files) ? p.files.map((f) => f.path || f).filter(Boolean) : []
  return (
    <div className="ny-push" data-setting="ny-push-of">
      {p.title && <p className="ny-said">“{p.title}”</p>}
      {p.summary && <p className="muted small ny-from">{p.summary}</p>}
      {p.branch && <p className="muted small ny-from mono"><Icon name="branch" size={11} /> {p.branch}</p>}
      {p.stat ? <p className="muted small ny-from mono">{p.stat}</p> : files.length > 0 && <p className="muted small ny-from mono">{files.slice(0, 6).join(', ')}{files.length > 6 ? ` ${t('and {n} more', { n: files.length - 6 })}` : ''}</p>}
      {p.diff && <Change text={p.diff} onSeen={setShownAll} />}
      <p className="muted small ny-from"><Icon name="info" size={11} /> {t('Approve, and Bridge AI pushes a branch and opens a draft pull request with your gh. It never merges.')}</p>
      {problem && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem}</p>}
      <div className="ny-acts">
        <button type="button" className="btn small primary" disabled={busy || (!!p.diff && shownAll !== p.diff)} onClick={() => go(true)}><Icon name="check" size={12} /> {t('Approve the push')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => go(false)}><Icon name="x" size={12} /> {t('Deny')}</button>
      </div>
    </div>
  )
}

// A bot's session asking to share a file or folder with a Share Link for someone else
// (server/sessionmcp.js share_link, frontdesk.js shareAct): what, from where, for whom and for how
// long, and Approve (the link is made and posted where it was asked) or Deny (they're told).
export function ShareItem({ it, onDone, setNote }) {
  const who = it.from?.name || t('Someone')
  const bot = it.bot?.name || t('Your bot')
  const sh = it.share || {}
  return (
    <article className="ny-item t-slack t-share yours" aria-label={t('{bot} asks to share a link {where}', { bot, where: whereOf(it) })} data-setting="ny-share">
      <div className="ny-top">
        <Icon name="link" size={12} />
        <span className="ny-kind">{t('A link to approve')}</span>
        <span className="ny-age" title={new Date(sh.at || it.at).toLocaleString()}>{ago(sh.at || it.at)}</span>
        <span className="ny-grow" />
        <BotLink it={it} bot={bot} />
      </div>
      <p className="ny-text">{t('{bot} asks to share a link for {name} {where}:', { bot, name: who, where: whereOf(it) })}</p>
      <ShareOf it={it} onDone={onDone} setNote={setNote} />
    </article>
  )
}
function ShareOf({ it, onDone, setNote }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const sh = it.share || {}
  const bot = it.bot?.name || t('Your bot')
  const lasts = sh.lasts === 'hour' ? t('an hour') : sh.lasts === 'week' ? t('a week') : t('a day')
  const go = async (approve) => {
    setBusy(true)
    setProblem(null)
    try {
      const out = await onDevice(null, `/bots/questions/${encodeURIComponent(it.id)}/share`, approve ? { act: 'approve', code: sh.code || null } : { act: 'deny' })
      onDone(it)
      setNote({ text: out.already ? t('That isn\'t waiting any more') : approve ? t('Shared: the link is posted where it was asked.') : t('Denied: nothing is shared, and {bot} is told.', { bot }) })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="ny-push" data-setting="ny-share-of">
      <p className="ny-said">“{sh.title}”</p>
      <p className="muted small ny-from mono"><Icon name={sh.kind === 'folder' ? 'folder' : 'file'} size={11} /> {sh.from}</p>
      <p className="muted small ny-from">{t('For {who}, for {lasts}', { who: sh.whoSaid || '', lasts })}{sh.mode === 'link' ? ` ${t('(with a password, sent to each of them)')}` : ''}</p>
      <p className="muted small ny-from"><Icon name="info" size={11} /> {t('Approve, and Bridge AI makes an end-to-end encrypted link through your relay and posts it where it was asked. Stop it any time in {place}.', { place: placeIn('sharing') })}</p>
      {problem && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem}</p>}
      <div className="ny-acts">
        <button type="button" className="btn small primary" disabled={busy} onClick={() => go(true)}><Icon name="check" size={12} /> {t('Approve the link')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => go(false)}><Icon name="x" size={12} /> {t('Deny')}</button>
      </div>
    </div>
  )
}

// A request held before it started (server/frontdesk.js screenAct): who asked, where and what, why it
// was held, and Allow Once (it goes ahead, under every limit as always) or Deny (they're told).
function ScreenItem({ it, onDone, setNote }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const who = it.from?.name || t('Someone')
  const bot = it.bot?.name || t('Your bot')
  const go = async (allow) => {
    setBusy(true)
    setProblem(null)
    try {
      const out = await onDevice(null, `/bots/questions/${encodeURIComponent(it.id)}/screen`, { allow })
      onDone(it)
      setNote({ text: out.already ? t('That isn\'t waiting any more') : allow ? t('{bot} goes ahead with it, once', { bot }) : t('Denied: {name} is told', { name: who }) })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  return (
    <article className="ny-item t-slack t-screen yours" aria-label={t('{name} asked {bot} {where}, held for you', { name: who, bot, where: whereOf(it) })}>
      <div className="ny-top">
        <Icon name="alert" size={12} />
        <span className="ny-kind">{t('Held before it started')}</span>
        <span className="ny-age" title={new Date(it.at).toLocaleString()}>{ago(it.at)}</span>
        <span className="ny-grow" />
        <BotLink it={it} bot={bot} />
      </div>
      <p className="ny-text">{t('{name} asked {where}:', { name: who, where: whereOf(it) })}</p>
      <p className="ny-said">“{it.text}”</p>
      {(it.more || []).map((m, i) => <p key={i} className="ny-said ny-more"><span className="muted small">{t('Then {name}:', { name: m.from?.name || t('Someone') })}</span> “{m.text}”</p>)}
      <p className="muted small ny-from"><Icon name="info" size={11} /> {t('It wasn\'t started, as {why}. Allow it once to let it go ahead: every limit still holds, and a change still shows you its diff.', { why: it.screen?.why || t('it looks odd') })}</p>
      {problem && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem}</p>}
      <div className="ny-acts">
        <button type="button" className="btn small" disabled={busy} onClick={() => go(true)}><Icon name="play" size={12} /> {t('Allow Once')}</button>
        <button type="button" className="btn small primary" disabled={busy} onClick={() => go(false)}><Icon name="x" size={12} /> {t('Deny')}</button>
      </div>
    </article>
  )
}

// A change to files with a draft: what it changes, who asked, why it waits for you whoever asks, and
// its diff; made already, Undo.
// (whole: the whole diff, fetched when the record's is its start: a change waiting is approved only
// once all of it is shown.)
function WriteOf({ it, onUndo, busy, whole = null, onMore = null, onSeen = null }) {
  const w = it.write
  if (!w) return null
  const files = (w.files || []).map((f) => `${f.path}${f.op === 'add' ? ` (${t('new')})` : f.op === 'remove' ? ` (${t('deleted')})` : f.op === 'move' ? ` (${t('moved from {from}', { from: f.from })})` : ''}`)
  const line = w.state === 'waiting' ? t('It changed {files} in its copy. Approve it, and Bridge AI makes the change, then sends the reply.', { files: files.join(', ') })
    : w.state === 'applied' ? t('It changed {files}, without asking you.', { files: files.join(', ') })
      : w.state === 'refused' ? (w.guard ? t('The folder guard didn\'t run, so nothing was changed: {why}', { why: guardWhy(w.guard) }) : t('Its change was refused, so nothing was changed.'))
        : w.state === 'undone' ? t('Its change was undone.') : w.state === 'failed' ? t('Its change couldn\'t be made: {why}', { why: w.error || '' }) : null
  return (
    <div className="ny-write" data-setting="ny-write">
      {line && <p className="muted small ny-from"><Icon name="file" size={11} /> {line}</p>}
      {(w.held || []).map((h) => <p key={h.why} className="muted small ny-from ny-held"><Icon name="alert" size={11} /> {t('It waits for you whoever asks: {why}', { why: h.said })}</p>)}
      {(w.refused || []).slice(0, 5).map((r, i) => <p key={i} className="muted small ny-from ny-held"><Icon name="alert" size={11} /> {r.file}: {r.said}</p>)}
      {w.diff && <Change text={whole ?? w.diff} onSeen={onSeen} />}
      {w.diffCut && whole == null && onMore && <div className="ny-acts"><button type="button" className="btn small" onClick={onMore}><Icon name="file" size={12} /> {t('Show the whole diff')}</button></div>}
      {w.state === 'applied' && onUndo && <div className="ny-acts"><button type="button" className="btn small" disabled={busy} onClick={onUndo}><Icon name="undo" size={12} /> {t('Undo the change')}</button></div>}
    </div>
  )
}

// Continue or Stop, for a run at its time limit (server/frontdesk.js limitAct): on the computer it
// runs on, or from the phone through it. { item, said, already } back.
function useLimitAct(it, onDone, setNote) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const go = async (act, minutes = null) => {
    setBusy(true)
    setProblem(null)
    try {
      const out = await onDevice(null, `/bots/questions/${encodeURIComponent(it.id)}/limit`, { act, ...(minutes ? { minutes } : {}) })
      onDone(it)
      const bot = it.bot?.name || t('Your bot')
      const who = it.from?.name || t('Someone')
      setNote({ text: out.already ? t('That isn\'t waiting any more') : act === 'stop' ? t('Stopped: {name} is told it\'s passed on to you', { name: who }) : t('{bot} carries on for {n} more minutes', { bot, n: out.given ?? minutes }) })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  return { busy, problem, go }
}

// A run at its time limit, going on while you decide: how long it has run and what it's doing, the
// question, until when it goes on, and Continue (10 or 30 more minutes, fewer near its Longest Run)
// or Stop. Also in your direct messages on the platform it was asked on; whichever you answer first,
// the other is settled.
function LimitItem({ it, onDone, setNote }) {
  const { busy, problem, go } = useLimitAct(it, onDone, setNote)
  const l = it.limit
  const who = it.from?.name || t('Someone')
  const bot = it.bot?.name || t('Your bot')
  const ran = l.ran === 1 ? t('1 minute') : t('{n} minutes', { n: l.ran })
  return (
    <article className="ny-item t-slack t-limit yours" aria-label={t('{bot}\'s answer to {name} {where} has run {ran}', { bot, name: who, where: whereOf(it), ran })}>
      <div className="ny-top">
        <Icon name="clock" size={12} />
        <span className="ny-kind">{t('At its time limit')}</span>
        <span className="ny-age" title={new Date(l.at).toLocaleString()}>{ago(l.at)}</span>
        <span className="ny-grow" />
        <BotLink it={it} bot={bot} />
      </div>
      <p className="ny-text">{t('{bot}\'s answer to {name} {where} has run {ran}: {doing}.', { bot, name: who, where: whereOf(it), ran, doing: l.doing || t('still working') })}</p>
      <p className="ny-said">“{it.text}”</p>
      <p className="muted small ny-from"><Icon name="clock" size={11} /> {t('With no answer from you it carries on, up to its Longest Run of {longest} minutes.', { longest: l.longest || 240 })}</p>
      {l.left < 30 && <p className="muted small ny-from">{t('At most {n} more minutes: its Longest Run is {longest} minutes.', { n: l.left, longest: l.longest })}</p>}
      {problem && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem}</p>}
      <div className="ny-acts">
        {(l.choices || []).map((n, i) => <button key={n} type="button" className={`btn small ${i === 0 ? 'primary' : ''}`} disabled={busy} onClick={() => go('continue', n)}><Icon name="play" size={12} /> {t('Continue {n} more minutes', { n })}</button>)}
        {!(l.choices || []).length && <button type="button" className="btn small primary" disabled={busy} onClick={() => go('continue')}><Icon name="play" size={12} /> {t('Carry on')}</button>}
        <button type="button" className="btn small" disabled={busy} onClick={() => go('stop')}><Icon name="stop" size={12} /> {t('Stop')}</button>
      </div>
    </article>
  )
}

function DraftItem({ it, onDone, setNote }) {
  const [text, setText] = useState(it.draft || '')
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(it.problem || null)
  const limit = useLimitAct(it, onDone, setNote)
  const who = it.from?.name || t('Someone')
  const where = whereOf(it)
  const r = it.route
  const bot = it.bot?.name || t('Your bot')
  const change = it.change || null
  const approve = change?.mode === 'suggest' && !change.pr?.url
  // (A change to files waiting on you: Send approves that change, named by its hash, and Discard denies
  // it. One whose diff here is cut short has the whole of it fetched, and is approved only once it's
  // shown.)
  const writes = it.write?.state === 'waiting'
  const [whole, setWhole] = useState(null)
  const more = () => onDevice(null, `/bots/${encodeURIComponent(it.bot?.id || '')}/writes/${encodeURIComponent(it.write.id)}`).then((r) => setWhole(r.write?.diff ?? ''), (e) => setProblem(e.message))
  useEffect(() => { if (writes && it.write.diffCut && whole == null) more() }, [writes, it.write?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // (The same for a pull request's change, whose diff here may be only its start.)
  const [prDiff, setPrDiff] = useState(null)
  const [prCut, setPrCut] = useState(false) // longer than Bridge AI keeps: never all of it, so not approved here
  useEffect(() => {
    if (approve && change.diffCut && prDiff == null) onDevice(null, `/bots/questions/${encodeURIComponent(it.id)}/change`).then((r) => { setPrDiff(r.diff || ''); setPrCut(!!r.cut) }, (e) => setProblem(e.message))
  }, [approve, it.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const diff = prDiff ?? change?.diff
  // (Approved only once all of what it changes has been on show, the change and the pull request both.)
  const [shownAll, setShownAll] = useState(null)
  const [writeShown, setWriteShown] = useState(null)
  const unseen = (writes && ((it.write.diffCut && whole == null) || (!!it.write.diff && writeShown !== (whole ?? it.write.diff)))) || (approve && (prCut || (change.diffCut && prDiff == null) || (!!diff && shownAll !== diff)))
  const from = it.needsOwner ? t('Nothing could answer it: {why}. {name} was told it\'s passed on to you.', { why: it.why || '', name: who })
    : r?.to === 'agent' ? t('Answered by a read-only copy of {agent}\'s conversation.', { agent: r.name })
      : r?.to === 'throwaway' ? t('{bot} answered from what it knows: it reads no folders.', { bot })
        : it.sources?.length ? t('{bot} answered from {files}.', { bot, files: it.sources.slice(0, 4).join(', ') }) : t('{bot} answered from the folders it reads.', { bot })
  const decide = async (send) => {
    setBusy(true)
    setProblem(null)
    try {
      const out = await onDevice(null, `/bots/questions/${encodeURIComponent(it.id)}`, { send, text, ...(writes ? { write: { id: it.write.id, hash: it.write.hash } } : {}) })
      if (out.item?.state === 'draft') { setProblem(out.item.problem || null); return }
      onDone(it)
      setNote({ text: writes ? (send ? t('Approved: the change is made, and the reply is on its way to {name}', { name: who }) : t('Denied: nothing was changed, and {name} is told', { name: who })) : !send ? t('Discarded: nothing sent') : out.item?.state === 'sent' ? t('Sent to {name} in {platform}', { name: who, platform: platformOf(it) }) : t('Sending to {platform}: {why}', { platform: platformOf(it), why: out.item?.problem || t('in a moment') }) })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  const undo = async () => {
    setBusy(true)
    setProblem(null)
    try {
      await onDevice(null, `/bots/${encodeURIComponent(it.bot?.id || '')}/writes/${encodeURIComponent(it.write.id)}/undo`, {})
      setNote({ text: t('Undone: the files are back as they were.') })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  return (
    <article className={`ny-item t-slack ${it.needsOwner ? 'yours' : ''}`} aria-label={t('{name} asked {where}', { name: who, where })}>
      <div className="ny-top">
        <Icon name="chat" size={12} />
        <span className="ny-kind">{it.needsOwner ? t('Needs your reply') : writes ? t('A change to approve') : t('Answer to check')}</span>
        <span className="ny-age" title={new Date(it.at).toLocaleString()}>{ago(it.at)}</span>
        <span className="ny-grow" />
        <BotLink it={it} bot={bot} />
      </div>
      <p className="ny-text">{t('{name} asked {where}', { name: who, where })}{it.late ? ` ${t('(while Bridge AI was away)')}` : ''}:</p>
      <p className="ny-said">“{it.text}”</p>
      {(it.more || []).map((m, i) => <p key={i} className="ny-said ny-more"><span className="muted small">{t('Then {name}:', { name: m.from?.name || t('Someone') })}</span> “{m.text}”</p>)}
      <p className="muted small ny-from">{from}</p>
      {it.warn && <p className="muted small ny-from"><Icon name="info" size={11} /> {it.warn}</p>}
      {it.files?.length > 0 && <p className="muted small ny-from"><Icon name="paperclip" size={11} /> {t('With {files}', { files: it.files.map((f) => `${f.name}${f.size != null ? ` (${sizeOf(f.size)})` : ''}`).join(', ') })}</p>}
      {it.files?.some((f) => f.from && f.kept) && (
        <div className="ny-attached" data-setting="ny-attached">
          <p className="muted small">{t('From its folders, to look at before it goes:')}</p>
          <ul className="bf-list">{it.files.filter((f) => f.from && f.kept).map((f) => <FileRow key={f.kept} bot={it.bot?.id} f={{ name: f.name, size: f.size, path: f.kept, from: f.from }} send={false} />)}</ul>
        </div>
      )}
      {change && (
        <>
          <p className="muted small ny-from"><Icon name="branch" size={11} /> {change.pr?.url ? t('A draft pull request opened on {branch}:', { branch: change.branch || '' }) : approve ? t('It made a change on {branch}: approve the diff, and a draft pull request opens.', { branch: change.branch || '' }) : t('It made a change on {branch}.', { branch: change.branch || '' })}{change.pr?.url && <> <a href={change.pr.url} target="_blank" rel="noreferrer">{change.pr.url}</a></>}</p>
          {change.stat && <p className="muted small ny-from mono">{change.stat}</p>}
          {diff && <Change text={diff} onSeen={approve && !prCut ? setShownAll : null} />}
          {approve && prCut && <p className="muted small ny-from"><Icon name="info" size={11} /> {t('This change is too long to show all of it, so it can\'t be approved here. Ask {bot} for it in smaller parts.', { bot })}</p>}
        </>
      )}
      <WriteOf it={it} onUndo={undo} busy={busy} whole={whole} onMore={more} onSeen={writes ? setWriteShown : null} />
      {it.push?.state === 'waiting' && <PushOf it={it} onDone={onDone} setNote={setNote} />}
      {it.share?.state === 'waiting' && <ShareOf it={it} onDone={onDone} setNote={setNote} />}
      {it.ownerAsked && <p className="muted small ny-from"><Icon name="chat" size={11} /> {t('Also in your {platform} direct messages: answer it there or here.', { platform: platformOf(it) })}</p>}
      <textarea className="ny-draft" value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(8, Math.max(3, text.split('\n').length + 1))} placeholder={t('Write the reply…')} aria-label={t('Reply to {name}', { name: who })} disabled={busy || limit.busy} />
      {(problem || limit.problem) && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem || limit.problem}</p>}
      <div className="ny-acts">
        <button type="button" className="btn small primary" disabled={busy || limit.busy || !text.trim() || unseen} onClick={() => decide(true)}><Icon name={approve ? 'branch' : writes ? 'check' : 'send'} size={12} /> {busy ? t('Sending…') : approve ? t('Approve and open a pull request') : writes ? t('Approve and Send') : t('Send')}</button>
        <button type="button" className="btn small" disabled={busy || limit.busy} onClick={() => decide(false)}>{writes ? t('Deny') : t('Discard')}</button>
      </div>
      {it.limit?.phase === 'stopped' && (
        <div className="ny-limit">
          <p className="muted small ny-from"><Icon name="clock" size={11} /> {(it.limit.how === 'session' ? t('Or let it carry on: Continue picks it up where it stopped, until {time} tomorrow.', { time: timeOf(it.limit.until) })
            : it.limit.how === 'messages' ? t('Or let it carry on: Continue starts it again with what it had so far, until {time} tomorrow.', { time: timeOf(it.limit.until) })
              : t('Or let it carry on: Continue starts it again from the question (what it did couldn\'t be kept), until {time} tomorrow.', { time: timeOf(it.limit.until) }))}</p>
          <div className="ny-acts">
            {(it.limit.choices || []).map((n) => <button key={n} type="button" className="btn small" disabled={busy || limit.busy} onClick={() => limit.go('continue', n)}><Icon name="play" size={12} /> {t('Continue {n} more minutes', { n })}</button>)}
          </div>
        </div>
      )}
    </article>
  )
}

// A phone or computer paired once Remote Access had a guardrail, waiting to be let in here (Which
// Devices May Connect, server/remote.js): until then it can't use this computer at all. Allow lets
// it in; Keep Out leaves it out, and not New any more (Settings › Remote Access changes either).
// Only in this computer's own window, where it's changed.
// A bot that stopped reading one of its folders, which leads somewhere else now than when it was
// picked (a link changed): Keep reading it where it leads now, or Stop reading it.
export function FolderItem({ it, onDone, setNote }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const bot = it.bot?.name || t('Your bot')
  const decide = async (keep) => {
    setBusy(true)
    setProblem(null)
    try {
      await onDevice(null, `/bots/${encodeURIComponent(it.bot.id)}/settings`, keep ? { keepFolder: it.folder, keepAt: it.leadsTo } : { stopFolder: it.folder })
      onDone(it)
      setNote({ text: keep ? t('{bot} reads {folder} again, where it leads now', { bot, folder: it.folder }) : t('{bot} doesn\'t read {folder} any more', { bot, folder: it.folder }) })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  return (
    <article className="ny-item t-folder" data-folder={it.folder} aria-label={t('{bot} stopped reading {folder}', { bot, folder: it.folder })}>
      <div className="ny-top">
        <Icon name="folder" size={12} />
        <span className="ny-kind">{t('Folder not read')}</span>
        {it.since && <span className="ny-age" title={new Date(it.since).toLocaleString()}>{ago(it.since)}</span>}
        <span className="ny-grow" />
        <BotLink it={it} bot={bot} />
      </div>
      <p className="ny-text">{it.was
        ? t('{bot} stopped reading {folder}: it leads to {now} now, not {was} as when you picked it. It reads it again only if you say so.', { bot, folder: it.folder, now: it.leadsTo, was: it.was })
        : t('{bot} stopped reading {folder}: it leads to {now}, not where its name says. It reads it only if you say so.', { bot, folder: it.folder, now: it.leadsTo })}</p>
      {problem && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem}</p>}
      <div className="ny-acts">
        <button type="button" className="btn small primary" disabled={busy} onClick={() => decide(true)}><Icon name="check" size={12} /> {t('Keep reading it')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => decide(false)}>{t('Stop reading it')}</button>
      </div>
    </article>
  )
}

// Post-Quantum Check found an area of this computer isn't quantum-secure any more, after a macOS or
// SSH update (server/tools/pqlocal.js): Open (This Computer, where it can be fixed again or undone)
// or Put Away.
const PQ_AREA = { ssh: tx('SSH'), curl: tx('Terminal\'s curl'), git: tx('Git over HTTPS'), sshd: tx('This computer\'s SSH server'), apple: tx('Safari and Apple\'s apps'), browsers: tx('A browser') }
export function SecurityItem({ it, onDone, setNote, onClose }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const areas = (it.areas || []).map((a) => t(PQ_AREA[a] || a))
  const after = it.after === 'ssh' ? t('after SSH\'s update') : it.after === 'macos' ? (it.was && it.now ? t('after the macOS update ({was} to {now})', { was: it.was, now: it.now }) : t('after the macOS update')) : t('after the system\'s update')
  const list = areas.length < 2 ? areas.join('') : `${areas.slice(0, -1).join(', ')} ${t('and')} ${areas.at(-1)}`
  const put = async () => {
    setBusy(true)
    setProblem(null)
    try { await onDevice(null, '/tools/pq-local/dismiss', {}); onDone(it); setNote({ text: t('Put away. Post-Quantum Check says it again after the next update.') }) } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  return (
    <article className="ny-item t-security" data-security={it.id} aria-label={t('Post-Quantum Check')}>
      <div className="ny-top">
        <Icon name="shield" size={12} />
        <span className="ny-kind">{t('Post-Quantum Check')}</span>
        {it.at && <span className="ny-age" title={new Date(it.at).toLocaleString()}>{ago(it.at)}</span>}
      </div>
      <p className="ny-text">{areas.length === 1 ? t('{area} starts with classical key exchange again, {after}.', { area: list, after }) : t('{areas} start with classical key exchange again, {after}.', { areas: list, after })}
        {it.fixed?.length > 0 && ` ${t('Fix It again, or Undo, in Post-Quantum Check.')}`}</p>
      {problem && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem}</p>}
      <div className="ny-acts">
        <button type="button" className="btn small primary" onClick={() => { onClose?.(); openTool('pq-check', [], 'page', { tab: 'here' }) }}><Icon name="shield" size={12} /> {t('Open Post-Quantum Check')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={put}>{t('Put Away')}</button>
      </div>
    </article>
  )
}

export function LetInItem({ it, onDone, setNote }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(null)
  const kind = it.kind === 'computer' ? t('computer') : t('phone')
  const decide = async (allowed) => {
    setBusy(true)
    setProblem(null)
    try {
      await onDevice(null, '/remote/devices', { id: it.id, allowed })
      onDone(it)
      setNote({ text: allowed ? t('{name} may use this computer now', { name: it.name }) : t('{name} stays out. {place} lets it in later.', { place: placeIn('remote-devices'), name: it.name }) })
    } catch (e) { setProblem(e.message) } finally { setBusy(false) }
  }
  return (
    <article className="ny-item t-letin" aria-label={t('{name} waits to be let in', { name: it.name })}>
      <div className="ny-top">
        <Icon name={it.kind === 'computer' ? 'laptop' : 'phone'} size={12} />
        <span className="ny-kind">{t('New device')}</span>
        {it.paired && <span className="ny-age" title={new Date(it.paired).toLocaleString()}>{ago(it.paired)}</span>}
        <span className="ny-grow" />
        <span className="ny-device here" title={placeIn('remote-devices')}><Icon name="lock" size={11} />{t('Remote Access')}</span>
      </div>
      <p className="ny-text">{it.through
        ? t('{name} ({kind}) comes through {computer} and waits to be let in here. Until you allow it, it can\'t use this computer at all.', { name: it.name, kind, computer: it.through })
        : t('{name} ({kind}) is paired with this computer and waits to be let in. Until you allow it, it can\'t use this computer at all.', { name: it.name, kind })}</p>
      {it.tried && <p className="muted small ny-from">{t('Last tried to connect: {when}.', { when: ago(it.tried) })}</p>}
      {problem && <p className="ny-problem" role="alert"><Icon name="alert" size={12} />{problem}</p>}
      <div className="ny-acts">
        <button type="button" className="btn small primary" disabled={busy} onClick={() => decide(true)}><Icon name="check" size={12} /> {t('Allow')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={() => decide(false)}>{t('Keep Out')}</button>
      </div>
    </article>
  )
}

// The inbox itself: a panel under the chip on a computer; on a phone, its Needs You tab (inline: the
// tab's body, App.jsx), or the whole screen.
// focus: { paneId, machine } to show first (from a notification).
// failed, heard: how many looks have failed since the last that came, and when that was (useNeedsYou).
export function NeedsYouPanel({ data, refresh, failed = 0, heard = 0, phone: small = false, focus = null, onClose, onOpen, inline = false }) {
  const phone = small || inline
  const [by, setBy] = useState(() => { try { return localStorage.getItem('cc-needs-sort') || 'urgent' } catch { return 'urgent' } })
  const [device, setDevice] = useState('all')
  const [gone, setGone] = useState({}) // item id -> when it was answered here (hidden until the list catches up)
  const [note, setNote] = useState(null) // { id, text } or { text }
  const [sure, setSure] = useState(null) // Yes to all, asked once more: the ones it asked about
  const [busy, setBusy] = useState(false)
  const [quietOpen, setQuietOpen] = useState(false) // what has gone quiet, unfolded
  const [read, setRead] = useState(() => new Set()) // the ones whose whole has been on show here (askKey)
  const box = useRef(null)
  useEffect(() => {
    if (inline) return undefined
    const key = (e) => { if (e.key === 'Escape') onClose() }
    const down = (e) => { if (!phone && box.current && !box.current.contains(e.target) && !e.target.closest?.('.needs-chip')) onClose() }
    document.addEventListener('keydown', key)
    document.addEventListener('mousedown', down)
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', down) }
  }, [onClose, phone, inline])
  useEffect(() => { if (!note) return; const id = setTimeout(() => setNote(null), 6000); return () => clearTimeout(id) }, [note])
  const pickSort = (v) => { setBy(v); try { localStorage.setItem('cc-needs-sort', v) } catch { /* no storage */ } }
  // An item by its device and its id: each device numbers its own panes, so two can have the same.
  const uid = (i) => `${i.machine || 'here'}|${i.id}`
  const all = (data?.items || []).filter((i) => !gone[askedKey(i)])
  const asked = Object.fromEntries(ASKS.map((k) => [k, (data?.[k] || []).filter((x) => !gone[`${ASK_KEY[k]}|${x.id}`])]))
  const counted = countOf(data && { ...data, ...asked, items: all })
  const devices = (data?.devices || []).filter((d) => counted.by[d.id || HERE] || all.some((i) => (i.machine || null) === d.id))
  const picked = device === 'all' || devices.some((d) => (d.id || HERE) === device) ? device : 'all'
  // What needs you now (ranked, or newest first) and what has gone quiet, folded at the end; the
  // first few of what waits on you said with why.
  const { now: live, quiet } = split(picked === 'all' ? all : all.filter((i) => (i.machine || HERE) === picked), { keep: (i) => counted.items.includes(i) })
  const items = by === 'newest' ? [...live].sort((x, y) => since(y) - since(x)) : [...live.filter((i) => groupOf(i) === 'ask'), ...live.filter((i) => groupOf(i) === 'review').sort((x, y) => since(y) - since(x))]
  const top = new Set(live.filter((i) => groupOf(i) === 'ask').slice(0, TOP).map(uid))
  // Answered: off the list here at once, and the device it's on asked again as it moves on.
  const onGone = (it, said, soft = false) => {
    const back = () => setGone((g) => { const n = { ...g }; delete n[askedKey(it)]; return n })
    if (soft === 'back') back() // (Undo)
    else if (soft !== true) setGone((g) => ({ ...g, [askedKey(it)]: Date.now() }))
    if (said) setNote({ text: `${said} · ${it.agent?.title || ''}` })
    // (Moved on: asked again at once, and back only if it's still asked after all.)
    if (soft === 'moved') { lookAgain(refresh, it.machine).then(back); return }
    const q = askAt(it.machine)
    for (const ms of [0, 1500, 4000]) setTimeout(() => refresh(q), ms)
  }
  // Yes to every permission asked here and now, each by its own question, once all of each has been on
  // show here; not one that has gone quiet, which you'd want to look at again first, nor one whose Yes
  // does more than say yes ("Yes, and auto-accept edits"), nor a cloud agent's, answered on its own card.
  // Only the ones it asked about: another that comes up meanwhile, or one that has moved on, and it
  // asks again.
  const yesable = items.filter((i) => i.type === 'permission' && howTo(i).all && !i.agent?.cloud && /^(?:yes|approve|allow)$/i.test(i.answers[0].title))
  const unread = yesable.filter((i) => !read.has(askKey(i))).length
  const listOf = (l) => l.map(askKey).sort().join('\n')
  const moved = !!sure && listOf(sure) !== listOf(yesable)
  const askAgain = () => { setSure(null); setNote({ text: t('What asks for permission has changed. Look again, then answer.') }) }
  useEffect(() => { if (moved) askAgain() }, [moved]) // eslint-disable-line react-hooks/exhaustive-deps
  const yesAll = async () => {
    if (moved) return askAgain()
    setBusy(true)
    setSure(null)
    let done = 0
    let missed = 0
    for (const it of sure) {
      const o = it.answers[0]
      try {
        const r = await answerIt(it, o)
        if (r.ok) { done++; setGone((g) => ({ ...g, [askedKey(it)]: Date.now() })) } else missed++
      } catch { missed++ }
    }
    setBusy(false)
    setNote({ text: missed ? t('Answered {n}; {m} had moved on or didn\'t take.', { n: done, m: missed }) : t('Answered all {n}', { n: done }) })
    refresh('')
  }
  const focused = focus?.paneId ? all.find((i) => i.paneId === focus.paneId && (i.machine || null) === (focus.machine || null)) : null
  const focusId = focused ? uid(focused) : null
  // (What's asked of you besides the items is of the computer this page comes from.)
  const here = picked === 'all' || picked === HERE
  const { outside, slack, letIn, folders, security } = here ? asked : Object.fromEntries(ASKS.map((k) => [k, []]))
  // What needs you on the devices shown, as every count has it, and how much of it only Home lists.
  const waiting = picked === 'all' ? counted.total : counted.by[picked] || 0
  const onHome = Object.entries(data?.onHome || {}).reduce((n, [place, x]) => n + (picked === 'all' || picked === place ? x : 0), 0)
  const lost = data ? failed >= LOST : failed > 0
  const list = (rows) => rows.map((it) => <NeedsItem key={uid(it)} it={it} focused={uid(it) === focusId} top={top.has(uid(it))} onOpen={onOpen} onGone={onGone} setNote={setNote} onShown={(k) => setRead((s) => new Set(s).add(k))} />)
  // Clear all that have gone quiet, each on its own device: off the list at once, and back with a
  // note for any its device couldn't clear.
  const clearQuiet = async (list) => {
    setGone((g) => ({ ...g, ...Object.fromEntries(list.map((i) => [askedKey(i), Date.now()])) }))
    const missed = [], keys = []
    await Promise.all(list.map((i) => onDevice(i.machine, '/needs-you/clear', { id: i.id }).then((r) => { if (r?.undo) keys.push([i, r.undo, (path, body) => onDevice(i.machine, path, body)]) }, () => missed.push(i))))
    if (missed.length) setGone((g) => { const n = { ...g }; for (const i of missed) delete n[askedKey(i)]; return n })
    const text = missed.length ? t("Cleared {n}; {m} couldn't be cleared from here. Open them instead.", { n: list.length - missed.length, m: missed.length }) : t('Cleared {n}', { n: list.length })
    if (!keys.length) setNote({ text })
    else {
      undoableAll(keys, { text, back: keys.length === 1 ? t('{n} is back.', { n: 1 }) : t('{n} are back.', { n: keys.length }), changed: (done) => {
        setGone((g) => { const n = { ...g }; for (const i of done) delete n[askedKey(i)]; return n })
        refresh('')
      } })
    }
    refresh('')
  }
  const quietFold = <QuietFold items={quiet} open={quietOpen} setOpen={setQuietOpen} uid={uid} multi={devices.length > 1} focus={focusId && quiet.some((i) => uid(i) === focusId) ? focusId : null} onClearAll={clearQuiet}
    card={(it) => <NeedsItem it={it} focused={uid(it) === focusId} quiet onOpen={onOpen} onGone={onGone} setNote={setNote} />} />
  return (
    <div className={`ny-panel${phone ? ' phone' : ''}${inline ? ' in-tab' : ''}`} ref={box} role={inline ? undefined : 'dialog'} aria-label={inline ? undefined : t('Needs You')}>
      <header className="ny-head">
        {phone && !inline && <button type="button" className="win-btn" onClick={onClose} aria-label={t('Back')}><Icon name="back" size={18} /></button>}
        <h2>{t('Needs You')}{waiting > 0 && <span className="ny-count">{waiting}</span>}{picked !== 'all' && <small className="ny-on">{t('on {name}', { name: devices.find((d) => (d.id || HERE) === picked)?.name })}</small>}</h2>
        <span className="ny-grow" />
        <div className="ny-sort" role="radiogroup" aria-label={t('Order')}>
          <button type="button" role="radio" aria-checked={by === 'urgent'} className={`fchip ${by === 'urgent' ? 'on' : ''}`} onClick={() => pickSort('urgent')}>{t('Most urgent')}</button>
          <button type="button" role="radio" aria-checked={by === 'newest'} className={`fchip ${by === 'newest' ? 'on' : ''}`} onClick={() => pickSort('newest')}>{t('Newest')}</button>
        </div>
        {!phone && <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')}><Icon name="x" size={14} /></button>}
      </header>
      {devices.length > 1 && (
        <div className="ny-devices chips" role="tablist" aria-label={t('Devices')}>
          <button type="button" role="tab" aria-selected={picked === 'all'} className={`fchip ${picked === 'all' ? 'on' : ''}`} onClick={() => setDevice('all')}>{t('All')}{counted.total > 0 && <span className="fcount">{counted.total}</span>}</button>
          {devices.map((d) => {
            const id = d.id || HERE
            return <button key={id} type="button" role="tab" aria-selected={picked === id} className={`fchip ${picked === id ? 'on' : ''}`} onClick={() => setDevice(picked === id ? 'all' : id)} title={d.online ? undefined : t('{name} is offline: this is what it last said', { name: d.name })}><span className={`mc-dot ${d.online ? 'on' : ''}`} />{d.name}{counted.by[id] > 0 && <span className="fcount">{counted.by[id]}</span>}</button>
          })}
        </div>
      )}
      {yesable.length > 1 && (
        <div className="ny-batch">
          {sure
            ? <><span>{unread ? t('Scroll to the end of each to answer Yes: {n} not on show yet.', { n: unread }) : t('Answer Yes to these {n}? Each goes ahead with what it asked.', { n: sure.length })}</span><button type="button" className="btn small primary" disabled={busy || unread > 0} onClick={yesAll}>{t('Yes to all')}</button><button type="button" className="ghost-btn" onClick={() => setSure(null)}>{t('Cancel')}</button></>
            : <><span className="muted">{t('{n} ask for permission', { n: yesable.length })}</span><button type="button" className="btn small" disabled={busy} onClick={() => setSure(yesable)}>{busy ? t('Answering…') : t('Yes to all {n}…', { n: yesable.length })}</button></>}
        </div>
      )}
      {note && <p className="ny-note" role="status">{note.text}</p>}
      <div className="ny-list">
        {!data && !failed && <div className="skeleton-rows pad"><div /><div /></div>}
        {lost && <p className="ny-lost" role="alert"><Icon name="alert" size={13} /><span>{data ? t("Couldn't check again. This is from {time}.", { time: new Date(heard).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }) : t("Couldn't check what needs you")}</span><button type="button" className="btn small" onClick={() => refresh('')}>{t('Try Again')}</button></p>}
        {letIn.length > 0 && (
          <section className="ny-group" aria-label={t('Waiting to Be Let In')}>
            <h3>{t('Waiting to Be Let In')}<span className="fcount">{letIn.length}</span></h3>
            {letIn.map((x) => <LetInItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setGone((g) => ({ ...g, [`letin|${o.id}`]: Date.now() })); for (const ms of [0, 1500]) setTimeout(() => refresh(''), ms) }} />)}
          </section>
        )}
        {security.length > 0 && (
          <section className="ny-group" aria-label={t('Security')}>
            <h3>{t('Security')}<span className="fcount">{security.length}</span></h3>
            {security.map((x) => <SecurityItem key={x.id} it={x} setNote={setNote} onClose={onClose} onDone={(o) => { setGone((g) => ({ ...g, [`security|${o.id}`]: Date.now() })); for (const ms of [0, 1500]) setTimeout(() => refresh(''), ms) }} />)}
          </section>
        )}
        {folders.length > 0 && (
          <section className="ny-group" aria-label={t('Folders Not Read')}>
            <h3>{t('Folders Not Read')}<span className="fcount">{folders.length}</span></h3>
            {folders.map((x) => <FolderItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setGone((g) => ({ ...g, [`folder|${o.id}`]: Date.now() })); for (const ms of [0, 1500]) setTimeout(() => refresh(''), ms) }} />)}
          </section>
        )}
        {slack.length > 0 && (
          <section className="ny-group" aria-label={t('From Slack')}>
            <h3>{t('From Slack')}<span className="fcount">{slack.length}</span></h3>
            {slack.map((x) => <SlackItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setGone((g) => ({ ...g, [`slack|${o.id}`]: Date.now() })); for (const ms of [0, 1500]) setTimeout(() => refresh(''), ms) }} />)}
          </section>
        )}
        {outside.length > 0 && (
          <section className="ny-group" aria-label={t('From other apps')}>
            <h3>{t('From other apps')}<span className="fcount">{outside.length}</span></h3>
            {outside.map((x) => <OutsideItem key={x.id} it={x} setNote={setNote} onDone={(o) => { setGone((g) => ({ ...g, [`outside|${o.id}`]: Date.now() })); for (const ms of [0, 1500]) setTimeout(() => refresh(''), ms) }} />)}
          </section>
        )}
        {data && !lost && !items.length && !onHome && !outside.length && !slack.length && !letIn.length && !folders.length && !security.length && (
          <NextStep className="ny-empty" icon="check" color="green" title={t('Nothing needs you right now.')}
            actions={!quiet.length && <button type="button" className="btn small" onClick={() => { onClose?.(); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:new' } })) }}><Icon name="edit" size={12} /> {t('Start an agent')}</button>}>
            {quiet.length ? t('Only what has been quiet for a while, folded below.') : t('Questions, permissions, failed runs and finished work from all your devices show here.')}
          </NextStep>
        )}
        {by === 'urgent'
          ? GROUPS.map(([g, label]) => {
            const rows = items.filter((i) => groupOf(i) === g)
            return rows.length > 0 && (
              <section key={g} className="ny-group" aria-label={t(label)}>
                <h3>{t(label)}<span className="fcount">{rows.length}</span></h3>
                {list(rows)}
              </section>
            )
          })
          : list(items)}
        {onHome > 0 && (
          <div className="ny-memory" data-onhome={onHome}>
            <Icon name="home" size={12} />
            <span className="ny-memory-what">{onHome === 1 ? t('1 more on Home') : t('{n} more on Home', { n: onHome })}</span>
            <button type="button" className="btn small" onClick={() => { onClose?.(); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:home' } })) }}>{t('Open Home')}</button>
          </div>
        )}
        {quietFold}
        {data?.memory?.count > 0 && <MemoryItem it={data.memory} onClose={onClose} />}
      </div>
    </div>
  )
}

// What's proposed to memory and waiting in To Keep (server/needsyou.js memoryItem): one quiet line,
// never one per proposal and never counted with what needs you now, opening To Keep.
export function MemoryItem({ it, onClose }) {
  return (
    <div className="ny-memory" data-memory={it.count}>
      <Icon name="book" size={12} />
      <span className="ny-memory-what">{t('Memory: {n} to keep', { n: it.count })}</span>
      <button type="button" className="btn small" onClick={() => { onClose?.(); openToKeep() }}>{t('Look over')}</button>
    </div>
  )
}

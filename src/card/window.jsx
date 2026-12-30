import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import CardView from './Card.jsx'
import { cardOf } from './cardof.js'
import { useLive, useAnswers } from './live.js'
import { moreOf, recordOf } from './more.js'
import { useNeedsYou } from '../components/NeedsYou.jsx'
import { usageOf } from '../components/StatusMenu.jsx'
import { asItem } from '../../shared/focus.js'
import { useFleet } from '../api.js'
import { t, tx } from '../i18n/index.js'
import './window.css'

// The one card in its window, under the menu bar's icon (?card=1; desktop/card.js opens, places and
// closes it). Closed, nothing here is drawn, asked for or timed. As it opens it's drawn at once from what
// the app has already (data: desktop/menubar.js snapshot), its size told to the window, which shows
// it; then what it shows is asked for while it's open, as often as the floating card and the inbox do.
//
// What it does goes by name to the desktop app (menubar.js CARD), which does it as its menu does; only
// an answer to an agent goes from here, over the inbox's own routes (live.js).
//
// From the keys: nothing has the focus but the card itself, so Enter does nothing until you've moved;
// the arrows (Home, End, Tab) move, Enter presses, Esc closes. In a plain browser (tests) it's open.
const bridge = () => window.bridgeApp?.card || null
const primaryAgent = () => { try { return JSON.parse(localStorage.getItem('cc-primary')) || 'claude' } catch { return 'claude' } }
const REACH = 'button:not(:disabled), input:not(:disabled), .gc-about code[tabindex="0"]'

// Up, Down, Home and End through what can be pressed, and Left and Right too, but in a box you type in.
// A long command being read scrolls to its end first.
function move(e, box) {
  const at = document.activeElement
  const typing = at?.tagName === 'INPUT'
  const by = { ArrowDown: 1, ArrowUp: -1, ...(typing ? {} : { ArrowRight: 1, ArrowLeft: -1, Home: 'first', End: 'last' }) }[e.key]
  if (!by || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
  if (at?.tagName === 'CODE' && ((by === 1 && at.scrollHeight - at.clientHeight - at.scrollTop > 2) || (by === -1 && at.scrollTop > 2))) return
  const all = [...box.querySelectorAll(REACH)]
  if (!all.length) return
  e.preventDefault()
  const i = all.indexOf(at)
  const to = by === 'first' ? 0 : by === 'last' ? all.length - 1 : i < 0 ? (by > 0 ? 0 : all.length - 1) : Math.max(0, Math.min(all.length - 1, i + by))
  all[to].focus()
}

// What was passed, and where to or from: "Contract.pdf (to My phone)"; and, for one that hasn't gone, that
// it waits or wasn't passed (a tick is only for one that has).
const NOT_GONE = { waiting: tx('Waiting'), sending: tx('Sending'), failed: tx('Not passed'), expired: tx('Not passed') }
const faceOf = (state) => (!NOT_GONE[state] ? 'check' : state === 'waiting' || state === 'sending' ? 'clock' : 'alert')
function passedWords(i) {
  const what = (i.kind === 'file' || i.kind === 'image' ? i.name : i.preview) || t('Something')
  const said = i.fromYou ? t('{what} (to {name})', { what, name: i.to?.name || '' }) : t('{what} (from {name})', { what, name: i.from?.name || '' })
  return NOT_GONE[i.state] ? `${said} · ${t(NOT_GONE[i.state])}` : said
}
// The last three from today, as the menu has them (desktop/menubar.js passOf).
const passedOf = (items) => items.filter((i) => i.at == null || new Date(i.at).toDateString() === new Date().toDateString()).slice(0, 3).map((i) => ({ id: i.id, state: i.state, label: passedWords(i) }))

// Which agent, as the desktop app is told it (menubar.js agentAt).
const whose = (it) => ({ paneId: it.paneId, machine: it.machine || null, name: it.agent?.title || '', device: it.device || '', kind: it.agent?.kind || null })

function Live({ open }) {
  // (What the app has first is held to its shape, as the inbox's own look is: shared/focus.js asItem.)
  const s = useMemo(() => { const d = open.data || {}; return Array.isArray(d.needs?.items) ? { ...d, needs: { ...d.needs, items: d.needs.items.map(asItem).filter(Boolean) } } : d }, [open])
  const [calls, askCalls, lostCalls] = useLive('/calls', 2000)
  const [map] = useLive('/agent-map', 4000)
  const [jobs] = useLive('/tools/jobs', 3000)
  const [quota] = useLive('/quota', 60_000)
  const [pass] = useLive('/passit', 0)
  // (The live feed, while it's open: what's answered here or on another of your computers goes at once.)
  const { fleet } = useFleet()
  const ny = useNeedsYou({ fleet, open: true })
  const [note, setNote] = useState(null) // { text, act }
  const say = useCallback((n) => setNote(n && { ...n, close: () => setNote(null) }), [])
  // (One that wasn't taken, said by the app once the card has closed.)
  const ans = useAnswers({ refresh: ny.refresh, onNote: say, onLost: (it, why, moved) => bridge()?.do('lost', { ...whose(it), why, moved }) })
  const [focus, setFocus] = useState(null) // as just switched here, until /api/calls says so too
  const [no, setNo] = useState(null) // a call said Not This One to, by when it started
  const at = map || s.map
  // What there is to start, asked only while no agent is anywhere (the first day).
  const none = !!at && !(at.devices || []).some((d) => d.agents?.length)
  const [kinds] = useLive('/agent-kinds', 10_000, none)
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(id) }, [])
  useEffect(() => { if (focus !== null && calls?.focus === focus) setFocus(null) }, [calls, focus])
  const c = calls || s.calls
  const usage = useMemo(() => (quota ? usageOf(quota, primaryAgent()) : null), [quota])

  const calledAt = c?.prompt?.at || null
  const act = (() => {
    const go = (what, arg) => Promise.resolve(bridge()?.do(what, arg)).catch((e) => { say({ text: String(e?.message || e) }); return null })
    // What the main window does with the recording shows here once the server has heard of it.
    const soon = () => { for (const ms of [250, 900]) setTimeout(askCalls, ms) }
    return {
      go,
      openMeeting: (r) => go('openMeeting', { id: r.id }),
      meeting: (op, r) => { if (op === 'stop') go('stop', { id: r.id }); else if (op === 'dismiss') { setNo(calledAt); go('dismiss'); soon() } else { go('meeting', { op, id: r.id }); soon() } },
      takeNotesForCall: (screen) => go('takeNotesForCall', screen === true ? { screen } : null),
      record: () => go('record'), meetings: () => go('meetings'), stopJob: (j) => go('stopJob', { id: j.id }),
      showCard: s.can?.card ? () => go('showCard') : null,
      join: (m) => go('join', { id: m.id }),
      takeNotes: (m) => go('takeNotes', { id: m.id }),
      calendar: (m) => go(m ? 'event' : 'calendar', m ? { id: m.id } : null),
      need: (it) => go('needs', it ? { paneId: it.paneId, machine: it.machine || null } : null),
      // All of what it asks to do, in its own terminal (a cloud agent's: its own page here).
      read: (it) => go('agent', { ...whose(it), view: it.agent?.cloud ? 'chat' : 'terminal' }),
      check: () => ny.refresh(),
      agent: (a) => go('agent', { paneId: a.paneId, machine: a.machine, name: a.name, device: a.device, kind: a.kind }),
      agents: () => go('agents'), tools: () => go('tools'), usage: () => go('usage'), talk: () => go('talk'), showApp: () => go('showApp'), setup: () => go('newAgent'),
      ask: (text) => go('ask', { text }),
      focus: (on) => { setFocus(on); go('focus', { on }) },
      answer: (it, o) => ans.answer(it, o), reply: (it, text) => ans.reply(it, text), again: (it) => ans.again(it),
    }
  })()

  const d = cardOf({ calls: c && (no && c.prompt?.at === no ? { ...c, prompt: null } : c), needs: ny.data || s.needs, map: at, jobs: jobs || s.jobs, usage, kinds: kinds || s.kinds, focus, gone: ans.gone, lost: ny.failed, heard: ny.at || open.at, lostCalls, now })
  d.needs.items = ans.dress(d.needs.items)
  d.needs.told = ans.told

  // Screenshot: what's in the way is said here, as it's pressed, never before.
  const shot = async () => {
    say(null)
    const r = await act.go('shot')
    if (r) say(r.allow ? { text: t('To take a picture of your screen, allow Bridge AI under Screen Recording first. Nothing is taken until you press Screenshot again.'), act: { label: t('Allow…'), run: () => act.go('allowShot') } } : { text: [r.why, r.fix].filter(Boolean).join(' ') })
  }
  const can = s.can || {}
  const p = pass?.targets?.length ? { can: !!pass.clipboard?.read, targets: pass.targets } : pass ? null : s.pass
  // Passed Today, as the menu has it, each opening Pass It.
  const passed = pass?.items ? passedOf(pass.items) : s.pass?.recent || []
  const to = (p?.targets || []).slice(0, 6).map((x) => ({ icon: x.kind === 'phone' ? 'phone' : 'laptop', label: p.can ? t('Send What I Copied to {name}', { name: x.name }) : t('Pass to {name}…', { name: x.name }), run: () => act.go('pass', { id: x.id }) }))
  if (to.length && passed.length) to.push('-', { head: t('Passed Today') }, ...passed.map((x) => ({ id: x.id, icon: faceOf(x.state), label: x.label, run: () => act.go('pass') })))
  d.quick = [
    ...(d.first ? [] : [{ id: 'agent', icon: 'agent-plus', color: 'blue', label: t('New Agent'), run: () => act.go('newAgent') }]),
    recordOf(d, act),
    ...(can.shot ? [{ id: 'shot', icon: 'camera', color: 'teal', label: t('Screenshot'), run: shot }] : []),
    { id: 'pass', icon: 'send', color: 'green', label: t('Pass It'), ...(to.length ? { menu: to } : { run: () => act.go('pass') }) },
  ]
  d.menu = [
    ...moreOf(d, act),
    { icon: 'settings', label: t('Settings…'), run: () => act.go('settings') },
    ...(can.dock ? [{ icon: 'laptop', label: t('Show in Dock'), run: () => act.go('showDock') }] : []),
    ...(can.hide !== false ? [{ icon: 'eye-off', label: s.word === 'System Tray' ? t('Hide from the System Tray…') : t('Hide from the Menu Bar…'), run: () => act.go('hide') }] : []),
    '-',
    { icon: 'power', label: t('Quit Bridge AI'), run: () => act.go('quit') },
  ]

  // Its size to the window, whenever it changes: the first one shows it.
  const box = useRef(null)
  const card = useRef(null)
  const size = useRef('')
  useLayoutEffect(() => {
    const r = box.current.getBoundingClientRect()
    const k = `${Math.ceil(r.width)}x${Math.ceil(r.height)}`
    if (k === size.current) return
    size.current = k
    bridge()?.size(open.n, Math.ceil(r.width), Math.ceil(r.height))
  })
  // (Its fonts coming, or a box in it growing, draw nothing new here.)
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined
    const o = new ResizeObserver(() => { const r = box.current?.getBoundingClientRect(); const k = r && `${Math.ceil(r.width)}x${Math.ceil(r.height)}`; if (r && k !== size.current) { size.current = k; bridge()?.size(open.n, Math.ceil(r.width), Math.ceil(r.height)) } })
    o.observe(box.current)
    return () => o.disconnect()
  }, [open.n])
  // The focus is the card's as it opens (a screen reader says what's in it), and again when what had it
  // has gone (an answer just given).
  useEffect(() => { card.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => { if (document.activeElement === document.body) card.current?.focus({ preventScroll: true }) })
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); bridge()?.close() } else if (card.current) move(e, card.current)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  return (
    <div ref={box} className="cardwin" style={open.room ? { '--gc-max': `${open.room}px` } : undefined}>
      <CardView d={d} act={act} now={now} note={note} boxRef={card} />
    </div>
  )
}

export default function CardWindow() {
  const [open, setOpen] = useState(() => (bridge() ? null : { n: 1, at: Date.now(), data: null, room: 0 }))
  useEffect(() => bridge()?.on((m) => {
    // Drawn before this returns (its window is hidden, where a frame may be long in coming).
    if ('open' in m) flushSync(() => setOpen(m.open ? { n: m.open, at: Date.now(), data: m.data || null, room: m.room || 0 } : null))
    // Shown: once it's painted, the window lets it be seen.
    if (m.shown) requestAnimationFrame(() => requestAnimationFrame(() => bridge()?.drawn(m.shown)))
  }), [])
  return open ? <Live key={open.n} open={open} /> : null
}

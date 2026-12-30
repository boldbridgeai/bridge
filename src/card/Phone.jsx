import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import CardView from './Card.jsx'
import { cardOf } from './cardof.js'
import { useLive, useAnswers } from './live.js'
import { moreOf, recordOf } from './more.js'
import { api, refetch, usePoll, viaRelay } from '../api.js'
import { useNeedsYou } from '../components/NeedsYou.jsx'
import { usageOf } from '../components/StatusMenu.jsx'
import { TalkButton } from '../voice/Talk.jsx'
import { usePhoneTools } from '../phonetools/catalog.js'
import { useFocus } from '../focusmode.js'
import { t } from '../i18n/index.js'

// The one card on a phone, under Bridge AI's icon in the top bar (PhoneButton.jsx): the menu bar's card
// (Card.jsx), a thumb's size, about the computer this page is of. It asks for what it shows only while
// it's open. What it opens is this page's own, by the window's events the rest of the app uses.
//
// The meeting is the one recording on this phone (m: this page's), else the computer's, which can be
// paused and stopped from here as its own page has it. Notification Sounds and Settings are in its ⋯.
// Closed by a tap outside it, Esc, its button again, and whatever is opened from it.
const event = (name, detail = {}) => window.dispatchEvent(new CustomEvent(name, { detail }))

export default function Phone({ m, elapsed, onClose, fleet = null, quota = null, primary = 'claude', onNeeds, onAgents }) {
  const [calls, askCalls, lostCalls] = useLive('/calls', 4000)
  const [map] = useLive('/agent-map', 4000)
  const [jobs] = useLive('/tools/jobs', 4000)
  const conf = usePoll('/config', 10 * 60 * 1000).data
  const ny = useNeedsYou({ fleet, open: true })
  const [note, setNote] = useState(null)
  const say = (n) => setNote(n && { ...n, close: () => setNote(null) })
  // (One that wasn't taken, said once the card has closed: not one that wasn't asked any more.)
  const ans = useAnswers({ refresh: ny.refresh, onNote: say, onLost: (it, why, moved) => { if (!moved) window.alert(`${it.agent?.title || t('Agent')}: ${why}`) } })
  const focus = useFocus()
  const none = !!map && !(map.devices || []).some((d) => d.agents?.length)
  const [kinds] = useLive('/agent-kinds', 10_000, none)
  const own = usePhoneTools(viaRelay)
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(id) }, [])
  const usage = useMemo(() => (quota ? usageOf(quota, primary) : null), [quota, primary])
  const go = (fn) => (...a) => { onClose(); fn(...a) }
  const fails = (p) => Promise.resolve(p).catch((e) => say({ text: e.message }))

  const mine = m?.rec || null
  const rec = mine ? { id: mine.id, title: mine.title, status: mine.paused ? 'paused' : 'recording', seconds: elapsed, mine: true } : null
  const op = (what, r) => {
    if (r?.mine) { if (what === 'pause') m.pause(); else if (what === 'resume') m.resume(); else if (what === 'stop') { onClose(); m.stop() } return }
    if (['pause', 'resume', 'stop'].includes(what)) fails(api(`/meetings/${encodeURIComponent(r.id)}/${what}`, { method: 'POST' }).then(() => { askCalls(); refetch('/meetings') }))
  }
  // Notes on this phone, for the whole calendar event (its people and invite), opened as they start.
  const notes = async (meeting) => {
    let ev = null
    if (meeting) { try { const d = await api('/calendar'); ev = [...(d?.today || []), ...(d?.tomorrow || [])].find((e) => e.id === meeting.id) || meeting } catch { ev = meeting } }
    try { const id = await m.start(ev ? { title: ev.title, event: ev } : {}); if (id) event('bridge-open-meeting', { id }) } catch (e) { window.alert(t("Couldn't start taking notes: {why}", { why: e.message })) }
  }
  // An agent, here or on the computer it's on, at its Chat or its Terminal.
  const open = (a, view) => event('bridge-open-agent', a.machine ? { paneId: `remote:${a.machine}:${a.paneId}`, view, remote: { title: a.name || a.agent?.title, device: a.device, kind: a.kind || a.agent?.kind } } : { paneId: a.paneId, view })
  const act = {
    openMeeting: go((r) => event('bridge-open-meeting', { id: r.id })),
    meeting: op,
    join: go((x) => { window.open(x.join, '_blank', 'noreferrer'); api('/calendar/joined', { method: 'POST', body: { id: x.id } }).catch(() => {}) }),
    takeNotes: go(notes), record: go(() => notes(null)),
    stopJob: (j) => fails(api(`/tools/jobs/${encodeURIComponent(j.id)}/stop`, { method: 'POST' })),
    calendar: go((x) => event('bridge-open-event', { date: dayOf(x ? x.start : Date.now()), id: x?.id || null })),
    need: go((it) => (it ? event('bridge-needs-you', { paneId: it.paneId, machine: it.machine || null }) : onNeeds())),
    read: go((it) => open(it, it.agent?.cloud ? 'chat' : 'terminal')),
    check: () => ny.refresh(),
    agent: go((a) => open(a, 'chat')),
    agents: go(() => onAgents()), tools: go(() => event('bridge-open-agent', { paneId: 'view:tools' })),
    usage: go(() => event('bridge-open-card', { id: 'gauge' })), setup: go(() => event('bridge-new-agent')),
    ask: go((text) => event('bridge-ask-chief', { text })),
    // (Held, it listens till you let go: the card closes then, not under your finger.)
    talkButton: () => <span className="gc-talk-at" onPointerDown={() => { const up = () => { window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); setTimeout(onClose, 0) }; window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up) }}><TalkButton className="gc-talk" /></span>,
    focus: (on) => fails(focus.set(on, 'phone')),
    answer: ans.answer, reply: ans.reply, again: ans.again,
  }
  const d = cardOf({ phone: true, calls, needs: ny.data, map, jobs, usage, kinds, rec, focus: focus.on, gone: ans.gone, lost: ny.failed, heard: ny.at, lostCalls, now })
  d.needs.items = ans.dress(d.needs.items)
  d.needs.told = ans.told
  const scan = own?.tools.find((x) => x.id === 'scan')
  d.quick = [
    ...(d.first ? [] : [{ id: 'agent', icon: 'agent-plus', color: 'blue', label: t('New Agent'), run: go(() => event('bridge-new-agent')) }]),
    recordOf(d, act),
    ...(scan ? [{ id: 'scan', icon: 'scan', color: 'teal', label: t('Scan'), run: go(() => event('bridge-tool', { id: 'scan', files: [], door: 'page', where: 'phone' })) }] : []),
    { id: 'pass', icon: 'send', color: 'green', label: t('Pass It'), run: go(() => event('bridge-open-settings', { section: 'passit' })) },
  ]
  const sounds = conf?.alertSounds !== false
  d.menu = [
    ...moreOf(d, act),
    ...(conf ? [{ icon: sounds ? 'volume' : 'volume-off', label: t('Notification sounds'), on: sounds, run: () => fails(api('/alerts/sound', { method: 'POST', body: { on: !sounds } }).then(() => refetch('/config'))) }] : []),
    { icon: 'settings', label: t('Settings…'), run: go(() => event('bridge-open-settings', { section: 'all' })) },
  ]

  const card = useRef(null)
  useEffect(() => {
    const was = document.activeElement
    card.current?.focus({ preventScroll: true })
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
      // Tab stays in it.
      if (e.key === 'Tab' && card.current) {
        const all = [...card.current.querySelectorAll('button:not(:disabled), input:not(:disabled)')]
        const i = all.indexOf(document.activeElement)
        if (i < 0 || (e.shiftKey ? i === 0 : i === all.length - 1)) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0]?.focus() }
      }
    }
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('keydown', key); if (was?.isConnected && (document.activeElement === document.body || !document.activeElement)) was.focus({ preventScroll: true }) }
  }, [onClose])
  return createPortal(
    <div className="card-back" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <CardView phone d={d} act={act} now={now} note={note} boxRef={card} />
    </div>, document.body)
}
const dayOf = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

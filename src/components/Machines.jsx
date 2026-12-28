import { useEffect, useRef, useState } from 'react'
import Icon, { StatusDot, NavIcon } from './Icon.jsx'
import { api, hostApi, machineId, machineUrl, apart, phoneComputers, phoneDevicesChanged, phoneApp, viaRelay, feed, fmtRelative } from '../api.js'
import { Menu } from './Rail.jsx'
import { usePersisted } from './layout.jsx'
import { tucked, split, settleItems, EarlierFold, Since } from '../settled.jsx'
import { passOn } from '../passed.js'
import { t, locale, tn } from '../i18n/index.js'
import { useFeature } from '../trials.js'
import { viewScreen, canReach } from './remote/remote.js'
import { useControl } from './remote/useControl.js'
import { canScan, scan } from '../scan.js'
import { whyNot } from './machineWhy.js'
import { useNeeds, needWords, SHOWN, HERE } from '../needs.js'
import { OpenInAppButton } from './OpenInApp.jsx'

// Your other devices (server/machines.js): Macs, Windows and Linux computers running Bridge AI,
// linked to this one. The top bar's machine menu switches the window to one (its own Bridge AI,
// at /m/<id>/, through this device), the sidebar lists each one's agents, and Settings › Devices
// (Account & Devices once there are Bold Bridge accounts) › Computers links and unlinks them. Lists come from the device this page is served from, which knows where
// each one is, whichever machine the page shows.

export const OS_LABEL = { mac: 'Mac', windows: 'Windows', linux: 'Linux' }
export const ago = (iso) => {
  if (!iso) return ''
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  return s < 90 ? t('just now') : s < 3600 ? t('{n} min ago', { n: Math.round(s / 60) }) : s < 86400 ? t('{n} h ago', { n: Math.round(s / 3600) }) : new Date(iso).toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
}
export const machinesChanged = () => window.dispatchEvent(new Event('bridge-machines'))
// The agent map: what's running on each of your computers (AgentMap.jsx, a view in App.jsx).
export const openMap = () => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:map' } }))

// Your devices, as the device this page comes from knows them. on: whether to look at all.
// One look for the whole page, however many parts of it show them (the devices menu, the sidebar,
// the window's title): each says how often (ms), and the page looks as often as the most eager
// one asks, once, sharing what comes back. Not while the page is hidden. Where that device's feed
// says when they change (this page's own device, api.js feed), the page looks then, and only once a
// minute meanwhile: every 5 s, through a relay, was a quarter of what an idle page asked for.
const TOLD_MS = 60000
const seen = { data: null, subs: new Set(), timer: null, busy: null, next: null }
function lookNow() {
  if (!seen.busy) seen.busy = hostApi('/machines').then((d) => { seen.data = d; for (const s of seen.subs) s.set(d) }, () => {}).finally(() => { seen.busy = null })
  return seen.busy
}
// Something changed: a look on its way may have been answered before it did, so there's another after it.
function lookAgain() {
  if (!seen.busy) return lookNow()
  return seen.next ||= seen.busy.then(() => { seen.next = null; return lookNow() })
}
const told = () => !machineId && feed.tells('machines')
function lookEvery() {
  clearInterval(seen.timer)
  const ms = Math.min(...[...seen.subs].map((s) => s.ms))
  seen.timer = seen.subs.size ? setInterval(() => { if (!document.hidden) lookNow() }, told() ? Math.max(ms, TOLD_MS) : ms) : null
}
if (typeof window !== 'undefined') {
  window.addEventListener('bridge-machines', () => { if (seen.subs.size) lookAgain() })
  window.addEventListener('bridge-changed', (e) => { if (e.detail === 'machines' && told() && seen.subs.size) lookAgain() })
  // The feed came (or went): as often as it then needs, and a look at once when it went, in case
  // something changed meanwhile that it can't say now.
  feed.subscribe(() => { if (!seen.subs.size) return; lookEvery(); if (!told()) lookAgain() })
}
export function useMachines(ms = 10000, on = true) {
  const [data, setData] = useState(seen.data)
  useEffect(() => {
    if (!on) return
    const sub = { ms, set: setData }
    seen.subs.add(sub)
    lookEvery()
    if (seen.data) setData(seen.data)
    lookNow()
    return () => { seen.subs.delete(sub); lookEvery() }
  }, [ms, on])
  return { data, refresh: lookAgain }
}

// The computers this phone has (relay/web/shell.js bridgeRelay.computers: in the apps, and in a phone's
// browser once it reaches more than one computer), redrawn as what's known of each changes. And when
// the computer this page comes from has another linked (or one fewer), the phone hears it, so a new one
// comes to it, through its own relay, by itself.
export function usePhoneComputers(on = true, linked = null) {
  const [, setN] = useState(0)
  const pc = phoneComputers()
  useEffect(() => (on && pc?.subscribe ? pc.subscribe(() => setN((n) => n + 1)) : undefined), [on, !!pc]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (on && linked != null && !machineId) phoneDevicesChanged() }, [on, linked])
  return pc
}
// What's known of a computer on this phone, in a few words: whether it's on, or why it can't be
// reached, and the computer it came through.
export function phoneSays(c) {
  const state = c.online === true ? t('Online') : c.why === 'unreachable' ? t("Can't reach its relay") : c.online === false ? (c.lastSeen ? t('Offline, seen {when}', { when: ago(new Date(c.lastSeen).toISOString()) }) : t('Offline')) : null
  return [state, c.via && t('Through {name}', { name: c.via })].filter(Boolean).join(' · ') || t('Paired on this phone')
}

// An agent on another of your devices, in a tab of this window (RemoteAgent.jsx). Tab ids:
// remote:<device id, or "here" for the device this page comes from>:<its pane id>.
export const isRemote = (id) => typeof id === 'string' && id.startsWith('remote:')
export const remoteId = (machine, pane) => `remote:${machine || 'here'}:${pane}`
export function remoteOf(id) {
  const [, machine, ...pane] = id.split(':')
  return { machine: machine === 'here' ? null : machine, pane: pane.join(':') }
}
// Opens it there (App.jsx), or on a phone, shows that device at the agent.
export const openRemote = (m, a) => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: remoteId(m.id, a.paneId), remote: { title: a.title, device: m.name, kind: a.kind } } }))

// The demo (a static site): the same page with ?m=<id>, keeping its other settings (?clean=1).
const demoUrl = (id, agent) => {
  const q = new URLSearchParams(location.search)
  q.delete('m'); q.delete('agent')
  if (id) q.set('m', id)
  if (agent) q.set('agent', agent)
  return `${location.pathname}${q.size ? `?${q}` : ''}`
}

// Show one of your devices (id), or the one this page comes from (null). In a window of its own
// when asked, or while a meeting records here (the page changing would stop it). back: it's to open
// something that's on that device (Home, Everything, a phone's inbox), what in a few words: the page
// there says this window switched, with the way back to this one (SwitchedHere). Another device's
// page is at an address of its own (api.js machineUrl), so what it needs of this one goes with it
// (passed.js). True when this window goes there.
const BACK = 'cc-switched'
// screen: the agent opens with @screen in its message box (Remote Screen's Hand to an agent), with
// nonce, what that computer gave for it, for the message that gives it (pwa.js takes it off the address).
export function goMachine(id, { agent, own = false, back = null, screen = false, nonce = null } = {}) {
  const demo = import.meta.env.MODE === 'demo'
  const rest = `/${agent ? `?agent=${encodeURIComponent(agent)}${screen ? '&screen=1' : ''}${screen && nonce ? `&nonce=${encodeURIComponent(nonce)}` : ''}` : ''}`
  const prefs = !!id && apart
  const recording = document.documentElement.dataset.recording === '1'
  if (own || recording) {
    if (window.bridgeApp?.openMachine) window.bridgeApp.openMachine(id, agent || null, passOn({ prefs }).slice(1), { screen: !!screen, nonce: screen ? nonce : null })
    else window.open(demo ? demoUrl(id, agent) : `${machineUrl(id, rest)}${passOn({ prefs })}`, '_blank')
    return false
  }
  let was = null
  if (back) {
    const d = seen.data
    const name = machineId ? d?.machines?.find((m) => m.id === machineId)?.name : d?.here?.name
    was = { from: machineId || null, name: name || null, to: id || null, what: typeof back === 'string' ? back : null, at: Date.now() }
    if (demo) { try { sessionStorage.setItem(BACK, JSON.stringify(was)) } catch { /* no storage */ } }
  }
  location.assign(demo ? demoUrl(id, agent) : `${machineUrl(id, rest)}${passOn({ prefs, back: was })}`)
  return true
}

// This window switched to the device it shows to open something there: a line under the top bar
// says so, with Back to the one you were on (which opens where you left it, App.jsx). Read once,
// so a reload or the next switch doesn't say it again.
const switched = (() => {
  try {
    const s = JSON.parse(sessionStorage.getItem(BACK) || 'null')
    sessionStorage.removeItem(BACK)
    return s && (s.to || null) === (machineId || null) && (s.from || null) !== (machineId || null) && Date.now() - s.at < 60000 ? s : null
  } catch { return null }
})()
export function SwitchedHere() {
  const { data } = useMachines(60_000, !!switched)
  const [shown, setShown] = useState(!!switched)
  if (!shown || !switched) return null
  const here = machineId ? data?.machines?.find((m) => m.id === machineId)?.name : data?.here?.name
  const from = switched.name || t('the computer you were on')
  return (
    <div className="ask-banner switched" role="status">
      <div className="ask-row">
        <Icon name="laptop" size={14} />
        <span>{switched.what
          ? t('This window shows {here} now, to open {what}.', { here: here || t('this computer'), what: switched.what })
          : t('This window shows {here} now.', { here: here || t('this computer') })} {t('What you had open on {name} is kept.', { name: from })}</span>
        <span className="ask-btns">
          <button type="button" className="btn small primary" onClick={() => goMachine(switched.from)}><Icon name="back" size={12} /> {t('Back to {name}', { name: from })}</button>
          <button type="button" className="win-btn" onClick={() => setShown(false)} aria-label={t('Close')}><Icon name="x" size={13} /></button>
        </span>
      </div>
    </div>
  )
}

// A device's agents in a few words. Its counts are null until its summary is in (a device that has
// just connected, or one on an older version), which reads as nothing to say. need: what needs you
// there, its part of the one count (needs.js), until which it's its own agents waiting; one whose wait
// has gone quiet (quiet: shared/focus.js, counted by that device) doesn't need you now: said apart.
export const counts = (c, need, id) => {
  const { working, quiet } = c || {}
  const n = need.ready ? need.by[id || HERE] || 0 : Math.max(0, (c?.blocked || 0) - (c?.quiet || 0))
  return [n > 0 && needWords(n), working && t('{n} working', { n: working }), quiet && t('{n} quiet', { n: quiet })].filter(Boolean).join(' · ')
}
// One that's offline: what needed you there when it was last heard from, which still counts.
const waitsOn = (need, id) => (need.by[id || HERE] > 0 ? needWords(need.by[id || HERE]) : null)
// Something needs you on a computer besides this one: a dot here (each computer's row says how many),
// as the number is the chip's and Home's, and counts them all.
const elsewhere = (need) => Object.entries(need.by).reduce((n, [id, x]) => n + (id === SHOWN ? 0 : x), 0)
const elseWords = (n) => (n === 1 ? t('{n} on your other devices needs you', { n }) : t('{n} on your other devices need you', { n }))

// ---------- the top bar ----------
// On a phone it's also the way around the phone itself. In the iPhone and Android apps: the other
// computers the phone is paired with, each opened through its own relay (with whether it's online
// when this computer knows it: they're linked), and On this phone, the app's Cloud Agents and its
// start screen. In a browser there's neither (the relay's page is one computer's, and Cloud Agents
// keep their keys in the app), so it's your devices alone, as on a computer.
const bare = (u) => String(u || '').replace(/\/+$/, '')
export function MachineMenu({ phone = false }) {
  const { data } = useMachines()
  const need = useNeeds()
  const [open, setOpen] = useState(false)
  // The device this window is switching to, said on the chip from the moment it's picked: its page
  // comes through its relay, and until it's here this one stays as it was.
  const [going, setGoing] = useState(null)
  const ref = useRef(null)
  useEffect(() => {
    if (!going) return
    // Back from the browser's cache (Back), or the switch went nowhere: the chip as it was.
    const show = (e) => { if (e.persisted) setGoing(null) }
    const t = setTimeout(() => setGoing(null), 20000)
    window.addEventListener('pageshow', show)
    return () => { clearTimeout(t); window.removeEventListener('pageshow', show) }
  }, [going])
  useEffect(() => {
    if (!open) return
    const down = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const key = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])
  const app = phone ? phoneApp : null
  const linkedRelays = (data?.machines || []).filter((m) => m.state === 'linked').map((m) => bare(m.relay)).sort().join()
  const pc = usePhoneComputers(phone, data ? linkedRelays : null)
  // Scan QR code: on a phone, in the app or a browser, another computer's code pairs this phone.
  const scans = canScan('pair')
  const screens = useFeature('remote-screen')
  const ctl = useControl(open)
  const linked = (data?.machines || []).filter((m) => m.state === 'linked')
  if (!data || (!phone && !linked.length && !machineId && !app && !scans)) return null
  const cur = machineId ? linked.find((m) => m.id === machineId) : null
  const needs = elsewhere(need)
  // The computers this phone is paired with, besides the one it's connected to (each opened through
  // its own relay, whether or not the one showing reaches it).
  const paired = phone && pc ? (pc.list?.() || []).filter((c) => !c.current && bare(c.relay) !== bare(data.here.relay)) : []
  const pairedTo = (m) => paired.find((c) => bare(c.relay) === bare(m.relay))
  const nameOf = (id) => (id ? linked.find((m) => m.id === id)?.name : data.here.name) || ''
  const pick = (id, own) => {
    setOpen(false)
    if (!own && id === machineId) return
    if (goMachine(id, { own })) setGoing(nameOf(id))
  }
  const go = (m) => { const c = pairedTo(m); if (c && m.id !== machineId) { setOpen(false); setGoing(m.name); pc.open(c.relay) } else pick(m.id) }
  // screen: its View screen (a linked computer's, and on a phone the one it's connected to).
  // tip: why it isn't reachable, in full (a linked computer's error).
  const row = (key, name, sub, on, here, onClick, id, screen = !!id && canReach(id), tip = null) => (
    <div key={key} className={`mc-row ${here ? 'on' : ''}`}>
      <button type="button" role="menuitem" className="mc-item" onClick={onClick} title={tip || undefined}>
        <span className={`mc-dot ${on === true ? 'on' : on == null ? 'unknown' : ''}`} />
        <span className="mc-text"><b>{name}</b><small>{sub}</small></span>
        {here && <Icon name="check" size={13} />}
      </button>
      {screens && screen && on === true && <button type="button" className="win-btn" onClick={() => { setOpen(false); viewScreen(id || null, name) }} aria-label={t("View {name}'s screen", { name })} title={t('View screen')}><Icon name="screen" size={13} /></button>}
      {!here && id && window.bridgeApp?.openMachine && <button type="button" className="win-btn" onClick={() => pick(id, true)} aria-label={t('Open {name} in a window of its own', { name })} title={t('In a window of its own')}><Icon name="popout" size={13} /></button>}
    </div>
  )
  const close = (fn) => () => { setOpen(false); fn() }
  return (
    <div className="mc-wrap" ref={ref}>
      <button type="button" className={`mc-chip ${machineId ? 'remote' : ''} ${going ? 'going' : ''}`} onClick={() => setOpen(!open)} aria-haspopup="menu" aria-expanded={open} title={going ? t('Switching to {name}…', { name: going }) : t('Your devices')}>
        <Icon name={going ? 'refresh' : 'laptop'} size={phone ? 16 : 13} className={going ? 'spin' : undefined} />
        <span className="mc-name" title={cur ? cur.name : data.here.name} aria-live="polite">{going || (cur ? cur.name : data.here.name)}</span>
        {needs > 0 && !going && <span className="needs-dot" role="img" aria-label={elseWords(needs)} title={elseWords(needs)} />}
        <Icon name="down" size={11} className="mc-caret" />
      </button>
      {open && (
        <div className={`menu left mc-menu ${phone ? 'phone' : ''}`} role="menu" aria-label={t('Your Devices')}>
          <div className="mc-head">{t('Your Devices')}</div>
          {row('here', data.here.name, [OS_LABEL[data.here.os], !machineId && t('this one'), waitsOn(need, null)].filter(Boolean).join(' · '), true, !machineId, () => pick(null), null, viaRelay && !machineId)}
          {linked.map((m) => {
            // (This phone reaching it through its own relay while this computer can't: it's on, all the same.)
            const direct = pairedTo(m)?.online === true && !m.online
            return row(m.id, m.name, [OS_LABEL[m.os], !m.online && waitsOn(need, m.id), m.notLetIn ? t('Not let in') : m.online ? counts(m.counts, need, m.id) || t('Online') : direct ? t('Online, through its own relay') : whyNot(m) || (m.lastSeen ? t('Offline, seen {when}', { when: ago(m.lastSeen) }) : t('Offline'))].filter(Boolean).join(' · '), m.online || direct, m.id === machineId, () => go(m), m.id, undefined, m.online || direct ? null : m.error)
          })}
          {paired.filter((c) => !linked.some((m) => bare(m.relay) === bare(c.relay))).map((c) => row(c.relay, c.name, phoneSays(c), c.online, false, close(() => pc.open(c.relay)), null, false, c.why === 'unreachable' ? t("This phone can't reach {name}'s relay just now. Check this phone's connection; it keeps trying.", { name: c.name }) : null))}
          <div className="menu-sep" />
          <button type="button" role="menuitem" className="menu-item" onClick={close(openMap)}>
            <Icon name="grid" size={13} /> {t('Agent Map')}
          </button>
          <button type="button" role="menuitem" className="menu-item" onClick={close(() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'machines' } })))}>
            <Icon name="link" size={13} /> {t('Link a device…')}
          </button>
          {screens && ctl.here && ctl.data && (
            <button type="button" role="menuitemcheckbox" aria-checked={!!ctl.data.control?.on} className="menu-item" disabled={ctl.busy || (!ctl.data.control?.on && (!ctl.data.control?.can || ctl.data.control?.needs === 'password'))}
              title={ctl.data.control?.needs === 'password' && !ctl.data.control?.on ? t('Set a Remote Access Password first: control needs one.') : ctl.data.control?.can === false ? ctl.data.control.why : t('Their mouse and keyboard work on this screen while they view it, and the clipboard goes both ways. Anyone here moving the mouse or pressing a key pauses them for a moment.')}
              onClick={() => ctl.set(!ctl.data.control?.on)}>
              <Icon name={ctl.data.control?.on ? 'check' : 'keyboard'} size={13} /> {t('Let my other devices control this computer')}
            </button>
          )}
          {/* Turned down (macOS not letting Bridge AI use the mouse and keyboard, say): why, here. */}
          {screens && ctl.here && ctl.err && <p className="mc-err small" role="alert"><Icon name="alert" size={12} /> <span>{ctl.err}</span></p>}
          {(app || scans) && (
            <>
              <div className="menu-sep" />
              <div className="mc-head">{t('On this phone')}</div>
              {/* Pairing this phone with another computer (its QR code), which Link a device above isn't. */}
              {app && pc?.add && <button type="button" role="menuitem" className="menu-item" onClick={close(() => pc.add())}><Icon name="plus" size={13} /> {t('Add a computer')}</button>}
              {scans && <button type="button" role="menuitem" className="menu-item" onClick={close(() => scan('pair').catch((e) => window.alert(e.message)))} title={t('Pair this phone with a computer: scan the QR code Pair a device shows on it')}><Icon name="scan" size={13} /> {t('Scan QR code')}</button>}
              {app?.cloud && <button type="button" role="menuitem" className="menu-item" onClick={close(app.cloud)}><Icon name="cloud" size={13} /> {t('Cloud Agents')}</button>}
              {app && <button type="button" role="menuitem" className="menu-item" onClick={close(app.start)} title={t('Back to the start: pair or open a computer')}><Icon name="phone" size={13} /> {t('Start screen')}</button>}
            </>
          )}
        </div>
      )}
    </div>
  )
}

// ---------- the sidebar ----------
export function MiniMachines({ selected }) {
  const { data } = useMachines()
  const needs = elsewhere(useNeeds())
  const linked = (data?.machines || []).filter((m) => m.state === 'linked' && m.id !== machineId)
  const hasAny = !!machineId || linked.length > 0
  const go = () => {
    if (hasAny) openMap()
    else window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'machines' } }))
  }
  return (
    <button type="button" className={`mini-nav ${selected === 'view:map' ? 'on' : ''}`} onClick={go} aria-label={t('Devices')} title={needs > 0 ? `${t('Devices')}: ${elseWords(needs)}` : t('Devices')}>
      <NavIcon icon="laptop" />
      {needs > 0 && <span className="mini-needs" />}
    </button>
  )
}

const rank = { blocked: 0, working: 1, done: 2, idle: 3, unknown: 4 }
// One agent on another of your computers: opens in a tab here; its ⋯ settles or snoozes it there.
function RailRemote({ m, a }) {
  const [menu, setMenu] = useState(false)
  const items = m.online && m.id !== undefined ? settleItems({ ...a, title: a.name || a.title }, { where: { machine: m.id, name: m.name }, done: machinesChanged }) : []
  return (
    <div className={`rmc-row ${tucked(a) ? 'tucked' : ''}`}>
      <button type="button" className="rmc-agent" disabled={!m.online} onClick={() => openRemote(m, { ...a, title: a.name || a.title })} title={m.online ? t('{title} · {kind} on {name}. Opens in a tab here', { title: a.name || a.title, kind: a.kindLabel || a.kind, name: m.name }) : `${a.name || a.title} · ${t('Offline')}`}>
        <StatusDot status={m.online ? a.status : 'unknown'} size={7} />
        <span className="rmc-title">{a.name || a.title}</span>
        <Since agent={a} />
      </button>
      {items.length > 0 && <button type="button" className="tab-act" onClick={() => setMenu(!menu)} aria-label={t('{name} actions', { name: a.name || a.title })} title={t('More')}><Icon name="more" size={13} /></button>}
      {menu && <Menu onClose={() => setMenu(false)} items={items} />}
    </div>
  )
}
export function RailMachines() {
  const { data } = useMachines()
  const need = useNeeds()
  const [open, setOpen] = useState(() => { try { return localStorage.getItem('cc-rail-machines') !== '0' } catch { return true } })
  const [own, setOwn] = useState(null) // the device this page comes from, while it shows another
  useEffect(() => {
    if (!machineId) return
    const load = () => hostApi('/machines/summary').then(setOwn).catch(() => {})
    load()
    const t = setInterval(() => { if (!document.hidden) load() }, 15000)
    return () => clearInterval(t)
  }, [])
  const [earlierOpen, setEarlierOpen] = usePersisted('cc-rail-machines-earlier', {})
  const fold = (v) => { setOpen(v); try { localStorage.setItem('cc-rail-machines', v ? '1' : '0') } catch { /* no storage */ } }
  const rows = [
    ...(machineId && own ? [{ id: null, name: own.name, os: own.os, online: true, state: 'linked', counts: own.counts, agents: own.agents }] : []),
    ...(data?.machines || []).filter((m) => m.state === 'linked' && m.id !== machineId),
  ]
  if (!rows.length) {
    return (
      <div className="rail-machines">
        <div className="rail-nav-row">
          <button type="button" className="rail-nav-btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'machines' } }))} title={t('Your phone, your other computers, who may see this screen, and Share Links')}>
            <NavIcon icon="laptop" /> {t('Devices')}
          </button>
        </div>
      </div>
    )
  }
  const needs = elsewhere(need)
  return (
    <div className="rail-machines">
      <div className="rail-nav-row">
        <button type="button" className="rail-nav-btn" onClick={() => fold(!open)}>
          <NavIcon icon="laptop" /> {t('Devices')}{needs > 0 && <span className="needs-dot" role="img" aria-label={elseWords(needs)} title={elseWords(needs)} />}
        </button>
        <button type="button" className="rmc-map" onClick={openMap} aria-label={t('Agent Map')} title={t("What's running on each of your computers")}><Icon name="grid" size={12} /></button>
        <button type="button" className="rail-nav-fold" onClick={() => fold(!open)} aria-expanded={open} aria-label={open ? t('Hide your devices') : t('Show your devices')}>
          <Icon name="down" size={12} className={open ? '' : 'rot-up'} />
        </button>
      </div>
      {open && rows.map((m) => {
        const { shown, earlier } = split([...(m.agents || [])].sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9)))
        const agents = shown.slice(0, 6)
        const total = m.agents?.length || 0
        const key = m.id || 'here'
        const seenAt = m.at || m.lastSeen
        return (
          <div key={m.id || 'here'} className={`rmc ${m.online ? '' : 'off'}`}>
            <div className="rmc-top">
              <button type="button" className="rmc-head" onClick={() => goMachine(m.id)} title={m.online ? t('Show {name}', { name: m.name }) : m.error || t('{name} is offline', { name: m.name })}>
                <span className={`mc-dot ${m.online ? 'on' : ''}`} />
                <span className="rmc-name">{m.name}</span>
                <span className="rmc-sub muted">{m.online ? counts(m.counts, need, m.id) || (total ? (total === 1 ? t('{n} agent', { n: total }) : t('{n} agents', { n: total })) : t('No agents')) : [waitsOn(need, m.id), (m.why && m.why !== 'offline' && whyNot(m)) || (seenAt ? `${t('Last seen')} ${Date.now() - Date.parse(seenAt) < 60000 ? t('just now') : fmtRelative(seenAt)}` : whyNot(m) || t('Offline'))].filter(Boolean).join(' · ')}</span>
              </button>
              {m.online && <button type="button" className="rmc-win" onClick={() => goMachine(m.id, { own: true })} aria-label={t('Open {name} in a window of its own', { name: m.name })} title={t('Open {name} in a window of its own, beside this one', { name: m.name })}><Icon name="popout" size={12} /></button>}
            </div>
            {agents.map((a) => <RailRemote key={a.paneId} m={m} a={a} />)}
            {m.online && shown.length > agents.length && <button type="button" className="rmc-more link-btn small" onClick={() => goMachine(m.id)}>{t('All {n} agents', { n: total })}</button>}
            {earlier.length > 0 && <EarlierFold n={earlier.length} open={!!earlierOpen[key]} onToggle={() => setEarlierOpen((o) => ({ ...o, [key]: !o[key] }))} />}
            {earlierOpen[key] && earlier.map((a) => <RailRemote key={a.paneId} m={m} a={a} />)}
          </div>
        )
      })}
    </div>
  )
}

// ---------- another device asking to link with the one shown ----------
// And, on the computer itself, a phone or computer that just paired with Pair a device's code:
// Keep (it's yours) or Remove, without stopping anything meanwhile. A computer you keep meets your
// other computers then (server/machines.js).
// It sits above the page, so it comes with the page's first draw (useAsksIn): coming after it, it
// pushed everything down under your finger, and a tap meant for what was there landed on it.
let asksAtStart = null
// (On the device this page comes from, the page's one look at your devices, shared: useMachines.)
const firstAsks = () => (asksAtStart ||= (machineId ? api('/machines') : lookNow().then(() => seen.data)).catch(() => null))
// Whether the banner's first answer is in (or it's been a while): App.jsx shows the page then.
export function useAsksIn(ms = 3000) {
  const [inn, setIn] = useState(false)
  useEffect(() => {
    let on = true
    const done = () => { if (on) setIn(true) }
    const t = setTimeout(done, ms)
    firstAsks().finally(() => { clearTimeout(t); done() })
    return () => { on = false; clearTimeout(t) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return inn
}
// A window showing another of your computers whose live feed from it has been down a few seconds
// (live, from useFleet): a line under the top bar saying so, and why as this computer has it (its
// link's error: offline, its relay out of reach, no answer), while it connects again by itself.
// It went quiet before, the window looking as it was, with nothing to say it had stopped.
const AWAY_MS = 4000
export function AwayNote({ live }) {
  const [long, setLong] = useState(false)
  useEffect(() => {
    if (live) { setLong(false); return undefined }
    const tm = setTimeout(() => setLong(true), AWAY_MS)
    return () => clearTimeout(tm)
  }, [live])
  const { data } = useMachines(5000, !!machineId && long)
  if (!machineId || live || !long) return null
  const m = data?.machines?.find((x) => x.id === machineId)
  const name = m?.name || t('That computer')
  // (Its link not known to be down yet: it's being asked whether it's still there, a few seconds.)
  const why = m && !m.online && m.error ? m.error : t('Checking the connection to {name}.', { name })
  return (
    <div className="away-note" role="status">
      <Icon name="refresh" size={13} className="spin" />
      <span className="away-note-text"><b>{t("Can't reach {name} just now. Trying again…", { name })}</b> <span>{why}</span></span>
    </div>
  )
}
// A banner that comes (or changes) while you're using the page still moves what's under it, so its
// buttons take no tap for a moment: one meant for what was there doesn't Keep, Remove or Allow.
const ARRIVING_MS = 600
// Where a device is kept, said where it can't be (a browser tab beside the app: server/index.js mayKeep).
export const keepWhere = (computer) => t('{what} in the Bridge AI app on {computer}, or on a phone paired with it.', { what: t('Keep it'), computer })
// A new one that says a name one of yours has already.
export const sameNameSays = (name) => t('Another device here is already called {name}. If you didn\'t just pair this one, remove it.', { name })
// One that paired with a code asked for somewhere else (a terminal, a browser tab, any program): it may
// be a program's own, by your phone's name, so Keep comes after Remove.
export const codeElsewhere = (d) => d?.askedBy === 'program'
export const codeSays = () => t('It paired with a code that wasn\'t asked for here. Keep it only if you did this.')
export function AskBanner() {
  const [asks, setAsks] = useState([])
  const [fresh, setFresh] = useState([])
  const [err, setErr] = useState(null)
  const [seen, setSeen] = useState('')
  // Keep and Allow, where they'd be taken: this computer's own window, or a phone it keeps.
  const [may, setMay] = useState({ keep: false, name: '' })
  // On the device this page comes from, the page's one look at your devices (every 5 s while this
  // shows), shared with the sidebar's and the menu's: it was a look of its own, on a phone's slow
  // link half again as many. On another computer's page, none: its asks are answered on it, or on a
  // phone paired with it, never through this one (server/index.js), and so are its new devices.
  // Taken in the same draw it comes in, as the page shows with that first answer (useAsksIn): taken
  // after it, in an effect, the page showed a draw before the banner and moved down under it.
  const { data: shared } = useMachines(5000, !machineId)
  const [took, setTook] = useState(null)
  if (!machineId && shared && shared !== took) { setTook(shared); setAsks(shared.asks || []); setFresh(!viaRelay || shared.mayKeep ? shared.newDevices || [] : []); setMay({ keep: !!shared.mayKeep, name: shared.here?.name || '' }) }
  const rows = [...fresh.map((d) => d.id), ...asks.map((a) => a.id)].join()
  useEffect(() => {
    if (rows === seen) return
    const t = setTimeout(() => setSeen(rows), ARRIVING_MS)
    return () => clearTimeout(t)
  }, [rows, seen])
  if (!asks.length && !fresh.length) return phoneComputers() ? <LinkOffer /> : null
  const answer = async (id, allow) => {
    setErr(null)
    try { setAsks((await api(`/machines/asks/${encodeURIComponent(id)}`, { method: 'POST', body: { allow } })).asks || []); machinesChanged() } catch (e) { setErr(e.message) }
  }
  const settle = async (d, keep) => {
    setErr(null)
    try {
      if (keep) await api(`/relay/devices/${encodeURIComponent(d.id)}/keep`, { method: 'POST' })
      // A computer linked back to: unlinked too (which tells it), not left half linked.
      else if (d.machine) await api(`/machines/${encodeURIComponent(d.machine)}`, { method: 'DELETE' })
      else await api(`/relay/devices/${encodeURIComponent(d.id)}`, { method: 'DELETE' })
      setFresh((f) => f.filter((x) => x.id !== d.id))
      machinesChanged()
    } catch (e) { setErr(e.message) }
  }
  return (
    <div className={`ask-banner ${rows !== seen ? 'arriving' : ''}`} role="alert">
      {fresh.map((d) => {
        const odd = may.keep && codeElsewhere(d)
        const buttons = [
          may.keep && <button key="keep" type="button" className={`btn small ${odd ? '' : 'primary'}`} onClick={() => settle(d, true)}>{t('Keep')}</button>,
          <button key="remove" type="button" className="btn small" onClick={() => settle(d, false)}>{t('Remove')}</button>,
        ]
        return <div key={d.id} className="ask-row new-device">
          <Icon name={d.kind === 'computer' ? 'laptop' : 'phone'} size={14} />
          <span>{odd ? `${d.kind === 'computer' ? t('{name} linked with this computer.', { name: d.name }) : t('{name} paired with this computer.', { name: d.name })} ${codeSays()}` : d.kind === 'computer' ? t('{name} linked with this computer. Keep it if it\'s yours: it then meets your other computers too.', { name: d.name }) : d.through ? t('{name} paired with this computer through {computer}, which it\'s paired with. Keep it if it\'s yours.', { name: d.name, computer: d.through }) : t('{name} paired with this computer. Keep it if it\'s yours.', { name: d.name })}{d.same && ` ${sameNameSays(d.same)}`}{!may.keep && <> {keepWhere(may.name)} <OpenInAppButton place="machines" /></>}</span>
          <span className="ask-btns">
            {odd ? buttons.reverse() : buttons}
          </span>
        </div>
      })}
      {asks.map((a) => (
        <div key={a.id} className="ask-row">
          <Icon name="link" size={14} />
          <span>{tn('{who} asks to link with this device. Allow it only if {name} shows {code}.', { who: <b>{a.name}</b>, name: a.name, code: <b className="ask-code">{a.code}</b> })}{!may.keep && <> {t('{what} in the Bridge AI app on {computer}, or on a phone paired with it.', { what: t('Allow it'), computer: may.name })} <OpenInAppButton place="machines" /></>}</span>
          <span className="ask-btns">
            {may.keep && <button type="button" className="btn small primary" onClick={() => answer(a.id, true)}>{t('Allow')}</button>}
            <button type="button" className="btn small" onClick={() => answer(a.id, false)}>{t('Turn down')}</button>
          </span>
        </div>
      ))}
      {err && <p className="error-text small">{err}</p>}
    </div>
  )
}

// ---------- a phone paired with two computers: link them in a tap ----------
// In the iPhone and Android apps, which know every computer they're paired with: scan a new
// computer's Pair a device code, and the app offers to link it with the others. The computer shown
// asks the other one; you open that one here and allow it, after checking both show the same digits.
const SKIP = 'cc-link-offer-skip'
function LinkOffer() {
  const { data } = useMachines(8000)
  const [skip, setSkip] = useState(() => { try { return JSON.parse(localStorage.getItem(SKIP)) || [] } catch { return [] } })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  if (!data?.here?.relay || machineId) return null
  const mine = data.machines || []
  const pc = phoneComputers()
  const phone = pc?.list() || []
  // Asked already: open the other one here to allow it.
  const waiting = mine.find((m) => m.state === 'asking' && phone.some((c) => c.relay === m.relay))
  if (waiting) {
    return (
      <div className="ask-banner" role="status">
        <div className="ask-row">
          <Icon name="link" size={14} />
          <span>{waiting.code ? t('Asked {name} to link. Open {name} on this phone and allow it there: both show {code}.', { name: waiting.name, code: waiting.code }) : t('Asked {name} to link. It shows there as soon as {name} is online.', { name: waiting.name })}</span>
          <span className="ask-btns"><button type="button" className="btn small primary" onClick={() => pc.open(waiting.relay)}>{t('Open {name}', { name: waiting.name })}</button></span>
        </div>
      </div>
    )
  }
  const c = phone.find((x) => !x.current && x.relay !== data.here.relay && !skip.includes(x.relay) && !mine.some((m) => m.relay === x.relay && ['linked', 'asking'].includes(m.state)))
  if (!c) return null
  const link = async () => {
    setBusy(true)
    setErr(null)
    try { await hostApi('/machines/ask', { method: 'POST', body: { relay: c.relay, name: c.name } }); machinesChanged() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  const later = () => { const next = [...skip, c.relay]; setSkip(next); try { localStorage.setItem(SKIP, JSON.stringify(next)) } catch { /* no storage */ } }
  return (
    <div className="ask-banner" role="status">
      <div className="ask-row">
        <Icon name="link" size={14} />
        <span>{t('This phone is paired with {name} too. Link {name} and {here}, so each shows the other\'s agents?', { name: c.name, here: data.here.name })}</span>
        <span className="ask-btns">
          <button type="button" className="btn small primary" disabled={busy} onClick={link}>{busy ? t('Asking…') : t('Link them')}</button>
          <button type="button" className="btn small" onClick={later}>{t('Not now')}</button>
        </span>
      </div>
      {err && <p className="error-text small">{err}</p>}
    </div>
  )
}

// How long something's been on: "3 hours".
export const onFor = (s) => (s >= 86400 ? (Math.floor(s / 86400) === 1 ? t('{n} day', { n: 1 }) : t('{n} days', { n: Math.floor(s / 86400) }))
  : s >= 3600 ? (Math.floor(s / 3600) === 1 ? t('{n} hour', { n: 1 }) : t('{n} hours', { n: Math.floor(s / 3600) }))
    : t('{n} min', { n: Math.max(1, Math.round(s / 60)) }))

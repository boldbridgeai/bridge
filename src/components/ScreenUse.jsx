// @screen, how an agent gets Computer Use (server/screenuse.js): an agent given the screen of the
// computer it runs on, for the task in the message that gives it. From that computer's own window it
// needs only Computer Use's setup there (ComputerUseSetup.jsx); from a phone or another computer, Remote
// Screen and Preview on there too, control from your devices and its Remote Access Password.
//   useScreenRow, screenItem, fixScreen  the message box's @ menu: the Computer Use row, where it can work
//                 on that computer, saying what's needed first and doing that with one click
//   useScreenGate  before a message with @screen goes from a phone or another computer: that
//                 computer's Remote Access Password, asked here, and someone there to allow it when
//                 Ask Here First is on
//   ScreenUseBar  in the agent's own view while it uses the screen: which, since when, and Stop
//   HandToAgent   Remote Screen's Hand to an agent: an agent there (or a new one), opened with
//                 @screen already in its message box
import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { api, settingsChanged, viaRelay, machineId } from '../api.js'
import { hasScreen, plainName } from '../../shared/remote.js'
import { t, tx } from '../i18n/index.js'
import { agentName } from '../agentTitle.js'
import { goMachine } from './Machines.jsx'
import { handed } from '../screenHanded.js'
import { plainError } from '../../shared/failures.js'

// ---------- the @ menu's row ----------
// What the computer the agent runs on says of it (show, ready, need, asks), asked as the menu opens
// and again after a fix.
// asked: it has answered (or couldn't be asked: failed, with why).
export function useScreenRow(pane, open) {
  const [st, setSt] = useState(null)
  const [asked, setAsked] = useState(null) // { pane, failed? }
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!open || !pane) return
    let live = true
    api(`/screen-use/status?pane=${encodeURIComponent(pane)}`).then((d) => { if (live) { setSt(d); setAsked({ pane }) } }, (e) => { if (live) { setSt(null); setAsked({ pane, failed: e.message }) } })
    return () => { live = false }
  }, [pane, open, n])
  const done = asked?.pane === pane ? asked : null
  return { st: open && done ? st : null, asked: open ? done : null, refresh: () => setN((x) => x + 1) }
}
const FIXES = { 'turn-on': tx('Turn On'), accessibility: tx('Set Up'), screen: tx('Set Up'), restart: tx('Start Again') }
// The row, Computer Use: picked when it's ready, @screen goes in (its badge, so it's plain that's how
// an agent gets it); else what one click does (its badge), or what's needed where it's done (picked,
// it's said in full).
export function screenItem(st) {
  if (!st?.show) return null
  const name = plainName(st.computer, 60)
  const ready = !!st.ready
  const what = st.here || !name ? t('Let this agent use this computer\'s screen for this task') : t('Let this agent use {name}\'s screen for this task', { name })
  const asks = st.asks?.password ? (st.asks.here ? t('{name} asks for its password, then someone there to allow it', { name }) : t('{name} asks for its password', { name })) : st.asks?.here ? t('someone at {name} allows it', { name }) : null
  const why = st.need?.why || ''
  return {
    key: 'screen', kind: 'screen', icon: 'pointer', label: t('Computer Use'),
    description: ready ? (asks ? `${what} · ${asks}` : what) : why,
    title: ready ? what : why,
    badge: ready ? '@screen' : FIXES[st.need?.fix] ? t(FIXES[st.need.fix]) : t('Needs setup'),
    token: ready,
    screen: st,
  }
}
// @screen typed out where the row isn't offered (screenItem gives none): it's still there, first, so
// the menu never offers only files whose names match. While the computer is asked, it says so; where
// it can't be given (an agent that can't have the tools, a computer whose screen can't be used, the
// computer not answering), why. Picked, that's said under the box and nothing goes in.
export function screenAside(row) {
  const st = row?.st
  const base = { key: 'screen', kind: 'screen', icon: 'pointer', label: t('Computer Use') }
  if (!row?.asked) return { ...base, description: t('Checking whether this agent can use the screen…'), badge: null, aside: 'checking' }
  const why = st?.why || (row.asked.failed ? t('Couldn\'t ask this agent\'s computer about its screen: {error}', { error: row.asked.failed }) : t('This agent can\'t be given the screen here.'))
  return { ...base, description: why, title: why, badge: t('Not available'), aside: 'off', screen: st }
}

// One click on a row that needs something: the fix, here; true once it's done (the row is asked
// again), false when there's nothing to do here (said in note).
export async function fixScreen(st, pane, { note, restarted }) {
  const fix = st?.need?.fix
  try {
    if (fix === 'turn-on') { await api('/settings', { method: 'PATCH', body: { remoteScreen: { on: true } } }); settingsChanged(); note(t('Remote Screen and Preview is on.')); return true }
    // From the @ menu in this computer's own window: Computer Use's setup, the one place for all of it.
    if ((fix === 'accessibility' || fix === 'screen') && pane && window.bridgeApp?.desktop) {
      window.dispatchEvent(new CustomEvent('bridge-open-screen-pilot', { detail: { setup: true } }))
      note(t('Computer Use\'s setup is open: once it\'s all ticked, pick Computer Use again.'))
      return false
    }
    if (fix === 'accessibility') {
      if (!window.bridgeApp?.permission?.ask) { note(st.need.why); return false }
      await window.bridgeApp.permission.ask('accessibility').catch(() => null)
      return true
    }
    if (fix === 'screen') { const r = await api('/calls/screen', { method: 'POST' }); note(r.allowed ? t('Screen Recording is allowed.') : t('macOS asked on this Mac: allow Bridge AI there, then pick Computer Use again.')); return true }
    if (fix === 'restart') {
      if (!window.confirm(t('Start this agent again with the screen tools?\n\nIt stops and starts again in the same conversation. Anything typed in its terminal and not sent is lost.'))) return false
      note(t('Starting it again with the screen tools…'))
      const r = await api(`/agents/${encodeURIComponent(pane)}/screen-tools`, { method: 'POST' })
      if (r.paneId && r.paneId !== pane) restarted(r.paneId)
      return true
    }
  } catch (e) { note(e.message); return false }
  note(st?.need?.why || t('This agent can\'t be given the screen here.'))
  return false
}

// "@screen " at the start of an agent's message box, kept with its draft (one open now takes it at
// once: Composer listens for bridge-draft).
export function screenDraft(pane) {
  const key = `cc-draft-${pane}`
  try {
    const d = JSON.parse(localStorage.getItem(key)) || { text: '', files: [] }
    if (!hasScreen(d.text)) d.text = `@screen ${d.text.replace(/^\s+/, '')}`
    localStorage.setItem(key, JSON.stringify(d))
  } catch { /* no storage: it opens without it */ }
  window.dispatchEvent(new CustomEvent('bridge-draft', { detail: { pane } }))
}

// Said when a message has @screen in it and none of them is the person's own ask (shared/remote.js).
export const NOT_ASKED = tx('@screen in a quote, in code or in a file\'s name doesn\'t give the screen. To give it, start your message with @screen.')

// ---------- before a message with @screen goes ----------
// From one of your devices, the computer asks first (server/remote.js agentReady): its Remote Access
// Password (a card here, over the message box), and someone there to allow it when Ask Here First is
// on. check(text) settles { nonce } to send (the message carries it: null from this computer's own
// window, or with no @screen in it), false not to (the box keeps what was written; why is said in
// note). A nonce Hand to an agent was given for this agent goes first.
export function useScreenGate(pane, note) {
  const [card, setCard] = useState(null) // { t: 'password', why, wrong, left } | { t: 'waiting', who }
  const answer = useRef(null)
  useEffect(() => () => answer.current?.(null), [])
  const ask = (c) => new Promise((resolve) => { answer.current = resolve; setCard(c) })
  // asks: whether the person's own words are what ask (false: a message the app wrote round them).
  async function check(text, asks = true) {
    if (!asks || !hasScreen(text)) return { nonce: null }
    let st = null
    try { st = await api(`/screen-use/status?pane=${encodeURIComponent(pane)}`) } catch { /* the send says why */ }
    let password = null
    const given = handed.get(pane) || null
    handed.delete(pane)
    for (;;) {
      if (st?.asks?.here || password) setCard({ t: 'waiting', name: st?.computer || '', asking: !!st?.asks?.here })
      let r
      try { r = await api('/screen-use/ready', { method: 'POST', body: { pane, ...(password ? { password } : {}), ...(given && !password ? { screenNonce: given } : {}) } }) } catch (e) { setCard(null); note(e.message); return false }
      if (r.ok) { setCard(null); return { nonce: r.nonce || null } }
      if (r.code !== 'password') { setCard(null); note(r.why || t('This agent can\'t be given the screen now.')); return false }
      password = await ask({ t: 'password', why: r.why, wrong: !!r.wrong, left: r.left, tries: r.tries, name: st?.computer || '' })
      if (password == null) { setCard(null); note(t('Not sent: the agent wasn\'t given the screen.')); return false }
    }
  }
  const done = (v) => { const fn = answer.current; answer.current = null; fn?.(v) }
  const el = card && <ScreenGateCard card={card} onPassword={(p) => done(p)} onCancel={() => { done(null); setCard(null) }} />
  return { check, card: el }
}
function ScreenGateCard({ card, onPassword, onCancel }) {
  const [pw, setPw] = useState('')
  if (card.t === 'waiting') {
    return (
      <div className="screen-gate" role="status">
        <Icon name="refresh" size={13} className="spin" />
        <span>{card.asking ? t('Waiting for someone at {name} to allow it. No answer in 30 seconds is a no.', { name: card.name || t('that computer') }) : t('Checking with {name}…', { name: card.name || t('that computer') })}</span>
      </div>
    )
  }
  const send = (e) => { e.preventDefault(); if (pw) { onPassword(pw); setPw('') } }
  return (
    <form className="screen-gate" onSubmit={send}>
      <Icon name="lock" size={13} />
      <span className="screen-gate-why">{card.why}{card.wrong ? ` ${card.left === 1 ? t('One more wrong try locks this device out.') : t('{n} more wrong tries lock this device out.', { n: card.left })}` : ''}</span>
      <input className="st-input" type="password" name="bridge-remote-access" autoComplete="off" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} aria-label={t('Remote Access Password')} placeholder={t('Remote Access Password')} />
      <span className="screen-gate-btns">
        <button type="button" className="btn small" onClick={onCancel}>{t('Cancel')}</button>
        <button type="submit" className="btn small primary" disabled={!pw}>{t('Give the Screen')}</button>
      </span>
    </form>
  )
}

// ---------- in the agent's own view ----------
export function ScreenUseBar({ agent, note }) {
  const u = agent?.screenUse
  const [, tick] = useState(0)
  useEffect(() => { if (!u) return; const tm = setInterval(() => tick((n) => n + 1), 15000); return () => clearInterval(tm) }, [u])
  if (!u) return null
  const mins = Math.max(0, Math.round((Date.now() - new Date(u.since).getTime()) / 60000))
  const stop = async () => { try { await api('/screen-use/stop', { method: 'POST', body: { pane: agent.paneId } }); note(t('Stopped: it isn\'t using the screen now.')) } catch (e) { note(e.message) } }
  return (
    <div className="screen-use-bar" role="status">
      <Icon name="screen" size={13} />
      <span><b>{t('Using {name}\'s screen for this task', { name: plainName(u.computer, 60) || t('this computer') })}</b> <span className="muted">· {mins < 1 ? t('just now') : t('{n} min', { n: mins })}</span></span>
      <button type="button" className="btn small danger" onClick={stop}>{t('Stop')}</button>
    </div>
  )
}

// ---------- Remote Screen's Hand to an agent ----------
// The computer being viewed (base: its pages here; machine: its id, null for this page's own): its
// agents that can be given the screen, or a new one, opened with @screen in the message box. As it's
// picked, while this session may control that screen, the computer is asked first (ready), so the
// message that gives it needs nothing more from here.
// hand: this Remote Screen session's own proof (its hello), which lets that computer give the agent its
// screen with nothing asked again (server/remote.js ownControl).
export function HandToAgent({ base, machine, name, phone, hand = null, onOpened }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState(null)
  const [err, setErr] = useState(null)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    let live = true
    setErr(null)
    fetch(`${base}/api/fleet`, { headers: { Accept: 'application/json' } }).then((r) => r.json()).then((f) => {
      if (!live) return
      setList((f.agents || []).filter((a) => !a.access && (a.kind === 'claude' || a.kind === 'codex')).slice(0, 12))
    }, () => { if (live) { setList([]); setErr(t('Couldn\'t get the agents on {name}.', { name })) } })
    const down = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', down)
    return () => { live = false; document.removeEventListener('mousedown', down) }
  }, [open, base, name])
  const post = async (p, body) => {
    const r = await fetch(`${base}/api${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(plainError(d.error || '', { status: r.status }))
    return d
  }
  // The agent there, with @screen in its box: in this page when it's this page's computer, else that
  // computer's own page (?screen=1 puts it there: pwa.js), in a window of its own in the desktop app.
  const go = async (pane) => {
    setOpen(false)
    // (Its nonce, for the message that gives it, kept in this page's memory, or handed to that
    // computer's page as it opens; not given, that page asks for the password when it's sent.)
    const r = await post('/screen-use/ready', { pane, ...(hand ? { hand } : {}) }).catch(() => null)
    const nonce = r?.ok && typeof r.nonce === 'string' ? r.nonce : null
    // (This page's own computer is only ever viewed from a phone: the desktop app can't view itself.)
    if (!machine || machine === machineId) {
      if (nonce) handed.set(pane, nonce)
      screenDraft(pane)
      window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: pane } }))
      onOpened?.()
      return
    }
    goMachine(machine, { agent: pane, screen: true, nonce, own: !!window.bridgeApp?.openMachine && !viaRelay })
    onOpened?.()
  }
  const fresh = async () => {
    setErr(null)
    try { const r = await post('/agents/launch', { kind: 'claude', cwd: '~', label: t('On the screen'), typed: 'new' }); await go(r.paneId) } catch (e) { setErr(e.message) }
  }
  return (
    <span className="rs-hand" ref={ref}>
      <button type="button" className={phone ? 'win-btn' : 'btn small'} onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label={t('Hand to an agent')} title={t('Give an agent this screen for a task: it opens with @screen in its message box')}>
        <Icon name="bot" size={phone ? 16 : 12} />{!phone && <span>{t('Hand to an agent')}</span>}
      </button>
      {open && (
        <div className="menu rs-hand-menu" role="menu">
          <div className="menu-title">{t('Hand {name}\'s screen to', { name })}</div>
          {list == null && <div className="menu-note muted">{t('Looking…')}</div>}
          {list?.map((a) => (
            <button key={a.paneId} type="button" role="menuitem" className="menu-item" onClick={() => go(a.paneId)}>
              <Icon name="chat" size={13} /> <span className="rs-hand-name">{plainName(a.chief ? t('Chief of Staff') : agentName(a), 60)}</span>
            </button>
          ))}
          <button type="button" role="menuitem" className="menu-item" onClick={fresh}><Icon name="plus" size={13} /> {t('A new Claude Code agent')}</button>
          {err && <p className="error-text small menu-note" role="alert">{err}</p>}
        </div>
      )}
    </span>
  )
}


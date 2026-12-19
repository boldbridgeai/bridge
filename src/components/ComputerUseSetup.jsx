// Computer Use's setup, its own rows in the one Permissions panel (PermissionsPanel.jsx), in the box's
// first run (ScreenPilot.jsx):
// everything the computer it works needs, from one source (the server's /api/screen-pilot/models
// setup: server/remote.js agentSetup), each with one line on why, one button that does it, and a tick
// that comes by itself (looked at again every couple of seconds while something's missing, and as you
// come back to the window). Done ones fold to a line; the first one left is Next, with the filled
// button.
//   On a Mac, at this computer's own window:
//     screen  Screen Recording for Bridge AI: so it can see the screen
//     access  Accessibility for Bridge AI: so it can click and type
//     Bridge AI's own, the one entry macOS lists for each. Its button asks macOS as Bridge AI, then
//     opens System Settings at that pane; each row says, in one calm line, that agents you run in
//     Bridge AI can use it too (as commands in Terminal can when Terminal has it). Bridge AI never
//     turns either off.
//   model     something to see the screen with, shown only while there's nothing: a model of yours that
//             can see pictures (an API key), or an agent of yours signed in (Claude Code, Codex, ...: Computer
//             Use runs the task through it, server/cuagent.js). Sign In to the agent (its own sign-in, in a
//             terminal tab) or Add a Model (Model Providers). Once there's one, it's ready, and no row shows.
//   From your phone or another computer, also what only that computer can turn on (said as done
//   there, with no button that can't work here):
//     remote    Remote Screen and Preview, so your other devices may use its screen at all
//     control   Let my other devices control this computer, with its Remote Access Password
//   (Computer Use at the computer itself needs neither: those are for your other devices.)
import { useState } from 'react'
import Icon, { Gi } from './Icon.jsx'
import { t, tx } from '../i18n/index.js'
import { where } from './settings/search.js'
import { desktopApp, KINDS, SHARED } from '../permissions.js'
import SignInButton from './SignIn.jsx'

const PANES = { screen: tx('Screen & System Audio Recording'), access: tx('Accessibility') }

// The rows, in order, from the server's setup and the models that can see pictures (mine: yours, and
// your agents signed in). hand: what useHandover says (nothing now: every one is Bridge AI's own,
// ticked as the server sees it). choice: the server's (/api/screen-pilot/models), for the agent to
// sign in to when there's nothing.
export function setupItems(setup, mine, hand = {}, choice = null) {
  if (!setup) return []
  const { wrong = [], lost = [], down = false } = Array.isArray(hand) ? { wrong: hand } : hand || {}
  const list = []
  if (setup.where === 'device') {
    list.push({ id: 'remote', done: !!setup.remote })
    list.push({ id: 'control', done: !!setup.control })
  }
  const mac = (id) => {
    const why = down ? 'down' : wrong.includes(id) ? 'wrong' : lost.includes(id) ? 'lost' : null
    return { id, done: setup[id] === true && !why, ...(why === 'wrong' ? { wrong: true } : why ? { off: why } : {}) }
  }
  if ('screen' in setup) list.push(mac('screen'))
  if ('access' in setup) list.push(mac('access'))
  // (Something to see the screen with: once there is, ready, and no row.)
  if (!mine.length) list.push({ id: 'model', done: false, signIn: choice?.signIn || { kind: 'claude', label: 'Claude Code' } })
  return list
}

// What's left of the desktop app's hand-over, for the callers that still ask (ScreenPilot.jsx): nothing
// is ever on for the wrong app or lost now, so nothing here holds a row back.
export function useHandover() {
  return { h: null, wrong: [], lost: [], down: false, known: true }
}

// Computer Use's own rows in the Permissions panel (PermissionsPanel.jsx), in its rows' look: items,
// setupItems(); here: this computer's own window (each is a click here); name: that computer's name;
// mine: the models of yours that can see pictures; next: the id of the first one left (its button the
// filled one); onChanged(): something was done, asked again; onLeave(): the box steps aside for
// Settings; noteBefore: what goes right above its first Screen Recording or Accessibility row.
export function CuItems({ items, here, name, mine, next, onChanged, onLeave, noteBefore = null }) {
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const app = desktopApp()
  const at = name || t('that computer')
  const doIt = async (id, fn) => {
    setErr(null)
    setBusy(id)
    try { await fn() } catch (e) { setErr(e.message) } finally { setTimeout(() => setBusy((b) => (b === id ? null : b)), 1200); onChanged?.() }
  }
  // System Settings at the exact pane, for Bridge AI: macOS asked as Bridge AI first (so it's in the
  // list by name), then that pane. (The tick comes by itself.)
  const allow = (id) => doIt(id, async () => {
    const pane = id === 'access' ? 'accessibility' : 'screen'
    const r = await app.permission.ask(pane).catch(() => null)
    if (r !== 'opened' && r !== 'ok') await app.permission.open(pane)
  })
  const providers = () => { onLeave?.(); window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } })) }
  void mine
  const button = (x, label, onClick) => <button type="button" className={`btn small${x.id === next ? ' primary' : ''}`} disabled={busy === x.id} onClick={onClick}>{label}</button>
  const row = (x) => {
    let label = null
    let why = null
    let act = null
    let note = null
    let uses = null
    let look = ['shield', 'gray']
    if (x.id === 'remote') {
      look = ['laptop', 'green']
      label = t('Remote Screen and Preview on {name}', { name: at })
      why = t('So your other devices may use its screen at all.')
      if (!x.done) act = <span className="sp-setup-there">{t('Turned on at {name} itself, in {place}.', { name: at, place: where('remote-screen-on') })}</span>
    } else if (x.id === 'control') {
      look = ['pointer', 'green']
      label = t('Control from your devices')
      why = t('So a task you start here may click and type there, with its Remote Access Password.')
      if (!x.done) act = <span className="sp-setup-there">{t('Turned on at {name} itself, in {place}, once it has a Remote Access Password.', { name: at, place: where('remote-control') })}</span>
    } else if (x.id === 'screen' || x.id === 'access') {
      const k = KINDS[x.id === 'screen' ? 'screen' : 'accessibility']
      look = [k.icon, k.color]
      label = t(k.label)
      why = t(k.why)
      uses = k.uses.map((u) => t(u)).join(' · ')
      const pane = t('System Settings › Privacy & Security › {pane}', { pane: t(PANES[x.id]) })
      // (What agents can use, said once, calmly, where it's turned on.)
      note = t(SHARED)
      if (!x.done) {
        act = here && app?.permission?.open ? button(x, t('Open System Settings'), () => allow(x.id))
          : <span className="sp-setup-there">{here ? t('Turn on Bridge AI in {place}.', { place: pane }) : t('Turned on at {name} itself: Bridge AI, in {place}.', { name: at, place: pane })}</span>
      }
    } else {
      // (Shown only while there's nothing to see the screen with: setupItems.)
      look = ['sparkle', 'purple']
      const agent = x.signIn?.label || 'Claude Code'
      label = t('Something to see your screen with')
      why = t('Sign in to {agent} and Computer Use runs through it, with nothing more to set up. Or add a model from Anthropic, OpenAI or Google in {place}.', { agent, place: where('providers') })
      if (here) act = <>{<SignInButton kind={x.signIn?.kind || 'claude'} label={t('Sign in to {name}', { name: agent })} className={`btn small${x.id === next ? ' primary' : ''}`} onCheck={onChanged} />}{button({ id: 'model-add' }, t('Add a Model'), providers)}</>
    }
    const state = x.done ? 'done' : x.id === next ? 'next' : 'later'
    return (
      <li key={x.id} className={`perm-item sp-setup-item s-${state}${x.done ? ' done' : ''}`} data-item={x.id} data-done={x.done ? '1' : '0'} data-wrong={x.wrong ? '1' : undefined} data-off={x.off || undefined}>
        <Gi icon={look[0]} color={look[1]} size={13} className="perm-gi" />
        <div className="sp-setup-body">
          <span className="sp-setup-line">
            <b>{label}</b>
            <span className={`sp-setup-tag perm-tag${x.done ? ' on' : ''}`}>{x.done && <Icon name="check" size={11} />}{x.done ? t('On') : x.id === next ? t('Next') : t('Not yet')}</span>
          </span>
          {/* (Once done, only which models: the rest has nothing more to say.) */}
          {(!x.done || x.id === 'model') && <span className="sp-setup-why">{why}</span>}
          {uses && <span className="perm-uses">{uses}</span>}
          {note && <span className="perm-shared muted small">{note}</span>}
          {act && <div className="sp-setup-act">{act}</div>}
          {err && busy === null && x.id === next && <p className="sp-err" role="alert"><Icon name="alert" size={13} /><span>{err}</span></p>}
        </div>
      </li>
    )
  }
  // (noteBefore: a line the caller puts right above its first Screen Recording or Accessibility row.)
  const first = items.findIndex((x) => x.id === 'screen' || x.id === 'access')
  return items.flatMap((x, i) => (noteBefore && i === first ? [noteBefore, row(x)] : [row(x)]))
}

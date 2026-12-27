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
import { usePoll } from '../api.js'
import Icon, { Gi } from './Icon.jsx'
import { t, tx } from '../i18n/index.js'
import { where } from './settings/search.js'
import { desktopApp, KINDS, SHARED, keepReturn } from '../permissions.js'
import SignInButton from './SignIn.jsx'
import { Failure } from './ReportThis.jsx'

const PANES = { screen: tx('Screen & System Audio Recording'), access: tx('Accessibility') }

// The rows, in order, from the server's setup and the models that can see pictures (mine: yours, and
// your agents signed in). hand: what useHandover says (nothing now: every one is Bridge AI's own,
// ticked as the server sees it). The server's setup is what macOS says for Bridge AI now, read by a
// new process run as the app's own (server/remote.js agentSetup): restart, Screen Recording on that
// the running app can't record with yet, said with Restart Bridge AI. choice: the server's
// (/api/screen-pilot/models), for the agent to sign in to when there's nothing to see the screen with.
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
    const done = setup[id] === true && !why
    return { id, done, ...(why === 'wrong' ? { wrong: true } : why ? { off: why } : {}), ...(id === 'screen' && !done && setup.restart === true ? { restart: true, ...(setup.pipe === false ? { pipe: false } : {}) } : {}) }
  }
  if ('screen' in setup) list.push(mac('screen'))
  // (A server without the pipe to its screen tools can't say Accessibility: Restart Bridge AI first.)
  if ('access' in setup && setup.pipe !== false) list.push(mac('access'))
  // (Something to see the screen with: once there is, ready, and no row.)
  if (!mine.length) list.push({ id: 'model', done: false, signIn: choice?.signIn || { kind: 'claude', label: 'Claude Code' } })
  return list
}

// What's left of the desktop app's hand-over, for the callers that still ask (ScreenPilot.jsx): nothing
// is ever on for the wrong app or lost now, so nothing here holds a row back.
export function useHandover() {
  return { h: null, wrong: [], lost: [], down: false, known: true }
}

// Restart Bridge AI to finish (Screen Recording on that the running app can't record with yet, or a
// server without the pipe to its screen tools): Bridge AI and its server started again (the pipe only
// ever reaches a server the app starts, so the app alone can't keep the server for this), as the top
// bar's Restart does; agents carry on unless Keep agents running is off, which RestartNote says first.
// Asked from Computer Use's box, the box opens again by itself once it's back, with a task said with
// the key (task) in it to start, never started by itself (App.jsx takeReturn).
export function restartForScreen({ box = false, task = null } = {}) {
  const words = typeof task === 'string' && task.trim() ? task.trim().slice(0, 2000) : null
  window.__bridgeReturn = { pane: 'screen', section: box ? null : 'permissions', box: box ? 'computer-use' : null, ...(box && words ? { task: words } : {}), at: Date.now() }
  keepReturn()
  return Promise.resolve(window.bridgeApp?.restart?.())
}
// What a restart does to your agents, as the top bar's Restart says it (RestartChip.jsx): with Keep
// agents running on (or herdr), they carry on; off, the ones working are interrupted.
export function RestartNote() {
  const { data: conf } = usePoll('/config', 60_000)
  const { data: fleet } = usePoll('/fleet', 5000)
  const working = (fleet?.agents || []).filter((a) => a.status === 'working').length
  const here = (fleet?.agents || []).some((a) => a.status === 'working' && a.local) // (on a model on this computer: they end with it)
  const keep = !!conf?.runtime?.keep || conf?.runtime?.name === 'herdr'
  if (!working) return <span className="perm-restart-note muted small" data-agents="0">{t('It restarts Bridge AI and its server.')}</span>
  return <span className="perm-restart-note muted small" data-agents={working} data-keep={keep ? '1' : '0'}>{keep ? `${t('It restarts Bridge AI and its server. Your agents keep running meanwhile.')}${here ? ` ${t('Those on a model on this computer are interrupted, and go on in their conversations after.')}` : ''}` : working === 1 ? t('{n} agent is working and will be interrupted. Claude Code and Codex pick up their conversations after; others start again in the same folder.', { n: working }) : t('{n} agents are working and will be interrupted. Claude Code and Codex pick up their conversations after; others start again in the same folder.', { n: working })}</span>
}

// Computer Use's own rows in the Permissions panel (PermissionsPanel.jsx), in its rows' look: items,
// setupItems(); here: this computer's own window (each is a click here); name: that computer's name;
// mine: the models of yours that can see pictures; next: the id of the first one left (its button the
// filled one); onChanged(): something was done, asked again; onLeave(): the box steps aside for
// Settings; noteBefore: what goes right above its first Screen Recording or Accessibility row;
// compact (Computer Use's box): each row one line and one button, why and what else can use it in
// the (i) beside its name.
export function CuItems({ items, here, name, mine, next, onChanged, onLeave, noteBefore = null, compact = false, task = null }) {
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const app = desktopApp()
  const at = name || t('that computer')
  const doIt = async (id, fn) => {
    setErr(null)
    setBusy(id)
    try { await fn() } catch (e) { setErr(e) } finally { setTimeout(() => setBusy((b) => (b === id ? null : b)), 1200); onChanged?.() }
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
      // (What other programs can use, said calmly where it's turned on: in its (i).)
      note = t(SHARED)
      // On, and the running app can't record with it yet: one line, and Restart Bridge AI.
      if (x.restart) {
        why = x.pipe === false ? t('Restart Bridge AI to finish.') : t('Turned on. Restart Bridge AI to finish.')
        act = here && window.bridgeApp?.restart ? button(x, t('Restart Bridge AI'), () => doIt(x.id, () => restartForScreen({ box: compact, task: typeof task === 'function' ? task() : null }))) : <span className="sp-setup-there">{here ? why : t('Turned on at {name}: Bridge AI restarts there to finish.', { name: at })}</span>
      } else if (!x.done) {
        act = here && app?.permission?.open ? button(x, t('Open System Settings'), () => allow(x.id))
          : <span className="sp-setup-there">{here ? t('Turn on Bridge AI in {place}.', { place: pane }) : t('Turned on at {name} itself: Bridge AI, in {place}.', { name: at, place: pane })}</span>
      }
    } else {
      // (Shown only while there's nothing to see the screen with: setupItems.)
      look = ['sparkle', 'purple']
      const agent = x.signIn?.label || 'Claude Code'
      label = t('Something to see your screen with')
      why = t('Sign in to {agent} and Computer Use runs through it, with nothing more to set up. Or add a model from Anthropic, OpenAI or Google in {place}.', { agent, place: where('providers') })
      // (From a phone or another computer: both are done at that computer.)
      if (!here) act = <span className="sp-setup-there">{t('Done at {name} itself.', { name: at })}</span>
      else act = <>{<SignInButton kind={x.signIn?.kind || 'claude'} label={t('Sign in to {name}', { name: agent })} className={`btn small${x.id === next ? ' primary' : ''}`} onCheck={onChanged} />}{button({ id: 'model-add' }, t('Add a Model'), providers)}</>
    }
    const state = x.done ? 'done' : x.id === next ? 'next' : 'later'
    // (The (i) beside the name: why, and, for the screen and the keys, what else can use it.)
    // (Compact: why and what else can use it, in the (i). Elsewhere, where it's turned on, what else can
    // use it is a line of its own, never hover-only.)
    const info = compact ? [!x.restart ? why : null, note].filter(Boolean).join(' ') : ''
    const i = info ? <span className="perm-shared-i" role="img" aria-label={info} title={info}><Icon name="info" size={12} /></span> : null
    if (compact) {
      return (
        <li key={x.id} className={`perm-item sp-setup-item compact s-${state}${x.done ? ' done' : ''}`} data-item={x.id} data-done={x.done ? '1' : '0'} data-restart={x.restart ? '1' : undefined}>
          <Gi icon={look[0]} color={look[1]} size={13} className="perm-gi" />
          <div className="sp-setup-body">
            <span className="sp-setup-line">
              <b>{label}{i && <> {i}</>}</b>
              {x.restart && <span className="sp-setup-why">{why}</span>}
              {act && <span className="sp-setup-act">{act}</span>}
            </span>
            {x.restart && here && window.bridgeApp?.restart && <RestartNote />}
            {err && busy === null && x.id === next && <p className="sp-err" role="alert"><Icon name="alert" size={13} /><span><Failure error={err} /></span></p>}
          </div>
        </li>
      )
    }
    return (
      <li key={x.id} className={`perm-item sp-setup-item s-${state}${x.done ? ' done' : ''}`} data-item={x.id} data-done={x.done ? '1' : '0'} data-wrong={x.wrong ? '1' : undefined} data-off={x.off || undefined} data-restart={x.restart ? '1' : undefined}>
        <Gi icon={look[0]} color={look[1]} size={13} className="perm-gi" />
        <div className="sp-setup-body">
          <span className="sp-setup-line">
            <b>{label}{i && <> {i}</>}</b>
            <span className={`sp-setup-tag perm-tag${x.done ? ' on' : ''}`}>{x.done && <Icon name="check" size={11} />}{x.done ? t('On') : x.restart ? t('On after a restart') : x.id === next ? t('Next') : t('Not yet')}</span>
          </span>
          {/* (Once done, only which models: the rest has nothing more to say.) */}
          {(!x.done || x.id === 'model') && <span className="sp-setup-why">{why}</span>}
          {uses && <span className="perm-uses">{uses}</span>}
          {note && <span className="perm-shared muted small">{note}</span>}
          {x.restart && here && window.bridgeApp?.restart && <RestartNote />}
          {act && <div className="sp-setup-act">{act}</div>}
          {err && busy === null && x.id === next && <p className="sp-err" role="alert"><Icon name="alert" size={13} /><span><Failure error={err} /></span></p>}
        </div>
      </li>
    )
  }
  // (noteBefore: a line the caller puts right above its first Screen Recording or Accessibility row.)
  const first = items.findIndex((x) => x.id === 'screen' || x.id === 'access')
  return items.flatMap((x, i) => (noteBefore && i === first ? [noteBefore, row(x)] : [row(x)]))
}

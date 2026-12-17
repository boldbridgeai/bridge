// Computer Use's setup, its own rows in the one Permissions panel (PermissionsPanel.jsx), in the box's
// first run (ScreenPilot.jsx):
// everything the computer it works needs, from one source (the server's /api/screen-pilot/models
// setup: server/remote.js agentSetup), each with one line on why, one button that does it, and a tick
// that comes by itself (looked at again every couple of seconds while something's missing, and as you
// come back to the window). Done ones fold to a line; the first one left is Next, with the filled
// button.
//   On a Mac, at this computer's own window:
//     screen  Screen Recording for Bridge AI Screen: so it can see the screen
//     access  Accessibility for Bridge AI Screen: so it can click and type
//     Bridge AI Screen is the helper inside Bridge AI that alone holds these, never Bridge AI itself,
//     which your agents run as. Its button asks macOS as Bridge AI Screen (opened through LaunchServices,
//     so System Settings lists it by name: desktop/main.js screen-handover-ask), then opens that pane.
//     One turned on for Bridge AI instead (the desktop app's hand-over: instead, pending) isn't ticked,
//     and says so calmly in place, with the same button; so is one Bridge AI Screen lost, and both while
//     Bridge AI Screen isn't answering. When it isn't in System Settings' list: the small window beside
//     System Settings to drag it in from, and its place as text, only once the app has checked it's
//     the one built with it (ScreenHandover.jsx HelperPlace, as Settings › Permissions' card has it).
//     In the box, what needs you about Bridge AI Screen above the list, in the card's words and with
//     its buttons (ScreenHandover.jsx HandoverStates: not answering, Keep It on Bridge AI?, may come
//     back...); in Settings › Permissions the card under the list says those.
//   model     a model of yours that can see pictures: which of yours can, or Add One (Model Providers)
//   From your phone or another computer, also what only that computer can turn on (said as done
//   there, with no button that can't work here):
//     remote    Remote Screen and Preview, so your other devices may use its screen at all
//     control   Let my other devices control this computer, with its Remote Access Password
//   (Computer Use at the computer itself needs neither: those are for your other devices.)
import { useState } from 'react'
import Icon, { Gi } from './Icon.jsx'
import { t, tx } from '../i18n/index.js'
import { where } from './settings/search.js'
import { desktopApp, KINDS } from '../permissions.js'
import { useScreenHandover, handoverOf } from './ScreenHandover.jsx'

const PANES = { screen: tx('Screen & System Audio Recording'), access: tx('Accessibility') }
// The desktop app's names for them (desktop/owngrants.js).
const HANDED = { screen: 'screen', access: 'accessibility' }

// The rows, in order, from the server's setup and the models that can see pictures (mine). hand: the
// desktop app's hand-over (useHandover), none of which is ticked: wrong, the ones on for Bridge AI
// itself rather than Bridge AI Screen; lost, the ones Bridge AI Screen had and lost; down, Bridge AI
// Screen not answering.
export function setupItems(setup, mine, hand = {}) {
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
  list.push({ id: 'model', done: mine.length > 0 })
  return list
}

// The desktop app's hand-over (this computer's own window, a Mac: ScreenHandover.jsx): which of Screen
// Recording and Accessibility are on for Bridge AI rather than Bridge AI Screen (wrong), which Bridge
// AI Screen lost (lost, or asked of you: Keep It on Bridge AI?), whether Bridge AI Screen isn't
// answering (down), what the app said (h, for the list's notes and Bridge AI Screen's place), and
// whether it has said yet (known: nothing's taken as all set before it has).
export function useHandover(on = true) {
  const app = desktopApp()
  const h = useScreenHandover(on)
  const v = handoverOf(h)
  const ids = (ks) => Object.entries(HANDED).filter(([, k]) => ks.includes(k)).map(([id]) => id)
  return {
    h,
    wrong: ids([...v.instead, ...v.pending]),
    lost: ids([...v.lost, ...v.ask]),
    down: v.down,
    known: !on || typeof app?.screenHandover !== 'function' || h !== null,
  }
}

// Computer Use's own rows in the Permissions panel (PermissionsPanel.jsx), in its rows' look: items,
// setupItems(); here: this computer's own window (each is a click here); name: that computer's name;
// mine: the models of yours that can see pictures; next: the id of the first one left (its button the
// filled one); onHelper(pane): Bridge AI Screen's button, the panel's (the desktop app's hand-over,
// on to the next by itself); onChanged(): something was done, asked again; onLeave(): the box steps
// aside for Settings; noteBefore: what goes right above its first Bridge AI Screen row.
export function CuItems({ items, here, name, mine, next, onHelper, onChanged, onLeave, noteBefore = null }) {
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const app = desktopApp()
  const at = name || t('that computer')
  const doIt = async (id, fn) => {
    setErr(null)
    setBusy(id)
    try { await fn() } catch (e) { setErr(e.message) } finally { setTimeout(() => setBusy((b) => (b === id ? null : b)), 1200); onChanged?.() }
  }
  // System Settings at Bridge AI Screen's own pane: macOS asked as Bridge AI Screen first (so it's in
  // the list by name), then that pane. (Not waited on: macOS's question waits on you, and the tick
  // comes by itself.)
  const allow = (id) => doIt(id, async () => {
    const pane = id === 'access' ? 'accessibility' : 'screen'
    if (onHelper && typeof app?.screenHandoverAsk === 'function') { onHelper(pane); return }
    if (typeof app?.screenHandoverAsk === 'function') { Promise.resolve(app.screenHandoverAsk(HANDED[id])).catch(() => {}); return }
    const r = await app.permission.ask(pane).catch(() => null)
    if (r !== 'opened') await app.permission.open(pane)
  })
  const providers = () => { onLeave?.(); window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } })) }
  const seeing = mine.slice(0, 3).map((m) => m.label).join(', ') + (mine.length > 3 ? ` ${t('and {n} more', { n: mine.length - 3 })}` : '')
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
      if (x.wrong) note = t("That's on for Bridge AI, the app, which your agents run as. Turn on Bridge AI Screen in the same list instead: Bridge AI turns its own off once Bridge AI Screen has it.")
      else if (x.off === 'lost') note = t('Bridge AI Screen had this and lost it. Turn Bridge AI Screen back on in the same list.')
      // (Bridge AI Screen not answering: said once above, with Try Again; nothing to open meanwhile.)
      if (!x.done && x.off !== 'down') {
        act = here && (app?.screenHandoverAsk || app?.permission?.open) ? button(x, t('Open System Settings'), () => allow(x.id))
          : <span className="sp-setup-there">{here ? t('Turn on Bridge AI Screen in {place}.', { place: pane }) : t('Turned on at {name} itself: Bridge AI Screen, in {place}.', { name: at, place: pane })}</span>
      }
    } else {
      look = ['sparkle', 'purple']
      label = t('A model that can see pictures')
      why = x.done ? t('Yours that can: {list}.', { list: seeing }) : t('So it can read what\'s on the screen. None of your models can yet: add one from Anthropic, OpenAI or Google, say, in {place}.', { place: where('providers') })
      if (!x.done && here) act = button(x, t('Add One'), providers)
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
          {note && <span className="sp-setup-wrong" role="note"><Icon name="info" size={12} /> <span>{note}</span></span>}
          {act && <div className="sp-setup-act">{act}</div>}
          {err && busy === null && x.id === next && <p className="sp-err" role="alert"><Icon name="alert" size={13} /><span>{err}</span></p>}
        </div>
      </li>
    )
  }
  // (noteBefore: the panel's one line about Bridge AI Screen, right above its first row.)
  const first = items.findIndex((x) => x.id === 'screen' || x.id === 'access')
  return items.flatMap((x, i) => (noteBefore && i === first ? [noteBefore, row(x)] : [row(x)]))
}

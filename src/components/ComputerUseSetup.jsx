// Computer Use's setup, one list for the box's first run (ScreenPilot.jsx) and Settings › Permissions:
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
//     and says so calmly in place, with the same button; the + and ⌘⇧G way to add it, when it isn't in
//     the list.
//   model     a model of yours that can see pictures: which of yours can, or Add One (Model Providers)
//   From your phone or another computer, also what only that computer can turn on (said as done
//   there, with no button that can't work here):
//     remote    Remote Screen and Preview, so your other devices may use its screen at all
//     control   Let my other devices control this computer, with its Remote Access Password
//   (Computer Use at the computer itself needs neither: those are for your other devices.)
import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { t, tx } from '../i18n/index.js'
import { where } from './settings/search.js'
import { desktopApp } from '../permissions.js'

const PANES = { screen: tx('Screen & System Audio Recording'), access: tx('Accessibility') }
// The desktop app's names for them (desktop/owngrants.js).
const HANDED = { screen: 'screen', access: 'accessibility' }

// The rows, in order, from the server's setup and the models that can see pictures (mine). wrong: the
// ones on for Bridge AI itself rather than Bridge AI Screen (the desktop app's hand-over), not ticked.
export function setupItems(setup, mine, wrong = []) {
  if (!setup) return []
  const list = []
  if (setup.where === 'device') {
    list.push({ id: 'remote', done: !!setup.remote })
    list.push({ id: 'control', done: !!setup.control })
  }
  if ('screen' in setup) list.push({ id: 'screen', done: setup.screen === true && !wrong.includes('screen'), wrong: wrong.includes('screen') })
  if ('access' in setup) list.push({ id: 'access', done: setup.access === true && !wrong.includes('access'), wrong: wrong.includes('access') })
  list.push({ id: 'model', done: mine.length > 0 })
  return list
}

// The desktop app's hand-over (this computer's own window, a Mac): which of Screen Recording and
// Accessibility are on for Bridge AI rather than Bridge AI Screen (wrong), where Bridge AI Screen is,
// for System Settings' + (place), and whether the app has said yet (known: nothing's taken as all set
// before it has).
export function useHandover(on = true) {
  const app = desktopApp()
  const [h, setH] = useState(null)
  useEffect(() => {
    if (!on || typeof app?.screenHandover !== 'function') return undefined
    let live = true
    Promise.resolve(app.screenHandover()).then((v) => { if (live && v && typeof v === 'object') setH(v) }, () => {})
    const off = app.onScreenHandover?.((v) => { if (live && v && typeof v === 'object') setH((x) => ({ ...(x || {}), ...v })) })
    return () => { live = false; if (typeof off === 'function') off() }
  }, [on]) // eslint-disable-line react-hooks/exhaustive-deps
  const kinds = (v) => (Array.isArray(v) ? v : [])
  const onBridge = [...kinds(h?.instead), ...kinds(h?.pending)]
  return {
    wrong: Object.entries(HANDED).filter(([, k]) => onBridge.includes(k)).map(([id]) => id),
    place: typeof h?.helperPath === 'string' && h.helperPath ? h.helperPath : null,
    known: !on || typeof app?.screenHandover !== 'function' || h !== null,
  }
}

// items: setupItems(). here: this computer's own window (each is a click here); name: that computer's
// name; mine: the models of yours that can see pictures; place: where Bridge AI Screen is (+ in System
// Settings); inSettings: in Settings › Permissions (Add One goes to Model Providers there too);
// onChanged(): something was done, asked again; onLeave(): the box steps aside for Settings.
export default function ComputerUseSetup({ items, here, name, mine, place = null, inSettings = false, onChanged, onLeave }) {
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const app = desktopApp()
  const at = name || t('that computer')
  const left = items.filter((x) => !x.done)
  const next = left[0]?.id || null
  const doIt = async (id, fn) => {
    setErr(null)
    setBusy(id)
    try { await fn() } catch (e) { setErr(e.message) } finally { setTimeout(() => setBusy((b) => (b === id ? null : b)), 1200); onChanged?.() }
  }
  // System Settings at Bridge AI Screen's own pane: macOS asked as Bridge AI Screen first (so it's in
  // the list by name), then that pane. (Not waited on: macOS's question waits on you, and the tick
  // comes by itself.)
  const allow = (id) => doIt(id, async () => {
    if (typeof app?.screenHandoverAsk === 'function') { Promise.resolve(app.screenHandoverAsk(HANDED[id])).catch(() => {}); return }
    const kind = id === 'access' ? 'accessibility' : 'screen'
    const r = await app.permission.ask(kind).catch(() => null)
    if (r !== 'opened') await app.permission.open(kind)
  })
  const providers = () => { onLeave?.(); window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } })) }
  const copyPlace = () => { try { Promise.resolve(navigator.clipboard?.writeText(place)).catch(() => {}) } catch { /* not here */ } }
  const seeing = mine.slice(0, 3).map((m) => m.label).join(', ') + (mine.length > 3 ? ` ${t('and {n} more', { n: mine.length - 3 })}` : '')
  const button = (x, label, onClick) => <button type="button" className={`btn small${x.id === next ? ' primary' : ''}`} disabled={busy === x.id} onClick={onClick}>{label}</button>
  const row = (x) => {
    let label = null
    let why = null
    let act = null
    let note = null
    if (x.id === 'remote') {
      label = t('Remote Screen and Preview on {name}', { name: at })
      why = t('So your other devices may use its screen at all.')
      if (!x.done) act = <span className="sp-setup-there">{t('Turned on at {name} itself, in {place}.', { name: at, place: where('remote-screen-on') })}</span>
    } else if (x.id === 'control') {
      label = t('Control from your devices')
      why = t('So a task you start here may click and type there, with its Remote Access Password.')
      if (!x.done) act = <span className="sp-setup-there">{t('Turned on at {name} itself, in {place}, once it has a Remote Access Password.', { name: at, place: where('remote-control') })}</span>
    } else if (x.id === 'screen' || x.id === 'access') {
      label = x.id === 'screen' ? t('Screen Recording for Bridge AI Screen') : t('Accessibility for Bridge AI Screen')
      why = x.id === 'screen' ? t('So it can see your screen.') : t('So it can click and type for you. Your own mouse or keyboard pauses it.')
      const pane = t('System Settings › Privacy & Security › {pane}', { pane: t(PANES[x.id]) })
      if (x.wrong) note = t("That's on for Bridge AI, the app, which your agents run as. Turn on Bridge AI Screen in the same list instead: Bridge AI turns its own off once Bridge AI Screen has it.")
      if (!x.done) {
        act = here && (app?.screenHandoverAsk || app?.permission?.open) ? button(x, t('Open System Settings'), () => allow(x.id))
          : <span className="sp-setup-there">{here ? t('Turn on Bridge AI Screen in {place}.', { place: pane }) : t('Turned on at {name} itself: Bridge AI Screen, in {place}.', { name: at, place: pane })}</span>
      }
    } else {
      label = t('A model that can see pictures')
      why = x.done ? t('Yours that can: {list}.', { list: seeing }) : t('So it can read what\'s on the screen. None of your models can yet: add one from Anthropic, OpenAI or Google, say, in {place}.', { place: where('providers') })
      if (!x.done && here) act = button(x, t('Add One'), providers)
    }
    const state = x.done ? 'is-done' : x.id === next ? 'is-next' : 'is-later'
    return (
      <li key={x.id} className={`sp-setup-item ${state}${x.done ? ' done' : ''}`} data-item={x.id} data-done={x.done ? '1' : '0'} data-wrong={x.wrong ? '1' : undefined}>
        <span className="sp-tick" role="img" aria-label={x.done ? t('Done') : t('Not yet')}>{x.done && <Icon name="check" size={11} />}</span>
        <div className="sp-setup-body">
          <span className="sp-setup-line">
            <b>{label}</b>
            <span className="sp-setup-tag">{x.done ? t('On') : x.id === next ? t('Next') : t('Not yet')}</span>
          </span>
          {/* (Once done, only which models: the rest has nothing more to say.) */}
          {(!x.done || x.id === 'model') && <span className="sp-setup-why">{why}</span>}
          {note && <span className="sp-setup-wrong" role="note"><Icon name="info" size={12} /> <span>{note}</span></span>}
          {act && <div className="sp-setup-act">{act}</div>}
        </div>
      </li>
    )
  }
  const mac = items.some((x) => x.id === 'screen' || x.id === 'access')
  const macLeft = left.some((x) => x.id === 'screen' || x.id === 'access')
  const ready = items.length - left.length
  return (
    <section className={`sp-setup${inSettings ? ' in-settings' : ''}`} aria-label={t('Set Up Computer Use')} data-left={left.length}>
      <div className="sp-setup-top">
        <p className="sp-setup-head">{inSettings ? t('Computer Use') : t('Set Up Computer Use')}</p>
        <span className="sp-setup-count" aria-live="polite">{left.length ? t('{n} of {m} ready', { n: ready, m: items.length }) : t('All set')}</span>
      </div>
      {here && mac && macLeft && <p className="sp-setup-lead">{t('Bridge AI Screen is the helper inside Bridge AI that sees and clicks for it, so your agents never get your screen on their own. In System Settings, turn on Bridge AI Screen, not Bridge AI.')}</p>}
      <ol className="sp-setup-list">{items.map(row)}</ol>
      {here && macLeft && place && (
        <div className="sp-setup-hint sp-setup-add">
          <span>{t('Bridge AI Screen not in the list? Click + under it, press ⌘⇧G, paste {place}, and click Open.', { place })}</span>
          <button type="button" className="btn small" onClick={copyPlace}><Icon name="copy" size={12} /> {t('Copy Its Place')}</button>
        </div>
      )}
      {here && left.some((x) => x.id === 'screen') && <p className="sp-setup-hint">{t('If macOS offers Quit & Reopen, choose it: only Bridge AI Screen starts again, and this ticks by itself.')}</p>}
      {err && <p className="sp-err" role="alert"><Icon name="alert" size={13} /><span>{err}</span></p>}
    </section>
  )
}

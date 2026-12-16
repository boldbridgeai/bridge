import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import PermissionFix from '../PermissionFix.jsx'
import { usePoll, machineId, viaRelay, api } from '../../api.js'
import { KINDS, desktopApp, useFix, useRecheck } from '../../permissions.js'
import ComputerUseSetup, { setupItems, useHandover } from '../ComputerUseSetup.jsx'
import { SettingsAt } from './where.js'
import { t } from '../../i18n/index.js'

// Settings › General › Permissions: everything Bridge AI may be allowed on this computer (or on the
// computer this page is for, from your phone or another device), what each is for, whether it's on,
// and one button, the same way to allow it as anywhere else (PermissionFix). Only what applies: the
// server lists its computer's (server/fixes.js list: nothing on Linux or in Docker, where nothing
// asks), and the desktop app adds what only it asks for when this is its own window. Opening it asks
// nothing: each is looked at without asking, and the folders aren't looked at until you click.
const ORDER = Object.keys(KINDS)

// Handing the screen and the keyboard over (a Mac's desktop app: desktop/owngrants.js): while Bridge AI
// itself still has Screen Recording, Accessibility or Input Monitoring that Bridge AI Screen hasn't,
// Allow Bridge AI Screen, one step that goes through each in turn (macOS's own question, then System
// Settings at it; on to the next by itself once it's on), and how long that's been waiting once it's a
// day; one turned on for Bridge AI instead, said plainly (it keeps working, and agents could use it
// too), with the same button; one handed over that Bridge AI Screen no longer has, Allow again; one
// that seemed twice to go off for Bridge AI Screen too when it was taken off Bridge AI, asked of the
// person here (Keep It on Bridge AI, which agents could use, or Try Again: desktop/main.js
// bridge:screen-tied, which only someone at this computer can choose), and one kept so, with Clear
// Bridge AI's Entry Again; while asking, the small window beside System Settings to drag Bridge AI
// Screen from when it isn't listed, and its place as text, only once the app has checked it's the one
// built with it. Bridge AI Screen not answering, said plainly, with what's taken off meanwhile and Try
// Again; something stopping it, said; one a profile on this Mac keeps on Bridge AI, said. Show
// Details, always there: what happened
// lately, and Diagnose Bridge AI Screen (who macOS counts as responsible for it, what it and a new
// process of it may do: desktop/main.js diagnoseScreen, in logs/desktop.log too).
const HANDED = { screen: 'Screen Recording', accessibility: 'Accessibility', listen: 'Input Monitoring' }
const kindsIn = (v) => (Array.isArray(v) ? v.filter((k) => HANDED[k]) : [])
const named = (ks) => ks.map((k) => t(HANDED[k])).join(', ')
function Handover() {
  const app = desktopApp()
  const [h, setH] = useState(null)
  const [retrying, setRetrying] = useState(false)
  const [details, setDetails] = useState(false)
  const [diag, setDiag] = useState(null) // null, 'busy' or { lines }
  const [choice, setChoice] = useState(null) // null, { busy } or { why }: Keep It on Bridge AI and the rest
  useEffect(() => {
    if (typeof app?.screenHandover !== 'function') return undefined
    let live = true
    Promise.resolve(app.screenHandover()).then((v) => { if (live && v && typeof v === 'object') setH(v) }, () => {})
    const off = app.onScreenHandover?.((v) => { if (live && v && typeof v === 'object') setH((x) => ({ ...(x || {}), ...v })) })
    return () => { live = false; if (typeof off === 'function') off() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (typeof app?.screenHandover !== 'function') return null
  const pending = kindsIn(h?.pending)
  const instead = kindsIn(h?.instead).filter((k) => !pending.includes(k))
  const lost = kindsIn(h?.lost).filter((k) => !pending.includes(k) && !instead.includes(k))
  // (Something keeps taking it from Bridge AI Screen: said in place of instead or lost for those.)
  const taken = kindsIn(h?.taken).filter((k) => instead.includes(k) || lost.includes(k))
  const insteadOnly = instead.filter((k) => !taken.includes(k))
  const lostOnly = lost.filter((k) => !taken.includes(k))
  const managed = kindsIn(h?.managed)
  const tied = kindsIn(h?.tied)
  const ask = kindsIn(h?.ask).filter((k) => !tied.includes(k))
  const down = !!h?.down
  const behind = !!h?.behind
  const where = typeof h?.helperPath === 'string' && h.helperPath ? h.helperPath : null
  const trouble = h?.trouble && typeof h.trouble.said === 'string' ? h.trouble : null
  const guide = h?.guide && HANDED[h.guide.at] ? h.guide : null
  const history = Array.isArray(trouble?.history) ? trouble.history : []
  const allow = (label = t('Allow Bridge AI Screen')) => <button type="button" className="btn small primary" onClick={() => Promise.resolve(app.screenHandoverAsk('all')).catch(() => {})}>{label}</button>
  const retry = () => { setRetrying(true); Promise.resolve(app.screenRestart?.()).catch(() => {}).finally(() => setRetrying(false)) }
  const diagnose = () => { setDiag('busy'); Promise.resolve(app.screenDiagnose?.()).then((v) => setDiag(v && Array.isArray(v.lines) ? v : { lines: [] }), () => setDiag({ lines: [] })) }
  const whySeparate = pending.length > 0
    ? t("Why a separate helper: macOS shares Bridge AI's own permissions with the coding agents you run. Keeping Screen Recording, Accessibility and Input Monitoring on Bridge AI Screen means only Bridge AI's own features use them, not your agents. Until you turn it on, Bridge AI keeps using its existing permission; once Bridge AI Screen is on, Bridge AI cleans up its old entry.")
    : t("Why a separate helper: macOS shares Bridge AI's own permissions with the coding agents you run. Keeping Screen Recording, Accessibility and Input Monitoring on Bridge AI Screen means only Bridge AI's own features use them, not your agents.")
  const more = (first = null) => (
    <>
      <div className="perm-handover-acts">
        {first}
        {(trouble || down) && <button type="button" className="btn small" disabled={retrying} onClick={retry}>{t('Try Again')}</button>}
        <button type="button" className="btn small" aria-expanded={details} onClick={() => setDetails((d) => !d)}>{details ? t('Hide Details') : t('Show Details')}</button>
      </div>
      {details && <>
        <p className="muted small perm-handover-why">{whySeparate}</p>
        {history.length > 0 && <ul className="perm-handover-log">{history.slice(0, 10).map((x, i) => <li key={i}><span className="muted">{new Date(x.at).toLocaleTimeString()}</span> {String(x.said || '')}</li>)}</ul>}
        {typeof app.screenDiagnose === 'function' && <button type="button" className="btn small" disabled={diag === 'busy'} onClick={diagnose}>{t('Diagnose Bridge AI Screen')}</button>}
        {diag && diag !== 'busy' && <ul className="perm-handover-log perm-diag" data-diag={diag.lines.length}>{diag.lines.map((l, i) => <li key={i}>{String(l)}</li>)}</ul>}
      </>}
    </>
  )
  // (One choice for all of them at once: one Touch ID or password for the whole of it.)
  const choose = (kinds, choice) => { setChoice({ busy: true }); Promise.resolve(app.screenTied?.(kinds, choice)).catch(() => null).then((r) => setChoice(r?.ok ? null : { why: r?.why || t('That didn\'t go through. Try again in a moment.') })) }
  const quiet = !pending.length && !lost.length && !instead.length && !managed.length && !tied.length && !ask.length && !down && !behind && !trouble
  const asking = pending.length > 0 || instead.length > 0 || lost.length > 0
  if (quiet) {
    return (
      <div className="perm-helper" data-handover="">
        <p className="muted small">{t('Bridge AI Screen handles meeting slides and speaker names, dictation paste, and Remote Screen on this Mac.')}</p>
        {more()}
      </div>
    )
  }
  return (
    <div className="perm-handover" data-handover={pending.join(',')} data-lost={lost.join(',')} data-instead={instead.join(',')} data-taken={taken.join(',')} data-tied={tied.join(',')} data-ask={ask.join(',')} data-down={down ? '1' : ''} data-trouble={trouble ? trouble.why : ''} data-guide={guide ? guide.at : ''}>
      {down && <>
        <b>{t("Bridge AI Screen isn't answering")}</b>
        <p>{t("Meeting capture, dictation paste and Remote Screen need it. Until it answers, Bridge AI takes Screen Recording, Accessibility and Input Monitoring off itself too, so agents can't use them. Click Try Again; if it keeps happening, install Bridge AI again.")}</p>
      </>}
      {ask.length > 0 && <div className="perm-handover-ask">
        <b>{t('Keep {what} on Bridge AI?', { what: named(ask) })}</b>
        <p>{t("Twice, as Bridge AI turned {what} off for itself, Bridge AI Screen lost it too. Either this Mac ties the two, or another program on this Mac reset Bridge AI Screen's at that same moment. Bridge AI can keep it on for itself, so meeting capture, dictation and Remote Screen keep working, but agents you run could use it too; you confirm with Touch ID or your password. Or it can try again.", { what: named(ask) })}</p>
        <div className="perm-handover-acts">
          <button type="button" className="btn small" disabled={!!choice?.busy} onClick={() => choose(ask, 'keep')}>{t('Keep It on Bridge AI (agents could use it)')}</button>
          <button type="button" className="btn small" disabled={!!choice?.busy} onClick={() => choose(ask, 'again')}>{t('Try Again')}</button>
        </div>
        {choice?.why && <p className="muted small">{choice.why}</p>}
      </div>}
      {trouble && <>
        <b>{trouble.n > 1 ? t('Bridge AI Screen keeps stopping') : t('Bridge AI Screen stopped')}</b>
        <p>{trouble.said} {t('Meeting capture, dictation paste and Remote Screen need it.')}</p>
      </>}
      {pending.length > 0 && <>
        <b>{t('Turn on Bridge AI Screen')}</b>
        <p>{t("Bridge AI uses Bridge AI Screen to capture slides and see who's speaking in meetings, paste what you dictate, and show this Mac on your phone. Allow it once so those features keep working smoothly.")}</p>
        {h?.stuck && <p className="muted">{t('Waiting since {when}.', { when: new Date(h.since).toLocaleString() })}</p>}
      </>}
      {taken.length > 0 && <>
        <b>{t('{what} keeps turning off for Bridge AI Screen', { what: named(taken) })}</b>
        <p>{t("Bridge AI Screen lost {what} more than once in the last hour. Check what's resetting permissions on this Mac, then turn Bridge AI Screen back on.", { what: named(taken) })}</p>
      </>}
      {insteadOnly.length > 0 && <>
        <b>{t('Turn on Bridge AI Screen instead')}</b>
        <p>{t('{what} is on for Bridge AI, so meeting capture, dictation and Remote Screen keep working with it for now, and agents you run could use it too. Allow Bridge AI Screen to move it over; Bridge AI clears its own entry once Bridge AI Screen has it.', { what: named(insteadOnly) })}</p>
      </>}
      {lostOnly.length > 0 && <>
        <b>{t('Turn {what} back on for Bridge AI Screen', { what: named(lostOnly) })}</b>
        <p>{t('Allow Bridge AI Screen again so meeting capture, dictation and Remote Screen can use {what}.', { what: named(lostOnly) })}</p>
      </>}
      {behind && <p className="muted small perm-handover-behind">{t('What you cleared isn\'t saved with Bridge AI Screen yet, so it may come back. Bridge AI keeps trying.')}</p>}
      {tied.length > 0 && <div className="perm-handover-ask">
        <b>{t('{what} stays on for Bridge AI, as you chose', { what: named(tied) })}</b>
        <p>{t('Agents you run could use it too. Clear Bridge AI\'s Entry Again to have Bridge AI take it off itself once Bridge AI Screen has it.')}</p>
        <div className="perm-handover-acts"><button type="button" className="btn small" disabled={!!choice?.busy} onClick={() => choose(tied, 'clear')}>{t('Clear Bridge AI\'s Entry Again')}</button></div>
      </div>}
      {asking && (guide
        ? <p className="muted">{t("Now: {what}. Turn on the Bridge AI Screen switch in System Settings — this continues automatically once it's on.", { what: t(HANDED[guide.at]) })}</p>
        : <p className="muted">{t('Quick setup for {what}.', { what: named([...pending, ...instead, ...lost]) })}</p>)}
      {pending.length > 0 && <p className="muted small">{t('Until then Bridge AI keeps using its own permission, which agents you run could use too.')}</p>}
      {asking && where && <p className="muted small perm-handover-add">{t('Bridge AI Screen not in the list? Drag it from the small window beside System Settings into the list. It\'s at {place}.', { place: where })}</p>}
      {asking && h?.helperBad && <p className="muted small perm-handover-add">{t("The Bridge AI Screen in this app isn't the one built with it (its signature doesn't match), so it isn't offered. Install Bridge AI again.")}</p>}
      {managed.length > 0 && <p>{t("This Mac's management profile allows {what} for Bridge AI. Ask your administrator to allow Bridge AI Screen instead.", { what: named(managed) })}</p>}
      {more(asking ? allow(guide ? t('Open System Settings Again') : undefined) : null)}
    </div>
  )
}

// Computer Use's list, the same as its box shows the first time (ComputerUseSetup.jsx), from the same
// source (/api/screen-pilot/models): what it needs on this computer (or the one this page is for),
// each ticked by itself. Only where Computer Use can be asked about at all (this computer's window, a
// paired device).
function ComputerUse({ name }) {
  const [d, setD] = useState(null)
  const load = (fresh = false) => api(`/screen-pilot/models${fresh ? '?fresh=1' : ''}`).then(setD, () => setD(null))
  useEffect(() => { load() }, [])
  const here = d?.setup?.where === 'here'
  const handover = useHandover(here)
  const mine = (d?.models || []).filter((m) => m.id !== 'demo')
  const items = setupItems(d?.setup, mine, handover.wrong)
  const missing = items.some((x) => !x.done)
  useRecheck(() => load(true), 3000, !!d?.setup && missing)
  if (!d?.setup || d.here?.never || !items.length) return null
  return (
    <div className="st-cu-setup" data-setting="computer-use-setup">
      <ComputerUseSetup items={items} here={here} name={name} mine={mine} place={handover.place} inSettings onChanged={() => load(true)} />
    </div>
  )
}

export default function Permissions() {
  const { data } = usePoll('/fix/list', 60000)
  const { data: fix } = useFix()
  const [kinds, setKinds] = useState(null) // the desktop app's own, when this window is its own
  const [ask, setAsk] = useState(null) // { pane, n }: asked for from another device: asked here now
  const app = desktopApp()
  useEffect(() => { app?.permission?.kinds?.().then(setKinds, () => setKinds([])) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Another of your devices asked this computer to allow something (desktop/main.js brings this
  // window forward here): that one asks right away, macOS's own question when there is one.
  useEffect(() => {
    const take = () => {
      const a = window.__bridgePermAsk
      if (!a || Date.now() - a.at > 60000) return
      window.__bridgePermAsk = null
      setAsk((x) => ({ pane: a.pane, n: (x?.n || 0) + 1 }))
    }
    take()
    window.addEventListener('bridge-permission-ask', take)
    return () => window.removeEventListener('bridge-permission-ask', take)
  }, [])
  if (!data) return null
  const here = !machineId && !viaRelay
  const byPane = new Map((data.items || []).map((i) => [i.pane, i]))
  // The app's own, as the app says (it knows before the server's told).
  if (here && app) for (const k of kinds || []) if (!byPane.has(k)) byPane.set(k, { pane: k })
  let items = ORDER.filter((k) => byPane.has(k)).map((k) => byPane.get(k))
  // In a browser on this computer, the app's own aren't this page's to allow: the browser asks.
  if (here && !app) items = items.filter((i) => !KINDS[i.pane]?.app)
  if (!items.length) return null
  const device = fix?.device
  return (
    <section className="st-sec st-perms" id="permissions" data-setting="permissions">
      <h4>{t('Permissions')}</h4>
      <p className="muted small">{here
        ? t('Each is asked for the first time something needs it; nothing here asks until you click.')
        : t('What Bridge AI may use on {device}, and whether it\'s allowed there. A permission is allowed on the computer it\'s for.', { device: device || t('that computer') })}</p>
      <ComputerUse name={device || ''} />
      {here && app && <Handover />}
      {/* A restart asked for here comes back here (src/permissions.js). */}
      <SettingsAt.Provider value="permissions">
        <div className="perm-list">
          {/* The folders: looking at Desktop is what makes macOS ask, so not until you click. */}
          {items.map((i) => <PermissionFix key={i.pane} pane={i.pane} row quiet={i.pane === 'files'} initial={i.state || null} ask={ask?.pane === i.pane ? ask.n : 0} />)}
        </div>
      </SettingsAt.Provider>
      {here && fix?.app && !fix.app.desktop && fix.mac && <p className="muted small"><Icon name="info" size={12} /> {fix.app.name ? t('Bridge AI runs from {name} here, so macOS asks about {name}.', { name: fix.app.name }) : t('Bridge AI runs from a terminal here, so macOS asks about that terminal.')}</p>}
    </section>
  )
}

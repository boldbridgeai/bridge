import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import PermissionsPanel, { usePanes } from '../PermissionsPanel.jsx'
import { machineId, viaRelay, api } from '../../api.js'
import { FEATURES, desktopApp, useFix, useRecheck } from '../../permissions.js'
import { setupItems, useHandover } from '../ComputerUseSetup.jsx'
import { HANDED, named, handoverOf, statesToSay, useScreenHandover, HandoverStates } from '../ScreenHandover.jsx'
import { t } from '../../i18n/index.js'

// Settings › You › Permissions: the one Permissions panel (PermissionsPanel.jsx), everything Bridge AI
// may be allowed on this computer (or on the computer this page is for, from your phone or another
// device, read-only), what each is for, which features use it, whether it's on, and one button. Above
// it, each feature's own count (Computer Use, Dictation, Meetings, Remote Screen): picked, the panel
// is opened at that feature's rows, as it is at the feature's first use, with the rest below (Computer
// Use's with its model row). Opening it asks nothing: each is looked at without asking, and the
// folders aren't looked at until you click.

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
// Details, always there: what happened lately, and Diagnose Bridge AI Screen (who macOS counts as
// responsible for it, what it and a new process of it may do: desktop/main.js diagnoseScreen, in
// logs/desktop.log too). What needs you and Bridge AI Screen's place come from ScreenHandover.jsx,
// which Computer Use's setup shows too, so the two always say the same.
function Handover() {
  const app = desktopApp()
  const h = useScreenHandover(true)
  const [details, setDetails] = useState(false)
  const [diag, setDiag] = useState(null) // null, 'busy' or { lines }
  if (typeof app?.screenHandover !== 'function') return null
  const v = handoverOf(h)
  const { pending, instead, lost, insteadOnly, lostOnly, managed, guide, asking } = v
  const history = Array.isArray(v.trouble?.history) ? v.trouble.history : []
  const allow = (label = t('Allow Bridge AI Screen')) => <button type="button" className="btn small primary" onClick={() => Promise.resolve(app.screenHandoverAsk('all')).catch(() => {})}>{label}</button>
  const diagnose = () => { setDiag('busy'); Promise.resolve(app.screenDiagnose?.()).then((x) => setDiag(x && Array.isArray(x.lines) ? x : { lines: [] }), () => setDiag({ lines: [] })) }
  const whySeparate = pending.length > 0
    ? t("Why a separate helper: macOS shares Bridge AI's own permissions with the coding agents you run. Keeping Screen Recording, Accessibility and Input Monitoring on Bridge AI Screen means only Bridge AI's own features use them, not your agents. Until you turn it on, Bridge AI keeps using its existing permission; once Bridge AI Screen is on, Bridge AI cleans up its old entry.")
    : t("Why a separate helper: macOS shares Bridge AI's own permissions with the coding agents you run. Keeping Screen Recording, Accessibility and Input Monitoring on Bridge AI Screen means only Bridge AI's own features use them, not your agents.")
  const more = (first = null) => (
    <>
      <div className="perm-handover-acts">
        {first}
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
  const quiet = !asking && !managed.length && !statesToSay(v)
  // (Nothing to say: the panel's line at its top says what Bridge AI Screen is; here, only the
  // details, small, at the end.)
  if (quiet) return <div className="perm-helper" data-handover="">{more()}</div>
  return (
    <div className="perm-handover" data-handover={pending.join(',')} data-lost={lost.join(',')} data-instead={instead.join(',')} data-taken={v.taken.join(',')} data-tied={v.tied.join(',')} data-ask={v.ask.join(',')} data-down={v.down ? '1' : ''} data-trouble={v.trouble ? v.trouble.why : ''} data-guide={guide ? guide.at : ''}>
      <HandoverStates h={h} />
      {pending.length > 0 && <>
        <b>{t('Turn on Bridge AI Screen')}</b>
        <p>{t("Bridge AI uses Bridge AI Screen to capture slides and see who's speaking in meetings, paste what you dictate, and show this Mac on your phone. Allow it once so those features keep working smoothly.")}</p>
        {h?.stuck && <p className="muted">{t('Waiting since {when}.', { when: new Date(h.since).toLocaleString() })}</p>}
      </>}
      {insteadOnly.length > 0 && <>
        <b>{t('Turn on Bridge AI Screen instead')}</b>
        <p>{t('{what} is on for Bridge AI, so meeting capture, dictation and Remote Screen keep working with it for now, and agents you run could use it too. Allow Bridge AI Screen to move it over; Bridge AI clears its own entry once Bridge AI Screen has it.', { what: named(insteadOnly) })}</p>
      </>}
      {lostOnly.length > 0 && <>
        <b>{t('Turn {what} back on for Bridge AI Screen', { what: named(lostOnly) })}</b>
        <p>{t('Allow Bridge AI Screen again so meeting capture, dictation and Remote Screen can use {what}.', { what: named(lostOnly) })}</p>
      </>}
      {asking && (guide
        ? <p className="muted">{t("Now: {what}. Turn on the Bridge AI Screen switch in System Settings — this continues automatically once it's on.", { what: t(HANDED[guide.at]) })}</p>
        : <p className="muted">{t('Quick setup for {what}.', { what: named([...pending, ...instead, ...lost]) })}</p>)}
      {pending.length > 0 && <p className="muted small">{t('Until then Bridge AI keeps using its own permission, which agents you run could use too.')}</p>}
      {managed.length > 0 && <p>{t("This Mac's management profile allows {what} for Bridge AI. Ask your administrator to allow Bridge AI Screen instead.", { what: named(managed) })}</p>}
      {more(asking ? allow(guide ? t('Open System Settings Again') : undefined) : null)}
    </div>
  )
}

// Computer Use's own rows, from the same source as its box (/api/screen-pilot/models): Screen
// Recording and Accessibility as its server sees them, and a model that can see pictures (and from
// another device, Remote Screen and control there), each ticked by itself.
function useComputerUse(on) {
  const [d, setD] = useState(null)
  const load = (fresh = false) => api(`/screen-pilot/models${fresh ? '?fresh=1' : ''}`).then(setD, () => setD(null))
  useEffect(() => { if (on) load() }, [on]) // eslint-disable-line react-hooks/exhaustive-deps
  const here = d?.setup?.where === 'here'
  const handover = useHandover(on && here)
  const mine = (d?.models || []).filter((m) => m.id !== 'demo')
  const items = setupItems(d?.setup, mine, handover)
  useRecheck(() => load(true), 2000, on && !!d?.setup && items.some((x) => !x.done))
  const usable = !!d?.setup && !d.here?.never && items.some((x) => x.id !== 'model')
  return usable ? { items, here, mine, onChanged: () => load(true) } : null
}

// Each feature's lens: its name, picked to open the panel at what it needs. Computer Use's is where
// Set Up Computer Use (⌘K, Settings' search) lands.
const LENSES = ['computer-use', 'dictation', 'meetings', 'remote-screen']

export default function Permissions() {
  const { data: fix } = useFix()
  const [ask, setAsk] = useState(null) // { pane, n }: asked for from another device: asked here now
  const [lens, setLens] = useState(null)
  const cuRef = useRef(null)
  const app = desktopApp()
  const here = !machineId && !viaRelay
  const cu = useComputerUse(lens === 'computer-use')
  // Another of your devices asked this computer to allow something (desktop/main.js brings this
  // window forward here): that one asks right away, macOS's own question when there is one.
  useEffect(() => {
    const take = () => {
      const a = window.__bridgePermAsk
      if (!a || Date.now() - a.at > 60000) return
      window.__bridgePermAsk = null
      setLens(null)
      setAsk((x) => ({ pane: a.pane, n: (x?.n || 0) + 1 }))
    }
    take()
    window.addEventListener('bridge-permission-ask', take)
    return () => window.removeEventListener('bridge-permission-ask', take)
  }, [])
  // Set Up Computer Use found (Settings' search, ⌘K, opened at it): its lens. (Listening as soon as
  // it's drawn, and found already if it was found before that.)
  useLayoutEffect(() => {
    const el = cuRef.current
    if (!el) return undefined
    const on = () => setLens('computer-use')
    if (el.classList.contains('st-found')) on()
    el.addEventListener('st-found', on)
    return () => el.removeEventListener('st-found', on)
  })
  const panes = usePanes()
  const device = fix?.device
  const mac = app ? app.platform === 'darwin' : !!fix?.mac
  // (Nothing that applies here, Linux or Docker say: no Permissions at all, nothing asks there.)
  if (!panes?.length) return null
  return (
    <section className="st-sec st-perms" id="permissions" data-setting="permissions">
      <h4>{t('Permissions')}</h4>
      <p className="muted small">{here
        ? t('What Bridge AI can use on this computer, and why. Nothing is asked until you click; each one ticks here by itself once it\'s on.')
        : t('What Bridge AI may use on {device}, and whether it\'s allowed there. A permission is allowed on the computer it\'s for.', { device: device || t('that computer') })}</p>
      {mac && (
        <div className="perm-lenses" role="group" aria-label={t('Show what a feature needs')}>
          <button type="button" className={`perm-lens${lens ? '' : ' on'}`} aria-pressed={!lens} onClick={() => setLens(null)}>{t('All')}</button>
          {LENSES.map((f) => (
            <button key={f} type="button" ref={f === 'computer-use' ? cuRef : undefined} data-setting={f === 'computer-use' ? 'computer-use-setup' : undefined} className={`perm-lens${lens === f ? ' on' : ''}`} aria-pressed={lens === f} onClick={() => setLens((x) => (x === f ? null : f))}>{t(FEATURES[f].label)}</button>
          ))}
        </div>
      )}
      <PermissionsPanel key={lens || 'all'} focus={lens} cu={lens === 'computer-use' ? cu && { ...cu, name: device || '' } : null} at="settings" ask={ask} />
      {here && app && <Handover />}
      {here && fix?.app && !fix.app.desktop && fix.mac && <p className="muted small"><Icon name="info" size={12} /> {fix.app.name ? t('Bridge AI runs from {name} here, so macOS asks about {name}.', { name: fix.app.name }) : t('Bridge AI runs from a terminal here, so macOS asks about that terminal.')}</p>}
    </section>
  )
}

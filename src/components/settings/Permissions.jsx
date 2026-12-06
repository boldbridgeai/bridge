import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import PermissionFix from '../PermissionFix.jsx'
import { usePoll, machineId, viaRelay } from '../../api.js'
import { KINDS, desktopApp, useFix } from '../../permissions.js'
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
// day; one turned on for Bridge AI instead, said plainly, with the same button; one handed over that
// Bridge AI Screen no longer has, Allow again; something stopping Bridge AI Screen, said, with Try
// Again; one a profile on this Mac keeps on Bridge AI, said. Show Details, always there: what happened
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
  const taken = kindsIn(h?.taken).filter((k) => instead.includes(k))
  const lost = kindsIn(h?.lost).filter((k) => !pending.includes(k) && !instead.includes(k))
  const managed = kindsIn(h?.managed)
  const trouble = h?.trouble && typeof h.trouble.said === 'string' ? h.trouble : null
  const guide = h?.guide && HANDED[h.guide.at] ? h.guide : null
  const history = Array.isArray(trouble?.history) ? trouble.history : []
  const allow = (label = t('Allow Bridge AI Screen')) => <button type="button" className="btn small primary" onClick={() => Promise.resolve(app.screenHandoverAsk('all')).catch(() => {})}>{label}</button>
  const retry = () => { setRetrying(true); Promise.resolve(app.screenRestart?.()).catch(() => {}).finally(() => setRetrying(false)) }
  const diagnose = () => { setDiag('busy'); Promise.resolve(app.screenDiagnose?.()).then((v) => setDiag(v && Array.isArray(v.lines) ? v : { lines: [] }), () => setDiag({ lines: [] })) }
  const more = (first = null) => (
    <>
      <div className="perm-handover-acts">
        {first}
        {trouble && <button type="button" className="btn small" disabled={retrying} onClick={retry}>{t('Try Again')}</button>}
        <button type="button" className="btn small" aria-expanded={details} onClick={() => setDetails((d) => !d)}>{details ? t('Hide Details') : t('Show Details')}</button>
      </div>
      {details && <>
        {history.length > 0 && <ul className="perm-handover-log">{history.slice(0, 10).map((x, i) => <li key={i}><span className="muted">{new Date(x.at).toLocaleTimeString()}</span> {String(x.said || '')}</li>)}</ul>}
        {typeof app.screenDiagnose === 'function' && <button type="button" className="btn small" disabled={diag === 'busy'} onClick={diagnose}>{t('Diagnose Bridge AI Screen')}</button>}
        {diag && diag !== 'busy' && <ul className="perm-handover-log perm-diag" data-diag={diag.lines.length}>{diag.lines.map((l, i) => <li key={i}>{String(l)}</li>)}</ul>}
      </>}
    </>
  )
  const quiet = !pending.length && !lost.length && !instead.length && !managed.length && !trouble
  const asking = pending.length > 0 || instead.length > 0 || lost.length > 0
  if (quiet) {
    return (
      <div className="perm-helper" data-handover="">
        <p className="muted small">{t('Bridge AI Screen, a helper app inside Bridge AI, holds Screen Recording, Accessibility and Input Monitoring for its features, so the agents you run can\'t use them.')}</p>
        {more()}
      </div>
    )
  }
  return (
    <div className="perm-handover" data-handover={pending.join(',')} data-lost={lost.join(',')} data-instead={instead.join(',')} data-taken={taken.join(',')} data-trouble={trouble ? trouble.why : ''} data-guide={guide ? guide.at : ''}>
      {trouble && <>
        <b>{trouble.n > 1 ? t('Something keeps stopping Bridge AI Screen') : t('Bridge AI Screen stopped')}</b>
        <p>{trouble.said} {t("Bridge AI's screen and keyboard features need it.")}</p>
      </>}
      {pending.length > 0 && <>
        <b>{t('Hand the screen and keyboard to Bridge AI Screen')}</b>
        <p>{t("Bridge AI's screen and keyboard features now run in Bridge AI Screen, a helper app inside Bridge AI, so the agents you run can't use them. Until you allow it, they keep using what you allowed Bridge AI, which agents can use too. Once it's allowed, Bridge AI takes its own off.")}</p>
        {h?.stuck && <p className="muted">{t('Waiting since {when}.', { when: new Date(h.since).toLocaleString() })}</p>}
      </>}
      {instead.length > 0 && (taken.length > 0
        ? <>
          <b>{t('Something on this Mac keeps taking {what} from Bridge AI Screen', { what: named(taken) })}</b>
          <p>{t("Bridge AI Screen had it and lost it more than once in the last hour, and it's on for Bridge AI, which agents run as. Check what's running on this Mac, then turn on Bridge AI Screen again.")}</p>
        </>
        : <>
          <b>{t('Turn on Bridge AI Screen instead')}</b>
          <p>{t('{what} is on for Bridge AI, which agents run as, and off for Bridge AI Screen. Once Bridge AI Screen has it, Bridge AI takes its own off.', { what: named(instead) })}</p>
        </>)}
      {lost.length > 0 && <>
        <b>{t('Bridge AI Screen no longer has {what}', { what: named(lost) })}</b>
        <p>{t("What needs it is off until you allow it again. Bridge AI doesn't use its own instead.")}</p>
      </>}
      {asking && (guide
        ? <p className="muted">{t('Now: {what}. In System Settings, turn on Bridge AI Screen. This moves on by itself once it is.', { what: t(HANDED[guide.at]) })}</p>
        : <p className="muted">{t('One step for {what}.', { what: named([...pending, ...instead, ...lost]) })}</p>)}
      {managed.length > 0 && <p>{t("A profile on this Mac allows {what} to Bridge AI, so agents can use it too. Ask whoever manages this Mac to allow it to Bridge AI Screen instead.", { what: named(managed) })}</p>}
      {more(asking ? allow(guide ? t('Open System Settings Again') : undefined) : null)}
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

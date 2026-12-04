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
// Allow for each (macOS's own question for Bridge AI Screen, then System Settings); and one a profile
// on this Mac keeps on Bridge AI, said. Gone once there's nothing left to hand over.
const HANDED = { screen: 'Screen Recording', accessibility: 'Accessibility', listen: 'Input Monitoring' }
function Handover() {
  const app = desktopApp()
  const [h, setH] = useState(null)
  const [asked, setAsked] = useState({})
  useEffect(() => {
    if (typeof app?.screenHandover !== 'function') return undefined
    let live = true
    Promise.resolve(app.screenHandover()).then((v) => { if (live && v && typeof v === 'object') setH(v) }, () => {})
    const off = app.onScreenHandover?.((v) => { if (live && v && typeof v === 'object') setH((x) => ({ ...(x || {}), ...v })) })
    return () => { live = false; if (typeof off === 'function') off() }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const pending = Array.isArray(h?.pending) ? h.pending.filter((k) => HANDED[k]) : []
  const managed = Array.isArray(h?.managed) ? h.managed.filter((k) => HANDED[k]) : []
  if (!pending.length && !managed.length) return null
  const ask = (k) => { setAsked((a) => ({ ...a, [k]: true })); Promise.resolve(app.screenHandoverAsk(k)).catch(() => {}) }
  return (
    <div className="perm-handover" data-handover={pending.join(',')}>
      {pending.length > 0 && <>
        <b>{t('Hand the screen and keyboard to Bridge AI Screen')}</b>
        <p>{t("Bridge AI's screen and keyboard features now run in Bridge AI Screen, a helper app inside Bridge AI, so the agents you run can't use them. Until you allow it, they keep using what you allowed Bridge AI, which agents can use too. Once it's allowed, Bridge AI takes its own off.")}</p>
        {h?.helper?.why && <p className="muted">{h.helper.why}</p>}
        <div className="perm-handover-acts">
          {pending.map((k) => <button key={k} type="button" className="btn small" onClick={() => ask(k)}>{asked[k] ? t('Allow {what} again', { what: t(HANDED[k]) }) : t('Allow {what}', { what: t(HANDED[k]) })}</button>)}
        </div>
        {Object.keys(asked).length > 0 && <p className="muted">{t('In System Settings, turn on Bridge AI Screen. This card goes once it is.')}</p>}
      </>}
      {managed.length > 0 && <p>{t("A profile on this Mac allows {what} to Bridge AI, so agents can use it too. Ask whoever manages this Mac to allow it to Bridge AI Screen instead.", { what: managed.map((k) => t(HANDED[k])).join(', ') })}</p>}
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

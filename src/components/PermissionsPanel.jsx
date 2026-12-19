// The one place that says what to turn on in macOS and why: every permission Bridge AI can use on this
// computer (only what applies here: the server's list, and the desktop app's own when this is its
// window), each a row with its name, one plain line on what it's for, which features use it, whether
// it's on (ticked by itself, looked at every couple of seconds while it's off and as you come back to
// the window) and one button that opens the exact page of System Settings (PermissionFix.jsx, row).
// Nothing is asked until a button is clicked; nothing is ever turned on by Bridge AI itself.
//
// The same panel wherever permissions come up:
//   Settings › You › Permissions   all of them (settings/Permissions.jsx)
//   onboarding                     an optional step, Skip as good as Continue (Onboarding.jsx)
//   a feature's first use          opened at what it needs, the rest calmly below, gone by itself
//                                  once all of it is on, carrying on what was waiting
//                                  (PermissionsSheet.jsx; askPermissions in src/permissions.js)
//   Computer Use's box             its own rows (ComputerUseSetup.jsx CuItems: Screen Recording and
//                                  Accessibility as its server sees them, and a model that can see
//                                  pictures) first (ScreenPilot.jsx)
//   a phone or another computer    the same rows, read-only: what's on there, what's missing, and
//                                  finish on that computer
//
// On a Mac, Screen Recording, Accessibility and Input Monitoring are Bridge AI's own, like the rest:
// one row each for Bridge AI, whose button asks macOS as Bridge AI and opens System Settings at the
// exact pane, with one calm line that agents you run in Bridge AI can use them too (PermissionFix.jsx
// SHARED). Bridge AI never turns them off (desktop/owngrants.js). Bridge AI's own tools read them as
// new processes, so they tick without a restart; macOS's Quit & Reopen is fine too. Only what
// reaches Bridge AI itself after a restart (Full Disk Access, the folders) gets a Restart button,
// one for all of them.
//
//   focus    a key of FEATURES: its rows first, "n of m ready for <feature>", onReady once all are on
//   needs    exactly which rows the feature needs here (else FEATURES' needs and maybes)
//   cu       Computer Use's own rows: { items, here, name, mine, onChanged, onLeave }
//   at       'settings', 'onboarding', 'sheet' or 'box' (how much room, and what's said)
//   title    the panel's heading
import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import PermissionFix from './PermissionFix.jsx'
import { usePoll, machineId, viaRelay, api } from '../api.js'
import { KINDS, FEATURES, desktopApp, appSide, useFix, rememberReturn, keepReturn } from '../permissions.js'
import { CuItems } from './ComputerUseSetup.jsx'
import { SettingsAt } from './settings/where.js'
import { where as placeIn } from './settings/search.js'
import { t } from '../i18n/index.js'

const ORDER = Object.keys(KINDS)
// Computer Use's own rows, by the permission each is.
const CU_PANE = { screen: 'screen', access: 'accessibility' }

// The permissions that apply where this page is for: the server's list (its computer's: nothing on
// Linux or in Docker), and the desktop app's own when this is its window; in a browser on this
// computer, not the app's (the browser asks for those itself). null until the list is in.
export function usePanes() {
  const { data } = usePoll('/fix/list', 60000)
  const [kinds, setKinds] = useState(null)
  const app = desktopApp()
  useEffect(() => { app?.permission?.kinds?.().then(setKinds, () => setKinds([])) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  if (!data) return null
  const here = !machineId && !viaRelay
  const byPane = new Map((data.items || []).map((i) => [i.pane, i]))
  if (here && app) for (const k of kinds || []) if (!byPane.has(k)) byPane.set(k, { pane: k })
  let items = ORDER.filter((k) => byPane.has(k)).map((k) => byPane.get(k))
  if (here && !app) items = items.filter((i) => !KINDS[i.pane]?.app)
  return items
}

export default function PermissionsPanel({ focus = null, needs = null, cu = null, at = 'settings', title = null, onReady, ask = null, children }) {
  const items = usePanes()
  const { data: fix } = useFix()
  const here = !machineId && !viaRelay
  const app = desktopApp()
  const mac = app ? app.platform === 'darwin' : !!fix?.mac
  const [states, setStates] = useState({})
  const onState = useCallback((pane, s) => setStates((x) => (x[pane] === s ? x : { ...x, [pane]: s })), [])
  const feature = focus ? FEATURES[focus] : null
  const panes = (items || []).map((i) => i.pane)
  const byPane = new Map((items || []).map((i) => [i.pane, i]))
  // Computer Use's box: its Screen Recording and Accessibility are its own rows (as its server sees them).
  const cuOwn = new Set(cu ? Object.values(CU_PANE) : [])
  // What the feature needs here: what applies on this computer (and Accessibility, which the desktop
  // app can ask for whenever something needs it, listed or not).
  // (The desktop app's own it can ask for: listed or not, as an older app can too. What it only
  // uses when it's there, a call's sound say, only when it's listed here.)
  const appCan = (k) => here && mac && !!app && !!KINDS[k]?.app && appSide(k) != null
  const must = (needs || feature?.needs || []).filter((k) => panes.includes(k) || appCan(k))
  const maybe = needs ? [] : (feature?.maybe || []).filter((k) => panes.includes(k))
  const want = [...must, ...maybe]
  const needed = want.filter((k, i) => want.indexOf(k) === i && !cuOwn.has(k))
  const rest = panes.filter((k) => !needed.includes(k) && !cuOwn.has(k))
  // (Computer Use's box: only what's still missing, each one line and one button.)
  const box = at === 'box'
  const cuAll = cu?.items || []
  const cuItems = cuAll.filter((x) => !box || !x.done)
  const isOk = (pane) => states[pane] === 'ok' || cuAll.some((x) => CU_PANE[x.id] === pane && x.done)
  // How many are ready: the feature's, or all of them.
  const counted = focus || cu ? [...needed, ...cuAll.map((x) => x.id)] : rest
  const ready = (focus || cu ? [...needed.filter(isOk), ...cuAll.filter((x) => x.done)] : rest.filter(isOk)).length
  const left = counted.length - ready
  // (The first one left, with the filled button: only where it can be turned on, here.)
  const next = !here ? null : [...cuItems.filter((x) => !x.done && x.off !== 'down').map((x) => x.id), ...(focus || cu ? needed : rest).filter((k) => !isOk(k) && states[k] !== 'restricted' && states[k] !== 'restart')][0] || null
  const named = feature ? t(feature.label) : null

  // All of a feature's on: said, then out of the way (the caller carries on).
  const told = useRef(false)
  const known = !!items && needed.every((k) => states[k] != null)
  useEffect(() => {
    if (!focus || !onReady || told.current || !known || !counted.length || left > 0) return undefined
    told.current = true
    const id = setTimeout(() => onReady(), 700)
    return () => clearTimeout(id)
  }, [focus, known, left, counted.length]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!items) return null
  if (!needed.length && !rest.length && !cuItems.length) return null
  const rows = (list, o = {}) => list.map((k) => row(k, o))
  const screenLeft = [...needed, ...(focus || cu ? [] : rest), ...cuItems.map((x) => CU_PANE[x.id]).filter(Boolean)].includes('screen') && !isOk('screen')
  const device = fix?.device || t('that computer')
  const restarting = Object.keys(states).filter((k) => states[k] === 'restart')
  const restart = () => {
    rememberReturn(restarting[0], 'permissions')
    keepReturn()
    Promise.resolve(window.bridgeApp?.restart?.()).catch(() => {})
  }
  const missing = [...needed, ...rest].filter((k) => states[k] && states[k] !== 'ok' && states[k] !== 'restart' && states[k] !== 'restricted')
  const row = (k, { calm = false } = {}) => {
    const i = byPane.get(k) || { pane: k }
    return (
      <PermissionFix key={k} pane={k} row next={!calm && k === next} quiet={k === 'files'} initial={i.state || null} onState={onState}
        readOnly={!here} ask={ask?.pane === k ? ask.n : 0} shared={box ? 'i' : 'line'} />
    )
  }
  const count = !counted.length ? null
    : left === 0 ? (named ? t('Ready for {feature}', { feature: named }) : focus || cu ? t('All set') : t('All on'))
      : named ? t('{n} of {m} ready for {feature}', { n: ready, m: counted.length, feature: named })
        : focus || cu ? t('{n} of {m} ready', { n: ready, m: counted.length }) : t('{n} of {m} on', { n: ready, m: counted.length })
  // (The rest, folded below a feature's rows: in Settings and a feature's first use, never in
  // Computer Use's box, which says only what it needs.)
  const calmRest = (focus || cu) && rest.length > 0 && !box
  return (
    <section className={`perm-panel sp-setup at-${at}`} aria-label={title || t('Permissions')} data-left={left} data-focus={focus || ''}>
      {(title || count) && (
        <div className="sp-setup-top">
          {title && <p className="sp-setup-head">{title}</p>}
          {count && <span className="sp-setup-count" aria-live="polite">{count}</span>}
        </div>
      )}
      {children}
      {here
        ? null
        : at !== 'settings' && <p className="sp-setup-lead perm-lead">{t('What Bridge AI may use on {device}. Permissions are turned on at that computer.', { device })}</p>}
      <SettingsAt.Provider value="permissions">
        {(needed.length > 0 || cuItems.length > 0 || !calmRest) && (
          <ol className="sp-setup-list perm-list">
            {cu && <CuItems items={cuItems} here={cu.here} name={cu.name} mine={cu.mine || []} next={next} onChanged={cu.onChanged} onLeave={cu.onLeave} compact={box} task={cu.task || null} />}
            {rows((focus || cu ? needed : rest).filter((k) => !box || !isOk(k)))}
          </ol>
        )}
        {calmRest && (
          <details className="perm-rest">
            <summary>{t('Everything else Bridge AI can use here ({n})', { n: rest.length })}</summary>
            <ol className="sp-setup-list perm-list">{rows(rest, { calm: true })}</ol>
          </details>
        )}
      </SettingsAt.Provider>
      {here && mac && screenLeft && !box && <p className="sp-setup-hint perm-reopen">{t('If macOS offers Quit & Reopen, either button is fine: Bridge AI picks it up either way, and this ticks.')}</p>}
      {here && restarting.length > 0 && !box && (
        <div className="perm-restart" role="status">
          <Icon name="refresh" size={14} />
          <span>{restarting.length === 1 ? t('{what} is on. Bridge AI starts using it after a restart; your agents carry on.', { what: t(KINDS[restarting[0]].label) }) : t('{what} are on. Bridge AI starts using them after a restart; your agents carry on.', { what: restarting.map((k) => t(KINDS[k].label)).join(', ') })}</span>
          {window.bridgeApp?.restart ? <button type="button" className="btn small primary" onClick={restart}>{t('Restart Bridge AI')}</button> : <code>npm run stop && npm start</code>}
        </div>
      )}
      {!here && missing.length > 0 && (
        <div className="perm-there" role="note">
          <Icon name="laptop" size={14} />
          <span>{t('Finish on {device}: in Bridge AI there, {place}.', { device, place: placeIn('permissions') })}</span>
          {fix?.desktop?.listening && <ShowThere pane={missing[0]} device={device} />}
        </div>
      )}
    </section>
  )
}

// From a phone or another computer: that computer's window brought forward at its Permissions, asking
// for the first one missing there (server/fixes.js askHere, desktop/main.js onFixAsk).
function ShowThere({ pane, device }) {
  const [st, setSt] = useState(null) // 'told' | { error }
  const go = () => api('/fix/ask-here', { method: 'POST', body: { pane } }).then(() => setSt('told'), (e) => setSt({ error: e.message }))
  if (st === 'told') return <span className="muted small">{t('Asked. Answer on {device}; this ticks when it\'s on.', { device })}</span>
  return (
    <>
      <button type="button" className="btn small" onClick={go}>{t('Open It on {device}', { device })}</button>
      {st?.error && <span className="error-text small">{st.error}</span>}
    </>
  )
}

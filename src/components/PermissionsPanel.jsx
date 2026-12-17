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
// Bridge AI Screen, on a Mac: Screen Recording, Accessibility and Input Monitoring are the helper's
// inside Bridge AI, never Bridge AI's own (agents run as Bridge AI: desktop/owngrants.js), said in
// one line right above the first of their rows, only while one is left. Their button is the
// desktop app's hand-over (desktop/main.js screen-handover-ask: macOS asked as Bridge AI Screen,
// System Settings at the pane, the signed tile beside it to drag it in from); once one is on,
// the next one a feature needs is asked by itself. macOS's Quit & Reopen for it
// restarts only Bridge AI Screen, and Bridge AI starts it again by itself either way, so that's said
// plainly; only what reaches Bridge AI itself after a restart (Full Disk Access, the folders) gets a
// Restart button, one for all of them.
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
import { KINDS, FEATURES, HELPER_KIND, desktopApp, appSide, useFix, rememberReturn, keepReturn } from '../permissions.js'
import { CuItems } from './ComputerUseSetup.jsx'
import { useScreenHandover, handoverOf, HandoverStates, HelperPlace } from './ScreenHandover.jsx'
import { SettingsAt } from './settings/where.js'
import { where as placeIn } from './settings/search.js'
import { t } from '../i18n/index.js'

const ORDER = Object.keys(KINDS)
const HELPER = new Set(['screen', 'accessibility', 'input-monitoring'])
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
  const h = useScreenHandover(here && mac)
  const v = handoverOf(h)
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
  const cuItems = cu?.items || []
  const isOk = (pane) => states[pane] === 'ok' || cuItems.some((x) => CU_PANE[x.id] === pane && x.done)
  // How many are ready: the feature's, or all of them.
  const counted = focus || cu ? [...needed, ...cuItems.map((x) => x.id)] : rest
  const ready = (focus || cu ? [...needed.filter(isOk), ...cuItems.filter((x) => x.done)] : rest.filter(isOk)).length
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

  // Bridge AI Screen's button: the desktop app's hand-over for that one; once it's on, the next one
  // this panel is for is asked by itself, as the hand-over goes on to the next (only after a click
  // here, and for five minutes).
  const canHand = here && mac && typeof app?.screenHandoverAsk === 'function'
  const chain = useRef(null) // { at, left, until }
  const handOver = (pane) => { Promise.resolve(app.screenHandoverAsk(HELPER_KIND[pane])).catch(() => {}) }
  const onHelper = canHand ? (pane) => {
    const order = [...cuItems.filter((x) => CU_PANE[x.id]).map((x) => CU_PANE[x.id]), ...(focus ? needed : [])].filter((k) => HELPER.has(k))
    chain.current = { at: pane, left: order.filter((k) => k !== pane), until: Date.now() + 5 * 60_000 }
    handOver(pane)
  } : null
  useEffect(() => {
    const c = chain.current
    if (!c || !isOk(c.at)) return
    if (Date.now() > c.until) { chain.current = null; return }
    const nxt = c.left.find((k) => !isOk(k))
    if (!nxt) { chain.current = null; return }
    chain.current = { ...c, at: nxt, left: c.left.filter((k) => k !== nxt) }
    handOver(nxt)
  }) // (each render: a tick is a new state)

  if (!items) return null
  if (!needed.length && !rest.length && !cuItems.length) return null
  // (Not on for Bridge AI Screen yet: off, or on for Bridge AI itself still, or lost.)
  const moving = [...v.pending, ...v.instead, ...v.lost].map((k) => Object.keys(HELPER_KIND).find((p) => HELPER_KIND[p] === k))
  const helperLeft = [...needed, ...(focus || cu ? [] : rest), ...cuItems.map((x) => CU_PANE[x.id]).filter(Boolean)].some((k) => HELPER.has(k) && (!isOk(k) || moving.includes(k)))
  // Bridge AI Screen, said in one line right above the first of its rows in a list, and only while
  // one of them there is left to turn on here (nowhere else: the other rows have nothing to do with
  // it; it names none of them).
  const helperOff = (k) => HELPER.has(k) && (!isOk(k) || moving.includes(k))
  const screenNote = <li key="screen-note" className="perm-screen-note" role="note"><Icon name="info" size={12} /><span>{t('Turn on Bridge AI Screen, not Bridge AI: the helper that sees and clicks.')}</span></li>
  const cuNote = here && mac && cuItems.some((x) => CU_PANE[x.id] && (!x.done || moving.includes(CU_PANE[x.id])))
  const shownFirst = focus || cu ? needed : rest
  const withNote = (list, may, o = {}) => {
    const at = may && here && mac && list.some(helperOff) ? list.findIndex((k) => HELPER.has(k)) : -1
    return list.flatMap((k, i) => (i === at ? [screenNote, row(k, o)] : [row(k, o)]))
  }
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
    const kind = HELPER_KIND[k]
    const note = !HELPER.has(k) || !here ? null
      : v.instead.includes(kind) ? t("That's on for Bridge AI, the app, which your agents run as. Turn on Bridge AI Screen in the same list instead: Bridge AI turns its own off once Bridge AI Screen has it.")
        : v.lost.includes(kind) ? t('Bridge AI Screen had this and lost it. Turn Bridge AI Screen back on in the same list.')
          : v.pending.includes(kind) ? t('On for Bridge AI for now, which your agents could use too. Turn on Bridge AI Screen to move it over.') : null
    return (
      <PermissionFix key={k} pane={k} row next={!calm && k === next} quiet={k === 'files'} initial={i.state || null} onState={onState}
        onHelper={HELPER.has(k) ? onHelper : null} readOnly={!here} note={note} ask={ask?.pane === k ? ask.n : 0} />
    )
  }
  const count = !counted.length ? null
    : left === 0 ? (named ? t('Ready for {feature}', { feature: named }) : focus || cu ? t('All set') : t('All on'))
      : named ? t('{n} of {m} ready for {feature}', { n: ready, m: counted.length, feature: named })
        : focus || cu ? t('{n} of {m} ready', { n: ready, m: counted.length }) : t('{n} of {m} on', { n: ready, m: counted.length })
  const calmRest = (focus || cu) && rest.length > 0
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
      {here && mac && at !== 'settings' && <HandoverStates h={h} compact />}
      <SettingsAt.Provider value="permissions">
        {(needed.length > 0 || cuItems.length > 0 || !calmRest) && (
          <ol className="sp-setup-list perm-list">
            {cu && <CuItems items={cuItems} here={cu.here} name={cu.name} mine={cu.mine || []} next={next} onHelper={onHelper} onChanged={cu.onChanged} onLeave={cu.onLeave} noteBefore={cuNote ? screenNote : null} />}
            {withNote(focus || cu ? needed : rest, !cuNote)}
          </ol>
        )}
        {calmRest && (
          <details className="perm-rest">
            <summary>{t('Everything else Bridge AI can use here ({n})', { n: rest.length })}</summary>
            <ol className="sp-setup-list perm-list">{withNote(rest, !cuNote && !shownFirst.some((k) => HELPER.has(k)), { calm: true })}</ol>
          </details>
        )}
      </SettingsAt.Provider>
      {here && helperLeft && app && <div className="sp-setup-add"><HelperPlace h={h} /></div>}
      {here && mac && screenLeft && <p className="sp-setup-hint perm-reopen">{t('If macOS offers Quit & Reopen, either button is fine: only Bridge AI Screen restarts, Bridge AI starts it again by itself, and this ticks.')}</p>}
      {here && restarting.length > 0 && (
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

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import PermissionsPanel, { usePanes } from '../PermissionsPanel.jsx'
import { machineId, viaRelay, api } from '../../api.js'
import { FEATURES, desktopApp, useFix, useRecheck } from '../../permissions.js'
import { setupItems, useHandover } from '../ComputerUseSetup.jsx'
import { t } from '../../i18n/index.js'

// Settings › You › Permissions: the one Permissions panel (PermissionsPanel.jsx), everything Bridge AI
// may be allowed on this computer (or on the computer this page is for, from your phone or another
// device, read-only), what each is for, which features use it, whether it's on, and one button. Above
// it, each feature's own count (Computer Use, Dictation, Meetings, Remote Screen): picked, the panel
// is opened at that feature's rows, as it is at the feature's first use, with the rest below (Computer
// Use's with its model row). Opening it asks nothing: each is looked at without asking, and the
// folders aren't looked at until you click.

// Screen Recording, Accessibility and Input Monitoring are rows like the rest: Bridge AI's own, each
// with Open System Settings at its exact pane and one calm line that agents you run in Bridge AI can
// use them too. Bridge AI never turns them off (desktop/owngrants.js), so there's nothing else to say.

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
  const items = setupItems(d?.setup, mine, handover, d?.choice)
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
      {here && fix?.app && !fix.app.desktop && fix.mac && <p className="muted small"><Icon name="info" size={12} /> {fix.app.name ? t('Bridge AI runs from {name} here, so macOS asks about {name}.', { name: fix.app.name }) : t('Bridge AI runs from a terminal here, so macOS asks about that terminal.')}</p>}
    </section>
  )
}

// A feature's first use, when something it needs isn't on yet: the one Permissions panel
// (PermissionsPanel.jsx), opened at that feature's rows with how many are ready, the rest calmly
// below. Once all of it is on it says so, closes by itself and carries on what was waiting (then);
// Not Now closes it and nothing else happens. Opened by askPermissions (src/permissions.js), in this
// computer's own window only; it's the only sheet a permission ever brings up mid-work, and only the
// first time a feature is used without what it needs. Nothing in it asks macOS until a button is
// clicked.
import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import PermissionsPanel from './PermissionsPanel.jsx'
import { FEATURES, desktopApp } from '../permissions.js'
import { t } from '../i18n/index.js'
import { where } from './settings/search.js'

// ask: { feature, needs, then, n } (App.jsx, from askPermissions); onClose: put away.
export default function PermissionsSheet({ ask, onClose }) {
  const [done, setDone] = useState(false)
  const open = FEATURES[ask?.feature] && desktopApp() ? ask : null
  useEffect(() => { setDone(false) }, [ask?.n])
  useEffect(() => {
    if (!open) return undefined
    const key = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [open, onClose])
  if (!open) return null
  const f = FEATURES[open.feature]
  const close = () => onClose()
  const ready = () => {
    setDone(true)
    setTimeout(() => { onClose(); try { open.then?.() } catch { /* its own to say */ } }, 900)
  }
  return (
    <div className="modal-backdrop perm-sheet-back" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="modal perm-sheet" role="dialog" aria-modal="true" aria-labelledby="perm-sheet-title" data-feature={open.feature}>
        <header className="modal-head">
          <Icon name="shield" size={15} />
          <h3 id="perm-sheet-title">{t('Set Up {feature}', { feature: t(f.label) })}</h3>
          <button type="button" className="win-btn" onClick={close} aria-label={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <PermissionsPanel key={open.n} focus={open.feature} needs={open.needs} at="sheet" onReady={ready} ask={open.ask ? { pane: open.ask, n: 1 } : null}>
          <p className="muted small perm-sheet-lead">{t('{feature} needs these on this Mac. Each button opens the right page of System Settings, and each ticks here by itself.', { feature: t(f.label) })}</p>
        </PermissionsPanel>
        {done && <p className="perm-sheet-done" role="status"><Icon name="check" size={13} /> {t('All set. Carrying on.')}</p>}
        <footer className="modal-foot">
          <span className="muted small">{t('All of them are in {place} too.', { place: where('permissions') })}</span>
          <button type="button" className="ghost-btn" onClick={close}>{t('Not Now')}</button>
        </footer>
      </div>
    </div>
  )
}

import { useSyncExternalStore } from 'react'
import Icon from './components/Icon.jsx'
import { t } from './i18n/index.js'

// An agent with a message you've started and not sent (typed, or said while you'd gone on to another
// chat): a pencil by its name in the lists, so you find it again. The drafts are kept in this browser
// (Composer.jsx: cc-draft-<pane>), which says when one starts or ends (bridge-drafts).
const has = (id) => { try { const d = JSON.parse(localStorage.getItem(`cc-draft-${id}`)); return !!(d?.text?.trim() || d?.files?.length) } catch { return false } }
export const draftsChanged = () => window.dispatchEvent(new CustomEvent('bridge-drafts'))
const subscribe = (fn) => {
  const other = (e) => { if (!e.key || e.key.startsWith('cc-draft-')) fn() }
  window.addEventListener('bridge-drafts', fn)
  window.addEventListener('bridge-draft', fn)
  window.addEventListener('storage', other)
  return () => { window.removeEventListener('bridge-drafts', fn); window.removeEventListener('bridge-draft', fn); window.removeEventListener('storage', other) }
}
export function DraftMark({ id }) {
  const on = useSyncExternalStore(subscribe, () => has(id))
  return on ? <span className="draft-mark" role="img" title={t('A message you haven\'t sent')} aria-label={t('A message you haven\'t sent')}><Icon name="edit" size={11} /></span> : null
}

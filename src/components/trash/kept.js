import { api, refetch } from '../../api.js'
import { meetingsAt } from '../memory/open.js'
import { t } from '../../i18n/index.js'

// Recently Deleted from the page (server/trash.js): put back, deleted for good, and the way there.

const changed = () => { refetch('/trash'); refetch('/meetings') }
// Put back, in this order. keys: what a picture or a file taken out of a meeting came with (undo), to
// put it back from a page that may not see Recently Deleted. -> { done, failed }; throws when none was.
export async function restoreKept(ids, keys = null) {
  const r = await api('/trash/restore', { method: 'POST', body: { ids, ...(keys ? { keys } : {}) } })
  changed()
  if (!r.done.length) throw new Error(r.failed[0]?.error || t("Couldn't"))
  return r
}
export async function deleteKept(body) {
  const r = await api('/trash/delete', { method: 'POST', body })
  changed()
  if (r.failed.length) throw new Error(r.failed[0].error)
  return r
}

// Meetings at Recently Deleted (Meetings.jsx, its place beside Archived), from the sidebar's.
let pending = false
export const peekDeleted = () => pending || null
export const takeDeleted = () => { const p = pending; pending = false; return p || null }
export function openDeleted() {
  pending = true
  meetingsAt('list')
  window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))
  window.dispatchEvent(new CustomEvent('bridge-meetings-deleted'))
}

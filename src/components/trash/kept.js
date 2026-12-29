import { api, refetch } from '../../api.js'
import { meetingsAt } from '../memory/open.js'
import { did } from '../../undo.js'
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

// A bot with connections of its own comes back without their tokens: paused, and it says so. So is one that
// would be on a shared connection it wasn't on when it was deleted (onto).
export const botBack = (r) => (r?.onto ? t('{title} is back, paused: it\'s now on {connection}, which it wasn\'t on before. To let it answer there, press Resume in its Settings.', { title: r.title, connection: r.onto.join(', ') }) : r?.connect ? t('{title} is back, paused. Connect it again in its Settings, then press Resume.', { title: r.title }) : null)
// Deleted (path: what the server deletes it by), and said so in the note with Undo, and for ⌘Z
// (undo.js). The key it came with (undo) puts back that one, where it was deleted. changed: what to look
// at again, each time. pathOf(r): where it is once it's back, when that can differ (a routine's id, a
// whiteboard's name). back(r): what's said once it is, when there's more to it. A Bridge AI from before
// this one deletes it for good: said, with nothing to undo, or what it could put back (older(r)).
// text(r): what's said in place of "Deleted …", when there's more to it.
export async function removeKept(path, name, { changed = () => {}, pathOf = () => path, back = () => null, older = () => null, text = () => null } = {}) {
  let last = await api(path, { method: 'DELETE' })
  let at = path
  refetch('/trash')
  await changed()
  did({
    text: text(last) || t('Deleted {title}.', { title: name }),
    back: t('{title} is back.', { title: name }),
    ...(last?.kept && last.undo ? {
      undo: async () => { const r = await restoreKept([last.kept], { [last.kept]: last.undo }); at = pathOf(r.done[0]); await changed(r.done[0]); return back(r.done[0]) || undefined },
      redo: async () => { last = await api(at, { method: 'DELETE' }); refetch('/trash'); await changed() },
    } : older(last) ? { undo: async () => { await older(last)(); await changed(last) } } : {}),
  })
  return last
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

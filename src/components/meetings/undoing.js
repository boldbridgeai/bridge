import { api, refetch } from '../../api.js'
import { did } from '../../undo.js'
import { say } from '../../settled.jsx'
import { restoreKept } from '../trash/kept.js'
import { t } from '../../i18n/index.js'

// What's done to meetings that Undo and ⌘Z take back (undo.js): deleted (Recently Deleted has them),
// archived, moved to a folder, combined, merged, separated, a meeting added to a combined one or taken
// out of it, a picture or a file taken out. Each is said in the note, and put back as it was.

const enc = encodeURIComponent
export async function bulk(ids, action, more = {}) {
  const r = await api('/meetings/bulk', { method: 'POST', body: { ids, action, ...more } })
  refetch('/meetings')
  if (!r.done.length) throw new Error(r.failed[0]?.error || t("Couldn't"))
  return r
}
const failed = (r) => { const f = r.failed?.length; return f ? ` ${f === 1 ? t("{n} meeting couldn't: {error}", { n: f, error: r.failed[0].error }) : t("{n} meetings couldn't: {error}", { n: f, error: r.failed[0].error })}` : '' }
const those = (items, r) => items.filter((x) => r.done.includes(x.id))
const isBack = (items) => (items.length === 1 ? t('{title} is back.', { title: items[0].title }) : t('{n} meetings are back.', { n: items.length }))

// r: the server's answer to deleting them ({ done, failed, kept }; no kept: a Bridge AI from before
// Recently Deleted, where it's for good, and there's nothing to undo).
export function didDelete(items, r) {
  const gone = those(items, r)
  if (!gone.length) return
  const one = gone.length === 1 ? gone[0] : null
  const text = (one ? (one.parts ? t('Separated. Its meetings are as they were.') : t('Deleted {title}.', { title: one.title })) : t('Deleted {n} meetings.', { n: gone.length })) + failed(r)
  let kept = r.kept
  let ids = gone.map((x) => x.id)
  did({
    text,
    back: isBack(gone),
    ...(kept?.length ? {
      undo: async () => {
        // (The last one first: a combined meeting after the meetings in it.)
        const x = await restoreKept([...kept].reverse())
        ids = x.done.map((y) => y.meeting)
        if (x.failed.length) return `${x.done.length === 1 ? t('{n} meeting is back.', { n: 1 }) : t('{n} meetings are back.', { n: x.done.length })} ${x.failed[0].error}`
        return undefined
      },
      redo: async () => { const x = await bulk(ids, 'delete'); kept = x.kept },
    } : {}),
  })
}

const archivedSaid = (items) => (items.length === 1 ? t("Archived {title}. It's under Archived, and left out of search.", { title: items[0].title }) : t('Archived {n} meetings.', { n: items.length }))
const listedSaid = (items) => (items.length === 1 ? t('{title} is back in the list.', { title: items[0].title }) : t('{n} meetings back in the list.', { n: items.length }))
export function didArchive(items, r, on) {
  const them = those(items, r)
  if (!them.length) return
  const ids = them.map((x) => x.id)
  did({ text: (on ? archivedSaid(them) : listedSaid(them)) + failed(r), back: on ? listedSaid(them) : archivedSaid(them), undo: () => bulk(ids, on ? 'unarchive' : 'archive').then(() => {}), redo: () => bulk(ids, on ? 'archive' : 'unarchive') })
}

// items: as they were, each with the folder it was in.
export function didFolder(items, r, folder) {
  const them = those(items, r)
  if (!them.length) return
  const was = new Map()
  for (const x of them) was.set(x.folder || null, [...(was.get(x.folder || null) || []), x.id])
  did({
    text: (folder ? t('In {folder}.', { folder }) : t('Out of its folder.')) + failed(r),
    back: them.length === 1 ? t('{title} is back where it was.', { title: them[0].title }) : t('{n} meetings are back where they were.', { n: them.length }),
    undo: async () => { for (const [f, ids] of was) await bulk(ids, 'folder', { folder: f }) },
    redo: () => bulk(them.map((x) => x.id), 'folder', { folder }),
  })
}
// A folder renamed: list, every meeting as it was.
export function didRenameFolder(list, from, to) {
  const ids = (list || []).filter((x) => x.folder === from).map((x) => x.id)
  if (!ids.length) return
  did({ text: t('Renamed to {folder}.', { folder: to }), back: t('The folder is {folder} again.', { folder: from }), undo: () => bulk(ids, 'folder', { folder: from }).then(() => {}), redo: () => bulk(ids, 'folder', { folder: to }) })
}

// Combined: m, the new one. may: whether this page may delete (and so separate) one.
export function didCombine(m, n, may) {
  const text = t('Combined {n} meetings into "{title}". Each one stays as it is.', { n, title: m.title })
  let kept = null
  did({ text, back: t('Separated. Its meetings are as they were.'), ...(may ? { undo: async () => { kept = (await bulk([m.id], 'delete')).kept }, redo: () => restoreKept([...kept].reverse()) } : {}) })
}
// Merged: r, the meeting they're one of now; its last merge is this one.
export function didMerge(r) {
  const text = t('Merged into {title}. Separate on its page puts them back as two, for 7 days.', { title: r.title })
  const last = (r.merged || []).at(-1)
  if (!last?.kept) { say(text); return }
  let two = [r.id, last.id]
  did({
    text,
    back: t('Separated: {title} is a meeting of its own again.', { title: last.title }),
    undo: async () => { const x = await api(`/meetings/${enc(r.id)}/separate`, { method: 'POST', body: { id: last.id } }); refetch('/meetings'); two = [r.id, x.separated] },
    redo: async () => { await api(`/meetings/${enc(two[0])}/merge`, { method: 'POST', body: { id: two[1] } }); refetch('/meetings') },
  })
}
// Separate, on a merged meeting's page: into two again; Undo merges them.
export function didSeparate(id, other, title) {
  did({
    text: t('Separated: {title} is a meeting of its own again.', { title }),
    back: t('Merged into one meeting again.'),
    undo: async () => { await api(`/meetings/${enc(id)}/merge`, { method: 'POST', body: { id: other } }); refetch('/meetings') },
    redo: async () => { await api(`/meetings/${enc(id)}/separate`, { method: 'POST', body: { id: other } }); refetch('/meetings') },
  }, { quiet: true })
}

// In a combined meeting: one more (on), or one taken out. r: the server's answer (separated: it was
// one of the last two, and the combined meeting is in Recently Deleted: kept, undo).
export function didPart(id, p, on, r) {
  const add = async () => { await api(`/meetings/${enc(id)}/parts`, { method: 'POST', body: { id: p.id } }); refetch('/meetings') }
  const out = async () => { const x = await api(`/meetings/${enc(id)}/parts/${enc(p.id)}`, { method: 'DELETE' }); refetch('/meetings'); if (x.kept) last = x }
  let last = r?.kept ? r : null
  const again = async () => { if (last) { const x = last; last = null; await restoreKept([x.kept], { [x.kept]: x.undo }) } else await add() }
  const [inIt, outOfIt] = [t('Added {title}.', { title: p.title }), r?.separated ? t('Separated. Its meetings are as they were.') : t('Took {title} out.', { title: p.title })]
  did(on ? { text: inIt, back: outOfIt, undo: out, redo: again } : { text: outOfIt, back: r?.separated ? t('Combined again.') : inIt, undo: again, redo: out })
}

// A picture, a file or a video taken out of a meeting: remove() does it and answers { kept, undo }
// (nothing kept: a Bridge AI from before Recently Deleted). words: { text, back }.
export async function takeOut(remove, words, changed) {
  let r = await remove()
  changed?.()
  if (!r?.kept) return
  did({
    ...words,
    undo: async () => { await restoreKept([r.kept], r.undo ? { [r.kept]: r.undo } : null); changed?.() },
    redo: async () => { r = await remove(); changed?.() },
  })
}

// What you shared to Bridge AI from another app on the phone (the iPhone's share extension, Android's
// share target: mobile/), as the phone page above this one holds it for Bridge AI here
// (relay/web/shell.js bridgeRelay.shared): { id, items: [{ n, kind: 'file' | 'text' | 'link', name,
// type, size, text }], left: [{ name, size }] }. The app keeps the files until they're sent or let
// go (done); each is read from the app a part at a time (Range), so a big video never sits whole in
// memory here. None in a browser, nor on a computer.
import { useEffect, useState } from 'react'
import { t } from '../i18n/index.js'

const relayShared = (() => { try { return window.parent !== window ? window.parent.bridgeRelay?.shared || null : null } catch { return null } })()
export const canShare = !!relayShared

// The phone's own limits, the same as the apps' (mobile/) and the computer's (server/transfers.js
// PHONE_EACH): one file at most EACH; for the phone's own tools, which work on it in memory, PHONE_TOOL.
export const EACH = 2 * 1024 * 1024 * 1024
export const PHONE_TOOL = 200 * 1024 * 1024

export function useShared() {
  const [batch, setBatch] = useState(() => relayShared?.get() || null)
  useEffect(() => relayShared?.subscribe((b) => setBatch(b || null)), [])
  return batch
}
// Sent, or let go: the app deletes what it held.
export const letGo = (batch) => { if (batch) relayShared?.done(batch.id) }

// ---------- What's sent ----------
// The shared things as files: each file as the app holds it, and the words and links shared with them
// as one note (a .txt file), so they can go where a file goes.
export function filesOf(batch) {
  const files = batch.items.filter((x) => x.kind === 'file').map((x) => phoneFile(x))
  const words = batch.items.filter((x) => x.kind !== 'file')
  if (words.length) files.push(noteFile(words))
  return files
}

// A file the app holds: its name, size and kind, and its bytes read from the app when they're needed
// (slice(a, b).arrayBuffer(), as a File's are: what Transfers.jsx sends), or all of it (blob()).
function phoneFile(item) {
  const url = relayShared.url(item.n)
  const read = async (headers = {}) => {
    const r = await fetch(url, { headers, cache: 'no-store' }).catch(() => null)
    if (!r || !(r.ok || r.status === 206)) throw new Error(t('The phone can\'t read {name} any more. Share it again.', { name: item.name }))
    return r
  }
  return {
    name: item.name, size: item.size, type: item.type, phone: true, item,
    slice: (a = 0, b = item.size) => ({
      arrayBuffer: async () => {
        if (b <= a) return new ArrayBuffer(0)
        const r = await read({ Range: `bytes=${a}-${b - 1}` })
        const buf = await r.arrayBuffer()
        // (An app that sent all of it: the part asked for.)
        return r.status === 206 ? buf : buf.slice(a, b)
      },
    }),
    blob: async () => new File([await (await read()).blob()], item.name, { type: item.type }),
  }
}

// The words and links shared, as one note: named after the link's site, or its first words.
export function noteFile(words) {
  const text = words.map((x) => x.text.trim()).filter(Boolean).join('\n\n')
  const link = words.find((x) => x.kind === 'link')
  let name
  if (words.length === 1 && link) { try { name = `${t('Link')} - ${new URL(link.text.trim()).hostname.replace(/^www\./, '')}` } catch { name = t('Link') } }
  else name = text.replace(/\s+/g, ' ').replace(/[\\/:*?"<>|]+/g, '').trim().split(' ').slice(0, 6).join(' ').slice(0, 48) || t('Note')
  const file = new File([`${text}\n`], `${name}.txt`, { type: 'text/plain' })
  file.words = words
  return file
}

// What's shared, in a few words: "3 pictures", "Contract.pdf", "A link".
export function whatOf(batch) {
  const items = batch?.items || []
  const files = items.filter((x) => x.kind === 'file')
  if (items.length === 1) return items[0].kind === 'link' ? t('A link') : items[0].kind === 'text' ? t('Some words') : items[0].name
  if (files.length === items.length && files.every((x) => /^image\//.test(x.type))) return t('{n} pictures', { n: files.length })
  if (files.length === items.length && files.every((x) => /^video\//.test(x.type))) return t('{n} videos', { n: files.length })
  return files.length === items.length ? t('{n} files', { n: files.length }) : t('{n} things', { n: items.length })
}

// What you shared to Bridge AI from another app on the phone (the iPhone's share extension, Android's
// share target: mobile/), as the phone page above this one holds it for Bridge AI here
// (relay/web/shell.js bridgeRelay.shared): { id, items: [{ n, kind: 'file' | 'text' | 'link', name,
// type, size, text }], left: [{ name, size }] }. The app keeps the files until they're sent or let
// go (done); each is read from the app a part at a time (Range), so a big video never sits whole in
// memory here. None in a browser, nor on a computer.
//
// The page of the phone's own tools the apps bundle (src/phonetools, opened with what you shared when
// no computer is paired, or with Open in Tools on the phone page) has no phone page above it: there
// the app gives it the same batch itself (bridgeNative.shared on iPhone, bridgeAndroid.shared() on
// Android), serves its files at the same /_relay/shared/<id>/<n> on that page's own address, and is
// told the same way when they've gone (OnPhone.jsx).
import { useEffect, useState } from 'react'
import { t } from '../i18n/index.js'

const relayShared = (() => { try { return window.parent !== window ? window.parent.bridgeRelay?.shared || null : null } catch { return null } })()

// The phone's own limits, the same as the apps' (mobile/) and the computer's (server/transfers.js
// PHONE_EACH): one file at most EACH; for the phone's own tools, which work on it in memory, PHONE_TOOL.
export const EACH = 2 * 1024 * 1024 * 1024
export const PHONE_TOOL = 200 * 1024 * 1024

export function useShared() {
  const [batch, setBatch] = useState(() => source?.get() || null)
  useEffect(() => source?.subscribe((b) => setBatch(b || null)), [])
  return batch
}
// Sent, or let go: the app deletes what it held.
export const letGo = (batch) => { if (batch) source?.done(batch.id) }

// ---------- From the app itself (the page of the phone's own tools) ----------
// Only where the app says it holds something for this page: the iPhone app puts shared in its
// bridgeNative, the Android app gives shared() and sharedDone() (to that page and the phone page
// alone). Checked as the phone page checks it (relay/web/shell.js sharedOf): names, types and
// words come from another app.
const SHARED_ID = /^[A-Za-z0-9_-]{8,64}$/
const cut = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '')
function sharedOf(b) {
  if (!b || typeof b !== 'object' || !SHARED_ID.test(String(b.id || ''))) return null
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 100).map((x, i) => ({
    n: Number.isSafeInteger(x?.n) ? x.n : i,
    kind: ['file', 'text', 'link'].includes(x?.kind) ? x.kind : 'file',
    name: cut(x?.name, 255) || 'file',
    type: cut(x?.type, 120) || 'application/octet-stream',
    size: Number.isSafeInteger(x?.size) && x.size >= 0 ? x.size : 0,
    text: cut(x?.text, 100000),
  })).filter((x) => x.kind === 'file' || x.text)
  const left = (Array.isArray(b.left) ? b.left : []).slice(0, 100).map((x) => ({ name: cut(x?.name, 255) || 'file', size: Number(x?.size) || 0, why: cut(x?.why, 40) || 'big' }))
  return items.length || left.length ? { id: b.id, items, left } : null
}
function fromApp() {
  const ios = window.bridgeNative && typeof window.bridgeNative.post === 'function' && 'shared' in window.bridgeNative ? window.bridgeNative : null
  const android = typeof window.bridgeAndroid?.shared === 'function' && typeof window.bridgeAndroid?.sharedDone === 'function' ? window.bridgeAndroid : null
  if (!ios && !android) return null
  let held = sharedOf(ios ? ios.shared : (() => { try { return JSON.parse(android.shared() || 'null') } catch { return null } })())
  const subs = new Set()
  const tell = () => { for (const fn of [...subs]) fn(held) }
  // (The app opens the page again with what's shared next; this hears it too, should it call.)
  window.bridgeShared = (b) => { held = sharedOf(b); tell() }
  return {
    get: () => held,
    subscribe: (fn) => { subs.add(fn); return () => { subs.delete(fn) } },
    url: (n) => (held ? `/_relay/shared/${held.id}/${Math.max(0, Number(n) | 0)}` : null),
    done: (id) => {
      if (!held || held.id !== id) return
      held = null
      if (ios) ios.post({ type: 'shared-done', id })
      else android.sharedDone(id)
      tell()
    },
  }
}
const appShared = (() => { try { return window.parent === window ? fromApp() : null } catch { return null } })()
const source = relayShared || appShared
// Bridge AI in the phone page's frame takes them (SharedSheet.jsx)...
export const canShare = !!relayShared
// ...or the page of the phone's own tools (OnPhone.jsx).
export const sharedOnPhone = !!appShared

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
  const url = source.url(item.n)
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

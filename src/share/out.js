// Share, on a phone: a meeting's notes, sound or video, a file in Files, a Studio document or what a
// tool made, to the phone's own share sheet (Messages, Mail, Slack, WhatsApp, Save to Files, AirDrop
// on an iPhone; Android's share sheet). The phone takes it from the computer through the relay (or
// makes it here: a meeting's notes as Word or PDF, a Studio document as PDF), and only then hands it
// to the share sheet: nothing goes anywhere until you pick where it goes there. The ways, best first:
//   the iPhone app, one of the computer's files: the app takes it over the link into a folder of its
//     own, written as it comes (never whole in memory), saying how far it's got, and Cancel deletes
//     what it has; then its share sheet, and the copy is deleted once the sheet closes
//     (mobile/ios WebViewController.save, Tunnel.save);
//   the apps, anything else: the phone's own tools' share (bridgeRelay.tools, relay/web/shell.js:
//     PhoneTools.swift, PhoneTools.kt), which writes it to a folder of the app's own for the share
//     sheet; the iPhone deletes it once the sheet closes, Android the next time something's shared.
//     It's handed over whole, or to an Android app that takes it so, a part at a time ('part'), so a
//     video of the screen never sits in memory whole, and Cancel has the app delete the parts ('drop');
//   a phone's browser that shares files (the Web Share API): read in first, with its progress, then
//     a second tap shares it (a share has to follow a tap straight away, and reading takes a while);
//   any other browser: downloaded, and said.
// An app too old for one of these says to update it. The computer's own rules for what a phone may
// take (Which Devices May Connect; the sound also Pass It's: server/index.js shareAsker) answer each
// request; what one refuses is said as it says it. Usage stats count what kind was shared and which
// way (share.meeting, share.via.app), never a name or a size.
import { viaRelay, onThisComputer } from '../api.js'
import { iosApp, androidApp, download, toIphone } from '../download.js'
import { add } from '../counts.js'
import { t } from '../i18n/index.js'
import { cleanName } from '../../shared/passit.js'

// The phone page's way to the app (null in a browser, and in an app from before the phone's own tools).
const relayTools = () => { try { const r = window.parent !== window ? window.parent.bridgeRelay : null; return typeof r?.tools === 'function' ? r.tools : null } catch { return null } }
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
// Share is offered on a phone (or a tablet): never on the computer itself, where the file is already.
export const canShareOut = () => !onThisComputer() && (viaRelay || !!iosApp || androidApp || coarse())

// A video this big is warned of first (the sound or the notes go quicker).
export const WARN = 100e6
// What a browser reads into memory to share; past it, a download (which the browser writes as it comes).
const WEB_MAX = 100 * 1024 * 1024
// What's handed to an app whole (its bytes as text over its message channel): an Android app keeps it
// all in memory as it writes it, an iPhone's much less so. One that takes parts takes more, in parts.
const WHOLE_MAX = { ios: 100 * 1024 * 1024, android: 24 * 1024 * 1024 }
const PART = 2 * 1024 * 1024

let known = null // the app's tools' caps, asked once
const capsOf = (tools) => (known ||= Promise.resolve(tools('caps')).then((c) => (c && typeof c === 'object' ? c : {}), () => ({})))

// A file the browser could share (some can share only some kinds).
function webShares(name, type) {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return false
  try { return navigator.canShare({ files: [new File([new Uint8Array(1)], name, { type: type || 'application/octet-stream' })] }) } catch { return false }
}

const toBase64 = (b) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000))
  return btoa(s)
}
const bytesOf = async (x) => (x instanceof Uint8Array ? x : x instanceof ArrayBuffer ? new Uint8Array(x) : new Uint8Array(await x.arrayBuffer()))
// What make() made: its bytes, and what it says about them (a picture left out), if it says anything.
const madeOf = async (x) => (x && !(x instanceof Uint8Array) && !(x instanceof ArrayBuffer) && !(x instanceof Blob) && 'data' in x ? { bytes: await bytesOf(x.data), note: x.note || null } : { bytes: await bytesOf(x), note: null })
const stopped = () => Object.assign(new Error('Stopped'), { name: 'AbortError' })

// Why the computer wouldn't give it, as it says it (not let in, not kept, gone).
async function refused(r) {
  const j = await r.json().catch(() => null)
  return new Error(j?.error || (r.status === 404 ? t("That file isn't there any more.") : t('Your computer answered {status}.', { status: r.status })))
}
// Ask for its first byte: what the computer says (a refusal, why), and how big it is. The sound is
// made on the computer as it's first asked for, so this is also the wait for that.
async function firstByte(url, signal) {
  const r = await fetch(url, { headers: { Range: 'bytes=0-0' }, signal })
  if (!r.ok) throw await refused(r)
  const all = /\/(\d+)\s*$/.exec(r.headers.get('content-range') || '')?.[1]
  r.body?.cancel?.().catch(() => {})
  return all ? Number(all) : Number(r.headers.get('content-length')) || 0
}
// Read it from the computer, saying how far it's got: each piece to take(), or kept and handed back.
async function read(url, { signal, onProgress, size = 0, take = null }) {
  const r = await fetch(url, { signal })
  if (!r.ok) throw await refused(r)
  const total = Number(r.headers.get('content-length')) || size
  const parts = []
  let got = 0
  const reader = r.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    got += value.byteLength
    if (take) await take(value); else parts.push(value)
    onProgress?.(got, total)
  }
  if (take) return null
  const out = new Uint8Array(got)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.byteLength }
  return out
}

// To the Android app a part at a time (each written there as it comes), then its share sheet.
async function inParts(tools, item, { signal, onProgress, size, made }) {
  const ref = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
  let at = 0
  let held = []
  let heldBytes = 0
  const send = async (force) => {
    while (heldBytes >= PART || (force && heldBytes)) {
      const chunk = new Uint8Array(Math.min(PART, heldBytes))
      let n = 0
      while (n < chunk.length) {
        const h = held[0]
        const k = Math.min(h.length, chunk.length - n)
        chunk.set(h.subarray(0, k), n)
        n += k
        if (k === h.length) held.shift(); else held[0] = h.subarray(k)
      }
      heldBytes -= chunk.length
      if (signal?.aborted) throw stopped()
      await tools('part', { ref, at, data: toBase64(chunk) })
      at += chunk.length
    }
  }
  try {
    if (made) {
      for (let i = 0; i < made.length; i += PART) { held.push(made.subarray(i, i + PART)); heldBytes += Math.min(PART, made.length - i); await send(false); onProgress?.(Math.min(made.length, i + PART), made.length) }
    } else await read(item.url, { signal, onProgress, size, take: async (v) => { held.push(v); heldBytes += v.byteLength; await send(false) } })
    await send(true)
    if (signal?.aborted) throw stopped()
    return await tools('share', { files: [{ name: item.name, type: item.type, ref }] })
  } catch (e) {
    held = []
    await Promise.resolve(tools('drop', { ref })).catch(() => {})
    throw e
  }
}

const tooBig = (item, size) => new Error(t("{name} is {size}: too big to share from this version of the app. Update the Bridge AI app, or share something smaller.", { name: item.name, size: mb(size) }))
// A file's kind by its name, for the share sheet (Android picks the apps that take it by it).
const TYPES = {
  pdf: 'application/pdf', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values',
  html: 'text/html', htm: 'text/html', json: 'application/json', zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', svg: 'image/svg+xml', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
}
export const typeOf = (name) => TYPES[/\.([^.]+)$/.exec(String(name))?.[1]?.toLowerCase()] || 'application/octet-stream'
// A name as it goes to the share sheet, and on to whoever it's sent to: as Pass It names a file (no
// folders, nothing hidden, nothing a system won't take, nothing that turns what follows round: a
// right-to-left mark makes "invoice\u202Efdp.zip" show as "invoicepiz.pdf"), its kind kept on the end.
export function shareName(name) {
  const last = String(name ?? '').split(/[\\/]/).pop()
  const m = /^(.*)\.([^.]{1,16})$/su.exec(last)
  const ext = m ? cleanName(m[2], '') : ''
  if (!m || !/^[\p{L}\p{N}]{1,12}$/u.test(ext)) return cleanName(last)
  return `${cleanName(m[1], 'File').slice(0, 120 - ext.length - 1).replace(/[.\s]+$/, '') || 'File'}.${ext}`
}
export const mb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${Math.max(1, Math.round(n / 1e6))} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)

// item: { what: 'meeting' | 'file' | 'studio' | 'result', name, type, size, and either url (one of the
// computer's files, /api/...) or make(signal) -> bytes (made here); keep(): where an iPhone app from
// before its own tools can take what's made here from instead (kept on the computer first, as Save as
// PDF does there) }. o: { signal (Cancel), onProgress(got, total), onStep(words) }.
// -> { how: 'app', cancelled } the app's share sheet has it (an iPhone's says when it closed, and
// whether anything was picked); { how: 'web', file } ready, for shareFile() on the next tap;
// { how: 'download' } downloading to this device.
export async function shareOut(item, { signal, onProgress, onStep } = {}) {
  item = { ...item, name: shareName(item.name) }
  const tools = relayTools()
  const caps = tools ? await capsOf(tools) : {}
  const appShares = !!tools && (caps.share || caps.save)
  const os = iosApp ? 'ios' : 'android'
  let size = item.size || 0
  if (item.url) {
    onStep?.('asking')
    size = (await firstByte(item.url, signal)) || size
  }
  if (signal?.aborted) throw stopped()
  // The iPhone app: the computer's file straight into the app, then its share sheet.
  if (iosApp && item.url) {
    onStep?.('reading')
    await toIphone(item.url, item.name, { signal, onProgress })
    counted(item, 'app')
    return { how: 'app', sheet: true }
  }
  if (appShares) {
    let made = null
    let note = null
    if (item.make) { onStep?.('making'); ({ bytes: made, note } = await madeOf(await item.make(signal))); size = made.length }
    if (signal?.aborted) throw stopped()
    onStep?.('reading')
    let r
    if (os === 'android' && caps.parts && size > PART) r = await inParts(tools, item, { signal, onProgress, size, made })
    else {
      if (size > WHOLE_MAX[os]) throw tooBig(item, size)
      const bytes = made || await read(item.url, { signal, onProgress, size })
      if (bytes.length > WHOLE_MAX[os]) throw tooBig(item, bytes.length)
      if (signal?.aborted) throw stopped()
      onStep?.('sheet')
      r = await tools(caps.share ? 'share' : 'save', { files: [{ name: item.name, type: item.type, data: toBase64(bytes) }] })
    }
    if (!r?.cancelled) counted(item, 'app')
    return { how: 'app', cancelled: !!r?.cancelled, done: !!r?.done, note }
  }
  // An iPhone app from before its own tools, with something made here: kept on the computer, and
  // the app takes it from there.
  if (iosApp && item.keep) {
    onStep?.('making')
    const url = await item.keep(signal)
    if (signal?.aborted) throw stopped()
    onStep?.('reading')
    await toIphone(url, item.name, { signal, onProgress })
    counted(item, 'app')
    return { how: 'app', sheet: true }
  }
  if (androidApp || (iosApp && !webShares(item.name, item.type))) throw new Error(t("This version of the Bridge AI app can't share from the phone yet. Update it, then try again."))
  // A browser: its own share sheet when it has one for files, else a download.
  const web = webShares(item.name, item.type) && size <= WEB_MAX
  if (!web && item.url && size > WEB_MAX) {
    handOver(item.url, item.name)
    counted(item, 'download')
    return { how: 'download' }
  }
  onStep?.(item.make ? 'making' : 'reading')
  const { bytes, note } = item.make ? await madeOf(await item.make(signal)) : { bytes: await read(item.url, { signal, onProgress, size }), note: null }
  if (signal?.aborted) throw stopped()
  if (web && bytes.length <= WEB_MAX) return { how: 'web', file: new File([bytes], item.name, { type: item.type || 'application/octet-stream' }), item, note }
  download(bytes, item.name, item.type || 'application/octet-stream')
  counted(item, 'download')
  return { how: 'download', note }
}

// The browser's share sheet, on a tap: { done } or { cancelled }.
export async function shareFile(ready) {
  try {
    await navigator.share({ files: [ready.file], title: ready.file.name })
    counted(ready.item, 'web')
    return { done: true }
  } catch (e) {
    if (e?.name === 'AbortError') return { cancelled: true }
    throw e
  }
}

// A big file the browser downloads itself, writing it as it comes: from the relay's page, which
// carries it from the computer (one started in its frame doesn't happen in Safari).
function handOver(url, name) {
  let w = window
  try { if (window.parent !== window && window.parent.document) w = window.parent } catch { /* not the relay's */ }
  const a = w.document.createElement('a')
  a.href = new URL(url, location.href).href
  a.download = name
  w.document.body.append(a)
  a.click()
  a.remove()
}

const counted = (item, how) => { add(`share.${['meeting', 'file', 'studio', 'result'].includes(item?.what) ? item.what : 'file'}`); add(`share.via.${how}`) }

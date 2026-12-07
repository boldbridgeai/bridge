// The phone app's own abilities, for the tools the phone runs itself: Scan Paper (VisionKit's
// document camera on iPhone, ML Kit's document scanner on Android), reading the text in a picture
// (and on iPhone a PDF's, PDFKit drawing its pages for Vision) and cutting out what's in front
// (Vision, ML Kit), reading a picture the page can't (HEIC on Android), writing one as HEIC (iPhone),
// saving or sharing what a tool made (the share sheet, Files), and copying a password so it
// leaves the clipboard after 90 seconds and never reaches your other devices. Nothing here goes off
// the phone: the app does each on the phone and answers the page.
//
// Who asks the app:
// - The page of tools bundled in the app (src/phonetools/main.jsx): iPhone's message handler, which
//   answers (webkit.messageHandlers.tools), or Android's message channel (window.bridgeTools).
// - Bridge AI's frame, from your computer: through the phone page above it (bridgeRelay.tools,
//   relay/web/shell.js), the app's own page and the only one in it the app answers.
// - Tests stand one in: window.bridgeToolsStub(op, args) -> Promise.
//
//   caps                      -> { scan, ocr, pdftext, cutout, decode, heic, save, share, copy }  what
//                                this phone can (pdftext and heic: iPhone only)
//   scan                      -> { pages: [base64 JPEG] }, or { cancelled: true }
//   ocr { data }              -> { text }                   data: the picture, base64
//   pdftext { data }          -> { text, pages, read }      data: the PDF; read: how many pages were
//                                read (the first 60 at most), of pages
//   cutout { data }           -> { data }                   a PNG, base64, see-through around it
//   decode { data }           -> { data, type }             a JPEG the page can read
//   heic { data, q }          -> { data, type }             it as HEIC, the right way up, with no
//                                details; q: quality, 0 to 1
//   save { files }            -> { done } or { cancelled }  files: [{ name, type, data }]
//   share { files }           -> the same
//   copy { text }             -> { done, clears }           clears: seconds until it's gone
// (In Bridge AI's frame, the app's own channels are there too, but the app answers only its page:
// the frame asks the page.)
const relayPage = (() => { try { return window.parent !== window && typeof window.parent.bridgeRelay?.tools === 'function' ? window.parent.bridgeRelay : null } catch { return null } })()
const ios = !relayPage && window.parent === window ? window.webkit?.messageHandlers?.tools || null : null
const android = !relayPage && window.parent === window && typeof window.bridgeTools?.postMessage === 'function' ? window.bridgeTools : null

let seq = 0
const waiting = new Map()
if (android) {
  android.onmessage = (e) => {
    let m
    try { m = JSON.parse(e.data) } catch { return }
    const w = waiting.get(m.id)
    if (!w) return
    waiting.delete(m.id)
    if (m.error) w.no(new Error(m.error))
    else w.ok(m.result)
  }
}

// Whether there's an app to ask at all (a phone's browser has none: its tools are the page's own).
export const inApp = () => !!(window.bridgeToolsStub || ios || android || relayPage)

export function call(op, args = {}) {
  if (window.bridgeToolsStub) return Promise.resolve(window.bridgeToolsStub(op, args))
  if (relayPage) return relayPage.tools(op, args)
  if (ios) return ios.postMessage({ op, ...args })
  if (android) {
    return new Promise((ok, no) => {
      const id = ++seq
      waiting.set(id, { ok, no })
      android.postMessage(JSON.stringify({ id, op, ...args }))
    })
  }
  return Promise.reject(new Error('This needs the Bridge AI app'))
}

// What this phone's app can do (asked once). {} in a browser, or from an app before these tools.
let known = null
export function caps() {
  if (!known) known = inApp() ? call('caps').then((c) => (c && typeof c === 'object' ? c : {}), () => ({})) : Promise.resolve({})
  return known
}

// ---------- Bytes, as the app takes them ----------
export function toBase64(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000))
  return btoa(s)
}
export function fromBase64(text) {
  const s = atob(String(text || ''))
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}
const blobData = async (blob) => toBase64(new Uint8Array(await blob.arrayBuffer()))

// ---------- What the tools ask ----------
export async function scan() {
  const r = await call('scan')
  if (!r || r.cancelled) return null
  return (r.pages || []).map((p) => fromBase64(p))
}
export async function readText(blob) {
  const r = await call('ocr', { data: await blobData(blob) })
  return String(r?.text || '')
}
// A PDF's text: what it has in it, and its scanned pages read. -> { text, pages, read }
export async function readPdfText(blob) {
  const r = await call('pdftext', { data: await blobData(blob) })
  return { text: String(r?.text || ''), pages: Number(r?.pages) || 0, read: Number(r?.read) || 0 }
}
export async function cutOut(blob) {
  const r = await call('cutout', { data: await blobData(blob) })
  if (!r?.data) throw new Error('The phone found nothing in front to keep.')
  return new Blob([fromBase64(r.data)], { type: 'image/png' })
}
export async function decode(blob) {
  const r = await call('decode', { data: await blobData(blob) })
  if (!r?.data) return null
  return new Blob([fromBase64(r.data)], { type: r.type || 'image/jpeg' })
}
// A picture as HEIC (the iPhone app's ImageIO).
export async function toHeic(blob, q = 0.9) {
  const r = await call('heic', { data: await blobData(blob), q })
  if (!r?.data) throw new Error('The HEIC picture couldn\'t be written.')
  return new Blob([fromBase64(r.data)], { type: 'image/heic' })
}
// What a tool made, to Files (save) or another app (share): { done } or { cancelled }.
export async function hand(op, outputs) {
  const files = await Promise.all(outputs.map(async (o) => ({ name: o.name, type: o.blob.type || 'application/octet-stream', data: await blobData(o.blob) })))
  return call(op, { files })
}
// A password to the clipboard, on this phone only and gone after 90 seconds: { done, clears }.
export const copySecret = (text) => call('copy', { text: String(text) })

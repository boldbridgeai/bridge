// pdf.js (Mozilla's PDF reader, Apache-2.0), its legacy build so older phone browsers read PDFs
// too, loaded the first time a PDF opens. Its reader runs in a worker of its own. What it reads on
// demand comes with the app (its character maps for Chinese, Japanese and Korean text that
// doesn't carry its own, the two symbol fonts, and its decoders for scanned pages' pictures), so
// nothing is fetched from anywhere else.
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { plainError } from '../../../../shared/failures.js'

const FILES = import.meta.glob([
  '/node_modules/pdfjs-dist/cmaps/*.bcmap',
  '/node_modules/pdfjs-dist/standard_fonts/Foxit{Symbol,Dingbats}.pfb',
  '/node_modules/pdfjs-dist/wasm/{openjpeg,jbig2}.wasm',
], { query: '?url', import: 'default' })
const DIRS = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' }

// What pdf.js asks for by name, from the files built in with the app.
class BuiltIn {
  async fetch({ kind, filename }) {
    const get = FILES[`/node_modules/pdfjs-dist/${DIRS[kind]}/${filename}`]
    if (!get) throw new Error(`pdf.js asked for ${filename}, which isn't built in`)
    const r = await fetch(await get())
    if (!r.ok) throw new Error(`Couldn't load ${filename} (${r.status})`)
    return new Uint8Array(await r.arrayBuffer())
  }
}

let loading = null
export function loadPdfjs() {
  loading ||= (async () => {
    const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
    lib.GlobalWorkerOptions.workerSrc = workerUrl
    // The viewer reads pdf.js from here (its own build expects it so).
    globalThis.pdfjsLib = lib
    const viewer = await import('pdfjs-dist/legacy/web/pdf_viewer.mjs')
    return { lib, viewer }
  })()
  loading.catch(() => { loading = null })
  return loading
}

// Only as much of a PDF as its first page needs, asked for in parts (the file route answers Range):
// Files' pictures of PDFs, which mustn't read a whole big file for one.
export function openPdfAt(lib, url) {
  return lib.getDocument({ url, disableAutoFetch: true, disableStream: true, rangeChunkSize: 65536, BinaryDataFactory: BuiltIn, cMapUrl: 'cmaps/', standardFontDataUrl: 'standard_fonts/', wasmUrl: 'wasm/', isEvalSupported: false })
}

// Opening a PDF's bytes (copied: pdf.js hands them to its worker), or a big one at its address (url),
// read in the parts that are shown: the pages in view, as they're scrolled to (a 64 KB part at a time,
// asked for with Range; through another computer's window or a phone, only those go). onPassword(retry,
// wrong): it's locked with a password, asked of you.
// (Each part asked for with Range here, so pdf.js never asks for the whole file first to see whether
// it can ask for parts: through a phone's link, that alone sent megabytes before it stopped.) size:
// the file's, from Studio's open. onFail(error, again): a part that didn't come (the file gone, its
// computer or the phone's link down), after trying again: pdf.js has no way to hear of it, and would
// wait for it for ever, the PDF "Opening…" or its page blank, so it's said instead. again() asks
// once more for the parts that didn't come, and the same document goes on from where it was once
// they do. (Opening it anew instead closed the one still waiting for them: pdf.js 6.5 ends that
// wait with an error, and its worker then reports one of its own, "Worker was terminated".)
export function openPdf(lib, data, { onPassword, onFail, url = null, size = 0 } = {}) {
  const ranged = url && size ? new Ranges(lib, url, size, onFail) : null
  const task = lib.getDocument({
    ...(ranged ? { range: ranged, disableAutoFetch: true, disableStream: true, rangeChunkSize: CHUNK } : url ? { url, disableAutoFetch: true, disableStream: true, rangeChunkSize: CHUNK } : { data: new Uint8Array(data.slice(0)) }),
    BinaryDataFactory: BuiltIn, cMapUrl: 'cmaps/', standardFontDataUrl: 'standard_fonts/', wasmUrl: 'wasm/',
    // (Never code a PDF carries run in the page: pdf.js draws its fonts without eval.)
    isEvalSupported: false,
  })
  if (onPassword) task.onPassword = (retry, reason) => onPassword(retry, reason === lib.PasswordResponses.INCORRECT_PASSWORD)
  return task
}
const CHUNK = 65536
// pdf.js's way in for a file read in parts by someone else: it asks for a range, this fetches it.
// A part that doesn't come is asked for twice more (a phone's link drops for a moment), then kept
// and said (onFail), once until again(): its error, with the server's words when it gave some, and
// what the fetch failed with as `offline` (the link, not the file). Once pdf.js lets it go (abort:
// the document closed), nothing more is fetched or handed to it; a part that comes as it closes,
// after it stopped waiting for it, it throws on (no reader for it), so that one's dropped.
function Ranges(lib, url, size, onFail) {
  const t = new lib.PDFDataRangeTransport(size, null)
  const lost = new Map() // begin → end, of the parts that didn't come
  let said = false
  let ended = false
  const get = (begin, end, tries = 0) => {
    if (ended) return
    fetch(url, { headers: { range: `bytes=${begin}-${end - 1}` }, credentials: 'same-origin' })
      .then(async (r) => {
        if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new Error(plainError(j?.error || '', { status: r.status })), { status: r.status }) }
        const b = new Uint8Array(await r.arrayBuffer())
        // The whole file, where a server answered without the range: the part asked for, from it.
        return r.status === 200 && b.length === size && end - begin < size ? b.subarray(begin, end) : b
      })
      .then((b) => { if (!ended) try { t.onDataRange(begin, b) } catch { /* closing: not waited for now */ } }, (e) => {
        if (ended) return
        if (tries < 2 && !(e.status >= 400 && e.status < 500)) { setTimeout(() => get(begin, end, tries + 1), 700 * (tries + 1)); return }
        lost.set(begin, end)
        if (said) return
        said = true
        onFail?.(e.status ? e : Object.assign(e, { offline: true }), again)
      })
  }
  const again = () => {
    said = false
    const parts = [...lost]
    lost.clear()
    for (const [begin, end] of parts) get(begin, end)
  }
  t.requestDataRange = (begin, end) => get(begin, end)
  t.abort = () => { ended = true; lost.clear() }
  return t
}

// The phone's own side of what you shared: its own tools (src/phonetools, when this build has them),
// and Scan Paper with its camera (the app's scanner, through the phone page: bridgeRelay.tools).
// Both are looked for here, as the sheet opens, so with neither (a build without them, an app from
// before, a browser) the sheet offers neither. The one way in from the sheet to each.
import { fits } from '../tools.js'
import { openTool } from '../components/tools/toolsapi.js'
import { PHONE_TOOL } from './shared.js'

// (Empty in a build without the phone's own tools.)
const mods = import.meta.glob('../phonetools/catalog.js')
const relayTools = (() => { try { return typeof window.parent.bridgeRelay?.tools === 'function' ? window.parent.bridgeRelay.tools : null } catch { return null } })()

// This phone, in a word, for the sheet's list: "This iPhone".
export const thisPhone = () => (/iPad/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : null)

// What the phone can do with these files: { tools: its own tools that take them, scan }.
export async function phoneSide(files) {
  let caps = {}
  if (relayTools) caps = (await relayTools('caps').catch(() => null)) || {}
  const cat = mods['../phonetools/catalog.js']
  if (!cat) return { tools: [], scan: !!caps.scan }
  const { phoneTools } = await cat()
  const names = files.map((f) => f.name)
  // (They work on a file in the phone's memory: not a big one.)
  const small = files.length > 0 && files.every((f) => f.size <= PHONE_TOOL)
  return { tools: small ? phoneTools(caps).filter((x) => x.files !== 'none' && fits(x, names, x)) : [], scan: !!caps.scan }
}

// One of them opened on the files (each a File, read from the app first).
export const openOnPhone = (id, files) => openTool(id, files, 'share', { where: 'phone' })

// Paper scanned with the camera, as one PDF (A4, or Letter where people use it), each page a photo
// the scanner straightened. null: nothing scanned.
const LETTER = /^(en-US|en-CA|es-MX|es-US|fr-CA|en-PH)$/i
export async function scanPaper() {
  const r = await relayTools('scan')
  if (!r || r.cancelled || !r.pages?.length) return null
  const { PDFDocument } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const [w, h] = LETTER.test(navigator.language || '') ? [612, 792] : [595.28, 841.89]
  for (const b64 of r.pages) {
    const img = await doc.embedJpg(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))
    const page = doc.addPage([w, h])
    const k = Math.min(w / img.width, h / img.height)
    page.drawImage(img, { x: (w - img.width * k) / 2, y: (h - img.height * k) / 2, width: img.width * k, height: img.height * k })
  }
  const stamp = new Date().toLocaleString('sv').slice(0, 16).replace(' ', ' at ').replace(':', '.')
  return new File([await doc.save()], `Scan ${stamp}.pdf`, { type: 'application/pdf' })
}

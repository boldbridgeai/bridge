// The phone's own side of what you shared: its own tools (src/phonetools, when this build has them),
// and Scan Paper with its camera (the app's scanner, through the phone page: bridgeRelay.tools).
// Both are looked for here, as the sheet opens, so with neither (a build without them, an app from
// before, a browser) the sheet offers neither. The one way in from the sheet to each.
import { fits } from '../tools.js'
import { openTool } from '../components/tools/toolsapi.js'
import { PHONE_TOOL } from './shared.js'
import { t } from '../i18n/index.js'

// (Empty in a build without the phone's own tools.)
const mods = import.meta.glob(['../phonetools/catalog.js', '../phonetools/native.js'])
const relayTools = (() => { try { return typeof window.parent.bridgeRelay?.tools === 'function' ? window.parent.bridgeRelay.tools : null } catch { return null } })()
// Whether this build has the phone's own tools at all.
export const hasPhoneTools = !!mods['../phonetools/catalog.js']

// This phone, in a word, for the sheet's list: "This iPhone".
export const thisPhone = () => (/iPad/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : null)

// What the phone can do with these files: { tools: its own tools that take them, scan, big: the
// first too big for them (they work on a file in the phone's memory), or null }. What the app can
// do on this phone (caps) is asked of the app: through the phone page from Bridge AI's frame, or
// from the page of the phone's own tools itself (their native.js).
export async function phoneSide(files) {
  let caps = {}
  if (relayTools) caps = (await relayTools('caps').catch(() => null)) || {}
  else if (mods['../phonetools/native.js']) caps = (await (await mods['../phonetools/native.js']()).caps().catch(() => null)) || {}
  const cat = mods['../phonetools/catalog.js']
  const big = files.find((f) => f.size > PHONE_TOOL) || null
  if (!cat) return { tools: [], scan: !!caps.scan, big }
  const { phoneTools } = await cat()
  const names = files.map((f) => f.name)
  // (A tool worked out as you type reads only a file picked in its form: not one of these. One that
  // joins files needs as many as it joins.)
  const tools = files.length > 0 && !big ? phoneTools(caps).filter((x) => x.files !== 'none' && !x.local && !(x.files === 'join' && names.length < (x.min || 1)) && fits(x, names, x)) : []
  return { tools, scan: !!caps.scan, big }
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

// From the page of the phone's own tools, the way to a computer: the one that's paired ({ name }, as the
// app gives it: src/phonetools/main.jsx), or to pair one.
export const toComputer = (paired) => (paired ? t('Open {computer}', { computer: paired.name || t('Your Computer') }) : t('Pair a Computer'))

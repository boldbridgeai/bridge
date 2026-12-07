// The tools a phone runs itself, with no computer: the computer's own manifests (src/tools.js), so
// each has the same name, icon and options form, less what a phone can't, and a few of the phone's
// own (Scan Paper, Calculate and Convert). Each is the page's own work (run.js, the local tools'
// src/textkit.js) or the app's (native: an ability native.js asks of it), and one the app can't do
// on this phone (an older iPhone for Remove Background, a phone's browser for the scanner) isn't
// offered. Everything else runs on a computer (computerOnly).
import { useEffect, useState } from 'react'
import { TOOLS, GROUPS, PICTURES, PDF } from '../tools.js'
import { caps as appCaps } from './native.js'
import { canWrite } from './pictures.js'
import { t } from '../i18n/index.js'

// (English marked for the translations, translated where it shows, as src/tools.js's is.)
const tx = (s) => s

// The computer's tools, as they are, worked out in the page.
const SAME = ['pdf-merge', 'pdf-split', 'pdf-extract', 'pdf-delete', 'pdf-rotate', 'pdf-reorder', 'images-to-pdf', 'img-convert', 'img-compress', 'img-resize', 'img-strip', 'img-watermark',
  'words', 'case', 'links', 'qr', 'json', 'base64', 'hash', 'uuid', 'timestamp', 'diff', 'regex', 'unicode', 'lorem', 'csv-json', 'password']
// ...and the ones the phone's own Vision or ML Kit does, for pictures (and on an iPhone, PDFs too:
// pdftext, its pages drawn by PDFKit and read by Vision).
const BY_APP = { 'text-extract': { native: 'ocr', takes: PICTURES, about: tx('The text out of pictures, read on this phone, to copy or save.') }, 'img-cutout': { native: 'cutout' } }
const PDF_TOO = { takes: [...PICTURES, ...PDF], about: tx('The text out of pictures and PDFs, read on this phone, to copy or save.') }
const OWN = [
  { id: 'scan', group: 'pdf', icon: 'scan', name: tx('Scan Paper'), about: tx('Pages photographed with the camera, straightened and made into one PDF.'), files: 'none', native: 'scan',
    words: 'scan scanner document paper camera receipt photograph pages to pdf',
    opts: [{ id: 'size', type: 'choice', label: tx('Pages'), choices: [['a4', tx('A4')], ['letter', tx('Letter')], ['fit', tx('The size of each photo')]], default: 'a4' }] },
  // The basics; the rest of the everyday calculators go in src/calc.js CALCULATORS.
  { id: 'calc', group: 'calc', icon: 'calculator', name: tx('Calculate and Convert'), about: tx('Sums, percentages and units, worked out as you type.'), local: true, files: 'none',
    words: 'calculator calculate convert converter units percent percentage maths math sum km miles celsius fahrenheit',
    fields: [{ id: 'text', type: 'text', label: tx('Sum or conversion'), placeholder: tx('15% of 80, or 5 km in miles') }] },
]
const CALC_GROUP = { id: 'calc', label: tx('Calculate'), icon: 'calculator', color: 'green' }
export const PHONE_GROUPS = [...GROUPS.filter((g) => ['pdf', 'pictures', 'text', 'dev', 'security'].includes(g.id)), CALC_GROUP]

// Letter where people use it, A4 elsewhere.
const LETTER = /^(en-US|en-CA|es-MX|es-US|fr-CA|en-PH)$/i
const paper = () => (LETTER.test(navigator.language || '') ? 'letter' : 'a4')

// The phone's tools, for what this phone's app can do (caps: native.js), in the groups' order, Scan
// Paper first.
export function phoneTools(caps = {}) {
  const tools = []
  for (const x of OWN) if (!x.native || caps[x.native]) tools.push(x.id === 'scan' ? { ...x, opts: x.opts.map((o) => ({ ...o, default: paper() })) } : x)
  for (const x of TOOLS) {
    const by = BY_APP[x.id]
    if (by) { if (caps[by.native]) tools.push({ ...x, needs: [], ...by, ...(x.id === 'text-extract' && caps.pdftext ? PDF_TOO : {}) }); continue }
    if (!SAME.includes(x.id)) continue
    // Convert Pictures makes what this browser writes, WebP only where it can, and HEIC where the
    // app writes it (an iPhone's).
    if (x.id === 'img-convert') { tools.push({ ...x, opts: x.opts.map((o) => (o.id === 'to' ? { ...o, choices: o.choices.filter(([v]) => v === 'jpeg' || v === 'png' || (v === 'webp' && canWrite('webp')) || (v === 'heic' && !!caps.heic)) } : o)) }); continue }
    tools.push(x)
  }
  const order = PHONE_GROUPS.map((g) => g.id)
  return tools.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
}
export const phoneToolOf = (id, caps = {}) => phoneTools(caps).find((x) => x.id === id) || null

// What needs a computer (Translate, Make Searchable, Black Out Text, Transcribe, Read Aloud…): said
// on the page with no computer, with the way to pair one.
export const computerOnly = () => TOOLS.filter((x) => !SAME.includes(x.id) && !BY_APP[x.id] && !(x.needs || []).includes('here'))

// This device, in a word: "On this iPhone".
export function deviceName() {
  const ua = navigator.userAgent || ''
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return t('this iPad')
  if (/iPhone|iPod/.test(ua)) return t('this iPhone')
  if (/Android/.test(ua)) return t('this phone')
  return t('this device')
}

// The phone's tools here: in the app, with what it can do; in a phone's browser, the page's own.
export function usePhoneTools(on = true) {
  const [caps, setCaps] = useState(null)
  useEffect(() => { if (on) appCaps().then(setCaps) }, [on])
  return on && caps ? { tools: phoneTools(caps), caps } : null
}

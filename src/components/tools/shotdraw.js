// Screenshot Studio's drawing (ScreenshotStudio.jsx): a picture with its marks, framed, on a canvas,
// the same for what's on screen as you work and for the PNG it makes, at the picture's own pixels.
// Blur and Redact take out what's under them first (shotkit.js cover, blurFill), before anything's
// drawn over them; a picture made smaller covers a little more around each, so nothing under one is
// blended into the pixels beside it.
import { frameLayout, fitScale, snapRect, cover, blurFill, unitFor, numbered, cleanPng } from './shotkit.js'
import { PRESETS } from '../../wallpaper.js'
import { tx } from '../../i18n/index.js'

// The colours a mark can be (Apple's system colours), red first.
export const COLORS = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#0a84ff', '#1c1c1e', '#ffffff']
export const REDACT = '#111111'
// Backdrops: none, Bridge AI's own wallpapers, a few gradients, and plain colours.
export const BACKDROPS = [
  { id: 'none', label: tx('None') },
  ...PRESETS.map((p) => ({ id: p.id, label: p.name, angle: p.angle, stops: p.stops })),
  { id: 'sky', label: tx('Sky'), angle: 135, stops: [['#8ec5ff', 0], ['#6366f1', 1]] },
  { id: 'dusk', label: tx('Dusk'), angle: 135, stops: [['#f9a8d4', 0], ['#8b5cf6', 1]] },
  { id: 'mint', label: tx('Mint'), angle: 135, stops: [['#a7f3d0', 0], ['#0ea5e9', 1]] },
  { id: 'graphite', label: tx('Graphite'), angle: 160, stops: [['#4b5563', 0], ['#111827', 1]] },
  { id: 'white', label: tx('White'), solid: '#ffffff' },
  { id: 'paper', label: tx('Light grey'), solid: '#eceef2' },
  { id: 'black', label: tx('Black'), solid: '#0b0c0f' },
]
export const SHADOWS = { none: null, soft: { blur: 0.03, y: 0.012, a: 0.28 }, strong: { blur: 0.05, y: 0.022, a: 0.45 } }

export const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c }
const ctx2d = (c, read = false) => c.getContext('2d', { colorSpace: 'srgb', ...(read ? { willReadFrequently: true } : {}) })
const HIDDEN = new Set(['blur', 'redact'])

// ---------- Marks ----------
function arrow(g, a, b, u, color) {
  const len = Math.hypot(b.x - a.x, b.y - a.y)
  if (len < 1) return
  const ang = Math.atan2(b.y - a.y, b.x - a.x)
  const head = Math.min(len * 0.6, u * 6)
  g.save()
  g.strokeStyle = color
  g.fillStyle = color
  g.lineWidth = u * 1.4
  g.lineCap = 'round'
  g.shadowColor = 'rgba(0, 0, 0, .28)'
  g.shadowBlur = u * 1.5
  g.beginPath()
  g.moveTo(a.x, a.y)
  g.lineTo(b.x - Math.cos(ang) * head * 0.7, b.y - Math.sin(ang) * head * 0.7)
  g.stroke()
  g.beginPath()
  g.moveTo(b.x, b.y)
  g.lineTo(b.x - Math.cos(ang - 0.45) * head, b.y - Math.sin(ang - 0.45) * head)
  g.lineTo(b.x - Math.cos(ang + 0.45) * head, b.y - Math.sin(ang + 0.45) * head)
  g.closePath()
  g.fill()
  g.restore()
}
// Black or white, whichever reads on that colour.
const onColor = (hex) => { const v = parseInt(String(hex).slice(1), 16); const l = (((v >> 16) & 255) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114) / 1000; return l > 160 ? '#111111' : '#ffffff' }
function step(g, a, n, u, color) {
  const r = u * 4.6
  g.save()
  g.shadowColor = 'rgba(0, 0, 0, .3)'
  g.shadowBlur = u * 1.5
  g.fillStyle = color
  g.beginPath()
  g.arc(a.x, a.y, r, 0, Math.PI * 2)
  g.fill()
  g.shadowColor = 'transparent'
  g.lineWidth = u * 0.7
  g.strokeStyle = '#ffffff'
  g.stroke()
  g.fillStyle = onColor(color)
  g.font = `700 ${Math.round(r * 1.15)}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(String(n), a.x, a.y + r * 0.05)
  g.restore()
}
// A callout's box: where it is, for drawing and for finding it under a click.
export function calloutBox(g, x, u) {
  const size = Math.round(u * 5.2)
  g.font = `600 ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  const text = x.text || ' '
  const w = Math.max(size * 2, g.measureText(text).width + size * 1.4)
  const h = size * 2
  return { x: x.b.x, y: x.b.y - h / 2, w, h, size, text }
}
function callout(g, x, u) {
  const box = calloutBox(g, x, u)
  g.save()
  g.shadowColor = 'rgba(0, 0, 0, .28)'
  g.shadowBlur = u * 1.5
  if (Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) > u * 3) {
    g.strokeStyle = x.color
    g.lineWidth = u * 1.1
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(x.a.x, x.a.y)
    g.lineTo(Math.max(box.x, Math.min(box.x + box.w, x.a.x)), Math.max(box.y, Math.min(box.y + box.h, x.a.y)))
    g.stroke()
    g.fillStyle = x.color
    g.beginPath()
    g.arc(x.a.x, x.a.y, u * 1.6, 0, Math.PI * 2)
    g.fill()
  }
  g.fillStyle = x.color
  g.beginPath()
  g.roundRect(box.x, box.y, box.w, box.h, box.h / 2.6)
  g.fill()
  g.shadowColor = 'transparent'
  g.fillStyle = onColor(x.color)
  g.font = `600 ${box.size}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
  g.textBaseline = 'middle'
  g.fillText(box.text, box.x + box.size * 0.7, box.y + box.h / 2 + box.size * 0.04)
  g.restore()
}
function highlight(g, r, color) {
  g.save()
  g.globalCompositeOperation = 'multiply'
  g.globalAlpha = 0.38
  g.fillStyle = color
  g.fillRect(r.x, r.y, r.w, r.h)
  g.restore()
}
export const norm = (r) => ({ x: Math.min(r.x, r.x + r.w), y: Math.min(r.y, r.y + r.h), w: Math.abs(r.w), h: Math.abs(r.h) })
export function drawMark(g, x, u) {
  if (x.type === 'arrow') arrow(g, x.a, x.b, u, x.color)
  else if (x.type === 'step') step(g, x.a, x.n || 1, u, x.color)
  else if (x.type === 'callout') callout(g, x, u)
  else if (x.type === 'highlight') highlight(g, norm(x.r), x.color)
}

// ---------- The picture with its marks ----------
// src (an image, a bitmap or a canvas) with its marks, at scale s (1: its own pixels), as a canvas.
// Blur and Redact first: each rectangle, as whole pixels (a pixel partly under it is under it, and,
// made smaller, two more around it), covered, then Blur made from what's around it.
export function picture(src, items, s = 1) {
  const W0 = src.width
  const H0 = src.height
  const c = canvasOf(W0 * s, H0 * s)
  const hidden = items.filter((x) => HIDDEN.has(x.type))
  const g = ctx2d(c, hidden.length > 0)
  g.imageSmoothingQuality = 'high'
  g.drawImage(src, 0, 0, c.width, c.height)
  const m = s < 1 ? 2 : 0
  const at = (r) => { const n = norm(r); return snapRect({ x: n.x * s - m, y: n.y * s - m, w: n.w * s + 2 * m, h: n.h * s + 2 * m }, c.width, c.height) }
  for (const x of hidden) {
    const r = at(x.r)
    if (!r.w || !r.h) continue
    g.fillStyle = x.type === 'redact' ? REDACT : '#808080'
    g.fillRect(r.x, r.y, r.w, r.h)
  }
  for (const x of hidden) {
    if (x.type !== 'blur') continue
    const r = at(x.r)
    if (!r.w || !r.h) continue
    const ex = snapRect({ x: r.x - 3, y: r.y - 3, w: r.w + 6, h: r.h + 6 }, c.width, c.height)
    const img = g.getImageData(ex.x, ex.y, ex.w, ex.h)
    blurFill(img.data, ex.w, ex.h, { x: r.x - ex.x, y: r.y - ex.y, w: r.w, h: r.h })
    g.putImageData(img, ex.x, ex.y)
  }
  const u = unitFor(W0, H0)
  g.save()
  g.scale(s, s)
  for (const x of numbered(items)) if (!HIDDEN.has(x.type)) drawMark(g, x, u)
  g.restore()
  return c
}

// ---------- Framed ----------
// pic (the picture with its marks, w x h at scale s of its own size) framed as look says, at scale s:
// { canvas, layout } (layout at its own pixels: frameLayout).
export function framed(pic, w, h, look, s = 1) {
  const L = frameLayout(w, h, look)
  const c = canvasOf(L.W * s, L.H * s)
  const g = ctx2d(c)
  g.imageSmoothingQuality = 'high'
  const bd = BACKDROPS.find((b) => b.id === look.backdrop)
  if (bd?.solid) { g.fillStyle = bd.solid; g.fillRect(0, 0, c.width, c.height) } else if (bd?.stops) {
    const a = ((bd.angle - 90) * Math.PI) / 180
    const r = Math.abs(c.width * Math.cos(a)) / 2 + Math.abs(c.height * Math.sin(a)) / 2
    const gr = g.createLinearGradient(c.width / 2 - Math.cos(a) * r, c.height / 2 - Math.sin(a) * r, c.width / 2 + Math.cos(a) * r, c.height / 2 + Math.sin(a) * r)
    for (const [col, at] of bd.stops) gr.addColorStop(at, col)
    g.fillStyle = gr
    g.fillRect(0, 0, c.width, c.height)
  }
  const x = L.x * s
  const y = L.y * s
  const pw = w * s
  const ph = h * s
  const rad = L.radius * s
  // Its corners rounded on a canvas of its own, which casts the shadow (so a window's own see-through
  // corners stay so).
  let shape = pic
  if (rad > 0) {
    shape = canvasOf(pw, ph)
    const sg = ctx2d(shape)
    sg.beginPath()
    sg.roundRect(0, 0, shape.width, shape.height, rad)
    sg.clip()
    sg.drawImage(pic, 0, 0, shape.width, shape.height)
  }
  const sh = SHADOWS[look.shadow] || null
  if (sh) {
    const big = Math.max(pw, ph)
    g.save()
    g.shadowColor = `rgba(0, 0, 0, ${sh.a})`
    g.shadowBlur = big * sh.blur
    g.shadowOffsetY = big * sh.y
    g.drawImage(shape, x, y, pw, ph)
    g.restore()
  } else g.drawImage(shape, x, y, pw, ph)
  return { canvas: c, layout: L }
}

// ---------- The PNG ----------
// The most this browser draws: an iPhone's or iPad's (or another WebKit's) about 16.7 million pixels,
// else 100 million.
export const limits = () => (/AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Electron/.test(navigator.userAgent) ? { side: 8192, area: 16_000_000 } : { side: 16384, area: 100_000_000 })
// The size it comes out at: { W, H, scale } (scale under 1: made smaller to fit what this browser draws).
export function outSize(w, h, look) {
  const L = frameLayout(w, h, look)
  const k = fitScale(L.W, L.H, limits())
  return { W: Math.round(L.W * k), H: Math.round(L.H * k), scale: k, full: { W: L.W, H: L.H } }
}
// The picture, its marks and its frame, as a PNG with nothing else in it: { blob, w, h, scale }.
// The picture with its marks is made at its own pixels first (its own size, or as much of it as this
// browser draws), so Blur and Redact always work at the most detail there is.
export async function exportPng(src, items, look) {
  const { scale } = outSize(src.width, src.height, look)
  const pic = picture(src, items, Math.min(1, scale))
  const { canvas } = framed(pic, src.width, src.height, look, Math.min(1, scale))
  const raw = await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('The picture was too big to make.'))), 'image/png'))
  const bytes = cleanPng(new Uint8Array(await raw.arrayBuffer()))
  if (!bytes) throw new Error('The picture couldn\'t be made.')
  return { blob: new Blob([bytes], { type: 'image/png' }), w: canvas.width, h: canvas.height, scale }
}

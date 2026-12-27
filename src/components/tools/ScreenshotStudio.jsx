import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { onThisComputer, viaRelay } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { add as countUse } from '../../counts.js'
import { download, iosApp } from '../../download.js'
import { rawUrl } from '../files/fsapi.js'
import { groupColor, groupName } from './toolsapi.js'
import { makeStitcher, rowSigs, frameLayout, unitFor, numbered, shotName } from './shotkit.js'
import { COLORS, BACKDROPS, picture, framed, outSize, exportPng, calloutBox, norm, canvasOf } from './shotdraw.js'
import './screenshot.css'

// Screenshot Studio (src/tools.js 'screenshot'): a picture of the screen, or any picture, marked up
// and framed for a post or a slide. On a Mac, in the Bridge AI app: an area you drag out, a window
// (even with others over it), a whole scrolling page (joined from pictures of its window as it
// scrolls: shotkit.js), or a whole screen, each taken by Bridge AI Screen (desktop/screenshot.js),
// never by Bridge AI itself. Anywhere (a browser, the phone): a picture opened, dropped or pasted.
// Then marks (arrows, callouts, numbered steps, highlights, Blur and Redact, which take out what's
// under them for good), a frame (a backdrop, space around, rounded corners, a shadow, at the
// picture's own shape or 16:9 or 4:5), and Copy, Save or Share as a PNG at the picture's own pixels
// with nothing else in it (shotdraw.js). All of it in this window: nothing is sent anywhere.
// The phone captures nothing of the computer's screen (Remote Screen is how a phone sees it, with its
// guardrails): it says to capture on the computer, and marks up and frames its own pictures.

const TOOLS = [
  { id: 'select', icon: 'grip', label: tx('Select and move') },
  { id: 'arrow', icon: 'arrow-mark', label: tx('Arrow') },
  { id: 'callout', icon: 'chat', label: tx('Callout') },
  { id: 'step', icon: 'step-mark', label: tx('Numbered step') },
  { id: 'highlight', icon: 'highlight-mark', label: tx('Highlight') },
  { id: 'blur', icon: 'blur-mark', label: tx('Blur') },
  { id: 'redact', icon: 'redact-mark', label: tx('Redact') },
]
const PLAIN = { backdrop: 'none', pad: 0, radius: 0, shadow: 'none', ratio: 'auto' }
const RATIO_LABEL = { auto: 'Picture', '16:9': '16:9', '4:5': '4:5' }
// A scrolling page: this many pixels tall at most, and each step Bridge AI scrolls, part of the window.
const MOST = 20000
const STEP = 0.6
const READS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif']
const phoneNow = () => viaRelay || window.matchMedia?.('(max-width: 760px)').matches
const num = (n) => Number(n || 0).toLocaleString()

// A picture's bytes as something to draw, the right way up.
async function bitmapOf(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }) } catch { /* below */ }
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000) }
}
const pngBlob = (bytes) => new Blob([bytes], { type: 'image/png' })
let scratch = null
// A picture's pixels (for its rows' numbers).
function pixels(bmp) {
  scratch ||= document.createElement('canvas')
  if (scratch.width !== bmp.width || scratch.height !== bmp.height) { scratch.width = bmp.width; scratch.height = bmp.height }
  const g = scratch.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })
  g.clearRect(0, 0, bmp.width, bmp.height)
  g.drawImage(bmp, 0, 0)
  return g.getImageData(0, 0, bmp.width, bmp.height).data
}

// ---------- The studio ----------
export default function ScreenshotStudio({ tool, files = [], onClose }) {
  const shot = window.bridgeApp?.shot || null
  const phone = useMemo(phoneNow, [])
  const [cap, setCap] = useState(null) // what capturing can do here (desktop/screenshot.js can)
  const [src, setSrc] = useState(null) // { img, name }
  const [items, setItems] = useState([])
  const [past, setPast] = useState([])
  const [future, setFuture] = useState([])
  const [tool_, setTool] = useState('arrow')
  const [color, setColor] = useState(COLORS[0])
  const [look, setLook] = useState(PLAIN)
  const [pick, setPick] = useState(null) // { kind, list }
  const [busy, setBusy] = useState(null) // { what, px, note, name, auto }
  const [err, setErr] = useState(null) // { why, fix, allow }
  const [note, setNote] = useState(null)
  const [sel, setSel] = useState(null)
  const [draft, setDraft] = useState(null)
  const [edit, setEdit] = useState(null) // { id, text }
  const [held, setHeld] = useState(null) // the iPhone app's: the picture to touch and hold
  const [over, setOver] = useState(false)
  const fileRef = useRef(null)
  const counted = useRef(false)

  // What capturing can do here, asked of the app (it asks macOS nothing).
  const recheck = useCallback(() => { if (shot) shot.can().then(setCap, () => setCap({ can: false, code: 'helper', why: t('Bridge AI couldn\'t check whether it may capture the screen.'), fix: null })) }, [shot])
  useEffect(recheck, [recheck])
  // (Back from System Settings: looked at again.)
  useEffect(() => { window.addEventListener('focus', recheck); return () => window.removeEventListener('focus', recheck) }, [recheck])

  const say = (x) => { setNote(x); setTimeout(() => setNote((y) => (y === x ? null : y)), 5000) }
  const fail = (r) => setErr({ why: r?.why || t('That didn\'t work.'), fix: r?.fix || null, allow: r?.error === 'screen' ? 'screen' : null })

  // ---------- A picture to work on ----------
  const openPicture = useCallback(async (blobOrImg, name) => {
    setErr(null)
    try {
      const img = blobOrImg instanceof Blob ? await bitmapOf(blobOrImg) : blobOrImg
      if (!img?.width) throw new Error('none')
      setSrc({ img, name: name || shotName() })
      setItems([]); setPast([]); setFuture([]); setSel(null); setEdit(null); setLook(PLAIN); setPick(null); setTool('arrow')
    } catch { setErr({ why: t('That picture couldn\'t be opened.'), fix: t('Try a PNG, JPEG or WebP picture.') }) }
  }, [])
  const baseOf = (n) => String(n || '').replace(/\.[^.]+$/, '') || 'Picture'
  // From the Tools (a picture right-clicked, dropped or picked): this device's own, or the computer's.
  useEffect(() => {
    const f = files[0]
    if (!f) return
    const name = `${baseOf(f.name)} (framed).png`
    const own = f instanceof Blob ? f : f.blob || f.src
    if (own) { openPicture(own, name); return }
    if (f.root && f.path) {
      fetch(rawUrl(f.machine ? `/m/${f.machine}` : '', f.root, f.path)).then((r) => (r.ok ? r.blob() : Promise.reject(new Error('gone')))).then((b) => openPicture(b, name), () => setErr({ why: t('{name} couldn\'t be opened.', { name: f.name }), fix: t('Choose it again with Choose a Picture.') }))
      return
    }
    setErr({ why: t('{name} couldn\'t be opened from here.', { name: f.name || t('That picture') }), fix: t('Choose it with Choose a Picture.') })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Pasted (⌘V) while it's open.
  useEffect(() => {
    const on = (e) => {
      if (e.target?.closest?.('input, textarea')) return
      const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type))
      if (f) { e.preventDefault(); openPicture(f, shotName(new Date(), 'Pasted')) }
    }
    window.addEventListener('paste', on)
    return () => window.removeEventListener('paste', on)
  }, [openPicture])
  const chosen = (list) => { const f = [...(list || [])].find((x) => /^image\//.test(x.type) || READS.includes(String(x.name).split('.').pop().toLowerCase())); if (f) openPicture(f, `${baseOf(f.name)} (framed).png`); else if (list?.length) setErr({ why: t('That isn\'t a picture this can open.'), fix: t('Try a PNG, JPEG or WebP picture.') }) }

  // ---------- Capturing (the app on a Mac) ----------
  const took = async (r, name) => {
    if (r?.png) { await openPicture(pngBlob(r.png), name || shotName()); recheck(); return true }
    if (r?.none) { say(t('Nothing was captured.')); return false }
    fail(r)
    recheck()
    return false
  }
  const capture = async (kind) => {
    setErr(null)
    setPick(null)
    if (kind === 'area') {
      setBusy({ what: 'area' })
      try { await took(await shot.take({ kind: 'area' })) } catch (e) { fail({ why: e.message }) } finally { setBusy(null) }
      return
    }
    setBusy({ what: 'list' })
    let s = null
    try { s = await shot.sources() } catch (e) { s = { why: e.message } } finally { setBusy(null) }
    if (!s || s.error || s.why) { fail(s); recheck(); return }
    const list = kind === 'screen' ? s.screens : s.windows
    if (!list?.length) { setErr({ why: kind === 'screen' ? t('macOS didn\'t say which screens there are.') : t('There are no windows to capture: each one is closed or minimized.'), fix: null }); return }
    if (kind === 'screen' && list.length === 1) { shootOne('screen', list[0]); return }
    setPick({ kind, list })
  }
  const shootOne = async (kind, x) => {
    setPick(null)
    setBusy({ what: kind, name: x.name })
    try { await took(await shot.take({ kind, id: x.id }), shotName(new Date(), x.app || x.name || 'Screenshot')) } catch (e) { fail({ why: e.message }) } finally { setBusy(null) }
  }

  // A scrolling page: the window's picture again and again as it scrolls, joined as they come.
  const stopRef = useRef(false)
  const scrolling = async (win) => {
    setPick(null)
    setErr(null)
    stopRef.current = false
    const b = await shot.scroll({ op: 'begin', id: win.id }).catch((e) => ({ error: 'failed', why: e.message }))
    if (!b?.ok) { fail(b); recheck(); return }
    let auto = !!b.auto
    let saidNote = auto ? null : t('Scroll the window down yourself; Bridge AI joins it as you go. Stop when you reach the end.')
    setBusy({ what: 'scrolling', name: win.name, px: 0, auto, note: saidNote })
    const frames = new Map()
    const strips = []
    let st = null
    let w = 0
    let h = 0
    let stills = 0
    let anyMove = false
    let gaps = false
    let ended = null
    try {
      for (let i = 0; ; i++) {
        if (stopRef.current) break
        const r = await shot.scroll({ op: 'frame', after: i === 0 ? 450 : auto ? 380 : 260 })
        if (r?.stopped) { if (r.full) ended = t('It stopped at the most pictures one capture takes.'); break }
        if (!r?.png) { fail(r); break }
        const bmp = await bitmapOf(pngBlob(r.png))
        if (!st) { w = bmp.width; h = bmp.height; st = makeStitcher({ w, h, most: MOST }) }
        const scale = win.h > 0 ? h / win.h : 2
        const a = st.add(bmp.width === w && bmp.height === h ? rowSigs(pixels(bmp), w, h) : null, { expect: auto ? Math.round(win.h * STEP * scale) : 0 })
        if (a.error === 'size') { bmp.close?.(); ended = t('The window changed size, so it stopped there.'); break }
        frames.set(a.n, bmp)
        for (const s of a.strips) strips.push(await createImageBitmap(frames.get(s.frame), 0, s.from, w, s.to - s.from))
        for (const [k, v] of frames) if (!st.need().includes(k)) { v.close?.(); frames.delete(k) }
        if (a.lost) gaps = true
        if (!a.still) anyMove = anyMove || a.strips.some((s) => s.frame === a.n)
        setBusy((x) => (x ? { ...x, px: a.height, auto, note: saidNote } : x))
        await shot.scroll({ op: 'progress', px: a.height, note: saidNote || '' })
        if (a.full) { ended = t('It stopped at {n} pixels tall, the most one picture can be.', { n: num(MOST) }); break }
        if (!auto) continue
        stills = a.still && !a.back ? stills + 1 : 0
        if (stills >= 2) {
          if (anyMove) break // the end of the page
          // It never moved: the wheel went somewhere else (a window over it). You scroll it.
          auto = false
          saidNote = t('The window didn\'t scroll. Click into it and scroll it yourself, then Stop.')
          continue
        }
        const m = await shot.scroll({ op: 'move', dy: Math.round(win.h * STEP) })
        if (m?.stopped) break
        if (m?.manual) { auto = false; saidNote = m.note || t('Scroll it yourself, then Stop.') }
      }
      if (!st) return
      const e = st.end()
      for (const s of e.strips) strips.push(await createImageBitmap(frames.get(s.frame), 0, s.from, w, s.to - s.from))
      const out = canvasOf(w, e.height)
      const g = out.getContext('2d', { colorSpace: 'srgb' })
      let y = 0
      for (const s of strips) { g.drawImage(s, 0, y); y += s.height }
      await openPicture(out, shotName(new Date(), win.app || 'Scrolling capture'))
      const said = [ended, gaps ? t('Part of the page may be missing where it scrolled too far at once.') : null, !anyMove ? t('The page didn\'t move, so this is one window\'s worth.') : null].filter(Boolean).join(' ')
      if (said) say(said)
    } catch (e2) { fail({ why: t('The scrolling capture stopped: {why}', { why: e2.message }) }) } finally {
      await shot.scroll({ op: 'end' }).catch(() => {})
      for (const v of frames.values()) v.close?.()
      for (const s of strips) s.close?.()
      setBusy(null)
      recheck()
    }
  }
  const stopScrolling = () => { stopRef.current = true; shot?.stop?.().catch(() => {}) }

  // ---------- Marks ----------
  const change = (next) => { setPast((p) => [...p.slice(-60), items]); setFuture([]); setItems(next) }
  const undo = () => { if (!past.length) return; setFuture((f) => [items, ...f]); setItems(past.at(-1)); setPast((p) => p.slice(0, -1)); setSel(null) }
  const redo = () => { if (!future.length) return; setPast((p) => [...p, items]); setItems(future[0]); setFuture((f) => f.slice(1)); setSel(null) }
  const remove = (id) => { change(items.filter((x) => x.id !== id)); setSel(null) }
  const seq = useRef(0)
  const newId = () => `m${++seq.current}`

  // ---------- The stage ----------
  const stageRef = useRef(null)
  const canvasRef = useRef(null)
  const [stage, setStage] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = stageRef.current
    if (!el) return undefined
    const fit = () => setStage({ w: el.clientWidth, h: el.clientHeight })
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [src])
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const L = src ? frameLayout(src.img.width, src.img.height, look) : null
  const s = src && stage.w > 0 ? Math.min(1, (stage.w * dpr) / L.W, (stage.h * dpr) / L.H) : 0
  const shown = useMemo(() => {
    const list = draft ? [...items, draft] : items
    return list.filter((x) => !(edit && x.id === edit.id))
  }, [items, draft, edit])
  useEffect(() => {
    const c = canvasRef.current
    if (!c || !src || !(s > 0)) return
    const pic = picture(src.img, shown, s)
    const f = framed(pic, src.img.width, src.img.height, look, s)
    c.width = f.canvas.width
    c.height = f.canvas.height
    c.style.width = `${f.canvas.width / dpr}px`
    c.style.height = `${f.canvas.height / dpr}px`
    const g = c.getContext('2d')
    g.drawImage(f.canvas, 0, 0)
    const x = sel && items.find((i) => i.id === sel)
    if (x) {
      const bb = boxOf(g, x)
      g.save()
      g.strokeStyle = '#0a84ff'
      g.setLineDash([6, 4])
      g.lineWidth = 2
      g.strokeRect(L.x * s + bb.x * s - 4, L.y * s + bb.y * s - 4, bb.w * s + 8, bb.h * s + 8)
      g.restore()
    }
  }, [src, shown, look, s, sel, dpr]) // eslint-disable-line react-hooks/exhaustive-deps
  const u = src ? unitFor(src.img.width, src.img.height) : 2
  // An item's box, in the picture's pixels (for its outline and for finding it under a click).
  function boxOf(g, x) {
    if (x.r) return norm(x.r)
    if (x.type === 'step') { const r = u * 4.6; return { x: x.a.x - r, y: x.a.y - r, w: 2 * r, h: 2 * r } }
    if (x.type === 'callout') { const b = calloutBox(g, x, u); const x0 = Math.min(b.x, x.a.x); const y0 = Math.min(b.y, x.a.y); return { x: x0, y: y0, w: Math.max(b.x + b.w, x.a.x) - x0, h: Math.max(b.y + b.h, x.a.y) - y0 } }
    const x0 = Math.min(x.a.x, x.b.x)
    const y0 = Math.min(x.a.y, x.b.y)
    return { x: x0, y: y0, w: Math.abs(x.b.x - x.a.x), h: Math.abs(x.b.y - x.a.y) }
  }
  // Where a pointer is, in the picture's pixels.
  const at = (e) => {
    const c = canvasRef.current
    const rc = c.getBoundingClientRect()
    const dx = ((e.clientX - rc.left) * c.width) / rc.width
    const dy = ((e.clientY - rc.top) * c.height) / rc.height
    const x = (dx - L.x * s) / s
    const y = (dy - L.y * s) / s
    return { x: Math.max(0, Math.min(src.img.width, x)), y: Math.max(0, Math.min(src.img.height, y)) }
  }
  const hit = (p) => {
    const g = canvasRef.current.getContext('2d')
    const slack = u * 3
    for (let i = items.length - 1; i >= 0; i--) {
      const b = boxOf(g, items[i])
      if (p.x >= b.x - slack && p.x <= b.x + b.w + slack && p.y >= b.y - slack && p.y <= b.y + b.h + slack) return items[i]
    }
    return null
  }
  const drag = useRef(null)
  const down = (e) => {
    if (!src || e.button > 0) return
    if (edit) commitText()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const p = at(e)
    if (tool_ === 'select') {
      const x = hit(p)
      setSel(x?.id || null)
      drag.current = x ? { id: x.id, p, orig: x, before: items } : null
      return
    }
    setSel(null)
    if (tool_ === 'step') { change([...items, { id: newId(), type: 'step', a: p, color }]); return }
    const id = newId()
    const x = ['highlight', 'blur', 'redact'].includes(tool_)
      ? { id, type: tool_, r: { x: p.x, y: p.y, w: 0, h: 0 }, color: tool_ === 'highlight' && color === '#ff3b30' ? '#ffcc00' : color }
      : { id, type: tool_, a: p, b: p, color, text: '' }
    setDraft(x)
    drag.current = { draft: x, p }
  }
  // The mark being drawn, to where the pointer is. It's kept here and not only as it was last shown: let
  // go before that's drawn (a quick drag, a busy computer), it would end short, and a Blur or Redact
  // would leave some of what it was drawn over.
  const drawnTo = (x, p) => (x.r ? { ...x, r: { ...x.r, w: p.x - x.r.x, h: p.y - x.r.y } } : { ...x, b: p })
  const move = (e) => {
    const d = drag.current
    if (!d) return
    const p = at(e)
    if (d.draft) { d.draft = drawnTo(d.draft, p); setDraft(d.draft); return }
    const dx = p.x - d.p.x
    const dy = p.y - d.p.y
    const o = d.orig
    const moved = { ...o, ...(o.a ? { a: { x: o.a.x + dx, y: o.a.y + dy } } : {}), ...(o.b ? { b: { x: o.b.x + dx, y: o.b.y + dy } } : {}), ...(o.r ? { r: { ...o.r, x: o.r.x + dx, y: o.r.y + dy } } : {}) }
    d.moved = true
    setItems((list) => list.map((x) => (x.id === d.id ? moved : x)))
  }
  const up = (e) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.draft) { if (d.moved) { setPast((p) => [...p.slice(-60), d.before]); setFuture([]) } return }
    // (Cancelled, the pointer is nowhere: where it last was, then.)
    const x = e.type === 'pointerup' ? drawnTo(d.draft, at(e)) : d.draft
    setDraft(null)
    if (x.r) { const r = norm(x.r); if (r.w < 3 || r.h < 3) return; change([...items, { ...x, r }]); return }
    if (x.type === 'arrow') { if (Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) < u * 3) return; change([...items, x]); return }
    if (x.type === 'callout') { const c2 = { ...x, b: Math.hypot(x.b.x - x.a.x, x.b.y - x.a.y) < u * 3 ? x.a : x.b }; change([...items, c2]); setEdit({ id: c2.id, text: '' }) }
  }
  function commitText(cancel = false) {
    if (!edit) return
    const text = cancel ? '' : edit.text.trim().slice(0, 120)
    const x = items.find((i) => i.id === edit.id)
    setEdit(null)
    if (!x) return
    if (!text) { if (!x.text) setItems((l) => l.filter((i) => i.id !== x.id)); return }
    setItems((l) => l.map((i) => (i.id === x.id ? { ...i, text } : i)))
  }
  const dbl = (e) => { if (tool_ !== 'select') return; const x = hit(at(e)); if (x?.type === 'callout') setEdit({ id: x.id, text: x.text || '' }) }
  // Keys: Delete takes the one picked away, ⌘Z and ⇧⌘Z undo and redo.
  useEffect(() => {
    const k = (e) => {
      if (!src || e.target.closest?.('input, textarea, select')) return
      const mod = e.metaKey || e.ctrlKey
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() } else if ((e.key === 'Backspace' || e.key === 'Delete') && sel) { e.preventDefault(); remove(sel) } else if (e.key === 'Escape') { e.stopPropagation(); if (sel) setSel(null); else if (!busy && !items.length) onClose() }
    }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  })
  useEffect(() => {
    if (src) return undefined
    const k = (e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); if (pick) setPick(null); else onClose() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [src, busy, pick, onClose])

  // ---------- Out ----------
  const out = useMemo(() => (src ? outSize(src.img.width, src.img.height, look) : null), [src, look])
  const fileName = () => (src?.name?.endsWith('.png') ? src.name : `${baseOf(src?.name)}.png`)
  const made = () => { if (!counted.current) { counted.current = true; countUse('tools.run.screenshot') } }
  const make = () => exportPng(src.img, numbered(items), look)
  const copy = async () => {
    setErr(null)
    try {
      if (typeof ClipboardItem !== 'function' || !navigator.clipboard?.write) throw new Error('no')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': make().then((r) => r.blob) })])
      made()
      say(t('Copied.'))
    } catch { setErr({ why: t('Pictures can\'t be copied here.'), fix: t('Use Save instead.') }) }
  }
  const canShare = typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && (() => { try { return navigator.canShare({ files: [new File([new Uint8Array(1)], 'x.png', { type: 'image/png' })] }) } catch { return false } })()
  const share = async () => {
    setErr(null)
    try {
      const r = await make()
      made()
      await navigator.share({ files: [new File([r.blob], fileName(), { type: 'image/png' })] })
    } catch (e) { if (e?.name !== 'AbortError') setErr({ why: t('It couldn\'t be shared: {why}', { why: e.message }), fix: t('Use Save instead.') }) }
  }
  const save = async () => {
    setErr(null)
    try {
      const r = await make()
      made()
      // (The iPhone app saves the computer's files, not one made here: touch and hold it instead.)
      if (iosApp) { setHeld(URL.createObjectURL(r.blob)); return }
      download(await r.blob.arrayBuffer(), fileName(), 'image/png')
      say(t('Saving {name}.', { name: fileName() }))
    } catch (e) { setErr({ why: t('It couldn\'t be saved: {why}', { why: e.message }), fix: null }) }
  }
  useEffect(() => () => { if (held) URL.revokeObjectURL(held) }, [held])

  // ---------- What's shown ----------
  const canCapture = !!shot && cap?.can
  const head = (
    <header className="modal-head">
      <span className="tl-head-ico" data-c={tool?.color || groupColor('pictures')}><Icon name={tool?.icon || 'camera'} size={16} /></span>
      <h3>{t('Screenshot Studio')}</h3>
      {src ? <span className="tl-head-group muted small shot-dim num">{out ? t('{w} × {h} px', { w: num(out.W), h: num(out.H) }) : ''}</span>
        : <span className="tl-head-group muted small">{groupName(null, tool?.group || 'pictures')}</span>}
      <button type="button" className="win-btn" onClick={() => { if (busy?.what === 'scrolling') stopScrolling(); else onClose() }} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
    </header>
  )
  const errBox = err && (
    <div className="tl-error" role="alert">
      <b>{err.why}</b>
      {err.fix && <span className="muted small">{err.fix}</span>}
      {err.allow && shot && <span><button type="button" className="btn small" onClick={() => shot.allow(err.allow)}>{t('Open System Settings')}</button></span>}
    </div>
  )
  const captureWhy = !shot
    ? (phone ? t('To capture the screen, use Bridge AI on the computer: Tools › Screenshot Studio there. Here, mark up and frame a picture from this phone.') : onThisComputer() ? t('Capturing the screen works in the Bridge AI app on this computer. Here, mark up and frame a picture.') : t('To capture the screen, use Bridge AI on that computer. Here, mark up and frame a picture.'))
    : cap && !cap.can ? `${cap.why}${cap.fix ? ` ${cap.fix}` : ''}` : null
  const KINDS = [
    { id: 'area', icon: 'crop', label: t('Part of Screen'), hint: t('Drag over part of the screen') },
    { id: 'window', icon: 'window-mark', label: t('Window'), hint: t('One window, even behind others') },
    { id: 'scrolling', icon: 'scroll-mark', label: t('Scrolling Page'), hint: cap?.control ? t('A whole page, scrolled for you') : t('A whole page, as you scroll it') },
    { id: 'screen', icon: 'screen', label: t('Whole Screen'), hint: t('Everything on one screen') },
  ]

  let body
  if (busy && busy.what === 'scrolling') {
    body = (
      <section className="shot-busy" role="status">
        <span className="shot-dot" aria-hidden="true" />
        <div>
          <b>{t('Capturing {name}', { name: busy.name || t('the window') })}</b>
          <p className="muted small">{busy.px ? t('{n} pixels so far.', { n: num(busy.px) }) : t('Starting…')} {busy.note || (busy.auto ? t('Bridge AI scrolls it for you; moving the mouse hands it back to you.') : '')}</p>
        </div>
        <button type="button" className="btn small" onClick={stopScrolling}>{t('Stop')}</button>
      </section>
    )
  } else if (!src && pick) {
    body = (
      <section className="shot-pick">
        <p className="muted small">{pick.kind === 'screen' ? t('Pick a screen.') : pick.kind === 'scrolling' ? t('Pick the window to scroll. Bridge AI\'s window steps aside while it\'s captured; Esc or Stop ends it.') : t('Pick a window. It\'s captured by itself, even with other windows over it.')}</p>
        {pick.kind === 'scrolling' && !cap?.control && (
          <p className="tl-note muted small shot-control"><Icon name="info" size={12} /><span>{t('You scroll it as it\'s captured. Bridge AI can scroll it for you once Bridge AI may control this computer (Accessibility).')} <button type="button" className="btn small" onClick={() => shot.allow('accessibility')}>{t('Allow')}</button></span></p>
        )}
        <ul className="shot-list">
          {pick.list.map((x) => (
            <li key={x.id}>
              <button type="button" className="shot-row" onClick={() => (pick.kind === 'scrolling' ? scrolling(x) : shootOne(pick.kind === 'screen' ? 'screen' : 'window', x))}>
                <Icon name={pick.kind === 'screen' ? 'screen' : 'window-mark'} size={15} />
                <span className="shot-row-name">{x.name || x.app}</span>
                {x.app && x.app !== x.name && <span className="muted small">{x.app}</span>}
              </button>
            </li>
          ))}
        </ul>
        <div className="modal-foot"><button type="button" className="btn small" onClick={() => setPick(null)}>{t('Back')}</button></div>
      </section>
    )
  } else if (!src) {
    body = (
      <section className="shot-start">
        {canCapture && (
          <div className="shot-kinds" role="group" aria-label={t('Capture')}>
            {KINDS.map((k) => (
              <button key={k.id} type="button" className="shot-kind" data-kind={k.id} disabled={!!busy} onClick={() => capture(k.id)}>
                <span className="shot-kind-ico"><Icon name={k.icon} size={18} /></span>
                <b>{k.label}</b>
                <span className="muted small">{k.hint}</span>
              </button>
            ))}
          </div>
        )}
        {canCapture && (
          <p className="muted small tl-note shot-how">
            <Icon name="info" size={12} />
            <span>{busy?.what === 'area' ? t('Drag over the part you want, or press Esc.') : busy ? t('Capturing…') : cap.screen === 'ask' ? t('Bridge AI takes the picture, and its own window steps aside. The first time, macOS asks whether Bridge AI may record the screen.') : t('Bridge AI takes the picture, and its own window steps aside.')}</span>
          </p>
        )}
        {canCapture && cap.screen === 'off' && !err && (
          <div className="tl-error" role="alert"><b>{t('macOS hasn\'t allowed Bridge AI to record the screen.')}</b><span className="muted small">{t('Allow it in System Settings › Privacy & Security › Screen & System Audio Recording, then capture again.')}</span><span><button type="button" className="btn small" onClick={() => shot.allow('screen')}>{t('Open System Settings')}</button></span></div>
        )}
        {captureWhy && <p className="tl-note muted small shot-cant" data-why={!shot ? (phone ? 'phone' : 'browser') : cap?.code}><Icon name="info" size={12} /><span>{captureWhy}</span></p>}
        {shot && !cap && <div className="skeleton-rows"><div /></div>}
        <div className={`shot-open${over ? ' over' : ''}`}
          onDragOver={(e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true) } }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); chosen(e.dataTransfer?.files) }}>
          <Icon name="image" size={22} />
          <b>{canCapture ? t('Or open a picture') : t('Open a picture to mark it up and frame it')}</b>
          <span className="muted small">{phone ? t('From this phone\'s photos or files.') : t('Drop one here, or paste it (⌘V).')}</span>
          <button type="button" className="btn small primary" onClick={() => fileRef.current?.click()}>{t('Choose a Picture')}</button>
        </div>
      </section>
    )
  } else {
    const bd = (b) => (b.solid ? { background: b.solid } : b.stops ? { background: `linear-gradient(${b.angle}deg, ${b.stops.map(([c, a]) => `${c} ${Math.round(a * 100)}%`).join(', ')})` } : {})
    const setLk = (p) => setLook((l) => {
      const n = { ...l, ...p }
      // A backdrop picked for the first time: some space, corners and a shadow with it.
      if (p.backdrop && p.backdrop !== 'none' && l.backdrop === 'none' && !l.pad) Object.assign(n, { pad: 6, radius: n.radius || 2, shadow: n.shadow === 'none' ? 'soft' : n.shadow })
      return n
    })
    const editing = edit && items.find((x) => x.id === edit.id)
    let input = null
    if (editing && canvasRef.current) {
      const g = canvasRef.current.getContext('2d')
      const b = calloutBox(g, { ...editing, text: edit.text || 'W' }, u)
      input = (
        <input className="shot-text" autoFocus value={edit.text} placeholder={t('Say what this is')} aria-label={t('Callout text')} maxLength={120}
          style={{ left: `${(L.x * s + b.x * s) / dpr}px`, top: `${(L.y * s + b.y * s) / dpr}px`, height: `${(b.h * s) / dpr}px`, fontSize: `${Math.max(12, (b.size * s) / dpr)}px`, minWidth: '160px', background: editing.color }}
          onChange={(e) => setEdit({ ...edit, text: e.target.value })} onBlur={() => commitText()}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitText() } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); commitText(true) } }} />
      )
    }
    body = (
      <section className="shot-ed">
        <div className="shot-tools" role="toolbar" aria-label={t('Marks')}>
          {TOOLS.map((x) => <button key={x.id} type="button" className={`win-btn${tool_ === x.id ? ' on' : ''}`} data-mark={x.id} aria-pressed={tool_ === x.id} aria-label={t(x.label)} title={t(x.label)} onClick={() => { setTool(x.id); setSel(null) }}><Icon name={x.icon} size={15} /></button>)}
          <span className="shot-sep" aria-hidden="true" />
          {COLORS.map((c) => <button key={c} type="button" className={`shot-swatch${color === c ? ' on' : ''}`} style={{ '--sw': c }} aria-label={t('Colour {c}', { c })} aria-pressed={color === c} onClick={() => { setColor(c); if (sel) change(items.map((x) => (x.id === sel && x.color ? { ...x, color: c } : x))) }} />)}
          <span className="shot-sep" aria-hidden="true" />
          <button type="button" className="win-btn" aria-label={t('Undo')} title={t('Undo')} disabled={!past.length} onClick={undo}><Icon name="undo" size={15} /></button>
          <button type="button" className="win-btn" aria-label={t('Redo')} title={t('Redo')} disabled={!future.length} onClick={redo}><Icon name="redo" size={15} /></button>
          <button type="button" className="win-btn" aria-label={t('Delete')} title={t('Delete')} disabled={!sel} onClick={() => remove(sel)}><Icon name="trash" size={15} /></button>
        </div>
        <div className="shot-stage" ref={stageRef}>
          <div className="shot-canvas-wrap">
            <canvas ref={canvasRef} className={`shot-canvas tool-${tool_}`} data-items={items.length} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={dbl} aria-label={t('The picture. Draw on it with the mark picked above.')} role="img" />
            {input}
          </div>
        </div>
        <aside className="shot-look" aria-label={t('Frame')}>
          <div className="shot-field">
            <span className="na-label">{t('Backdrop')}</span>
            <div className="shot-bds">
              {BACKDROPS.map((b) => <button key={b.id} type="button" className={`shot-bd${look.backdrop === b.id ? ' on' : ''}${b.id === 'none' ? ' none' : ''}`} style={bd(b)} data-bd={b.id} aria-label={t(b.label)} title={t(b.label)} aria-pressed={look.backdrop === b.id} onClick={() => setLk({ backdrop: b.id })} />)}
            </div>
          </div>
          <label className="shot-field"><span className="na-label">{t('Space around')}</span><input type="range" min="0" max="20" step="1" value={look.pad} onChange={(e) => setLk({ pad: Number(e.target.value) })} aria-label={t('Space around')} /></label>
          <label className="shot-field"><span className="na-label">{t('Corners')}</span><input type="range" min="0" max="10" step="0.5" value={look.radius} onChange={(e) => setLk({ radius: Number(e.target.value) })} aria-label={t('Corners')} /></label>
          <div className="shot-field">
            <span className="na-label">{t('Shadow')}</span>
            <div className="seg tl-seg shot-seg">{['none', 'soft', 'strong'].map((k) => <button key={k} type="button" className={look.shadow === k ? 'on' : ''} aria-pressed={look.shadow === k} onClick={() => setLk({ shadow: k })}>{k === 'none' ? t('None') : k === 'soft' ? t('Soft') : t('Strong')}</button>)}</div>
          </div>
          <div className="shot-field">
            <span className="na-label">{t('Size')}</span>
            <div className="seg tl-seg shot-seg" data-field="ratio">{Object.keys(RATIO_LABEL).map((k) => <button key={k} type="button" className={look.ratio === k ? 'on' : ''} data-ratio={k} aria-pressed={look.ratio === k} onClick={() => setLk({ ratio: k })}>{k === 'auto' ? t('Picture') : RATIO_LABEL[k]}</button>)}</div>
          </div>
          <p className="muted small shot-out num" data-w={out?.W} data-h={out?.H}>
            {out?.scale < 1 ? t('{w} × {h} px PNG, made smaller to fit what this device can draw.', { w: num(out.W), h: num(out.H) }) : t('{w} × {h} px PNG, at the picture\'s own pixels.', { w: num(out?.W), h: num(out?.H) })}
          </p>
          <button type="button" className="btn small shot-plain" onClick={() => setLook(PLAIN)} disabled={look.backdrop === 'none' && !look.pad && !look.radius && look.shadow === 'none' && look.ratio === 'auto'}>{t('No Frame')}</button>
        </aside>
      </section>
    )
  }

  return createPortal(
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !src && !busy) onClose() }}>
      <div className={`modal tl-dialog shot${src ? ' editing' : ''}`} role="dialog" aria-label={t('Screenshot Studio')} data-tool="screenshot" data-state={busy ? busy.what : src ? 'editing' : pick ? 'picking' : 'start'}
        onDragOver={(e) => { if (src && [...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); e.stopPropagation() } }}
        onDrop={(e) => { if (src) { e.preventDefault(); e.stopPropagation(); chosen(e.dataTransfer?.files) } }}>
        {head}
        {body}
        {errBox}
        {note && <p className="muted small shot-note" role="status">{note}</p>}
        {src && !busy && (
          <footer className="modal-foot shot-foot">
            <button type="button" className="btn small shot-again" onClick={() => { setSrc(null); setErr(null) }}><Icon name={canCapture ? 'camera' : 'image'} size={13} /> {canCapture ? t('New Capture') : t('Another Picture')}</button>
            <span className="muted small shot-hint">{tool_ === 'blur' || tool_ === 'redact' ? t('Blur and Redact take out what\'s under them for good.') : tool_ === 'callout' ? t('Drag from what it\'s about to where the words go.') : tool_ === 'select' ? t('Drag a mark to move it; Delete takes it away.') : ''}</span>
            <button type="button" className="btn small" data-out="copy" onClick={copy}>{t('Copy')}</button>
            {canShare && <button type="button" className="btn small" data-out="share" onClick={share}>{t('Share')}</button>}
            <button type="button" className="btn small primary" data-out="save" onClick={save}>{t('Save PNG')}</button>
          </footer>
        )}
        <input ref={fileRef} type="file" hidden accept="image/*" onChange={(e) => { const l = e.target.files; chosen(l); e.target.value = '' }} />
        {held && (
          <div className="shot-held" role="dialog" aria-label={t('Save the picture')}>
            <img src={held} alt={t('The finished picture')} />
            <p className="small">{t('Touch and hold the picture to save or share it.')}</p>
            <button type="button" className="btn small" onClick={() => setHeld(null)}>{t('Done')}</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}

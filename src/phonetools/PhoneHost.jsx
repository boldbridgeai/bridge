import { Suspense, useEffect, useRef, useState } from 'react'
import { lazyRetry } from '../lazyRetry.js'
import { createPortal } from 'react-dom'
import Icon from '../components/Icon.jsx'
import { t } from '../i18n/index.js'
import { groupColor } from '../tools.js'
import PhoneTool from './PhoneTool.jsx'
import { phoneToolOf, computerOnly, PHONE_GROUPS } from './catalog.js'
import { caps as appCaps } from './native.js'
import { toComputer } from '../share/phone.js'

// Screenshot Studio, a screen of its own (a picture marked up and framed): loaded when it's opened.
const ScreenshotStudio = lazyRetry(() => import('../components/tools/ScreenshotStudio.jsx'))

// Mounted where the phone has tools of its own (Bridge AI through the relay, ToolHost.jsx; the page
// of tools bundled in the apps, main.jsx): a phone tool's form when one is asked for
// (openTool(id, files, door, { where: 'phone' })), and, with no computer, what a tool that needs one
// would do and how to pair one ({ where: 'away' }). pair: back to the start screen, to pair; paired:
// the computer that opens instead, when there is one (main.jsx).
// A tool's form minimized while it runs stays here, out of sight, its work going on in this page
// (the phone's tools run in it): its card in the tray (JobTray.jsx) until it's opened again or, once
// it's done, closed. Another form opened over one that runs minimizes it.
export default function PhoneHost({ pair = null, paired = null }) {
  const [open, setOpen] = useState(null) // { studio, files } or { away }
  const [forms, setForms] = useState([]) // [{ key, tool, files, mini }]: the one open, and the ones minimized
  const states = useRef(new Map()) // key -> each form's state (form, running, done)
  const [caps, setCaps] = useState(null)
  useEffect(() => { appCaps().then(setCaps) }, [])
  // (The one open now, minimized while it runs, else gone.)
  const aside = (fs, but = null) => fs.filter((f) => f.key !== but && (f.mini || states.current.get(f.key) === 'running')).map((f) => (f.mini ? f : { ...f, mini: true }))
  useEffect(() => {
    if (!caps) return undefined
    const on = (e) => {
      const d = e.detail || {}
      if (d.where === 'phone') {
        const tool = phoneToolOf(d.id, caps)
        if (!tool) return
        const files = (d.files || []).filter((f) => f instanceof Blob)
        if (tool.link === 'screenshot') setOpen({ studio: tool, files })
        else setForms((fs) => [...aside(fs), { key: `${tool.id}:${Date.now()}`, tool, files, mini: false }])
      } else if (d.where === 'away') { const tool = computerOnly().find((x) => x.id === d.id); if (tool) setOpen({ away: tool }) }
    }
    window.addEventListener('bridge-tool', on)
    return () => window.removeEventListener('bridge-tool', on)
  }, [caps])
  const close = (key) => { states.current.delete(key); setForms((fs) => fs.filter((f) => f.key !== key)) }
  const minimize = (key) => setForms((fs) => fs.map((f) => (f.key === key ? { ...f, mini: true } : f)))
  const restore = (key) => setForms((fs) => { const f = fs.find((x) => x.key === key); return f ? [...aside(fs, key), { ...f, mini: false }] : fs })
  return (
    <>
      {forms.map((f) => <PhoneTool key={f.key} tool={f.tool} caps={caps} files={f.files} mini={f.mini} onState={(st) => states.current.set(f.key, st)}
        onMinimize={() => minimize(f.key)} onOpen={() => restore(f.key)} onClose={() => close(f.key)} />)}
      {open?.studio && <Suspense fallback={null}><ScreenshotStudio tool={open.studio} files={open.files} onClose={() => setOpen(null)} /></Suspense>}
      {open?.away && <Away tool={open.away} pair={pair} paired={paired} onClose={() => setOpen(null)} />}
    </>
  )
}

// A tool that runs on a computer, asked for here: what it does, and the way to pair one, or to open yours.
function Away({ tool, pair, paired, onClose }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.focus()
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])
  const color = tool.color || PHONE_GROUPS.find((g) => g.id === tool.group)?.color || groupColor(tool.group)
  return createPortal(
    <div className="modal-backdrop tl-backdrop pt-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal tl-dialog pt-dialog" role="dialog" aria-label={t(tool.name)} data-away={tool.id}>
        <header className="modal-head">
          <span className="tl-head-ico" data-c={color}><Icon name={tool.icon} size={16} /></span>
          <h3>{t(tool.name)}</h3>
          <span className="tl-head-group muted small">{t('Needs a computer')}</span>
          <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <p className="tl-about muted">{t(tool.about)}</p>
        <p className="small pt-away">{paired ? t('This one runs on your computer. Open {computer}, and it\'s in Tools there, with the phone\'s own.', { computer: paired.name || t('your computer') })
          : t('This one runs on your computer, with Bridge AI on it. Pair this phone with it, and it\'s here in Tools, with the phone\'s own.')}</p>
        <footer className="modal-foot">
          <span className="muted small tl-where">{!paired && t('Bridge AI for your computer is free, from boldbridge.ai.')}</span>
          <button ref={ref} type="button" className="btn small" onClick={onClose}>{t('Not now')}</button>
          {pair && <button type="button" className="btn small primary pt-go" onClick={pair}><span>{toComputer(paired)}</span></button>}
        </footer>
      </div>
    </div>,
    document.body,
  )
}

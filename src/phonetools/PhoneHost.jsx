import { Suspense, useEffect, useRef, useState } from 'react'
import { lazyRetry } from '../lazyRetry.js'
import { createPortal } from 'react-dom'
import Icon from '../components/Icon.jsx'
import { t } from '../i18n/index.js'
import { groupColor } from '../tools.js'
import PhoneTool from './PhoneTool.jsx'
import { phoneToolOf, computerOnly, PHONE_GROUPS } from './catalog.js'
import { caps as appCaps } from './native.js'

// Screenshot Studio, a screen of its own (a picture marked up and framed): loaded when it's opened.
const ScreenshotStudio = lazyRetry(() => import('../components/tools/ScreenshotStudio.jsx'))

// Mounted where the phone has tools of its own (Bridge AI through the relay, ToolHost.jsx; the page
// of tools bundled in the apps, main.jsx): a phone tool's form when one is asked for
// (openTool(id, files, door, { where: 'phone' })), and, with no computer, what a tool that needs one
// would do and how to pair one ({ where: 'away' }). pair: back to the start screen, to pair.
export default function PhoneHost({ pair = null }) {
  const [open, setOpen] = useState(null) // { tool, files } or { away }
  const [caps, setCaps] = useState(null)
  useEffect(() => { appCaps().then(setCaps) }, [])
  useEffect(() => {
    if (!caps) return undefined
    const on = (e) => {
      const d = e.detail || {}
      if (d.where === 'phone') { const tool = phoneToolOf(d.id, caps); if (tool) setOpen({ tool, files: (d.files || []).filter((f) => f instanceof Blob) }) }
      else if (d.where === 'away') { const tool = computerOnly().find((x) => x.id === d.id); if (tool) setOpen({ away: tool }) }
    }
    window.addEventListener('bridge-tool', on)
    return () => window.removeEventListener('bridge-tool', on)
  }, [caps])
  if (open?.tool?.link === 'screenshot') return <Suspense fallback={null}><ScreenshotStudio tool={open.tool} files={open.files} onClose={() => setOpen(null)} /></Suspense>
  if (open?.tool) return <PhoneTool key={open.tool.id} tool={open.tool} caps={caps} files={open.files} onClose={() => setOpen(null)} />
  if (open?.away) return <Away tool={open.away} pair={pair} onClose={() => setOpen(null)} />
  return null
}

// A tool that runs on a computer, asked for with none paired: what it does, and the way to pair one.
function Away({ tool, pair, onClose }) {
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
        <p className="small pt-away">{t('This one runs on your computer, with Bridge AI on it. Pair this phone with it, and it\'s here in Tools, with the phone\'s own.')}</p>
        <footer className="modal-foot">
          <span className="muted small tl-where">{t('Bridge AI for your computer is free, from boldbridge.ai.')}</span>
          <button ref={ref} type="button" className="btn small" onClick={onClose}>{t('Not now')}</button>
          {pair && <button type="button" className="btn small primary" onClick={pair}>{t('Pair a Computer')}</button>}
        </footer>
      </div>
    </div>,
    document.body,
  )
}

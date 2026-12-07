import { useEffect, useState } from 'react'
import { t } from '../../i18n/index.js'
import './screenshot.css'

// The bar over everything while Screenshot Studio captures a scrolling page (?shot=bar, a small
// window desktop/screenshot.js opens while Bridge AI's own window is out of the way): which window,
// how far it's got, who's scrolling it, and Stop (Esc too).
export default function ShotBar() {
  const [s, setS] = useState(null)
  useEffect(() => {
    document.documentElement.classList.add('is-shot-bar')
    document.title = 'Bridge AI scrolling capture'
    let live = true
    let tm = null
    const look = async () => {
      const v = await window.bridgeApp?.shot?.bar?.().catch(() => null)
      if (!live) return
      setS(v || null)
      tm = setTimeout(look, 300)
    }
    look()
    return () => { live = false; clearTimeout(tm) }
  }, [])
  const stop = () => window.bridgeApp?.shot?.stop?.().catch(() => {})
  if (!s?.on) return <main className="shot-barwin"><span className="shot-dot off" aria-hidden="true" /><span className="shot-barwin-text"><b>{t('Scrolling capture')}</b><small>{s?.stopped ? t('Stopping…') : t('Starting…')}</small></span></main>
  const px = s.px ? t('{n} pixels', { n: Number(s.px).toLocaleString() }) : t('Starting…')
  return (
    <main className="shot-barwin" role="status">
      <span className="shot-dot" aria-hidden="true" />
      <span className="shot-barwin-text">
        <b>{t('Capturing {name}', { name: s.name || s.app || t('the window') })}</b>
        <small>{s.stopped ? t('Stopping…') : `${px} · ${s.note || (s.auto ? t('Scrolling it for you; Esc or Stop when done') : t('Scroll it down; Esc or Stop when done'))}`}</small>
      </span>
      <button type="button" className="btn small danger" onClick={stop} disabled={s.stopped}>{t('Stop')}</button>
    </main>
  )
}

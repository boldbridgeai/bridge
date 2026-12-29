import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import Icon from '../components/Icon.jsx'
import { t } from '../i18n/index.js'
import './voice.css'

// Talk over other apps (?talkcard=1, desktop/talkcard.js): one small line while its microphone is on and Bridge AI
// isn't in front. What it's doing, what's about to be sent with Stop, and End. The conversation is the main window's.
const now = () => window.bridgeTalkNow || null
const subscribe = (f) => { window.addEventListener('bridge-talk-now', f); return () => window.removeEventListener('bridge-talk-now', f) }
const say = (o) => window.bridgeApp?.talkCard?.(o)
const ICON = { paused: 'pause', muted: 'mic-off', lost: 'mic-off', far: 'mic-off', speaking: 'wave' }

export default function MiniTalk() {
  const s = useSyncExternalStore(subscribe, now)
  const el = useRef(null)
  useLayoutEffect(() => { if (el.current) say({ height: el.current.offsetHeight + 12 }) })
  if (!s) return null
  return (
    <div className="mini-talk" ref={el} role="region" aria-label={t('Talk to Chief of Staff')} data-state={s.state}>
      <div className="mini-talk-row">
        <span className={`mini-talk-mark s-${s.state}`} aria-hidden="true"><Icon name={ICON[s.state] || 'mic'} size={16} /></span>
        <span className="mini-talk-words"><b role="status">{s.label}</b><span>{s.line}</span></span>
        <button type="button" className="btn small" onClick={() => say({ do: 'end' })}>{t('End')}</button>
      </div>
      {(s.keep || s.anyway) && <button type="button" className="btn small" onClick={() => say({ do: 'stay' })}><Icon name="mic" size={13} /> {s.anyway ? t('Talk Anyway') : t('Keep going')}</button>}
      {s.sends.map((x) => (
        <div className="mini-talk-row" key={x.id}>
          <span className="mini-talk-send">{x.what}</span>
          <button type="button" className="btn small" onClick={() => say({ do: 'stop', id: x.id })}>{t('Stop')}</button>
        </div>
      ))}
    </div>
  )
}

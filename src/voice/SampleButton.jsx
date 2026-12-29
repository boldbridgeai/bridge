import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { hear } from './speak.js'
import { t } from '../i18n/index.js'

// A button that plays a voice's sample (speak.js hear), before its download: Settings, and Talk's card. Pressed
// again, or another one pressed, it stops. onError(why): it couldn't be played.
let stopLast = null
export default function SampleButton({ name, className = '', onError = () => {}, children }) {
  const [on, setOn] = useState(false)
  const stop = useRef(null)
  useEffect(() => () => stop.current?.(), [])
  const press = () => {
    if (on) { stop.current?.(); return }
    stopLast?.()
    onError(null)
    setOn(true)
    stop.current = stopLast = hear(name, (why) => { setOn(false); if (why) onError(t('{name} couldn\'t be played: {why}', { name, why })) })
  }
  return (
    <button type="button" className={className} aria-pressed={on} title={on ? t('Stop {name}', { name }) : t('Play {name}', { name })} onClick={press}>
      <Icon name={on ? 'stop' : 'play'} size={11} /> {children}
    </button>
  )
}

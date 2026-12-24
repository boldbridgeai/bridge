import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { modelsLoading } from '../api.js'
import { t, tx } from '../i18n/index.js'
import './modelLoading.css'

// "Loading the model…": a model Bridge AI runs on this computer let go of its memory after it was
// idle (server/letgo.js) and is loading again for what you asked (a chat, a dictation to tidy, a
// sentence read aloud, a meeting's speech), so a wait for it is never a silent one. Said by the live
// feed (event: loading) as it starts and ends; shown after half a second, so a quick load isn't a flash.
const WHAT = {
  llm: tx('Loading the local model…'),
  speech: tx('Loading the speech model…'),
  whisper: tx('Loading the speech model…'),
  voice: tx('Loading the natural voice…'),
}
export default function ModelLoading() {
  const [list, setList] = useState(() => modelsLoading.get())
  const [shown, setShown] = useState(false)
  useEffect(() => modelsLoading.subscribe(setList), [])
  useEffect(() => {
    if (!list.length) { setShown(false); return undefined }
    const id = setTimeout(() => setShown(true), 500)
    return () => clearTimeout(id)
  }, [list.length])
  if (!shown || !list.length) return null
  // (It takes more memory than is free: said, with one that's here and takes less.)
  const short = list.find((x) => x.short)
  const slow = !short ? '' : short.smaller
    ? t('Little memory is free, so this computer may slow down. {model} is downloaded and takes less: change it in Open Models.', { model: short.smaller })
    : t('Little memory is free, so this computer may slow down.')
  return (
    <div className="model-loading" role="status" aria-live="polite">
      <Icon name="refresh" size={12} className="spin" />
      <span>{[...new Set(list.map((x) => t(WHAT[x.kind] || tx('Loading the model…'))))].join(' ')}{slow && ` ${slow}`}</span>
    </div>
  )
}

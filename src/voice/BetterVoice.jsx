import { useEffect, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { how, better, download, notNow, sampleOf } from './speak.js'
import SampleButton from './SampleButton.jsx'
import { t } from '../i18n/index.js'
import './better.css'

// In Talk's card, for someone answers are read to already by the natural voice from before Phonon: once, in a line, that
// there's one closer to a person's, with its size, a sample of it, and Not now, which is the last they hear of
// it here (Settings › Meetings & Voice › Spoken Answers has it). Answers go on being read with the one they have; the
// new one reads the next once it's here. Nobody who picked their voice is asked (speak.js better).
export default function BetterVoice() {
  const [o, setO] = useState(null)
  const [done, setDone] = useState(false)
  const [err, setErr] = useState(null)
  const look = async (fresh = false) => { const h = await how({ fresh }).catch(() => null); if (h) setO(better(h)); return h }
  useEffect(() => { let on = true; how().then((h) => { if (on) setO(better(h)) }).catch(() => {}); return () => { on = false } }, [])
  const going = o?.downloading != null
  useEffect(() => {
    if (!going) return undefined
    const id = setInterval(async () => { const h = await look(true); if (h?.naturals?.[0]?.have) setDone(true) }, 1500)
    return () => clearInterval(id)
  }, [going])
  if (done) return <p className="muted small talk-note" role="status">{t('The new voice is ready. It reads what comes next.')}</p>
  if (!o) return null
  if (going) {
    return (
      <div className="talk-voice talk-better" role="status">
        <span className="vs-bar" role="progressbar" aria-valuenow={o.downloading} aria-valuemin={0} aria-valuemax={100} aria-label={t('Downloading the voice')}><span style={{ width: `${o.downloading}%` }} /></span>
        <span className="talk-voice-line">{t('Downloading the new voice: {n}%.', { n: o.downloading })}</span>
      </div>
    )
  }
  const get = async () => {
    setErr(null)
    setO({ ...o, downloading: 0, error: null })
    try { await download(o.id) } catch (e) { setO({ ...o, error: e?.message || t('It didn\'t start.') }); return }
    look(true)
  }
  const why = o.error || err
  return (
    <div className="talk-voice talk-better" role="group" aria-label={t('Voice')}>
      <span className="talk-voice-line">{o.error ? t('The voice didn\'t download: {why}', { why }) : err || t('There\'s a new voice that sounds more like a person: one {size} download.', { size: t('{n} MB', { n: o.mb }).replace(' ', '\u00a0') })}</span>
      <span className="talk-voice-acts">
        <button type="button" className="btn small talk-better-get" onClick={get}><Icon name="download" size={12} /> {o.error ? t('Try again') : t('Download')}</button>
        {sampleOf(o.name) && <SampleButton name={o.name} className="btn small talk-better-hear" onError={setErr}>{t('Hear it')}</SampleButton>}
        <button type="button" className="link-btn talk-better-no" onClick={() => { notNow(o.id); setO(null) }}>{t('Not now')}</button>
      </span>
    </div>
  )
}

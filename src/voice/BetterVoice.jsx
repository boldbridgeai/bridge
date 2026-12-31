import Icon from '../components/Icon.jsx'
import { t } from '../i18n/index.js'

// In Talk's card (TalkFace.jsx), open, in the window and over other apps alike: the voice closer to a person's, offered in
// a line with its size, a sample of it and Not now. offer: better.js's. act(what): what was pressed (card.js press).
export default function BetterVoice({ offer: o, act }) {
  if (o.done) return <p className="talk-note talk-better" role="status">{t('The new voice is ready. It reads what comes next.')}</p>
  if (o.downloading != null) {
    return (
      <div className="talk-voice talk-better" role="status">
        <span className="vs-bar" role="progressbar" aria-valuenow={o.downloading} aria-valuemin={0} aria-valuemax={100} aria-label={t('Downloading the voice')}><span style={{ width: `${o.downloading}%` }} /></span>
        <span className="talk-voice-line">{t('Downloading the new voice: {n}%.', { n: o.downloading })}</span>
      </div>
    )
  }
  return (
    <div className="talk-voice talk-better" role="group" aria-label={t('Voice')}>
      <span className="talk-voice-line">{o.error || t('There\'s a new voice that sounds more like a person: one {size} download.', { size: t('{n} MB', { n: o.mb }).replace(' ', '\u00a0') })}</span>
      <span className="talk-voice-acts">
        <button type="button" className="btn small talk-better-get" onClick={() => act('better')}><Icon name="download" size={12} /> {o.again ? t('Try again') : t('Download')}</button>
        {o.name && <button type="button" className="btn small talk-better-hear" aria-pressed={!!o.playing} title={o.playing ? t('Stop {name}', { name: o.name }) : t('Play {name}', { name: o.name })} onClick={() => act('hear')}><Icon name={o.playing ? 'stop' : 'play'} size={11} /> {t('Hear it')}</button>}
        <button type="button" className="fc-link talk-better-no" onClick={() => act('later')}>{t('Not now')}</button>
      </span>
    </div>
  )
}

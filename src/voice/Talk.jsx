import { useEffect, useRef } from 'react'
import Icon from '../components/Icon.jsx'
import { useDictation, eventTime, keysPlatform, getState as micState, isPaused } from '../dictation/controller.js'
import { parseKey, isKeyDown, isKeyUp } from '../../shared/dictation/keys.js'
import { useKeyStatus, talkKeyNow, talkKeyLabel, keyLost, keyStatus } from './key.js'
import { useTalk, talkPress, talkRelease, talkCancel, talkTap, endTalk, stopVoice, stopSends, heldSends, setListening, sayAgain, talkSend, configureTalk, talkState, getVoice, plainVoice } from './talk.js'
import { forCard } from './ear.js'
import { usePoll, cloudOnly } from '../api.js'
import { t } from '../i18n/index.js'
import './voice.css'

// Talk to Chief of Staff (talk.js), on screen: the card that opens over whatever you're on while you
// talk (TalkCard), the Talk button (the top bar's on a computer, the Chief of Staff's own, Home's on a
// phone), the Talk key anywhere in the window (TalkKeys) and the sends held a moment, shown in every
// window with Stop and Send now. Nothing internal is shown: agents by their names, never pane ids.
const QUIET = { phase: 'idle' }
const NONE = []
const ofTalk = (m) => (m.target?.kind === 'talk' ? m : QUIET)

// Held, it listens until let go; tapped (or Enter on it), until it's pressed again. keys: /api/config's
// talk, for the top bar's: its key beside the name (key.js), and a dot when it stopped being heard
// from other apps, which its title and the card say.
export function TalkButton({ className = '', label = true, size = 14, keys = null }) {
  const mic = useDictation(ofTalk)
  const status = useKeyStatus()
  const key = keys && talkKeyLabel(keys, status)
  const lost = keys && keyLost(keys, status)
  const title = lost ? t('Hold to talk to your Chief of Staff. {key} stopped being heard from other apps: Settings › Meetings & Voice › Spoken Answers can start it again.', { key })
    : key ? t('Hold to talk to your Chief of Staff ({key}); it answers out loud', { key }) : t('Hold to talk to your Chief of Staff; it answers out loud')
  const on = mic.phase === 'opening' || mic.phase === 'listening'
  const down = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    talkPress(eventTime(e))
    const up = (u) => { window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); talkRelease(eventTime(u)) }
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
  }
  return (
    <button type="button" className={`talk-btn${on ? ' on' : ''}${className ? ` ${className}` : ''}`} onPointerDown={down}
      onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); talkTap() } }}
      aria-pressed={on} aria-label={t('Talk to Chief of Staff')} title={title} data-lost={lost ? '' : undefined}>
      <Icon name={on ? 'wave' : 'talk-back'} size={size} />{label && <span>{t('Talk')}</span>}{key && <kbd className="hide-touch">{key}</kbd>}{lost && <i className="talk-lost" aria-hidden="true" />}
    </button>
  )
}

// Above the Chief of Staff's message box: Talk, and how to use it.
export function TalkBar() {
  const conf = usePoll(cloudOnly ? null : '/config', 10 * 60 * 1000).data
  const key = talkKeyLabel(conf?.talk, useKeyStatus())
  return (
    <div className="ask-bar talk-bar" role="group" aria-label={t('Talk')}>
      <TalkButton className="ask-btn" />
      <span className="ask-line">{key ? t('Hold Talk, or {key} anywhere, and say what you need. It answers out loud.', { key }) : t('Hold Talk and say what you need. It answers out loud.')}</span>
    </div>
  )
}

// The Talk key anywhere in the window: held, it listens until let go; tapped, until it's pressed
// again. The desktop app hears it from other apps too (desktop/talkkey.js) and tells this window
// (bridge-talk-key), as it does the Computer Use Key. One key on its own (the right Alt) isn't kept
// from the page: another key pressed while it's held is a character typed with it, and drops it. Esc stops what's about to be sent, else the
// voice, and with nothing going on, ends the conversation (the card's data-esc keeps the window's own
// Esc out of it). conf: /api/config's talk.
export function TalkKeys({ conf }) {
  useEffect(() => { configureTalk(conf) }, [conf])
  const accel = talkKeyNow(conf, useKeyStatus())
  useEffect(() => {
    const k = accel ? parseKey(accel, keysPlatform()) : null
    let held = false
    const down = (e) => {
      if (k && isKeyDown(e, k)) {
        if (!k.lone) { e.preventDefault(); e.stopPropagation() }
        if (!e.repeat && !held && !isPaused()) { held = true; talkPress(eventTime(e)) }
        return
      }
      if (k?.lone && held && e.code !== 'ControlLeft') { held = false; talkCancel(); return }
      if (e.key !== 'Escape') return
      const s = talkState()
      // (Before anything else has it: a send is held only a moment.)
      if (s.open && s.sends.length) { e.preventDefault(); stopSends(); return }
      if (e.defaultPrevented) return
      if (s.speaking) { e.preventDefault(); stopVoice(); return }
      if (s.open && micState().phase === 'idle') { e.preventDefault(); endTalk() }
    }
    const up = (e) => { if (k && held && isKeyUp(e, k)) { held = false; e.preventDefault(); talkRelease(eventTime(e)) } }
    const blur = () => { if (held) { held = false; talkRelease() } }
    // From the desktop app: { type: 'down' | 'up' | 'cancel', at } (and its status: key.js).
    const fromApp = (e) => { const d = e.detail || {}; if (d.type === 'down') { if (!isPaused()) talkPress(Number(d.at) || Date.now()) } else if (d.type === 'up') talkRelease(Number(d.at) || Date.now()); else if (d.type === 'cancel') talkCancel() }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    window.addEventListener('bridge-talk-key', fromApp)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('bridge-talk-key', fromApp)
    }
  }, [accel])
  return null
}

// What it's doing now, in words.
function doingLine(d) {
  if (!d) return null
  if (d.kind === 'look') return t('Looking at your agents…')
  if (d.kind === 'read') return d.name ? t('Reading {name}…', { name: d.name }) : t('Reading an agent…')
  if (d.kind === 'send') return d.name ? t('Sending to {name}…', { name: d.name }) : t('Sending it on…')
  if (d.kind === 'start') return t('Starting an agent…')
  if (d.kind === 'delegate') return t('Handing it to a helper…')
  if (d.kind === 'wait') return t('Waiting on an agent…')
  if (d.kind === 'tasks') return t('Updating its tasks…')
  return t('The Chief of Staff is working on it…')
}

// A send held a moment: who to and a few words of it, the time left, Stop and Send now.
function Sends({ sends }) {
  return (
    <ul className="talk-sends" aria-label={t('Waiting to send')}>
      {sends.map((s) => (
        <li key={s.id} className="talk-send">
          <Icon name="send" size={13} />
          <span className="talk-send-what">
            {s.waits || s.missed ? t('For {to}: {brief}', { to: s.to, brief: s.brief }) : t('Sending to {to}: {brief}', { to: s.to, brief: s.brief })}
            {s.waits && <span className="talk-send-why">{t('Not sent yet. It waits for you to press Send now or Stop.')}</span>}
            {s.missed && <span className="talk-send-why">{t('Not sent: nobody pressed Send now or Stop for five minutes.')}</span>}
          </span>
          <span className="talk-send-acts">
            {s.missed ? <button type="button" className="btn small" onClick={() => talkSend(s.id, 'stop')}>{t('Close')}</button> : <>
              <button type="button" className="btn small" onClick={() => stopSends(s)}><Icon name="stop" size={11} /> {t('Stop')}</button>
              <button type="button" className="btn small primary" onClick={() => talkSend(s.id, 'now')}>{t('Send now')}</button>
            </>}
          </span>
        </li>
      ))}
    </ul>
  )
}

// No good voice here yet: the natural one's download, with its size, and the basic one as the other choice.
// Answers show in the card meanwhile.
function VoiceOffer({ offer: o }) {
  const size = t('{n} MB', { n: o.mb })
  const plain = o.plain && <button type="button" className="link-btn talk-plain" onClick={plainVoice}>{t('Use the basic voice')}</button>
  if (o.downloading != null) {
    return (
      <div className="talk-voice" role="status">
        <span className="vs-bar" role="progressbar" aria-valuenow={o.downloading} aria-valuemin={0} aria-valuemax={100} aria-label={t('Downloading the voice')}><span style={{ width: `${o.downloading}%` }} /></span>
        <span className="talk-voice-line">{t('Downloading the voice: {n}%. Answers show here until it\'s ready.', { n: o.downloading })}</span>
      </div>
    )
  }
  return (
    <div className="talk-voice" role="group" aria-label={t('Voice')}>
      <span className="talk-voice-line">{o.error ? t('The voice didn\'t download: {why}', { why: o.error }) : t('To answer aloud, it needs a natural voice: one {size} download.', { size })}</span>
      <span className="talk-voice-acts"><button type="button" className="btn small primary talk-voice-get" onClick={getVoice}><Icon name="download" size={12} /> {o.error ? t('Try again') : t('Download')}</button>{plain}</span>
    </div>
  )
}

// The card: over whatever you're on, never taking you from it. With it closed, the sends held a
// moment by a conversation on another device (sends: the fleet's), with Stop and Send now.
export function TalkCard({ phone = false, sends = NONE, elsewhere = null, onOpenChief = null, keys = null }) {
  const s = useTalk()
  const status = useKeyStatus()
  const mic = useDictation(ofTalk)
  const answerEl = useRef(null)
  useEffect(() => { if (s.open) heldSends(sends) }, [sends, s.open])
  useEffect(() => { setListening(elsewhere) }, [elsewhere])
  useEffect(() => { const el = answerEl.current; if (el) el.scrollTop = el.scrollHeight }, [s.answer, s.report])
  if (!s.open) {
    if (!sends.length) return null
    return (
      <div className={`talk-card talk-only-sends${phone ? ' phone' : ''}`} role="region" aria-label={t('Chief of Staff')}>
        <Sends sends={sends} />
      </div>
    )
  }
  const listening = mic.phase === 'opening' || mic.phase === 'listening'
  const writing = mic.phase === 'working'
  const held = s.sends.some((x) => !x.waits) && !writing && (!listening || s.follow)
  const waits = !held && s.sends.length > 0 && !writing && !listening && !s.speaking
  const line = held ? (listening ? t('About to send. Say "stop" to cancel it.') : t('About to send. Press Stop to cancel it.'))
    : waits ? t('Waiting for you.')
    : listening ? (s.follow ? t('Listening for a follow-up…') : mic.mode === 'free' ? t('Listening… press Talk again when you\'re done') : t('Listening… let go when you\'re done'))
    : writing ? (mic.early ? t('Still writing out the last one…') : t('Turning it into text…'))
      : s.phase === 'asking' ? t('Asking…')
        : s.phase === 'error' ? s.error
          : s.queued ? t('It\'s finishing something first; yours is next.')
            : s.speaking ? (s.report ? t('Reading an update aloud…') : t('Reading the answer aloud…'))
              : s.phase === 'answering' ? (doingLine(s.doing) || t('The Chief of Staff is working on it…'))
                : s.phase === 'answered' ? (s.lone ? t('An update from your Chief of Staff.') : t('Hold Talk to say more, or End.'))
                  : t('Hold Talk and say what you need.')
  const you = listening || writing ? mic.live || '' : s.heard
  const busy = !waits && (s.phase === 'asking' || (s.phase === 'answering' && !s.speaking))
  const shown = s.report || s.answer
  return (
    <div className={`talk-card${phone ? ' phone' : ''}${listening ? ' on' : ''}`} role="dialog" aria-label={t('Talk to Chief of Staff')} data-mic={mic.phase} data-phase={s.phase} data-esc>
      <div className="talk-head">
        <span className={`talk-mark${listening ? ' on' : ''}`} aria-hidden="true"><Icon name={listening ? 'wave' : 'talk-back'} size={14} /></span>
        <b className="talk-title">{onOpenChief ? <button type="button" className="link-btn" onClick={onOpenChief}>{t('Chief of Staff')}</button> : t('Chief of Staff')}</b>
        <button type="button" className="win-btn talk-x" onClick={endTalk} aria-label={t('End')} title={t('End the conversation')}><Icon name="x" size={13} /></button>
      </div>
      <p className={`talk-line${s.phase === 'error' ? ' error' : ''}`} role="status">
        {(busy || writing) && <Icon name="refresh" size={11} className="spin" />}
        {listening && <span className={`talk-dot${s.follow ? ' follow' : ''}`} aria-hidden="true" />}
        <span>{line}</span>
      </p>
      {you && <p className="talk-you"><span className="talk-who">{t('You')}</span> {you}</p>}
      {shown && <div className="talk-answer" ref={answerEl}>{s.report || forCard(s.answer)}</div>}
      {s.offer && <VoiceOffer offer={s.offer} />}
      {!s.voice && !s.offer && shown && <p className="muted small talk-note">{t('This device has no voice to read answers with, so they\'re shown here.')}</p>}
      {s.note && <p className="muted small talk-note">{s.note}</p>}
      {!phone && keyLost(keys, status) && <p className="muted small talk-note talk-key-lost">{t('{key} stopped being heard from other apps.', { key: talkKeyLabel(keys, status) })} <button type="button" className="link-btn" onClick={() => keyStatus('retry')}>{t('Try again')}</button></p>}
      {(s.sends.length > 0 || s.missed.length > 0) && <Sends sends={[...s.sends, ...s.missed]} />}
      <div className="talk-acts">
        <TalkButton className="talk-main" />
        {/* (With a send held, its own Stop is the only one: it stops the send and the voice.) */}
        {s.speaking && !s.sends.length && <button type="button" className="btn small talk-stop" onClick={stopVoice}><Icon name="stop" size={11} /> {t('Stop')}</button>}
        {!s.speaking && s.voice && shown && (s.phase === 'answered' || s.lone) && <button type="button" className="btn small talk-again" onClick={sayAgain}><Icon name="repeat" size={11} /> {t('Again')}</button>}
        {s.phase === 'error' && onOpenChief && <button type="button" className="btn small talk-chat" onClick={onOpenChief}>{t('Open its chat')}</button>}
        <span className="talk-gap" />
        <button type="button" className="btn small talk-end" onClick={endTalk}>{t('End')}</button>
      </div>
    </div>
  )
}

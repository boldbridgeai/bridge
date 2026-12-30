import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { useDictation, eventTime, keysPlatform, getState as micState, isPaused } from '../dictation/controller.js'
import { parseKey, isKeyDown, isKeyUp } from '../../shared/dictation/keys.js'
import { useKeyStatus, talkKeyNow, talkKeyLabel, keyLost, keyStatus } from './key.js'
import { useTalk, talkPress, talkRelease, talkCancel, talkTap, endTalk, stopVoice, stopSends, heldSends, showOver, notSeen, setListening, setTalking, sayAgain, talkSend, configureTalk, talkState, getVoice, plainVoice, muteTalk, stayTalking, micAgain, keepCard, setTalkMeeting, startTalk, openTalk } from './talk.js'
import { micLevel } from './converse.js'
import { playingNow } from './player.js'
import { sampleOf } from './speak.js'
import SampleButton from './SampleButton.jsx'
import BetterVoice from './BetterVoice.jsx'
import PhoneTalk from './PhoneTalk.jsx'
import { forCard } from '../../shared/talk/ear.js'
import { usePoll, cloudOnly } from '../api.js'
import { takeTalkLink } from '../earlyLink.js'
import { t, tx } from '../i18n/index.js'
import './voice.css'

// Talk to Chief of Staff (talk.js), on screen: the card that opens over whatever you're on while you
// talk (TalkCard), the Talk button (the top bar's on a computer, the Chief of Staff's own, Home's on a
// phone), the Talk key anywhere in the window (TalkKeys) and the sends held a moment, shown in every
// window with Stop and Send now. Nothing internal is shown: agents by their names, never pane ids.
const QUIET = { phase: 'idle' }
const NONE = []
const ofTalk = (m) => (m.target?.kind === 'talk' ? m : QUIET)
const convOf = (s) => s.conv?.state || null

// Held, it listens until let go; tapped (or Enter on it), it's a conversation, which another tap breaks into or
// ends. keys: /api/config's
// talk, for the top bar's: its key beside the name (key.js), and a dot when it stopped being heard
// from other apps, which its title and the card say.
export function TalkButton({ className = '', label = true, size = 14, keys = null }) {
  const mic = useDictation(ofTalk)
  const conv = useTalk(convOf)
  const status = useKeyStatus()
  const key = keys && talkKeyLabel(keys, status)
  const lost = keys && keyLost(keys, status)
  const title = conv ? t('In a conversation with your Chief of Staff: press to break in, or to end it') : lost ? t('Hold to talk to your Chief of Staff. {key} stopped being heard from other apps: Settings › Meetings & Voice › Spoken Answers can start it again.', { key })
    : key ? t('Tap to start a conversation with your Chief of Staff, or hold to ask one thing ({key})', { key }) : t('Tap to start a conversation with your Chief of Staff, or hold to ask one thing')
  const on = mic.phase === 'opening' || mic.phase === 'listening' || (!!conv && conv !== 'muted' && conv !== 'lost' && conv !== 'paused')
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

// A phone's, in its top bar, so on every tab: one tap, and you're talking.
export function PhoneTalkButton() {
  const on = useTalk((s) => s.full)
  return <button type="button" className={`win-btn pt-btn${on ? ' on' : ''}`} onClick={startTalk} aria-label={t('Talk to Chief of Staff')}><Icon name={on ? 'wave' : 'talk-back'} size={19} /></button>
}

// Above the Chief of Staff's message box: Talk, and how to use it.
export function TalkBar() {
  const conf = usePoll(cloudOnly ? null : '/config', 10 * 60 * 1000).data
  const key = talkKeyLabel(conf?.talk, useKeyStatus())
  return (
    <div className="ask-bar talk-bar" role="group" aria-label={t('Talk')}>
      <TalkButton className="ask-btn" />
      <span className="ask-line">{conf?.talk?.follow === false ? t('Tap Talk, say what you need, and tap it again. It answers out loud.') : key ? t('Tap Talk, or {key} anywhere, and just talk. It answers out loud. Hold it to ask one thing.', { key }) : t('Tap Talk and just talk. It answers out loud. Hold it to ask one thing.')}</span>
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
  // (?talk in the address: once the settings are in, as they say whether a tap is a conversation.)
  const linked = useRef(undefined)
  useEffect(() => { linked.current ??= takeTalkLink(); if (linked.current && conf) { linked.current = false; openTalk() } }, [conf])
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
      if (s.open && s.sends.some((x) => !x.waits)) { e.preventDefault(); stopSends(); return }
      if (e.defaultPrevented) return
      if (s.speaking) { e.preventDefault(); stopVoice(); return }
      // (Pressed in a box, a terminal or a window of its own, Esc is for that: a conversation goes on.)
      if (s.conv && e.target?.closest?.('input, textarea, select, [contenteditable], .xterm, [role="dialog"]')) return
      if (s.open && micState().phase === 'idle') { e.preventDefault(); endTalk() }
    }
    const up = (e) => { if (k && held && isKeyUp(e, k)) { held = false; e.preventDefault(); talkRelease(eventTime(e)) } }
    const blur = () => { if (held) { held = false; talkRelease() } }
    // From the desktop app: { type: 'down' | 'up' | 'cancel', at } (and its status: key.js).
    const fromApp = (e) => { const d = e.detail || {}; if (d.type === 'down') { if (!isPaused()) talkPress(Number(d.at) || Date.now(), { away: d.away === true || document.hidden }) } else if (d.type === 'end') endTalk(); else if (d.type === 'stop') stopSends(d.id || null); else if (d.type === 'stay') stayTalking(); else if (d.type === 'unseen') notSeen(); else if (d.type === 'up') talkRelease(Number(d.at) || Date.now()); else if (d.type === 'cancel') talkCancel() }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    window.addEventListener('bridge-talk-key', fromApp)
    window.addEventListener('bridge-open-talk', openTalk)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('bridge-talk-key', fromApp)
      window.removeEventListener('bridge-open-talk', openTalk)
    }
  }, [accel])
  return null
}

// What it's doing now, in words.
export function doingLine(d) {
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
export function Sends({ sends }) {
  const { refused, anyway } = useTalk()
  return (
    <ul className="talk-sends" aria-label={t('Waiting to send')}>
      {sends.map((s) => (
        <li key={s.id} className="talk-send">
          <Icon name="send" size={13} />
          <span className="talk-send-what">
            {s.waits || s.missed ? t('For {to}: {brief}', { to: s.to, brief: s.brief }) : t('Sending to {to}: {brief}', { to: s.to, brief: s.brief })}
            {s.waits && <span className="talk-send-why">{anyway ? t('Not sent yet. Others on the call may be heard too, so press Send now to send it.') : t('Not sent yet. It waits for you to press Send now or Stop.')}</span>}
            {refused?.id === s.id && <span className="talk-send-why" role="alert">{refused.why}</span>}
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
      <span className="talk-voice-acts"><button type="button" className="btn small primary talk-voice-get" onClick={getVoice}><Icon name="download" size={12} /> {o.error ? t('Try again') : t('Download')}</button>{sampleOf(o.name) && <SampleButton name={o.name} className="btn small talk-voice-hear">{t('Hear it')}</SampleButton>}{plain}</span>
    </div>
  )
}

// What's going on in a conversation, told apart at a glance: a microphone in a ring that swells with your voice
// (listening), three dots (thinking), bars that move with its voice (speaking), a microphone crossed out (muted,
// or gone), a pause. Moved here rather than by drawing the card again, and still where less motion is asked for.
// useLoud: how loud you, or it, are right now, as --loud (0 to 1) on an element.
export function useLoud(state) {
  const el = useRef(null)
  useEffect(() => {
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (still || (state !== 'listening' && state !== 'speaking')) return undefined
    let id = 0
    let now = 0
    const draw = () => {
      const to = Math.min(1, state === 'listening' ? micLevel() * 9 : playingNow() * 5)
      now += (to - now) * (to > now ? 0.45 : 0.14)
      el.current?.style.setProperty('--loud', now.toFixed(3))
      id = requestAnimationFrame(draw)
    }
    draw()
    return () => cancelAnimationFrame(id)
  }, [state])
  return el
}
function Mark({ state }) {
  const el = useLoud(state)
  return (
    <span ref={el} className={`tk-mark s-${state}`} aria-hidden="true">
      {state === 'speaking' ? <span className="tk-bars"><i /><i /><i /><i /><i /></span>
        : state === 'thinking' ? <span className="tk-dots"><i /><i /><i /></span>
          : <Icon name={state === 'paused' ? 'pause' : state === 'muted' || state === 'lost' || state === 'far' || state === 'ended' ? 'mic-off' : 'mic'} size={22} />}
    </span>
  )
}
export const STATE = { listening: tx('Listening'), thinking: tx('Thinking'), speaking: tx('Speaking'), muted: tx('Muted'), paused: tx('Paused'), lost: tx('No microphone'), away: tx('Reconnecting'), far: tx('Not connected'), ended: tx('Ended') }
// Which of them it's said to be in: no answer from the computer for long is another thing than a moment.
export const stateOf = (s) => (s.ended ? 'ended' : s.conv?.state === 'away' && s.conv.far ? 'far' : s.conv?.state)
export const labelOf = (s) => (s.conv?.asking && !s.ended ? t('Still talking?') : t(STATE[stateOf(s)]))

// The line under the state: what it's doing, or what you can do, never both.
export function convLine(s, c, phone = false) {
  if (s.ended === 'quiet') return t('It was quiet for a while, so the microphone is off.')
  if (s.ended === 'still' && (s.phase === 'asking' || s.phase === 'answering')) return t('It wasn\'t sure you were still there, so the microphone is off. The answer is shown here once it comes.')
  if (s.ended === 'still') return t('It wasn\'t sure you were still there, so the microphone is off.')
  if (s.ended === 'taken') return t('You started talking somewhere else, so this one has stopped listening.')
  if (s.ended === 'unsent') return t('The last thing you said didn\'t get to your computer, so nothing was done with it.')
  if (s.ended === 'unsure') return t('The connection dropped, so this may not have got to your computer. Look in the Chief of Staff\'s chat before you say it again.')
  if (c.holding) return t('Listening… let go when you\'re done')
  if (c.lost) return c.lost
  if (c.state === 'away' && c.far) return c.kept ? t('Your computer can\'t be reached, so it has stopped listening. What you said is kept, and sent once it can be.') : t('Your computer can\'t be reached, so it has stopped listening. It goes on by itself once it can.')
  if (c.state === 'away') return c.kept ? t('The connection dropped. What you say is kept.') : t('The connection dropped. You can go on talking.')
  if (c.paused === 'meeting') return t('A meeting is being recorded, so it isn\'t listening or reading aloud.')
  if (c.paused === 'call') return t('{app} is using a microphone, as on a call, so it isn\'t listening or reading aloud.', { app: s.call })
  if (c.paused === 'unseen') return t('It couldn\'t show that it was listening over your other apps, so it paused.')
  if (c.paused === 'talk') return t('Talk is held on another device. It goes on after.')
  if (c.paused) return t('You\'re dictating. It goes on after.')
  if (c.asking) return t('Say "yes" or tap to go on, or the microphone turns off.')
  if (c.leaving != null) return t('Quiet for a while. Ending in {n} s.', { n: c.leaving })
  if (s.sends.some((x) => !x.waits)) return c.muted || (c.half && c.state === 'speaking') ? t('About to send. Press Stop to cancel it.') : t('About to send. Say "stop" to cancel it.')
  if (s.phase === 'error') return s.error
  if (c.state === 'thinking') return s.queued ? t('It\'s finishing something first; yours is next.') : doingLine(s.doing) || (c.muted ? t('It can\'t hear you.') : t('You can go on talking.'))
  if (c.muted) return t('It can\'t hear you.')
  if (c.state === 'speaking') return !c.half ? t('Talk any time to break in.') : phone ? t('Tap to break in.') : t('Press Talk or Esc to break in.')
  if (c.half) return t('It hears you once it has finished speaking.')
  return s.heard ? t('Go on, or say "that\'s all".') : t('Just talk. It answers when you pause.')
}

// The card moved out of the way, by its top: a conversation can be open a good while, over buttons you need. Where
// it was put is kept till the window is loaded again.
let put = null // { x, y }
function useMoved(phone) {
  const [at, setAt] = useState(put)
  const down = (e) => {
    if (phone || e.button !== 0 || e.target.closest('button')) return
    e.preventDefault()
    const c = e.currentTarget.parentElement.getBoundingClientRect()
    const dx = e.clientX - c.left
    const dy = e.clientY - c.top
    // (Not over the top bar, where the desktop app takes the mouse for moving the window.)
    const move = (m) => { put = { x: Math.max(8, m.clientX - dx), y: Math.max(54, m.clientY - dy) }; setAt(put) }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  return { down, style: at && !phone ? { left: `min(${at.x}px, calc(100vw - 396px))`, top: `min(${at.y}px, calc(100vh - 300px))`, right: 'auto', bottom: 'auto' } : undefined }
}

// A conversation's card.
function Conversation({ s, phone, onOpenChief, notes, meeting }) {
  const moved = useMoved(phone)
  const c = s.conv || { state: 'ended' }
  const you = c.live || s.heard
  const it = s.report || forCard(s.answer)
  const el = useRef(null)
  useEffect(() => { const x = el.current; if (x) x.scrollTop = x.scrollHeight }, [it, you])
  const state = stateOf(s)
  return (
    <div className={`talk-card tk-conv${phone ? ' phone' : meeting ? ' low' : ''}`} style={moved.style} role="dialog" aria-label={t('Talk to Chief of Staff')} data-state={state} data-phase={s.phase} data-esc>
      <div className="talk-head" onPointerDown={moved.down}>
        <b className="talk-title">{onOpenChief ? <button type="button" className="link-btn" onClick={onOpenChief}>{t('Chief of Staff')}</button> : t('Chief of Staff')}</b>
        <button type="button" className="win-btn talk-x" onClick={endTalk} aria-label={t('End')} title={t('End the conversation')}><Icon name="x" size={13} /></button>
      </div>
      <div className="tk-now">
        <Mark state={state} />
        <span className="tk-state" role="status">{labelOf(s)}</span>
        <span className="tk-line">{convLine(s, c)}</span>
      </div>
      {(you || it) && (
        <div className="tk-said" ref={el}>
          {you && <p className={`tk-you${c.talking ? ' now' : ''}`}>{you}</p>}
          {it && !c.talking && <p className="tk-it">{it}</p>}
        </div>
      )}
      {notes}
      {(s.sends.length > 0 || s.missed.length > 0) && <Sends sends={[...s.sends, ...s.missed]} />}
      {!s.ended && (
        <div className="tk-acts">
          {c.lost ? <button type="button" className="btn" onClick={micAgain}><Icon name="repeat" size={14} /> {t('Try again')}</button>
            : c.paused === 'call' ? <button type="button" className="btn" onClick={stayTalking}><Icon name="mic" size={14} /> {t('Talk Anyway')}</button>
            : c.asking || c.leaving != null ? <button type="button" className="btn" onClick={stayTalking}><Icon name="mic" size={14} /> {t('Keep going')}</button>
              : <button type="button" className={`btn tk-mute${c.muted ? ' on' : ''}`} aria-pressed={!!c.muted} disabled={!!c.paused} onClick={() => muteTalk(!c.muted)}><Icon name={c.muted ? 'mic' : 'mic-off'} size={14} /> {c.muted ? t('Unmute') : t('Mute')}</button>}
          {c.half && c.state === 'speaking' && !s.sends.length && <button type="button" className="btn talk-stop" onClick={stopVoice}><Icon name="stop" size={12} /> {t('Stop')}</button>}
          <button type="button" className="btn talk-end" onClick={endTalk}><Icon name="x" size={14} /> {t('End')}</button>
        </div>
      )}
    </div>
  )
}

// The card: over whatever you're on, never taking you from it. With it closed, the sends held a
// moment by a conversation on another device (sends: the fleet's), with Stop and Send now.
// meeting: one is being recorded in this window, whose voices aren't yours. elsewhere: what else has a microphone
// open (server/listening.js), and by which page, since when. call: the apps on a call on this computer ([{ app, browser }]). talking: the newest conversation, on whichever device.
export function TalkCard({ phone = false, sends = NONE, elsewhere = null, by = null, at = 0, call = null, talking = null, onOpenChief = null, keys = null, meeting = false }) {
  const talk = useTalk()
  const status = useKeyStatus()
  const mic = useDictation(ofTalk)
  // (Talk held while a conversation is paused: one question.)
  const s = talk.conv?.paused && (mic.phase === 'opening' || mic.phase === 'listening') ? { ...talk, conv: { ...talk.conv, state: 'listening', holding: true, live: mic.live || '' } } : talk
  const answerEl = useRef(null)
  const moved = useMoved(phone)
  useEffect(() => { if (s.open) heldSends(sends) }, [sends, s.open])
  // (In the desktop app: the same, small, over other apps while its microphone is on, or lost. Not while a dictation or a
  // meeting has it; paused for a call, it's there to say so, with Talk Anyway.)
  const c = s.conv
  const over = !phone && (c ? !c.paused || c.paused === 'call' : s.follow || (s.open && mic.mode === 'free' && (mic.phase === 'opening' || mic.phase === 'listening')))
  const overState = c ? stateOf(s) : 'listening'
  const overLabel = c ? labelOf(s) : t('Listening')
  const overLine = over ? (c ? convLine(s, c) : s.sends.some((x) => !x.waits) ? t('Say "stop" to cancel it.') : t('Press Talk again when you\'re done.')) : ''
  useEffect(() => {
    showOver(over ? { state: overState, label: overLabel, line: overLine, keep: !!(c?.asking || c?.leaving != null), anyway: c?.paused === 'call', sends: s.sends.map((x) => ({ id: x.id, what: x.waits ? t('Not sent yet, it waits for you in Bridge AI. For {to}: {brief}', { to: x.to, brief: x.brief }) : t('Sending to {to}: {brief}', { to: x.to, brief: x.brief }) })) } : null)
  }, [over, overState, overLabel, overLine, s.sends])
  useEffect(() => { setTalkMeeting(meeting) }, [meeting])
  useEffect(() => { setListening(elsewhere, by, call, at) }, [elsewhere, by, at, call?.map((x) => x.app).join()])
  useEffect(() => { setTalking(talking) }, [talking])
  useEffect(() => { const el = answerEl.current; if (el) el.scrollTop = el.scrollHeight }, [s.answer, s.report])
  if (!s.open) {
    if (!sends.length) return null
    return (
      <div className={`talk-card talk-only-sends${phone ? ' phone' : ''}`} role="region" aria-label={t('Chief of Staff')}>
        <Sends sends={sends} />
      </div>
    )
  }
  const notes = (
    <>
      {s.offer ? <VoiceOffer offer={s.offer} /> : <BetterVoice />}
      {!s.voice && !s.offer && (s.report || s.answer) && <p className="muted small talk-note">{t('This device has no voice to read answers with, so they\'re shown here.')}</p>}
      {s.note && <p className="muted small talk-note">{s.note}</p>}
      {!phone && keyLost(keys, status) && <p className="muted small talk-note talk-key-lost">{t('{key} stopped being heard from other apps.', { key: talkKeyLabel(keys, status) })} <button type="button" className="link-btn" onClick={() => keyStatus('retry')}>{t('Try again')}</button></p>}
    </>
  )
  if (phone && s.full) return <PhoneTalk s={s} mic={mic.phase} />
  if (s.conv || ['quiet', 'still', 'taken', 'unsent', 'unsure'].includes(s.ended)) return <Conversation s={s} phone={phone} onOpenChief={onOpenChief} notes={notes} meeting={meeting} />
  const listening = mic.phase === 'opening' || mic.phase === 'listening'
  const writing = mic.phase === 'working'
  const held = s.sends.some((x) => !x.waits) && !writing && (!listening || s.follow)
  const waits = !held && s.sends.length > 0 && !writing && !listening && !s.speaking
  const line = held ? (listening ? t('About to send. Say "stop" to cancel it.') : t('About to send. Press Stop to cancel it.'))
    : waits ? t('Waiting for you.')
    : listening ? (mic.phase === 'opening' ? t('Turning on the microphone…') : mic.mode === 'free' ? t('Listening… press Talk again when you\'re done') : t('Listening… let go when you\'re done'))
    : writing ? (mic.early ? t('Still writing out the last one…') : t('Turning it into text…'))
      : s.phase === 'asking' ? t('Asking…')
        : s.phase === 'error' ? s.error
          : s.queued ? t('It\'s finishing something first; yours is next.')
            : s.speaking ? (s.report ? t('Reading an update aloud…') : t('Reading the answer aloud…'))
              : s.phase === 'answering' ? (s.ended ? t('Still working on it. The microphone is off, and the answer is read out when it comes.') : doingLine(s.doing) || t('The Chief of Staff is working on it…'))
                : s.phase === 'answered' ? (s.lone ? t('An update from your Chief of Staff.') : keys?.follow === false ? t('Tap Talk to ask one more thing.') : t('Tap Talk for a conversation, or hold it to ask one more thing.'))
                  : t('Tap Talk and just talk, or hold it to ask one thing.')
  const you = listening || writing ? mic.live || '' : s.heard
  const busy = !waits && (s.phase === 'asking' || (s.phase === 'answering' && !s.speaking))
  const shown = s.report || s.answer
  return (
    <div className={`talk-card${phone ? ' phone' : meeting ? ' low' : ''}${listening ? ' on' : ''}`} style={moved.style} role="dialog" aria-label={t('Talk to Chief of Staff')} data-mic={mic.phase} data-phase={s.phase} data-esc onPointerMove={keepCard} onFocus={keepCard}>
      <div className="talk-head" onPointerDown={moved.down}>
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
      {notes}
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

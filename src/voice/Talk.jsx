import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { useDictation, eventTime, keysPlatform, getState as micState, isPaused } from '../dictation/controller.js'
import { parseKey, isKeyDown, isKeyUp } from '../../shared/dictation/keys.js'
import { useKeyStatus, talkKeyNow, talkKeyLabel, keyLost, keyStatus } from './key.js'
import { useTalk, talkPress, talkRelease, talkCancel, talkTap, endTalk, stopVoice, stopSends, heldSends, showOver, notSeen, setListening, setTalking, talkSend, configureTalk, talkState, getVoice, plainVoice, keepCard, setTalkMeeting, startTalk, openTalk, onBeside } from './talk.js'
import { micLevel } from './converse.js'
import { playingNow } from './player.js'
import { sampleOf } from './speak.js'
import SampleButton from './SampleButton.jsx'
import { useBetter } from './better.js'
import PhoneTalk from './PhoneTalk.jsx'
import TalkFace from './TalkFace.jsx'
import { viewOf, goesOver } from './view.js'
import { useCard, setCard, press, startFromBar } from './card.js'
import { useSpot } from './spot.js'
import { tellOver } from './levels.js'
import { usePoll, cloudOnly } from '../api.js'
import { takeTalkLink } from '../earlyLink.js'
import { desktopApp } from '../permissions.js'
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
  // Talk in the menu bar (desktop/talkcard.js start): once the settings are in, or soon, as they say the same.
  const now = useRef(null)
  now.current = conf
  useEffect(() => {
    const start = async (e) => { for (let i = 0; i < 20 && !now.current; i++) await new Promise((r) => setTimeout(r, 100)); startFromBar(e.detail || {}) }
    window.addEventListener('bridge-talk-start', start)
    return () => window.removeEventListener('bridge-talk-start', start)
  }, [])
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
    // From the desktop app: { type: 'down' | 'up' | 'cancel', at }, what was pressed on the card over other apps
    // (card.js press), and its status (key.js).
    const fromApp = (e) => { const d = e.detail || {}; if (d.type === 'down') { if (!isPaused()) talkPress(Number(d.at) || Date.now(), { away: d.away === true || document.hidden }) } else if (d.type === 'unseen') notSeen(); else if (d.type === 'up') talkRelease(Number(d.at) || Date.now()); else if (d.type === 'cancel') talkCancel(); else { if (d.type === 'talk') setCard({ away: true }); press(d.type, d.id) } }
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
// act: where its buttons go, on the card over other apps (TalkFace.jsx), which is told refused and anyway too.
export function Sends({ sends, act = null, refused: r = null, anyway: a = false }) {
  const talk = useTalk()
  const refused = act ? r : talk.refused
  const anyway = act ? a : talk.anyway
  const does = act || ((what, id) => { if (what === 'stop') stopSends(sends.find((s) => s.id === id)); else talkSend(id, what === 'now' ? 'now' : 'stop') })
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
            {s.missed ? <button type="button" className="btn small" onClick={() => does('close', s.id)}>{t('Close')}</button> : <>
              <button type="button" className="btn small" onClick={() => does('stop', s.id)}><Icon name="stop" size={11} /> {t('Stop')}</button>
              <button type="button" className="btn small primary" onClick={() => does('now', s.id)}>{t('Send now')}</button>
            </>}
          </span>
        </li>
      ))}
    </ul>
  )
}

// No good voice here yet: the natural one's download, with its size, and the basic one as the other choice.
// Answers show in the card meanwhile. act: as Sends'.
export function VoiceOffer({ offer: o, act = null }) {
  const size = t('{n} MB', { n: o.mb })
  const plain = o.plain && <button type="button" className="link-btn talk-plain" onClick={act ? () => act('plain') : plainVoice}>{t('Use the basic voice')}</button>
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
      <span className="talk-voice-acts"><button type="button" className="btn small primary talk-voice-get" onClick={act ? () => act('voice') : getVoice}><Icon name="download" size={12} /> {o.error ? t('Try again') : t('Download')}</button>{sampleOf(o.name) && <SampleButton name={o.name} className="btn small talk-voice-hear">{t('Hear it')}</SampleButton>}{plain}</span>
    </div>
  )
}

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

// The card (TalkFace.jsx), over whatever you're on, never taking you from it. In the desktop app the same card is over
// your other apps while this window isn't in front (desktop/talkcard.js), told here what to show (view.js). With it
// closed, the sends held a moment by a conversation on another device (sends: the fleet's), with Stop and Send now.
// meeting: one is being recorded in this window, whose voices aren't yours. elsewhere: what else has a microphone
// open (server/listening.js), and by which page, since when. call: the apps on a call on this computer ([{ app, browser }]). talking: the newest conversation, on whichever device.
export function TalkCard({ phone = false, sends = NONE, elsewhere = null, by = null, at = 0, call = null, talking = null, onOpenChief = null, keys = null, meeting = false }) {
  const talk = useTalk()
  const status = useKeyStatus()
  const mic = useDictation(ofTalk)
  const { away, pinned, beside } = useCard()
  // (Talk held while a conversation is paused: one question.)
  const s = talk.conv?.paused && (mic.phase === 'opening' || mic.phase === 'listening') ? { ...talk, conv: { ...talk.conv, state: 'listening', holding: true, live: mic.live || '' } } : talk
  useEffect(() => { if (s.open) heldSends(sends) }, [sends, s.open])
  const better = useBetter(s.open)
  const v = s.open ? viewOf(s, mic, { keys, status: phone ? null : status, chat: !!onOpenChief, away, small: !!s.small, pinned, better }) : null
  const over = !phone && goesOver(s, mic, away)
  const told = JSON.stringify(over ? v : null)
  useEffect(() => { showOver(over ? v : null) }, [told])
  useEffect(() => { onBeside((b) => setCard({ beside: b })); return () => onBeside(null) }, [])
  // (Closed, so the next one is wherever it's asked for.)
  const was = useRef(false)
  useEffect(() => { if (was.current && !s.open) setCard({ away: false, beside: null }); was.current = s.open }, [s.open])
  // How loud it is, for the card over other apps, while that's the one looked at.
  useEffect(() => {
    if (!over || !desktopApp()?.talkCard) return undefined
    const look = () => tellOver(document.hidden || !document.hasFocus())
    look()
    const on = [[window, 'focus'], [window, 'blur'], [document, 'visibilitychange']]
    for (const [x, e] of on) x.addEventListener(e, look)
    return () => { for (const [x, e] of on) x.removeEventListener(e, look); tellOver(false) }
  }, [over])
  useEffect(() => { setTalkMeeting(meeting) }, [meeting])
  useEffect(() => { setListening(elsewhere, by, call, at) }, [elsewhere, by, at, call?.map((x) => x.app).join()])
  useEffect(() => { setTalking(talking) }, [talking])
  const spot = useSpot({ off: phone, low: meeting, beside })
  if (!s.open) {
    if (!sends.length) return null
    return (
      <div className={`float-card talk-card tkf here talk-only-sends${phone ? ' phone' : ''}`} style={spot.style} role="region" aria-label={t('Chief of Staff')}>
        <Sends sends={sends} />
      </div>
    )
  }
  if (phone && s.full) return <PhoneTalk s={s} mic={mic.phase} />
  const act = (what, id) => { if (what !== 'chat') press(what, id); else if (onOpenChief) onOpenChief(); else window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'chief', view: 'chat' } })) }
  return (
    <TalkFace v={v} act={act} phone={phone} up={spot.up} className={spot.low ? 'here low' : 'here'} style={spot.style} dragging={spot.dragging} drag={spot.drag} cardRef={spot.ref} onUse={keepCard}
      data={{ 'data-mic': v.kind === 'conv' ? undefined : mic.phase, 'data-phase': s.phase }} talkButton={v.kind === 'conv' ? null : <TalkButton className="talk-main" size={12} />} />
  )
}

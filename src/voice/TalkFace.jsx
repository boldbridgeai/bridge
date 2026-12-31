import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { useFade } from '../components/AllOf.jsx'
import Shape from './Shape.jsx'
import { Sends, VoiceOffer } from './Talk.jsx'
import BetterVoice from './BetterVoice.jsx'
import { t } from '../i18n/index.js'
import '../components/meetings/meetings.css'
import './talkface.css'

// The Talk card, drawn: the same in Bridge AI's window (Talk.jsx TalkCard) and over other apps (MiniTalk.jsx). The
// meetings card's sister (meetings/FloatCard.jsx), in its own parts and styles (meetings.css, the fc- ones), so the two
// are one family side by side. A bar, the same open or closed, so the button under the pointer stays put: whether it's
// listening, thinking or speaking, Mute, Minimize and X, which ends it. Under it the wave that moves with the sound
// (Shape.jsx), what you said and its answer, in a space that keeps its height, and what there is to press.
//
// Minimized, it's the bar alone, with a small wave in it, for as long as this conversation goes on, and opens while you point
// at it; unpinned, it's so for every one. What waits for you (a message about to be sent, Still talking?) shows under the
// bar all the same.
// v: what it shows (view.js). act(what, id): what was pressed (card.js press). The rest: where it is, and how it's dragged.
const ICON = { mic: 'repeat', unmute: 'mic', anyway: 'mic', keep: 'mic', app: 'external', chat: 'chat' }
const LEAVE_MS = 500
const OFF = ['muted', 'paused', 'away', 'far', 'ended', 'ready']

export default function TalkFace({ v, act, sound, up = false, phone = false, talkButton = null, drag = {}, dragging = false, cardRef = null, style, className = '', data = {}, onUse = null }) {
  const stays = phone || (v.pinned && !v.small)
  const [over, setOver] = useState(false)
  const el = useRef(null)
  const leave = useRef(null)
  const shut = useRef(false) // minimized with the pointer on it: it opens again once that has gone, and come back
  const open = stays || over
  // Low on the screen it opens upward, as the meetings card does, so its bar stays under the pointer; open all the time,
  // its bar is at its top.
  const rose = useRef(false)
  if (!over) rose.current = false
  else if (!stays) rose.current = true
  const rises = up && rose.current
  const enter = () => { clearTimeout(leave.current); leave.current = null; if (!shut.current && !dragging) setOver(true) }
  const out = () => { shut.current = false; clearTimeout(leave.current); leave.current = setTimeout(() => { leave.current = null; setOver(false) }, LEAVE_MS) }
  // (Safari doesn't say the pointer left when what it was on has gone, as a button does once it's pressed.)
  useEffect(() => {
    if (stays && !over) return undefined
    const gone = (e) => { if (el.current?.contains(e.target)) return; shut.current = false; if (over && !leave.current) out() }
    window.addEventListener('pointermove', gone)
    return () => window.removeEventListener('pointermove', gone)
  }, [over, stays])
  useEffect(() => () => clearTimeout(leave.current), [])
  const minimize = () => { shut.current = true; setOver(false); act('small') }
  // (Unpinned, it's open till you leave it: only its pin keeps it so.)
  const whole = () => { shut.current = false; if (v.pinned) act('whole'); else setOver(true) }
  // (Its window hidden: no longer under the pointer.)
  useEffect(() => {
    const h = () => { if (document.hidden) { shut.current = false; setOver(false) } }
    document.addEventListener('visibilitychange', h)
    return () => document.removeEventListener('visibilitychange', h)
  }, [])
  // What's said: the newest in view as it comes, unless you've scrolled up to read. It fades where there's more.
  const { ref: said, edge, onScroll: faded } = useFade(`${v.you ? 'you' : ''} ${v.it ? 'it' : ''} ${open}`)
  const low = useRef(true)
  useLayoutEffect(() => { const x = said.current; if (x && low.current) x.scrollTop = x.scrollHeight }, [v.you, v.it, open])
  useEffect(() => { low.current = true }, [v.you])

  const conv = v.kind !== 'one'
  const words = !!(v.you || v.it)
  const ends = conv && v.state !== 'ended' && v.kind !== 'app'
  const bad = v.state === 'lost' || v.state === 'error'
  const mainWords = { mic: t('Try again'), unmute: t('Unmute'), anyway: t('Talk Anyway'), keep: t('Keep going'), app: t('Open Bridge AI'), chat: t('Open its chat') }[v.main]
  const main = mainWords && <button type="button" className="btn small primary tkf-main" onClick={() => act(v.main === 'keep' || v.main === 'anyway' ? 'stay' : v.main)}><Icon name={ICON[v.main]} size={12} /> {mainWords}</button>
  const talk = v.main === 'talk' && (talkButton || <button type="button" className={`btn small tkf-main talk-main${v.talking ? '' : ' primary'}`} onClick={() => act('talk')}><Icon name="mic" size={12} /> {conv ? t('Talk again') : v.talking ? t('Done') : t('Talk')}</button>)
  // (Its one question, or what went wrong: under the bar, and still there as it opens, so its button stays under the pointer.)
  const asks = !stays && v.main !== 'unmute' && main
  const more = !open && !asks && (v.offer || v.notes.length > 0 || v.error)
  return (
    <div ref={(x) => { el.current = x; if (cardRef) cardRef.current = x }} style={style} role="dialog" aria-label={t('Talk to Chief of Staff')} data-esc data-state={v.kind === 'one' ? undefined : v.state} data-open={open} {...data}
      className={`float-card talk-card tkf${v.kind === 'conv' ? ' tk-conv' : ''}${open ? '' : ' slim'}${rises ? ' up' : ''}${phone ? ' phone' : ''}${dragging ? ' dragging' : ''}${className ? ` ${className}` : ''}`}
      onMouseEnter={enter} onMouseLeave={out} onFocus={() => { enter(); onUse?.() }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && !el.current?.matches(':hover')) out() }}
      {...drag} onPointerMove={(e) => { if (!over) enter(); onUse?.(); drag.onPointerMove?.(e) }}>
      <div className="fc-head talk-head">
        <span className={`fc-dot tkf-dot${OFF.includes(v.state) ? ' off' : ''}${bad ? ' bad' : ''}${v.state === 'listening' ? ' live' : ''}`}>{open ? <span className="rec-dot" aria-hidden="true" /> : <Shape state={v.state} size={24} span={5} tall={17} wide={2.5} gap={4.5} sound={sound} />}</span>
        <b className="fc-time tk-state" role="status">{v.label}</b>
        <span className="fc-title talk-title">{t('Chief of Staff')}</span>
        {more && <button type="button" className="fc-x fc-warn tkf-more" onClick={whole} aria-label={t('Something to read')} title={v.error ? v.line : v.notes[0]?.text || t('To answer aloud, it needs a natural voice')}><Icon name="alert" size={13} /></button>}
        {v.mute && <button type="button" className={`fc-x tk-mute${v.muted ? ' on' : ''}`} aria-pressed={v.muted} disabled={v.held} onClick={() => act(v.muted ? 'unmute' : 'mute')} aria-label={v.muted ? t('Unmute') : t('Mute')} title={v.held ? t('It isn\'t listening just now') : v.muted ? t('Muted. Click to be heard again') : t('Mute your microphone')}><Icon name={v.muted ? 'mic-off' : 'mic'} size={13} /></button>}
        {!phone && (open
          ? <button type="button" className="fc-x tkf-min" onClick={minimize} aria-expanded="true" aria-label={t('Minimize')} title={t('Minimize to one line. It goes on as it is')}><Icon name="minimize" size={13} /></button>
          : <button type="button" className="fc-x tkf-min" onClick={whole} aria-expanded="false" aria-label={t('Show more')} title={t('Show more')}><Icon name={up ? 'up' : 'down'} size={13} /></button>)}
        {v.end && <button type="button" className="fc-x tkf-x talk-x" onClick={() => act('end')} aria-label={ends ? t('End') : t('Close')} title={ends ? t('End the conversation') : t('Close')}><Icon name="x" size={12} /></button>}
      </div>
      {asks && <div className="fc-banner tkf-asks" role="status"><p>{v.line}</p>{main}</div>}
      {v.sends.length > 0 && <Sends sends={v.sends} refused={v.refused} anyway={v.anyway} act={act} />}
      {open && (
        <div className="fc-more">
          {/* As tall whatever's in it. The wave is in the middle of it while you talk, over your words as they come, and
              goes aside, shorter, for an answer. */}
          <div className={`tkf-stage${v.error && !words ? '' : ' tall'}${words ? ' words' : ''}${v.it ? ' answer' : ''}`}>
            <span className="tkf-at"><Shape state={v.state} size={60} span={v.it ? 11 : 27} tall={v.it ? 32 : words ? 40 : 54} sound={sound} /></span>
            <p key={v.it ? 'beside' : 'under'} className={`tkf-line tk-line talk-line${v.error ? ' error' : ''}`} role={v.error ? 'alert' : undefined}>{!asks && v.line}</p>
            {words && (
              <div key={v.it ? 'both' : 'you'} className={`fc-said tkf-said tk-said gc-fade${edge}`} ref={said} onScroll={(e) => { const x = e.currentTarget; low.current = x.scrollHeight - x.scrollTop - x.clientHeight < 24; faded() }} tabIndex={0} role="group" aria-label={t('What was said')}>
                {v.you && <p className={`fc-said-line src-you talk-you${v.now ? ' so-far now' : ''}`} title={v.it ? v.you : undefined}><b className="talk-who">{t('You')}</b> <span className="tk-you">{v.you}</span></p>}
                {v.it && <p className="fc-said-line src-them talk-answer"><b className="talk-who">{t('Chief of Staff')}</b> <span className="tk-it">{v.it}</span></p>}
              </div>
            )}
          </div>
          {v.offer && <div className="fc-banner"><VoiceOffer offer={v.offer} act={act} /></div>}
          {v.notes.map((n) => <div key={n.text} className="fc-banner" role="status"><p className={`talk-note${n.key ? ' talk-key-lost' : ''}`}>{n.text}{n.key && <> <button type="button" className="fc-link" onClick={() => act('key')}>{t('Try again')}</button></>}</p></div>)}
          {v.better && <div className="fc-banner"><BetterVoice offer={v.better} act={act} /></div>}
          <div className="fc-acts tk-acts talk-acts">
            {asks ? null : main || talk}
            {v.stop && <button type="button" className="btn small talk-stop" onClick={() => act('hush')}><Icon name="stop" size={11} /> {t('Stop')}</button>}
            {v.again && <button type="button" className="btn small talk-again" onClick={() => act('again')}><Icon name="repeat" size={11} /> {t('Again')}</button>}
            <span className="fc-grow" />
            {/* (One coloured button at a time: with a question to answer, that one.) */}
            {v.end && <button type="button" className={`btn small talk-end${ends && !main ? ' fc-stop' : ''}`} onClick={() => act('end')}><Icon name="x" size={12} /> {ends ? t('End') : t('Close')}</button>}
          </div>
          {!phone && (
            <div className="fc-links">
              {v.chat && v.main !== 'chat' && <button type="button" className="fc-link talk-chat" onClick={() => act('chat')}>{t('Open its chat')}</button>}
              <span className="fc-grow" />
              <button type="button" className={`fc-x tkf-pin${stays ? ' on' : ''}`} onClick={() => act(stays ? 'unpin' : 'pin')} aria-pressed={stays} aria-label={t('Pin it open')} title={stays ? t('Pinned open. Click to have it open only while you point at it') : t('Pin it open')}><Icon name="pin" size={12} /></button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { endTalk, foldTalk, muteTalk, stayTalking, micAgain, startTalk, talkPress, talkRelease } from './talk.js'
import { Sends, convLine, stateOf, labelOf, useLoud } from './Talk.jsx'
import { forCard } from '../../shared/talk/ear.js'
import { t, tx } from '../i18n/index.js'

// Talking to your Chief of Staff on a phone (talk.js startTalk): a screen of its own, over any tab. One shape says
// what's going on: a ring that opens with your voice (listening), a small disc that breathes (thinking), a full
// one that moves with its voice (speaking). Your words and the answer's under it, which can be folded away; what's
// about to be sent; Mute and End. Pulled down it's a bar over the tab you go to, still going.
// The conversation itself is the computer's (converse.js), and so are its words for what's going on.
const WORDS = 'cc-talk-words' // 'off': the words folded away, on this phone
const PULL = 90 // px down before it folds
const OPENING = tx('Starting')

export default function PhoneTalk({ s, mic }) {
  const [words, setWords] = useState(() => { try { return localStorage.getItem(WORDS) !== 'off' } catch { return true } })
  const [drag, setDrag] = useState(0)
  const from = useRef(null)
  const started = useRef(false)
  const c = s.conv || {}
  const off = !s.conv && !s.ended && mic === 'idle' // not started: by its address, in a browser, or the microphone couldn't be
  const wrong = off && (s.error || started.current)
  if (mic !== 'idle' || s.conv) started.current = true
  const state = s.ended || s.conv ? stateOf(s) : wrong ? 'lost' : off ? 'muted' : 'opening'
  const label = state === 'opening' ? t(OPENING) : wrong && s.error ? t('Not now') : off && !wrong ? t('Ready') : labelOf(s)
  const line = state === 'opening' ? t('Turning on the microphone…') : wrong ? s.error || t('The microphone didn\'t start.') : off ? t('Tap Talk to start.') : convLine(s, c, true)
  const you = c.live || s.heard
  const it = s.report || forCard(s.answer)
  const said = useRef(null)
  useEffect(() => { const x = said.current; if (x) x.scrollTop = x.scrollHeight }, [it, you, words, s.small])
  const fold = () => { try { localStorage.setItem(WORDS, words ? 'off' : 'on') } catch { /* for now, then */ } setWords(!words) }

  if (s.small) {
    return (
      <div className="pt-bar" role="region" aria-label={t('Talk to Chief of Staff')} data-state={state}>
        {(s.sends.length > 0 || s.missed.length > 0) && <Sends sends={[...s.sends, ...s.missed]} />}
        <div className="pt-bar-row">
          <button type="button" className="pt-bar-open" onClick={() => foldTalk(false)} aria-label={t('Open the conversation')}>
            <Shape state={state} />
            <span className="pt-bar-words"><b role="status">{label}</b><span>{(c.talking && you) || (state === 'speaking' && it) || line}</span></span>
          </button>
          {s.conv && !c.lost && !c.paused && <button type="button" className="pt-bar-btn" onClick={() => muteTalk(!c.muted)} aria-pressed={!!c.muted} aria-label={c.muted ? t('Unmute') : t('Mute')}><Icon name={c.muted ? 'mic' : 'mic-off'} size={19} /></button>}
          <button type="button" className="pt-bar-btn" onClick={endTalk} aria-label={t('End')}><Icon name="x" size={19} /></button>
        </div>
      </div>
    )
  }

  // A pull down anywhere but the words and what's to be sent (they scroll): it follows the finger, and folds once far enough.
  const down = (e) => { if (e.isPrimary !== false && !e.target.closest('button, .talk-sends')) from.current = { y: e.clientY, at: Date.now() } }
  const move = (e) => { if (from.current) setDrag(Math.max(0, e.clientY - from.current.y)) }
  const up = () => {
    const f = from.current
    from.current = null
    if (!f) return
    if (drag > PULL || (drag > 30 && Date.now() - f.at < 220)) foldTalk(true)
    setDrag(0)
  }
  // (Where it can't hear you over its own voice: a tap on the shape breaks in.)
  const breakIn = () => { if (s.speaking) { talkPress(); talkRelease() } }
  return (
    <div className={`pt${words ? '' : ' no-words'}${drag ? ' pulled' : ''}`} role="dialog" aria-modal="true" aria-label={t('Talk to Chief of Staff')} data-state={state} data-esc style={drag ? { transform: `translateY(${drag}px)` } : undefined}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="pt-top">
        <button type="button" className="pt-icon" onClick={() => foldTalk(true)} aria-label={t('Keep talking in a small bar')}><Icon name="chevron" size={22} className="pt-down" /></button>
        <span className="pt-name">{t('Chief of Staff')}</span>
        <button type="button" className={`pt-icon${words ? ' on' : ''}`} onClick={fold} aria-pressed={words} aria-label={t('Show the words')}><Icon name="chat" size={20} /></button>
      </div>
      <div className="pt-now">
        <button type="button" className="pt-shape-btn" onClick={breakIn} disabled={!s.speaking} aria-label={t('Break in')}><Shape state={state} /></button>
        <span className="pt-state" role="status">{label}</span>
        <span className="pt-line">{line}</span>
      </div>
      {words && (
        <div className="pt-said" ref={said} onPointerDown={(e) => e.stopPropagation()}>
          {you && <p className={`pt-you${c.talking ? ' now' : ''}`}>{you}</p>}
          {it && !c.talking && <p className="pt-it">{it}</p>}
          {s.note && <p className="pt-note">{s.note}</p>}
          {!s.voice && it && <p className="pt-note">{t('There\'s no voice to read this with yet, so it\'s shown here. Settings › Meetings & Voice › Spoken Answers has one.')}</p>}
        </div>
      )}
      {(s.sends.length > 0 || s.missed.length > 0) && <Sends sends={[...s.sends, ...s.missed]} />}
      <div className="pt-acts">
        {off || s.ended ? <Act icon="mic" label={off && !wrong ? t('Talk') : t('Talk again')} onClick={startTalk} />
          : c.lost ? <Act icon="repeat" label={t('Try again')} onClick={micAgain} />
            : c.paused === 'call' ? <Act icon="mic" label={t('Talk Anyway')} onClick={stayTalking} />
            : c.asking || c.leaving != null ? <Act icon="mic" label={t('Keep going')} onClick={stayTalking} />
              : <Act icon={c.muted ? 'mic' : 'mic-off'} label={c.muted ? t('Unmute') : t('Mute')} on={!!c.muted} disabled={!s.conv || !!c.paused} onClick={() => muteTalk(!c.muted)} />}
        <Act icon="x" label={t('End')} onClick={endTalk} />
      </div>
    </div>
  )
}

function Act({ icon, label, on, disabled, onClick }) {
  return <button type="button" className={`pt-act${on ? ' on' : ''}`} disabled={disabled} aria-pressed={on} onClick={onClick}><span><Icon name={icon} size={24} /></span>{label}</button>
}
function Shape({ state }) {
  const el = useLoud(state)
  const icon = state === 'muted' || state === 'lost' || state === 'far' || state === 'ended' ? 'mic-off' : state === 'paused' ? 'pause' : null
  return <span ref={el} className={`pt-shape s-${state}`} aria-hidden="true"><i /><b />{icon && <Icon name={icon} size={30} />}</span>
}

import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { VoiceSetup, MicFix, FellBack } from '../components/Composer.jsx'
import { parseKey, keyLabel, isKeyDown, isKeyUp } from '../../shared/dictation/keys.js'
import { useDictation, getState, configure, setOnScreen, setAgentAt, press, release, finish, cancel, dismiss, retry, targetFromFocus, isPaused, box, keysPlatform, dictationKey, listeningHint, answerOffer, eventTime, take, takeFor, lentTarget, lookAt, lendTo } from './controller.js'
import { embedded } from '../api.js'
import { copyText } from '../copy.js'
import { t } from '../i18n/index.js'
import { Morph, Listening, Working, Done } from './Pill.jsx'
import './dictation.css'
import ReportThis from '../components/ReportThis.jsx'

// The dictation key inside Bridge AI (App.jsx and an agent's own window): held, it listens until
// let go; tapped, until it's pressed again or Enter. Plain key events in the page, so it asks for
// nothing and works in the desktop app, a browser and Docker alike. The desktop app hears the key in
// other apps too (desktop/dictation.js), and while one of Bridge AI's windows is in front it hands
// the key to the page as bridge-dictate-key events instead. The key never reaches the field or
// terminal it's pressed in (no non-breaking space, no Meta-Space to an agent).
//
// While it listens: the message box it's for shows its own bar (Composer.jsx); anywhere else (a
// terminal, a search box, a meeting's notes, another device's agent in a tab), the pill at the bottom
// of the window (Pill.jsx), as the dictation window shows over other apps. conf: /api/config's
// dictation; onScreen: the agent shown; agentAt: the agent an id is now (Solo.jsx agentIn); list: the
// Dictations page can be opened from here.
//
// This device's agent in a tab of another device's window (embedded: RemoteAgent.jsx there) hands
// its presses to that window's page, which listens and gives the words back (controller.js, lent);
// so do the pages in this one's tabs (lendTo, below), in messages. Another device's page in the desktop
// app (bridgeApp.dictates) leaves the key to the app, which listens for it in that window with this
// computer's key (desktop/dictation.js). looking: the agent on screen ({ machine, pane, name }),
// kept as the one you looked at last while this window has the focus, for the dictation window.
const lend = { press: (at, from) => press(from ? lentTarget(from) : targetFromFocus(), at), release, cancel, finish, state: getState }

export default function Dictation({ conf, onScreen, looking = null, agentAt = null, list = false }) {
  const s = useDictation()
  const seen = useRef(onScreen)
  seen.current = onScreen
  useEffect(() => { setOnScreen(() => seen.current?.() || null) }, [])
  const at = useRef(agentAt)
  at.current = agentAt
  useEffect(() => { setAgentAt((id) => at.current?.(id) || null) }, [])
  useEffect(() => { configure(conf) }, [conf])
  const off = conf?.on === false
  const key = dictationKey(conf)
  useEffect(() => {
    if (off || window.bridgeApp?.dictates) return
    const k = parseKey(key, keysPlatform())
    // A lone key (the right Alt) isn't kept from the page: it's AltGr on many keyboards, and another
    // key pressed while it's held (a character typed with it) cancels instead.
    let held = false
    const down = (e) => {
      if (isKeyDown(e, k)) {
        if (!k.lone) { e.preventDefault(); e.stopPropagation() }
        held = true
        if (!e.repeat && !isPaused()) press(targetFromFocus(), eventTime(e))
        return
      }
      if (k?.lone && held && e.code !== 'ControlLeft') { held = false; if (getState().phase !== 'idle') cancel(); return }
      const now = getState()
      if (now.phase === 'idle') return
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel() }
      else if (e.key === 'Enter' && now.mode === 'free' && now.phase === 'listening') { e.preventDefault(); e.stopPropagation(); finish() }
    }
    const up = (e) => { if (isKeyUp(e, k)) held = false; if (getState().phase !== 'idle' && isKeyUp(e, k)) { e.preventDefault(); release(eventTime(e)) } }
    // Let go while in another window: as if let go here.
    const blur = () => release()
    // From the desktop app (its key, heard while this window is in front), or a test.
    const fromApp = (e) => { const d = e.detail || {}; if (d.type === 'down') press(targetFromFocus(), d.at); else if (d.type === 'up') release(d.at); else if (d.type === 'cancel') cancel() }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    window.addEventListener('blur', blur)
    window.addEventListener('bridge-dictate-key', fromApp)
    // The pages in this one's tabs (another device's agent) hand their presses here (above).
    if (!embedded) lendTo(lend)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('blur', blur)
      window.removeEventListener('bridge-dictate-key', fromApp)
      if (!embedded) lendTo(null)
    }
  }, [off, key])
  const shown = useRef(looking)
  shown.current = looking
  useEffect(() => { if (looking && document.hasFocus()) lookAt(looking) }, [looking?.machine, looking?.pane, looking?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const back = () => lookAt(shown.current)
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [])
  // Words heard for this page elsewhere: by the desktop app's dictation window, for its window showing
  // this device (a page in a tab gets them in a message: controller.js). put: whether they went
  // anywhere here, or a promise of it (that one keeps them, and says so when they didn't).
  useEffect(() => {
    const heard = (e) => { if (e.detail && typeof e.detail === 'object') e.detail.put = take(e.detail.text) }
    window.addEventListener('bridge-dictated', heard)
    window.addEventListener('bridge-dictating', takeFor)
    return () => { window.removeEventListener('bridge-dictated', heard); window.removeEventListener('bridge-dictating', takeFor) }
  }, [])
  // Back at the chat your words were left in: said and done.
  useEffect(() => { if (s.left && looking?.pane === s.left.id && box(s.left.id)?.visible()) dismiss() }, [s.left, looking?.pane])
  useEffect(() => { if (!s.left) return; const id = setTimeout(dismiss, 20_000); return () => clearTimeout(id) }, [s.left])
  // A line said for a moment, then gone.
  // (A line with something to do, another model having written it, stays until it's closed.)
  // (A failure that can be reported stays until it's closed, Report this beside it.)
  useEffect(() => { if (!s.note || s.setup || s.retry || s.fellBack || s.noteCause) return; const id = setTimeout(dismiss, 6000); return () => clearTimeout(id) }, [s.note, s.setup, s.retry, s.fellBack, s.noteCause])
  // Typed into a terminal or another box: said for a moment in the pill, then it's gone. Worked out
  // as the words arrive (not a moment after), so the pill goes straight from Transcribing… to this.
  const last = useRef(null)
  if (s.phase !== 'idle' && s.target) last.current = s.target
  const [over, setOver] = useState(0) // the words (their time) said for long enough
  useEffect(() => { const at = s.result?.at; if (!at) return; const id = setTimeout(() => setOver(at), 1300); return () => clearTimeout(id) }, [s.result?.at])
  const k = last.current?.kind
  // Another device's agent in a tab: its page puts them where you were typing there (talked to
  // there, it says what came of them itself).
  const frame = (k === 'composer' && box(last.current.id)?.frame) || (k === 'frame' && !last.current.ask)
  // (Computer Use's own task box shows the words in place, and starts or steers with them: no pill.)
  const inBox = k === 'field' && !!last.current?.el?.closest?.('.sp-panel')
  // (A new agent's box, closed meanwhile: the words are in its draft.)
  const away = k === 'composer' && !!box(last.current.id)?.away?.()
  const done = s.phase === 'idle' && s.result && over !== s.result.at && !s.note && !s.setup && !s.left && !s.lost && !inBox && (k === 'terminal' || k === 'field' || k === 'list' || frame || away)
    ? (away ? t('Kept in New Agent') : k === 'terminal' ? t('Typed into the terminal') : k === 'list' ? t('Kept in Dictations') : t('Added where you were typing')) : null

  const label = keyLabel(key, keysPlatform())
  if (s.offer && s.phase === 'idle') return <Dock card><Offer s={s.offer} label={label} /></Dock>
  // The message box shows its own (another device's agent in a tab can't: the pill, with its name).
  const into = s.target?.kind === 'composer' || s.target?.kind === 'frame' ? box(s.target.id) : null
  // (Its box on a page that isn't showing: said here.)
  const more = s.phase === 'idle' && (s.left || s.lost)
  if (!more && ((into && !into.frame && !into.away?.() && into.visible()) || (s.phase === 'idle' && !s.note && !s.setup && !done))) return null
  const listening = s.phase === 'opening' || s.phase === 'listening'
  // Talk to Chief of Staff's card shows its own listening (voice/Talk.jsx); what to set up or what
  // went wrong is said here, as for any dictation.
  if (s.target?.kind === 'talk' && (listening || s.phase === 'working')) return null
  const to = <span className="dp-to">{s.target?.kind === 'talk' || s.target?.ask ? t('To {name}', { name: t('Chief of Staff') }) : into?.name || (s.target?.kind === 'composer' && s.target.name) ? t('To {name}', { name: into?.name || s.target.name }) : s.target?.kind === 'terminal' ? t('Into the terminal') : s.target?.kind === 'list' ? t('Into Dictations') : t('Where you\'re typing')}</span>
  if (listening) return <Dock><Listening s={s} to={to} hint={listeningHint(s.mode, label)} onCancel={cancel} onStop={finish} /></Dock>
  if (s.phase === 'working') return <Dock><Working s={s} text={s.early ? t('Still writing out the last one…') : undefined} /></Dock>
  if (done && !s.note && !s.setup) return <Dock><Done text={done} /></Dock>
  if (more && !s.note && !s.setup) return <Dock card high>{s.lost ? <Lost s={s.lost} list={list} /> : <Left s={s.left} />}</Dock>
  return <Dock card><Note s={s} /></Dock>
}

// You'd gone on to something else by the time the words were ready: which chat they're waiting in,
// and the way there.
function Left({ s }) {
  const go = () => { dismiss(); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: s.id, view: 'chat' } })) }
  return (
    <div className="dp-card dict-note dict-left" role="status">
      <div className="dict-row">
        <Icon name="mic" size={14} className="listen-mic" />
        <span className="dict-hint">{s.name ? t('Added to your message to {name}.', { name: s.name }) : t('Added to your message in the chat you left.')}</span>
        <button className="btn small" onClick={go}>{t('Go to It')}</button>
        <button className="dp-x" onClick={dismiss} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button>
      </div>
    </div>
  )
}
// What they were for has gone (a search closed, an agent ended): the words, till you've done with them.
function Lost({ s, list }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => { if (await copyText(s.text)) setCopied(true) }
  const open = () => { dismiss(); window.dispatchEvent(new CustomEvent('bridge-open-dictations', { detail: {} })) }
  return (
    <div className="dp-card dict-note dict-lost" role="status">
      <div className="dict-row"><span className="dict-hint">{t('Where you were typing has closed. You said:')}</span><button className="dp-x" onClick={dismiss} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button></div>
      <p className="dict-said">{s.text}</p>
      <div className="dict-row dict-acts">
        {s.inList && list && <button className="comp-text-btn" onClick={open}>{t('Open Dictations')}</button>}
        <button className="btn small" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={12} /> {copied ? t('Copied') : t('Copy')}</button>
      </div>
    </div>
  )
}

// At the bottom of the window, in the middle: the pill, growing up into a card when there's more.
// high: about another chat, over the one on screen: on a phone at the top, clear of its message box.
function Dock({ card = false, high = false, children }) {
  return <div className={`dict-dock${high ? ' high' : ''}`}><Morph anchor="bottom" className={`dict-pill${card ? ' card' : ''}`}>{children}</Morph></div>
}
// Asked once, after the first words in Bridge AI: the key from any app too?
function Offer({ s, label }) {
  return (
    <div className="dp-card dict-offer" role="dialog" aria-label={t('Dictation from any app')}>
      <div className="dict-row">
        <Icon name="mic" size={14} />
        <span className="dict-hint">{s.mode === 'hold'
          ? t('Use {key} in any app too? Hold it anywhere and a small window shows what you said, to send to an agent or copy.', { key: label })
          : t('Use {key} in any app too? Tap it anywhere to start listening and again when you\'re done; a small window shows what you said.', { key: label })}
        {s.asks ? ` ${t('Your desktop asks once to allow the key.')}` : ''}</span>
      </div>
      <div className="dict-row dict-acts">
        <button className="comp-text-btn" onClick={() => answerOffer(false)}>{t('Not now')}</button>
        <button className="btn small primary" onClick={() => answerOffer(true)}>{t('Turn on')}</button>
      </div>
    </div>
  )
}
// Something to say (a note, Try again), or something to do first (the speech model, the mic).
function Note({ s }) {
  return (
    <div className="dp-card dict-note">
      {s.setup ? (s.setup.mic ? <MicFix stale={s.setup.stale} onClose={dismiss} /> : <VoiceSetup initial={s.setup} onReady={retry} onClose={dismiss} />) : (
        <div className="dict-row">
          <span className="dict-hint">{s.note}{s.noteCause && <> <ReportThis cause={s.noteCause} /></>}</span>
          {s.retry && <button className="btn small" onClick={() => retry()}>{t('Try again')}</button>}
          {s.useService && <button className="btn small" onClick={() => retry(s.useService.id)}>{t('Use {service} for this', { service: s.useService.label })}</button>}
          <FellBack fb={s.fellBack} />
          <button className="dp-x" onClick={dismiss} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button>
        </div>
      )}
    </div>
  )
}

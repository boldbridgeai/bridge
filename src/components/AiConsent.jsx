import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { consentAsk, answerConsent, consentSaid, allowedNow, setupDone, setupAnswered, setupForgetCloud, consentSetup } from '../aiconsent.js'
import { api } from '../api.js'
import * as counts from '../counts.js'
import { t } from '../i18n/index.js'
import { where } from './settings/search.js'
import './aiconsent.css'

// Your OK before what you give Bridge AI goes on to an AI provider (src/aiconsent.js,
// server/aiconsent.js), asked of a phone, the demo and Cloud Agents, never on the computer itself.
// Mounted once in every window (App.jsx, the demo through it, Cloud Agents in its own):
//   SetupCard: once, up front, when this phone first opens Bridge AI on a computer, when the demo
//   starts, and in Cloud Agents when a provider's key is added: one card listing the providers it
//   sends to (each with what it's reached through and its privacy policy), what goes and how, with
//   Allow (every one listed) and Not Now (none; each is asked about at its first use instead, and
//   that's said).
//   Line: a provider first used while not allowed (Not Now at setup, or new since): a small line by
//   the box it was sent from, saying who gets it, with Details (what goes, how, the privacy
//   policies), Not Now and Allow. Nothing is covered; what was sent waits for the answer. After Not
//   Now, the same place says nothing was sent, until it's closed or ten seconds pass.
// local: kept on this phone (the demo, Cloud Agents), not on a computer. demo: nothing is sent.

// Bridge AI's privacy policy, at its part about this (the App Store and Google Play listings link
// the same file).
export const PRIVACY_URL = 'https://github.com/boldbridgeai/bridge/blob/main/PRIVACY.md#ai-providers-and-your-phone'
// Each provider's own privacy policy, where it's known.
const POLICY = {
  anthropic: 'https://www.anthropic.com/legal/privacy',
  openai: 'https://openai.com/policies/privacy-policy/',
  google: 'https://policies.google.com/privacy',
  xai: 'https://x.ai/legal/privacy-policy',
  microsoft: 'https://privacy.microsoft.com/privacystatement',
  aws: 'https://aws.amazon.com/privacy/',
  github: 'https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement',
  cursor: 'https://cursor.com/privacy',
  huggingface: 'https://huggingface.co/privacy',
}
export const policyOf = (id) => POLICY[id] || null

// What goes, for what it's for (the feature a request names; agents' own are 'agent', 'chief',
// 'bot').
export function whatGoes(feature) {
  switch (feature) {
    case 'agent': case 'chief': case 'chat':
      return t('The message you write, and the files and photos you attach to it.')
    case 'cloud':
      return t('The task you write, with the repository and branch you pick, and the messages you send it after.')
    case 'search':
      return t('A question asked in the meeting, on its own, to look up on the web.')
    case 'insights':
      return t("A little of each conversation with your agents over the last 30 days, the names of your projects and files, and your meetings' names, people and action items, for Insights' report.")
    case 'bot': case 'bots':
      return t('What you write to the bot, and the files you attach to it.')
    case 'meetings': case 'notes': case 'live':
      return t("The meeting's transcript and your notes, and what you ask about it.")
    case 'speech':
      return t('The sound you record for a meeting, or the file you have turned into text.')
    case 'mail':
      return t("The email you're working on, and what you ask AI Assist to write.")
    case 'dictation': case 'voice-edit':
      return t('What you dictate, as text, to be tidied or changed as you ask.')
    case 'studio':
      return t('The document, or the part of it you picked, and what you ask AI Assist to do with it.')
    case 'files':
      return t('The names and text of the files AI Assist looks at, and what you ask.')
    case 'widgets':
      return t('What you say a widget on Home should be, and, each time an Agent widget runs, its prompt with what it reads.')
    case 'tools':
      return t('The words of the document you translate, to be put in another language. The file itself stays on your computer.')
    case 'pr':
      return t('The changes in your branch (the code diff and its commit messages), to write a pull request about them.')
    case 'consult':
      return t('The question you ask, with the text you add to it.')
    case 'subagent':
      return t('The part of the task your agent hands it, and the files it reads in its own copy of your folder.')
    case 'assist':
      return t('The text you picked or wrote, and what you ask AI Assist to do with it.')
    case 'board': case 'diagrams':
      return t("What's on the whiteboard, and what you ask AI Assist to draw.")
    default:
      return t('The text AI Assist works on, and what you ask it to do.')
  }
}
// "Anthropic, through Claude Code"; for an agent that uses whichever provider it's set up with,
// that too.
export const whoGets = (p) => (p.setUp
  ? t('{name}, and the model provider it is set up to use', { name: p.name })
  : p.via ? t('{name}, through {via}', { name: p.name, via: p.via }) : p.name)

// The line's words: who gets what you just sent. "Codex sends this message to OpenAI."
export function lineText({ provider: p, feature }) {
  const message = ['agent', 'chief', 'chat', 'bot', 'bots'].includes(feature)
  if (p.id === 'speechservice') return t('This goes to the speech service you set up.')
  if (p.setUp) return message ? t('{name} sends this message to the model provider it is set up to use.', { name: p.name }) : t('{name} sends this to the model provider it is set up to use.', { name: p.name })
  if (feature === 'cloud') return t('This task goes to {name}, through {via}.', { name: p.name, via: p.via || p.name })
  const named = p.via && p.via !== p.name
  // An agent or a service by its own name says it ("Codex sends..."); an API is gone through.
  if (named && !/^the /i.test(p.via)) return message ? t('{via} sends this message to {name}.', { name: p.name, via: p.via }) : t('{via} sends this to {name}.', { name: p.name, via: p.via })
  if (named) return message ? t('This message goes to {name}, through {via}.', { name: p.name, via: p.via }) : t('This goes to {name}, through {via}.', { name: p.name, via: p.via })
  return message ? t('This message goes to {name}.', { name: p.name }) : t('This goes to {name}.', { name: p.name })
}

// Where it's changed: Settings' AI Providers on a computer; Cloud Agents' own on the phone alone.
const changeAt = (local) => (local ? `${t('Settings')} › ${t('Cloud Agents')}` : where('ai-providers'))

// The demo opened in a computer's browser (the website), not in the phone apps or a phone's browser:
// what it says goes from your computer, as it would in Bridge AI there, not from "this phone".
const onComputer = () => !window.bridgeNative && !window.bridgeAndroid && !window.matchMedia?.('(pointer: coarse)').matches

export default function AiConsent({ local = false, demo = false }) {
  const [ask, setAsk] = useState(() => consentAsk.get())
  const [said, setSaid] = useState(() => consentSaid.get())
  useEffect(() => consentAsk.subscribe(setAsk), [])
  useEffect(() => consentSaid.subscribe(setSaid), [])
  useEffect(() => {
    if (!said) return
    const id = setTimeout(() => consentSaid.clear(), 10_000)
    return () => clearTimeout(id)
  }, [said])
  return (
    <>
      <SetupCard local={local} demo={demo} desk={demo && onComputer()} />
      {ask && <Line key={ask.provider.id} ask={ask} local={local} demo={demo} desk={demo && onComputer()} />}
      {said && !ask && <Said said={said} />}
    </>
  )
}

// ---------- At setup ----------
function SetupCard({ local, demo, desk = false }) {
  const [card, setCard] = useState(null) // { place, providers }
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const ref = useRef(null)
  useEffect(() => {
    let gone = false
    const look = async () => {
      try {
        const d = await api('/ai-consent?uses=1')
        if (gone) return
        // On the computer itself nothing is asked.
        const place = local ? 'cloud' : demo ? 'demo' : d?.phone ? 'computer' : null
        if (!place || (place !== 'cloud' && setupDone(place))) return
        if (place === 'cloud') setupForgetCloud((d.uses || []).map((p) => p?.id))
        const allowed = new Set((d.allowed || []).map((x) => x.id))
        const providers = (d.uses || []).filter((p) => p?.id && !allowed.has(p.id) && !(place === 'cloud' && setupDone('cloud', p.id)))
        setCard((was) => (was || !providers.length ? was : { place, providers }))
      } catch { /* not asked now: each provider is asked about at its first use instead */ }
    }
    look()
    // Cloud Agents: a provider's key added is its setup.
    if (local) window.addEventListener('bridge-ai-uses', look)
    return () => { gone = true; if (local) window.removeEventListener('bridge-ai-uses', look) }
  }, [local, demo])
  useEffect(() => {
    if (!card) return
    consentSetup.set(true)
    counts.add('consent.asked.setup')
    ref.current?.focus()
    return () => consentSetup.set(false)
  }, [card])
  if (!card) return null
  const ids = card.providers.map((p) => p.id)
  const done = () => { setupAnswered(card.place, ids); setCard(null) }
  const allow = async () => {
    setBusy(true)
    setErr(null)
    try {
      await api('/ai-consent', { method: 'POST', body: { providers: card.providers.map(({ id, name, via }) => ({ id, name, via })) } })
      allowedNow(ids)
      counts.add('consent.allowed.setup')
      done()
    } catch (e) {
      setErr(t("Your OK couldn't be kept, so nothing changed: {error}. Try again.", { error: e.message }))
    } finally { setBusy(false) }
  }
  // Not Now: nothing allowed, and said so; each is asked about at its first use.
  // (Said of one provider, or of them all.)
  const one = card.providers.length === 1 ? card.providers[0].name : null
  const notNow = () => {
    done()
    consentSaid.say(local
      ? (one ? t('Nothing goes to {name} until you allow it. You\'re asked again before its first task.', { name: one }) : t('Nothing goes to them until you allow it. You\'re asked again before the first task to each one.'))
      : (one ? t('Nothing goes to {name} until you allow it. You\'re asked again the first time something would go to it, or allow it in {place}.', { name: one, place: changeAt(false) }) : t('Nothing goes to them until you allow it. You\'re asked again the first time something would go to one, or allow them in {place}.', { place: changeAt(false) })))
  }
  return (
    <div className="aic-back" onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); notNow() } }}>
      <section className="aic-card" role="dialog" aria-modal="true" aria-labelledby="aic-title" aria-describedby="aic-intro" tabIndex={-1} ref={ref}>
        <h3 id="aic-title"><Icon name="wand" size={16} /> {one ? t('Allow {name}?', { name: one }) : t('Allow these AI providers?')}</h3>
        <p id="aic-intro">{local
          ? (one ? t('Tasks you give cloud agents go from this phone to {name}, outside Bridge AI.', { name: one }) : t('Tasks you give cloud agents go from this phone to these companies, outside Bridge AI.'))
          : desk ? (one ? t('What you send your agents and AI Assist goes on to {name}, outside Bridge AI.', { name: one }) : t('What you send your agents and AI Assist goes on to these companies, outside Bridge AI.'))
            : (one ? t('What you send your agents and AI Assist from this phone goes on to {name}, outside Bridge AI.', { name: one }) : t('What you send your agents and AI Assist from this phone goes on to these companies, outside Bridge AI.'))}</p>
        {demo && <p className="aic-demo small">{t('This is the demo: nothing is actually sent. Bridge AI on your own computer asks the same way.')}</p>}
        <ul className="aic-list">
          {card.providers.map((p) => (
            <li key={p.id} className="aic-row">
              <span className="aic-who"><b>{p.name}</b><small>{p.setUp ? t('{via}, and the model provider it is set up to use', { via: p.via.join(', ') || p.name }) : p.via.join(', ')}</small></span>
              {policyOf(p.id) && <a href={policyOf(p.id)} target="_blank" rel="noreferrer" aria-label={t("{name}'s privacy policy", { name: p.name })}>{t('Privacy policy')}</a>}
            </li>
          ))}
        </ul>
        <p className="aic-what">{local
          ? t('What goes: the task you write, with the repository and branch you pick, and the messages you send it after, straight from this phone to the provider, under its own terms and privacy policy.')
          : desk ? t('What goes: the messages you write and the files and photos you attach, and the text AI Assist works on, such as a meeting\'s transcript, an email or a document. It goes from your computer to the provider, under its own terms and privacy policy.')
          : t('What goes: the messages you write and the files and photos you attach, and the text AI Assist works on, such as a meeting\'s transcript, an email or a document. It goes from this phone to your computer, end-to-end encrypted, and from there to the provider, under its own terms and privacy policy.')}</p>
        <p className="aic-note">
          {local
            ? (one ? t('Nothing goes to {name} until you allow it. Take it back in {place}, or by removing its key.', { name: one, place: changeAt(true) }) : t('Nothing goes to them until you allow it. Take it back in {place}, or by removing that key.', { place: changeAt(true) }))
            : (one ? t('Nothing goes to {name} until you allow it. Change it anytime in {place}.', { name: one, place: changeAt(false) }) : t('Nothing goes to them until you allow it. Change it anytime in {place}.', { place: changeAt(false) }))}
        </p>
        <p className="aic-links"><a href={PRIVACY_URL} target="_blank" rel="noreferrer">{t("Bridge AI's privacy policy")}</a></p>
        {err && <p className="error-text small" role="alert">{err}</p>}
        <footer className="aic-acts">
          <button type="button" className="ghost-btn aic-no" disabled={busy} onClick={notNow}>{t('Not Now')}</button>
          <button type="button" className="btn primary aic-yes" disabled={busy} onClick={allow}>{busy ? t('Allowing…') : t('Allow')}</button>
        </footer>
      </section>
    </div>
  )
}

// ---------- At first use ----------
// Where a line goes: just above the box it was sent from (below it when that's near the top), or
// just below a button pressed (above it when there's no room), as wide as it, at least 300 pixels
// and never past the screen; null: at the bottom of the window.
function useBy(el) {
  const [pos, setPos] = useState(null)
  const key = useRef('')
  useLayoutEffect(() => {
    key.current = ''
    if (!el) { setPos(null); return }
    let frame = 0
    const place = () => {
      frame = 0
      const r = el.isConnected ? el.getBoundingClientRect() : null
      const vw = document.documentElement.clientWidth || innerWidth
      const next = !r || (!r.width && !r.height) || r.bottom < 0 || r.top > innerHeight ? null : (() => {
        const width = Math.round(Math.min(vw - 16, Math.max(r.width, 300)))
        const left = Math.round(Math.max(8, Math.min(r.left, vw - 8 - width)))
        const typed = el.matches('.composer-stack, .composer, .mt-askbox, .aic-at, input, textarea')
        const below = typed ? r.top <= innerHeight * 0.3 : innerHeight - r.bottom >= 140 || r.top <= innerHeight * 0.3
        return below ? { left, width, top: Math.round(r.bottom + 6) } : { left, width, bottom: Math.round(Math.max(8, innerHeight - r.top + 6)) }
      })()
      const k = JSON.stringify(next)
      if (k !== key.current) { key.current = k; setPos(next) }
    }
    const soon = () => { if (!frame) frame = requestAnimationFrame(place) }
    place()
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(soon) : null
    ro?.observe(el)
    window.addEventListener('resize', soon)
    window.addEventListener('scroll', soon, true)
    const tick = setInterval(soon, 800)
    return () => { ro?.disconnect(); window.removeEventListener('resize', soon); window.removeEventListener('scroll', soon, true); clearInterval(tick); cancelAnimationFrame(frame) }
  }, [el])
  return pos
}

function Line({ ask, local, demo, desk = false }) {
  const p = ask.provider
  const pos = useBy(ask.at)
  const [more, setMore] = useState(false)
  useEffect(() => { counts.add('consent.asked.later') }, [])
  const policy = policyOf(p.id)
  const yes = () => { counts.add('consent.allowed.later'); answerConsent(true) }
  return (
    <div className={`aic-line${pos ? '' : ' free'}`} style={pos || undefined} role="group" aria-label={t('Allow {name}?', { name: p.name })}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); answerConsent(false) } }}>
      <p className="aic-line-say" aria-live="polite"><Icon name="wand" size={14} /><span>{lineText(ask)}</span></p>
      {more && (
        <div className="aic-line-more">
          {demo && <p className="aic-demo small">{t('This is the demo: nothing is actually sent. Bridge AI on your own computer asks the same way.')}</p>}
          <dl className="aic-facts">
            <dt>{t("What's sent")}</dt>
            <dd>{whatGoes(ask.feature)}</dd>
            <dt>{t('Who gets it')}</dt>
            <dd>{local
              ? t('{name}, straight from this phone. {name} handles it under its own terms and privacy policy.', { name: p.name })
              : desk ? t('{who}, a third-party AI service outside Bridge AI. It goes from your computer to {name}, under its own terms and privacy policy.', { who: whoGets(p), name: p.name })
              : t('{who}, a third-party AI service outside Bridge AI. It goes from this phone to your computer, end-to-end encrypted, and on to {name} under its own terms and privacy policy.', { who: whoGets(p), name: p.name })}</dd>
            <dt>{t('What Allow covers')}</dt>
            <dd>{local
              ? t('Tasks you send to {name} from this phone, until you take it back in {place}. Until then, nothing is sent to {name}.', { name: p.name, place: changeAt(true) })
              : desk ? t('What you send to {name}, for this and Bridge AI\'s other features, until you take it back in {place}. Until then, nothing is sent to {name}.', { name: p.name, place: changeAt(false) })
              : t('What you send to {name} from this phone, for this and Bridge AI\'s other features, until you take it back in {place}. Until then, nothing is sent to {name}.', { name: p.name, place: changeAt(false) })}</dd>
          </dl>
          <p className="aic-links">
            <a href={PRIVACY_URL} target="_blank" rel="noreferrer">{t('Privacy policy')}</a>
            {policy && <a href={policy} target="_blank" rel="noreferrer">{t("{name}'s privacy policy", { name: p.name })}</a>}
          </p>
        </div>
      )}
      <div className="aic-line-acts">
        <button type="button" className="link-btn aic-why" aria-expanded={more} onClick={() => setMore((v) => !v)}>{more ? t('Less') : t('Details')}</button>
        <span className="aic-grow" />
        <button type="button" className="ghost-btn small aic-no" onClick={() => answerConsent(false)}>{t('Not Now')}</button>
        <button type="button" className="btn small primary aic-yes" onClick={yes}>{t('Allow')}</button>
      </div>
    </div>
  )
}

// After Not Now: what wasn't sent, where the line was.
function Said({ said }) {
  const pos = useBy(said.el || null)
  return (
    <p className={`aic-said${pos ? '' : ' free'}`} style={pos || undefined} role="status">
      <Icon name="info" size={14} />
      <span>{said.text}</span>
      <button type="button" className="win-btn" onClick={() => consentSaid.clear()} aria-label={t('Close')}><Icon name="x" size={14} /></button>
    </p>
  )
}

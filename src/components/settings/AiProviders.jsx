import { useState } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll } from '../../api.js'
import { allowedNow } from '../../aiconsent.js'
import { policyOf } from '../AiConsent.jsx'
import { t, locale } from '../../i18n/index.js'
import { More } from './Advanced.jsx'
import '../aiconsent.css'

// Settings › About & Updates › AI Providers, beside Privacy: the AI providers what you send from
// your phone may go on to (server/aiconsent.js). Each one this computer sends to, and each allowed:
// when, from which device and through what, its privacy policy, and Take Back, after which the phone
// asks again. One not allowed yet says so, with Allow on the phone that's asking (never for it from
// the computer: the OK is the phone's to give). Shown on the computer and on the phone alike; the
// computer itself is never asked (what you set up here, you set up here). local: Cloud Agents on the
// phone alone (Settings › Cloud Agents), which sends straight to each provider and keeps the answers
// there.
export default function AiProviders({ local = false }) {
  const { data, error, refresh } = usePoll('/ai-consent?uses=1', 60_000)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const allowed = data?.allowed || []
  const known = new Set(allowed.map((p) => p.id))
  const waiting = (data?.uses || []).filter((p) => p?.id && !known.has(p.id))
  const canAllow = local || !!data?.phone
  const act = async (id, fn) => {
    setBusy(id)
    setErr(null)
    try { await fn(); refresh() } catch (e) { setErr(e.message) } finally { setBusy(null) }
  }
  const takeBack = (id) => act(id, () => api(`/ai-consent/${encodeURIComponent(id)}`, { method: 'DELETE' }))
  const allow = (p) => act(p.id, async () => { await api('/ai-consent', { method: 'POST', body: { providers: [{ id: p.id, name: p.name, via: p.via }] } }); allowedNow([p.id]) })
  const day = (at) => new Date(at).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
  const policy = (p) => policyOf(p.id) && <a href={policyOf(p.id)} target="_blank" rel="noreferrer">{t("{name}'s privacy policy", { name: p.name })}</a>
  return (
    <section className="st-sec aip-sec" data-setting="ai-providers">
      <h4><Icon name="wand" size={14} /> {t('AI Providers')}</h4>
      <p className="muted small">{local
        ? t('Before a task goes to a cloud agent\'s provider, this phone asks you, once for each provider. Nothing goes to one until you allow it.')
        : t('When you use Bridge AI from your phone, what you send your agents and AI Assist goes on from this computer to these companies, once you\'ve allowed each one on the phone. Nothing goes to one until then.')}</p>
      {error && !data && <p className="error-text small" role="alert">{error}</p>}
      {data && !allowed.length && !waiting.length && <p className="muted small aip-none">{t('None yet.')}</p>}
      {(allowed.length > 0 || waiting.length > 0) && (
        <ul className="aip-list">
          {allowed.map((p) => (
            <li key={p.id} className="aip-row">
              <span className="aip-text">
                <b>{p.name}</b>
                <span className="muted small">{[
                  p.via ? t('through {via}', { via: p.via }) : null,
                  t('allowed on {date}', { date: day(p.at) }),
                  p.device ? t('from {device}', { device: p.device }) : null,
                ].filter(Boolean).join(' · ')}</span>
                {policy(p)}
              </span>
              <button type="button" className="ghost-btn small aip-back" disabled={busy === p.id} onClick={() => takeBack(p.id)}>{busy === p.id ? t('Taking back…') : t('Take Back')}</button>
            </li>
          ))}
          {waiting.map((p) => (
            <li key={p.id} className="aip-row aip-waiting">
              <span className="aip-text">
                <b>{p.name}</b>
                <span className="muted small">{[
                  p.via?.length ? t('through {via}', { via: p.via.join(', ') }) : null,
                  canAllow ? t('not allowed: asked before anything goes to it') : t('not allowed: your phone asks before anything goes to it'),
                ].filter(Boolean).join(' · ')}</span>
                {policy(p)}
              </span>
              {canAllow && <button type="button" className="ghost-btn small aip-back aip-allow" disabled={busy === p.id} onClick={() => allow(p)}>{busy === p.id ? t('Allowing…') : t('Allow')}</button>}
            </li>
          ))}
        </ul>
      )}
      {err && <p className="error-text small" role="alert">{err}</p>}
      <More>
        {local
          ? <p className="muted small">{t('What goes is the task you write, with the repository and branch you pick, straight from this phone to the provider, under that provider\'s own terms. Take one back and nothing more goes to it until you allow it again; removing its key forgets this too.')}</p>
          : <p className="muted small">{t('What goes is what you give it: the message you write and the files and photos you attach, or for AI Assist the text it works on (a meeting\'s transcript, an email, a document, a dictation). It goes from your phone to this computer, end-to-end encrypted, and from this computer to the provider, under that provider\'s own terms. Take one back and nothing more goes to it from your phone until you allow it again. A model on this computer (Ollama, LM Studio, the local model built in) is never asked about: what it reads stays here. On this computer itself, nothing is asked.')}</p>}
      </More>
    </section>
  )
}

import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, refetch } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { AssistHead } from '../AiAssist.jsx'
import { mailtoOf, openMailSettings } from '../mail/ReplyAssist.jsx'
import { assistKept } from '../../counts.js'
import './mynotes.css'

// The follow-up email after a meeting (server/meetnotes.js followUp), as AI Assist drafts it: in your
// own voice (How You Write, Settings › Mail), from the meeting's notes, to the people invited. Change
// it here, make it Shorter, Warmer or More direct, then Copy it or Open in your mail app, which opens a
// new message there with it in, to send yourself. Kept with the meeting (on your phone too). Bridge
// AI never sends it, and never puts anything in your mailbox: calendar and mail stay read-only.
const TWEAKS = [['shorter', tx('Shorter')], ['warmer', tx('Warmer')], ['direct', tx('More direct')]]
function whatWent(r, modelName) {
  const s = r.sent || {}
  const what = [
    s.notes && t("the meeting's notes"), s.mine && t('your own notes'), s.transcript && t('the transcript'), s.profile && t('your How You Write profile'),
    s.examples === 1 ? t('one of your emails') : s.examples > 1 && t('{n} of your emails', { n: s.examples }), s.draft && t('your draft so far'),
  ].filter(Boolean).join(', ')
  const model = modelName(r.model)
  return r.local ? t('Sent to {model}, on this computer: {what}. Nothing left it.', { model, what }) : t('Sent to {model}: {what}.', { model, what })
}

export function FollowUp({ id, kept, modelName = (x) => x, onClose, onMsg, start = false }) {
  const [res, setRes] = useState(kept || null)
  const [text, setText] = useState(kept?.draft || '')
  const [subject, setSubject] = useState(kept?.subject || '')
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const [prompt, setPrompt] = useState(null) // what went to the model, word for word, when asked
  const [copied, setCopied] = useState(false)
  const used = useRef(false)
  const saveT = useRef(null)
  const box = useRef(null)
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }) }, [])
  const write = async (body = {}, what = 'draft') => {
    setBusy(what); setErr(null)
    try {
      const r = await api(`/meetings/${encodeURIComponent(id)}/followup`, { method: 'POST', body })
      setRes(r); setText(r.draft); setSubject(r.subject); setPrompt(null)
      refetch(`/meetings/${encodeURIComponent(id)}`)
    } catch (e) { setErr({ message: e.message, code: e.code }) } finally { setBusy(null) }
  }
  // Drafted as it opens, the first time.
  useEffect(() => { if (start && !kept) write() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Your changes kept with the meeting, a moment after you stop typing.
  const keep = (patch) => {
    clearTimeout(saveT.current)
    saveT.current = setTimeout(() => api(`/meetings/${encodeURIComponent(id)}/followup`, { method: 'PUT', body: patch }).catch(() => {}), 800)
  }
  const use = () => { if (!used.current) { used.current = true; assistKept('meetings', true) } }
  const copy = async () => {
    use()
    try { await navigator.clipboard.writeText(`${subject ? `${subject}\n\n` : ''}${text}`); setCopied(true); setTimeout(() => setCopied(false), 2000) } catch { onMsg?.({ error: true, text: t("Couldn't copy. Select the text and copy it yourself.") }) }
  }
  const showPrompt = async () => {
    if (prompt != null) { setPrompt(null); return }
    try { setPrompt((await api(`/meetings/${encodeURIComponent(id)}/followup`)).prompt || '') } catch (e) { setErr({ message: e.message }) }
  }
  const to = res?.to || []
  return (
    <section ref={box} className="mn-follow" aria-label={t('Follow-up email')} data-esc>
      <AssistHead what={t('Follow-up email')} onClose={onClose} />
      {busy === 'draft' && <p className="muted small"><span className="aa-spin" /> {t('Writing the follow-up in your voice…')}</p>}
      {err && (
        <div className="mn-follow-acts">
          <p className="error-text small">{err.message}</p>
          {err.code === 'no_model' ? <button type="button" className="btn small" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } }))}><Icon name="layers" size={12} /> {t('Model Providers')}</button>
            : <button type="button" className="ghost-btn" onClick={() => write()}><Icon name="refresh" size={12} /> {t('Try again')}</button>}
        </div>
      )}
      {!res && !busy && !err && <div className="mn-follow-acts"><button type="button" className="btn small primary" onClick={() => write()}><Icon name="wand" size={12} /> {t('Draft the follow-up')}</button></div>}
      {res && (
        <>
          <p className="muted small">{to.length ? t('To {who}', { who: to.map((x) => x.address).join(', ') }) : t('To: no addresses from the invite. Add who it\'s for in your mail app.')}</p>
          <input value={subject} onChange={(e) => { setSubject(e.target.value); keep({ subject: e.target.value }) }} aria-label={t('Subject')} placeholder={t('Subject')} />
          <textarea value={text} onChange={(e) => { setText(e.target.value); keep({ text: e.target.value }) }} rows={Math.min(16, Math.max(6, text.split('\n').length + 1))} aria-label={t('The draft')} disabled={!!busy} />
          <div className="mn-follow-acts">
            {TWEAKS.map(([k, label]) => <button key={k} type="button" className="btn small" disabled={!!busy || !text.trim()} onClick={() => write({ tweak: k, text }, k)}>{busy === k ? t('Writing…') : t(label)}</button>)}
          </div>
          <div className="mn-follow-acts">
            <button type="button" className="btn small" onClick={copy} disabled={!text.trim()}><Icon name="copy" size={12} /> {copied ? t('Copied') : t('Copy')}</button>
            <a className="btn small primary" href={mailtoOf({ to, subject }, text)} onClick={use}><Icon name="mail" size={12} /> {t('Open in your mail app')}</a>
            <button type="button" className="ghost-btn" disabled={!!busy} onClick={() => write()}><Icon name="refresh" size={12} /> {t('Draft again')}</button>
          </div>
          <p className="muted small">{whatWent(res, modelName)} {t('Nothing is sent from Bridge AI: you send it from your mail app.')} <button type="button" className="link-btn" onClick={showPrompt} aria-expanded={prompt != null}>{prompt != null ? t('Hide what was sent') : t('Show what was sent')}</button></p>
          {prompt != null && <pre className="mn-follow-prompt">{prompt}</pre>}
          <p className="muted small">{res.sent?.profile ? t('Written in your voice, from How You Write.') : t('Not using How You Write.')} <button type="button" className="link-btn" onClick={openMailSettings}>{t('How You Write')}</button></p>
        </>
      )}
    </section>
  )
}

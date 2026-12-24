import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import { AllowKeychain, nameOf } from './AccountMenu.jsx'
import { SignInSteps } from './AgentSetup.jsx'
import { api, refetch } from '../api.js'
import { t, tx } from '../i18n/index.js'
import { where } from './settings/search.js'
import './addAccount.css'

// Another sign-in for Claude Code or Codex (as many as you like, each named as you like), in one
// dialog: name it, then sign in, with the agent's own login followed step by step (AgentSetup.jsx
// SignInSteps: its terminal shows only when you ask, or when it asks something only it can answer).
// Also signs in an account you already have (Settings' Sign in): account { id, kind, label }.
// Opened from anywhere with addAccount(); App shows it. picker: from the model picker's +, so what it
// was opened over (Home, New Agent) starts on the account once it's signed in.
export const addAccount = (kind, account, { picker = false } = {}) => window.dispatchEvent(new CustomEvent('bridge-add-account', { detail: { kind, account, picker } }))
// What lists accounts (New agent, Settings, the top bar) looks again.
const changed = (detail = {}) => { refetch('/quota'); window.dispatchEvent(new CustomEvent('bridge-accounts-changed', { detail })) }

const NAMES = { claude: 'Claude', codex: 'Codex' }
const SUGGEST = [tx('Work'), tx('Personal'), tx('Work backup'), tx('Personal backup')]

export default function AddAccount({ initial = {}, onClose, onStart }) {
  const given = initial.account?.id ? initial.account : null
  const [groups, setGroups] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [kind, setKind] = useState(given?.kind || initial.kind || 'claude')
  const [label, setLabel] = useState('')
  const [step, setStep] = useState(given ? 'signin' : 'name')
  const [acct, setAcct] = useState(given)
  const [made, setMade] = useState(false) // made here: Cancel takes it away again
  const [plan, setPlan] = useState(null)
  const [allow, setAllow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  useEffect(() => {
    api('/accounts').then((g) => {
      setGroups(g)
      const ok = g.filter((x) => x.installed)
      if (!given && ok.length && !ok.some((x) => x.kind === kind)) setKind(ok[0].kind)
    }).catch((e) => setLoadErr(e.message))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const kinds = (groups || []).filter((g) => g.installed)
  const group = (groups || []).find((g) => g.kind === kind)
  const taken = new Set((group?.accounts || []).map((a) => a.label.toLowerCase()))
  const name = acct?.label || label.trim()
  const here = !!given?.back || !!initial.picker // it goes on where it was opened from
  const agentName = NAMES[acct?.kind || kind] || kind

  const create = async (e) => {
    e?.preventDefault()
    if (!label.trim() || busy) return
    setBusy(true); setErr(null)
    try {
      const a = await api('/accounts', { method: 'POST', body: { kind, label: label.trim() } })
      setAcct(a); setMade(true); setStep('signin')
      changed({ kind, id: a.id })
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }

  // Signed in. With plan usage on, a second Claude account on a Mac
  // needs one Allow before its usage shows; off (the default), there's nothing to read.
  useEffect(() => {
    if (step !== 'done' || !acct) return
    changed({ kind: acct.kind, id: acct.id, ready: true, picker: !!initial.picker })
    api('/quota').then((q) => {
      if (q.off) return
      setAllow(!!q.accounts?.find((g) => g.kind === acct.kind)?.accounts.find((a) => a.id === acct.id)?.allow)
    }).catch(() => {})
  }, [step]) // eslint-disable-line react-hooks/exhaustive-deps

  // Cancel: stop the sign-in, and take away an account made here that never signed in.
  const cancel = async () => {
    if (step === 'signin') {
      const going = (await api('/signins').catch(() => null))?.signins?.filter((x) => x.account === acct?.id) || []
      for (const x of going) await api(`/signins/${encodeURIComponent(x.paneId)}/stop`, { method: 'POST' }).catch(() => {})
      if (made && acct) {
        try { await api(`/accounts/${encodeURIComponent(acct.id)}`, { method: 'DELETE' }) } catch { /* left in Settings, to remove there */ }
        changed({ kind: acct.kind })
      }
    }
    onClose()
  }
  const dismiss = () => {
    if (step === 'signin' && made && !window.confirm(t('Stop signing in? {name} isn\'t signed in yet, so it\'s removed.', { name: acct?.label }))) return
    cancel()
  }
  // Only this dialog: not New agent or Settings under it.
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  })

  return (
    <div className="modal-backdrop aa-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) dismiss() }}>
      <div className="modal add-acct" role="dialog" aria-modal="true" aria-labelledby="aa-title">
        <header className="modal-head">
          <Icon name="users" size={16} />
          <h3 id="aa-title">{given ? t('Sign in to {name}', { name: given.label }) : step === 'name' ? t('Add another account') : t('Add {name}', { name })}</h3>
          <button type="button" className="win-btn" onClick={dismiss} aria-label={t('Close')}><Icon name="x" size={14} /></button>
        </header>

        {step === 'name' && (
          <form className="aa-body" onSubmit={create}>
            <p className="aa-lead">{t('It has its own sign-in and plan, and its agents run beside those on your other accounts. Settings, skills and history stay shared.')}</p>
            {loadErr && <p className="error-text">{loadErr}</p>}
            {groups && !kinds.length && <p className="na-warn">{t('Install Claude Code or Codex first ({place}).', { place: where('agents') })}</p>}
            {kinds.length > 1 && (
              <div className="na-field">
                <span className="na-label">{t('Agent')}</span>
                <div className="na-kinds" role="radiogroup" aria-label={t('Agent')}>
                  {kinds.map((g) => (
                    <button type="button" key={g.kind} role="radio" aria-checked={kind === g.kind} className={`na-kind ${kind === g.kind ? 'on' : ''}`} onClick={() => setKind(g.kind)}>
                      <AgentMark kind={g.kind} label={g.label} size={20} />{g.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label className="na-field">
              <span className="na-label">{t('Name')}</span>
              <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder={t('Work backup, Personal…')} maxLength={40} autoFocus autoComplete="off" spellCheck="false" />
            </label>
            <div className="aa-suggest">
              {SUGGEST.map((s) => t(s)).filter((s) => !taken.has(s.toLowerCase())).slice(0, 3).map((s) => <button type="button" key={s} className="fchip" onClick={() => setLabel(s)}>{s}</button>)}
              {group && <span className="muted small">{t('You have: {accounts}. Rename any of them in {place}.', { place: where('accounts'), accounts: group.accounts.map((a) => (a.isDefault && a.named !== false ? t('{name} (your usual login)', { name: a.label }) : nameOf(a))).join(', ') })}</span>}
            </div>
            {err && <p className="error-text" role="alert">{err}</p>}
            <footer className="modal-foot">
              <button type="button" className="btn" onClick={dismiss}>{t('Cancel')}</button>
              <button type="submit" className="btn primary" disabled={!label.trim() || busy || (groups && !kinds.length)}>{busy ? t('Adding…') : t('Add and sign in')}</button>
            </footer>
          </form>
        )}

        {step === 'signin' && (
          <div className="aa-body">
            <p className="aa-lead">{t('Sign in with your {name} account. If the page is signed in to another one, switch there first, or open it in a private window.', { name })}</p>
            <SignInSteps kind={acct.kind} account={acct} before={made ? t('Named {name}', { name }) : null} auto onDone={(r) => { setPlan(r?.plan || null); setStep('done') }} />
            <footer className="modal-foot">
              <button type="button" className="btn" onClick={cancel} title={made ? t('Stops signing in and removes {name}', { name }) : t('Stops signing in')}>{t('Cancel')}</button>
            </footer>
          </div>
        )}

        {step === 'done' && (
          <div className="aa-body">
            <div className="aa-state good" role="status">
              <Icon name="check" size={15} />
              <div>
                <b>{t('Signed in as {name}', { name })}{plan && <span className="plan-tag">{plan}</span>}</b>
                <span>{given?.back ? t('Your {agent} agents on {name} can carry on where they stopped. Messages you sent them meanwhile go in now.', { agent: agentName, name }) : initial.picker ? t('The next agent you start here is on it.') : t('Pick it beside the model when you start an agent, or in the top bar to start new ones on it.')}</span>
              </div>
            </div>
            {allow && <AllowKeychain id={acct.id} onDone={() => setAllow(false)} />}
            <footer className="modal-foot">
              <button type="button" className={here ? 'btn primary' : 'btn'} autoFocus={here} onClick={onClose}>{t('Done')}</button>
              {!here && <button type="button" className="btn primary" onClick={() => onStart?.(acct.kind, acct.id)} autoFocus><Icon name="plus" size={12} /> {t('Start an agent on {name}', { name })}</button>}
            </footer>
          </div>
        )}
      </div>
    </div>
  )
}

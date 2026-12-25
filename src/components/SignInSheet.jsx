import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import AddAccount from './AddAccount.jsx'
import AgentSetup, { SignInSteps } from './AgentSetup.jsx'
import { openSettings } from './SignIn.jsx'
import { refetch } from '../api.js'
import { useAgents, isReady } from '../agentSetup.js'
import { t } from '../i18n/index.js'
import './addAccount.css'
import './agentSetup.css'

// The sign-in opened from anywhere a Sign in button is (SignIn.jsx: Usage, Needs You, Computer Use, a
// chat, Home): the same steps as setup's first page (AgentSetup.jsx SignInSteps), started at once, in a
// sheet over what asked for it. An agent that isn't installed is set up there from its row instead, its
// sign-in after. Signed in: it says so and closes by itself, and what asked for it (onDone) goes on.
// Closed before that, the login stops.
const CLOSE_MS = 1500

function SignInSheet({ kind, onDone, onClose, onKey }) {
  const { agents, byKind, error } = useAgents()
  const a = byKind(kind)
  // Decided once, as it was when it opened: its sign-in, or its whole setup (not installed here yet).
  const [how, setHow] = useState(null)
  useEffect(() => { if (!how && (agents || error)) setHow(a && !a.installed ? 'setup' : 'signin') }, [how, agents, error, a])
  const [done, setDone] = useState(null) // { plan }
  const box = useRef(null)
  useEffect(() => {
    const was = document.activeElement
    box.current?.focus()
    return () => was?.focus?.()
  }, [])
  const finish = (r) => {
    if (done) return
    setDone(r || {})
    refetch('/quota')
    window.dispatchEvent(new CustomEvent('bridge-accounts-changed', { detail: { kind, ready: true } }))
    onDone?.()
  }
  useEffect(() => {
    if (!done) return
    const id = setTimeout(onClose, CLOSE_MS)
    return () => clearTimeout(id)
  }, [done]) // eslint-disable-line react-hooks/exhaustive-deps
  // Only this sheet: not what's under it.
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  })
  const name = a?.label || kind
  return (
    <div className="modal-backdrop si-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal add-acct" role="dialog" aria-modal="true" aria-labelledby="si-title" tabIndex={-1} ref={box}>
        <header className="modal-head">
          <Icon name="users" size={16} />
          <h3 id="si-title">{how === 'setup' ? t('Set up {name}', { name }) : a || how ? t('Sign in to {name}', { name }) : t('Sign in')}</h3>
          <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <div className="aa-body">
          {done ? (
            <div className="aa-state good" role="status"><Icon name="check" size={15} /><div><b>{t('{name} is ready', { name })}{done.plan && <span className="plan-tag">{done.plan}</span>}</b></div></div>
          ) : <>
            <p className="aa-lead">{t("Bridge AI uses the agents' own sign-ins and subscriptions; it never sees your passwords or tokens.")}</p>
            {!how && <p className="as-wait"><span className="aa-spin" aria-hidden="true" />{t('Looking…')}</p>}
            {how === 'setup' && <AgentSetup kind={kind} onReady={() => finish({ plan: isReady(a) ? a.plan : null })} onKey={onKey || undefined} />}
            {how === 'signin' && <SignInSteps kind={kind} label={a?.label} auto closeOnLeave onDone={finish} onKey={onKey} />}
            <footer className="modal-foot"><button type="button" className="btn" onClick={onClose}>{how === 'setup' ? t('Close') : t('Cancel')}</button></footer>
          </>}
        </div>
      </div>
    </div>
  )
}

// Shown by the app, and by an agent's own window (solo: there it shows an account's sign-in as well,
// which the app shows itself, and has no Settings to open).
export default function SignInHost({ solo = false }) {
  const [now, setNow] = useState(null) // { kind, onDone } | { account, … }
  useEffect(() => {
    const on = (e) => { if (e.detail?.kind) setNow(e.detail) }
    window.addEventListener('bridge-sign-in', on)
    if (solo) window.addEventListener('bridge-add-account', on)
    return () => { window.removeEventListener('bridge-sign-in', on); window.removeEventListener('bridge-add-account', on) }
  }, [solo])
  const close = () => setNow(null)
  if (!now) return null
  if (now.account) return <AddAccount initial={now} onClose={close} />
  return <SignInSheet key={now.kind} kind={now.kind} onDone={now.onDone} onClose={close} onKey={solo ? null : () => { close(); openSettings('providers') }} />
}

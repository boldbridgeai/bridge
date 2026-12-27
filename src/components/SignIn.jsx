import { useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { api, usePoll } from '../api.js'
import { useRecheck } from './PermissionFix.jsx'
import { t } from '../i18n/index.js'

// Sign in to an agent from wherever it's asked for: a button that opens its sign-in in a sheet, the same
// steps as setup's first page and Settings (SignInSheet.jsx; an account's of Claude Code or Codex,
// AddAccount.jsx). One that isn't installed is installed there first; one Bridge AI can't sign in to
// opens Settings › Model Providers, which says how. account: { id, kind, label }, one listed beside the
// usual login. onCheck runs once it's signed in and when you come back to the window, so what asked for
// it recovers by itself.
const OWN_LOGIN = new Set(['claude', 'codex'])
const LOGIN = new Set(['gemini', 'agy', 'copilot', 'cursor', 'opencode', 'amp', 'goose', 'crush', 'grok'])
export const canSignIn = (kind) => OWN_LOGIN.has(kind) || LOGIN.has(kind)
export const openSettings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
export const openSignIn = (detail) => window.dispatchEvent(new CustomEvent(detail.account ? 'bridge-add-account' : 'bridge-sign-in', { detail }))

export default function SignInButton({ kind, label = t('Sign in'), account = null, onCheck, className = 'btn small primary', title }) {
  const check = useRef(onCheck)
  check.current = onCheck
  useRecheck(() => onCheck?.(), 0, !!onCheck)
  const go = () => (canSignIn(kind) ? openSignIn({ kind, account, onDone: () => check.current?.() }) : openSettings('providers'))
  return <button type="button" className={className} onClick={go} title={title} aria-haspopup="dialog"><Icon name="users" size={12} /> {label}</button>
}

// Claude Code's way through when the browser can't come back to it: its other sign-in page (the
// link it prints), which shows a code once you've signed in, and that code pasted here. open: the
// box from the start (on a phone, where the browser that opened is the computer's).
export function CodeSignIn({ url, onCode, open: atStart = false, busy = false }) {
  const [open, setOpen] = useState(atStart)
  const [code, setCode] = useState('')
  const [err, setErr] = useState(null)
  const submit = async (e) => {
    e.preventDefault()
    const c = code.trim()
    if (!c) return
    setErr(null)
    try { await onCode(c); setCode('') } catch (x) { setErr(x.message) }
  }
  const link = (cls, words) => <a className={cls} href={url} target="_blank" rel="noreferrer" onClick={() => setOpen(true)}>{cls.startsWith('btn') && <><Icon name="external" size={12} />{' '}</>}{words}</a>
  if (!open) return <p className="muted small signin-out">{t('Browser says it can\'t connect to localhost, or nothing opened?')} {link('link-btn small', t('Sign in with a code'))}</p>
  return (
    <div className="signin-code">
      <p className="small">{atStart ? t('Open the sign-in page, sign in, then paste the code it shows here.') : t('Sign in on the page that opened, then paste the code it shows here.')}</p>
      {atStart && link('btn small primary', t('Open the sign-in page'))}
      <form className="signin-code-row" onSubmit={submit}>
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder={t('Paste the code')} aria-label={t('Sign-in code')} autoComplete="off" spellCheck={false} />
        <button type="submit" className="btn small primary" disabled={!code.trim() || busy}>{t('Sign in')}</button>
      </form>
      {!atStart && <p className="muted small">{t('The page didn\'t open?')} {link('link-btn small', t('Open it again'))}</p>}
      {err && <p className="error-text small">{err}</p>}
    </div>
  )
}

// Codex's one-time code: its page, and the code to enter there, with Copy.
export function DeviceCode({ url, code }) {
  const [copied, setCopied] = useState(false)
  const copy = () => navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => {})
  return (
    <div className="signin-device">
      <a className="btn small primary" href={url} target="_blank" rel="noreferrer"><Icon name="external" size={12} /> {t('Open the sign-in page')}</a>
      <code className="signin-devcode" aria-label={t('One-time code')}>{code}</code>
      <button type="button" className="ghost-btn" onClick={copy}><Icon name={copied ? 'check' : 'copy'} size={12} /> {copied ? t('Copied') : t('Copy')}</button>
    </div>
  )
}

// Node.js, for what needs it on a computer that has none (server/nodejs.js): one button that
// installs the official version from nodejs.org just for Bridge AI, how it's going, then onDone.
// Where it can't (Windows), where to get it. forAgent: on an agent's card, whose own Install waits
// for it, so while it's going (setup started it, or you did) that's what the button says.
const NODE_PAGE = 'https://nodejs.org/en/download'
export function InstallNode({ onDone, why, forAgent = false }) {
  const [st, setSt] = useState(null)
  const [err, setErr] = useState(null)
  const going = !!st?.job && !st.job.error
  useEffect(() => { api('/tools/node').then(setSt).catch(() => {}) }, [])
  useEffect(() => {
    if (!going) return
    const timer = setInterval(() => api('/tools/node').then((s) => {
      setSt(s)
      if (s.job) return
      clearInterval(timer)
      if (s.have) onDone?.()
      else setErr(t('Node.js is installed, but Bridge AI can\'t find it. Restart Bridge AI and try again.'))
    }).catch(() => {}), 1000)
    return () => clearInterval(timer)
  }, [going]) // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    setErr(null)
    try { setSt(await api('/tools/node', { method: 'POST' })) } catch (e) { setErr(e.message) }
  }
  if (st && !st.canInstall) {
    return (
      <span className="signin">
        <a className="btn small" href={NODE_PAGE} target="_blank" rel="noreferrer"><Icon name="download" size={12} /> {t('Get Node.js')}</a>
        <span className="muted small">{why ? `${why} ` : ''}{t('Install it from nodejs.org, then come back and try again.')}</span>
      </span>
    )
  }
  const j = st?.job
  if (forAgent && going) {
    return (
      <span className="signin node-install waiting">
        <button type="button" className="btn small primary" disabled>
          <Icon name="refresh" size={12} className="spin" /> {j.step === 'download' ? t('Install · waiting for Node.js {n}%', { n: j.percent || 0 }) : t('Install · waiting for Node.js')}
        </button>
        <span className="muted small">{t('Node.js is installing for it now. This becomes Install by itself when it\'s done.')}</span>
      </span>
    )
  }
  return (
    <span className="signin node-install">
      <button type="button" className="btn small primary" disabled={going || !st} onClick={go}>
        {going ? <><Icon name="refresh" size={12} className="spin" /> {j.step === 'download' ? (j.percent ? t('Downloading Node.js {n}%', { n: j.percent }) : t('Downloading Node.js…')) : j.step === 'check' ? t('Checking it…') : t('Setting it up…')}</> : <><Icon name="download" size={12} /> {t('Install Node.js')}</>}
      </button>
      {!going && <span className="muted small">{why ? `${why} ` : ''}{t('One click: the official version from nodejs.org, just for Bridge AI. No password needed.')}</span>}
      {(err || j?.error) && <span className="error-text">{err || j.error}</span>}
    </span>
  )
}

// An agent that isn't installed, from wherever it's needed: its install command in a terminal tab
// you can watch (the same as setup's Install), with its last lines here as it goes. onCheck runs
// while that goes and when you come back. needs: what the install needs first (Node.js), from the
// agent catalog; then Node.js comes first, and the agent's Install once it's there. onStart: the
// install is under way (setup then signs in by itself once it's in). signIn: it says that's next.
export function InstallAgentButton({ kind, label = t('Install'), onCheck, onStart, needs, showLink = true, signIn = false }) {
  const [state, setState] = useState(null) // { openId, paneId } | { error, code }
  useRecheck(() => onCheck?.(), state?.openId ? 5000 : 0, !!onCheck && !!state?.openId)
  const { data: screen } = usePoll(state?.paneId ? `/agents/${encodeURIComponent(state.paneId)}/screen?lines=40` : null, 1500)
  const go = async () => {
    setState(null)
    try { const r = await api(`/setup/install/${encodeURIComponent(kind)}`, { method: 'POST' }); setState({ openId: r.openId, paneId: r.paneId }); onStart?.() } catch (e) { setState({ error: e.message, code: e.code }) }
  }
  const show = () => window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: state.openId } }))
  const need = needs || (state?.code === 'needs:node' ? 'Node.js' : null)
  if (need) return <InstallNode why={t('It needs Node.js first.')} forAgent onDone={() => { setState(null); onCheck?.() }} />
  // eslint-disable-next-line no-control-regex
  const tail = String(screen?.ansi || '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '').split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-3)
  return (
    <span className="signin">
      <button type="button" className="btn small primary" disabled={!!state?.openId} onClick={go}>{state?.openId ? <><Icon name="refresh" size={12} className="spin" /> {t('Installing…')}</> : <><Icon name="download" size={12} /> {label}</>}</button>
      {state?.openId && <span className="muted small">{signIn ? t('Usually a minute or two. Then the sign-in starts by itself: your browser opens for it.') : t('Usually a minute or two; this moves on by itself when it\'s done.')}{showLink && <> <button type="button" className="link-btn" onClick={show}>{t('Show the terminal')}</button></>}</span>}
      {state?.openId && tail.length > 0 && <pre className="inst-log" aria-live="polite">{tail.join('\n')}</pre>}
      {state?.error && <span className="error-text">{state.error}</span>}
    </span>
  )
}

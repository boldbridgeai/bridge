import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import { DeviceCode, openSettings } from './SignIn.jsx'
import { Failure } from './ReportThis.jsx'
import { LiveShell } from '../lazy.jsx'
import { api, onThisComputer, usePoll } from '../api.js'
import { useAgents, isReady, loadAgents, startSetup, cancelSetup, maker } from '../agentSetup.js'
import { t } from '../i18n/index.js'
import './addAccount.css'
import './agentSetup.css'

// Setting an agent up, the same everywhere it's done (setup's first page, Settings › Agents & Models ›
// Agents, the model picker): one row an agent, one Set up button, no terminal on screen.
//   AgentSetup      one agent, from nothing to Ready: Node.js first when it needs it, its installer,
//                   then its sign-in. The server does it (server/agentsetup.js), so it goes on
//                   whatever you open or close meanwhile
//   AgentSetupList  several, with Set up all; one sign-in's steps open at a time
//   SignInSteps     a sign-in: open its page, paste the code if the page shows one, done

const LABEL = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini CLI', agy: 'Antigravity CLI', copilot: 'GitHub Copilot CLI', cursor: 'Cursor CLI', opencode: 'OpenCode' }
// What you sign in with, said before you press Set up.
const withWhat = (kind) => ({ claude: t('With a Claude plan'), grok: t('With an xAI account'), codex: t('With a ChatGPT plan'), gemini: t('With a Google account'), agy: t('With a Google account'), copilot: t('With a GitHub Copilot plan'), cursor: t('With a Cursor account'), amp: t('With an Amp account') })[kind] || null
const signInAt = (kind, label) => ({ claude: t('Sign in at claude.ai'), codex: t('Sign in with ChatGPT'), gemini: t('Sign in with Google'), agy: t('Sign in with Google'), copilot: t('Sign in with GitHub'), grok: t('Sign in with xAI') })[kind] || t('Sign in to {name}', { name: label })
// What setting it up does to a program of yours with the same name (server/agents.js besides).
const besides = (b) => (!b ? null : b === 'kept' ? t('It goes beside the grok you have, which stays as it is.') : b === 'after' ? t('The grok you have stays. Typing grok in a terminal then starts this one.')
  : t('Its installer would replace {path}, which isn\'t xAI\'s, so Bridge AI doesn\'t run it. Move or remove that one yourself, then set this up here.', { path: b.path }))
// The ones whose sign-in Bridge AI can read as it goes (server/firstrun.js): the others' terminal is
// shown when they've said nothing it knows after a while.
const READ = new Set(['claude', 'codex', 'gemini', 'agy', 'copilot', 'cursor', 'amp'])
const OWN_LOGIN = new Set(['claude', 'codex'])
const QUIET_MS = 20_000
const stopLogin = (paneId) => api(`/signins/${encodeURIComponent(paneId)}/stop`, { method: 'POST' }).catch(() => {})

// a's plan in words, once signed in.
const planWords = (a) => (!a.plan ? t('Signed in') : /key/i.test(a.plan) ? t('Signed in with an API key') : / /.test(a.plan) ? t('Signed in · {plan}', { plan: a.plan }) : t('Signed in · {plan} plan', { plan: a.plan }))

const Step = ({ n, state, children }) => (
  <li className={`as-step ${state ? `s-${state}` : ''}`} aria-current={state === 'now' ? 'step' : undefined}>
    <span className="aa-num" aria-hidden="true">{state === 'did' ? <Icon name="check" size={11} /> : n}</span>
    <div>{children}</div>
  </li>
)

// The agent's own terminal, in place: when you ask for it, or it asks something only it can.
const Term = ({ paneId }) => <div className="as-term"><LiveShell key={paneId} paneId={paneId} /></div>

// A sign-in, step by step. The agent's own login runs in a terminal tab of its own as it always has;
// this follows it (GET /api/signins/:pane) and shows the terminal only when you ask, or when it asks
// something these steps can't answer.
//   kind, label   the agent
//   account       { id, kind, label }: an account added beside its usual login; none: that login
//   auto          start now, rather than at Open sign-in page (you've pressed Sign in already)
//   before        what's done already, said as the first step ('Installed', 'Named Personal')
//   closeOnLeave  its login stops when this goes away unfinished (an added account's does)
//   onDone({ plan }), onCancel (a Cancel, when given), onKey: With an API key (Settings › Model Providers;
//                 null: not offered)
export function SignInSteps({ kind, label = LABEL[kind] || kind, account = null, auto = false, before = null, closeOnLeave = !!account, onDone, onCancel, onKey = () => openSettings('providers') }) {
  const [sess, setSess] = useState(undefined) // undefined: looking for one under way; { paneId, device }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null) // an Error, from starting it
  const [others, setOthers] = useState(false)
  const [shown, setShown] = useState(false) // the terminal
  const going = useRef(false), live = useRef(null), finished = useRef(false), at = useRef(0), gone = useRef(false)
  const closes = useRef(closeOnLeave)
  closes.current = closeOnLeave
  live.current = sess?.paneId || null
  const away = !onThisComputer() // a phone, or another computer's Bridge AI: the browser that opens is that computer's
  const finish = useCallback((r) => { if (finished.current) return; finished.current = true; loadAgents({ fresh: true }).catch(() => {}); onDone?.(r) }, [onDone])

  const go = useCallback(async ({ device = false, console: billed = false } = {}) => {
    if (going.current) return
    going.current = true; finished.current = false
    setBusy(true); setError(null); setOthers(false); setShown(false)
    const own = OWN_LOGIN.has(kind)
    try {
      if (!own && live.current) await stopLogin(live.current)
      const r = await api(own ? `/accounts/${encodeURIComponent(account?.id || `${kind}-default`)}/login` : `/signin/${encodeURIComponent(kind)}`, { method: 'POST', body: { ...(device && { device }), ...(billed && { console: true }) } })
      at.current = Date.now()
      // (Cancelled, or left, while it was opening.)
      if (!r.renewed && (finished.current || (gone.current && closes.current))) { stopLogin(r.paneId); return }
      if (r.renewed) finish({ plan: null, renewed: true })
      else setSess({ paneId: r.paneId, device })
    } catch (e) { setError(e) } finally { going.current = false; setBusy(false) }
  }, [kind, account?.id, finish])

  // (One already under way is carried on: this page reloaded, or it was started on another device.)
  useEffect(() => {
    let dead = false
    const mine = (x) => x.kind === kind && (account ? x.account === account.id : !x.account || x.account === `${kind}-default`)
    api('/signins').then((r) => r.signins.filter(mine).at(-1) || null, () => null).then((x) => {
      if (dead) return
      if (x) { at.current = x.at; setSess({ paneId: x.paneId, device: x.device }) } else { setSess(null); if (auto) go({ device: away && kind === 'codex' }) }
    })
    return () => { dead = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { gone.current = false; return () => { gone.current = true; if (closes.current && live.current && !finished.current) stopLogin(live.current) } }, [])

  const { data: s, error: lost } = usePoll(sess?.paneId ? `/signins/${encodeURIComponent(sess.paneId)}` : null, 1500)
  useEffect(() => { if (s?.done) finish({ plan: s.plan || null }) }, [s?.done]) // eslint-disable-line react-hooks/exhaustive-deps
  // Its terminal by itself: it's asked something twice running (a screen half drawn can look like a
  // question), or one Bridge AI can't read has said nothing for a while.
  const asked = useRef(0)
  const [stuck, setStuck] = useState(null) // 'asks' | 'quiet'
  useEffect(() => { asked.current = 0; setStuck(null) }, [sess?.paneId])
  useEffect(() => {
    if (!s?.open || s.ended || s.done) return
    asked.current = s.asks ? asked.current + 1 : 0
    if (asked.current > 1) setStuck('asks')
    else if (!READ.has(kind) && !s.pageUrl && !s.device && Date.now() - at.current > QUIET_MS) setStuck((x) => x || 'quiet')
  }, [s, kind])

  const cancel = onCancel && (async () => {
    const pane = live.current
    finished.current = true
    if (pane) await stopLogin(pane)
    onCancel()
  })
  const n = before ? 2 : 1
  const device = !!(sess?.device || s?.device)
  const over = !sess ? null : lost && !s ? lost : s && !s.open && !s.done ? t('The sign-in was closed before you signed in.')
    : s?.ended && !s.done ? (s.problem ? t('The sign-in ended before you signed in: {why}', { why: s.problem }) : t('The sign-in ended before you signed in.')) : null
  const started = !!sess && !over
  const page = s?.codeUrl || s?.pageUrl || null
  const signIn = signInAt(kind, label)
  // Claude Code's page can show a code to paste; the others come back by themselves.
  const pastes = kind === 'claude' && !device
  const term = started && (shown || stuck)

  let step
  if (error || over) {
    step = <>
      <span>{signIn}</span>
      <p className="as-problem" role="alert"><Icon name="alert" size={13} /><span>{error ? <Failure error={error} /> : over}</span></p>
      <button type="button" className="btn small" disabled={busy} onClick={() => go({ device: !!sess?.device })}><Icon name="refresh" size={12} /> {t('Try again')}</button>
    </>
  } else if (!sess) {
    step = <>
      <span>{signIn}</span>
      <button type="button" className="btn small primary" disabled={busy || sess === undefined} onClick={() => go({ device: away && kind === 'codex' })}>{busy ? <><Icon name="refresh" size={12} className="spin" /> {t('Opening…')}</> : <><Icon name="external" size={12} /> {away ? t('Sign in') : t('Open sign-in page')}</>}</button>
    </>
  } else if (device) {
    step = <>
      <span>{signIn}</span>
      {s?.device ? <><p className="as-hint">{t('Sign in on that page, then enter this code there.')}</p><DeviceCode url={s.device.url} code={s.device.code} /></>
        : <p className="as-wait"><span className="aa-spin" aria-hidden="true" />{t('Getting a one-time code…')}</p>}
    </>
  } else {
    // At this computer the agent opened its page itself; elsewhere, Claude Code's own link does.
    const link = away && kind === 'claude'
    step = <>
      <span>{signIn}</span>
      {link ? (page ? <a className="btn small primary" href={page} target="_blank" rel="noreferrer"><Icon name="external" size={12} /> {t('Open sign-in page')}</a> : <p className="as-wait"><span className="aa-spin" aria-hidden="true" />{t('Getting the sign-in page…')}</p>)
        : stuck === 'asks' && !page ? null : <p className="as-wait"><span className="aa-spin" aria-hidden="true" /><span>{away ? t('The browser on your computer opened. Sign in there.') : t('Your browser opened. Sign in there, and this moves on by itself.')}{page && !away && <> <a className="link-btn" href={page} target="_blank" rel="noreferrer">{t('Open it again')}</a></>}</span></p>}
    </>
  }

  const ways = [
    kind === 'codex' && !device && { id: 'device', label: t('With a one-time code'), why: t('For when the browser can\'t come back to this computer.'), go: () => go({ device: true }) },
    kind === 'copilot' && !device && { id: 'device', label: t('With a one-time code'), why: t('For when the browser can\'t come back to this computer.'), go: () => go({ device: true }) },
    kind === 'claude' && { id: 'console', label: t('With an Anthropic Console account'), why: t('Billed by use, not by a plan.'), go: () => go({ console: true }) },
    device && { id: 'browser', label: t('In the browser'), go: () => go() },
    // (Instead of the sign-in: one under way stops.)
    !account && onKey && { id: 'key', label: t('With an API key'), why: t('Billed by use, by the provider.'), go: () => { cancel?.(); onKey() } },
  ].filter(Boolean)

  return (
    <div className="as-signin" data-signin={kind}>
      <ol className="as-steps">
        {before && <Step n={1} state="did">{before}</Step>}
        <Step n={n} state="now">{step}</Step>
        {pastes && <Step n={n + 1} state={started && s?.asksCode ? 'soon' : ''}>
          <span>{t('Paste the code, if the page shows one')}</span>
          {started && s?.asksCode && <PasteCode paneId={sess.paneId} />}
        </Step>}
      </ol>
      {term && <>
        {stuck && <p className="as-hint" role="status">{stuck === 'asks' ? t('{name} asks something only its own terminal can answer. Answer it here.', { name: label }) : t('Follow what {name} says here to sign in.', { name: label })}</p>}
        <Term paneId={sess.paneId} />
      </>}
      {others && <ul className="as-ways">{ways.map((w) => <li key={w.id}><button type="button" className="link-btn" onClick={w.go}>{w.label}</button>{w.why && <span>{w.why}</span>}</li>)}</ul>}
      <p className="as-links">
        {ways.length > 0 && !others && <button type="button" className="as-link" onClick={() => setOthers(true)}>{t('Other ways to sign in')}</button>}
        {started && !stuck && <button type="button" className="as-link" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? t('Hide the terminal') : t('Show the terminal')}</button>}
        {cancel && <button type="button" className="as-link" onClick={cancel}>{t('Cancel')}</button>}
      </p>
    </div>
  )
}

// Claude Code's code: the server types it at its prompt, while it still asks for one (/api/signins/:pane/code).
function PasteCode({ paneId }) {
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [err, setErr] = useState(null)
  const submit = async (e) => {
    e.preventDefault()
    if (!code.trim()) return
    setErr(null); setSent(true)
    try {
      await api(`/signins/${encodeURIComponent(paneId)}/code`, { method: 'POST', body: { code } })
      setCode('')
    } catch (x) { setErr(x); setSent(false) }
  }
  return (
    <form className="signin-code-row" onSubmit={submit}>
      <input value={code} onChange={(e) => { setCode(e.target.value); setSent(false) }} placeholder={t('Paste the code')} aria-label={t('Sign-in code')} autoComplete="off" spellCheck={false} />
      <button type="submit" className="btn small" disabled={!code.trim()}>{t('Sign in')}</button>
      {sent && !err && <span className="as-hint" role="status">{t('Checking the code…')}</span>}
      {err && <span className="error-text small"><Failure error={err} /></span>}
    </form>
  )
}

// One agent's row. kind; onReady() once it's installed and signed in (at once, when it is already).
// folded: its sign-in waits behind a Sign in button (another's steps are open); onOpen(kind): this
// one's asked for. children: what else its row offers (Settings: New chat); below: what's under it
// (Settings: what it starts with). anchor: Settings' id for it (search.js), for ⌘K and links.
export default function AgentSetup({ kind, onReady, folded = false, onOpen, anchor = false, below = null, onKey, children = null }) {
  const { byKind, agents, error, load } = useAgents()
  const a = byKind(kind)
  const [asked, setAsked] = useState(false) // Sign in, pressed here
  const [shown, setShown] = useState(false) // the installer's terminal
  const [err, setErr] = useState(null)
  const [pressed, setPressed] = useState(false)
  const ready = isReady(a) && !a?.signing
  useEffect(() => { if (ready) { setAsked(false); onReady?.() } }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps
  const label = a?.label || LABEL[kind] || kind
  const job = a?.job
  const act = async (f) => { setErr(null); setPressed(true); try { await f() } catch (e) { setErr(e) } setPressed(false) }
  const setUp = () => { setShown(false); onOpen?.(kind); act(() => startSetup([kind])) }
  const cancel = () => { setShown(false); setAsked(false); act(() => cancelSetup(kind)) }
  const signIn = () => { onOpen?.(kind); setAsked(true) }

  const waiting = !!a?.installed && !job?.error && (job?.step === 'signin' || a.signing || (asked && !ready))
  const installing = !!job && !job.error && job.step !== 'signin'
  const steps = waiting && !folded
  const small = !a ? (agents ? t('Not available on this computer.') : error ? null : t('Looking…'))
    : installing ? (job.step === 'node' ? (job.percent ? t('Installing Node.js, which it needs · {n}%', { n: job.percent }) : t('Installing Node.js, which it needs')) : job.queued ? t('Waiting for the other install') : t('Installing · usually a minute or two'))
      : job?.error ? null
        : ready ? (a.signedIn ? planWords(a) : t('Installed'))
          : a.installed ? (waiting ? withWhat(kind) : null) || t('Not signed in')
            : a.canInstall || a.besides ? maker(a.madeBy) || withWhat(kind) || t('Not installed') : t('Bridge AI can\'t install it on this computer. Its own website says how.')
  // (Said however it is: one that isn't who you'd think, and what Set up leaves alone.)
  const also = !a ? null : a.madeBy?.not ? maker(a.madeBy) : a.installed || installing ? null : besides(a.besides)
  return (
    <div className="as-row" data-setting={anchor ? `agent-${kind}` : undefined} data-agent={kind} data-state={!a ? 'looking' : ready ? 'ready' : job?.error ? 'failed' : installing ? job.step : waiting ? 'signin' : a.installed ? 'signedout' : 'none'}>
      <div className="as-head">
        <AgentMark kind={kind} label={label} size={30} />
        <span className="as-name"><b title={label}>{label}</b>{small && <small role={installing ? 'status' : undefined}>{small}</small>}{also && also !== small && <small className="as-also">{also}</small>}</span>
        <span className="as-acts">
          {children}
          {ready && <span className="as-ready"><Icon name="check" size={13} /> {t('Ready')}</span>}
          {installing && <><span className="aa-spin" aria-hidden="true" />{(job.step !== 'install' || !job.paneId) && <button type="button" className="as-link" onClick={cancel}>{t('Cancel')}</button>}</>}
          {a && !job && !waiting && !ready && (a.installed
            ? <button type="button" className="btn small" onClick={signIn}>{t('Sign in')}</button>
            : a.canInstall && <button type="button" className="btn small" disabled={pressed} onClick={setUp}>{t('Set up')}</button>)}
          {waiting && folded && <button type="button" className="btn small" onClick={() => onOpen?.(kind)}>{t('Sign in')}</button>}
          {!a && error && <button type="button" className="btn small" onClick={() => load({ fresh: true })}>{t('Try again')}</button>}
        </span>
      </div>
      {installing && job.step === 'install' && job.paneId && <div className="as-more">
        {shown && <Term paneId={job.paneId} />}
        <p className="as-links"><button type="button" className="as-link" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? t('Hide the terminal') : t('Show the terminal')}</button><button type="button" className="as-link" onClick={cancel}>{t('Cancel')}</button></p>
      </div>}
      {(job?.error || err || (!a && error)) && <div className="as-more">
        <p className="as-problem" role="alert"><Icon name="alert" size={13} /><span><Failure error={job?.error || err || error} cause={job?.cause || null} /></span></p>
        {job?.error && shown && job.paneId && <Term paneId={job.paneId} />}
        {job?.error && <p className="as-links"><button type="button" className="btn small" disabled={pressed} onClick={setUp}><Icon name="refresh" size={12} /> {t('Try again')}</button>
          {job.paneId && <button type="button" className="as-link" aria-expanded={shown} onClick={() => setShown(!shown)}>{shown ? t('Hide the terminal') : t('Show the terminal')}</button>}
          <button type="button" className="as-link" onClick={cancel}>{t('Cancel')}</button></p>}
      </div>}
      {steps && <div className="as-more"><SignInSteps kind={kind} label={label} auto={asked} before={job ? t('Installed') : null} onDone={() => { setAsked(false); load({ fresh: true }) }} onCancel={cancel} onKey={onKey} /></div>}
      {below}
    </div>
  )
}

// Several rows (kinds, in order), one sign-in's steps open at a time: the one you opened, else the
// first that waits for you. all: Set up all, where two or more aren't set up. extra(agent),
// below(agent): what a row offers besides, and what's under it.
export function AgentSetupList({ kinds, all = true, anchor = false, extra, below, onKey }) {
  const { byKind } = useAgents()
  const [open, setOpen] = useState(null)
  const [err, setErr] = useState(null)
  const rows = kinds.map(byKind).filter(Boolean)
  const waits = rows.filter((a) => a.installed && !a.job?.error && (a.job?.step === 'signin' || a.signing))
  const now = open && (waits.some((a) => a.kind === open) || byKind(open)?.signedIn === false) ? open : (waits.find((a) => a.signing) || waits[0])?.kind || null
  const todo = rows.filter((a) => !isReady(a) && !a.job && !a.signing && (a.installed || a.canInstall))
  const setUpAll = () => { setErr(null); startSetup(todo.map((a) => a.kind)).catch(setErr) }
  return (
    <div className="as-list">
      {kinds.map((kind) => {
        const a = byKind(kind)
        return <AgentSetup key={kind} kind={kind} anchor={anchor} folded={!!now && now !== kind} onOpen={setOpen} onKey={onKey} below={a && below?.(a)}>{a && extra?.(a)}</AgentSetup>
      })}
      {all && todo.length > 1 && <p className="as-all"><button type="button" className="btn small" onClick={setUpAll}>{t('Set up all')}</button></p>}
      {err && <p className="as-problem" role="alert"><Icon name="alert" size={13} /><span><Failure error={err} /></span></p>}
    </div>
  )
}

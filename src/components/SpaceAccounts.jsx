import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { AcctDot, nameOf } from './AccountMenu.jsx'
import { addAccount } from '../addaccount.js'
import { Dialog } from './meetings/tools.jsx'
import SignInButton from './SignIn.jsx'
import { carryDraft } from './Composer.jsx'
import { ownTitle } from '../agentTitle.js'
import { api, usePoll } from '../api.js'
import { t, tn, tx } from '../i18n/index.js'
import './spaceAccounts.css'

// A space's own account for each agent with several (server/spaceaccounts.js): Work in one space,
// Personal in another. Chosen in one dialog, opened from the space's menu, its account's name under
// it, New Agent, and the phone's Agents. Bridge AI starts what's new there on it; what's running
// keeps the account it has until you restart it, offered here.
export const spaceAccounts = (workspaceId, kind = null) => window.dispatchEvent(new CustomEvent('bridge-space-accounts', { detail: { workspaceId, kind } }))
const AGENTS = { claude: 'Claude Code', codex: 'Codex' }
const agentName = (k) => AGENTS[k] || k
const idOf = (a) => a.accountId || `${a.kind}-default`

// A space's menu: one line for each agent with more than one account ("Claude Code: Work"), or one
// to add the second.
export function spaceAccountItems(space, groups, open = spaceAccounts) {
  const many = (groups || []).filter((g) => g.accounts.length > 1 || space.accounts?.[g.kind])
  if (!many.length) return (groups || []).length ? [{ icon: 'users', label: t('Accounts…'), run: () => open(space.id) }] : []
  return many.map((g) => ({ icon: 'users', label: t('{agent}: {account}', { agent: agentName(g.kind), account: space.accounts?.[g.kind]?.label || t('your default') }), run: () => open(space.id, g.kind) }))
}

// The account under a space's name: its color and name, quietly, or what's wrong with it. Nothing
// where none is set.
export function SpaceAccountTag({ space, className = '' }) {
  const own = Object.entries(space.accounts || {})
  if (!own.length) return null
  const bad = own.find(([, x]) => x.problem) || own.find(([, x]) => x.signedOut)
  const names = [...new Map(own.map(([, x]) => [x.label, x])).values()]
  const full = own.map(([k, x]) => `${agentName(k)}: ${x.label}`).join('\n')
  const said = !bad ? names.map((x) => x.label).join(', ')
    : bad[1].why === 'removed' ? t('{name} was removed', { name: bad[1].label }) : bad[1].problem ? t('Choose an account') : t('{name} is signed out', { name: bad[1].label })
  return (
    <button type="button" className={`ws-acct ${bad ? 'bad' : ''} ${className}`} onClick={(e) => { e.stopPropagation(); spaceAccounts(space.id, bad?.[0]) }} title={bad?.[1].problem || full} aria-label={bad ? said : t('Accounts for {name}: {accounts}', { name: space.label, accounts: said })}>
      {bad ? <Icon name="alert" size={11} /> : names.map((x) => <AcctDot key={x.id} a={x} />)}
      <span>{said}</span>
    </button>
  )
}

export function SpaceAccounts({ workspaceId, kind: first, fleet, onClose }) {
  const { data: quota, error: failed } = usePoll('/quota', 5 * 60 * 1000)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const space = (fleet?.workspaces || []).find((w) => w.id === workspaceId)
  const save = async (kind, account) => {
    setBusy(`${kind}:${account || ''}`); setErr(null)
    try { await api(`/workspaces/${encodeURIComponent(workspaceId)}/account`, { method: 'POST', body: { kind, account } }) } catch (e) { setErr(e.message) } finally { setBusy(null) }
  }
  // Escape closes this, not New Agent under it; and not this while Add Account is over it.
  useEffect(() => {
    const k = (e) => { if (e.key !== 'Escape' || document.querySelector('.aa-backdrop')) return; e.preventDefault(); e.stopPropagation(); onClose() }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [onClose])
  // One added from here is for this space, once it's signed in.
  const [adding, setAdding] = useState(null)
  useEffect(() => {
    if (!adding) return undefined
    const on = (e) => { const d = e.detail; if (d?.ready && d.kind === adding && d.id) { setAdding(null); save(d.kind, d.id) } }
    window.addEventListener('bridge-accounts-changed', on)
    return () => window.removeEventListener('bridge-accounts-changed', on)
  }, [adding]) // eslint-disable-line react-hooks/exhaustive-deps
  const restart = async (a, id) => {
    setBusy(a.paneId); setErr(null)
    try {
      const r = await api(`/agents/${encodeURIComponent(a.paneId)}/continue`, { method: 'POST', body: { account: id } })
      carryDraft(a.paneId, r.paneId) // (its tab follows it by itself: fleet.replaced)
    } catch (e) { setErr(e.message) } finally { setBusy(null) }
  }
  const groups = [...(quota?.accounts || [])].sort((x, y) => (y.kind === first) - (x.kind === first))
  return (
    <Dialog title={space ? t('Accounts for {name}', { name: space.label }) : t('Accounts')} onClose={onClose}>
      <div className="spa-body">
        {!space ? <p className="muted">{t('That space was closed.')}</p> : <>
          <p className="muted small">{t('New agents and terminals in this space start on the account you choose here, and stay on it.')} {t('Meeting notes and summaries aren\'t part of a space: they use your default account.')}</p>
          {!quota && <p className="muted small">{failed || t('Loading your accounts…')}</p>}
          {groups.map((g) => {
            const own = space.accounts?.[g.kind] || null
            const usual = g.accounts.find((x) => x.id === g.setting)
            const others = own && !own.problem ? (fleet?.agents || []).filter((a) => a.workspaceId === workspaceId && a.kind === g.kind && !a.cloud && !a.local && idOf(a) !== own.id) : []
            if (g.accounts.length < 2 && !own) return (
              <section key={g.kind} className="spa-kind">
                <h4>{agentName(g.kind)}</h4>
                <p className="muted small">{t('One account so far. Add another to choose between them.')}</p>
                <button type="button" className="ghost-btn strong" onClick={() => { setAdding(g.kind); addAccount(g.kind) }}><Icon name="users" size={12} /> {t('Add Account…')}</button>
              </section>
            )
            return (
              <section key={g.kind} className="spa-kind">
                <h4 id={`spa-${g.kind}`}>{agentName(g.kind)}</h4>
                {own?.problem && <p className="spa-bad" role="alert"><Icon name="alert" size={13} /> <span>{own.problem}</span></p>}
                <div role="radiogroup" aria-labelledby={`spa-${g.kind}`} className="spa-list">
                  <label className={`spa-row ${own ? '' : 'on'}`}>
                    <input type="radio" name={`spa-${g.kind}`} checked={!own} disabled={!!busy} onChange={() => save(g.kind, null)} />
                    <span className="spa-name">{t('Your default')} <span className="muted">{g.setting === 'auto' ? t('Auto') : nameOf(usual)}</span></span>
                  </label>
                  {g.accounts.map((x) => (
                    <label key={x.id} className={`spa-row ${own?.id === x.id ? 'on' : ''}`}>
                      <input type="radio" name={`spa-${g.kind}`} checked={own?.id === x.id && !own.problem} disabled={!!busy} onChange={() => save(g.kind, x.id)} />
                      <AcctDot a={x} /><span className="spa-name" title={nameOf(x)}>{nameOf(x)}</span>{x.plan && <span className="plan-tag">{x.plan}</span>}
                    </label>
                  ))}
                </div>
                {own?.signedOut && !own.problem && <p className="spa-bad"><Icon name="alert" size={13} /> <span>{t('{name} is signed out.', { name: own.label })}</span> <button type="button" className="btn small" onClick={() => addAccount(g.kind, { id: own.id, kind: g.kind, label: own.label })}>{t('Sign In')}</button></p>}
                {others.length > 0 && (
                  <div className="spa-others">
                    <p className="small">{t('Already running here on another account. Each stays on it until you restart it.')}</p>
                    {others.map((a) => (
                      <div key={a.paneId} className="spa-agent">
                        <span className="spa-name">{ownTitle(a) || a.tab || a.workspace} <span className="muted">{a.offSpace?.label || a.account}</span></span>
                        {a.status === 'working' ? <span className="muted small">{t('Working. Restart it when it\'s done.')}</span>
                          : !a.sessionId ? <span className="muted small">{t('No conversation yet.')}</span>
                            : <button type="button" className="btn small" disabled={!!busy} title={t('It starts again with the same conversation')} onClick={() => restart(a, own.id)}>{busy === a.paneId ? t('Restarting…') : t('Restart on {name}', { name: own.label })}</button>}
                      </div>
                    ))}
                  </div>
                )}
                <button type="button" className="ghost-btn strong" onClick={() => { setAdding(g.kind); addAccount(g.kind) }}><Icon name="users" size={12} /> {t('Add Account…')}</button>
              </section>
            )
          })}
          {groups.length > 0 && <p className="muted small">{t('Terminals already open keep the account they started with.')}</p>}
          {err && <p className="error-text small" role="alert">{err}</p>}
        </>}
      </div>
      <footer className="modal-foot"><button type="button" className="btn primary" onClick={onClose}>{t('Done')}</button></footer>
    </Dialog>
  )
}

// ---------- A sign-in that ended (server/signins.js) ----------
// out: its own check says it's signed out, and what you send waits. Else only the agent said to sign in,
// which may be over by now: a message goes in as the next try.
// own: an agent with one sign-in for all of it (Antigravity CLI), done in its own login.
const saysOut = (kind, s) => s.own ? t('{agent} is signed out', { agent: s.label }) : t(s.out ? tx('{agent} is signed out of {name}') : tx('{agent} says to sign in to {name} again'), { agent: agentName(kind), name: s.label })
export const signInTo = (kind, s) => addAccount(kind, { id: s.account, kind, label: s.label, back: true })
// Once for each account, whichever of its agents said so: in the sidebar, and over the phone's agents.
export function SignedOutNotes({ agents }) {
  const out = [...new Map((agents || []).filter((a) => a.signIn && !a.helper?.list).map((a) => [a.signIn.account, a])).values()]
  return out.map((a) => (
    <div key={a.signIn.account} className="signed-out-note" role="status">
      <Icon name="alert" size={13} />
      <span title={saysOut(a.kind, a.signIn)}>{saysOut(a.kind, a.signIn)}</span>
      {a.signIn.own ? <SignInButton kind={a.kind} label={t('Sign In')} /> : <button type="button" className="btn small primary" onClick={() => signInTo(a.kind, a.signIn)}>{t('Sign In')}</button>}
    </div>
  ))
}
// In Chat: signed out, with the way back, or back again with a way to carry on.
export function SignInCard({ agent, held = 0, onContinue }) {
  const s = agent.signIn
  if (!s && !agent.signInBack) return null
  if (!s) {
    if (held || !onContinue) return null
    return <div className="chat-limit chat-signin" role="status"><div className="cl-head"><Icon name="check" size={14} /><b>{t('Signed in again')}</b><button type="button" className="btn small primary" onClick={onContinue}><Icon name="play" size={11} /> {t('Continue')}</button></div></div>
  }
  return (
    <div className="chat-limit chat-signin" role="status">
      <div className="cl-head"><Icon name="alert" size={14} /><b>{saysOut(agent.kind, s)}</b>
        {s.own ? <SignInButton kind={agent.kind} label={t('Sign In')} /> : <button type="button" className="btn small primary" onClick={() => signInTo(agent.kind, s)}><Icon name="users" size={12} /> {t('Sign In')}</button>}</div>
      <p>{s.own ? t('Sign in, then send your message again.') : !s.out ? t('It may have passed: send a message to try again. If it says so again, sign in.') : s.others > 0 ? tn('One sign-in covers this agent and {n} more. What you send now goes in after it.', { n: s.others }) : t('This conversation carries on after it. What you send now goes in then.')}</p>
    </div>
  )
}

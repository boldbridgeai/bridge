import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import CopyButton from '../CopyButton.jsx'
import { api } from '../../api.js'
import { platName } from '../settings/Bots.jsx'
import { ConnectionCard, UseForAll } from './ConnectionCard.jsx'
import { BotReach } from './Connections.jsx'
import { refreshBots } from './bots.js'
import { guessSaid } from './access.js'
import { t } from '../../i18n/index.js'

// The end of setting a bot up, in its chat (BotChat.jsx): connecting where it answers, in the fewest
// steps there can be, then the bot live in a channel. It's reached through the platform's shared
// connection (one app there for all your bots, made at Create when there wasn't one: server
// index.js), so a connection that's set up already is simply reused, every step ticked, and the chat
// goes straight to the last one. Otherwise, on Slack:
//   1. Create its Slack app: one click, Slack's page opening with the manifest filled in (its name,
//      scopes, events, Socket Mode); you pick the workspace and Create.
//   2. Paste its tokens: one secure field for both, each recognised by how it starts (xapp-, xoxb-),
//      never shown back, never sent to AI Assist; once both are in they're checked with Slack and
//      kept on this computer, as Connections' fields keep them.
//   3. You in Slack: one click where it can tell it's you (someone there with your name), else a code
//      you send it in a direct message.
//   4. Invite it to a channel: /invite @app there, copied with a click.
//   5. Live: "Live in #channel", with a test message it can send there (POST /bots/:id/hello: its
//      own words, never yours, only in a channel it's in).
// Discord: its app made in the Developer Portal, its token pasted in the same kind of field, Add to
// Server, you there, then live. Microsoft Teams needs an Azure Bot and a tunnel of yours, so its
// connection's own card, with those steps, is shown instead, and then the last step.
// Never only the steps to make a second app for what one already does: where another bot's own app
// there is connected, using that one for all your bots comes first (one step), the steps folded; a
// bot on an app of its own never set up is offered the move onto the shared one that works; and one
// on no connection there (made before connections) gets its line about that (BotReach). A bot on
// the shared one may still be given its own (an identity of its own), asked first.
// d: the bot as its page has it; platform: where it was made to answer; reload: its page looked at
// again.

const SLACK_CREATE = (m) => `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(m || {}))}`
const DISCORD_PORTAL = 'https://discord.com/developers/applications'
const appName = (c) => (c.platform === 'teams' ? c.name : `@${c.name}`)

// A Discord bot token's shape (server/discordbot.js DISCORD_TOKEN), and another service's, which is
// never sent to Discord.
const DISCORD_TOKEN = /^[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{10,}$/
const NOT_DISCORD = /^(xox[a-z]?-|xapp-|sk-)/i

// Each Slack token in what was pasted: the app-level one (xapp-) and the bot one (xoxb-), whether
// pasted one at a time or both at once (a password field drops the line between them, so each is
// cut where the next begins).
export function tokensIn(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  const out = {}
  const at = [...s.matchAll(/xapp-|xoxb-/g)].map((m) => m.index)
  at.forEach((i, n) => {
    const tok = s.slice(i, n + 1 < at.length ? at[n + 1] : undefined).trim().split(' ')[0]
    if (tok.startsWith('xapp-') && tok.length > 5) out.app = tok
    if (tok.startsWith('xoxb-') && tok.length > 5) out.bot = tok
  })
  return out
}

// One step: its number (a tick once done), its title, and what to do while it isn't done.
function Step({ n, title, done, now, children, k }) {
  return (
    <li className={`cf-step${done ? ' done' : ''}${now ? ' now' : ''}`} data-step={k}>
      <span className="cf-tick" aria-hidden="true">{done ? <Icon name="check" size={11} /> : n}</span>
      <div className="cf-body">
        <b className="small">{title}{done && <span className="sb-sr"> ({t('done')})</span>}</b>
        {!done && now && children}
      </div>
    </li>
  )
}

// The secure field: what's pasted is taken at once (the field emptied), never shown back, and sent
// only to this computer's server, which checks it with the platform before keeping it.
function SecretField({ platform, busy, error, onTokens }) {
  const [v, setV] = useState('')
  const [got, setGot] = useState({})
  const [wrong, setWrong] = useState(false)
  const take = (text) => {
    if (!String(text || '').trim()) return
    if (platform !== 'slack') {
      const tok = String(text).trim().replace(/^Bot\s+/i, '')
      setV('')
      if (NOT_DISCORD.test(tok) || !DISCORD_TOKEN.test(tok)) { setWrong(NOT_DISCORD.test(tok) ? 'other' : 'shape'); return }
      setWrong(false)
      onTokens({ token: tok })
      return
    }
    const found = tokensIn(text)
    setV('')
    if (!found.app && !found.bot) { setWrong(true); return }
    setWrong(false)
    const next = { ...got, ...found }
    setGot(next)
    if (next.app && next.bot) { onTokens({ appToken: next.app, botToken: next.bot }); setGot({}) }
  }
  useEffect(() => { if (error) setGot({}) }, [error])
  const label = platform === 'slack' ? t('Paste its tokens here') : t('Paste its bot token here')
  return (
    <form className="cf-secret" autoComplete="off" onSubmit={(e) => { e.preventDefault(); take(v) }} data-setting="bots-chat-secret">
      <label className="sb-field">
        <span className="cf-secret-label"><Icon name="lock" size={11} /> {label}</span>
        <span className="sb-add">
          <input className="st-input mono" type="password" value={v} disabled={busy} onChange={(e) => setV(e.target.value)}
            onPaste={(e) => { const x = e.clipboardData?.getData('text'); if (x) { e.preventDefault(); take(x) } }}
            placeholder={platform === 'slack' ? 'xapp-…  xoxb-…' : t('From Bot › Reset Token')} autoComplete="new-password" spellCheck={false} aria-label={label} />
          <button type="submit" className="btn small primary" disabled={busy || !v.trim()}>{busy ? t('Checking…') : platform === 'slack' ? t('Add') : t('Connect')}</button>
        </span>
      </label>
      {platform === 'slack' && (
        <p className="small cf-got" aria-live="polite">
          <span className={got.app ? 'cf-have' : 'muted'}>{got.app ? <Icon name="check" size={11} /> : null} {t('App-level token (xapp-)')}</span>
          <span className={got.bot ? 'cf-have' : 'muted'}>{got.bot ? <Icon name="check" size={11} /> : null} {t('Bot token (xoxb-)')}</span>
        </p>
      )}
      {wrong && <p className="error-text small" role="alert">{platform === 'slack' ? t('That isn\'t a Slack token: the app-level token starts with xapp-, the bot token with xoxb-.') : wrong === 'other' ? t('That\'s another service\'s token, not a Discord bot\'s: it wasn\'t sent. Copy it from your app › Bot › Reset Token.') : t('That doesn\'t look like a Discord bot token: copy it from your app › Bot › Reset Token.')}</p>}
      {busy && <p className="muted small" role="status">{t('Checking with {platform}…', { platform: platName(platform) })}</p>}
      {error && <p className="error-text small" role="alert">{error}</p>}
      <p className="muted small">{t('Kept on this computer, readable by you only. Never shown again, and never sent to AI Assist.')}</p>
    </form>
  )
}

// Its connection's name there, changed before its app is made (the name people mention).
function Rename({ c, reload }) {
  const [on, setOn] = useState(false)
  const [v, setV] = useState(c.name)
  const [error, setError] = useState(null)
  useEffect(() => { setV(c.name) }, [c.name])
  const save = async (e) => {
    e.preventDefault()
    setError(null)
    try { await api(`/connections/${c.id}`, { method: 'PATCH', body: { name: v.trim() } }); setOn(false); reload() } catch (err) { setError(err.message) }
  }
  if (!on) return <p className="small cf-name">{c.only ? t('It\'s called {name} there: one app for this bot and the bots you make after it.', { name: appName(c) }) : t('It\'s called {name} there: one app for all your bots.', { name: appName(c) })} <button type="button" className="link-btn small" onClick={() => setOn(true)}>{t('Rename')}</button></p>
  return (
    <form className="sb-add cf-name" onSubmit={save}>
      <input className="st-input" value={v} maxLength={35} onChange={(e) => setV(e.target.value)} aria-label={t('Its name there')} autoFocus />
      <button type="submit" className="btn small" disabled={!v.trim()}>{t('Save')}</button>
      <button type="button" className="ghost-btn" onClick={() => { setOn(false); setV(c.name) }}>{t('Cancel')}</button>
      {error && <p className="error-text small" role="alert">{error}</p>}
    </form>
  )
}

// You there, in a click where it can tell (someone there with your name), else a code you send it
// in a direct message, so it knows it's you (connhub.js: never anyone else's word for it).
function YouStep({ c, reload }) {
  const [code, setCode] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const app = appName(c)
  // (Waiting for the code: looked at again every few seconds until it has you.)
  useEffect(() => {
    if (!code || c.owner) return undefined
    const every = setInterval(() => { if (!document.hidden) reload() }, 3000)
    return () => clearInterval(every)
  }, [code, c.owner]) // eslint-disable-line react-hooks/exhaustive-deps
  const yes = async () => { setBusy(true); setError(null); try { await api(`/connections/${c.id}`, { method: 'PATCH', body: { owner: { id: c.ownerGuess.id, name: c.ownerGuess.name } } }); reload(); refreshBots() } catch (e) { setError(e.message) } setBusy(false) }
  const link = async () => { setBusy(true); setError(null); try { const r = await api(`/connections/${c.id}/link`, { method: 'POST' }); setCode(r.code || null) } catch (e) { setError(e.message) } setBusy(false) }
  return (
    <div className="cf-you" data-setting="bots-chat-you">
      {c.ownerGuess && !code
        ? (
          <div className="st-row">
            <span className="small">{guessSaid(c.ownerGuess)}</span>
            <button type="button" className="btn small primary" disabled={busy} onClick={yes}><Icon name="check" size={12} /> {t('Yes, that\'s me')}</button>
            <button type="button" className="link-btn small" disabled={busy} onClick={link}>{t('No: link me with a code')}</button>
          </div>
        )
        : !code && <div className="st-row"><button type="button" className="btn small primary" disabled={busy} onClick={link}><Icon name="link" size={12} /> {t('Link me')}</button><span className="muted small">{t('A code to send {app} in a direct message.', { app })}</span></div>}
      {code && (
        <div className="bh-code" role="status">
          <p className="small">{t('Send this code to {app} in a direct message:', { app })}</p>
          <div className="st-row"><code className="bh-code-text" data-setting="connection-link-code">{code}</code><CopyButton text={code} label={t('Copy the code')} className="btn small" size={12} /></div>
          <p className="muted small">{t('Waiting for it… this ticks itself once it has it.')}</p>
        </div>
      )}
      {error && <p className="error-text small" role="alert">{error}</p>}
    </div>
  )
}

// Folded under a line where something simpler comes first (on: folded), else as it is.
const Folded = ({ on, label, children }) => (on ? <details className="sb-how" data-setting="connection-setup-folded"><summary><Icon name="chevron" size={11} />{label}</summary>{children}</details> : children)

// The last step: live in a channel, and a test message it says there.
function Live({ d, c, channels, wanted }) {
  const pick = (channels || []).find((x) => wanted.includes(String(x.name || '').toLowerCase())) || (channels || [])[0] || null
  const [at, setAt] = useState(pick?.id || '')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { if (!at && pick) setAt(pick.id) }, [pick?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const ch = (channels || []).find((x) => x.id === at) || pick
  const where = ch ? (c.platform === 'teams' ? ch.name : `#${ch.name}`) : null
  const ask = c.shared ? `@${c.name} ${d.name}: ${t('your question')}` : `@${c.name} ${t('your question')}`
  const hello = async () => {
    setBusy(true)
    setError(null)
    try { const r = await api(`/bots/${d.id}/hello`, { method: 'POST', body: { channel: ch.id } }); setSent(r.channel || { id: ch.id, name: ch.name }) } catch (e) { setError(e.message) }
    setBusy(false)
  }
  return (
    <div className="cf-live" data-setting="bots-chat-live" role="status">
      <p className="cf-live-head"><span className="bt-dot bt-on" style={{ '--d': '9px' }} aria-hidden="true" /> <b>{where ? t('{bot} is live in {where}.', { bot: d.name, where }) : t('{bot} is live.', { bot: d.name })}</b></p>
      <p className="small">{where ? t('People there ask it with {how}.', { how: ask }) : t('Message {app} directly, or invite it to a channel to say hello there.', { app: appName(c) })}</p>
      {!ch ? null : sent
        ? <p className="small cf-sent"><Icon name="check" size={12} /> {t('It said hello in {where}. Ask it something there.', { where: c.platform === 'teams' ? sent.name : `#${sent.name}` })}</p>
        : (
          <div className="st-row cf-hello">
            <button type="button" className="btn small primary" disabled={busy || !ch} onClick={hello} data-setting="bots-chat-hello"><Icon name="send" size={12} /> {busy ? t('Sending…') : t('Send a test message')}</button>
            {(channels || []).length > 1
              ? (
                <label className="cf-where"><span className="muted small">{t('in')}</span>
                  <select className="st-input" value={at} onChange={(e) => { setAt(e.target.value); setSent(null) }} aria-label={t('Where it says hello')}>
                    {channels.map((x) => <option key={x.id} value={x.id}>{c.platform === 'teams' ? x.name : `#${x.name}`}</option>)}
                  </select>
                </label>
              )
              : null}
            <span className="muted small">{t('It says who it is and how to ask it.')}</span>
          </div>
        )}
      {error && <p className="error-text small" role="alert">{error}</p>}
    </div>
  )
}

const works = (x) => x?.state === 'connected' && !x.paused

export default function ConnectFlow({ d, platform = 'slack', wanted = [], reload = null }) {
  const via = d.connections?.[platform] || null
  const [all, setAll] = useState(null)
  const [missing, setMissing] = useState(false)
  const [channels, setChannels] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [said, setSaid] = useState(null)
  const live = useRef(true)
  const c = via ? (all || []).find((x) => x.id === via.id) || null : null
  const setC = (x) => setAll((l) => (l || []).map((y) => (y.id === x.id ? x : y)))
  // (Whether it was all set up when this first looked: a connection reused, said as such; one set up
  // here just now has its steps said done in the chat already.)
  const first = useRef(null)
  // (Every connection, for the one it's on and the others on its platform it could use instead.)
  const load = () => api('/connections').then((x) => { if (!live.current) return; setAll(x.connections || []); setMissing(!!via && !(x.connections || []).some((y) => y.id === via.id)) }, () => {})
  // (Looked at every few seconds until it's live: each step ticks itself as it's done, wherever it was
  // done, here, on Connections, or on another of your devices. Live, every 15 s, to see it still is.)
  const settledDone = useRef(false)
  useEffect(() => {
    live.current = true
    load()
    let n = 0
    const every = setInterval(() => { if (!document.hidden && (!settledDone.current || ++n % 5 === 0)) load() }, 3000)
    return () => { live.current = false; clearInterval(every) }
  }, [via?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const up = c?.state === 'connected'
  // (The channels it's in: once it's connected, until it's in one, every few seconds; then as is.)
  useEffect(() => {
    if (!c || !up || channels?.length) return undefined
    let on = true
    const look = () => api(`/connections/${c.id}/channels`).then((x) => { if (on) setChannels(x.channels || []) }, () => {})
    look()
    const every = setInterval(() => { if (!document.hidden) look() }, 5000)
    return () => { on = false; clearInterval(every) }
  }, [c?.id, up, channels?.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const again2 = () => { load(); reload?.(); refreshBots() }
  // On no connection there (a bot made before connections): its line, with another bot's own app
  // there that's connected offered first, for all your bots, then making the shared one.
  if (!via) {
    const own = (all || []).find((x) => x.platform === platform && !x.shared && works(x))
    return (
      <div className="bc-card cf" data-setting="bots-chat-connect" data-platform={platform}>
        {said && <p className="st-note ok" role="status" data-setting="connection-done"><Icon name="check" size={13} /><span>{said}</span></p>}
        <BotReach d={d} platform={platform} reload={again2} offer={own && !said ? <UseForAll own={own} shared={null} reload={again2} onDone={(text) => setSaid(text)} /> : null} />
      </div>
    )
  }
  if (!c) return missing ? null : <div className="bc-card cf"><div className="skeleton-rows"><div /></div></div>
  const send = async (body) => {
    setBusy(true)
    setError(null)
    try { setC(await api(`/connections/${c.id}/tokens`, { method: 'POST', body })); refreshBots() } catch (e) { setError(e.message) }
    setBusy(false)
  }
  const again = async () => { try { await api(`/connections/${c.id}/connect`, { method: 'POST' }) } catch (e) { setError(e.message) } load() }
  const made = !!c.tokens
  const you = !!c.owner
  const inOne = (channels || []).length > 0
  // (Live once it's in a channel, or once someone's asked it something, in a direct message say.)
  const ready = up && (inOne || !!c.reached?.asked)
  const label = platName(c.platform)
  const done = made && up && you && ready
  settledDone.current = done
  // (Once it's known whether it's in a channel: until then, a connection that may be done waits.)
  const settled = !up || channels !== null || !!c.reached?.asked
  if (first.current === null && settled) first.current = done
  const reused = done && first.current === true
  // (Another bot's own app there, connected, where this shared one isn't set up: that one for all
  // your bots first. Or this bot's own app, never set up, where the shared one works: the move.)
  const ownsUp = c.shared && !made ? (all || []).filter((x) => x.platform === c.platform && !x.shared && works(x)).slice(0, 1) : []
  const toShared = !c.shared && !made ? (all || []).find((x) => x.platform === c.platform && x.shared && works(x)) || null : null
  const ownInstead = async () => {
    if (!window.confirm(t('Give {bot} an app of its own on {platform}? Until you make that app and paste its tokens, {bot} isn\'t reached on {platform}.', { bot: d.name, platform: platName(c.platform) }))) return
    try { await api(`/bots/${d.id}/own`, { method: 'POST', body: { platform: c.platform } }); again2() } catch (e) { setError(e.message) }
  }
  if (made && up && you && !settled) return <div className="bc-card cf" data-setting="bots-chat-connect"><div className="skeleton-rows"><div /></div></div>
  // Teams: its own card (an Azure Bot and a tunnel of yours), then live.
  if (c.platform === 'teams' && !ready) {
    return (
      <div className="bc-card cf" data-setting="bots-chat-connect" data-platform="teams">
        <p className="small"><b>{t('Connect Microsoft Teams')}</b> <span className="muted">{t('Teams needs an Azure Bot and a tunnel of yours to this computer: the steps are on its card.')}</span></p>
        <ConnectionCard c={c} reload={load} where="chat" />
      </div>
    )
  }
  const steps = c.platform === 'slack'
    ? [
      { k: 'app', title: t('Create its Slack app'), done: made || !!c.appId },
      { k: 'tokens', title: t('Paste its two tokens'), done: made },
      { k: 'you', title: t('You in Slack'), done: you },
      { k: 'invite', title: t('Invite it to a channel'), done: inOne || !!c.reached?.asked },
    ]
    : [
      { k: 'app', title: t('Create its Discord app'), done: made },
      { k: 'tokens', title: t('Paste its token'), done: made },
      { k: 'server', title: t('Add it to your server'), done: !!c.status?.guild },
      { k: 'you', title: t('You in Discord'), done: you },
    ]
  const now = steps.find((s) => !s.done)?.k || null
  // (Its connection's card says why it isn't connected, with what fixes it: shown here too.)
  const trouble = made && !up && c.why ? c.why : null
  const wantedSaid = wanted.length ? wanted.map((x) => `#${x}`).join(', ') : null
  return (
    <div className={`bc-card cf${done ? ' cf-done' : ''}`} data-setting="bots-chat-connect" data-platform={c.platform} data-reused={reused ? 'true' : 'false'}>
      {said && <p className="st-note ok" role="status" data-setting="connection-done"><Icon name="check" size={13} /><span>{said}</span></p>}
      {done ? null : (
          <>
            <div className="cf-head"><b>{t('Connect {platform}', { platform: label })}</b><span className="muted small">{c.shared ? (c.only ? t('Once, for this bot and the ones you make next') : t('Once, for all your bots')) : t('An app of its own')}</span></div>
            {ownsUp.map((o) => <UseForAll key={o.id} own={o} shared={c} reload={again2} onDone={(text) => setSaid(text)} from="shared" />)}
            {toShared && <UseForAll own={c} shared={toShared} reload={again2} onDone={(text) => setSaid(text)} from="own" />}
            <Folded on={ownsUp.length > 0} label={t('Or set up {app} itself', { app: appName(c) })}>
            <ol className="cf-steps">
              <Step n={1} k="app" title={steps[0].title} done={steps[0].done} now={now === 'app'}>
                {!made && <Rename c={c} reload={load} />}
                {c.platform === 'slack'
                  ? (
                    <>
                      <div className="st-row"><a className="btn small primary" href={SLACK_CREATE(c.manifest)} target="_blank" rel="noreferrer" data-setting="bots-chat-create-app"><Icon name="external" size={12} /> {t('Create it on Slack')}</a></div>
                      <p className="muted small">{t('Slack opens with everything filled in: pick your workspace, then Create.')}</p>
                    </>
                  )
                  : (
                    <>
                      <div className="st-row"><a className="btn small primary" href={DISCORD_PORTAL} target="_blank" rel="noreferrer"><Icon name="external" size={12} /> {t('Open the Developer Portal')}</a></div>
                      <p className="muted small">{t('New Application, name it {name}, then Create.', { name: c.name })}</p>
                    </>
                  )}
              </Step>
              <Step n={2} k="tokens" title={steps[1].title} done={steps[1].done} now={now === 'tokens' || now === 'app'}>
                {c.platform === 'slack'
                  ? <p className="small">{t('On the page Slack opens: App-Level Tokens › Generate Token and Scopes, add connections:write, Generate, and copy it. Then Install App › Install to Workspace › Allow, and copy the Bot User OAuth Token.')}</p>
                  : <p className="small">{t('Bot › Reset Token, and copy it. On the same page turn on Message Content Intent and Server Members Intent, then Save Changes.')}</p>}
                <SecretField platform={c.platform} busy={busy} error={error} onTokens={send} />
              </Step>
              {c.platform === 'discord' && (
                <Step n={3} k="server" title={steps[2].title} done={steps[2].done} now={now === 'server'}>
                  {c.status?.invite ? <div className="st-row"><a className="btn small primary" href={c.status.invite} target="_blank" rel="noreferrer"><Icon name="external" size={12} /> {t('Add to Server')}</a></div> : <p className="muted small">{t('The link is here once it\'s connected.')}</p>}
                  <p className="muted small">{t('Pick your server, then Authorize.')}</p>
                </Step>
              )}
              <Step n={c.platform === 'slack' ? 3 : 4} k="you" title={steps[c.platform === 'slack' ? 2 : 3].title} done={you} now={now === 'you'}>
                <p className="muted small">{t('So it knows you: your own questions are answered at once, and what waits for you comes to your direct messages.')}</p>
                <YouStep c={c} reload={load} />
              </Step>
              {c.platform === 'slack' && (
                <Step n={4} k="invite" title={steps[3].title} done={steps[3].done} now={now === 'invite'}>
                  <p className="small">{wantedSaid ? t('In {channels}, type this, or message it directly:', { channels: wantedSaid }) : t('In the channel, type this, or message it directly:')}</p>
                  <div className="st-row cf-invite"><code>{`/invite @${c.name}`}</code><CopyButton text={`/invite @${c.name}`} label={t('Copy')} className="btn small" size={12} /></div>
                  <p className="muted small">{t('This ticks itself once it\'s in a channel.')}</p>
                </Step>
              )}
            </ol>
            </Folded>
            {c.shared && !made && <p className="small cf-own" data-setting="bots-chat-own"><button type="button" className="link-btn small" onClick={ownInstead}>{t('Give it its own connection instead')}</button> <span className="muted">{t('(an app of its own there, for an identity of its own)')}</span></p>}
            {trouble && <p className="st-note bad" role="alert"><Icon name="alert" size={13} /><span>{trouble}</span> <button type="button" className="link-btn" onClick={again}>{t('Connect again')}</button></p>}
          </>
        )}
      {ready && <Live d={d} c={c} channels={channels} wanted={wanted} />}
      {up && !inOne && c.platform === 'discord' && c.status?.guild && channels && !channels.length && <p className="muted small">{t('It can\'t see a channel in {server} yet: give it access to one.', { server: c.status.guild.name })}</p>}
    </div>
  )
}

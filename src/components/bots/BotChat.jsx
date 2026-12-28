import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { AssistHead } from '../AiAssist.jsx'
import { NewBot, AnswererList, PLATFORMS, platName } from '../settings/Bots.jsx'
import ConnectFlow from './ConnectFlow.jsx'
import { api } from '../../api.js'
import { t } from '../../i18n/index.js'
import { useEnter, EnterHint } from '../EnterHint.jsx'
import { InAppFirst } from '../OpenInApp.jsx'
import { where } from '../settings/search.js'
import './bots-page.css'

// AI Assist's chat for a bot (server/botsetup.js), where every new bot is made (the sidebar's + New
// bot, Bots' New bot, ⌘K). A new one (id null) opens asking what the bot is for, where it should
// answer and who may ask it: the words in the box, where and who also as two picks under the
// question. The first answer makes a draft, which opens as its page (onMade). A draft's chat ends
// with what AI Assist proposed, as one card of a few lines in plain words (its name, instructions,
// folders, model and fallbacks, who may ask, what it may do, where it answers), each kept or
// changed in place, and Create (nothing of it applies until then). Once it's made, the same chat
// connects it where it answers (ConnectFlow.jsx: a connection set up already is reused, else its
// few steps, its tokens in one secure field), ends with it live in a channel and a test message it
// can send there, and takes changes in words, each shown as what would change and applied only when
// you say so. With no model to ask, it says so and offers the form; a new one also offers a starting
// point for each use case (Hiring, Marketing…), which opens the form with that one picked, the access
// it starts with said (Bots.jsx NewBot).
// d, save, reload, again: the bot as it stands (Bots.jsx Bot gives them).
const AGENT = { claude: 'Claude Code', codex: 'Codex' }
const LABEL = () => ({
  name: t('Name'), description: t('Description'), instructions: t('Instructions'), folders: t('Reads From'), who: t('Who Can Ask'), people: t('People who can ask'),
  channels: t('Answers without a mention in'), posts: t('Scheduled Posts'), answerers: t('What Answers'), fallback: t('When one can\'t answer, try the next'), limits: t('Limits'), auto: t('Answers'), mcp: t('MCP Servers'), platform: t('Where It Answers'),
  own: t('Its Own Connection'), defaults: t('The Default Bot In'), edits: t('Edits Files'),
})
// A Slack command from a name, as Slack takes one (server/slackbot.js commandOf).
const cmdOf = (name) => `/${String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 31).replace(/-+$/, '') || 'ask-bot'}`
const firstWord = (name) => String(name || '').toLowerCase().split(/\s+/)[0]
const whoSaid = (w) => (w === 'channels' ? t('Everyone in channels it\'s invited to') : t('People you name'))
const limitsSaid = (l) => (l ? t('{day} a day, {atOnce} at once, {minutes} minutes a run', l) : '—')
const postOf = (x) => t('“{what}” in #{channel}, {when}', x)
const listSaid = (l, hash = false) => (l?.length ? l.map((x) => (hash ? `#${x}` : x)).join(', ') : '—')

// A note the app wrote in the chat, in your language.
function noteOf(m) {
  const v = m.vars || {}
  const names = (l) => (l || []).join(', ')
  switch (m.kind) {
    case 'no-model': return t('There\'s no model for AI Assist to set it up with: sign in to an agent like Claude Code, or add a model in {place}. Or set it up yourself with the form.', { place: where('providers') })
    case 'no-model-draft': return t('There\'s no model for AI Assist, so I filled in what your words say plainly: a name, the folders you named, where it answers and who may ask. Look each line over, change what\'s wrong, then Create. With a model ({place}), I propose the rest too.', { place: where('providers') })
    case 'no-edits': return t('It\'s made reading only: {why}. Add Claude Code under What Answers, then say "let it edit files".', { why: v.why || '' })
    case 'failed': return t('AI Assist couldn\'t answer: {why}', { why: v.why || '' })
    case 'unreadable': return t('AI Assist\'s answer couldn\'t be read as a bot. Say it again in other words, or set it up with the form.')
    case 'left': return [v.folders?.length ? t('Left out {folders}: not among the folders Bridge AI knows. Add a folder by its path if you meant one.', { folders: names(v.folders) }) : null, v.mcp?.length ? t('Left out {servers}: not among your MCP servers in Claude Code.', { servers: names(v.mcp) }) : null, v.people?.length ? t('Left out {names}: you didn\'t name them. Add someone who may ask yourself, under Who May Ask.', { names: names(v.people) }) : null].filter(Boolean).join(' ')
    case 'held': return v.draft ? t('Where it answers and who may ask stay as you picked them: change them on the card, under Answers In and Who May Ask.') : t('Where it answers and who may ask stay as they are: change them in its Settings.')
    case 'chief': return t('The Chief of Staff drafted this from what you asked it for. Look it over, change what you like, and Create.')
    case 'reach': return t('It\'s reached through {name}, your {platform} connection, so there\'s nothing to set up there. The channels it answers in are under More Options.', { name: v.name, platform: platName(v.platform) })
    case 'created': {
      const later = v.people?.length || v.channels?.length ? ` ${t('Once it\'s connected, I\'ll find {names} there.', { names: [...(v.people || []), ...(v.channels || []).map((c) => `#${c}`)].join(', ') })}` : ''
      const found = v.found?.people?.length || v.found?.channels?.length ? ` ${t('Found {names} there already.', { names: [...(v.found.people || []), ...(v.found.channels || []).map((c) => `#${c}`)].join(', ') })}` : ''
      // (Made before connections: its own app's steps, as then.)
      if (!('via' in v)) return `${t('{bot} is made. Next, connect it to {platform}: the steps are below, each ticked as it\'s done.', { bot: v.bot, platform: platName(v.platform) })}${later}`
      if (v.via?.shared && v.via.setUp === false) return `${t('{bot} is made. Next, connect {platform}: a few steps below, once. The bots you make after it are reached through it too.', { bot: v.bot, platform: platName(v.platform) })}${later}`
      if (v.via?.shared) return `${t('{bot} is made, and reached through {name} in {platform}: nothing to set up there.', { bot: v.bot, name: v.via.name, platform: platName(v.platform) })} ${v.via.command ? t('Ask it with “{bot}: …” after @{name}, or {command}.', { bot: v.bot, name: v.via.name, command: v.via.command }) : t('Ask it with “{bot}: …” after @{name}.', { bot: v.bot, name: v.via.name })}${found}${v.via.connected ? '' : later}`
      if (v.via?.own) return `${t('{bot} is made, with an app of its own on {platform}: the steps are below, each ticked as it\'s done.', { bot: v.bot, platform: platName(v.platform) })}${later}`
      return `${t('{bot} is made. To reach it on {platform}, make your shared connection there, once: the bots you make after it are reached through it too. It\'s below, with the steps.', { bot: v.bot, platform: platName(v.platform) })}${later}`
    }
    case 'tick':
      if (v.step === 'app') return t('Its app\'s tokens are in.')
      if (v.step === 'connected') return v.team ? t('Connected to {team} as @{bot}.', { team: v.team, bot: v.bot }) : t('Connected to {platform}.', { platform: platName(v.platform) })
      if (v.step === 'you') return t('You\'re set as you in {platform}: you can always ask it there.', { platform: platName(v.platform) })
      if (v.step === 'invited') return t('It\'s been invited, or asked something, in {platform}.', { platform: platName(v.platform) })
      if (v.step === 'answered') return t('Its first answer went out. It\'s set up in {platform}.', { platform: platName(v.platform) })
      return v.step
    case 'found': return t('Found them now that it\'s connected: {names}. Add them as below?', { names: [...(v.people || []), ...(v.channels || []).map((c) => `#${c}`)].join(', ') })
    case 'in': return t('It\'s in {channels} now.', { channels: (v.channels || []).map((c) => `#${c}`).join(', ') })
    case 'applied': return t('Done: {what}.', { what: (v.keys || []).map((k) => LABEL()[k] || k).join(', ') })
    case 'pending': return t('{names}: not found yet. I\'ll look again once it\'s connected, and offer them then.', { names: [...(v.people || []), ...(v.channels || []).map((c) => `#${c}`)].join(', ') })
    case 'posts': return t('Connected: the scheduled posts you asked for are below, to add.')
    case 'discarded': return t('Left as it was.')
    case 'nothing': return t('Nothing to change: it\'s set up that way already.')
    default: return m.kind
  }
}

// A setting as a line shows it.
function valueOf(key, v) {
  if (key === 'who') return whoSaid(v)
  if (key === 'limits') return limitsSaid(v)
  if (key === 'auto') return v ? t('Answer without asking') : t('Review each one')
  if (key === 'edits') return v ? t('Yes, in its folders') : t('No, it only reads')
  if (key === 'answerers') return v?.length ? v.map((id) => id.replace(/^agent:(\w+)(?::(.+))?$/, (_, k, m) => `${AGENT[k] || k}${m ? ` (${m})` : ''}`).replace(/^model:[\w-]+:/, '')).join(' → ') : t('Automatic')
  if (key === 'fallback') return v === false ? t('Off') : t('On')
  if (key === 'platform') return platName(v)
  if (key === 'channels' || key === 'defaults') return listSaid(v, true)
  if (key === 'own') return v ? t('Its own app') : t('The shared connection')
  if (Array.isArray(v)) return listSaid(v)
  return v ? String(v) : '—'
}

// What a change would do, a line a setting, and Apply or Leave It.
function ChangeCard({ change, onApply, onDiscard, busy }) {
  const L = LABEL()
  return (
    <div className="bc-card bc-change" data-setting="bots-chat-change">
      <b className="small">{change.found ? t('Add them?') : t('This would change:')}</b>
      <ul className="bc-lines">
        {change.lines.map((l) => {
          if (l.key === 'posts') return <li key={l.key} className="small"><span className="bc-key">{L.posts}</span><span className="bc-diff">{l.after.map((x, i) => <span key={i} className="bc-add">+ {postOf(x)}</span>)}</span></li>
          const list = Array.isArray(l.before) && Array.isArray(l.after)
          const added = list ? l.after.filter((x) => !l.before.includes(x)) : []
          const gone = list ? l.before.filter((x) => !l.after.includes(x)) : []
          return (
            <li key={l.key} className="small">
              <span className="bc-key">{L[l.key] || l.key}</span>
              {l.key === 'instructions'
                ? <details className="sb-ctx"><summary><Icon name="chevron" size={11} />{t('New instructions')}</summary><pre className="sb-tpl-ins">{l.after}</pre></details>
                : list
                  ? <span className="bc-diff">{added.map((x) => <span key={`+${x}`} className="bc-add">+ {l.key === 'channels' || l.key === 'defaults' ? `#${x}` : x}</span>)}{gone.map((x) => <span key={`-${x}`} className="bc-gone">− {l.key === 'channels' || l.key === 'defaults' ? `#${x}` : x}</span>)}</span>
                  : <span className="bc-diff"><span className="bc-was">{valueOf(l.key, l.before)}</span> → <b>{valueOf(l.key, l.after)}</b></span>}
            </li>
          )
        })}
      </ul>
      <div className="st-row">
        <button type="button" className="btn small primary" disabled={busy} onClick={onApply}><Icon name="check" size={12} /> {t('Apply')}</button>
        <button type="button" className="ghost-btn" disabled={busy} onClick={onDiscard}>{t('Leave it as it is')}</button>
      </div>
    </div>
  )
}

// What Automatic would use, from what's here: the agents, the models a key reaches, then the ones on
// this computer (server/botanswer.js listOf).
const automaticOf = (opts) => [...opts.filter((o) => /^agent:\w+$/.test(o.id)), ...opts.filter((o) => o.id.startsWith('model:') && !o.local), ...opts.filter((o) => o.local)].map((o) => o.id)

// A list of names, each with a way to take it off.
function Names({ list, hash = false, onDrop, extra }) {
  return (
    <ul className="sb-askers">
      {list.map((x) => (
        <li key={typeof x === 'string' ? x : x.name}>
          <span className="sb-asker-name">{hash ? '#' : ''}{typeof x === 'string' ? x : x.name}</span>
          {extra?.(x)}
          <button type="button" className="icon-btn" onClick={() => onDrop(x)} aria-label={t('Remove {name}', { name: typeof x === 'string' ? x : x.name })}><Icon name="x" size={12} /></button>
        </li>
      ))}
    </ul>
  )
}
// One more, typed.
function AddOne({ placeholder, label, onAdd, children }) {
  const [v, setV] = useState('')
  return (
    <form className="sb-add" onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onAdd(v.trim()); setV('') } }}>
      <input className="st-input" value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} aria-label={label} />
      {children}
      <button type="submit" className="btn small" disabled={!v.trim()}><Icon name="plus" size={12} /> {t('Add')}</button>
    </form>
  )
}

// What AI Assist proposed, as a card of a few lines in plain words, each accepted as it is or
// changed in place (Change opens that line, one at a time): its name and what it's for, its
// instructions (one Markdown file), its folders, what answers (its first choice and fallbacks), who
// may ask, what it may do, and where it answers. The rest (limits, MCP servers, channels, scheduled
// posts) under More Options. Nothing is set up until Create.
const MAY = () => [['me', t('Only you')], ['named', t('People you name')], ['channels', t('Anyone in its channels')]]
const whoOf = (p) => (p.who === 'channels' ? 'channels' : p.people.length ? 'named' : 'me')
const listOf = (names) => (names.length < 2 ? names.join('') : t('{names} and {last}', { names: names.slice(0, -1).join(', '), last: names.at(-1) }))
// What answers, in a line: Automatic's order or its own list, by name, "then" between them.
function modelSaid(p, options) {
  const opts = options?.answerers || []
  const ids = p.answerers?.length ? p.answerers : automaticOf(opts)
  const names = ids.slice(0, p.fallback === false ? 1 : 3).map((id) => opts.find((o) => o.id === id)?.label || valueOf('answerers', [id]))
  if (!names.length) return t('Nothing here can answer yet')
  const line = names.length === 1 ? names[0] : t('{first}, then {rest}', { first: names[0], rest: names.slice(1).join(', ') })
  return p.answerers?.length ? line : t('Automatic: {list}', { list: line })
}
function Line({ k, label, value, open, onOpen, children, note = null }) {
  return (
    <div className={`bc-line${open ? ' open' : ''}`} data-part={k}>
      <div className="bc-line-head">
        <span className="bc-label">{label}</span>
        <span className="bc-value small">{value}</span>
        <button type="button" className="link-btn small bc-change" aria-expanded={open} onClick={onOpen}>{open ? t('Done') : t('Change')}</button>
      </div>
      {note}
      {open && <div className="bc-line-body">{children}</div>}
    </div>
  )
}
function ProposalCard({ p, options, onEdit, onCreate, onDiscard, busy, error }) {
  const [name, setName] = useState(p.name)
  const [about, setAbout] = useState(p.description || '')
  const [ins, setIns] = useState(p.instructions || '')
  const [lim, setLim] = useState(p.limits)
  const [listen, setListen] = useState(false)
  const [open, setOpen] = useState(null)
  useEffect(() => { setName(p.name) }, [p.name])
  useEffect(() => { setAbout(p.description || '') }, [p.description])
  useEffect(() => { setIns(p.instructions || '') }, [p.instructions])
  useEffect(() => { setLim(p.limits) }, [p.limits?.day, p.limits?.atOnce, p.limits?.minutes]) // eslint-disable-line react-hooks/exhaustive-deps
  const folders = options?.folders || []
  const free = folders.filter((f) => !p.folders.includes(f.path))
  const tpl = (options?.templates || []).find((x) => x.id === p.template)
  const toggle = (k) => setOpen((x) => (x === k ? null : k))
  // (The platform's shared connection, when there's one: it's reached through that, unless its own.)
  const via = (options?.connections || []).find((c) => c.platform === p.platform) || null
  const plat = platName(p.platform)
  const who = whoOf(p)
  // (Edits files only where something in what answers can keep its edits to its own copy.)
  const answerers = options?.answerers || []
  const mayEdit = (p.answerers?.length ? answerers.filter((o) => p.answerers.includes(o.id)) : answerers).some((o) => o.changes)
  const insLines = String(ins || '').split('\n').filter((l) => l.trim())
  const insFirst = (insLines.find((l) => !/^#/.test(l.trim())) || insLines[0] || '').replace(/^#+\s*/, '')
  const whoValue = who === 'channels' ? t('Anyone in the channels it\'s in') : who === 'named' ? t('You, and {names}', { names: listOf(p.people) }) : t('Only you')
  const doesValue = [p.edits ? t('Reads and edits files in its folders; a push waits for you.') : t('Reads its folders and answers; changes no files.'), p.auto ? t('Its answers go out without asking.') : t('Its answers to others wait for your OK.')]
  return (
    <div className="bc-card bc-proposal" data-setting="bots-proposal">
      <div className="bc-card-head"><Icon name="wand" size={13} className="ai-head-wand" /><b className="small">{t('Here\'s the bot I\'d make')}</b></div>
      <p className="muted small">{t('Keep each line as it is, or change it here or in the chat. Nothing is set up until you press Create.')}</p>
      <Line k="name" label={t('Name')} value={<><b>{p.name}</b>{p.description ? <span className="muted"> · {p.description}</span> : null}</>} open={open === 'name'} onOpen={() => toggle('name')}>
        <div className="sb-ident">
          <label className="sb-field"><span>{t('Name')}</span><input className="st-input" value={name} maxLength={35} onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() && name.trim() !== p.name) onEdit({ name: name.trim() }); else setName(p.name) }} /></label>
          <label className="sb-field"><span>{t('What it\'s for')}</span><input className="st-input" value={about} maxLength={140} placeholder={t('What it answers, in a line')} onChange={(e) => setAbout(e.target.value)} onBlur={() => { if (about.trim() !== (p.description || '')) onEdit({ description: about.trim() }) }} /></label>
        </div>
        <p className="muted small">{t('Its name is how people ask for it; what it\'s for is how a question finds it among your bots.')}</p>
      </Line>
      <Line k="instructions" label={t('Instructions')} value={<><code className="bc-file">instructions.md</code> <span className="muted">{insFirst ? insFirst.slice(0, 90) : tpl ? t('the {name} template\'s', { name: tpl.name }) : t('the usual ones')}</span></>} open={open === 'instructions'} onOpen={() => toggle('instructions')}>
        {(options?.templates || []).length > 0 && (
          <label className="sb-field"><span>{t('Start from')}</span>
            <select className="st-input" value={p.template || ''} onChange={(e) => onEdit({ template: e.target.value || null })}>
              <option value="">{t('None')}</option>
              {options.templates.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </label>
        )}
        <textarea className="st-input sb-ins" rows={Math.min(14, Math.max(5, ins.split('\n').length + 1))} value={ins} onChange={(e) => setIns(e.target.value)} onBlur={() => { if (ins !== (p.instructions || '')) onEdit({ instructions: ins }) }} placeholder={tpl ? t('Empty: the template\'s instructions') : t('What it\'s for, how it answers, what it declines')} aria-label={t('Its instructions')} />
        <p className="muted small">{t('They steer its answers; they can\'t widen what it may do, which the lines below decide.')}</p>
      </Line>
      <Line k="folders" label={t('Folders')} value={p.folders.length ? p.folders.map((f) => <code key={f} className="bc-file">{f}</code>) : <span className="muted">{t('None: it answers from what the model knows')}</span>} open={open === 'folders'} onOpen={() => toggle('folders')}>
        {p.folders.length > 0 && <Names list={p.folders} onDrop={(f) => onEdit({ folders: p.folders.filter((x) => x !== f) })} />}
        {free.length > 0 && (
          <select className="st-input" value="" onChange={(e) => e.target.value && onEdit({ folders: [...p.folders, e.target.value] })} aria-label={t('Add a folder Bridge AI knows')}>
            <option value="">{t('Add a folder Bridge AI knows…')}</option>
            {free.map((f) => <option key={f.path} value={f.path}>{`${f.name} · ${f.path}`}</option>)}
          </select>
        )}
        <AddOne placeholder="~/docs" label={t('Add a folder by its path')} onAdd={(f) => onEdit({ folders: [...p.folders, f] })} />
      </Line>
      <Line k="model" label={t('Model')} value={modelSaid(p, options)} open={open === 'model'} onOpen={() => toggle('model')}>
        <AnswererList value={p.answerers} options={answerers} automatic={automaticOf(answerers)} fallback={p.fallback !== false} onChange={(v) => onEdit(v)} />
      </Line>
      <Line k="who" label={t('Who May Ask')} value={whoValue} open={open === 'who'} onOpen={() => toggle('who')}>
        <div className="seg" role="radiogroup" aria-label={t('Who May Ask')}>
          {MAY().map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={who === k} className={who === k ? 'on' : ''} onClick={() => onEdit(k === 'channels' ? { who: 'channels' } : k === 'me' ? { who: 'named', people: [] } : { who: 'named' })}>{label}</button>)}
        </div>
        {who !== 'channels' && (
          <>
            {p.people.length > 0 && <Names list={p.people} onDrop={(n) => onEdit({ people: p.people.filter((x) => x !== n) })} />}
            <AddOne placeholder={t('A name, as they\'re called there')} label={t('Add someone who can ask')} onAdd={(n) => onEdit({ who: 'named', people: [...p.people, n] })} />
          </>
        )}
        <p className="muted small">{who === 'channels' ? t('Anyone who\'s a member of a channel it\'s in may ask it, never guests or people from other companies. You always may.') : t('People are found by these names once it\'s connected, and offered to you then. You always may ask it.')}</p>
      </Line>
      <Line k="does" label={t('What It May Do')} value={<><span>{doesValue[0]}</span><span className="muted">{doesValue[1]}</span></>} open={open === 'does'} onOpen={() => toggle('does')}
        note={p.edits && !mayEdit ? <p className="st-note warn small"><Icon name="info" size={12} /><span>{t('Editing files needs Claude Code in what answers: without it, it\'s made reading only.')}</span></p> : null}>
        <label className="st-check"><input type="checkbox" checked={!!p.edits} onChange={(e) => onEdit({ edits: e.target.checked })} /><span><b className="small">{t('Edit files in its folders')}</b> <span className="muted small">{t('Your changes at once, with Undo; anyone else\'s wait for your OK; a push or pull request always waits for you.')}</span></span></label>
        <label className="st-check"><input type="checkbox" checked={!!p.auto} onChange={(e) => onEdit({ auto: e.target.checked })} /><span><b className="small">{t('Answer without asking')}</b> <span className="muted small">{t('Off: an answer to anyone but you waits for you to send it.')}</span></span></label>
      </Line>
      <Line k="where" label={t('Answers In')} value={p.own ? t('{platform}, with an app of its own', { platform: plat }) : via ? t('{platform}, through {name}', { platform: plat, name: p.platform === 'teams' ? via.name : `@${via.name}` }) : t('{platform}: you connect it next, once, for it and the bots you make after it', { platform: plat })} open={open === 'where'} onOpen={() => toggle('where')}>
        <div className="seg" role="radiogroup" aria-label={t('Answers In')}>
          {PLATFORMS.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={p.platform === k} className={p.platform === k ? 'on' : ''} onClick={() => onEdit({ platform: k })}>{label}</button>)}
        </div>
        <label className="st-check"><input type="checkbox" checked={!!p.own} onChange={(e) => onEdit({ own: e.target.checked })} /><span className="small">{t('Give it its own connection')} <span className="muted">{t('(an app of its own there, for an identity of its own)')}</span></span></label>
      </Line>
      <details className="sb-how bc-more" data-setting="bots-proposal-more">
        <summary><Icon name="chevron" size={11} />{t('More Options')}</summary>
        <div className="bc-part" data-setting="bots-proposal-reach">
          <span className="bc-label">{t('Channels')}</span>
          {!p.own && (
            <p className="small">{p.platform === 'slack'
              ? t('Asked with its name first, like “{bot}: …” after @{name}, or {command}.', { bot: p.name, name: via?.name || options?.suggested || t('your shared app'), command: `${cmdOf(via?.name || options?.suggested || 'my_bot')} ${firstWord(p.name)}` })
              : t('Asked with its name first, like “{bot}: …” after @{name}.', { bot: p.name, name: via?.name || options?.suggested || t('your shared app') })}</p>
          )}
          <span className="muted small">{t('The channels it answers in:')}</span>
          {p.channels.length > 0
            ? <Names list={p.channels} hash onDrop={(c) => onEdit({ channels: p.channels.filter((x) => x.name !== c.name) })} extra={(c) => (c.listen ? <span className="sb-plat">{t('without a mention')}</span> : null)} />
            : <p className="small sb-none">{t('None named: it answers wherever it\'s invited, when it\'s mentioned or messaged.')}</p>}
          <AddOne placeholder="support" label={t('Add a channel')} onAdd={(c) => { onEdit({ channels: [...p.channels, { name: c.replace(/^#/, ''), listen }] }); setListen(false) }}>
            <label className="st-check bc-listen"><input type="checkbox" checked={listen} onChange={(e) => setListen(e.target.checked)} /><span className="small">{t('Every message, without a mention')}</span></label>
          </AddOne>
          {!p.own && (
            <>
              <span className="muted small">{t('The channels where everything asked of the shared app goes to it:')}</span>
              {(p.defaults || []).length > 0 ? <Names list={p.defaults} hash onDrop={(c) => onEdit({ defaults: p.defaults.filter((x) => x !== c) })} /> : <p className="small sb-none">{t('None: it\'s asked by its name, or its Chief picks it.')}</p>}
              <AddOne placeholder="sales" label={t('Add a channel it\'s the default bot in')} onAdd={(c) => onEdit({ defaults: [...(p.defaults || []), c.replace(/^#/, '').toLowerCase()] })} />
            </>
          )}
        </div>
        {p.posts?.length > 0 && (
          <div className="bc-part">
            <span className="bc-label">{t('Scheduled Posts')}</span>
            <Names list={p.posts.map((x, i) => ({ name: postOf(x), i }))} onDrop={(x) => onEdit({ posts: p.posts.filter((_, j) => j !== x.i) })} />
            <p className="muted small">{t('Added once it\'s connected and in those channels, with Scheduled Routines on.')}</p>
          </div>
        )}
        <div className="bc-part">
          <span className="bc-label">{t('MCP Servers')}</span>
          {(options?.mcp || []).length
            ? <div className="bc-checks">{options.mcp.map((m) => <label key={m} className="st-check"><input type="checkbox" checked={p.mcp.includes(m)} onChange={(e) => onEdit({ mcp: e.target.checked ? [...p.mcp, m] : p.mcp.filter((x) => x !== m) })} /><span className="small">{m}</span></label>)}</div>
            : <p className="small sb-none">{t('None: Claude Code has no MCP servers of yours ({place}).', { place: where('mcp') })}</p>}
          {p.mcp.length > 0 && <p className="muted small">{t('Tools that only read, for anyone who may ask; the others only when you, or someone you named, asks.')}</p>}
        </div>
        <div className="bc-part">
          <span className="bc-label">{t('Limits')}</span>
          <div className="sb-limits">
            {[['day', t('Questions a day'), 1, 1000], ['atOnce', t('At once'), 1, 5], ['minutes', t('Minutes a run'), 1, 60]].map(([k, label, min, max]) => (
              <label key={k} className="sb-field"><span>{label}</span><input className="st-input" type="number" inputMode="numeric" min={min} max={max} value={lim?.[k] ?? ''} onChange={(e) => setLim((x) => ({ ...x, [k]: e.target.value }))} onBlur={() => { const v = Math.round(Number(lim?.[k])); if (v && v !== p.limits[k]) onEdit({ limits: { ...p.limits, [k]: v } }); else setLim(p.limits) }} /></label>
            ))}
          </div>
        </div>
      </details>
      {error && <p className="error-text small" role="alert">{error}</p>}
      <div className="st-row bc-create">
        <button type="button" className="btn primary" disabled={busy} onClick={onCreate}><Icon name="check" size={13} /> {busy ? t('Creating…') : t('Create {bot}', { bot: p.name })}</button>
        <button type="button" className="ghost-btn danger" disabled={busy} onClick={onDiscard}><Icon name="trash" size={12} /> {t('Discard this draft')}</button>
      </div>
      <p className="muted small">{t('Who may ask, its folders, what it may do and its limits are settings Bridge AI holds it to; its instructions only steer it.')}</p>
    </div>
  )
}

const EXAMPLES = () => [
  t('Answer pricing questions for the sales team in Slack, from my pricing folder'),
  t('A Discord bot that answers questions about our docs, for anyone in the server'),
  t('Say where our launch stands, from the project folder, for my team in #launch'),
]

export default function BotChat({ id = null, draft = false, phone = false, d = null, save, reload, again, onClose, onMade, onCreated, onDiscarded }) {
  const [s, setS] = useState(null)
  // What was said, applied or made, turned down (Settings' own check refusing your home folder): said
  // until the next thing you do. The chat's look every 4 s cleared it, so the reason was gone in a
  // moment, or before it was seen. unread: that look failing, said until one works.
  const [error, setError] = useState(null)
  const [unread, setUnread] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(null) // 'ask' | 'edit' | 'create' | 'apply'
  const [form, setForm] = useState(false)
  const [start, setStart] = useState('') // a use case's starting point, picked for the form
  const [mine, setMine] = useState([]) // a new chat's words, before there's a draft to keep them
  // The opening question's picks: where it answers, and who may ask (null: as the words say).
  const [pick, setPick] = useState({ platform: null, who: null })
  const end = useRef(null)
  const path = id ? `/bots/${id}/assist` : '/bots/assist'
  // (Which state is newest: a poll that set out before something was said or applied, and comes back
  // after it, is older than what that said, so it's dropped rather than taking the change, or what
  // the chat just said, off the screen until the next one.)
  const seq = useRef(0)
  const fresh = (r) => { seq.current += 1; setS(r) }
  const load = () => { const n = seq.current; return api(path).then((r) => { if (n !== seq.current) return; setS((x) => (id ? r : { ...r, messages: x?.messages || [] })); setUnread(null) }, (e) => { if (n === seq.current) setUnread(e.message) }) }
  useEffect(() => {
    load()
    if (!id) return undefined
    const every = setInterval(() => { if (!document.hidden) load() }, 4000)
    return () => clearInterval(every)
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const n = (s?.messages?.length || 0) + mine.length
  useEffect(() => { end.current?.scrollIntoView?.({ block: 'nearest' }) }, [n, busy, s?.change?.id])

  const ask = async (words) => {
    const w = String(words || '').trim()
    if (!w || busy) return
    setBusy('ask')
    setError(null)
    setText('')
    seq.current += 1
    try {
      if (!id) {
        setMine((x) => [...x, w])
        const r = await api('/bots/assist', { method: 'POST', body: { text: w, ...(pick.platform ? { platform: pick.platform } : {}), ...(pick.who ? { who: pick.who } : {}) } })
        if (r.bot) { onMade?.(r.bot.id); return }
        setMine([])
        setS((x) => ({ ...(x || {}), ...r.setup, messages: [...(x?.messages || []), ...r.setup.messages] }))
      } else fresh(await api(path, { method: 'POST', body: { text: w } }))
    } catch (e) { setError(e.message); if (!id) setMine([]); setText(w) }
    setBusy(null)
  }
  const edit = async (fields) => {
    setBusy('edit')
    seq.current += 1
    try { fresh(await api(path, { method: 'PATCH', body: { proposal: fields } })); setError(null) } catch (e) { setError(e.message) }
    setBusy(null)
  }
  const create = async () => {
    setBusy('create')
    setError(null)
    // (The chat stays open once it's made, on its page, to carry on: Bots.jsx Bot. rev: the draft as
    // it's shown here; one changed since isn't made, and is shown as it is now.)
    try { await api(`/bots/${id}/create`, { method: 'POST', body: s?.rev ? { rev: s.rev } : {} }); try { localStorage.setItem(`cc-bot-assist-${id}`, 'open') } catch { /* private window */ } onCreated?.() } catch (e) { setError(e.message); if (e.code === 'changed') load() }
    setBusy(null)
  }
  const discardDraft = async () => {
    if (!window.confirm(t('Discard this draft? Nothing of it was set up.'))) return
    try { await api(`/bots/${id}`, { method: 'DELETE' }); onDiscarded?.() } catch (e) { setError(e.message) }
  }
  const apply = async (yes) => {
    setBusy('apply')
    setError(null)
    seq.current += 1
    try {
      if (yes) { const r = await api(`/bots/${id}/assist/apply`, { method: 'POST', body: { change: s.change.id } }); fresh(r.setup); reload?.() } else fresh(await api(`/bots/${id}/assist/discard`, { method: 'POST' }))
    } catch (e) { setError(e.message) }
    setBusy(null)
  }

  const live = !!id && !draft
  const name = d?.name || s?.proposal?.name || ''
  const noModel = s && !s.assist?.model
  const msgs = [...(s?.messages || []), ...mine.map((w, i) => ({ id: `mine-${i}`, who: 'you', text: w }))]
  const said = msgs.some((m) => m.who === 'you')
  const created = msgs.some((m) => m.kind === 'created')
  // (Connecting where it answers, then live: once it's made here, or while it isn't connected.)
  const at = s?.platform || 'slack'
  const conn = d?.connections?.[at] || null
  const showConnect = live && d && (created || !msgs.length || !d.connected)
  // (The channels it was asked to answer in, to invite it to and say hello in first.)
  const wanted = [...new Set([...(s?.pending?.channels || []).map((c) => c.name), ...(s?.pending?.defaults || []), ...msgs.filter((m) => m.kind === 'created').flatMap((m) => m.vars?.channels || [])])]
  // (Where it answers first, before there's a draft: the picked one, else the platform with a
  // connection set up, else Slack.)
  const conns = s?.options?.connections || []
  const platNow = pick.platform || conns.find((c) => c.state === 'connected')?.platform || conns[0]?.platform || 'slack'
  // Enter as Settings › You › Enter Key has it (src/enter.js); a phone's keyboard on the screen sends, as before.
  const enter = useEnter(text, () => ask(text))
  return (
    <div className={`bc${phone ? ' phone' : ''}`} data-setting="bots-chat">
      <AssistHead what={!id ? t('New bot') : draft ? t('Setting up {bot}', { bot: name }) : name} onClose={onClose} closeLabel={t('Close AI Assist')}>
        {s?.assist?.model && <span className="muted small bc-model" title={t('AI Assist answers with {model}', { model: s.assist.model.label })}>{s.assist.model.label}</span>}
      </AssistHead>
      {(!live || showConnect) && <InAppFirst place={id ? `bot:${id}` : 'bots'}>{live ? t('Its connection\'s tokens are set in Bridge AI\'s own window: in a browser tab, Bridge AI can\'t tell it\'s you.') : t('You can plan the bot here. The last steps, Create and its connection\'s tokens, are done in Bridge AI\'s own window, where Bridge AI can tell it\'s you.')}</InAppFirst>}
      <ol className="bc-msgs" aria-live="polite">
        <li className="bc-msg bc-assist">
          <p>{live ? t('Say what to change in {bot}, in your own words: "also answer in #support", "read ~/docs too", "use the tracker MCP server". I show you what would change first.', { bot: name }) : t('What\'s this bot for? Say it in your own words, with the folder it answers from if there is one. Then where it should answer, and who may ask it. I\'ll propose the whole bot for you to look over before anything is made.')}</p>
          {!id && noModel && !said && <p className="muted small bc-nomodel" data-kind="no-model">{t('There\'s no model for AI Assist yet ({place}), so I\'ll fill in what your words say plainly, for you to look over. Or set it up with the form.', { place: where('providers') })}</p>}
          {!id && !said && (
            <div className="bc-picks" data-setting="bots-chat-picks">
              <div className="bc-pick">
                <span className="bc-label">{t('Answers In')}</span>
                <div className="seg" role="radiogroup" aria-label={t('Answers In')}>
                  {PLATFORMS.map(([k, label]) => {
                    const c = conns.find((x) => x.platform === k)
                    return <button key={k} type="button" role="radio" aria-checked={platNow === k} className={platNow === k ? 'on' : ''} onClick={() => setPick((x) => ({ ...x, platform: k }))} data-platform={k} title={c ? t('Reached through {name}, set up already', { name: k === 'teams' ? c.name : `@${c.name}` }) : undefined}>{label}{c?.state === 'connected' && <Icon name="check" size={11} className="bc-pick-ok" />}</button>
                  })}
                </div>
              </div>
              <div className="bc-pick">
                <span className="bc-label">{t('Who May Ask')}</span>
                <div className="seg" role="radiogroup" aria-label={t('Who May Ask')}>
                  {MAY().map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={pick.who === k} className={pick.who === k ? 'on' : ''} onClick={() => setPick((x) => ({ ...x, who: x.who === k ? null : k }))} data-who={k}>{label}</button>)}
                </div>
              </div>
            </div>
          )}
          {!id && !said && (
            <div className="bc-examples">{EXAMPLES().map((x) => <button key={x} type="button" className="bc-example" onClick={() => setText(x)}>{x}</button>)}</div>
          )}
          {/* Or a starting point for its use case (Hiring, Marketing…), with the access it needs: the form, with it picked. */}
          {!id && !said && (s?.options?.templates || []).length > 0 && (
            <div className="bc-starts" data-setting="bots-use-cases">
              <span className="muted small">{t('Or start from a use case, with the access it needs:')}</span>
              <div className="bc-examples">{s.options.templates.map((x) => <button key={x.id} type="button" className={`bc-example bc-start${start === x.id && form ? ' on' : ''}`} data-template={x.id} title={x.description} onClick={() => { setStart(x.id); setForm(true) }}>{x.name}</button>)}</div>
            </div>
          )}
        </li>
        {noModel && !!id && !msgs.some((m) => ['no-model', 'no-model-draft'].includes(m.kind)) && (
          <li className="bc-msg bc-note bad" data-kind="no-model">
            <p>{draft ? t('There\'s no model for AI Assist to answer with: sign in to an agent like Claude Code, or add a model in {place}. You can still set it up on the card below.', { place: where('providers') })
                : t('There\'s no model for AI Assist to answer with: sign in to an agent like Claude Code, or add a model in {place}. Change it by hand under Set Up meanwhile.', { place: where('providers') })}</p>
            {s.assist?.why && <p className="muted small">{s.assist.why}</p>}
          </li>
        )}
        {msgs.map((m) => (
          <li key={m.id} className={`bc-msg bc-${m.who}${m.kind ? ` k-${m.kind}` : ''}${['no-model', 'failed', 'unreadable'].includes(m.kind) ? ' bad' : ''}`} data-kind={m.kind || m.who}>
            <p>{m.who === 'note' ? noteOf(m) : m.text}</p>
            {['failed'].includes(m.kind) && m === msgs.at(-1) && <div className="st-row"><button type="button" className="btn small" onClick={() => ask([...msgs].reverse().find((x) => x.who === 'you')?.text)}><Icon name="refresh" size={12} /> {t('Try again')}</button></div>}
          </li>
        ))}
        {busy === 'ask' && <li className="bc-msg bc-assist bc-thinking" role="status"><p><Icon name="wand" size={12} /> {t('AI Assist is setting it up…')}</p></li>}
        {(noModel || (!id && form) || msgs.some((m) => ['no-model', 'unreadable', 'failed'].includes(m.kind))) && (
          <li className="bc-msg bc-form" data-kind="form">
            <div className="st-row">
              <button type="button" className="btn small" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } }))}><Icon name="layers" size={12} /> {t('Model Providers')}</button>
              {!id && !form && <button type="button" className="btn small" onClick={() => setForm(true)}>{t('Set it up with the form')}</button>}
            </div>
            {!id && form && <NewBot form start={start} onMade={(bid) => onMade?.(bid)} />}
          </li>
        )}
        {draft && s?.proposal && <li className="bc-msg bc-card-row"><ProposalCard p={s.proposal} options={s.options} onEdit={edit} onCreate={create} onDiscard={discardDraft} busy={busy === 'create'} error={busy !== 'ask' ? error || unread : null} /></li>}
        {showConnect && <li className="bc-msg bc-card-row"><ConnectFlow key={`${at}-${conn?.id || ''}`} d={d} platform={at} wanted={wanted} reload={reload} /></li>}
        {live && s?.change && <li className="bc-msg bc-card-row"><ChangeCard change={s.change} busy={busy === 'apply'} onApply={() => apply(true)} onDiscard={() => apply(false)} /></li>}
        <li ref={end} className="bc-end" aria-hidden="true" />
      </ol>
      {(error || unread) && !(draft && s?.proposal) && <p className="error-text small bc-error" role="alert">{error || unread}</p>}
      <form className="bc-say" onSubmit={(e) => { e.preventDefault(); ask(text) }}>
        <textarea className="st-input" rows={phone ? 2 : 3} value={text} onChange={(e) => { setText(e.target.value); enter.box.onSelect(e) }} onKeyDown={enter.onKeyDown} {...enter.box}
          placeholder={live ? t('Say what to change') : draft ? t('Say what to change in it') : t('What\'s it for?')} aria-label={live || draft ? t('Say what to change') : t('What\'s this bot for?')} disabled={busy === 'ask'} />
        <EnterHint show={enter.mid} />
        <button type="submit" className="btn small primary" disabled={!text.trim() || !!busy} aria-label={t('Send')}><Icon name="send" size={13} /></button>
      </form>
    </div>
  )
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { AgentIcon } from './settings/ProviderIcon.jsx'
import { api, usePoll } from '../api.js'
import { HandoffSection, HandoffPanel, useHandoff, useHandedNote } from './Handoff.jsx'
import ModelFlyout, { groupChatModels, groupCliModels, autoSays } from './ModelFlyout.jsx'
import { carryDraft } from './Composer.jsx'
import { AcctName, Left, nameOf, slotsOf } from './AccountMenu.jsx'
import { EFFORT_LABEL, effortNote } from '../recommended.js'
import { SubagentSessionPanel, subagentsRow } from './SubagentModelsPicker.jsx'
import { t, tx } from '../i18n/index.js'
import './modellevels.css'

// Why a message is held (server/promptsafe.js says it in English), in your language.
export function heldWhy(reason) {
  const s = String(reason || '')
  let m
  if (s === 'a question is waiting for your answer') return t('a question is waiting for your answer')
  if (s === 'a menu or dialog is open') return t('a menu or dialog is open')
  if ((m = /^"(.+)" is open$/.exec(s))) return t('"{title}" is open', { title: m[1] })
  if ((m = /^a menu is open \((.*)\)$/.exec(s))) return t('a menu is open ({hint})', { hint: m[1] })
  return s
}

// The model chip in the message box: which agent, model and account this is, and a menu to switch
// the model, continue the conversation on another account, or hand the work to another agent
// (Handoff.jsx). Claude Code, Codex and Antigravity CLI switch in place with their own /model (and
// /effort), sent like a message, and offer what it offers: their models, the reasoning level beside
// them, and Codex's speed; agents that can't restart on the new model with the same conversation.
// What it's on is read from the agent as it goes, so a /model typed in its terminal shows here
// too. The server does the work (server/models.js, server/handoff.js); this shows it and says how
// it went.

// Short names: "Opus 5.5", "Sonnet", "Sonnet 1M"; anything else as the CLI names it.
const ALIAS = { opus: 'Opus', sonnet: 'Sonnet', haiku: 'Haiku', fable: 'Fable', best: 'Best', opusplan: 'Opus Plan', default: 'Default' }
const HINT = { opus: tx('Latest Opus'), sonnet: tx('Latest Sonnet'), haiku: tx('Latest Haiku'), fable: tx('Latest Fable'), best: tx('The most capable model you have'), opusplan: tx('Opus to plan, Sonnet to build') }
const EFFORT_TAG = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max' }
// A reasoning level by name ("Extra high"), and Codex's speeds.
export const levelName = (l) => (EFFORT_LABEL[l] ? t(EFFORT_LABEL[l]) : l)
const SPEED = { standard: tx('Standard'), fast: tx('Fast') }
// The level row's own short names, where the full one is long (its title and spoken name say it whole).
const SHORT = { xhigh: 'XHigh' }
const cap = (w) => w[0].toUpperCase() + w.slice(1).toLowerCase()
// Names the server gives (a chat's "gpt-5 (OpenAI)", agy's "Gemini 4 Neon (High)"), by model id.
const NAMES = {}
// What Claude Code's short names stand for now ("opus": "claude-opus-5-5"), as the server has seen.
const BEHIND = {}
export function modelLabel(m, labels = null) {
  if (!m) return 'Default'
  if (labels?.[m]) return labels[m]
  if (NAMES[m]) return NAMES[m]
  const wide = /\[1m\]$/i.test(m) ? ' 1M' : ''
  const base = m.replace(/\[1m\]$/i, '')
  const short = base.toLowerCase()
  if (BEHIND[short] && short !== 'default' && short !== 'best') return modelLabel(BEHIND[short], labels) + wide
  if (ALIAS[short]) return ALIAS[short] + wide
  let x = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?:-(low|medium|high|xhigh|max))?(?:-\d{8})?$/i.exec(base)
  if (x) {
    const core = `${cap(x[1])} ${x[2]}${x[3] ? `.${x[3]}` : ''}`
    return x[4] ? `Claude ${core} (${EFFORT_TAG[x[4].toLowerCase()]})${wide}` : `${core}${wide}`
  }
  x = /^claude-(\d+)(?:-(\d))?-(opus|sonnet|haiku)(?:-\d{8})?$/i.exec(base)
  if (x) return `${cap(x[3])} ${x[1]}${x[2] ? `.${x[2]}` : ''}${wide}`
  x = /^gemini-pro-orchestrator(?:-(.+))?$/i.exec(base)
  if (x) return `Orchestrator (${x[1] ? cap(x[1]) : 'Carbon'})`
  x = /^gemini-(\d+(?:\.\d+)?)-([a-z0-9]+)(?:-(low|medium|high|xhigh|max))?$/i.exec(base)
  if (x) return `Gemini ${x[1]} ${cap(x[2])}${x[3] ? ` (${EFFORT_TAG[x[3].toLowerCase()]})` : ''}`
  x = /^gpt-oss-(\d+[bm])(?:-(low|medium|high|xhigh|max))?$/i.exec(base)
  if (x) return `GPT-OSS ${x[1].toUpperCase()}${x[2] ? ` (${EFFORT_TAG[x[2].toLowerCase()]})` : ''}`
  x = /^gpt-(\d+(?:\.\d+)?)-([a-z]+)$/i.exec(base)
  if (x) return `GPT-${x[1]} ${cap(x[2])}`
  x = /^grok-(\d+(?:\.\d+)?)$/i.exec(base)
  if (x) return `Grok ${x[1]}`
  return m
}
// Option text in a <select>: short aliases ("opus") keep the alias beside the version ("Opus 5.5 (opus)"),
// while full model IDs show their readable label without repeating the slug.
export function modelOption(m, labels = null) {
  const lbl = modelLabel(m, labels)
  const short = String(m || '').replace(/\[1m\]$/i, '').toLowerCase()
  if (ALIAS[short] && lbl.toLowerCase() !== m.toLowerCase()) return `${lbl} (${m})`
  return lbl
}
const VALID = /^[A-Za-z0-9][\w.:/@[\]-]{0,99}$/
// What a switch is, as a key and by name: a model, a reasoning level or Codex's speed.
const keyOf = (x) => { const a = x?.asked || x; return a?.model ? `m:${a.model}` : a?.effort ? `e:${a.effort}` : a?.speed ? `s:${a.speed}` : '' }
function switchName(x, data) {
  const a = x?.asked || x
  if (a?.model) return a.model === 'default' ? t('Default') : modelLabel(a.model, data?.labels)
  if (a?.effort) return t('{effort} effort', { effort: levelName(a.effort) })
  if (a?.speed) return t('{speed} speed', { speed: t(SPEED[a.speed] || a.speed) })
  return ''
}
const told = new Set() // restarts already reported on this page: `${paneId} ${at}`

// onSent: the switch command went into the agent's input box (which it clears first).
// account: { label, current, list, onContinue } when it's worth showing (several accounts, or it's
// on one that isn't your usual login); list: the accounts to continue on, with their usage.
// onPicker(picker): open the agent's own model list, { command } (Copilot CLI's /model, sent) or
// { keys } (Amp's Ctrl+S, pressed), and show its Terminal tab, for one Bridge AI can't switch itself
// (server/models.js pickerOf).
// phone: its subagents are picked here too (a computer has their own chip beside it).
export default function ModelChip({ agent, onNote, onSent, account = null, onPicker = null, phone = false }) {
  const pid = encodeURIComponent(agent.paneId)
  const [fast, setFast] = useState(false)
  // Quick while a switch is under way (just over usePoll's 1.5 s sharing, so each one asks); else
  // less often while it stays the same (quiet), as often again once the agent does something. A
  // /model typed in its terminal: the server says so in the fleet (agent.modelSeen, models.js follow),
  // and it's asked for again then.
  const { data, refresh } = usePoll(`/agents/${pid}/model`, fast ? 1600 : 5000, { quiet: fast ? 0 : 30000 })
  const seen = agent.modelSeen || null
  useEffect(() => { if (seen) refresh() }, [seen]) // eslint-disable-line react-hooks/exhaustive-deps
  const [open, setOpen] = useState(false)
  const [panel, setPanel] = useState(null) // the agent picked to hand off to: its confirm panel shows
  const [sending, setSending] = useState(null) // what's being sent ({ model } | { effort } | { speed }), until the server answers
  const wrap = useRef(null)
  const ho = useHandoff(agent, open)
  useHandedNote(agent, onNote)
  const close = () => { setOpen(false); setPanel(null) }
  const started = useRef(null) // a switch made from here: { key, name, t, said }, until it's reported
  const sw = data?.switching
  const live = !!sw && ['queued', 'sent', 'confirm'].includes(sw.state)
  useEffect(() => { setFast(live || !!sending) }, [live, sending])
  useEffect(() => { started.current = null; close() }, [agent.paneId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Say in the chat area how the switch went, once per change.
  useEffect(() => {
    const s = started.current
    if (!s || !sw || keyOf(sw) !== s.key || new Date(sw.at).getTime() < s.t - 5000 || s.said === sw.state) return
    s.said = sw.state
    const name = s.name
    if (sw.state === 'confirm') onNote?.(t('{agent} asks you to confirm the switch to {name}. Answer it in the card above.', { agent: data.label, name }))
    else if (sw.state === 'done') onNote?.(sw.said ? `${sw.said.replace(/\.$/, '')}.` : sw.quiet ? t('Sent. {agent} shows it with its next reply.', { agent: data.label }) : t('Now on {name}.', { name }))
    else if (sw.state === 'failed') onNote?.(t("Didn't switch to {name}: {why}", { name, why: sw.said || t('the agent said no') }))
    else if (sw.state === 'unconfirmed') onNote?.(t('Sent the switch to {name}, with no word back yet. Check the Terminal tab.', { name }))
    if (['done', 'failed', 'unconfirmed'].includes(sw.state)) started.current = null
  }, [sw?.state, sw?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  // Back after a restart on another model (a new pane): say so once.
  useEffect(() => {
    if (data?.mode !== 'restart' || sw?.state !== 'done' || Date.now() - new Date(sw.at).getTime() > 30000) return
    const key = `${agent.paneId} ${sw.at}`
    if (told.has(key)) return
    told.add(key)
    onNote?.(t('Restarted on {name}, with the same conversation.', { name: sw.model === 'default' ? t('its default model') : modelLabel(sw.model) }))
  }, [data?.mode, sw?.state, sw?.at, agent.paneId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-recovered after an unrecognized CLI --model: say so once.
  useEffect(() => {
    const fb = data?.modelFallback
    if (!fb?.from || !fb.at) return
    const key = `fallback:${agent.paneId}:${fb.at}`
    if (told.has(key)) return
    told.add(key)
    onNote?.(t("{agent} didn't recognize {model}, so it started on its default model instead.", { agent: data.label, model: fb.from }))
  }, [data?.modelFallback?.at, agent.paneId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!data || agent.kind === 'shell') return null
  if (data.labels) Object.assign(NAMES, data.labels)
  if (data.named) Object.assign(BEHIND, data.named)
  const switching = sending || (live ? sw : null)
  const lvl = data.level || null
  // No model to show (an agent with no model setting, or one that picks its own and hasn't said): the agent.
  const plainKind = !data.mode || (data.mode === 'fixed' && !data.current)
  const label = switching ? switchName(switching, data) : plainKind ? data.label : modelLabel(data.current, data.labels)
  // Its reasoning level beside the model, as its own footer shows it ("Opus 5.5 · High").
  const levelTag = !switching && !plainKind && lvl?.current ? levelName(lvl.current) : null
  const where = data.source === 'agent' ? t('{agent} reports it', { agent: data.label }) : data.source === 'started' ? t('it started on it') : data.source === 'settings' ? t('your default in Settings') : data.source === 'picked' ? t('you picked it') : data.source === 'switch' ? t('switched from here') : null
  const vars = { agent: data.label, name: switching ? switchName(switching, data) : '', model: [data.current ? modelLabel(data.current, data.labels) : t("{agent}'s default", { agent: data.label }), levelTag && t('{effort} effort', { effort: levelTag })].filter(Boolean).join(', '), where }
  const title = switching ? (sw?.state === 'queued' ? t('Switching to {name} (queued until the agent is free)', vars) : sw?.state === 'confirm' ? t('Switching to {name} (the agent asks you to confirm)', vars) : t('Switching to {name}', vars))
    : plainKind ? t('{agent}. Hand off to another agent', vars)
    : data.mode === 'fixed' ? (where ? t('{agent}, model: {model} ({where}). {agent} picks its model when it starts', vars) : t('{agent}, model: {model}. {agent} picks its model when it starts', vars))
    : where ? t('{agent}, model: {model} ({where})', vars) : t('{agent}, model: {model}', vars)

  // body: { model }, { effort } (its reasoning level) or { speed } (Codex's).
  const pick = async (body) => {
    if (typeof body === 'string') body = { model: body }
    close()
    setSending(body)
    const name = switchName(body, data)
    if (data.mode === 'restart') onNote?.(t('Switching to {name}…', { name: body.model === 'default' ? t('its default model') : name }))
    try {
      const r = await api(`/agents/${pid}/model`, { method: 'POST', body })
      // Restarted: swap this tab/window in place to the resumed pane, carrying the draft and view.
      if (r.restarted) {
        carryDraft(agent.paneId, r.paneId)
        window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: r.paneId, replace: agent.paneId } }))
      } else {
        started.current = { key: keyOf(body), name, t: Date.now() }
        if (!r.queued) onSent?.()
        // (Held for what you typed in its box: it goes once that's sent or cleared, never over it.)
        const said = r.queued && r.reason === "there's something typed in its box" ? t('Held {command}: there\'s something typed in its box. It goes in once that\'s sent or cleared, and shows with your queued messages until then.', { command: r.command })
          : r.queued ? (r.reason && r.reason !== 'working' && r.reason !== 'behind' ? t('Queued {command}. It goes in when {agent} is free ({reason}).', { command: r.command, agent: data.label, reason: heldWhy(r.reason) }) : t('Queued {command}. It goes in when {agent} is free.', { command: r.command, agent: data.label })) : t('Sent {command}', { command: r.command })
        // Something already typed in its box was cleared to make room: said, as a message says it.
        onNote?.(r.cleared ? `${said} ${t('Cleared "{text}" that was already typed in the agent\'s input box', { text: r.cleared.length > 60 ? `${r.cleared.slice(0, 60)}…` : r.cleared })}` : said)
      }
      refresh()
    } catch (e) { onNote?.(e.message) } finally { setSending(null) }
  }

  return (
    <span className="model-wrap" ref={wrap}>
      <button type="button" className={`model-chip ${open ? 'on' : ''} ${switching ? 'busy' : ''}`} aria-haspopup="menu" aria-expanded={open}
        aria-label={plainKind ? (account ? t('{agent}, on {account}. Hand off to another agent', { agent: data.label, account: account.label }) : t('{agent}. Hand off to another agent', { agent: data.label }))
          : !account ? t('{agent}, model: {model}. Change model, or hand off', { agent: data.label, model: label })
          : account.list.length > 1 ? t('{agent}, model: {model}, on {account}. Change model or account, or hand off', { agent: data.label, model: label, account: account.label })
          : t('{agent}, model: {model}, on {account}. Change model, or hand off', { agent: data.label, model: label, account: account.label })} title={account ? t('{title}. On the {account} account', { title, account: account.label }) : title}
        onClick={() => (open ? close() : setOpen(true))} onKeyDown={(e) => {
          if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !open) { e.preventDefault(); setOpen(true) }
          if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close() }
        }}>
        {switching ? <Icon name="refresh" size={12} className="spin" /> : <AgentIcon kind={agent.kind} size={14} name={data.label} className="mc-mark" />}
        <span className="mc-name">{label}</span>
        {levelTag && <span className="mc-level">{levelTag}</span>}
        {account && <span className="mc-acct"><Icon name="users" size={11} /><span>{account.label}</span></span>}
        <Icon name="down" size={11} className="mc-caret" />
      </button>
      {open && (panel?.subagents
        ? <SubagentSessionPanel agent={agent} anchor={wrap} onNote={onNote} onBack={() => setPanel(null)} onClose={close} />
        : panel
        ? <HandoffPanel agent={agent} view={ho.view} target={panel.target} initialModel={panel.model || ''} anchor={wrap} onBack={() => setPanel(null)} onClose={close} onNote={onNote} />
        : <ModelMenu data={data} agent={agent} anchor={wrap} onPick={pick} onClose={close} onPicker={data.picker && onPicker ? () => { close(); onPicker(data.picker) } : null}
          subagents={phone && subagentsRow(agent) ? { ...subagentsRow(agent), onOpen: () => setPanel({ subagents: true }) } : null}
          account={account?.list.length > 1 ? account : null} onAccount={(a) => { close(); account.onContinue(a) }}
          handoff={<HandoffSection view={ho.view} error={ho.error} onPick={(target, model = '') => setPanel({ target, model })} separate />} />)}
    </span>
  )
}

// The menu, in the style of the account switcher: Default first, the agent's models, Other…; then
// its accounts, to continue the conversation on another.
function ModelMenu({ data, agent, anchor, onPick, onClose, account = null, onAccount, handoff = null, onPicker = null, subagents = null }) {
  const ref = useRef(null)
  const [other, setOther] = useState(null) // the typed name while "Other…" is open
  // More of the menu above or below what shows (it's taller than the room): a fade at that edge,
  // so it plainly scrolls.
  const [more, setMore] = useState({ up: false, down: false })
  const edges = () => {
    const el = ref.current
    if (!el) return
    const up = el.scrollTop > 2
    const down = el.scrollHeight - el.clientHeight - el.scrollTop > 2
    setMore((m) => (m.up === up && m.down === down ? m : { up, down }))
  }
  useLayoutEffect(edges)
  const restart = data.mode === 'restart'
  // Restarting waits for a quiet agent with a conversation to resume.
  const blocked = restart && (agent.status === 'working' ? t('It\'s working. Restarting waits until it\'s done (or press Stop).')
    : agent.status === 'blocked' ? t('It\'s waiting on you. Answer it first.')
    : !data.canResume ? t('It can restart on another model once it has a conversation to resume.') : null)
  const items = () => [...(ref.current?.querySelectorAll('[data-item]:not(:disabled)') || [])]
  const back = () => anchor?.current?.querySelector('[aria-haspopup]')?.focus()
  // As tall as there's room for above the message box, inside the agent's panel.
  useLayoutEffect(() => {
    const el = ref.current
    const box = el?.closest('.pane')
    if (!el || !box) return
    const room = el.getBoundingClientRect().bottom - Math.max(0, box.getBoundingClientRect().top) - 8
    el.style.maxHeight = `${Math.max(160, Math.min(460, room))}px`
    edges()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // The ticked item, else the first; with every item off (it's busy), the menu itself, so Esc still closes it.
    ;(ref.current?.querySelector('[data-item][aria-checked="true"]:not(:disabled)') || items()[0] || ref.current)?.focus()
    const down = (e) => {
      if (e.target.closest?.('.mf-flyout')) return
      if (!ref.current?.contains(e.target) && !anchor?.current?.contains(e.target)) onClose()
    }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const onKeyDown = (e) => {
    if (e.target.tagName === 'INPUT' && e.key !== 'Escape') return
    const list = items()
    const i = list.indexOf(document.activeElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      list[e.key === 'Home' ? 0 : list.length - 1]?.focus()
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation()
      if (other != null) { setOther(null); requestAnimationFrame(() => ref.current?.focus()); return }
      onClose(); back()
    } else if (e.key === 'Tab') onClose()
  }
  const verb = restart ? t('Restart on') : null
  // One line each: the name, and what it is on the right. wide: the description goes under it.
  const row = (m, name, desc, key = m, wide = false) => (
    <button type="button" key={key} data-item role="menuitemradio" aria-checked={data.checked === m} className={`acct-item model-item ${wide ? 'auto' : ''}`} disabled={!!blocked} onClick={() => onPick(m)}
      title={restart ? t('Restart {agent} on {name}, with the same conversation', { agent: data.label, name }) : desc && !wide ? t('Switch to {name} ({desc})', { name, desc }) : t('Switch to {name}', { name })}>
      <span className="acct-check">{data.checked === m && <Icon name="check" size={13} />}</span>
      <span className="acct-main">
        <span className="acct-name">{verb ? <><span className="muted mc-verb">{verb}</span> {name}</> : name}</span>
        {wide && desc && <span className="acct-desc">{desc}</span>}
      </span>
      {!wide && desc ? <span className={`model-desc ${/\s/.test(desc) ? '' : 'id'}`}>{desc}</span> : <span />}
    </button>
  )
  const models = data.models.filter((m) => m !== 'default')
  // What it's on, when it isn't in the list (a restart would only start it again on the same one).
  const current = !restart && data.current && !models.includes(data.current) && data.current !== data.checked ? data.current : null
  const typed = (other || '').trim()
  const okName = VALID.test(typed)
  const chatGroups = useMemo(() => (data.kind === 'chat' && data.chatItems?.length ? groupChatModels(data.chatItems, data.checked) : null), [data.kind, data.chatItems, data.checked])
  const cliGroups = useMemo(() => (data.kind !== 'chat' ? groupCliModels(data.kind, models, data.labels, data.checked, modelLabel) : null), [data.kind, models, data.labels, data.checked])
  const useFlyout = !!(chatGroups?.length || cliGroups?.length)
  const switches = data.mode === 'switch' || data.mode === 'restart'
  const defaultRow = data.canDefault && row('default', t('Default (recommended)'), restart ? t('{agent} picks, as when you start it yourself', { agent: data.label })
    : BEHIND.default ? t("{agent}'s default for your account, {name} now", { agent: data.label, name: modelLabel(BEHIND.default) }) : t("{agent}'s default for your account", { agent: data.label }), 'default', true)
  // A chat's Auto: your smartest model first, the next at a limit or offline (chatagent.js).
  const autoRow = data.kind === 'chat' && data.auto && row('auto', t('Auto'), autoSays(data.auto), 'auto', true)
  // What's picked, when it isn't in the list (a model typed by name): its own row. (Auto has its own, first.)
  const pickedRow = data.checked !== 'default' && !models.includes(data.checked) && data.checked !== current && !(autoRow && data.checked === 'auto')
    && row(data.checked, modelLabel(data.checked, data.labels), modelLabel(data.checked, data.labels) !== data.checked ? data.checked : null, `pick:${data.checked}`)
  return (
    <div className={`acct-pop model-pop ${more.up ? 'more-up' : ''} ${more.down ? 'more-down' : ''}`} ref={ref} role="menu" tabIndex={-1} aria-label={switches ? t('{agent} model', { agent: data.label }) : data.label} onKeyDown={onKeyDown} onScroll={edges}>
      {data.mode === 'fixed' && <>
        <div className="acct-sec" aria-hidden="true">{t('{agent} model', { agent: data.label })}</div>
        <p className="model-note muted">{data.current ? t('On {name}. {agent} picks its model when it starts.', { name: modelLabel(data.current, data.labels), agent: data.label }) : t('{agent} picks its model when it starts.', { agent: data.label })}</p>
      </>}
      {/* One Bridge AI can't switch itself: its own model list, in its terminal; or why not. */}
      {!switches && <>
        {data.mode !== 'fixed' && <div className="acct-sec" aria-hidden="true">{t('{agent} model', { agent: data.label })}</div>}
        {data.picker && onPicker ? <>
          <button type="button" data-item role="menuitem" className="acct-item plain mc-picker" onClick={onPicker}
            title={data.picker.command ? t('Send {command} to {agent} and open its Terminal tab', { command: data.picker.command, agent: data.label }) : t('Press {keys} in {agent} and open its Terminal tab', { keys: data.picker.label, agent: data.label })}>
            <span className="acct-check"><Icon name="terminal" size={13} /></span>
            <span className="acct-main"><span className="acct-name">{data.picker.command ? t('Choose in its {command}', { command: data.picker.command }) : t('Choose in its model list ({keys})', { keys: data.picker.label })}</span></span>
          </button>
          <p className="model-note muted">{t('{agent} switches its model with its own list, in its Terminal tab. Bridge AI can\'t switch it from here.', { agent: data.label })}</p>
        </> : <p className="model-note muted mc-cant">{t('{agent} picks its own model. Bridge AI can\'t change it from here.', { agent: data.label })}</p>}
      </>}
      {switches && <>
      <div className="acct-sec" aria-hidden="true">{data.kind === 'chat' ? t('Which model answers') : t('{agent} model', { agent: data.label })}</div>
      {blocked && <p className="model-note">{blocked}</p>}
      {useFlyout ? (
        <ModelFlyout
          groups={chatGroups || cliGroups}
          selectedId={data.checked}
          onSelect={onPick}
          disabled={!!blocked}
          verb={verb}
          header={defaultRow || autoRow}
          onSearch={data.kind === 'chat' ? (q) => api(`/chat/models?q=${encodeURIComponent(q)}`).then((r) => r.models || []) : null}
          ariaLabel={t('{agent} model', { agent: data.label })}
          footer={<>
            {current && row(current, modelLabel(current, data.labels), modelLabel(current, data.labels) !== current ? t('{model}, on now', { model: current }) : t('on now'), `now:${current}`)}
            {pickedRow}
          </>}
        />
      ) : (
        <>
          {defaultRow || autoRow}
          {models.map((m) => row(m, modelLabel(m, data.labels), (HINT[m] && t(HINT[m])) || (modelLabel(m, data.labels) !== m ? m : null)))}
          {current && row(current, modelLabel(current, data.labels), modelLabel(current, data.labels) !== current ? t('{model}, on now', { model: current }) : t('on now'), `now:${current}`)}
          {pickedRow}
        </>
      )}
      <div className="acct-sep" role="separator" />
      {other == null ? (
        <button type="button" data-item role="menuitem" className="acct-item plain" disabled={!!blocked} onClick={() => setOther('')}>
          <span className="acct-check"><Icon name="edit" size={13} /></span><span className="acct-main"><span className="acct-name">{t('Other…')}</span></span>
        </button>
      ) : (
        <form className="model-other" onSubmit={(e) => { e.preventDefault(); if (okName) onPick(typed) }}>
          <input autoFocus value={other} onChange={(e) => setOther(e.target.value)} placeholder={data.kind === 'claude' ? t('A model name, like claude-sonnet-5-5') : t('A model name')} aria-label={t('Model name')} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
          <button className="btn small primary" disabled={!okName}>{restart ? t('Restart') : t('Switch')}</button>
        </form>
      )}
      {other != null && typed && !okName && <p className="model-note">{t('Letters, numbers and . _ - : / @ [ ] only.')}</p>}
      {data.level && <Levels data={data} onPick={onPick} />}
      <p className="model-note muted">{restart
        ? t("{agent} can't switch while it runs, so it restarts on the model and picks up the same conversation.", { agent: data.label })
        : data.kind === 'claude' ? t('Sent as /model and /effort, as if typed in its terminal. Claude Code keeps them as your default (Max: this session).')
        : data.kind === 'codex' ? t('Sent as /model, as if typed in its terminal. For this session only.')
        : data.kind === 'agy' ? t('Sent as /model and /effort, as if typed in its terminal. It keeps them as your default.')
        : data.kind === 'aider' ? t('Sent as /model, like typing it in the terminal.') : t('Sent as its switch command, like typing it in the terminal.')}</p>
      </>}
      {account && <>
        <div className="acct-sep" role="separator" />
        <div className="acct-sec" aria-hidden="true">{t('{agent} account', { agent: data.label })}</div>
        {/* Stopped at its limit, it's done for now, though its screen can still show it working. */}
        {agent.status === 'working' && !account.atLimit && <p className="model-note">{t("It's working. Another account can pick it up once it's done (or press Stop).")}</p>}
        {account.atLimit && <p className="model-note">{t('It stopped at its usage limit. Another account can pick it up now, where it stopped.')}</p>}
        {account.list.map((a) => {
          const on = a.id === account.current
          return (
            <button type="button" key={a.id} data-item role="menuitemradio" aria-checked={on} className="acct-item" disabled={on || (agent.status === 'working' && !account.atLimit)} onClick={() => onAccount(a)}
              title={on ? t('This conversation is on {account}', { account: nameOf(a) }) : t('Continue this conversation on {account}', { account: nameOf(a) })}>
              <span className="acct-check">{on && <Icon name="check" size={13} />}</span>
              <span className="acct-main"><AcctName a={a} /></span>
              <Left a={a} slots={slotsOf(account.list)} />
            </button>
          )
        })}
        <p className="model-note muted">{t('Another account picks up this conversation where it is: {agent} starts again signed in as it.', { agent: data.label })}</p>
      </>}
      {/* A phone's way to its subagents (SubagentModelsPicker.jsx): their panel, in this one's place. */}
      {subagents && <>
        <div className="acct-sep" role="separator" />
        <div className="acct-sec" aria-hidden="true">{t('Subagents')}</div>
        <button type="button" data-item role="menuitem" className="acct-item plain mc-subagents" onClick={subagents.onOpen}
          title={t('Hand parts of the job to your other agents')}>
          <span className="acct-check"><Icon name="layers" size={13} /></span>
          <span className="acct-main"><span className="acct-name">{subagents.label}</span>{!subagents.on && <span className="acct-desc">{t('Hand parts of the job to your other agents')}</span>}</span>
          <Icon name="chevron" size={12} />
        </button>
      </>}
      {handoff}
    </div>
  )
}

// Its reasoning level, beside its models, as its own /model offers it (the levels it has for the
// model it's on: server/models.js levelOf, src/recommended.js effortsFor), and Codex's speed. What
// it's on is ticked; when that can't be read, it says so rather than tick what it was.
function Levels({ data, onPick }) {
  const lv = data.level
  const levels = lv.levels || []
  const on = lv.current
  const seg = (items, cur, name, pick, title) => (
    <div className="mc-levels" role="group" aria-label={name}>
      {items.map((x) => (
        <button type="button" key={x} data-item data-level={x} role="menuitemradio" aria-checked={cur === x} aria-label={x in SPEED ? t(SPEED[x]) : levelName(x)} className={`mc-lvl ${cur === x ? 'on' : ''}`} onClick={() => pick(x)} title={title(x)}>
          {cur === x && <Icon name="check" size={11} />}<span>{x in SPEED ? t(SPEED[x]) : SHORT[x] || levelName(x)}</span>
        </button>
      ))}
    </div>
  )
  // Where its level comes from, when it isn't plain to see: one it can't report, a change made in
  // its terminal Bridge AI can't read, or its own default.
  const says = lv.unsure ? t('Changed in its terminal with its own list: {agent} doesn\'t say which level it picked. Pick one here to set it.', { agent: data.label })
    : !on && lv.dflt ? t('On its own setting ({effort} for this model, unless you changed it).', { effort: levelName(lv.dflt) })
    : !on ? t('On its own setting, which {agent} doesn\'t report.', { agent: data.label })
    : lv.reads === 'reply' ? t('{agent} records its level with each reply: one changed in its terminal shows here after its next reply.', { agent: data.label })
    : null
  return <>
    <div className="acct-sep" role="separator" />
    <div className="acct-sec" aria-hidden="true">{t('Effort')}</div>
    {levels.length ? seg(levels, on, t('Effort'), (x) => onPick({ effort: x }), (x) => [levelName(x), effortNote(data.kind, x), lv.dflt === x ? t('{agent}\'s default for this model.', { agent: data.label }) : ''].filter(Boolean).join(' '))
      : <p className="model-note muted">{t('This model has no effort setting.')}</p>}
    {says && <p className="model-note muted mc-level-note">{says}</p>}
    {lv.speeds && <>
      <div className="acct-sec" aria-hidden="true">{t('Speed')}</div>
      {seg(lv.speeds, lv.speed, t('Speed'), (x) => onPick({ speed: x }), (x) => (x === 'fast' ? t('Faster replies, using your limits faster.') : t('Its usual speed.')))}
    </>}
  </>
}

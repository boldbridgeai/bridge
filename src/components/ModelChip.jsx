import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import { AgentIcon } from './settings/ProviderIcon.jsx'
import { api, usePoll } from '../api.js'
import { ChatOpen } from '../lazy.jsx'
import { HandoffPanel, useHandoff, useHandedNote } from './Handoff.jsx'
import { AcctDot } from './AccountMenu.jsx'
import { carryDraft } from './Composer.jsx'
import { EFFORT_LABEL } from '../recommended.js'
import { chatRows, learnNames, modelLabel, rowOf } from '../models.js'
import { localTitle } from './models/LocalAgent.jsx'
import { SubagentSessionPanel, subagentsRow } from './SubagentModelsPicker.jsx'
import { t, tx } from '../i18n/index.js'
import './modellevels.css'

// Why a message is held (server/promptsafe.js says it in English), in your language.
export function heldWhy(reason) {
  const s = String(reason || '')
  let m
  if (s === 'a question is waiting for your answer') return t('a question is waiting for your answer')
  if (s === 'a question came up for your answer') return t('a question came up for your answer')
  if (s === 'it may be asking you something') return t('it may be asking you something')
  if (s === 'its screen can\'t be read just now') return t('its screen can\'t be read just now')
  if (s === 'another message is in its box') return t('another message is in its box')
  if (s === 'there\'s something typed in its box') return t('there\'s something typed in its box')
  if (s === 'its screen keeps changing') return t('its screen keeps changing')
  if (s === 'a menu or dialog is open') return t('a menu or dialog is open')
  if ((m = /^"(.+)" is open$/.exec(s))) return t('"{title}" is open', { title: m[1] })
  if ((m = /^a menu is open \((.*)\)$/.exec(s))) return t('a menu is open ({hint})', { hint: m[1] })
  return s
}

// The model button in the message box: which agent, model, effort and account this is, and the picker
// (picker/ChatOpen.jsx) to switch the model, continue the conversation on another account, or hand
// the work to another agent (Handoff.jsx). Claude Code, Codex and Antigravity CLI switch in place with their own /model (and
// /effort), sent like a message, and offer what it offers: their models, the reasoning level beside
// them, and Codex's speed; agents that can't restart on the new model with the same conversation.
// What it's on is read from the agent as it goes, so a /model typed in its terminal shows here
// too. The server does the work (server/models.js, server/handoff.js); this shows it and says how
// it went.

// A reasoning level by name ("Extra high"), and Codex's speeds.
export const levelName = (l) => (EFFORT_LABEL[l] ? t(EFFORT_LABEL[l]) : l)
export const SPEED = { standard: tx('Standard'), fast: tx('Fast') }
// Models by name are src/models.js's: one name for each, everywhere.
export { modelLabel }
export const modelOption = modelLabel
// What a switch is, as a key and by name: a model, a reasoning level or Codex's speed.
const keyOf = (x) => { const a = x?.asked || x; return a?.model ? `m:${a.model}` : a?.effort ? `e:${a.effort}` : a?.speed ? `s:${a.speed}` : '' }
function switchName(x, data) {
  const a = x?.asked || x
  if (a?.model) return a.model === 'default' ? (data?.stands?.default ? nameIn(data, data.stands.default) : t('its usual model')) : nameIn(data, a.model)
  if (a?.effort) return t('{effort} effort', { effort: levelName(a.effort) })
  if (a?.speed) return t('{speed} speed', { speed: t(SPEED[a.speed] || a.speed) })
  return ''
}
// A model of this agent's by name: a chat's from its list, any other's as it's named everywhere.
export function nameIn(data, id) {
  if (id === 'auto') return t('Auto')
  return (data?.kind === 'chat' && rowOf(chatRows(data.chatItems), id)?.name) || modelLabel(id, data?.kind === 'chat' ? null : data?.labels)
}
const told = new Set() // restarts already reported on this page: `${paneId} ${at}`

// onSent: the switch command went into the agent's input box (which it clears first).
// account: { label, current, list, onContinue } when it's worth showing (several accounts, or it's
// on one that isn't your usual login); list: the accounts to continue on, with their usage.
// onPicker(picker): open the agent's own model list, { command } (Copilot CLI's /model, sent) or
// { keys } (Amp's Ctrl+S, pressed), and show its Terminal tab, for one Bridge AI can't switch itself
// (server/models.js pickerOf).
// Its subagents are picked here too; on a computer, one with some picked has their own chip beside it.
export default function ModelChip({ agent, onNote, onSent, account = null, onPicker = null, phone = false }) {
  const pid = encodeURIComponent(agent.paneId)
  const [fast, setFast] = useState(false)
  // Quick while a switch is under way (just over usePoll's 1.5 s sharing, so each one asks); else
  // less often while it stays the same (quiet), as often again once the agent does something. A
  // /model typed in its terminal: the server says so in the fleet (agent.modelSeen, models.js follow),
  // and it's asked for again then.
  const { data, refresh } = usePoll(`/agents/${pid}/model`, fast ? 1600 : 5000, { quiet: fast ? 0 : 30000 })
  const seen = agent.modelSeen || null
  const onIt = account?.list?.find((a) => a.id === account.current) || null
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
    onNote?.(t('Restarted on {name}, with the same conversation.', { name: sw.model === 'default' ? t('its default model') : nameIn(data, sw.model) }))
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

  useMemo(() => { if (data && data.kind !== 'chat') learnNames(data) }, [data])
  if (!data || agent.kind === 'shell') return null
  const switching = sending || (live ? sw : null)
  const lvl = data.level || null
  // No model to show (an agent with no model setting, or one that picks its own and hasn't said): the agent.
  // On its own default, and it hasn't said which that is yet: the one it stands for.
  const now = data.current || data.stands?.default || null
  const plainKind = !data.mode || !now
  const label = switching ? switchName(switching, data) : plainKind ? data.label : nameIn(data, now)
  // Its reasoning level beside the model, as its own footer shows it ("Opus 5.5 · High").
  const levelTag = !switching && !plainKind && lvl?.current ? levelName(lvl.current) : null
  const where = data.source === 'agent' ? t('{agent} reports it', { agent: data.label }) : data.source === 'started' ? t('it started on it') : data.source === 'settings' ? t('your default in Settings') : data.source === 'picked' ? t('you picked it') : data.source === 'switch' ? t('switched from here') : null
  const vars = { agent: data.label, name: switching ? switchName(switching, data) : '', model: [now ? nameIn(data, now) : t("{agent}'s default", { agent: data.label }), levelTag && t('{effort} effort', { effort: levelTag })].filter(Boolean).join(', '), where }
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
      <button type="button" className={`model-chip ${open ? 'on' : ''} ${switching ? 'busy' : ''}`} aria-haspopup="dialog" aria-expanded={open}
        aria-label={plainKind ? (account ? t('{agent}, on {account}. Hand off to another agent', { agent: data.label, account: account.label }) : t('{agent}. Hand off to another agent', { agent: data.label }))
          : !account ? t('{agent}, model: {model}. Change model, or hand off', { agent: data.label, model: label })
          : account.list.length > 1 ? t('{agent}, model: {model}, on {account}. Change model or account, or hand off', { agent: data.label, model: label, account: account.label })
          : t('{agent}, model: {model}, on {account}. Change model, or hand off', { agent: data.label, model: label, account: account.label })} title={agent.local ? `${title}. ${localTitle()}` : account ? t('{title}. On the {account} account', { title, account: account.label }) : title}
        onClick={() => (open ? close() : setOpen(true))} onKeyDown={(e) => {
          if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !open) { e.preventDefault(); setOpen(true) }
          if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); close() }
        }}>
        {switching ? <Icon name="refresh" size={12} className="spin" /> : <AgentIcon kind={agent.kind} size={14} name={data.label} className="mc-mark" />}
        <span className="mc-name">{label}</span>
        {levelTag && <span className="mc-level">{levelTag}</span>}
        {/* (On a model of this computer's: that, in place of an account.) */}
        {agent.local && <span className="mc-acct mc-here"><Icon name="laptop" size={11} /><span>{t('On this computer')}</span></span>}
        {account && <span className="mc-acct">{onIt ? <AcctDot a={onIt} /> : <Icon name="users" size={11} />}<span>{account.label}</span></span>}
        <Icon name="down" size={11} className="mc-caret" />
      </button>
      {open && (panel?.subagents
        ? <SubagentSessionPanel agent={agent} anchor={wrap} onNote={onNote} onBack={() => setPanel(null)} onClose={close} />
        : panel
        ? <HandoffPanel agent={agent} view={ho.view} target={panel.target} initialModel={panel.model || ''} initialAccount={panel.account || null} anchor={wrap} onBack={() => setPanel(null)} onClose={close} onNote={onNote} />
        : <ChatOpen data={data} agent={agent} anchor={wrap} onPick={pick} onClose={close} onPicker={data.picker && onPicker ? () => { close(); onPicker(data.picker) } : null}
          account={account} onAccount={(a, o) => { close(); account.onContinue(a, o) }} ho={ho} onHandoff={setPanel}
          subagents={subagentsRow(agent) ? { ...subagentsRow(agent), onOpen: () => setPanel({ subagents: true }) } : null} />)}
    </span>
  )
}

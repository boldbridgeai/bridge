import { useRef } from 'react'
import Icon from '../Icon.jsx'
import { AgentIcon } from '../settings/ProviderIcon.jsx'
import { LaunchOpen } from '../../lazy.jsx'
import { rowsFor, usePickerData } from './data.js'
import { AcctDot, nameOf } from '../AccountMenu.jsx'
import { launchEffort } from '../Recommended.jsx'
import { defaultEffort, effortsFor, EFFORT_LABEL, suggestEffort, agyParts } from '../../recommended.js'
import { chatModelName, modelLabel, modelToStart, rowOf } from '../../models.js'
import { t } from '../../i18n/index.js'
import './pickerButton.css'

// What a new agent starts on, in Home's message box and in New Agent: the agent, its account, its
// model and its effort, on one button that says them all, and the picker behind it (ModelPicker.jsx).
//
// value: what you picked: { kind, model ('' for what it starts with anyway), account (null: its
// space's own, else your default for that agent), effort (null: as suggested from the message, else
// the usual), models: { kind: model } picked for each agent before }. spaces: the accounts of the
// space it goes in (spaceaccounts.js), by agent.
// useLaunch() works out what that comes to: what starts (send), and what to say about it (say).

// Auto in a chat with any model: what it does with the models you have now (server/chatagent.js).
export function autoSays(auto) {
  const first = auto?.first && chatModelName(auto.first)
  const local = auto?.local && chatModelName(auto.local)
  if (!first) return t('Your smartest model first')
  if (auto.first.id === auto.local?.id) return t('{model}, on this computer', { model: first })
  return local ? t('{model} first, then {local} on this computer at a limit or offline', { model: first, local }) : t('{model} first, then your next model at a limit')
}
export const levelName = (l) => (EFFORT_LABEL[l] ? t(EFFORT_LABEL[l]) : l)
export const levelShort = (l) => (l === 'xhigh' ? 'XHigh' : levelName(l))

export function useLaunch({ value, text = '', files = true, spaces = null, enabled = true, open = false }) {
  const kind = value.kind
  const data = usePickerData({ open, kind, chat: kind === 'chat' || /^(ollama|lmstudio|bridge):/.test(value.model || ''), enabled })
  const any = kind === 'chat'
  const info = any ? null : data.kinds?.find((k) => k.kind === kind) || null
  const label = any ? t('Any model') : info?.label || kind
  const models = data.infos[kind] || null
  // Any model: the one picked, while it's still there, else Auto or the first.
  const usable = (data.chatRows || []).filter((r) => !files || r.via !== 'sign-in')
  const chatModel = value.model === 'auto' && usable.length ? 'auto' : rowOf(usable, value.model)?.id || usable[0]?.id || ''
  // An agent: the one picked for it, else the one in Settings › Agents, else its own default.
  const picked = any ? chatModel : value.model || ''
  const usual = any ? '' : data.config?.models?.[kind] || ''
  const own = models?.stands?.default || ''
  const model = picked || usual || own
  const localPick = (!any && picked && usable.find((r) => r.local && r.id === picked)) || null // an agent on a model on this computer
  const rows = any ? null : rowsFor(data, kind, [localPick ? null : picked, usual])
  const row = rows && rowOf(rows, model)
  const full = row?.id || model
  const list = models?.models || info?.models || null
  // Its effort: picked, else suggested from the message, else the usual, else where the model starts.
  const takes = !!info?.effort && !localPick
  const levels = takes ? effortsFor(kind, full || null, list) : []
  const effort = takes ? launchEffort(text, value.effort, kind, full || null) : undefined
  const suggested = takes && !value.effort ? suggestEffort(text) : null
  const usualLevel = data.config?.efforts?.[kind] || agyParts(kind === 'agy' ? model : '').level || null
  const level = (effort && effort !== 'default' ? effort : null) || (levels.includes(usualLevel) ? usualLevel : null) || defaultEffort(kind, full || null) || (kind === 'agy' ? agyParts(row?.id).level : null)
  // Its account: picked for this one, else its space's, else your default for that agent.
  const group = data.groups.find((g) => g.kind === kind) || null
  const space = spaces?.[kind] || null
  const accounts = group && group.accounts.length > 1 ? group.accounts : null
  const setting = value.account || space?.id || group?.setting || null
  const auto = setting === 'auto'
  const account = accounts && !localPick ? accounts.find((a) => a.id === (auto ? group.pick : setting)) || accounts.find((a) => a.isDefault) || accounts[0] : null
  const name = any ? (chatModel === 'auto' ? t('Auto') : chatModel ? rowOf(usable, chatModel).name : t('Choose a model')) : localPick ? localPick.name : model ? row?.name || modelLabel(full, models?.labels) : label
  const says = [
    any ? (chatModel ? name : null) : model ? t('{agent}, model: {model}', { agent: label, model: name }) : label,
    level && !any ? t('{effort} effort', { effort: levelName(level) }) : null, account ? t('on {account}', { account: nameOf(account) }) : null,
  ].filter(Boolean).join(', ')
  return {
    data, kind, any, label, info, usable, rows, files, value, picked, model, usual, own, localPick, group, accounts, setting, auto, account, space, spaces, levels, level, effort, suggested, name, says, text,
    ready: any ? !!data.chatRows : !!data.kinds,
    // What a start sends: only what's picked or suggested, as what it starts with otherwise is the server's to know.
    send: any ? { model: chatModel } : {
      ...(picked ? { model: modelToStart(kind, picked, effort && effort !== 'default' ? effort : null, list || []) } : {}),
      ...(value.account ? { account: value.account } : {}), ...(effort ? { effort } : {}),
    },
  }
}

// The button and its picker. pick: useLaunch()'s; onPick(patch) changes the value. only(kind): the
// agents offered. open, setOpen: whether it shows, kept by what it's in (useLaunch asks for more then).
export default function LaunchPicker({ pick: p, onPick, open, setOpen, only = null, className = '', long = false }) {
  const wrap = useRef(null)
  return (
    <span className="mpk-wrap" ref={wrap}>
      <button type="button" className={`mpk-btn ${className}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} title={p.says} aria-label={t('{what}. Change the agent, model, effort or account', { what: p.says || t('Choose a model') })}
        onKeyDown={(e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) { e.preventDefault(); setOpen(true) } }}>
        {p.any ? <Icon name={p.usable.find((r) => r.id === p.picked)?.local ? 'laptop' : 'layers'} size={15} /> : <AgentIcon kind={p.kind} size={long ? 18 : 15} name={p.label} />}
        {long && !p.any && p.model && <span className={`mpk-btn-agent${p.localPick ? ' keep' : ''}`}>{p.label}</span>}
        <span className="mpk-btn-name">{p.name}</span>
        {p.level && !p.any && <span className="mpk-btn-level">{levelShort(p.level)}</span>}
        {p.account && <span className="mpk-btn-acct"><AcctDot a={p.account} />{p.auto ? t('Auto, {account} now', { account: nameOf(p.account) }) : nameOf(p.account)}</span>}
        <Icon name="down" size={11} className="mpk-caret" />
      </button>
      {open && <LaunchOpen p={p} onPick={onPick} only={only} anchor={wrap} onClose={() => setOpen(false)} />}
    </span>
  )
}

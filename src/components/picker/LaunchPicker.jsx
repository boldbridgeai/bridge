import { useRef } from 'react'
import Icon from '../Icon.jsx'
import { AgentIcon } from '../settings/ProviderIcon.jsx'
import ModelPicker from './ModelPicker.jsx'
import { addSource, agentSources, LimitLine, modelSources, rowsFor, usePickerData } from './sources.jsx'
import { nameOf } from '../AccountMenu.jsx'
import { launchEffort } from '../Recommended.jsx'
import { defaultEffort, effortNote, effortsFor, EFFORT_LABEL, suggestEffort, agyParts } from '../../recommended.js'
import { chatModelName, modelLabel, modelToStart, rowOf } from '../../models.js'
import { t } from '../../i18n/index.js'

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
const levelName = (l) => (EFFORT_LABEL[l] ? t(EFFORT_LABEL[l]) : l)
export const levelShort = (l) => (l === 'xhigh' ? 'XHigh' : levelName(l))

export function useLaunch({ value, text = '', files = true, spaces = null, enabled = true, open = false }) {
  const kind = value.kind
  const data = usePickerData({ open, kind, chat: kind === 'chat', enabled })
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
  const rows = any ? null : rowsFor(data, kind, [picked, usual])
  const row = rows && rowOf(rows, model)
  const full = row?.id || model
  const list = models?.models || info?.models || null
  // Its effort: picked, else suggested from the message, else the usual, else where the model starts.
  const takes = !!info?.effort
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
  const account = accounts ? accounts.find((a) => a.id === (auto ? group.pick : setting)) || accounts.find((a) => a.isDefault) || accounts[0] : null
  const name = any ? (chatModel === 'auto' ? t('Auto') : chatModel ? rowOf(usable, chatModel).name : t('Choose a model')) : model ? row?.name || modelLabel(full, models?.labels) : label
  const says = [
    any ? (chatModel ? name : null) : model ? t('{agent}, model: {model}', { agent: label, model: name }) : label,
    level && !any ? t('{effort} effort', { effort: levelName(level) }) : null, account ? t('on {account}', { account: nameOf(account) }) : null,
  ].filter(Boolean).join(', ')
  return {
    data, kind, any, label, info, usable, rows, files, value, picked, model, usual, own, group, accounts, setting, auto, account, space, spaces, levels, level, effort, suggested, name, says, text,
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
    <span className="mp-wrap" ref={wrap}>
      <button type="button" className={`mp-btn ${className}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)} title={p.says} aria-label={t('{what}. Change the agent, model, effort or account', { what: p.says || t('Choose a model') })}
        onKeyDown={(e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) { e.preventDefault(); setOpen(true) } }}>
        {p.any ? <Icon name={p.usable.find((r) => r.id === p.picked)?.local ? 'laptop' : 'layers'} size={15} /> : <AgentIcon kind={p.kind} size={long ? 18 : 15} name={p.label} />}
        {long && !p.any && p.model && <span className="mp-btn-agent">{p.label}</span>}
        <span className="mp-btn-name">{p.name}</span>
        {p.level && !p.any && <span className="mp-btn-level">{levelShort(p.level)}</span>}
        {p.account && <span className="mp-btn-acct">{p.auto ? t('Auto, {account} now', { account: nameOf(p.account) }) : nameOf(p.account)}</span>}
        <Icon name="down" size={11} className="mp-caret" />
      </button>
      {open && <Open p={p} onPick={onPick} only={only} anchor={wrap} onClose={() => setOpen(false)} />}
    </span>
  )
}

function Open({ p, onPick, only, anchor, onClose }) {
  const { data, files } = p
  const done = () => { onClose(); anchor.current?.querySelector('[aria-haspopup]')?.focus() }
  // An account changes only when another is picked: the one it's on already stays its space's, or
  // Auto's, and the one it would start on anyway isn't a pick at all.
  const usualOf = (kind, group) => { const x = p.spaces?.[kind]?.id || group.setting; return x === 'auto' ? group.pick : x }
  const accountFor = (kind, a, group) => {
    if (kind === p.kind && (!a || !group || group.accounts.length < 2 || a.id === p.account?.id)) return p.value.account || null
    return !a || !group || a.id === usualOf(kind, group) ? null : a.id
  }
  const agents = agentSources(data, {
    only,
    make: (k, a, group, several) => {
      const mine = k.kind === p.kind && (!several || a.id === p.account?.id)
      const info = data.infos[k.kind]
      const start = p.kind === k.kind ? p.value.models?.[k.kind] || p.picked : p.value.models?.[k.kind]
      const usual = data.config?.models?.[k.kind] || info?.stands?.default || ''
      const rows = k.modelFlag ? rowsFor(data, k.kind, [p.kind === k.kind ? p.picked : null, start, data.config?.models?.[k.kind]]) : []
      const known = rows && usual ? rowOf(rows, usual) : null
      const pickRow = (row) => { onPick({ kind: k.kind, model: row.id, account: accountFor(k.kind, a, group) }); done() }
      // The one it starts with anyway: named, and a way back to it. Not known: the agent itself.
      const itself = { id: '', name: k.label, sub: t('Picks its own model'), ids: [''] }
      const isAuto = several && (k.kind === p.kind ? p.auto : !p.spaces?.[k.kind] && group.setting === 'auto') && a.id === group.pick
      return {
        usual: !several || a.id === (k.kind === p.kind ? p.account?.id : usualOf(k.kind, group)),
        rows, on: mine ? p.model || '' : null, like: k.kind === p.kind ? p.model : start || usual, pick: pickRow, typed: !!k.modelFlag,
        top: rows && !usual ? itself : null,
        more: k.modelFlag && mine && p.picked && known && !known.ids.includes(p.picked) ? <button type="button" className="link-btn small" onClick={() => { onPick({ kind: k.kind, model: '' }); done() }}>{t('Back to the usual one, {model}', { model: known.name })}</button> : null,
        effort: k.effort ? effortOf(p, k, mine, onPick) : null,
        foot: a && (several || a.usable) ? (
          <LimitLine a={a} off={data.quotaOff} note={mine && p.space && p.space.id === a.id ? t('The account this space uses.') : null}
            auto={several && group.accounts.some((x) => x.usable) ? !!isAuto : null}
            onAuto={(on) => onPick(on ? { kind: k.kind, model: p.value.models?.[k.kind] || '', account: 'auto' } : { kind: k.kind, model: p.value.models?.[k.kind] || '', account: a.id })} />
        ) : null,
      }
    },
  })
  const chat = modelSources(data, {
    files, on: p.any ? p.picked || null : null, onAuto: p.picked === 'auto', auto: data.chat?.auto ? autoSays(data.chat.auto[files ? 'project' : 'chat']) : null,
    pick: (row) => { onPick({ kind: 'chat', model: row.id, account: null }); done() },
  }).filter(() => !only || only({ kind: 'chat' }))
  const sources = [...agents, ...chat, addSource(data, onClose)]
  const start = sources.find((s) => s.on != null) || sources.find((s) => s.kind === p.kind) || sources[0]
  return <ModelPicker sources={sources} start={start?.key} anchor={anchor} onClose={onClose} label={t('Agent, model and effort')} />
}

// The effort row before it starts: the level it will start at, whose choice that is, and the way back.
function effortOf(p, k, mine, onPick) {
  if (!mine || !p.levels.length) return null
  const { suggested, value, level } = p
  const pickedLevel = value.effort && value.effort !== 'usual' ? value.effort : null
  const why = !pickedLevel && suggested && value.effort !== 'usual' ? t('Suggested for {why}.', { why: t(suggested.why) }) : null
  const again = suggestEffort(p.text)
  return {
    levels: p.levels, on: level, name: levelName, short: levelShort, title: (l) => [levelName(l), t(effortNote(k.kind, l))].filter(Boolean).join('. '),
    says: why || (!level ? t('{agent} decides.', { agent: k.label }) : null),
    act: value.effort ? <button type="button" className="link-btn small" onClick={() => onPick({ effort: null })}>{again ? t('Use the suggested one') : t('Use the usual one')}</button>
      : why ? <button type="button" className="link-btn small" onClick={() => onPick({ effort: 'usual' })}>{t('Use the usual one')}</button> : null,
    pick: (l) => onPick({ effort: l }),
  }
}

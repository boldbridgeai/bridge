import ModelPicker from './ModelPicker.jsx'
import Icon from '../Icon.jsx'
import { addSource, agentSources, LimitLine, modelSources, readyFirst } from './sources.jsx'
import { rowsFor, usePickerData } from './data.js'
import { autoSays, levelShort } from './LaunchPicker.jsx'
import { levelName, nameIn, SPEED } from '../ModelChip.jsx'
import { nameOf } from '../AccountMenu.jsx'
import { effortNote } from '../../recommended.js'
import { agentRows, chatRows, modelToStart, rowOf } from '../../models.js'
import { t, tx } from '../../i18n/index.js'

// The picker behind a chat's model button (ModelChip.jsx): this agent's models, effort and speed; its
// other accounts, to continue the conversation on; and the other agents, to hand the work to
// (Handoff.jsx). The same column as where an agent is started, with what a running one can do.
// data: /agents/:pane/model. account: { label, current, list, atLimit } or null. ho: useHandoff()'s.
// subagents: the way to them ({ label, on, onOpen }: SubagentModelsPicker.jsx), under its own
// models (a computer has a button beside this one).
export default function ChatOpen({ data, agent, anchor, onPick, onClose, onPicker, account, onAccount, ho, onHandoff, subagents = null }) {
  const more = usePickerData({ open: true })
  const own = data.kind
  const restart = data.mode === 'restart'
  const switches = restart || data.mode === 'switch'
  const vars = { agent: data.label }
  // Restarting waits for a quiet agent with a conversation to resume.
  const blocked = restart && (agent.status === 'working' ? t('It\'s working. Restarting waits until it\'s done (or press Stop).')
    : agent.status === 'blocked' ? t('It\'s waiting on you. Answer it first.')
    : !data.canResume ? t('It can restart on another model once it has a conversation to resume.') : null)
  const usual = data.stands?.default || ''
  const on = data.checked === 'auto' ? 'auto' : data.current || (data.checked !== 'default' && data.checked) || usual
  const pick = (row) => { if (row.id && row.ids.includes(on)) onClose(); else onPick({ model: row.id || 'default' }) }
  const lv = data.level
  // Where its level comes from, when it isn't plain to see: one it can't report, a change made in its
  // terminal Bridge AI can't read, or its own default.
  const says = !lv ? null : !lv.levels?.length ? t('This model has no effort setting.')
    : lv.unsure ? t('Changed in its terminal with its own list: {agent} doesn\'t say which level it picked. Pick one here to set it.', vars)
    : !lv.current && lv.dflt ? t('On its own setting ({effort} for this model, unless you changed it).', { effort: levelName(lv.dflt) })
    : !lv.current ? t('On its own setting, which {agent} doesn\'t report.', vars)
    : lv.reads === 'reply' ? t('{agent} records its level with each reply: one changed in its terminal shows here after its next reply.', vars)
    : null
  const effort = lv && switches ? {
    levels: lv.levels || [], on: lv.current, name: levelName, short: levelShort, says, pick: (x) => onPick({ effort: x }),
    title: (x) => [levelName(x), effortNote(own, x), lv.dflt === x ? t('{agent}\'s default for this model.', vars) : ''].filter(Boolean).join(' '),
  } : null
  const speed = lv?.speeds && switches ? {
    levels: lv.speeds, on: lv.speed, name: (x) => t(SPEED[x] || x), pick: (x) => onPick({ speed: x }),
    title: (x) => (x === 'fast' ? t('Faster replies, using your limits faster.') : t('Its usual speed.')),
  } : null
  const how = restart ? t("{agent} can't switch while it runs, so it restarts on the model and picks up the same conversation.", vars)
    : own === 'claude' ? t('Sent as /model and /effort, as if typed in its terminal. Claude Code keeps them as your default (Max: this session).')
    : own === 'codex' ? t('Sent as /model, as if typed in its terminal. For this session only.')
    : own === 'agy' ? t('Sent as /model and /effort, as if typed in its terminal. It keeps them as your default.')
    : own === 'aider' ? t('Sent as /model, like typing it in the terminal.') : t('Sent as its switch command, like typing it in the terminal.')
  const helpers = subagents && (
    <button type="button" className="mc-subagents" onClick={subagents.onOpen}>
      <Icon name="layers" size={14} />
      <span className="mc-subagents-name"><b>{t('Subagents')}</b><small className="muted">{subagents.on ? subagents.label : t('Hand parts of the job to your other agents')}</small></span>
      <Icon name="chevron" size={12} />
    </button>
  )
  const tail = (link) => <>{link}<p className="model-note muted mpk-how">{how}</p></>

  const rows = switches && own !== 'chat' ? agentRows(own, data, [on, data.checked !== 'default' && data.checked].filter(Boolean)) : []
  const known = usual ? rowOf(rows, usual) : null
  // Back to the one it starts with by itself, when another is picked.
  const back = switches && data.canDefault && data.checked !== 'default' && !(known && known.ids.includes(on))
    ? <button type="button" className="link-btn small" disabled={!!blocked} onClick={() => onPick({ model: 'default' })}>{known ? t('Back to the usual one, {model}', { model: known.name }) : t('Use its own default')}</button> : null
  // One Bridge AI can't switch itself: its own model list, in its terminal; or why not.
  const cant = switches ? null : <>
    {data.mode === 'fixed' && <p>{data.current ? t('On {name}. {agent} picks its model when it starts.', { name: nameIn(data, data.current), agent: data.label }) : t('{agent} picks its model when it starts.', vars)}</p>}
    {data.picker && onPicker ? <>
      <button type="button" className="btn small mc-picker" onClick={onPicker} title={data.picker.command ? t('Send {command} to {agent} and open its Terminal tab', { command: data.picker.command, agent: data.label }) : t('Press {keys} in {agent} and open its Terminal tab', { keys: data.picker.label, agent: data.label })}>
        <Icon name="terminal" size={13} /> {data.picker.command ? t('Choose in its {command}', { command: data.picker.command }) : t('Choose in its model list ({keys})', { keys: data.picker.label })}
      </button>
      <p>{t('{agent} switches its model with its own list, in its Terminal tab. Bridge AI can\'t switch it from here.', vars)}</p>
    </> : <p className="mc-cant">{t('{agent} picks its own model. Bridge AI can\'t change it from here.', vars)}</p>}
  </>
  // The models on this computer an agent could run on instead (target.here), as the last group of its
  // list: no account for those. For this same agent it's a hand-off too: a conversation can't move
  // between an account and one of those (server/localagents.js), so it starts from a summary.
  const targets = ho.view?.targets || null
  const handHere = (target, label = tx('On this computer')) => (target?.here || []).map((m) => ({ id: m.id, name: m.label, ids: [m.id], local: true, search: m.label.toLowerCase(), group: { id: 'here', label } }))
  const across = data.local ? null : targets?.find((x) => x.kind === own && x.hereOnly) || null
  const mine = (a) => ({
    usual: true, rows: across ? [...rows, ...handHere(across, tx('Hand off to a model on this computer'))] : rows, on: switches ? on || '' : '', like: on,
    pick: (row) => (row.local && across ? onHandoff({ target: across, model: row.id, account: null }) : pick(row)), typed: !data.local, blocked, none: cant, dim: null, setup: null, effort, speed, more: switches ? <>{tail(back)}{helpers}</> : helpers,
    foot: a ? <LimitLine a={a} off={more.quotaOff} /> : null,
  })
  // Another account of it: the conversation goes on there, on a model you pick or the one it's on.
  // (Stopped at its limit, it's done for now, though its screen can still show it working.)
  const working = agent.status === 'working' && !account?.atLimit
  const other = (a) => ({
    usual: false, rows, on: null, like: on, off: a.signedIn === false, where: t('Continue on {name}', { name: nameOf(a) }), tip: t('Continue on {name}', { name: nameOf(a) }),
    blocked: a.signedIn === false ? null : working ? t("It's working. Another account can pick it up once it's done (or press Stop).") : null,
    note: a.signedIn === false || working ? null : <>
      <p>{account?.atLimit ? t('It stopped at its usage limit. Another account can pick it up now, where it stopped.') : t('Another account picks up this conversation where it is: {agent} starts again signed in as it.', vars)}</p>
      <button type="button" className="btn small mpk-continue" onClick={() => onAccount(a)}>{t('Continue on {name}', { name: nameOf(a) })}</button>
    </>,
    pick: (row) => onAccount(a, !row.id || row.ids.includes(on) ? {} : { model: row.id }),
    foot: <LimitLine a={a} off={more.quotaOff} />,
  })
  // Another agent: it starts here with a summary of this conversation, once you've seen what goes.
  const hand = (k, a, group, several) => {
    const target = targets?.find((x) => x.kind === k.kind) || null
    const start = target?.defaultModel || more.infos[k.kind]?.stands?.default || target?.stands?.default || ''
    const theirs = k.modelFlag ? rowsFor(more, k.kind, [target?.defaultModel]) : []
    const from = !several ? null : target?.space?.id || (group.setting === 'auto' ? group.pick : group.setting)
    const out = several ? a.signedIn === false : more.signedOut(k.kind)
    // (Signed out, only what needs no account can be picked.)
    const list = theirs && [...(out ? theirs.map((r) => ({ ...r, off: true })) : theirs), ...(several && a.id !== from ? [] : handHere(target))]
    const name = several ? `${k.label}, ${nameOf(a)}` : k.label
    return {
      runsHere: !(several && a.id !== from) && handHere(target).length > 0, usual: !several || a.id === from, rows: list, on: null, like: start, typed: !!k.modelFlag && !out, off: !target, where: t('Hand off to {name}', { name }), tip: t('Hand off to {name}', { name }),
      note: out ? null : ho.error && !target ? ho.error : <p>{t('Hand this work to {name}. It starts here with a summary of this conversation.', { name: k.label })}</p>,
      top: theirs && !start && !out ? { id: '', name: k.label, sub: t('Picks its own model'), ids: [''] } : null,
      pick: (row) => onHandoff(row.local ? { target, model: row.id, account: null } : { target, model: modelToStart(k.kind, row.id, null, more.infos[k.kind]?.models), account: several && a.id !== from ? a.id : null }),
      foot: a && (several || a.usable) ? <LimitLine a={a} off={more.quotaOff} /> : null,
    }
  }
  const { shown: agents, waiting } = readyFirst(agentSources(more, {
    only: (k) => k.kind === own || !targets || targets.some((x) => x.kind === k.kind) || !more.kinds?.some((x) => x.kind === k.kind),
    onReady: () => { more.reload(); ho.reload() },
    make: (k, a, group, several) => (k.kind !== own || data.local ? hand(k, a, group, several) : !several || a.id === account?.current ? { ...mine(a), isOwn: true } : other(a)),
  }), true)
  const list = []
  if (own === 'chat') {
    const chat = modelSources({ chatRows: chatRows(data.chatItems, [on]), loadChat: () => {} }, { on, close: onClose, onAuto: on === 'auto', auto: data.auto ? autoSays(data.auto) : null, pick, more: { blocked, more: null } })
    list.push(...chat.map((s, i) => ({ ...s, usual: true, gap: i === 0, more: chat[i].key === 'local' ? s.more : tail(null) })), ...agents.map((s, i) => ({ ...s, gap: i === 0 })))
  } else {
    // (On a login that isn't in the list, or an agent that's no longer installed: its own row all the same.)
    // (On a model of this computer's: a row of its own, over the same agent on your accounts, to hand off to.)
    if (!agents.some((s) => s.isOwn)) list.push({ key: data.local ? `${own}:here` : own, kind: own, kindLabel: data.label, label: data.label, sub: data.local ? t('On this computer') : account?.label || null, fav: own, ...mine(null) })
    list.push(...agents)
  }
  list.push(addSource(more, onClose, waiting))
  const start = list.find((s) => s.on != null) || list[0]
  return <ModelPicker sources={list} start={start.key} settled={more.settled} anchor={anchor} onClose={onClose} label={t('{agent} model', vars)} />
}

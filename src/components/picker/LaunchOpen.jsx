import ModelPicker from './ModelPicker.jsx'
import { addSource, agentSources, hereRows, LimitLine, modelSources, readyFirst } from './sources.jsx'
import { rowsFor } from './data.js'
import { autoSays, levelName, levelShort } from './LaunchPicker.jsx'
import { effortNote, suggestEffort } from '../../recommended.js'
import { rowOf } from '../../models.js'
import { t } from '../../i18n/index.js'

// The picker behind LaunchPicker's button (loaded with the first one opened): each agent here and
// each account of it, your other models, the ones on this computer, and what can be added.
export default function LaunchOpen({ p, onPick, only, anchor, onClose }) {
  const { data, files } = p
  const done = () => { onClose(); anchor.current?.querySelector('[aria-haspopup]')?.focus() }
  // An account changes only when another is picked: the one it's on already stays its space's, or
  // Auto's, and the one it would start on anyway isn't a pick at all.
  const usualOf = (kind, group) => { const x = p.spaces?.[kind]?.id || group.setting; return x === 'auto' ? group.pick : x }
  const accountFor = (kind, a, group) => {
    if (kind === p.kind && (!a || !group || group.accounts.length < 2 || a.id === p.account?.id)) return p.value.account || null
    return !a || !group || a.id === usualOf(kind, group) ? null : a.id
  }
  const { shown: agents, waiting } = readyFirst(agentSources(data, {
    only,
    make: (k, a, group, several) => {
      const mine = k.kind === p.kind && (!several || a.id === p.account?.id)
      const info = data.infos[k.kind]
      const kept = p.value.models?.[k.kind] || (p.kind === k.kind ? p.picked : null)
      const start = data.chatRows?.some((r) => r.local && r.id === kept) ? null : kept
      const usual = data.config?.models?.[k.kind] || info?.stands?.default || ''
      const rows = k.modelFlag ? rowsFor(data, k.kind, [p.kind === k.kind && !p.localPick ? p.picked : null, start, data.config?.models?.[k.kind]]) : []
      const known = rows && usual ? rowOf(rows, usual) : null
      // And the ones on this computer it can run on, under its own: no account for those, so only once.
      const mainOne = !several || a.id === usualOf(k.kind, group)
      const here = mainOne ? hereRows(data, k.kind) : []
      const pickRow = (row) => { onPick({ kind: k.kind, model: row.id, account: row.local ? null : accountFor(k.kind, a, group) }); done() }
      // The one it starts with anyway: named, and a way back to it. Not known: the agent itself.
      const itself = { id: '', name: k.label, sub: t('Picks its own model'), ids: [''] }
      const isAuto = several && (k.kind === p.kind ? p.auto : !p.spaces?.[k.kind] && group.setting === 'auto') && a.id === group.pick
      return {
        runsHere: here.length > 0, usual: !several || a.id === (k.kind === p.kind ? p.account?.id : usualOf(k.kind, group)),
        rows: rows && here.length ? [...rows, ...here] : rows, on: mine || (p.localPick && k.kind === p.kind && mainOne) ? p.model || '' : null, like: k.kind === p.kind ? p.model : start || usual, pick: pickRow, typed: !!k.modelFlag,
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
  }), data.chatRows?.length > 0)
  // A model on this computer that a coding agent can run on (its row says which): in Bridge AI's own
  // chat, or in that agent.
  const runs = (row) => {
    const can = row?.agents?.filter((k) => data.kinds?.some((x) => x.kind === k) && (!only || only({ kind: k }))) || []
    if (!can.length) return null
    const name = (k) => (k === 'chat' ? t('Bridge AI') : data.kinds.find((x) => x.kind === k).label)
    return { levels: ['chat', ...can], on: p.kind, name, pick: (k) => onPick({ kind: k, model: row.id, account: null }) }
  }
  const chat = modelSources(data, {
    close: onClose, files, on: p.any || p.localPick ? p.picked || null : null, agent: p.localPick ? p.label : null, runs, onAuto: p.picked === 'auto', auto: data.chat?.auto ? autoSays(data.chat.auto[files ? 'project' : 'chat']) : null,
    // (One picked while an agent runs on another of them: in that agent still, where it can.)
    pick: (row) => { onPick({ kind: p.localPick && row.agents?.includes(p.kind) ? p.kind : 'chat', model: row.id, account: null }); done() },
  }).filter(() => !only || only({ kind: 'chat' }))
  const sources = [...agents, ...chat, addSource(data, onClose, waiting)]
  const start = sources.find((s) => p.localPick && s.key === 'local') || sources.find((s) => s.on != null) || sources.find((s) => s.kind === p.kind) || sources[0]
  return <ModelPicker sources={sources} start={start?.key} settled={data.settled && (!(p.any || p.localPick) || !!data.chatRows)} anchor={anchor} onClose={onClose} label={t('Agent, model and effort')} />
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

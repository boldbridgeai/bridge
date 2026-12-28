import { useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import ProviderIcon, { AgentIcon } from '../settings/ProviderIcon.jsx'
import { SelectOpen } from '../../lazy.jsx'
import { openSettings } from '../SignIn.jsx'
import { openModels } from '../models/open.js'
import { agentRows, chatRows, modelLabel, rowOf } from '../../models.js'
import { effortNote } from '../../recommended.js'
import { levelName, levelShort } from './LaunchPicker.jsx'
import { t } from '../../i18n/index.js'
import './modelSelect.css'

// Under the models you can use now: where to get another (a key, a sign-in, or an open model to
// download). here: only ones on this computer are wanted.
const AddOne = ({ close, here }) => (
  <>
    {!here && <button type="button" className="mpk-add" data-add-model onClick={() => { close(); openSettings('providers') }}><Icon name="key" size={15} /><span>{t('Add a key or sign in')}</span></button>}
    <button type="button" className="mpk-add" onClick={() => { close(); openModels() }}><Icon name="laptop" size={15} /><span>{t('More open models')}</span></button>
  </>
)

// Where only a model is picked (Settings, meetings, Studio, a board): a field like the ones beside it,
// and the model picker's list behind it (ModelPicker.jsx), a provider at a time, searchable, each
// model by its name.
//
// value, onChange(id, row)    the model picked, '' for none. (An onChange that answers with a promise,
//             a save: what was picked shows until it's done, then the value again, whichever it is.)
// items       /api/chat/models' models (null while they load), or
// kind, info  an agent's (/api/agent-models: { models, labels, stands }), or
// rows        any others: { id, name, group: { id, label }, sub, note, off, mark: { kind } | { provider } }
// tops        rows over the list that aren't a model: { id: '', name: 'Automatic', sub }; with now, the
//             model it stands for, named in the field too
// addKey      whether the way to add a key, a sign-in or an open model is under them (with items, it is);
//             'here': only an open model
// typed       a model that isn't listed can be named; find(q): more by name, from the server
// says        what the field says for nothing picked; name: what it says instead of the model's name
// icon        its provider's icon in the field
// effort      its effort, as a row under the models and beside the name: { levels, value ('' for its own),
//             onChange(level or ''), own: what its own is called }; no row for a model without levels
export default function ModelSelect({ value = '', onChange, items, kind = null, info = null, rows: own = null, tops = [], effort = null, typed = false, find = null, label, says = null, name = null, icon = false, className = '', disabled = false, title = null, id, placeholder = null, more = null, addKey = null, none = null, onOpen = null, ...rest }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef(null)
  const [held, setHeld] = useState({})
  const save = (what, is, going) => {
    if (!going?.finally) return
    const mine = { is }
    setHeld((h) => ({ ...h, [what]: mine }))
    going.finally(() => setHeld((h) => (h[what] === mine ? { ...h, [what]: null } : h)))
  }
  const v = (held.model ? held.model.is : value) || ''
  const over = tops.filter(Boolean).map((x) => ({ ids: [x.id], search: `${x.name} ${x.now || x.sub || ''}`.toLowerCase(), ...x, ...(x.now ? { sub: t('{model} now', { model: x.now }) } : {}) }))
  const rows = useMemo(() => {
    if (own) return own.map((r) => ({ ids: [r.id], search: [r.name, r.id, r.group?.label, r.sub].filter(Boolean).join(' ').toLowerCase(), ...r }))
    if (kind) return info ? agentRows(kind, info, [v].filter(Boolean)) : null
    return items ? chatRows(items, [v]) : null
  }, [own, kind, info, items, v]) // eslint-disable-line react-hooks/exhaustive-deps
  const top = over.find((x) => x.id === v)
  const row = top || (rows && v ? rowOf(rows, v) : null)
  const says1 = name || (top?.now ? t('{name} ({model})', { name: top.name, model: top.now }) : row?.name) || (v ? modelLabel(v.replace(/^[a-z][\w-]*:(?=.)/i, ''), info?.labels) : says || t('Pick a model…'))
  const close = () => setOpen(false)
  const show = (on) => { if (on) onOpen?.(); setOpen(on) }
  const pick = (r) => { close(); wrap.current?.querySelector('[aria-haspopup]')?.focus(); if (r.id !== v) save('model', r.id, onChange(r.id, r)) }
  const level = effort?.levels?.length ? (held.level ? held.level.is : effort.value) || '' : ''
  const setLevel = (l) => save('level', l, effort.onChange(l))
  const source = {
    effort: effort?.levels?.length ? {
      levels: effort.levels, on: level || null, name: levelName, short: levelShort, title: (l) => [levelName(l), kind && t(effortNote(kind, l))].filter(Boolean).join('. '),
      says: level ? null : effort.own || t('Its own setting'), pick: (l) => { if (l !== level) setLevel(l) },
      act: level ? <button type="button" className="link-btn small" onClick={() => setLevel('')}>{t('Use the usual one')}</button> : null,
    } : null,
    key: 'models', label: label || t('Models'), rows: rows && v && !row && !typed ? [{ id: v, name: says1, ids: [v], search: says1.toLowerCase(), note: t('Not available now') }, ...rows] : rows,
    top: over, on: v, pick, typed, find: find && ((q) => find(q).then((list) => chatRows(list))), more: more || (addKey ?? !!items ? <AddOne close={close} here={addKey === 'here'} /> : null),
    none: rows && !rows.length && !typed && !v && !over.length ? none || <><p>{t('No model yet. Add an API key, or use one on this computer.')}</p><button type="button" className="btn small" onClick={() => { close(); openSettings('providers') }}>{t('Add an API Key')}</button></> : null,
  }
  return (
    <span className="ms" ref={wrap}>
      <button type="button" id={id} className={`ms-btn ${className}`} disabled={disabled} aria-haspopup="dialog" aria-expanded={open} data-value={v} aria-label={label && (level || !says1.startsWith(label)) ? t('{label}: {value}', { label, value: level ? `${says1}, ${t('{effort} effort', { effort: levelName(level) })}` : says1 }) : undefined} title={title || (row && v && v !== row.name && !top ? `${row.name} (${v})` : undefined)} onClick={() => show(!open)}
        onKeyDown={(e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) { e.preventDefault(); show(true) } }} {...rest}>
        {icon && row?.group?.icon && <ProviderIcon id={row.group.icon} size={15} name={row.group.label} />}
        {row?.mark && (row.mark.kind ? <AgentIcon kind={row.mark.kind} size={16} name="" /> : <ProviderIcon id={row.mark.provider} size={16} name="" />)}
        <span className="ms-name">{says1}</span>
        {level && <span className="ms-level">{levelShort(level)}</span>}
        <Icon name="down" size={11} className="ms-caret" />
      </button>
      {open && <SelectOpen source={source} anchor={wrap} onClose={close} label={label} placeholder={placeholder} />}
    </span>
  )
}

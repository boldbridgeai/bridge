import { useEffect, useState } from 'react'
import { api } from '../../api.js'
import { t } from '../../i18n/index.js'
import { openModels } from './open.js'
import { Ask, shortSaid } from './Ask.jsx'

// What's said about Claude Code, Codex or OpenCode on a model that runs on the computer (server/
// localagents.js): before it starts (LocalNote, in Home, New Agent and Hand Off), on its button
// (localTitle), and while it works (localDoing), where a wait is never a silent one.

// Once, in few words, wherever one is picked.
export const localTitle = () => t('Runs on your computer: free, but slower, and it makes more mistakes than the big hosted models, so check its work.')

// Whether it can start on that model now: server/localagents.js check.
const look = (kind, model) => api(`/local-agents/check?kind=${encodeURIComponent(kind)}&model=${encodeURIComponent(model)}`)
// That, or null until it's known. Another agent's turn in its way is looked at again: it passes.
export function useLocalCheck(kind, model) {
  const [got, setGot] = useState(null)
  useEffect(() => {
    setGot(null)
    if (!kind || !model) return undefined
    let gone = false
    let again = null
    const see = () => look(kind, model).then((x) => {
      if (gone) return
      setGot(x)
      if (x.waits) again = setTimeout(see, 5000)
    }, () => {})
    see()
    return () => { gone = true; clearTimeout(again) }
  }, [kind, model])
  return got
}

// Asked as one starts with too little memory free for its model, as Open Models asks before a Chat;
// with enough, it just starts. const memory = useMemoryAsk(kind, model); then, as it starts:
//   if (!await memory.enough()) return
// and memory.short is what's shown (AskMemory), until it's answered or another model is picked.
export function useMemoryAsk(kind, model) {
  const [short, setShort] = useState(null)
  const at = `${kind}|${model || ''}`
  useEffect(() => setShort(null), [at])
  return {
    short: short?.at === at ? short : null,
    // (What it can't tell, starting it says.)
    enough: async () => {
      const c = model ? await look(kind, model).catch(() => null) : null
      if (!c?.ok || !c.short) return true
      setShort({ ...c.short, at })
      return false
    },
    close: () => setShort(null),
  }
}
// start(model): start it now, on that one ("bridge:<id>") when it's the smaller one offered.
export function AskMemory({ memory, start, busy }) {
  const { short, close } = memory
  const go = (model) => { close(); start(model) }
  return (
    <Ask
      still busy={busy} text={shortSaid(short)} yes={t('Start Anyway')} onYes={() => go(null)} onNo={close}
      instead={short.smaller && { label: t('Start with {model}', { model: short.smaller.label }), go: () => go(`bridge:${short.smaller.id}`) }}
    />
  )
}

// What it is, then what's in its way, if anything: it can't start here, or another agent has the
// model's place. summary: it starts from one (Hand Off), so that's said with how much it reads.
export function LocalNote({ kind, model, summary = false, className = 'muted small na-sub' }) {
  const c = useLocalCheck(kind, model)
  if (c && !c.ok) return <span className="na-warn" role="status">{c.why} {(c.code === 'not_downloaded' || c.code === 'memory' || c.code === 'small') && <button type="button" className="link-btn" onClick={() => openModels('here')}>{t('Open Models')}</button>}</span>
  const more = !c?.waits ? null
    : c.waits.name ? t('Another agent, {name}, is working on {model} now. One model runs at a time, so this one starts when that turn ends.', { name: c.waits.name, model: c.waits.model }) : t('Another agent is working on {model} now. One model runs at a time, so this one starts when that turn ends.', { model: c.waits.model })
  return (
    <span className={className} data-local-note>
      {localTitle()}{summary && c?.pages ? ` ${t('It reads about {n} pages at a time, so it starts from the summary alone.', { n: c.pages })}` : ''}{more && ` ${more}`}
    </span>
  )
}

// What it's doing with the model, while its terminal shows only that it's working, or null.
const left = (s) => (s == null || s < 5 ? null : s < 90 ? t('about {n} s left', { n: Math.max(5, Math.round(s / 5) * 5) }) : t('about {n} min left', { n: Math.round(s / 60) }))
export function localDoing(l) {
  if (!l) return null
  const model = l.label || t('the model')
  if (l.phase === 'loading') return t('Loading {model}…', { model })
  if (l.phase === 'waiting' && l.waits?.same) return l.waits.name ? t('Waiting for {name}: {model} answers one at a time', { name: l.waits.name, model }) : t('Waiting: {model} answers one at a time', { model })
  if (l.phase === 'waiting') return l.waits?.name ? t('Waiting for {name}, which is working on {model}: one model runs at a time', { name: l.waits.name, model: l.waits.model }) : t('Waiting for another agent: one model runs at a time')
  if (l.phase === 'reading') return [l.percent ? t('{model} is reading, {n}%', { model, n: l.percent }) : t('{model} is reading', { model }), left(l.seconds)].filter(Boolean).join(' · ')
  return null
}

// What stopped it that it can't say itself, or not what to do about it: more to read than the model
// takes in Codex (Claude Code makes room by itself), and the way to the model gone (server/
// localgate.js open). Anything else that goes wrong is in the chat, in the agent's own answer.
export function LocalTrouble({ agent, send, note }) {
  const p = agent.local?.problem
  if (!p || agent.status === 'working' || (p.code !== 'moved' && !(p.code === 'long' && agent.kind !== 'claude'))) return null
  const restart = () => api(`/agents/${encodeURIComponent(agent.paneId)}/restart`, { method: 'POST' }).catch((e) => note?.(e.message))
  return (
    <div className="comp-note" role="status" data-local-trouble={p.code}>
      {p.code === 'moved'
        ? <>{t('Another program took the address this agent asks the model at. Start it again to go on.')} <button type="button" className="link-btn" onClick={restart}>{t('Restart')}</button></>
        : <>{agent.local.pages ? t('This conversation is longer than {model} reads at a time, about {n} pages. Sum it up to go on, or hand it off.', { model: agent.local.label, n: agent.local.pages }) : t('This conversation is longer than {model} reads at a time. Sum it up to go on, or hand it off.', { model: agent.local.label })} <button type="button" className="link-btn" onClick={() => send('/compact')}>{t('Sum It Up')}</button></>}
    </div>
  )
}

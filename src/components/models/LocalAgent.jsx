import { useEffect, useState } from 'react'
import { api } from '../../api.js'
import { t } from '../../i18n/index.js'
import { openModels } from './open.js'

// What's said about Claude Code, Codex or OpenCode on a model that runs on the computer (server/
// localagents.js): before it starts (LocalNote, in Home, New Agent and Hand Off), on its button
// (localTitle), and while it works (localDoing), where a wait is never a silent one.

// Once, in few words, wherever one is picked.
export const localTitle = () => t('Runs on your computer: free, but slower, and it makes more mistakes than the big hosted models, so check its work.')

// Whether it can start on that model now (/local-agents/check), or null until it's known. Something in
// its way that passes (another agent's turn, too little memory free) is looked at again.
export function useLocalCheck(kind, model) {
  const [got, setGot] = useState(null)
  useEffect(() => {
    setGot(null)
    if (!kind || !model) return undefined
    let gone = false
    let again = null
    const look = () => api(`/local-agents/check?kind=${encodeURIComponent(kind)}&model=${encodeURIComponent(model)}`).then((x) => {
      if (gone) return
      setGot(x)
      if (x.waits || x.short) again = setTimeout(look, 5000)
    }, () => {})
    look()
    return () => { gone = true; clearTimeout(again) }
  }, [kind, model])
  return got
}

// What it is, then what's in its way, if anything: it can't start here, another agent has the model's
// place, or it takes more memory than is free. summary: it starts from one (Hand Off), so that's said
// with how much it reads.
export function LocalNote({ kind, model, summary = false, className = 'muted small na-sub' }) {
  const c = useLocalCheck(kind, model)
  if (c && !c.ok) return <span className="na-warn" role="status">{c.why} {(c.code === 'not_downloaded' || c.code === 'memory' || c.code === 'small') && <button type="button" className="link-btn" onClick={() => openModels('here')}>{t('Open Models')}</button>}</span>
  const more = !c ? null
    : c.waits ? (c.waits.name ? t('Another agent, {name}, is working on {model} now. One model runs at a time, so this one starts when that turn ends.', { name: c.waits.name, model: c.waits.model }) : t('Another agent is working on {model} now. One model runs at a time, so this one starts when that turn ends.', { model: c.waits.model }))
      : c.short ? (c.short.smaller ? t('It takes about {n} GB of memory and about {free} GB is free, so the computer may slow down. {model}, which you have too, takes less.', { n: Math.ceil(c.short.need), free: Math.floor(c.short.free), model: c.short.smaller.label })
        : t("It takes about {n} GB of memory and about {free} GB is free, so the computer may slow down. Closing apps you don't need helps.", { n: Math.ceil(c.short.need), free: Math.floor(c.short.free) }))
        : null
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

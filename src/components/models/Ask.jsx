import { useEffect, useRef } from 'react'
import { t } from '../../i18n/index.js'
import './ask.css'

// Something to agree to before it's done, in place: what it means, and Yes or Not Now. instead:
// { label, go }, what to do rather than that. still: it came from Enter in a message, so none of its
// buttons is under the next one.
export function Ask({ text, yes, onYes, onNo, busy, danger = false, instead = null, still = false }) {
  const first = useRef(null)
  const all = useRef(null)
  useEffect(() => { (still ? all : first).current?.focus() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="om-ask" role="group" aria-label={text} ref={all} tabIndex={still ? -1 : undefined}>
      <p>{text}</p>
      <span className="om-acts">
        {instead && <button type="button" ref={first} className="btn small" disabled={busy} onClick={instead.go}>{instead.label}</button>}
        <button type="button" ref={instead ? null : first} className={instead ? 'ghost-btn' : `btn small${danger ? ' danger-soft' : ''}`} disabled={busy} onClick={onYes}>{yes}</button>
        <button type="button" className="ghost-btn" onClick={onNo}>{t('Not Now')}</button>
      </span>
    </div>
  )
}

// What a model takes of the memory and what's free, before one is loaded with too little (server/
// llm.js shortOf): { need, free, smaller: another that fits }.
export function shortSaid({ need, free, smaller }) {
  const o = { n: Math.ceil(need), free: Math.floor(free), model: smaller?.label }
  return smaller ? t('It takes about {n} GB of memory, and about {free} GB is free now, so the computer would slow down. {model}, which you have too, fits in what\'s free.', o)
    : t("It takes about {n} GB of memory, and about {free} GB is free now, so the computer would slow down. Close apps you don't need first, or go ahead.", o)
}

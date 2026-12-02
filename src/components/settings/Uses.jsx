import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll, fmtTime } from '../../api.js'
import { useSettings } from './General.jsx'
import { More } from './Advanced.jsx'
import { t, tx } from '../../i18n/index.js'
import './uses.css'

// Settings › About & Updates › What Bridge AI Uses (server/footprint.js, /api/footprint): what Bridge
// AI holds of this computer's memory and processor now, today's peak, and what's using the most, in
// words, each with the one thing to do about it where there is one: Stop the local model, Let go now
// (speech, the natural voice), Close that window (an agent's or another computer's window, in the
// desktop app). Models let go of their memory by themselves after a while idle (Let Models Go When
// Idle, letGo: 5 minutes unless changed, server/letgo.js); one let go shows what it held, striped.
// On battery, it says what Bridge AI does less of meanwhile (Do Less on Battery, battery.lighter:
// server/power.js). Only what can be measured here is shown: a browser has no windows' figures (the
// desktop app says them), Windows no processor time for the models, and battery only with the app.
// Looked at every 10 seconds while it's open.
const KIB = 1024
export const size = (mb) => (mb >= 1000 ? t('{n} GB', { n: (mb / KIB).toFixed(mb >= 10 * KIB ? 0 : 1) }) : t('{n} MB', { n: Math.max(1, Math.round(mb)) }))
const pct = (n) => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10)
const span = (min) => (min >= 60 ? t('{h} h {m} min', { h: Math.floor(min / 60), m: Math.round(min % 60) }) : t('{m} min', { m: Math.max(1, Math.round(min)) }))

// Each part, in words.
const MODELS = new Set(['llm', 'llm-chat', 'speech', 'voice', 'whisper'])
const NAME = {
  llm: tx('The local model'),
  'llm-chat': tx('A chat with the local model'),
  speech: tx('Speech to text'),
  voice: tx('The natural voice'),
  whisper: tx('Speech to text'),
  bridge: tx('Bridge AI itself'),
  windows: tx('Windows'),
  background: tx('Kept ready in the background'),
  gpu: tx('Drawing its windows'),
  host: tx('The terminals your agents run in'),
  recording: tx('Meeting recording'),
  helpers: tx('Small helpers'),
}
export const nameOf = (kind) => t(NAME[kind] || kind)
// What most of today's peak was, after "most of it".
const MOSTLY = {
  llm: tx('the local model'), 'llm-chat': tx('a chat with the local model'), speech: tx('speech to text'), whisper: tx('speech to text'), voice: tx('the natural voice'),
  windows: tx('its windows'), background: tx('pages kept ready in the background'), gpu: tx('drawing its windows'), host: tx('the terminals your agents run in'), recording: tx('a meeting recording'), helpers: tx('small helpers'),
}
// "The local model, Gemma 4 E2B," (said before what it does), or its name alone.
const named = (p) => (p.model && p.kind !== 'llm-chat' ? `${nameOf(p.kind)}, ${p.model},` : nameOf(p.kind))
function sentence(p, r) {
  const mins = r.letGo?.on ? r.letGo.minutes : null
  if (p.state === 'loading') return t('{name} is loading…', { name: named(p) })
  if (p.kind === 'llm-chat') return !mins ? t('A chat with the local model holds {size} while it\'s loaded.', { size: size(p.mb) }) : mins === 1 ? t('A chat with the local model holds {size} while it\'s loaded, and lets go after a minute idle.', { size: size(p.mb) }) : t('A chat with the local model holds {size} while it\'s loaded, and lets go after {n} idle minutes.', { size: size(p.mb), n: mins })
  if (MODELS.has(p.kind)) return p.busy ? t('{name} holds {size}, and is working now.', { name: named(p), size: size(p.mb) }) : t('{name} holds {size} while it\'s loaded.', { name: named(p), size: size(p.mb) })
  if (p.kind === 'windows') return p.count === 1 ? t('One window') : t('{n} windows', { n: p.count })
  return nameOf(p.kind)
}

export default function Uses() {
  const { data: r, error, refresh } = usePoll('/footprint', 10_000)
  const { s, save } = useSettings()
  const [note, setNote] = useState(null) // { ok } | { error }
  const [busy, setBusy] = useState(null) // what's being done
  const [mine, setMine] = useState(null) // the setting as you set it, at once
  useEffect(() => { setMine(null) }, [s])
  if (!r) return (
    <section className="st-sec uses" data-setting="what-uses">
      <h4>{t('What Bridge AI Uses')}</h4>
      {error ? <p className="st-note bad"><Icon name="alert" size={13} /> {t("Couldn't measure it: {error}", { error })}</p> : <div className="skeleton-rows"><div /></div>}
    </section>
  )
  // (As saved, once the settings are here: what the server last measured with can be a look behind.)
  const saved = s?.effective?.letGo
  const letGo = mine?.letGo || (s ? { on: saved?.on !== false, minutes: r.letGo.minutesList.includes(Number(saved?.minutes)) ? Number(saved.minutes) : r.letGo.minutes } : { on: r.letGo.on, minutes: r.letGo.minutes })
  const lighter = mine?.battery ?? (s ? s.effective.battery?.lighter !== false : true)
  const top = Math.max(1, ...r.parts.map((p) => p.mb), ...(r.gone || []).map((g) => g.mb))
  const models = r.parts.filter((p) => MODELS.has(p.kind) && p.kind !== 'llm-chat' && p.state === 'loaded')
  const act = async (what, path, body, done) => {
    setBusy(what); setNote(null)
    try { const x = await api(path, { method: 'POST', body }); setNote({ ok: done(x) }); refresh() } catch (e) { setNote({ error: e.message }) }
    setBusy(null)
  }
  const letGoNow = (kind) => act(kind || 'all', '/footprint/let-go', kind ? { kind } : {}, (x) => {
    const now = x.went.filter((w) => w.now).map((w) => t(NAME[w.kind] || w.label))
    const later = x.went.filter((w) => !w.now).map((w) => t(NAME[w.kind] || w.label))
    if (!x.went.length) return t('Nothing was loaded.')
    return [now.length ? t('Let go: {what}.', { what: now.join(', ') }) : '', later.length ? t('{what} lets go as soon as it\'s done.', { what: later.join(', ') }) : ''].filter(Boolean).join(' ')
  })
  const closeWindow = (w) => act(`win-${w.id}`, '/footprint/close-window', { id: w.id }, () => t('Closed {title}.', { title: w.title || t('the window') }))
  const setLetGo = (v) => { const next = { ...letGo, ...v }; setMine((m) => ({ ...m, letGo: next })); save({ letGo: next }).then(() => refresh()) }
  const setLighter = (v) => { setMine((m) => ({ ...m, battery: v })); save({ battery: { lighter: v } }) }
  const biggest = r.windows.find((w) => w.closable)
  const peakTop = r.peak?.top && MOSTLY[r.peak.top] ? t(MOSTLY[r.peak.top]) : null
  const since = fmtTime(r.since)
  return (
    <section className="st-sec uses" data-setting="what-uses">
      <h4>{t('What Bridge AI Uses')}</h4>
      <p className="muted small">{t('The memory and processor Bridge AI and the models it runs here use. Your agents aren\'t counted.')} <More>{t('Measured on this computer every few minutes, and now while you look: Bridge AI\'s server, its windows and graphics (in the desktop app), the terminals your agents run in, the models it runs on this computer while they\'re loaded, a meeting recording\'s helpers and its other small helpers. Your agents themselves (Claude Code and the like) are programs you run, so they aren\'t counted here. It stays on this computer; usage stats send only the week\'s peak as a range.')}</More></p>
      {r.battery.on && (
        <p className="st-note uses-battery"><Icon name="battery" size={13} /><span>{lighter
          ? t('On battery, so Bridge AI does less in the background: it checks your other computers, meetings coming up and long sessions a third as often, and refreshes About You and model lists less often. Your agents, meetings and dictation work as usual.')
          : t('On battery. Do Less on Battery is off, so background work goes on as usual.')}</span></p>
      )}
      <div className="uses-kpis">
        <div className="uses-kpi" data-kpi="now"><span className="muted small">{t('Memory now')}</span><b>{size(r.total)}</b></div>
        {r.peak && <div className="uses-kpi" data-kpi="peak"><span className="muted small">{t("Today's peak")}</span><b>{size(r.peak.mb)}</b><span className="muted small">{peakTop ? t('at {time}, most of it {what}', { time: fmtTime(r.peak.at), what: peakTop }) : t('at {time}', { time: fmtTime(r.peak.at) })}</span></div>}
        {r.cpu.today.avg != null && <div className="uses-kpi" data-kpi="cpu"><span className="muted small">{t('Processor')}</span><b>{t('{n}%', { n: pct(r.cpu.today.avg) })}</b><span className="muted small">{r.measured.cpu ? t('of one core on average since {time}', { time: since }) : t('of one core on average since {time}, without the models (Windows doesn\'t say theirs)', { time: since })}</span></div>}
        {r.battery.known && r.battery.minutes > 0 && <div className="uses-kpi" data-kpi="battery"><span className="muted small">{t('On battery today')}</span><b>{span(r.battery.minutes)}</b>{r.battery.avg != null && <span className="muted small">{t('{n}% of one core on average', { n: pct(r.battery.avg) })}</span>}</div>}
      </div>
      <ul className="uses-list" aria-label={t("What's using the most")}>
        {r.parts.map((p) => (
          <li key={p.kind} className="uses-row" data-kind={p.kind} data-state={p.state || undefined}>
            <span className="uses-what">{sentence(p, r)}{p.cpu >= 1 && p.state !== 'loading' && <span className="muted small"> · {t('{n}% of one core now', { n: pct(p.cpu) })}</span>}
              {p.kind === 'windows' && biggest && p.count > 1 && <span className="muted small"> · {t('The largest you can close, {title}, uses {size}.', { title: biggest.title || t('a window'), size: size(biggest.mb) })}</span>}</span>
            <span className="uses-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, Math.round((p.mb / top) * 100))}%` }} /></span>
            <span className="uses-mb">{p.state === 'loading' ? '…' : size(p.mb)}</span>
            <span className="uses-act">
              {p.kind === 'llm' && p.state === 'loaded' && <button type="button" className="btn small" disabled={!!busy} onClick={() => letGoNow('llm')}><Icon name="stop" size={13} /> {t('Stop the local model')}</button>}
              {['speech', 'voice', 'whisper'].includes(p.kind) && p.state === 'loaded' && <button type="button" className="btn small" disabled={!!busy} onClick={() => letGoNow(p.kind)}><Icon name="shrink" size={13} /> {t('Let go now')}</button>}
              {p.kind === 'windows' && biggest && p.count > 1 && <button type="button" className="btn small" disabled={!!busy} onClick={() => closeWindow(biggest)}><Icon name="x" size={13} /> {t('Close that window')}</button>}
            </span>
          </li>
        ))}
        {(r.gone || []).filter((g) => !r.parts.some((p) => p.kind === g.kind)).map((g) => (
          <li key={`gone-${g.kind}`} className="uses-row uses-gone" data-kind={g.kind}>
            <span className="uses-what">{t('{name} let go of its memory at {time}, and loads again when it\'s next needed.', { name: named(g), time: fmtTime(g.at) })}</span>
            <span className="uses-bar ghost" aria-hidden="true"><i style={{ width: `${Math.max(2, Math.round((g.mb / top) * 100))}%` }} /></span>
            <span className="uses-mb">{t('0 of {size}', { size: size(g.mb) })}</span>
            <span className="uses-act" />
          </li>
        ))}
      </ul>
      {note?.ok && <p className="st-note ok uses-said"><Icon name="check" size={13} /> {note.ok}</p>}
      {note?.error && <p className="st-note bad uses-said"><Icon name="alert" size={13} /> {note.error}</p>}
      <div className="uses-letgo" data-setting="let-go">
        <label className="st-check"><input type="checkbox" checked={letGo.on} disabled={!s} onChange={(e) => setLetGo({ on: e.target.checked })} />
          <span><b>{t('Let models go when idle')}</b> <span className="muted small">{letGo.on ? t('The local model, speech to text and the natural voice give their memory back once they haven\'t been used for a while, and load again the next time they\'re needed (it says "Loading the model…" meanwhile).') : t('Off: a model stays loaded once it\'s loaded, until Bridge AI quits.')}</span></span></label>
        <div className="st-row">
          {letGo.on && (
            <label className="uses-after small">{t('After')} <select className="st-input ph-select" value={letGo.minutes} disabled={!s} onChange={(e) => setLetGo({ minutes: Number(e.target.value) })}>
              {r.letGo.minutesList.map((m) => <option key={m} value={m}>{m === 60 ? t('1 hour') : m === 1 ? t('1 minute') : t('{n} minutes', { n: m })}</option>)}
            </select> {t('idle')}</label>
          )}
          {models.length > 0 && <button type="button" className="btn small" disabled={!!busy || models.every((m) => m.busy)} onClick={() => letGoNow(null)}><Icon name="shrink" size={13} /> {t('Let every model go now')}</button>}
        </div>
      </div>
      {r.measured.battery && (
        <label className="st-check uses-lighter" data-setting="battery-lighter"><input type="checkbox" checked={lighter} disabled={!s} onChange={(e) => setLighter(e.target.checked)} />
          <span><b>{t('Do less on battery')}</b> <span className="muted small">{t('On battery, Bridge AI checks your other computers, meetings coming up and long sessions a third as often, and refreshes About You and model lists less often.')}</span></span></label>
      )}
    </section>
  )
}

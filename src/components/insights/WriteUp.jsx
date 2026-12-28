import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import ModelSelect from '../picker/ModelSelect.jsx'
import { api, refetch, BASE } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { openToKeep } from '../memory/open.js'
import { Part } from './parts.jsx'
import { shortDay } from './week.js'

// Overview's write-up (server/insights.js), in its More: the last 30 days and your weeks in numbers, read
// and written up by the agent or key you pick, its Try next items each with Propose to Memory (to To
// Keep, never kept by itself). Nothing is given to a model until you press it, and it says what is.
const WRITER = 'bridge-insights-writer'
const SECTIONS = [['working', tx("What's working")], ['friction', tx("What's in the way")], ['tryNext', tx('Try next')]]

// A Try next item proposed to a project's memory: one click, to the project it's about (as the
// write-up says, else your most worked-on), changed in the menu beside it. It waits in To Keep.
function Propose({ g, i, targets, onDone }) {
  const fit = targets.find((x) => g.project && x.name.toLowerCase() === g.project.toLowerCase())?.name
  const [to, setTo] = useState(fit || targets[0]?.name || '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  if (g.proposed) {
    return (
      <p className="ip-propose done small" role="status">
        <Icon name="check" size={12} /> {t('Proposed to {project}. It waits in To Keep.', { project: g.proposed.to })}{' '}
        <button type="button" className="link-btn" onClick={() => openToKeep()}>{t('To Keep')}</button>
      </p>
    )
  }
  const go = async () => {
    setBusy(true); setErr(null)
    try { await api('/insights/propose', { method: 'POST', body: { item: i, to } }); refetch('/memory'); onDone() } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return (
    <div className="ip-propose">
      <button type="button" className="btn small" disabled={busy || !to} onClick={go}><Icon name="book" size={12} /> {t('Propose to memory')}</button>
      {targets.length > 1
        ? <select className="ip-propose-to" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('Which project\'s memory')} title={t('Which project\'s memory')}>{targets.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}</select>
        : <span className="muted small ip-propose-to"><Icon name="shapes" size={11} /> {to}</span>}
      {err && <span className="error-text small" role="alert">{err}</span>}
    </div>
  )
}

export default function WriteUp({ data, refresh, setFast }) {
  const [open, setOpen] = useState(null)
  const [flash, setFlash] = useState(null)
  useEffect(() => { if (!flash) return; const id = setTimeout(() => setFlash(null), 4000); return () => clearTimeout(id) }, [flash])
  const [who, setWho] = useState(() => { try { return localStorage.getItem(WRITER) || '' } catch { return '' } })
  const r = data.report
  const writers = data.writers || []
  const targets = data.targets || []
  const pick = writers.some((w) => w.id === who) ? who : writers.some((w) => w.id === r?.who) ? r.who : writers[0]?.id || ''
  const ageDays = r ? (Date.now() - new Date(r.generatedAt)) / 864e5 : null
  const choose = (id) => { setWho(id); try { localStorage.setItem(WRITER, id) } catch { /* private window */ } }
  const write = async () => {
    try { await api('/insights/run', { method: 'POST', body: { who: pick } }); setFast(true); refresh() } catch (e) { setFlash(e.message) }
  }
  return (
    <Part id="writeup" title={t('Write-up')} end={r && <span className="muted small ins-by">{t('Written by {name}, {date}', { name: r.by, date: shortDay(r.generatedAt) })}</span>} className="in-writeup">
      {r && (
        <div className="ins-report">
          {r.summary && <p className="ins-summary">{r.summary}</p>}
          {SECTIONS.filter(([k]) => r[k]?.length).map(([k, label]) => (
            <div key={k}>
              <h4>{t(label)}</h4>
              <ul className="ins-glance">
                {r[k].map((g, i) => {
                  const id = `${k}${i}`
                  return (
                    <li key={id} className={open === id ? 'open' : ''} data-item={id}>
                      <button onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}>
                        <Icon name="chevron" size={11} className={`caret ${open === id ? 'rot90' : ''}`} />
                        <b>{g.title}</b>
                      </button>
                      <p>{g.detail}</p>
                      {k === 'tryNext' && targets.length > 0 && <Propose g={g} i={i} targets={targets} onDone={refresh} />}
                    </li>
                  )
                })}
              </ul>
              {k === 'tryNext' && !targets.length && <p className="muted small ip-propose-none">{t('To propose these to a project\'s memory, start an agent in that project from Bridge AI first.')}</p>}
            </div>
          ))}
          {r.agents?.length > 0 && (
            <div>
              <h4>{t('Your agents')}</h4>
              <ul className="ins-notes">{r.agents.map((a) => <li key={a.agent}><b>{a.agent}</b> {a.note}</li>)}</ul>
            </div>
          )}
        </div>
      )}
      {!r && !data.running && writers.length > 0 && <p className="muted small">{t('One of your agents reads the last 30 days and writes up what\'s working and what to try next.')}</p>}
      {data.error && !data.running && <p className="error-text">{data.error}</p>}
      {flash && <p className="r-flash">{flash}</p>}
      {writers.length
        ? (
          <div className="ins-actions">
            {data.running
              ? <p className="ins-running muted small"><Icon name="refresh" size={11} className="spin" /> {t('{name} is writing it. Usually a minute or two; you can close this.', { name: data.running.label })}</p>
              : <>
                {writers.length > 1 && (
                  <label className="ins-who"><span>{t('Write with')}</span>
                    <ModelSelect label={t('Write with')} value={pick} onChange={choose} rows={writers.map((w) => ({ id: w.id, name: w.label, mark: w.kind ? { kind: w.kind } : null }))} />
                  </label>
                )}
                <button className="btn" onClick={write}><Icon name="sparkle" size={12} /> {!r ? (writers.length > 1 ? t('Write Insights') : t('Write with {name}', { name: writers[0].label })) : ageDays > 7 ? t('Refresh ({n}d old)', { n: Math.round(ageDays) }) : t('Write again')}</button>
              </>}
          </div>
        )
        : (
          <div className="ins-actions">
            <p className="muted small">{t('One of your agents can write up what\'s working and what to try next. Sign in to one, or add an API key for any provider.')}</p>
            <button className="btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } }))}><Icon name="layers" size={12} /> {t('Model Providers')}</button>
          </div>
        )}
      {writers.length > 0 && !data.running && <p className="muted small ins-gives" data-gives>{t('{name} is given these sessions, with what you asked and the last reply, cut short. It also gets your meetings and your weeks as numbers, and what you keep an eye on.', { name: writers.find((w) => w.id === pick)?.label || writers[0].label })}</p>}
      {data.claudeReport && <a className="ins-claude" href={`${BASE}/api/insights/report`} target="_blank" rel="noreferrer">{t("Claude Code's own /insights report, {date}", { date: shortDay(data.claudeReport.generatedAt) })} <Icon name="external" size={10} /></a>}
    </Part>
  )
}

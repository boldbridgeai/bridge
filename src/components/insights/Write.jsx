import { useCallback, useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import ModelSelect from '../picker/ModelSelect.jsx'
import { api, usePoll } from '../../api.js'
import { ask, known } from '../../known.js'
import { t } from '../../i18n/index.js'
import { Dialog } from '../meetings/tools.jsx'
import { fmtTokens } from '../Usage.jsx'
import { num, shortDay } from './week.js'
import { counted, when } from './report.js'

// Having Overview's report written (server/report.js), over the report itself: the offer, on a row of its
// own, with what it adds, who would write it and about how many tokens they'd be given; what goes to them,
// said before the first is asked for (Ask); how far it's got, with Stop; and why it couldn't be, with the
// last good one still on the page. Opening the page asks no model anything.
const PATH = '/insights/story'
const tokens = (n) => fmtTokens(Math.round(n / 1000) * 1000).replace(/\.0+(?=[KMB])/, '').replace(/\.\d(?=K)/, '')

// What's kept, looked at again every few seconds while one is being written. set: the answer to something
// pressed here, until the next look. plan: what one now would take; asking: whether what goes is shown.
export function useWriting() {
  const [busy, setBusy] = useState(false)
  const { data, error, refresh } = usePoll(PATH, busy ? 1500 : 5 * 60 * 1000)
  const [newer, setNewer] = useState(null)
  const [plan, setPlan] = useState(null)
  const [asking, setAsking] = useState(false)
  const [err, setErr] = useState(null)
  useEffect(() => { setNewer(null) }, [data])
  const now = newer || data
  useEffect(() => { setBusy(!!now?.job) }, [now])
  // (Only when there's something for one to read: the first, or what's new since.)
  const wanted = !!now && !now.job && now.words && (now.report ? now.new > 0 : now.reads >= LEAST)
  const stamp = `${now?.report?.at || ''}:${now?.new ?? ''}:${now?.reads ?? ''}`
  useEffect(() => { let on = true; if (wanted) api(`${PATH}/plan`).then((p) => on && setPlan(p), () => {}); return () => { on = false } }, [wanted, stamp])
  const press = useCallback(async (path, body) => { setErr(null); try { setNewer(await api(`${PATH}${path}`, { method: 'POST', body })); return true } catch (e) { setErr(e.message); return false } }, [])
  return { data: now, error, refresh, set: setNewer, plan, asking, setAsking, err, press }
}
const LEAST = 3 // conversations worth reading, for a report to say more than the page does

// Who wrote it, when and from what; or what the page goes by without one.
export function By({ r, writing: { data, plan, press } }) {
  if (!r.by) return counted(r.n) && <p className="rp-by">{t('From {what}, counted on this computer.', { what: counted(r.n) })}</p>
  return (
    <div className="rp-by">
      <span>{t('Written {when} by {who}, from {what}.', { when: when(r.at), who: r.by, what: counted(r.n) })}</span>
      {!data.job && data.words && data.new > 0 && plan?.ok && <span className="rp-new"><button type="button" className="btn small" data-write="again" onClick={() => press('', { who: plan.who })}><Icon name="refresh" size={12} /> {t('Bring It Up to Date')}</button> <span>{data.new === 1 ? t('1 conversation since, about {n} tokens', { n: tokens(plan.tokens) }) : t('{k} conversations since, about {n} tokens', { k: num(data.new), n: tokens(plan.tokens) })}</span></span>}
    </div>
  )
}

const settings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
const WITHOUT = {
  closed: () => t('Bridge AI closed while the report was being written. What was read so far is kept, so it carries on from there.'),
}
// The row over the report: one at a time of how far it's got, why it couldn't be written, and the offer.
export function Writing({ writing }) {
  const { data, plan, asking, setAsking, err, press } = writing
  const { job, error } = data
  const row = job ? (
    <div className="rp-write" role="status" data-writing={job.phase}>
      <div>
        <b>{job.phase === 'writing' || !job.of ? t('Writing your report…') : t('Reading your conversations: {n} of {all}', { n: num(job.done), all: num(job.of) })}</b>
        <span className="rp-bar" aria-hidden="true"><i style={{ width: `${job.phase === 'writing' ? 88 : job.of ? 4 + (job.done / job.of) * 74 : 4}%` }} /></span>
        <p>{data.report ? t('{who} is on it. This one stays here until the new one is ready, and you can close the page.', { who: job.by }) : t('{who} is on it. You can close the page.', { who: job.by })}</p>
      </div>
      <button type="button" className="btn" data-stop onClick={() => press('/stop')}>{t('Stop')}</button>
    </div>
  ) : error ? (
    <div className="rp-write" role="alert" data-failed={error.code || ''}>
      <div>
        <b>{data.report ? t('The report couldn\'t be brought up to date') : t('The report couldn\'t be written')}</b>
        <p>{WITHOUT[error.code]?.() || error.text}</p>
      </div>
      <button type="button" className="btn" data-write="try" onClick={() => setAsking(true)}>{t('Try Again…')}</button>
    </div>
  ) : data.report || data.reads < LEAST ? null : !data.words ? (
    <div className="rp-write" data-offer="off">
      <div><b>{t('A full report isn\'t offered while the record of your time is off')}</b><p>{t('What you ask agents isn\'t kept then, so there\'s nothing to write it from.')}</p></div>
      <button type="button" className="btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-insights-at', { detail: { section: 'record' } }))}>{t('Show the Switch')}</button>
    </div>
  ) : plan?.why === 'model' ? (
    <div className="rp-write" data-offer="model">
      <div><b>{t('Have the full report written')}</b><p>{ADDS()} {t('Sign in to an agent or add a model first.')}</p></div>
      <button type="button" className="btn" onClick={() => settings('providers')}><Icon name="layers" size={13} /> {t('Model Providers')}</button>
    </div>
  ) : plan ? (
    <div className="rp-write" data-offer>
      <div><b>{ADDS()}</b><p>{plan.reader ? t('{who} writes it and {reader} takes the notes: about {n} tokens.', { who: plan.by, reader: plan.reader, n: tokens(plan.tokens) }) : t('{who} writes it, from about {n} tokens.', { who: plan.by, n: tokens(plan.tokens) })}</p></div>
      <button type="button" className="btn primary" data-write="first" onClick={() => setAsking(true)}><Icon name="wand" size={13} /> {t('Write the Full Report…')}</button>
    </div>
  ) : null
  return <>
    {row}
    {err && <p className="error-text small" role="alert">{err}</p>}
    {asking && <Ask writing={writing} onClose={() => setAsking(false)} />}
  </>
}
const ADDS = () => t('What got done, where agents went wrong in your own words, and rules and prompts made from it.')

// What goes to whom, and for how much, before it goes.
function Ask({ writing, onClose }) {
  const { data, press } = writing
  const [items, setItems] = useState(() => known('/chat/models')?.models || null)
  const [who, setWho] = useState(null)
  const [plan, setPlan] = useState(writing.plan)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { ask('/chat/models').then((r) => setItems(r.models || []), () => setItems((x) => x || [])) }, [])
  useEffect(() => { let on = true; setErr(null); api(`${PATH}/plan${who ? `?who=${encodeURIComponent(who)}` : ''}`).then((p) => on && setPlan(p), (e) => on && setErr(e.message)); return () => { on = false } }, [who])
  const write = async () => { setBusy(true); if (await press('', { who: plan.who })) onClose(); else { setBusy(false); onClose() } }
  const stale = !!who && plan?.who !== who
  return (
    <Dialog title={data.report ? t('Write the Report Again') : t('Write the Full Report')} onClose={onClose}>
      <div className="mt-fix rp-ask">
        <label className="rp-who"><span>{t('Written by')}</span><ModelSelect label={t('Written by')} value={who || plan?.who || ''} onChange={setWho} items={items} /></label>
        {plan?.why === 'small' ? <p className="error-text small" role="alert">{t('{who} reads too little at a time to write this. Pick another model.', { who: plan.by })}</p>
          : plan?.ok && <div className="rp-goes" data-goes aria-busy={stale || undefined}>
            <p>{plan.reader ? t('{reader} is given a little of each conversation: what you asked and how the agent answered, cut short. {who} writes the report from its notes, what was counted here, the names of your projects and files with the rules they have, and your meetings: what they\'re called, who was in them and their action items.', { reader: plan.reader, who: plan.by })
              : t('{who} is given a little of each conversation: what you asked and how the agent answered, cut short. It writes the report from that, what was counted here, the names of your projects and files with the rules they have, and your meetings: what they\'re called, who was in them and their action items.', { who: plan.by })}</p>
            <p>{plan.local ? t('It all stays on this computer.') : t('Keys and passwords are taken out first, and nothing goes to anyone else.')}</p>
            <p><b>{t('About {n} tokens', { n: tokens(plan.tokens) })}</b>{plan.new < plan.reads ? ` ${plan.new === 0 ? t('with no conversation to read again.') : plan.new === 1 ? t('with 1 conversation to read. The rest are read already.') : t('with {k} conversations to read. The rest are read already.', { k: num(plan.new) })}` : ` ${t('for {k} conversations. The next one reads only what\'s new.', { k: num(plan.reads) })}`}</p>
          </div>}
        {err && <p className="error-text small" role="alert">{err}</p>}
        <div className="mt-dialog-acts">
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="button" className="btn primary" data-write="go" disabled={busy || stale || !plan?.ok} onClick={write}>{t('Write It')}</button>
        </div>
      </div>
    </Dialog>
  )
}

// Asked once, under the first one.
export function Each({ writing: { data, press } }) {
  if (!data.report || data.asked || data.weekly || data.job) return null
  return (
    <div className="rp-write" data-each>
      <div><b>{t('Bring it up to date each week?')}</b><p>{t('It reads only the conversations that are new. You can turn it off in the menu at the top.')}</p></div>
      <span className="rp-acts"><button type="button" className="btn" data-weekly onClick={() => press('/weekly', { on: true })}>{t('Each Week')}</button><button type="button" className="ghost-btn" onClick={() => press('/weekly', { asked: true })}>{t('Not Now')}</button></span>
    </div>
  )
}

// What the page's menu has of it.
export function writingMenu({ data, press, setAsking }, onOld) {
  if (!data) return []
  return [
    data.report && !data.job && data.words && { label: t('Write It Again…'), icon: 'wand', run: () => setAsking(true) },
    data.report && { label: data.weekly ? t('Stop Bringing It Up to Date Each Week') : t('Bring It Up to Date Each Week'), icon: 'refresh', run: () => press('/weekly', { on: !data.weekly }) },
    data.old && { label: t('The Write-Up From {date}', { date: shortDay(data.old.at) }), icon: 'file', run: onOld },
  ]
}

// A write-up from before 3.31, as it was: gone once a report is written.
const PARTS = [['working', () => t('What\'s working')], ['friction', () => t('What\'s in the way')], ['tryNext', () => t('Try next')]]
export function Old({ onClose }) {
  const [r, setR] = useState(null)
  const [err, setErr] = useState(null)
  useEffect(() => { api(`${PATH}/old`).then(setR, (e) => setErr(e.message)) }, [])
  return (
    <Dialog title={r ? t('The Write-Up From {date}', { date: shortDay(r.generatedAt) }) : t('An Earlier Write-Up')} onClose={onClose}>
      <div className="mt-fix rp-old">
        {err && <p className="error-text small" role="alert">{err}</p>}
        {r?.summary && <p>{r.summary}</p>}
        {r && PARTS.filter(([k]) => r[k]?.length).map(([k, label]) => <section key={k}><h3>{label()}</h3><ul>{r[k].map((x, i) => <li key={i}><b>{x.title}</b> {x.detail}</li>)}</ul></section>)}
        {r && <p className="muted small">{t('Written by {name}. It goes once you have a full report written.', { name: r.by })}</p>}
      </div>
    </Dialog>
  )
}

import { useCallback, useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import ModelSelect from '../picker/ModelSelect.jsx'
import { api, usePoll } from '../../api.js'
import { ask, known } from '../../known.js'
import { t } from '../../i18n/index.js'
import { Dialog } from '../meetings/tools.jsx'
import { fmtTokens } from '../Usage.jsx'
import { num, shortDay, notHere } from './week.js'
import { listed } from './says.js'
import { on } from './side.js'
import { counted, when } from './report.js'

// Having Overview's report written (server/report.js), over the report itself: the offer, on a row of its
// own, with what it adds, who would write it and about how many tokens it takes; what goes to them, said
// before the first is asked for (Ask); how far it's got, with Stop; and why it couldn't be, with the last
// good one still on the page. Opening the page asks no model anything, and only the ones named are ever
// asked: one that isn't there is said (Missing), and another is yours to choose.
const PATH = '/insights/story'
const tokens = (n) => fmtTokens(Math.round(n / 1000) * 1000).replace(/\.0+(?=[KMB])/, '').replace(/\.\d(?=K)/, '')
const list = (xs) => listed(xs || [])

// What's kept, looked at again every few seconds while one is being written. set: the answer to something
// pressed here, until the next look. plan: what one now would take, look: worked out again; asking: whether
// what goes is shown; side: whose side of your work (side.js).
export function useWriting(side = '') {
  const [busy, setBusy] = useState(false)
  const { data, error, refresh } = usePoll(on(PATH, side), busy ? 1500 : 5 * 60 * 1000)
  const [newer, setNewer] = useState(null)
  const [plan, setPlan] = useState(null)
  const [asking, setAsking] = useState(false)
  const [err, setErr] = useState(null) // { text, code, model }
  useEffect(() => { setNewer(null) }, [data])
  const now = newer || data
  useEffect(() => { setBusy(!!now?.job) }, [now])
  // (Only when there's something for one to read: the first, or what's new since.)
  const wanted = !!now && !now.job && now.words && (now.report ? now.new > 0 : now.reads >= LEAST)
  const stamp = `${side}:${now?.report?.at || ''}:${now?.new ?? ''}:${now?.reads ?? ''}`
  const look = useCallback(() => api(on(`${PATH}/plan`, side)).then((p) => { setPlan(p); return p }, () => null), [side])
  useEffect(() => { let here = true; if (wanted) api(on(`${PATH}/plan`, side)).then((p) => here && setPlan(p), () => {}); return () => { here = false } }, [wanted, stamp])
  const press = useCallback(async (path, body) => { setErr(null); try { setNewer(await api(on(`${PATH}${path}`, side), { method: 'POST', body })); return true } catch (e) { setErr({ text: e.message, code: e.code || null, model: e.data?.model || null }); if (AGAIN.includes(e.code)) setAsking(true); return e.code || false } }, [side])
  return { data: now, error, refresh, set: setNewer, plan, look, asking, setAsking, err, setErr, press, side }
}
const AGAIN = ['moved', 'changed'] // refused as it isn't what you were shown: it's shown again
const LEAST = 3 // conversations worth reading, for a report to say more than the page does

// Where the ones that write it run, beside what they'd take: on this computer, at an address, with a
// provider, or on your account of Claude Code. (on: the server's words for each, report.js placed.)
export function Where({ by, reader, on: at }) {
  const alike = at && JSON.stringify(at.writes) === JSON.stringify(at.takes)
  const all = (x, who) => (!x ? null : x.at ? t('{who} on {where}, not on this computer', { who, where: x.at }) : x.here ? t('{who} on this computer', { who }) : x.account ? t('{who} on your account {name}', { who, name: x.account }) : t('{who} through {provider}', { who, provider: x.through }))
  const one = (x) => (!x ? null : x.at ? t('On {where}, not on this computer.', { where: x.at }) : x.here ? t('On this computer.') : x.account ? t('On your account {name}.', { name: x.account }) : x.through === by ? null : t('Through {provider}.', { provider: x.through }))
  const says = !at ? null : alike || !reader ? one(at.writes) : `${listed([all(at.writes, by), all(at.takes, reader)].filter(Boolean))}.`
  return says && <span data-where>{says}</span>
}

// How many conversations are on neither side of your work, and why (sides.js): two of them were on both.
const leftOut = (n, two) => {
  const rest = n - two
  return [
    n === 1 ? t('1 conversation isn\'t in any report, so nothing from one side of your work gets into the other\'s.') : t('{n} conversations aren\'t in any report, so nothing from one side of your work gets into the other\'s.', { n: num(n) }),
    two > 0 && (two === 1 ? t('1 was in spaces or on accounts of more than one side, or in a space put on another account since.') : t('{n} were in spaces or on accounts of more than one side, or in a space put on another account since.', { n: num(two) })),
    rest > 0 && (rest === 1 ? t('Bridge AI can\'t be certain which side 1 is on. That\'s so for an agent with one sign-in for both, run outside Bridge AI, while it was closed or before it noted every space.') : t('Bridge AI can\'t be certain which side {n} are on. That\'s so for an agent with one sign-in for both, run outside Bridge AI, while it was closed or before it noted every space.', { n: num(rest) })),
  ].filter(Boolean).join(' ')
}

// Who wrote it, when and from what; or what the page goes by without one.
export function By({ r, writing: { data, plan, press, setAsking } }) {
  const lost = data.unknown > 0 && <p className="rp-by" data-unknown>{leftOut(data.unknown, data.two || 0)}</p>
  if (!r.by) return <>{counted(r.n) && <p className="rp-by">{t('From {what}, counted on this computer.', { what: counted(r.n) })}</p>}{lost}</>
  const again = !data.job && data.words && data.new > 0 && plan?.ok
  return <>
    <div className="rp-by">
      <span>{t('Written {when} by {who}, from {what}.', { when: when(r.at), who: r.by, what: counted(r.n) })}</span>
      {again && <span className="rp-new">{data.may?.change && <button type="button" className="btn small" data-write="again" onClick={() => (plan.moved || data.turned ? setAsking(true) : press(''))}><Icon name="refresh" size={12} /> {t('Bring It Up to Date')}</button>} <span data-with>{data.new === 1 ? t('1 conversation since, about {n} tokens with {who}.', { n: tokens(plan.tokens), who: list([plan.by, plan.reader].filter(Boolean)) }) : t('{k} conversations since, about {n} tokens with {who}.', { k: num(data.new), n: tokens(plan.tokens), who: list([plan.by, plan.reader].filter(Boolean)) })} <Where {...plan} />{!data.may?.change && data.may && ` ${notHere(data.may, t('It\'s brought up to date'))}`}</span></span>}
    </div>
    {lost}
  </>
}

const settings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
const WITHOUT = {
  closed: () => t('Bridge AI closed while the report was being written. What was read so far is kept, so it carries on from there.'),
}
// The model it was to be written with, or that takes the notes, isn't there: nothing went anywhere. Tried
// again as it was, or another chosen, by you.
function Missing({ text, alone, onAgain, onOther }) {
  return (
    <div className="rp-write" role="alert" data-missing>
      <div><b>{text}</b><p>{alone ? t('No other model was asked in its place. It\'s looked for again every hour.') : t('No other model was asked in its place.')}</p></div>
      <span className="rp-acts"><button type="button" className="btn" data-write="try" onClick={onAgain}>{t('Try Again')}</button><button type="button" className="ghost-btn" data-write="other" onClick={onOther}>{t('Choose Another…')}</button></span>
    </div>
  )
}
// The model is there, and runs somewhere else than you agreed to: shown again before anything goes.
const Moved = ({ text, onLook }) => (
  <div className="rp-write" role="alert" data-moved>
    <div><b>{text}</b><p>{t('Look at where it goes now, and write it or choose another.')}</p></div>
    <button type="button" className="btn" data-write="look-again" onClick={onLook}>{t('Look Again…')}</button>
  </div>
)
// Your spaces are on other accounts than when it was written, so what goes in it isn't what it was: said, and
// nothing goes, each week or by one press, until it's been looked at.
const Turned = ({ text, weekly, onLook }) => (
  <div className="rp-write" role="alert" data-turned>
    <div><b>{t('What goes into this report has changed')}</b><p>{text} {weekly ? t('It isn\'t brought up to date by itself until you\'ve looked at it and written it again.') : t('Look at what goes now before it\'s written again.')}</p></div>
    <button type="button" className="btn" data-write="look-again" onClick={onLook}>{t('Look Again…')}</button>
  </div>
)
// The row over the report: one at a time of how far it's got, why it couldn't be written, and the offer.
export function Writing({ writing }) {
  const { data, plan, look, asking, setAsking, err, setErr, press } = writing
  const { job, error } = data
  const [last, setLast] = useState(null) // what was asked for last, for Try Again
  const may = data.may?.change !== false
  const send = async (body) => { setLast(body); return press('', body) }
  const gone = err?.code === 'missing' ? err.text : !data.job && error?.code === 'missing' ? error.text : !data.job && data.report && data.new > 0 && plan?.why === 'missing' ? plan.text : null
  const off = AGAIN.includes(err?.code) ? err.text : !data.job && error?.code === 'moved' ? error.text : !data.job && data.report && data.new > 0 && plan?.moved ? plan.moved : null
  const again = async () => { if (err || !plan || plan.why !== 'missing') return send(err ? last : undefined); setErr(null); const p = await look(); if (p?.ok && error) press('') }
  const row = job ? (
    <div className="rp-write" role="status" data-writing={job.phase}>
      <div>
        <b>{job.phase === 'writing' || !job.of ? t('Writing your report…') : t('Reading your conversations: {n} of {all}', { n: num(job.done), all: num(job.of) })}</b>
        <span className="rp-bar" aria-hidden="true"><i style={{ width: `${job.phase === 'writing' ? 88 : job.of ? 4 + (job.done / job.of) * 74 : 4}%` }} /></span>
        <p>{data.report ? t('{who} is on it. This one stays here until the new one is ready, and you can close the page.', { who: job.by }) : t('{who} is on it. You can close the page.', { who: job.by })}</p>
      </div>
      <button type="button" className="btn" data-stop onClick={() => press('/stop')}>{t('Stop')}</button>
    </div>
  ) : data.turned && may && !asking ? <Turned text={data.turned} weekly={data.weekly} onLook={() => { setErr(null); setAsking(true) }} />
  : off && may && !asking ? <Moved text={off} onLook={() => { setErr(null); setAsking(true) }} />
  : gone && may ? <Missing text={gone} alone={!err && !!error?.alone} onAgain={again} onOther={() => { setErr(null); setAsking(true) }} />
  : error || data.gaveUp ? (
    <div className="rp-write" role="alert" data-failed={error?.code || ''} data-gave-up={data.gaveUp ? '' : undefined}>
      <div>
        <b>{data.gaveUp ? t('It isn\'t brought up to date each week any more') : data.report ? t('The report couldn\'t be brought up to date') : t('The report couldn\'t be written')}</b>
        {data.gaveUp && <p>{t('It was tried 4 times, the last on {date}. Bring it up to date yourself and it goes on each week from then.', { date: shortDay(data.gaveUp) })}</p>}
        {error && <p>{WITHOUT[error.code]?.() || error.text}{error.alone && !data.gaveUp ? ` ${t('It\'s tried again by itself in a few days.')}` : ''}</p>}
        {!may && <p>{notHere(data.may, t('It\'s tried again'))}</p>}
      </div>
      {may && <button type="button" className="btn" data-write="try" onClick={() => setAsking(true)}>{t('Try Again…')}</button>}
    </div>
  ) : data.report || data.reads < LEAST ? null : !data.words ? (
    <div className="rp-write" data-offer="off">
      <div><b>{t('A full report isn\'t offered while the record of your time is off')}</b><p>{t('What you ask agents isn\'t kept then, so there\'s nothing to write it from.')}</p></div>
      <button type="button" className="btn" onClick={() => window.dispatchEvent(new CustomEvent('bridge-insights-at', { detail: { section: 'record' } }))}>{t('Show the Switch')}</button>
    </div>
  ) : plan?.why === 'model' ? (
    <div className="rp-write" data-offer="model">
      <div><b>{t('Have the full report written')}</b><p>{ADDS()} {plan.text}</p></div>
      <button type="button" className="btn" onClick={() => settings('providers')}><Icon name="layers" size={13} /> {t('Model Providers')}</button>
    </div>
  ) : plan ? (
    <div className="rp-write" data-offer>
      <div><b>{ADDS()}</b><p>{plan.reader ? t('{who} writes it and {reader} takes the notes: about {n} tokens.', { who: plan.by, reader: plan.reader, n: tokens(plan.tokens) }) : t('{who} writes it: about {n} tokens.', { who: plan.by, n: tokens(plan.tokens) })} <Where {...plan} />{may ? '' : ` ${notHere(data.may, t('It\'s written'))}`}</p></div>
      {may && <button type="button" className="btn primary" data-write="first" onClick={() => setAsking(true)}><Icon name="wand" size={13} /> {t('Write the Full Report…')}</button>}
    </div>
  ) : null
  return <>
    {row}
    {err && err.code !== 'missing' && !AGAIN.includes(err.code) && <p className="error-text small" role="alert">{err.text}</p>}
    {asking && may && <Ask writing={{ ...writing, send }} onClose={() => setAsking(false)} />}
  </>
}
const ADDS = () => t('What got done, where agents went wrong in your own words, and rules and prompts made from it.')

// What goes to whom, and for how much, before it goes. Only models that can be held to reading and
// answering are listed (plan.can), and the others said in a line.
function Ask({ writing, onClose }) {
  const { data, send, side, err: refused } = writing
  const [items, setItems] = useState(() => known('/chat/models')?.models || null)
  const [who, setWho] = useState(null)
  const [plan, setPlan] = useState(writing.plan)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [n, setN] = useState(0)
  useEffect(() => { ask('/chat/models').then((r) => setItems(r.models || []), () => setItems((x) => x || [])) }, [])
  useEffect(() => { let here = true; setErr(null); api(on(`${PATH}/plan${who ? `?who=${encodeURIComponent(who)}` : ''}`, side)).then((p) => here && setPlan(p), (e) => here && setErr(e.message)); return () => { here = false } }, [who, n, side])
  const write = async () => { setBusy(true); const r = await send({ who: plan.who, takes: plan.takes, places: plan.places }); if (AGAIN.includes(r)) { setBusy(false); setN(n + 1) } else onClose() }
  const off = AGAIN.includes(refused?.code) ? refused.text : [plan?.turned, plan?.moved].filter(Boolean).join(' ')
  const stale = !!who && plan?.who !== who
  const shown = items && plan?.can ? items.filter((m) => plan.can.includes(m.id)) : items
  return (
    <Dialog title={data.report ? t('Write the Report Again') : t('Write the Full Report')} onClose={onClose}>
      <div className="mt-fix rp-ask">
        <label className="rp-who"><span>{t('Written by')}</span><ModelSelect label={t('Written by')} value={who || plan?.who || ''} onChange={setWho} items={shown} /></label>
        {plan?.not?.length > 0 && <p className="muted small" data-left-out>{t('{names} can\'t be held to reading and answering only, so what you said isn\'t given to them.', { names: list(plan.not) })}</p>}
        {plan?.why === 'missing' ? <div role="alert" data-missing><p className="error-text small">{plan.text}</p><button type="button" className="btn small" data-write="look" onClick={() => setN(n + 1)}>{t('Try Again')}</button></div>
          : plan?.why === 'model' ? <p className="error-text small" role="alert">{plan.text}</p>
          : plan?.why === 'small' ? <p className="error-text small" role="alert">{t('{who} reads too little at a time to write this. Pick another model.', { who: plan.by })}</p>
          : plan?.ok && <div className="rp-goes" data-goes aria-busy={stale || undefined}>
            {off && <p role="alert" data-moved><b>{off}</b></p>}
            <p>{plan.reader ? t('{reader} is given a little of each conversation: what you asked and how the agent answered, cut short. {who} writes the report from its notes, with some of your own words, what was counted here, and the names of your projects and files with the rules they have.', { reader: plan.reader, who: plan.by })
              : t('{who} is given a little of each conversation: what you asked and how the agent answered, cut short. It writes the report from that, what was counted here, and the names of your projects and files with the rules they have.', { who: plan.by })}{plan.meetings ? ` ${t('Your meetings\' names and action items go to it too.')}` : ''}</p>
            {plan.elsewhere && <p data-elsewhere><b>{plan.here ? t('{reader} takes the notes, on this computer.', { reader: plan.reader || plan.by }) : t('{reader} takes the notes, through {provider}.', { reader: plan.reader || plan.by, provider: plan.elsewhere })}</b>{plan.before ? ` ${t('Last time it was {before}.', { before: plan.before })}` : ''}</p>}
            {plan.at && <p data-at>{t('{who} runs on {where}, not on this computer.', { who: plan.by, where: plan.at })}</p>}
            {plan.account && <p data-account>{t('Claude Code is asked on your account {name}, and on no other.', { name: plan.account })}</p>}
            <p>{plan.local ? t('It all stays on this computer.') : t('Keys and passwords Bridge AI recognizes are taken out first, and nothing goes to anyone else.')}</p>
            <p><b>{t('About {n} tokens', { n: tokens(plan.tokens) })}</b>{plan.new < plan.reads ? ` ${plan.new === 0 ? t('with no conversation to read again.') : plan.new === 1 ? t('with 1 conversation to read. The rest are read already.') : t('with {k} conversations to read. The rest are read already.', { k: num(plan.new) })}` : ` ${plan.reads < plan.of ? t('for {k} of {n} conversations, the newest and the longest.', { k: num(plan.reads), n: num(plan.of) }) : t('for {k} conversations.', { k: num(plan.reads) })} ${t('The next one reads only what\'s new.')}`}</p>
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
  if (!data.report || data.asked || data.weekly || data.job || data.may?.change === false) return null
  return (
    <div className="rp-write" data-each>
      <div><b>{t('Bring it up to date each week?')}</b><p>{t('It reads only the conversations that are new, with {who}. You can turn it off in the menu at the top.', { who: list([...new Set([data.with?.who, data.with?.takes].filter(Boolean))]) || t('the same model') })} <Where by={data.with?.who} reader={data.with?.takes === data.with?.who ? null : data.with?.takes} on={data.with?.on} /></p></div>
      <span className="rp-acts"><button type="button" className="btn" data-weekly onClick={() => press('/weekly', { on: true })}>{t('Each Week')}</button><button type="button" className="ghost-btn" onClick={() => press('/weekly', { asked: true })}>{t('Not Now')}</button></span>
    </div>
  )
}

// What the page's menu has of it.
export function writingMenu({ data, press, setAsking }, onOld) {
  if (!data) return []
  return [
    data.report && !data.job && data.words && data.may?.change !== false && { label: t('Write It Again…'), icon: 'wand', run: () => setAsking(true) },
    data.report && (data.weekly || data.may?.change !== false) && { label: data.weekly ? t('Stop Bringing It Up to Date Each Week') : t('Bring It Up to Date Each Week'), icon: 'refresh', run: () => press('/weekly', { on: !data.weekly }) },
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

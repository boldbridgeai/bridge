import { useMemo, useState } from 'react'
import Icon from '../Icon.jsx'
import AgentMark from '../settings/agentMark.jsx'
import { usePoll } from '../../api.js'
import { copyText } from '../../copy.js'
import { t, tx } from '../../i18n/index.js'
import { openMeeting } from '../meetings/recording.jsx'
import { fmtTokens } from '../Usage.jsx'
import { Menu } from './parts.jsx'
import { shortDay, range, num } from './week.js'
import { fromRules, fromModel, counted, when, SECTIONS } from './report.js'
import Findings, { Looking, Evidence, RuleForm, DOES, Done, openTalk, send } from './Findings.jsx'
import './report.css'

// Insights › Overview's report: what the last 30 days with agents and in meetings came to, written to you.
// Four parts at a glance, then what you worked on, what went well, where things go wrong (with what was
// said, word for word, and what shows it), and what to do about it: rules to add, things worth trying,
// prompts written for your projects, and what your meetings left open. Written by a model when you ask
// (server/report.js); until then the same sections hold what the rules find on this computer (report.js).
// Everything it says opens where it's from, and nothing it proposes is saved or started before you've
// seen it in full.
const TITLES = {
  areas: tx('What You Worked On'), well: tx('What Went Well'), wrong: tx('Where Things Go Wrong'), rules: tx('Rules to Add'),
  tries: tx('Worth Trying'), prompts: tx('Prompts to Try'), meets: tx('From Your Meetings'),
}
const GLANCE = [
  ['working', 'check', tx('What\'s Working')], ['hindering', 'alert', tx('What\'s Getting in Your Way')],
  ['quick', 'clock', tx('Quick Wins')], ['bigger', 'bulb', tx('A Bigger Idea')],
]
const go = (id) => document.querySelector(`.ip [data-section="${id}"]`)?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })

export const useReport = () => usePoll('/insights/report', 5 * 60 * 1000)

function Section({ id, children, end }) {
  return (
    <section className="rp-sec" data-section={id} aria-labelledby={`rp-${id}`}>
      <header><h2 id={`rp-${id}`}>{t(TITLES[id])}</h2>{end}</header>
      {children}
    </section>
  )
}
// Where a claim is from: a conversation or a meeting by what it began with or is called, which opens it.
function Cite({ r, quote, onError }) {
  if (!r) return null
  const open = () => (r.meeting ? openMeeting(r.meeting) : openTalk(r).catch((e) => onError(e.message)))
  return (
    <button type="button" className="rp-cite" data-cite={r.sid || r.meeting} onClick={open} title={r.meeting ? t('Open the meeting') : t('Open the conversation')}>
      {quote && <q>{quote}</q>}
      <span className="rp-from">{r.meeting ? <Icon name="meeting" size={14} /> : <AgentMark kind={r.kind} label={r.label} size={14} />}<span>{r.meeting ? r.title : r.name}</span><time>{shortDay(r.at)}</time></span>
    </button>
  )
}
// The conversations behind something, under a line that says how many.
function From({ line, cites, of, onError }) {
  const [all, setAll] = useState(false)
  const rows = cites.map((id) => of[id]).filter(Boolean)
  if (!rows.length) return line ? <p className="rp-small">{line}</p> : null
  return <>
    <button type="button" className="rp-small rp-open" aria-expanded={all} onClick={() => setAll(!all)}>{line || (rows.length === 1 ? t('1 conversation') : t('{n} conversations', { n: rows.length }))}<Icon name="chevron" size={11} /></button>
    {all && <div className="rp-cites">{rows.map((r) => <Cite key={r.sid || r.meeting} r={r} onError={onError} />)}</div>}
  </>
}
const counts = (a) => [
  a.n > 0 && (a.n === 1 ? t('1 conversation') : t('{n} conversations', { n: num(a.n) })),
  a.merged > 0 ? (a.merged === 1 ? t('1 pull request merged') : t('{n} pull requests merged', { n: num(a.merged) })) : a.commits > 0 && (a.commits === 1 ? t('1 commit') : t('{n} commits', { n: num(a.commits) })),
  a.meetings > 0 && (a.meetings === 1 ? t('1 meeting') : t('{n} meetings', { n: num(a.meetings) })),
].filter(Boolean).join(' · ')

function Areas({ list, of, onError }) {
  const most = Math.max(...list.map((a) => a.n), 1)
  return <ul className="rp-areas">{list.map((a) => (
    <li key={a.name}>
      <h3>{a.name}</h3>
      {a.text && <p>{a.text}</p>}
      {list.length > 1 && <span className="rp-share" aria-hidden="true"><i style={{ width: `${Math.max(2, (a.n / most) * 100)}%` }} /></span>}
      <From line={counts(a)} cites={a.cites || []} of={of} onError={onError} />
    </li>
  ))}</ul>
}
const THEN = { rules: tx('The rule for it'), prompts: tx('A prompt for it'), tries: tx('What to try') }
function Wrong({ x, of, onError }) {
  const shown = x.examples.filter((e) => of[e.cite])
  const talks = shown.length > 0 && <div className="rp-examples">{shown.map((e) => <Cite key={e.cite + (e.quote || '')} r={of[e.cite]} quote={e.quote} onError={onError} />)}</div>
  return (
    <article className="rp-wrong" data-wrong={x.f?.id || ''}>
      <div>
        <h3>{x.title}</h3>
        {x.text && <p>{x.text}</p>}
        {x.f && talks}
        {x.then && <button type="button" className="link-btn rp-then" onClick={() => go(x.then)}>{t(THEN[x.then])}<Icon name="chevron" size={11} /></button>}
      </div>
      <div className="rp-shows">{x.f ? <Evidence f={x.f} open={(r) => openTalk(r).catch((e) => onError(e.message))} /> : talks}</div>
    </article>
  )
}
function RuleRow({ x, onData }) {
  const [here, setHere] = useState(false)
  const changes = x.f?.id === 'helped'
  return (
    <li className="rp-row" data-rule={x.f?.id || ''}>
      <div>{here ? <RuleForm f={x.f} text={x.text} onData={onData} onClose={() => setHere(false)} /> : <><b className="rp-rule">{x.text}</b><p>{x.why}</p></>}</div>
      {!here && <button type="button" className="btn" data-does="rule" onClick={() => setHere(true)}><Icon name={changes ? 'edit' : 'book'} size={13} /> {changes ? t('Change…') : t('Add…')}</button>}
    </li>
  )
}
function TryRow({ x }) {
  return (
    <li className="rp-row" data-try={x.f?.id || x.does.does}>
      <div><b>{x.title}</b><p>{x.why}</p></div>
      <button type="button" className="btn" data-does={x.does.does} onClick={() => DOES[x.does.does](x.f || x, x.does)}><Icon name={x.does.icon} size={13} /> {x.does.label}</button>
    </li>
  )
}
function Prompt({ x }) {
  const [copied, setCopied] = useState(null) // null, 'yes', or why it couldn't be
  const copy = async () => { try { await copyText(x.text); setCopied('yes'); setTimeout(() => setCopied(null), 1600) } catch { setCopied('no') } }
  return (
    <article className="rp-prompt" data-prompt={x.f?.id || ''}>
      <header><h3>{x.title}</h3>{x.project && <span className="rp-small">{x.project}</span>}</header>
      <blockquote>{x.text}</blockquote>
      <div className="rp-acts">
        <button type="button" className="btn" data-does="agent" onClick={() => send('bridge-new-agent', { cwd: x.dir, prompt: x.text })}><Icon name="agent-plus" size={13} /> {t('Start an Agent…')}</button>
        <button type="button" className="ghost-btn" data-does="copy" onClick={copy}><Icon name={copied === 'yes' ? 'check' : 'copy'} size={13} /> {copied === 'yes' ? t('Copied') : t('Copy')}</button>
        {copied === 'no' && <span className="error-text small" role="alert">{t('Couldn\'t copy it here. Select the words and copy them instead.')}</span>}
      </div>
    </article>
  )
}

// Who wrote it, or that nobody has yet and who can, for how much: a line, and one thing to press.
function By({ r, plan, onWrite }) {
  if (r.by) return <p className="rp-by">{t('Written {when} by {who}, from {what}.', { when: when(r.at), who: r.by, what: counted(r.n) })}</p>
  return (
    <p className="rp-by">
      <span>{t('From {what}, counted on this computer without a model.', { what: counted(r.n) })}</span>
      {plan && <> <span>{t('{who} can read them and write the full report, for about {n} tokens.', { who: plan.by, n: fmtTokens(plan.tokens).replace('.0', '') })}</span> <button type="button" className="link-btn" data-write onClick={onWrite}>{t('Write the Full Report…')}</button></>}
    </p>
  )
}

// found: useFindings. you: /insights/you. menu: what else can be asked of the page; end: beside it.
export default function Report({ found, you, menu, end, children }) {
  const { data } = useReport()
  const [err, setErr] = useState(null)
  const r = useMemo(() => (data?.report ? fromModel(data.report) : fromRules({ data: found.data, you })), [data, found.data, you])
  if (!data || (!data.report && !found.data?.list)) return <Looking found={found} />
  const of = r.cites
  const has = SECTIONS.filter((s) => r[s].length)
  const glance = GLANCE.filter(([k]) => r.glance[k])
  const days = data.report ? range(r) : null
  const body = {
    areas: () => <Areas list={r.areas} of={of} onError={setErr} />,
    well: () => <ul className="rp-well">{r.well.map((x) => <li key={x.title}><h3>{x.title}</h3><p>{x.text}</p><From cites={x.cites || []} of={of} onError={setErr} /></li>)}</ul>,
    wrong: () => r.wrong.map((x) => <Wrong key={x.title} x={x} of={of} onError={setErr} />),
    rules: () => <ul className="rp-rows">{r.rules.map((x) => <RuleRow key={x.text} x={x} onData={found.set} />)}</ul>,
    tries: () => <ul className="rp-rows">{r.tries.map((x) => <TryRow key={x.title} x={x} />)}</ul>,
    prompts: () => <div className="rp-prompts">{r.prompts.map((x) => <Prompt key={x.title} x={x} />)}</div>,
    meets: () => <Findings found={found} tab="meetings" plain most={3} />,
  }
  return (
    <div className="rp" data-by={data.report ? 'model' : 'rules'}>
      <header className="rp-head">
        <div><h1>{days && Date.now() - Date.parse(r.at) > 2 * 864e5 ? days : t('Your Last 30 Days')}</h1><By r={r} plan={data.plan} /></div>
        <span className="rp-end">{end}<Menu label={t('Insights options')} items={menu} /></span>
      </header>
      <Done saved={found.data?.saved} />
      {err && <p className="error-text small" role="alert">{err}</p>}
      {glance.length > 1 && (
        <section className="rp-glance" data-section="glance" data-n={glance.length} aria-label={t('At a Glance')}>
          {glance.map(([k, icon, title]) => (
            <div key={k} data-part={k}>
              <h2><Icon name={icon} size={15} /> {t(title)}</h2>
              <p>{r.glance[k].text}</p>
              {has.includes(r.glance[k].to) && <button type="button" className="link-btn rp-then" onClick={() => go(r.glance[k].to)}>{t(TITLES[r.glance[k].to])}<Icon name="chevron" size={11} /></button>}
            </div>
          ))}
        </section>
      )}
      {has.map((s) => <Section key={s} id={s} end={s === 'meets' && <button type="button" className="link-btn" onClick={() => send('bridge-insights-at', { section: 'meetings' })}>{t('All of your meetings')}</button>}>{body[s]()}</Section>)}
      {r.later && <p className="rp-later" data-quiet>{r.later}</p>}
      {children}
    </div>
  )
}

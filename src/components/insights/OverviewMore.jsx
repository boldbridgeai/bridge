import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import AgentMark from '../settings/agentMark.jsx'
import { api, usePoll } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { Dialog } from '../meetings/tools.jsx'
import { openProjectMemory } from '../memory/open.js'
import { usePersisted } from '../layout.jsx'
import { Weeks, time } from './charts.jsx'
import { Part, Pick, Rows } from './parts.jsx'
import { shortDay, num } from './week.js'
import WriteUp from './WriteUp.jsx'

// Overview's More (Overview.jsx), closed until it's asked for: time saved, an estimate that says how it's
// worked out; where you worked from; which agents and accounts, here and on your other computers; what the
// week put in project memory; each week over time; a write-up by one of your agents; and the record of
// your time, its switch and Delete This Record. A part with nothing to say isn't there.
const HOUR = 3600000
const MIN = 60000
const sessions = (n) => (n === 1 ? t('{n} session', { n }) : t('{n} sessions', { n: num(n) }))

// ---------- Time saved, an estimate ----------
const RATES = [[0.5, tx('half an hour of yours')], [1, tx('an hour of yours')], [2, tx('two hours of yours')]]
function Num({ value, min, max, label, onSave }) {
  const [v, setV] = useState(String(value))
  useEffect(() => setV(String(value)), [value])
  const save = () => { const n = Math.round(Number(v)); if (v.trim() && n >= min && n <= max) { if (n !== value) onSave(n) } else setV(String(value)) }
  return <input className="iy-num" type="number" inputMode="numeric" min={min} max={max} value={v} aria-label={label} onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
}
function Saved({ w, how, onChanged }) {
  const [open, setOpen] = useState(false)
  const [err, setErr] = useState(null)
  const s = w.saved
  if (!s?.enough) return null
  const set = async (patch) => { setErr(null); try { await api('/insights/you/how', { method: 'POST', body: patch }); onChanged() } catch (e) { setErr(e.message) } }
  return (
    <Part id="saved" title={t('Time Saved')} end={<span className="muted small">{t('An estimate, last 30 days')}</span>}>
      <p className="in-figure" data-saved><b className="num">{t('About {time}', { time: time(s.ms) })}</b> <span className="muted">{t('of work you didn\'t have to do yourself')}</span></p>
      <div>
        <button type="button" className="link-btn iy-how" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="chevron" size={11} className={`caret ${open ? 'rot90' : ''}`} /> {t('How this is worked out')}</button>
        {open && (
          <ul className="iy-lines">
            {s.agents.ms > 0 && <li data-line="agents">
              <span>
                {t('Agents: {time} of work, each hour counted as', { time: time(s.agents.ms) })}{' '}
                <select className="us-select" value={how.rate} onChange={(e) => set({ rate: Number(e.target.value) })} aria-label={t('What an hour of an agent\'s work counts as')}>{RATES.map(([v, label]) => <option key={v} value={v}>{t(label)}</option>)}</select>
                {t(', less the {time} you spent with them', { time: time(s.agents.with) })}
              </span>
              <b className="num">{time(s.agents.saved)}</b>
            </li>}
            {s.dictation.words > 0 && <li data-line="dictation">
              <span>
                {t('Dictation: {n} words, at', { n: num(s.dictation.words) })}{' '}
                <Num value={how.wpm} min={10} max={150} label={t('Words you type in a minute')} onSave={(wpm) => set({ wpm })} />{' '}
                {t('typed words a minute, less the {time} you spoke', { time: time(s.dictation.ms) })}
              </span>
              <b className="num">{time(s.dictation.saved)}</b>
            </li>}
            {s.notes.n > 0 && <li data-line="notes">
              <span>
                {s.notes.n === 1 ? t('Meeting notes: {n} meeting, at', { n: 1 }) : t('Meeting notes: {n} meetings, at', { n: s.notes.n })}{' '}
                <Num value={how.note} min={0} max={120} label={t('Minutes saved by a meeting\'s notes')} onSave={(note) => set({ note })} />{' '}
                {t('minutes each')}
              </span>
              <b className="num">{time(s.notes.saved)}</b>
            </li>}
          </ul>
        )}
      </div>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </Part>
  )
}

// ---------- From where ----------
const FROM = [['computer', 'laptop', tx('This computer')], ['phone', 'phone', tx('Your phone')], ['other', 'laptop', tx('Another computer')]]
const did = (d) => [
  d.messages > 0 && (d.messages === 1 ? t('1 message') : t('{n} messages', { n: num(d.messages) })),
  d.answers > 0 && (d.answers === 1 ? t('1 answer') : t('{n} answers', { n: num(d.answers) })),
  d.started > 0 && (d.started === 1 ? t('1 agent started') : t('{n} agents started', { n: num(d.started) })),
].filter(Boolean).join(' · ')
function FromWhere({ w }) {
  if (!(w.you.min > 0)) return null
  const rows = FROM.map(([k, icon, label]) => ({ k, icon, label, min: w.you.from[k] || 0, did: w.did?.[k] || {} })).filter((r) => r.min || did(r.did))
  if (!rows.length) return null
  const s = w.screens
  const top = Math.max(...rows.map((r) => r.min), 1)
  return (
    <Part id="from" title={t('Where You Worked From')} end={<span className="muted small">{t('Your time, last 30 days')}</span>}>
      <Rows tone="you" rows={rows.map((r) => ({ key: r.k, icon: <Icon name={r.icon} size={15} />, name: t(r.label), sub: did(r.did) || null, value: r.min ? time(r.min * MIN) : '–', share: r.min / top, data: { 'data-from': r.k } }))} />
      {s?.n > 0 && <p className="muted small">{s.n === 1 ? t('Computer Use ran once, for {time}.', { time: time(s.seconds * 1000) }) : t('Computer Use ran {n} times, for {time} in all.', { n: s.n, time: time(s.seconds * 1000) })}</p>}
    </Part>
  )
}

// ---------- Which agents, and where ----------
const WEEK = { last: tx('last week'), now: tx('this week so far') }
// This computer's agents by tool, then your other computers', each asked now. One that can't say is told
// of in one line for all of them, not a row each.
function Computers({ which, mine }) {
  const { data: got, error, stale } = usePoll(`/insights/you/computers?week=${which}`, 10 * 60 * 1000)
  const data = stale ? null : got // (the other week's, until this one's comes)
  const waiting = !data && !error
  const [slow, setSlow] = useState(false)
  useEffect(() => { setSlow(false); if (!waiting) return; const id = setTimeout(() => setSlow(true), 1500); return () => clearTimeout(id) }, [waiting, which])
  if (error && !data) return <p className="muted small" data-computers>{t('Your other computers couldn\'t be asked: {why}', { why: error })}</p>
  if (waiting) return slow ? <p className="muted small" role="status">{t('Asking your other computers…')}</p> : null
  const all = data?.computers || []
  if (!all.length) return null
  const ok = all.filter((c) => c.state === 'ok')
  const names = (state) => all.filter((c) => c.state === state).map((c) => c.name).join(', ')
  const top = Math.max(mine, ...ok.map((c) => c.ms), 1)
  return (
    <Part id="computers" title={t('On Your Computers')} end={<span className="muted small">{t(WEEK[which])}</span>}>
      <div className="in-with" data-computers>
        {ok.length > 0 && <Rows rows={[
          { key: '', icon: <Icon name="laptop" size={15} />, name: t('This computer'), value: time(mine), share: mine / top },
          ...ok.map((c) => ({ key: c.id, icon: <Icon name="laptop" size={15} />, name: c.name, title: c.name, sub: [c.tools.map((x) => x.label).join(', '), c.projects.map((p) => p.name).join(', ')].filter(Boolean).join(' · ') || null, value: time(c.ms), share: c.ms / top, data: { 'data-state': 'ok' } })),
        ]} />}
        {names('offline') && <p className="muted small" data-state="offline">{t('Offline, so not counted: {names}', { names: names('offline') })}</p>}
        {names('older') && <p className="muted small" data-state="older">{t('Update Bridge AI on these to count them: {names}', { names: names('older') })}</p>}
        {all.filter((c) => c.state === 'failed').map((c) => <p key={c.id} className="muted small" data-state="failed">{t('{name} couldn\'t be read: {why}', { name: c.name, why: c.why })}</p>)}
      </div>
    </Part>
  )
}
function Agents({ w, accounts }) {
  const tools = w.agents.tools.filter((x) => x.ms > 0)
  const top = Math.max(...tools.map((x) => x.ms), 1)
  const most = Math.max(...accounts.map((a) => a.hours), 0.1)
  const a = w.away
  return <>
    {tools.length > 1 && (
      <Part id="agents" title={t('By Agent')} end={<span className="muted small">{t('last 30 days')}</span>}>
        <Rows rows={tools.map((x) => ({ key: x.kind, icon: <AgentMark kind={x.kind} label={x.label} size={16} />, name: x.label, value: time(x.ms), share: x.ms / top, data: { 'data-kind': x.kind } }))} />
        {a.most > 1 && <p className="muted small">{t('Up to {n} worked at once.', { n: a.most })}</p>}
      </Part>
    )}
    {accounts.length > 1 && (
      <Part id="accounts" title={t('By Account')} end={<span className="muted small">{t('last 30 days')}</span>}>
        <Rows rows={accounts.map((x) => { const name = x.id === '?' ? t('Not known') : x.account; return { key: `${x.kind}:${x.id || x.account}`, icon: <AgentMark kind={x.kind} label={x.agent} size={16} />, name, title: x.id === '?' ? t('{agent}: conversations nothing ties to one account', { agent: x.agent }) : `${x.agent}: ${name}`, value: time(x.hours * HOUR), sub: sessions(x.sessions), share: x.hours / most } })} />
      </Part>
    )}
  </>
}

// ---------- Kept in memory ----------
// The week's kept notes in project memory, by project: decisions kept, open items closed, rules added
// (never a proposal). Each opens its note in Memory.
const LEARNED = [['decisions', 'flag', tx('Decision kept')], ['closed', 'check', tx('Open item closed')], ['rules', 'book', tx('Rule added')]]
function Learned({ learned, which }) {
  if (learned?.error) return <Part id="learned" title={t('Kept in Memory')}><p className="error-text small" role="alert">{t('Project Memory couldn\'t be read: {error}', { error: learned.error })}</p></Part>
  const list = Array.isArray(learned) ? learned : []
  if (!list.length) return null
  return (
    <Part id="learned" title={t('Kept in Memory')} end={<span className="muted small">{t(WEEK[which])}</span>}>
      <div className="ip-learn">
        {list.map((p) => (
          <div key={p.id} className="ip-learn-proj" data-project={p.id}>
            <h4>{p.name}</h4>
            <ul>
              {LEARNED.flatMap(([k, icon, one]) => p[k].map((n) => (
                <li key={`${k}${n.id}`} data-kind={k}>
                  <button type="button" className="ip-learn-row" onClick={() => openProjectMemory(p.id, { note: n.id })} title={t('Open it in Memory')}>
                    <Icon name={icon} size={12} className="muted" />
                    <span className="ip-learn-title">{n.title}</span>
                    <span className="muted small ip-learn-kind">{t(one)}</span>
                  </button>
                </li>
              )))}
            </ul>
          </div>
        ))}
      </div>
    </Part>
  )
}

// ---------- Over time ----------
const FIGS = [['agents', tx('Agents worked'), 'h'], ['merged', tx('Pull requests merged'), 'x'], ['opened', tx('Pull requests opened'), 'x'], ['commits', tx('Commits'), 'x'], ['away', tx('While you were away'), 'h'], ['waiting', tx('Waited for answers'), 'h'], ['you', tx('Your time in Bridge AI'), 'h'], ['remote', tx('From a phone or another computer'), 'h'], ['saved', tx('Time saved (estimate)'), 'h'], ['meetings', tx('In meetings'), 'h'], ['dictated', tx('Words dictated'), 'n']]
function OverTime({ weeks }) {
  const [fig, setFig] = usePersisted('cc-insights-figure', 'agents')
  const has = FIGS.filter(([k]) => weeks.some((w) => w[k] > 0))
  if (weeks.length < 3 || !has.length) return null
  const [key, label, kind] = has.find(([k]) => k === fig) || has[0]
  const axis = (v) => (kind === 'h' ? t('{n} h', { n: num(v) }) : num(v))
  return (
    <Part id="over" title={t('Week by Week')} end={has.length > 1 && <Pick className="iy-fig" value={key} onPick={setFig} label={t('Which figure')} choices={has.map(([k, l]) => [k, t(l)])} />}>
      <Weeks weeks={weeks.map((w) => ({ from: w.from, value: w[key] ?? null }))} fmt={(v) => (kind === 'n' ? t('{n} words', { n: num(v) }) : axis(v))} axis={axis} label={t('{figure}, by week', { figure: t(label) })} />
    </Part>
  )
}

// ---------- The record ----------
// What's done at the computer itself, or on a phone it keeps (server/insightsyou.js person): said
// where, in place of a button that would be refused. (The app only where there is one.)
const notHere = (may, what) => (!may.keepFirst && !may.app ? t('{what} in Bridge AI on {computer} itself, or on a phone paired with it.', { what, computer: may.computer }) : may.keepFirst ? t('Keep this phone in Bridge AI on {computer} first. {what} here after that.', { computer: may.computer, what }) : t('{what} in the Bridge AI app on {computer}, or on a phone paired with it.', { what, computer: may.computer }))
const ASIDE = { weeks: tx('The weeks kept before were damaged, so they began again. The damaged file is kept beside the new one until you delete this record.'), yours: tx('What you kept an eye on was damaged, so it began again. The damaged file is kept beside the new one until you delete this record.') }
function Record({ record, may, trouble = [], onChanged }) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const go = async (fn) => { setBusy(true); setErr(null); try { await fn(); await onChanged(); setAsking(false) } catch (e) { setErr(e.message) } finally { setBusy(false) } }
  return (
    <section className="in-part iy-record" aria-labelledby="iy-record-h" data-section="record">
      <label className="iy-switch">
        <span><b id="iy-record-h">{t('Keep a Record of My Time')}</b>
          <span className="muted small">{t('Which minutes you were in Bridge AI, from which device, and in which part, project and space, with counts of messages, answers and agents started. While it\'s on, Insights also keeps what you told agents as a rule, what they stopped to ask, and the errors and files they got stuck on, without keys or passwords. None of it is part of usage statistics, and it stays on this computer unless you press Write Insights, which gives your weeks as numbers to the agent or key you pick.')}</span></span>
        <input type="checkbox" role="switch" className="tg" checked={record.on} disabled={busy || !(may.change || (may.off && record.on)) || record.why === 'unread'} onChange={(e) => { const on = e.target.checked; go(() => api('/insights/you/record', { method: 'POST', body: { on } })) }} />
      </label>
      {record.why !== 'unread' && <p className="muted small" data-kept-since>{record.on ? t('Kept since {date}. Before that, whether you were there is worked out from when you wrote to an agent.', { date: shortDay(record.since) }) : t('While it\'s off, whether you were there is worked out from when you wrote to an agent, and Insights keeps nothing you or your agents said.')}</p>}
      {record.failed && <p className="error-text small" role="alert">{t('The last minutes couldn\'t be saved to this computer\'s disk ({why}). They\'re tried again.', { why: record.failed })}</p>}
      {trouble.filter((x) => x.why === 'aside').map((x) => <p key={x.what} className="muted small" data-aside={x.what}>{t(ASIDE[x.what])}</p>)}
      {may.change
        ? <p><button type="button" className="link-btn danger" onClick={() => { setErr(null); setAsking(true) }}>{t('Delete This Record…')}</button></p>
        : <p className="muted small" data-not-here>{may.off && record.on && <>{t('You can turn it off here.')} </>}{notHere(may, may.off ? t('It\'s turned on again, and deleted,') : t('It\'s turned on or off, and deleted,'))}</p>}
      {err && !asking && <p className="error-text small" role="alert">{err}</p>}
      {asking && (
        <Dialog title={t('Delete this record?')} onClose={() => setAsking(false)}>
          <div className="mt-fix mt-confirm iy-del">
            <p>{t('Your minutes, what you did, every week kept so far, what you keep an eye on, what Insights found and the words it kept for that, and a write-up made with them are deleted.')} {t("This can't be undone.")}</p>
            <p className="muted small">{t('Your agents\' own conversations, your meetings and your dictations stay, and so do the hours they show. Lines you had remembered stay in Memory.')}</p>
            {err && <p className="error-text small" role="alert">{err}</p>}
            <div className="mt-dialog-acts">
              <button type="button" className="btn" onClick={() => setAsking(false)}>{t('Cancel')}</button>
              <button type="button" className="btn danger" disabled={busy} onClick={() => go(() => api('/insights/you/record', { method: 'DELETE' }))}>{t('Delete')}</button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}

// w: the last 30 days; which: the week your other computers and your projects' memory are asked for
// ('last', 'now'); bare: someone new, with only the record to show.
export default function OverviewMore({ you, w, which, data, refresh, setFast, onChanged, bare }) {
  // (Nothing kept yet this week: last week's.)
  const memo = which === 'now' && !data?.learned?.now?.length && !data?.learned?.now?.error ? 'last' : which
  return <>
    {!bare && <>
      <Saved w={w} how={you.how} onChanged={onChanged} />
      <FromWhere w={w} />
      <Agents w={w} accounts={data?.stats?.accounts || []} />
      <Computers which={which} mine={you[which].agents.ms} />
      <Learned learned={data?.learned?.[memo]} which={memo} />
      <OverTime weeks={you.weeks} />
    </>}
    {data?.stats?.totals?.sessions > 0 && <WriteUp data={data} refresh={refresh} setFast={setFast} />}
    <Record record={you.record} may={you.may} trouble={you.trouble} onChanged={onChanged} />
  </>
}

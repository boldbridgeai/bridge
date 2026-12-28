import { useCallback, useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import AgentMark from '../settings/agentMark.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { meetingsAt, openProjectMemory } from '../memory/open.js'
import { openMeetings } from '../meetings/recording.jsx'
import { StartAgent } from '../meetings/work.jsx'
import { mailtoOf } from '../mail/ReplyAssist.jsx'
import { makeRoutine, forTonight } from '../routineDraft.js'
import { Menu } from './parts.jsx'
import { shortDay } from './week.js'
import { says, briefly, ruleOf, goesIn, letter, quiet, listed } from './says.js'
import { Strip, Asks, Files, Saw, Lanes, Carried, Nights, Chain, Dots, Since } from './evidence.jsx'
import './findings.css'

// Insights' findings (server/findings.js), which each of its three tabs opens on: what's worth telling
// you, the best first and largest, each a sentence, why, what shows it (evidence.jsx), and a button that
// does something about it (says.js). Nothing to say is said in a line. The numbers are under them
// (parts.jsx).
const send = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }))
// What was found last, at once, and again once it's been looked for behind it. set: the answer to something
// pressed here, until the next look.
const PATH = '/insights/findings'
export function useFindings() {
  const [soon, setSoon] = useState(false)
  const { data, error, refresh } = usePoll(PATH, soon ? 2500 : 5 * 60 * 1000)
  const [newer, setNewer] = useState(null)
  useEffect(() => { setNewer(null); setSoon(!!data && (data.updating || !data.list)) }, [data])
  return { data: newer || data, error, refresh, set: setNewer }
}

// Its conversation, opened where it was left.
async function openTalk(r) {
  const out = await api('/sessions/resume', { method: 'POST', body: { kind: r.kind, sessionId: r.sid, cwd: r.cwd, label: r.name } })
  send('bridge-open-agent', { paneId: out.paneId })
}

// What shows it, for each.
function Evidence({ f, open }) {
  if (f.id === 'told') return <Strip rows={f.from} onOpen={open} line={t('A dot for each conversation you said it in')} />
  if (f.id === 'wall') return <><pre className="fd-error">{f.line}</pre><Strip rows={f.from} onOpen={open} line={t('A dot for each conversation it came up in')} /></>
  if (f.id === 'helped') return <Strip rows={[...f.from, ...f.marks.filter((m) => !f.from.some((r) => Date.parse(r.at) === m)).map((m) => ({ at: new Date(m).toISOString(), name: f.text }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))} onOpen={(r) => r.sid && open(r)} days={30 + f.days} split={{ at: Date.parse(f.at), label: t('saved as a rule') }} line={t('A dot for each time you said it')} />
  if (f.id === 'asked') return <Asks waits={f.waits} a={f.a} />
  if (f.id === 'clash') return <Files files={f.files} />
  if (f.id === 'long') return <Saw line={f.line} one={f.one} other={f.other} />
  if (f.id === 'room') return <Lanes out={f.out} free={f.free} span={f.span} />
  if (f.id === 'start') return <Carried projects={f.projects} />
  if (f.id === 'overnight') return <Nights nights={f.nights} />
  if (f.id === 'again') return <Chain run={f.run} />
  if (f.id === 'handed') return <Dots rows={[{ label: t('Handed to an agent'), dots: f.a.dots }, { label: t('Kept'), dots: f.b.dots }]} />
  if (f.id === 'promised' || (f.id === 'yours' && f.n > 1)) return <Since items={f.items} />
  return null
}

// What its button does, where that's somewhere else in Bridge AI: New Agent with its first message written,
// New Routine for tonight, the Settings part, or your to-dos. (What's done here opens under it: Finding.)
const DOES = {
  agent: (f, b) => send('bridge-new-agent', { cwd: b.cwd, prompt: b.ask }),
  handoff: () => send('bridge-open-settings', { section: 'handoff-flow' }),
  tonight: (f) => makeRoutine(forTonight({ cwd: f.where?.dir, begun: f.begun, like: f.like })),
  todos: () => { meetingsAt('todos'); openMeetings() },
}
function Button({ f, b, main, lead, onHere }) {
  const cls = main ? `btn${lead ? ' primary' : ''}` : 'btn quiet'
  const inside = <><Icon name={b.icon} size={13} /> {b.label}</>
  if (b.does === 'write') { const l = letter(f); return <a className={cls} data-does="write" href={mailtoOf(l, l.body)}>{inside}</a> }
  return <button type="button" className={cls} data-does={b.does} onClick={() => (DOES[b.does] ? DOES[b.does](f, b) : onHere(b.does))}>{inside}</button>
}

function Rule({ f, onData, onClose }) {
  const [text, setText] = useState(() => ruleOf(f))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setErr(null)
    try { const d = await api(`${PATH}/rule`, { method: 'POST', body: { id: f.id, key: f.key, text } }); refetch('/memory'); onData(d) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <form className="fd-rule" onSubmit={save}>
      <label><span className="small">{goesIn(f)}</span>
        <textarea rows={2} value={text} maxLength={200} onChange={(e) => setText(e.target.value)} autoFocus />
      </label>
      <span className="fd-acts"><button type="submit" className="btn primary" disabled={busy || !text.trim() || (f.id === 'helped' && text.trim() === f.rule)}>{f.id === 'helped' ? t('Save Change') : t('Save Rule')}</button><button type="button" className="ghost-btn" onClick={onClose}>{t('Cancel')}</button></span>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </form>
  )
}

function Finding({ f, lead, onData, onDone }) {
  const s = says(f)
  const [here, setHere] = useState(null) // what's being done about it, under it: 'rule' or 'hand'
  const [all, setAll] = useState(false)
  const [err, setErr] = useState(null)
  const open = async (r) => { setErr(null); try { await openTalk(r) } catch (e) { setErr(e.message) } }
  const notNow = async () => { setErr(null); try { onData(await api(`${PATH}/not-now`, { method: 'POST', body: { id: f.id, key: f.key } })) } catch (e) { setErr(e.message) } }
  if (!s) return null
  const shows = f.id !== 'yours' || f.n > 1
  const rows = f.from || []
  return (
    <article className={`fd${lead ? ' lead' : ''}`} data-finding={f.id}>
      <div className="fd-says">
        <h3>{s.title}</h3>
        {s.why && <p>{s.why}</p>}
        {here === 'rule' ? <Rule f={f} onData={onData} onClose={() => setHere(null)} />
          : here === 'hand' ? <StartAgent id={f.item.id} item={{ key: f.item.key }} onStarted={(r) => onDone(f, r)} onCancel={() => setHere(null)} /> : (
            <div className="fd-acts">
              {s.act && <Button f={f} b={s.act} main lead={lead} onHere={setHere} />}
              {s.also && <Button f={f} b={s.also} onHere={setHere} />}
              {rows.length > 0 && <button type="button" className="ghost-btn" aria-expanded={all} onClick={() => setAll(!all)}>{all ? t('Hide conversations') : rows.length === 1 ? t('Show the conversation') : t('Show the {n} conversations', { n: rows.length })}</button>}
              <Menu label={t('More for {what}', { what: s.title })} items={[{ label: t('Not Now'), icon: 'x', run: notNow }]} />
            </div>
          )}
        {err && <p className="error-text small" role="alert">{err}</p>}
      </div>
      {shows && <div className="fd-shows"><Evidence f={f} open={open} /></div>}
      {all && (
        <ul className="fd-from">
          {rows.map((r) => <li key={r.sid}><button type="button" onClick={() => open(r)} title={t('Open the conversation')}><AgentMark kind={r.kind} label={r.label} size={16} /><span className="fd-talk">{r.name}</span><span className="muted small">{r.place}</span><time className="muted small">{shortDay(r.at)}</time></button></li>)}
        </ul>
      )}
    </article>
  )
}

// What was just done, over the rest: a rule kept (and where), or an agent started.
function Done({ saved, started }) {
  if (started) return <p className="small in-kept" role="status" data-started><Icon name="check" size={12} /> {t('An agent in {project} has “{what}” now.', { project: started.project, what: started.what })} <button type="button" className="link-btn" onClick={() => send('bridge-open-agent', { paneId: started.paneId })}>{t('Open')}</button></p>
  if (!saved) return null
  const where = saved.projects ? listed(saved.projects) : null
  return (
    <p className="small in-kept" role="status" data-kept><Icon name="check" size={12} /> {saved.changed ? (where ? t('Changed in {project}: “{text}”', { project: where, text: saved.text }) : t('Changed in About You: “{text}”', { text: saved.text })) : where ? t('Saved as a rule in {project}: “{text}”', { project: where, text: saved.text }) : t('Added to About You: “{text}”', { text: saved.text })}{' '}
      {saved.memory && <button type="button" className="link-btn" onClick={() => openProjectMemory(saved.memory)}>{t('Memory')}</button>}
      {saved.not?.map((x) => <span key={x} className="error-text"> {x}</span>)}
    </p>
  )
}

const TABS = { work: tx('Overview'), meetings: tx('Meetings'), usage: tx('Usage') }
const AT = { work: 'overview', meetings: 'meetings', usage: 'usage' }
// found: useFindings. tab: whose. most: how many in full. elsewhere: the best of the other tabs in a line
// each, going there; with nothing of its own to say, the first of them in full instead (Overview). A
// reminder of something you know (yours) is never the large one. children: under the line there is when
// there's nothing to say.
export default function Findings({ found, tab, most = 4, elsewhere = false, children }) {
  const { data, error, set } = found
  const [started, setStarted] = useState(null)
  const onDone = useCallback(async (f, r) => {
    setStarted({ key: f.key, project: r.agent?.projectName, what: f.text || f.items?.[0]?.text, paneId: r.agent?.paneId })
    try { set(await api(`${PATH}/again`, { method: 'POST' })) } catch { /* the next look has it */ }
  }, [set])
  if (error && !data) return <p className="error-text small" role="alert">{t('What\'s worth knowing couldn\'t be looked for: {why}', { why: error })}</p>
  if (!data?.list) {
    return data?.trouble ? <p className="error-text small" role="alert">{t('What\'s worth knowing couldn\'t be looked for: {why}', { why: data.trouble })}</p>
      : data ? <p className="fd-none" role="status" data-looking>{t('Looking through your last 30 days with agents. The first time takes a minute or so.')}</p> : <div className="fd-wait" />
  }
  const list = data.list.filter((f) => f.key !== started?.key)
  const others = Object.keys(TABS).filter((x) => x !== tab)
  const mine = list.filter((f) => f.tab === tab).slice(0, most)
  const best = elsewhere ? others.map((x) => list.find((f) => f.tab === x)).filter(Boolean) : []
  const shown = mine.length ? mine : elsewhere ? list.filter((f) => f.tab === best[0]?.tab).slice(0, 2) : []
  const other = best.filter((f) => !shown.includes(f))
  return (
    <section className="fds" data-section="findings" aria-label={t('Worth knowing')}>
      <Done saved={data.saved} started={started} />
      {shown.map((f, i) => <Finding key={`${f.id}:${f.key}`} f={f} lead={i === 0 && f.id !== 'yours'} onData={set} onDone={onDone} />)}
      {!shown.length && <div className="fd-none" data-quiet><p>{quiet(tab, data.basis)}</p>{children}</div>}
      {other.length > 0 && (
        <ul className="fd-else">
          {other.map((f) => <li key={f.tab}><button type="button" onClick={() => send('bridge-insights-at', { section: AT[f.tab] })}><b>{t(TABS[f.tab])}</b><span>{briefly(f)}</span><Icon name="chevron" size={13} /></button></li>)}
        </ul>
      )}
    </section>
  )
}

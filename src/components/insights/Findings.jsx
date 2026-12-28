import { useState } from 'react'
import Icon from '../Icon.jsx'
import AgentMark from '../settings/agentMark.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { t } from '../../i18n/index.js'
import { meetingsAt, openProjectMemory } from '../memory/open.js'
import { openMeeting, openMeetings } from '../meetings/recording.jsx'
import { Menu } from './parts.jsx'
import { shortDay } from './week.js'
import { says, briefly, ruleOf } from './says.js'
import { Strip, Asks, Files, Saw, Lanes, Carried, Nights, Chain, Dots, Since } from './evidence.jsx'
import './findings.css'

// Insights' findings (server/findings.js), which each of its three tabs opens on: what's worth telling
// you, the best first and largest, each a sentence, why, what shows it (evidence.jsx), and a button that
// does something about it. Nothing to say is said in a line. The numbers are under them (parts.jsx).
const send = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }))
export const useFindings = () => usePoll('/insights/findings', 10 * 60 * 1000)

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

// What its button does. rule: opens what will be saved, first.
function doIt(f, s, { rule }) {
  if (f.id === 'told' || f.id === 'asked') return rule()
  if (s.ask) return send('bridge-new-agent', { cwd: s.cwd || f.where?.dir, prompt: s.ask })
  if (f.id === 'room') return send('bridge-open-settings', { section: 'handoff-flow' })
  if (f.id === 'overnight') return send('bridge-new-routine', {})
  if (f.id === 'again') return openMeeting(f.run.at(-1).id)
  if (f.id === 'yours') return openMeeting(f.items[0].meeting.id)
  if (f.id === 'handed') { meetingsAt('todos'); return openMeetings() }
  if (f.id === 'helped') return f.memory ? openProjectMemory(f.memory) : undefined
  if (f.id === 'promised') {
    const body = [t('Hi {who},', { who: f.who.split(/\s+/)[0] }), '', ...f.items.map((x) => t('On {date} we said you\'d {what}. Where did that get to?', { date: shortDay(x.meeting.at), what: x.text.charAt(0).toLowerCase() + x.text.slice(1) }))].join('\n')
    return window.open(`mailto:?subject=${encodeURIComponent(f.items[0].text)}&body=${encodeURIComponent(body)}`, '_self')
  }
  return undefined
}

function Rule({ f, onData, onClose }) {
  const [text, setText] = useState(() => ruleOf(f))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setErr(null)
    try { const d = await api('/insights/findings/rule', { method: 'POST', body: { id: f.id, key: f.key, text } }); refetch('/memory'); onData(d) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <form className="fd-rule" onSubmit={save}>
      <label><span className="small">{f.where ? t('Goes in {project}\'s memory, for every agent there', { project: f.where.name }) : t('Goes in About You, for every agent')}</span>
        <textarea rows={2} value={text} maxLength={200} onChange={(e) => setText(e.target.value)} autoFocus />
      </label>
      <span className="fd-acts"><button type="submit" className="btn primary" disabled={busy || !text.trim()}>{t('Save Rule')}</button><button type="button" className="ghost-btn" onClick={onClose}>{t('Cancel')}</button></span>
      {err && <p className="error-text small" role="alert">{err}</p>}
    </form>
  )
}

function Finding({ f, lead, onData }) {
  const s = says(f)
  const [rule, setRule] = useState(false)
  const [all, setAll] = useState(false)
  const [err, setErr] = useState(null)
  const open = async (r) => { setErr(null); try { await openTalk(r) } catch (e) { setErr(e.message) } }
  const notNow = async () => { setErr(null); try { onData(await api('/insights/findings/not-now', { method: 'POST', body: { id: f.id, key: f.key } })) } catch (e) { setErr(e.message) } }
  if (!s) return null
  const shows = f.id !== 'yours' || f.n > 1
  const rows = f.from || []
  return (
    <article className={`fd${lead ? ' lead' : ''}`} data-finding={f.id}>
      <div className="fd-says">
        <h3>{s.title}</h3>
        {s.why && <p>{s.why}</p>}
        {rule ? <Rule f={f} onData={onData} onClose={() => setRule(false)} /> : (
          <div className="fd-acts">
            {s.act && <button type="button" className={`btn${lead ? ' primary' : ''}`} onClick={() => doIt(f, s, { rule: () => setRule(true) })}><Icon name={s.icon} size={13} /> {s.act}</button>}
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

// What there will be once there's more to go by, a tab each.
const SOON = {
  work: () => t('Nothing worth telling you yet. In about a week of work: what you keep having to say, and where your agents get stuck.'),
  usage: () => t('Nothing worth telling you about your tokens. Once there\'s more to go by: what uses more than it needs, and limits that stopped you while something else had room.'),
  meetings: () => t('Nothing worth telling you from your meetings. After a few in a series: what keeps coming back, and what was promised and not mentioned since.'),
}
// data: /insights/findings. tab: whose. most: how many in full. elsewhere: the best of the other tabs in a line, each going there.
export default function Findings({ data, tab, most = 4, elsewhere = null, onData }) {
  if (!data) return null
  const mine = data.list.filter((f) => f.tab === tab).slice(0, most)
  const other = elsewhere ? elsewhere.map(([id, label]) => [id, label, data.list.find((f) => f.tab === id)]).filter((x) => x[2]) : []
  return (
    <section className="fds" data-section="findings" aria-label={t('Worth knowing')}>
      {data.saved && <p className="small in-kept" role="status" data-kept><Icon name="check" size={12} /> {data.saved.project ? t('Saved as a rule in {project}: “{text}”', { project: data.saved.project, text: data.saved.text }) : t('Added to About You: “{text}”', { text: data.saved.text })} {data.saved.memory && <button type="button" className="link-btn" onClick={() => openProjectMemory(data.saved.memory)}>{t('Show')}</button>}</p>}
      {mine.map((f, i) => <Finding key={`${f.id}:${f.key}`} f={f} lead={i === 0} onData={onData} />)}
      {!mine.length && <p className="fd-none">{SOON[tab]()}</p>}
      {other.length > 0 && (
        <ul className="fd-else">
          {other.map(([id, label, f]) => <li key={id}><button type="button" onClick={() => send('bridge-insights-at', { section: id })}><b>{t(label)}</b><span>{briefly(f)}</span><Icon name="chevron" size={13} /></button></li>)}
        </ul>
      )}
    </section>
  )
}

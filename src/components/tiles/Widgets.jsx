import { useEffect, useRef, useState } from 'react'
import { stoodLine } from '../../stoodin.jsx'
import Icon from '../Icon.jsx'
import { api, usePoll } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { download, canDownload } from '../../download.js'
import { openSettings } from '../SignIn.jsx'
import { where } from '../settings/search.js'
import { SOURCES, httpsOf, fileOf } from '../../../shared/widgets.js'
import { TILE, gridOf, looksOf } from '../../../shared/homelayout.js'
import { TileHead, Gi } from './parts.jsx'
import { NAMES, LOOK, ABOUT } from './tiles.js'
import { plainOf as plain } from '../../../shared/excerpt.js'
import { catalogNow, openTool } from '../tools/toolsapi.js'
import { useFeature } from '../../trials.js'
import { useEnter } from '../EnterHint.jsx'
import { TOOLS } from '../../tools.js'

// Widgets you make (shared/widgets.js; server/widgets.js): drawn from Bridge AI's own parts, never
// as markup. What a source sends is words, numbers and https links; a link opens in your browser. A
// button that changes or sends anything asks first, every time, saying what it will do (a merge
// names the repo, the branch and the commit). One that can't read says why, when it last worked,
// and offers Try again, its old data marked as old.

export const KIND = { live: tx('Live'), agent: tx('Agent'), button: tx('Button') }
const KIND_SAYS = { live: tx('Live: reads what Bridge AI reads, with no model'), agent: tx('Agent: a model runs its prompt on a schedule'), button: tx('Button: sends its words to Chief of Staff when you press it') }
const SOURCE_SAYS = {
  agents: tx('Your agents on this computer, and what each is doing'), needs: tx('What waits on you: questions, permissions and failed runs'),
  meetings: tx('Your meetings, with their notes and action items'), calendar: tx('Your calendar, read-only'), 'pull-requests': tx('Pull requests, through gh'),
  issues: tx('Issues assigned to you, through gh'), usage: tx('What your models cost, from Usage Across Every Provider'), files: tx('Files you opened lately in Studio'),
  todos: tx('Your to-dos, from your meetings and Reminders'), routines: tx('Your Scheduled Routines and how each last ran'), mcp: tx('An MCP server you added'),
}
const DOES_SAYS = { open: tx('opens the link in your browser'), tool: tx('opens the tool, for you to pick files and run it'), chief: tx('sends Chief of Staff its words, after asking'), merge: tx('merges the pull request, after asking'), fix: tx('sends the failing checks to an agent, after asking'), agent: tx('starts an agent on the issue, after asking') }
const REASON = { missing: tx("what it reads isn't there"), signedout: tx("it isn't signed in"), timedout: tx("it didn't answer in time"), other: tx('it went wrong') }
const when = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '')
const timeOf = (iso) => (iso ? new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : '')
const cents = (c) => (c == null ? null : c < 0.01 ? t('under 1¢') : c < 1 ? t('about {n}¢', { n: Math.round(c * 100) }) : `$${c.toFixed(2)}`)

// What it reads, in words, with its arguments; and what each of its buttons does.
// A Button's tool, by its name in Tools.
export const toolName = (id) => { const x = TOOLS.find((y) => y.id === id); return x ? t(x.name) : id }
const toolOf = (w) => (w.kind === 'button' && w.buttons[0]?.does === 'tool' ? w.buttons[0].tool : null)
const kindSays = (w) => (toolOf(w) ? t('Button: opens {tool} when you press it', { tool: toolName(toolOf(w)) }) : t(KIND_SAYS[w.kind]))
export function readsWords(w) {
  if (toolOf(w)) return t('Nothing: it opens {tool} when you press it, and nothing runs until you do there', { tool: toolName(toolOf(w)) })
  if (!w.reads) return w.kind === 'button' ? t('Nothing: it sends its words to Chief of Staff when you press it') : t('Nothing but its prompt')
  const args = Object.entries(w.reads.args || {}).map(([k, v]) => `${k}: ${v}`).join(', ')
  const says = SOURCE_SAYS[w.reads.source] ? t(SOURCE_SAYS[w.reads.source]) : w.reads.source
  return args ? `${says} (${args})` : says
}
// What an Agent widget asks its model, or a Button sends Chief of Staff; and the model it runs on.
const promptOf = (w) => (w.kind === 'agent' ? w.prompt : w.kind === 'button' && !toolOf(w) ? w.buttons[0]?.prompt || w.prompt : '')
const runsOn = () => t('Your model for quick jobs ({place}: Titles and tidy-ups), with its tools off', { place: where('model-jobs') })
const buttonsWords = (w) => w.buttons.map((b) => `${b.label}: ${t(DOES_SAYS[b.does] || '')}`).join('; ')
const refreshWords = (w) => (w.kind === 'live' ? (w.refresh?.every >= 60 ? t('Every {n} h · no model', { n: Math.round(w.refresh.every / 60) }) : t('Every {n} min · no model', { n: w.refresh?.every || 15 }))
  : w.kind === 'agent' ? t('{schedule} · a model run each time', { schedule: w.refresh?.schedule || '' }) : t('When you press it'))
const costWords = (w, ran = null) => (w.kind === 'live' ? t('Free: no model when it reads') : w.kind === 'agent' ? (ran ? t('About {cost} a run', { cost: ran }) : t('A model run each time, about 1–2¢ on Claude')) : t('Only when you press it'))

// The kept widgets with what each last read (asked again as Home looks: a Live one reads again once
// that's older than its refresh), and the MCP servers you added.
export function useWidgets(on = true) {
  return usePoll(on ? '/home-widgets' : null, 60_000)
}

// A button that changes or sends something: asked, every time, saying what it will do.
function Ask({ text, yes, onYes, onNo, busy }) {
  return (
    <div className="ht-ask" role="alertdialog" aria-label={text}>
      <p>{text}</p>
      <div className="ht-ask-b"><button type="button" className="btn small" onClick={onNo}>{t('Cancel')}</button><button type="button" className="btn small primary" disabled={busy} onClick={onYes}>{yes}</button></div>
    </div>
  )
}

// The inside of a widget's tile. data: what it read (or, while it's being made, its sample); d: the
// read's state ({ at, error, old, cost }). preview: drawn in Make Your Own, its buttons not pressed.
export function WidgetBody({ w, data, d = {}, preview = false, setNote, onRetry }) {
  const [ask, setAsk] = useState(null) // { b, row, text, yes }
  const [busy, setBusy] = useState(false)
  const toolsOn = useFeature('tools')
  const rows = data?.rows || []
  const f = w.fields || {}
  const cell = (r, slot) => (f[slot] ? r[f[slot]] : null)
  // (Only the source's own link field, and only an https address, ever opens.)
  const link = (r) => { const field = SOURCES[w.reads?.source]?.link; return field ? httpsOf(r[field]) : null }
  const press = async (b, row) => {
    if (preview) return
    if (b.does === 'open') { const u = row && link(row); if (u) window.open(u, '_blank', 'noopener,noreferrer'); return }
    // (A tool's form, with nothing picked: it runs only from its own button there.)
    if (b.does === 'tool') {
      const cat = catalogNow()
      if (!toolsOn) setNote({ text: t('Tools is off: turn it on in {place} to open {tool}.', { place: where('tools'), tool: toolName(b.tool) }) })
      else if (!cat) setNote({ text: t("Tools hasn't loaded yet: try again in a moment.") })
      else if (!cat.tools?.some((x) => x.id === b.tool)) setNote({ text: t("{tool} can't run on this computer.", { tool: toolName(b.tool) }) })
      else openTool(b.tool, [], 'page')
      return
    }
    if (b.does === 'chief') { setAsk({ b, row, text: t('Send Chief of Staff this? “{words}”', { words: b.prompt }), yes: t('Send') }); return }
    if (b.does === 'merge' && row) {
      const [repo, n] = String(row.key || '').split('#')
      setBusy(true)
      try {
        const p = await api(`/issues/pr?repo=${encodeURIComponent(repo)}&number=${encodeURIComponent(n)}`)
        setAsk({ b, row, p, text: t('Merge #{n}? {repo}: {branch} into {base}, at commit {commit}.', { n: p.number, repo: p.slug, branch: p.branch, base: p.base, commit: String(p.head || '').slice(0, 7) }) + (p.checks?.fail ? ` ${t('{n} checks are failing.', { n: p.checks.fail })}` : ''), yes: t('Merge') })
      } catch (e) { setNote({ text: t("Can't merge it from here: {why}", { why: e.message }) }) } finally { setBusy(false) }
      return
    }
    if (b.does === 'fix' && row) { setAsk({ b, row, text: t('Send the failing checks of {pr} to its agent?', { pr: cell(row, 'title') || row.number || '' }), yes: t('Send') }); return }
    if (b.does === 'agent' && row) setAsk({ b, row, text: t('Start an agent on {issue}?', { issue: cell(row, 'title') || row.number || '' }), yes: t('Start') })
  }
  const yes = async () => {
    const { b, row, p } = ask
    setBusy(true)
    try {
      if (b.does === 'chief') { await api(`/home-widgets/${encodeURIComponent(w.id)}/press`, { method: 'POST', body: { button: w.buttons.indexOf(b) } }); setNote({ text: t('Sent to Chief of Staff') }) }
      else if (b.does === 'merge') { await api('/issues/pr/merge', { method: 'POST', body: { repo: p.repo, number: p.number, method: p.mergeWith?.default || 'merge', head: p.head, base: p.base } }); setNote({ text: t('Merged #{n} into {base}', { n: p.number, base: p.base }) }); onRetry?.() }
      else if (b.does === 'fix') { const [repo, n] = String(row.key || '').split('#'); await api('/issues/pr/fix', { method: 'POST', body: { repo, number: Number(n) } }); setNote({ text: t('The failing checks went to its agent') }) }
      else if (b.does === 'agent') { const [repo, n] = String(row.key || '').split('#'); await api('/issues/start', { method: 'POST', body: { repo, number: Number(n) } }); setNote({ text: t('An agent is on it') }) }
      setAsk(null)
    } catch (e) { setNote({ text: e.message }) } finally { setBusy(false) }
  }
  const rowButtons = w.buttons.filter((b) => b.does !== 'chief')
  const failed = d.error && (
    <div className="ht-failed" role="alert">
      <p><Icon name="alert" size={13} /> {d.error.says || t(REASON[d.error.reason] || REASON.other)}</p>
      <p className="muted small">{d.at ? t('It last worked {when}; this is what it had then.', { when: when(d.at) }) : t("It hasn't worked yet.")}</p>
      {onRetry && <button type="button" className="link-btn" onClick={onRetry}>{t('Try again')}</button>}
    </div>
  )
  let inside
  if (w.view === 'button') {
    const b = w.buttons[0]
    inside = <button type="button" className="hw-big" onClick={() => press(b)} disabled={preview}><Icon name={b?.does === 'tool' ? TOOLS.find((x) => x.id === b.tool)?.icon || 'toolbox' : 'sparkle'} size={14} /><span>{b?.label || w.title}</span></button>
  } else if (w.kind === 'agent' && !data?.text && !d.error) {
    inside = <p className="hw-text muted">{preview ? (data?.text ? plain(data.text) : t('The first run will show here.')) : t('First run: {when}', { when: w.refresh?.schedule || '' })}</p>
  } else if (w.view === 'number' || w.view === 'chart') {
    const series = data?.series || []
    const top = Math.max(...series, 0.0001)
    inside = (
      <div className={`hw-num${w.view === 'chart' ? ' chart' : ''}`}>
        <span className="ht-big">{data?.number ?? '—'}</span>
        {series.length > 0 && <span className="hw-bars" aria-hidden="true">{series.map((v, i) => <i key={i} style={{ height: `${Math.max(6, Math.round((v / top) * 100))}%` }} />)}</span>}
        {data?.label && <span className="muted small hw-label">{data.label}</span>}
      </div>
    )
  } else if (w.view === 'text') {
    inside = <p className="hw-text">{plain(data?.text || rows.map((r) => cell(r, 'title')).filter(Boolean).join(' · '))}</p>
  } else {
    inside = rows.length ? (
      <ul className="ht-list">
        {rows.slice(0, 6).map((r, i) => (
          <li key={r.key || i} className={`ht-row${i >= 1 ? ' if-h2' : ''}${i >= 3 ? ' if-h3' : ''}`}>
            <span className="ht-row-t"><span>{cell(r, 'title') || ''}</span>{cell(r, 'meta') && <small className="muted">{cell(r, 'meta')}</small>}</span>
            {cell(r, 'badge') && <span className={`ht-tone${/fail|bad|error|late|overdue/i.test(cell(r, 'badge')) ? ' bad' : /pass|ready|done|ok/i.test(cell(r, 'badge')) ? ' good' : ''}`}>{cell(r, 'badge')}</span>}
            {rowButtons.length > 0 && <span className="ht-row-b if-roomy">{rowButtons.map((b) => <button key={b.label} type="button" className="btn small" disabled={preview || busy || (b.does === 'open' && !link(r))} onClick={() => press(b, r)} title={b.asks ? t('Asks first') : undefined}>{b.label}</button>)}</span>}
          </li>
        ))}
      </ul>
    ) : !d.error && <p className="ht-none">{data ? t('Nothing to show right now.') : t('Reading…')}</p>
  }
  const ran = w.kind === 'agent' && d.at ? t('Ran at {time}', { time: timeOf(d.at) }) + (d.cost != null ? ` · ${cents(d.cost)}` : '') : null
  return (
    <>
      {ask && <Ask text={ask.text} yes={ask.yes} busy={busy} onYes={yes} onNo={() => setAsk(null)} />}
      {failed}
      <div className={`hw-in${d.old ? ' hw-old' : ''}`}>{inside}</div>
      {/* An Agent widget always says when it last ran and what that cost (or when it first runs). */}
      <p className={`hw-foot${w.kind === 'agent' ? '' : ' if-h2'}`}><span className="hw-kind">{t(KIND[w.kind])}</span>{w.kind === 'agent' ? (ran || t('First run: {when}', { when: w.refresh?.schedule || '' })) : d.old ? t('Old: from {when}', { when: when(d.at) }) : refreshWords(w)}</p>
    </>
  )
}

// A widget's menu: what it reads, change it, share it as a file, run or read it again, take it off.
export function widgetMenu(w, { onChange, onDelete, onRetry, setNote }) {
  return [
    { label: t('What It Reads'), icon: 'info', run: () => setNote({ text: `${readsWords(w)}${w.buttons.length ? `. ${buttonsWords(w)}` : ''}` }) },
    { label: t('Change It'), icon: 'edit', run: onChange },
    w.kind !== 'button' && { label: w.kind === 'agent' ? t('Run It Now') : t('Read It Again'), icon: 'refresh', run: onRetry },
    // (The widget alone: never what it last read, when, why it failed, what it cost or its routine.)
    canDownload && { label: t('Share as a File'), icon: 'download', run: () => download(`${JSON.stringify(fileOf(w), null, 2)}\n`, `${w.title.replace(/[^\w -]+/g, '').trim() || 'widget'}.bridge-widget.json`, 'application/json') },
    '-',
    { label: t('Delete'), icon: 'trash', danger: true, run: onDelete },
  ]
}

// A widget drawn as a tile of its own size, as Home will show it (Make Your Own's preview).
function Preview({ w, sample, width }) {
  const g = gridOf(Math.max(240, width || 360), { compact: false, phone: true })
  const lk = looksOf(w.size, { ...g, cols: 2 })
  return (
    <div className="hw-prev" style={{ '--cols': 2, '--rh': `${g.rh}px`, '--gap': `${g.gap}px` }}>
      <div className={['ht', 'preview', lk.h >= 2 && 'h2', lk.h >= 3 && 'h3', lk.roomy && 'roomy', lk.narrow && 'narrow'].filter(Boolean).join(' ')} style={{ gridColumn: `span ${lk.w}`, gridRow: `span ${lk.h}` }}>
        <TileHead icon={w.icon} color={w.color} name={w.title} mine />
        <div className="ht-b"><WidgetBody w={w} data={sample} preview /></div>
      </div>
    </div>
  )
}

const SUGGEST = [tx('Pull requests waiting on my review, with Merge'), tx('Each morning, a short brief of my day'), tx('A button that preps me for my next meeting'), tx('What my models cost this week'), tx('My agents that wait on me')]

// Add to Home: Make Your Own (a Beta Feature until it's been tried with a real model), the widgets
// you made that aren't on Home, Bridge AI's own tiles that aren't, and your MCP servers to make one
// from; a widget from a file, checked and said before it's added. edit: the widget to change.
export function AddDrawer({ open, onClose, on, offered, widgets, mcp, makeOn, edit, onAddTile, onKept, onDelete, phone }) {
  const [words, setWords] = useState('')
  const [more, setMore] = useState('')
  const [draft, setDraft] = useState(null) // { widget, sample, model, does }
  const [status, setStatus] = useState(null) // { busy, text, error, fix }
  const [checked, setChecked] = useState(null) // a widget from a file, before it's added
  const prompt = useRef(null)
  const panel = useRef(null)
  const fileIn = useRef(null)
  const [width, setWidth] = useState(360)
  useEffect(() => {
    if (!open) return
    setWidth(panel.current?.clientWidth || 360)
    if (edit) { setDraft({ widget: edit, sample: edit.data || null, model: null }); setWords(edit.from || ''); setStatus({ text: t('Change it by saying what to change, then Save.') }) } else { setDraft(null); setStatus(null) }
    setChecked(null)
    setTimeout(() => (edit ? panel.current?.querySelector('#hw-more') : prompt.current)?.focus(), 0)
  }, [open, edit?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // (First, before the window's own Escape: the drawer is what's on top. Listened for once while it's
  // open: a listener put back as Home redraws, which another's Escape can make it do in the middle of
  // that key, misses it.)
  // The box's Enter as Settings › You › Enter Key has it (src/enter.js), like every message box.
  const makeRef = useRef(() => {})
  const enter = useEnter(words, () => makeRef.current())
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return undefined
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRef.current() } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [open])
  if (!open) return null
  const make = async (said, base = null) => {
    const v = said.trim()
    if (!v) { prompt.current?.focus(); return }
    setStatus({ busy: true, text: base ? t('Changing it…') : t('Choosing what it reads, its parts and its size…') })
    try {
      const r = await api('/home-widgets/make', { method: 'POST', body: { words: v, base } })
      setDraft({ widget: r.widget, sample: r.sample, model: r.model })
      setStatus({ text: t('Made by {model} from your words, with sample data. On Home it reads your own.', { model: r.model?.label || r.model?.id || t('your model') }) + (r.stoodIn ? ` ${stoodLine(r)}` : '') })
    } catch (e) {
      const noModel = /no model|add an api key|no key|can't run|none in its list/i.test(e.message)
      setStatus({ error: true, text: t("It couldn't be made: {why}", { why: e.message }), fix: noModel ? 'providers' : null })
    }
  }
  makeRef.current = () => make(words)
  const keep = async (w, id = null) => {
    setStatus({ busy: true, text: t('Adding it…') })
    try {
      const r = await api('/home-widgets', { method: 'POST', body: { widget: w, ...(id ? { id } : {}) } })
      onKept(r.widget, !id)
      setDraft(null); setWords(''); setMore(''); setStatus(null); setChecked(null)
      onClose()
    } catch (e) { setStatus({ error: true, text: t("It couldn't be added: {why}", { why: e.message }), fix: /Scheduled Routines/.test(e.message) ? 'scheduled-routines' : null }) }
  }
  const fromFile = async (f) => {
    setChecked(null)
    try {
      const text = await f.text()
      const r = await api('/home-widgets/check', { method: 'POST', body: { widget: JSON.parse(text) } })
      setChecked(r.widget)
    } catch (e) { setStatus({ error: true, text: t("{file} isn't a widget Bridge AI can add: {why}", { file: f.name, why: e.message }) }) }
  }
  const mine = (widgets || []).filter((w) => !on.includes(`w:${w.id}`))
  const own = offered.filter((id) => !on.includes(id))
  const w = draft?.widget
  const row = (key, gi, name, line, acts) => (
    <li key={key} className="hd-row"><Gi icon={gi[0]} color={gi[1]} /><span className="hd-row-t"><b>{name}</b><small>{line}</small></span><span className="hd-row-b">{acts}</span></li>
  )
  return (
    <div className={`hd-back${phone ? ' phone' : ''}`} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <aside className="hd" ref={panel} role="dialog" aria-modal="true" aria-label={edit ? t('Change {name}', { name: edit.title }) : t('Add to Home')}>
        <header className="hd-h"><b>{edit ? t('Change {name}', { name: edit.title }) : t('Add to Home')}</b><button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')}><Icon name="x" size={14} /></button></header>
        <div className="hd-scroll">
          {makeOn && (
            <section className="hd-make" aria-label={t('Make Your Own')}>
              {!edit && <div className="hd-l"><Gi icon="sparkle" color="purple" /><div><b>{t('Make Your Own')} <span className="ht-beta">{t('Beta')}</span></b><small>{t('Say what you want on Home: a list, a number, a chart or a button.')}</small></div></div>}
              {!edit && (
                <form className="hd-in" onSubmit={(e) => { e.preventDefault(); make(words) }}>
                  <textarea ref={prompt} rows={2} value={words} onChange={(e) => { setWords(e.target.value); enter.box.onSelect(e) }} placeholder={t('e.g. Pull requests waiting on my review, with Merge')} aria-label={t('What you want on Home')} maxLength={240}
                    onKeyDown={enter.onKeyDown} {...enter.box} />
                  <button type="submit" className="btn small primary" disabled={!!status?.busy || !words.trim()}>{t('Make It')}</button>
                </form>
              )}
              {!edit && !draft && <div className="chips hd-sugg">{SUGGEST.map((s) => <button key={s} type="button" className="fchip" onClick={() => { setWords(t(s)); make(t(s)) }}>{t(s)}</button>)}</div>}
              {status && <p className={`hd-status${status.error ? ' error-text' : ''}`} role={status.error ? 'alert' : 'status'}>{status.busy && <span className="spin-s" />}{status.text}{status.fix && <> <button type="button" className="link-btn" onClick={() => openSettings(status.fix)}>{t('Settings')}</button></>}</p>}
              {status?.busy && !w && <div className="hd-shimmer" aria-hidden="true" />}
              {w && (
                <>
                  <Preview w={w} sample={draft.sample} width={width - 40} />
                  <dl className="hd-how">
                    <dt>{t('Kind')}</dt><dd>{kindSays(w)}</dd>
                    <dt>{t('Reads')}</dt><dd>{readsWords(w)}</dd>
                    {promptOf(w) && <><dt>{w.kind === 'agent' ? t('Asks') : t('Sends')}</dt><dd>“{promptOf(w)}”</dd></>}
                    {w.kind === 'agent' && <><dt>{t('Runs on')}</dt><dd>{runsOn()}</dd></>}
                    <dt>{t('Updates')}</dt><dd>{refreshWords(w)}</dd>
                    <dt>{t('Costs')}</dt><dd>{costWords(w)}</dd>
                    {w.buttons.length > 0 && <><dt>{t('Buttons')}</dt><dd>{buttonsWords(w)}</dd></>}
                    <dt>{t('Size')}</dt><dd>{t('{w} × {h}; drag its corner on Home to change it', { w: w.size[0], h: w.size[1] })}</dd>
                    {w.from && <><dt>{t('From')}</dt><dd>“{w.from}”</dd></>}
                  </dl>
                  <form className="hd-in" onSubmit={(e) => { e.preventDefault(); if (more.trim()) { make(more, w); setMore('') } }}>
                    <input id="hw-more" value={more} onChange={(e) => setMore(e.target.value)} placeholder={t('Change it: e.g. only api-server, or make it bigger')} aria-label={t('Change it')} maxLength={240} />
                    <button type="submit" className="btn small" disabled={!!status?.busy || !more.trim()}>{t('Change')}</button>
                  </form>
                  <div className="hd-acts">
                    <button type="button" className="btn primary" disabled={!!status?.busy} onClick={() => keep(w, edit?.id || null)}>{edit ? t('Save') : t('Add to Home')}</button>
                    {!edit && <button type="button" className="btn" onClick={() => { setDraft(null); setStatus(null); setWords(''); prompt.current?.focus() }}>{t('Start Over')}</button>}
                  </div>
                </>
              )}
            </section>
          )}
          {!makeOn && edit && <p className="muted small">{t('Changing a widget by saying what to change is part of Widgets You Make, a Beta Feature.')} <button type="button" className="link-btn" onClick={() => openSettings('beta-home-widgets')}>{t('Settings')}</button></p>}
          {checked && (
            <section className="hd-sec hd-checked" aria-label={t('From a file')}>
              <h4>{t('From a file')}</h4>
              <Preview w={checked} sample={null} width={width - 40} />
              <dl className="hd-how">
                <dt>{t('Kind')}</dt><dd>{kindSays(checked)}</dd>
                <dt>{t('Reads')}</dt><dd>{readsWords(checked)}</dd>
                {promptOf(checked) && <><dt>{checked.kind === 'agent' ? t('Asks') : t('Sends')}</dt><dd>“{promptOf(checked)}”</dd></>}
                <dt>{t('Runs on')}</dt><dd>{checked.kind === 'agent' ? runsOn() : checked.kind === 'button' && !toolOf(checked) ? t('Chief of Staff, after asking you') : t('No model')}</dd>
                {checked.buttons.length > 0 && <><dt>{t('Buttons')}</dt><dd>{buttonsWords(checked)}</dd></>}
                <dt>{t('Updates')}</dt><dd>{refreshWords(checked)}</dd>
              </dl>
              <div className="hd-acts"><button type="button" className="btn primary" onClick={() => keep(checked)}>{t('Add to Home')}</button><button type="button" className="btn" onClick={() => setChecked(null)}>{t('Cancel')}</button></div>
            </section>
          )}
          {!edit && (
            <>
              <section className="hd-sec" aria-label={t('Made by You')}>
                <h4>{t('Made by You')}</h4>
                <ul className="hd-list">
                  {mine.map((x) => row(x.id, [x.icon, x.color], x.title, `${t(KIND[x.kind])} · ${readsWords(x)}`, (
                    <>
                      <button type="button" className="hd-del" onClick={() => onDelete(x)} aria-label={t('Delete {name}', { name: x.title })} title={t('Delete')}><Icon name="trash" size={12} /></button>
                      <button type="button" className="hd-plus" onClick={() => onAddTile(`w:${x.id}`)} aria-label={t('Add {name} to Home', { name: x.title })} title={t('Add to Home')}><Icon name="plus" size={14} /></button>
                    </>
                  )))}
                </ul>
                {!mine.length && <p className="ht-none">{(widgets || []).length ? t('Every widget you made is on Home.') : t('None yet.')}</p>}
                <button type="button" className="link-btn hd-file" onClick={() => fileIn.current?.click()}><Icon name="upload" size={12} /> {t('Add a widget from a file…')}</button>
                <input ref={fileIn} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) fromFile(f) }} />
              </section>
              <section className="hd-sec" aria-label={t("Bridge AI's Own")}>
                <h4>{t("Bridge AI's Own")}</h4>
                <ul className="hd-list">{own.map((id) => row(id, LOOK[id], t(NAMES[id]), t(ABOUT[id] || ''), <button type="button" className="hd-plus" onClick={() => onAddTile(id)} aria-label={t('Add {name} to Home', { name: t(NAMES[id]) })} title={t('Add to Home')}><Icon name="plus" size={14} /></button>))}</ul>
                {!own.length && <p className="ht-none">{t("All of Bridge AI's tiles are on Home.")}</p>}
              </section>
              {makeOn && (mcp || []).length > 0 && (
                <section className="hd-sec" aria-label={t('From Your MCP Servers')}>
                  <h4>{t('From Your MCP Servers')}</h4>
                  <ul className="hd-list">{mcp.map((name) => row(`mcp:${name}`, ['braces', 'gray'], name, t('A widget that reads one of its tools'), <button type="button" className="btn small" onClick={() => { setWords(t('From {server}: ', { server: name })); prompt.current?.focus() }}>{t('Make One')}</button>))}</ul>
                </section>
              )}
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
export const TILE_IDS = Object.keys(TILE)

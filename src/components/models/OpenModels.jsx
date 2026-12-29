import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { PaneHeader } from '../layout.jsx'
import { api, settingsChanged, usePoll } from '../../api.js'
import { ask, known } from '../../known.js'
import { t, tx, locale } from '../../i18n/index.js'
import { askedModels, takeModels } from './open.js'
import { Ask, shortSaid } from './Ask.jsx'
import { filtered, isMine, matches, runs, sorted, together } from './list.js'
import '../settings/settings.css'
import './models.css'

// Open Models, a place of its own (the sidebar's row, More's on a phone, ⌘K, the model picker's More
// open models, Settings › Model Providers): the open models people run on their own computers, free
// and offline (server/llm.js, on llama.cpp). On a phone, those of the computer it's paired with, which
// are downloaded and run there.
//   This computer, in a line: its chip and memory, and how large a model it runs well, or why none.
//   One list, a row a model, best for this computer first: who made it, what it's good at, its
//     download, the least a computer needs for it, how it runs on this one, and the one thing to do
//     with it. It's the ones Bridge AI has tried (GET /api/llm), then the ones people get most (GET
//     /api/llm/catalog, a file that comes with Bridge AI: nothing is asked of Hugging Face to show it).
//     Those too big are left out until you turn Runs on this computer off.
//   A row opens under itself: what it needs in full, how much it reads, its files and its page; for one
//     that's downloaded, an agent on it, Bridge AI's own jobs, and Remove.
//   What you type filters the list. Search Hugging Face, under it, is the only thing that asks there,
//     and what it finds comes in the same rows. Nothing downloads before you press Download.
// Speeds are estimates until a model has answered here once; then they're what was measured.

const openSettings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
const enc = encodeURIComponent
// 4.6 GB, 12 GB, 820 MB.
const gb = (bytes) => {
  const n = bytes / 1e9
  if (n < 0.95) return t('{n} MB', { n: Math.max(1, Math.round(bytes / 1e6)) })
  return t('{n} GB', { n: n < 10 ? n.toLocaleString(locale(), { maximumFractionDigits: 1 }) : Math.round(n).toLocaleString(locale()) })
}
const GOOD = {
  coding: tx('coding'), writing: tx('writing'), long: tx('long documents'), reasoning: tx('problem solving'),
  summaries: tx('summaries'), quick: tx('quick answers'), agents: tx('agents'),
}
const joined = (list) => list.filter(Boolean).join(' · ')
const upper = (s) => s[0].toLocaleUpperCase(locale()) + s.slice(1)
const goodAt = (m) => {
  const said = [...(m.good || []), ...(m.agents?.length ? ['agents'] : [])].filter((c) => GOOD[c]).map((c) => t(GOOD[c])).join(', ')
  return said && upper(said)
}
// The coding agents a model has been found good enough for (server/llm.js agents), by name.
const AGENTS = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' }
const agentsOf = (m) => (m.agents || []).map((k) => AGENTS[k]).filter(Boolean).join(', ')
const leftSaid = (s) => (s == null || !Number.isFinite(s) ? null : s < 60 ? t('less than a minute left') : s < 5400 ? t('about {n} min left', { n: Math.round(s / 60) }) : t('about {n} hours left', { n: Math.round(s / 3600) }))
const byline = (m) => (m.packager ? t('{maker}, packaged by {packager}', { maker: m.by, packager: m.packager }) : m.basedOn ? t('{maker}, from a model by {other}', { maker: m.by, other: m.basedOn }) : m.by)
const pace = (w) => (w.high <= 1 ? t('A word a second') : w.low === w.high ? t('{n} words a second', { n: w.low }) : t('{low} to {high} words a second', { low: w.low, high: w.high }))
const monthOf = (d) => { const at = new Date(`${d}T12:00:00Z`); return Number.isNaN(+at) ? null : at.toLocaleDateString(locale(), { month: 'long', year: 'numeric' }) }
const memory = (n) => (n ? t('{n} GB memory', { n }) : t('Over 512 GB'))
// What it needs of a computer's graphics, in the row, for a computer of this one's kind.
const graphics = (m, c) => (!m.gpu ? null : c.platform === 'darwin' ? t('Apple silicon') : t('Graphics card'))

// How a model runs here: { how: good, tight or no, said }.
function hereSaid(m, c) {
  if (m.level === 'good') return { how: m.slow ? 'tight' : 'good', said: m.slow ? t('Runs slowly') : t('Runs well') }
  if (m.level === 'tight') return { how: 'tight', said: m.slow ? t('Tight and slow') : t('Tight') }
  if (m.cant) return { how: 'no', said: t("Can't be run") }
  if (m.code === 'gpu') return { how: 'no', said: c.platform === 'darwin' ? t('Needs Apple silicon') : t('Needs a graphics card') }
  if (m.code !== 'memory') return { how: 'no', said: t("Doesn't run here") }
  return { how: 'no', said: m.least ? t('Needs {n} GB', { n: m.least }) : t('Needs over 512 GB') }
}

// What went wrong and what to do about it, with the way there.
function Problem({ text, code, url, retry }) {
  return (
    <p className="om-problem" role="alert">
      <Icon name="alert" size={13} /> <span>{text} {url && <a className="link-btn" href={url} target="_blank" rel="noreferrer">{t('Open its page')}</a>} {(code === 'gated' || code === 'key') && <button type="button" className="link-btn" onClick={() => openSettings('providers-hosted')}>{t('Hugging Face key')}</button>}{retry && <button type="button" className="link-btn" onClick={retry}>{t('Try Again')}</button>}</span>
    </p>
  )
}

// ---------- A row, opened ----------
function Files({ repo, act, busy, models, c }) {
  const [s, setS] = useState(null) // null, { files } or { error }
  const load = useCallback(() => { setS(null); api(`/llm/hf/files?repo=${enc(repo)}`).then(setS, (e) => setS({ error: e.message })) }, [repo])
  useEffect(() => { load() }, [load])
  if (!s) return <div className="skeleton-rows"><div /><div /></div>
  if (s.error) return <Problem text={s.error} retry={load} />
  if (!s.files?.length) return <p className="om-none">{s.why || t('It has no file Bridge AI can run.')}</p>
  return (
    <ul className="om-files" aria-label={t('Files')}>
      {s.files.map((f) => {
        const mine = models.find((x) => x.id === f.id)
        return (
          <li key={f.id} data-om-file={f.file}>
            <span className="om-file-name"><b>{f.quant}</b> <span title={f.file}>{joined([gb(f.bytes), f.noSum ? t("Hugging Face gives no way to check it, so it can't be downloaded here") : hereSaid(f, c).said, f.fits && f.words ? pace(f.words) : null, f.recommended ? t('The one picked') : null])}</span></span>
            {f.fits && (mine && (mine.have || mine.downloading || mine.paused)
              ? <span className="om-done"><Icon name="check" size={13} /> {mine.have ? t('Downloaded') : t('On its way')}</span>
              : <button type="button" className="ghost-btn" disabled={busy} aria-label={t('Download {name}', { name: f.file })} onClick={() => act(repo, () => api('/llm/download', { method: 'POST', body: { hf: { repo: s.repo, rev: s.rev, files: f.files } } }))}><Icon name="download" size={12} /> {t('Download')}</button>)}
          </li>
        )
      })}
    </ul>
  )
}

// Everything a computer needs for it, and what there is to know of it.
function Details({ m, c, s, act, busy, setAsked, agents, onNewAgent }) {
  const [files, setFiles] = useState(false)
  const repo = m.custom || m.untried ? m.repo : null
  const system = c.platform === 'darwin' && c.system?.macos ? t('macOS {v} or later', { v: c.system.macos }) : c.platform === 'linux' && c.system?.glibc ? t('Linux with glibc {v} or later', { v: c.system.glibc }) : null
  const facts = m.cant ? [] : [
    [t('Memory'), m.least == null ? t('More than 512 GB') : m.well === m.least ? t('{n} GB or more', { n: m.least }) : m.well ? t('{n} GB at least, {well} GB to run it well', { n: m.least, well: m.well }) : t('{n} GB at least', { n: m.least }), 'memory'],
    [t('Graphics'), !m.gpu ? t('Any, or none') : m.card ? t('Apple silicon, or a graphics card ({n} GB holds all of it)', { n: m.card }) : t('Apple silicon, or a graphics card'), 'graphics'],
    [t('Disk'), c.freeDisk != null && !m.have ? t('{size}, and {free} is free', { size: gb(m.bytes), free: gb(c.freeDisk) }) : gb(m.bytes), 'disk'],
    system && [t('System'), system, 'system'],
    runs(m) && m.pages && [t('Reads'), t('About {n} pages at a time', { n: m.pages }), 'reads'],
    runs(m) && m.takes && [t('While it runs'), t('Takes about {n} GB of memory here', { n: m.takes < 10 ? m.takes.toLocaleString(locale()) : Math.round(m.takes) }), 'takes'],
  ].filter(Boolean)
  const about = [
    goodAt(m) && [t('Good at'), goodAt(m), 'good'],
    agentsOf(m) && [t('Agents'), t('Good enough to run {list}', { list: agentsOf(m) }), 'agents'],
    m.rough && [t('Answers'), t("Rougher than the full model's: it's packed small to fit"), 'rough'],
    [t('Made by'), byline(m), 'by'],
    [t('License'), m.license, 'licence'],
    m.out && monthOf(m.out) && [t('Released'), monthOf(m.out), 'out'],
    m.untried && [t('Bridge AI'), m.found || m.custom ? t("Hasn't tried this one") : t("Hasn't tried this one. It's here because many people use it"), 'untried'],
    m.file && [t('File'), <span key="f" className="om-file">{m.file}</span>, 'file'],
  ].filter(Boolean)
  const list = (rows) => <dl>{rows.map(([k, v, id]) => <div key={id} data-om-fact={id}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  const can = m.have && runs(m)
  return (
    <div className="om-more" id={`om-more-${m.id}`}>
      {m.why && (m.cant || m.level === 'no') && <p className="om-none">{m.why}</p>}
      <div className="om-facts">{facts.length > 0 && list(facts)}{list(about)}</div>
      <div className="om-acts">
        {can && onNewAgent && agents.length > 0 && <button type="button" className="btn small" disabled={busy} data-om-agent onClick={() => onNewAgent({ mode: 'project', kind: agents[0].kind, model: `bridge:${m.id}` })}><Icon name="bot" size={12} /> {agents.length > 1 ? t('Start an Agent') : t('Start {agent}', { agent: agents[0].label })}</button>}
        {can && !m.using && <button type="button" className="btn small" disabled={busy} title={t('Tidying what you say, short notes and other jobs set to stay on this computer')} onClick={() => act(m.id, async () => { await api('/settings', { method: 'PATCH', body: { llmModel: m.id } }); return api('/llm') })}>{t("Use for Bridge AI's Jobs")}</button>}
        {can && m.using && <button type="button" className="ghost-btn" onClick={() => openSettings('models')}>{t("Which of Bridge AI's Jobs Stay Here")}</button>}
        {repo && s.runtime?.ok && !m.cant && !files && <button type="button" className="ghost-btn" onClick={() => setFiles(true)}>{t('Choose Another File')}</button>}
        {/* (Only one known to run there: which of the others do is known once there's a key.) */}
        {!runs(m) && m.hosted && !m.untried && !s.hubKey && <button type="button" className="ghost-btn" onClick={() => openSettings('providers-hosted')}>{t('Add a Hugging Face Key to Run It There')}</button>}
        {m.url && <a className="ghost-btn" href={m.url} target="_blank" rel="noreferrer">{t('Its Page on Hugging Face')} <Icon name="external" size={11} /></a>}
        {(m.have || (m.custom && !m.downloading && !m.paused)) && <button type="button" className="ghost-btn" disabled={busy} aria-label={t('Remove {name}', { name: m.label })} onClick={() => (m.have ? setAsked(`remove:${m.id}`) : act(m.id, () => api(`/llm?model=${enc(m.id)}`, { method: 'DELETE' })))}>{t('Remove')}</button>}
      </div>
      {files && <Files repo={repo} act={act} busy={busy} models={s.models} c={c} />}
    </div>
  )
}

// ---------- A row ----------
function Row({ m, c, open, onOpen, act: go, below, children, ...rest }) {
  const here = m.theirs ? null : hereSaid(m, c)
  const d = m.downloading || m.paused
  const stopped = !!m.downloading?.error
  const going = !!m.downloading && !stopped
  return (
    <tbody role="rowgroup" className={`om-row${open ? ' open' : ''}${here?.how === 'no' ? ' no' : ''}`} {...rest}>
      <tr role="row" className="om-line" onClick={(e) => { if (onOpen && !e.target.closest('button, a, .om-act') && !String(window.getSelection())) onOpen() }}>
        <th role="rowheader" scope="row" className="om-name">
          {onOpen
            ? <button type="button" className="om-open" aria-expanded={open} aria-controls={open ? `om-more-${m.id}` : undefined} title={m.label} onClick={onOpen}><Icon name="chevron" size={12} /><b>{m.label}</b></button>
            : <span className="om-open" title={m.label}><b>{m.label}</b></span>}
          {(m.recommended || m.using || m.have) && <span className="om-tag">{m.recommended && !m.have ? <span className="om-rec">{t('Recommended')}</span> : <><Icon name="check" size={11} /> {m.using ? t('In use') : t('Downloaded')}</>}</span>}
          {/* (Narrow, the row's second line in place of three cells: how large, what it needs, whose.) */}
          <span className="om-brief">{joined([m.bytes && !m.theirs && gb(m.bytes), !m.theirs && !m.cant && memory(m.least), m.by, !m.have && (m.gated ? t('Asks you to agree first') : m.untried && t('Not tried yet'))])}</span>
          <span className="om-by">
            <span>{m.by}</span>
            {m.recommended && <>{' '}<span className="om-rec">{t('Recommended')}</span></>}
            {m.using && <>{' '}<span className="om-using" title={t('Tidying what you say, short notes and other jobs set to stay on this computer')}><Icon name="check" size={11} /> {t("In use for Bridge AI's jobs")}</span></>}
            {m.untried && !m.have && <>{' '}<span title={m.found || m.custom ? undefined : t("Bridge AI hasn't tried this one. It's here because many people use it.")}>{t('Not tried yet')}</span></>}
            {m.gated && !m.have && <>{' '}<span>{t('Asks you to agree first')}</span></>}
          </span>
        </th>
        <td role="cell" className="om-good" title={goodAt(m) || undefined}><span>{goodAt(m)}</span></td>
        <td role="cell" className="om-size">{m.bytes ? <span>{gb(m.bytes)}</span> : null}{m.have && <small>{t('Downloaded')}</small>}</td>
        <td role="cell" className="om-needs">{m.theirs || m.cant ? null : <><span>{memory(m.least)}</span>{graphics(m, c) && <small>{graphics(m, c)}</small>}</>}</td>
        <td role="cell" className="om-here">
          {d ? (
            <span className="om-progress">
              <span className="vs-bar" role="progressbar" aria-valuenow={d.percent} aria-valuemin={0} aria-valuemax={100} aria-label={t('Downloading {model}', { model: m.label })}><span style={{ width: `${d.percent}%` }} /></span>
              <small>{going ? joined([`${d.percent}%`, leftSaid(d.seconds)]) : stopped ? t('Stopped at {n}%', { n: d.percent }) : t('Paused at {n}%', { n: d.percent })}</small>
            </span>
          ) : here && <>
            <span className={`om-fit ${here.how}`} title={m.level === 'tight' ? t('It runs, and leaves little memory for your other apps while it does.') : undefined}>{here.how === 'good' ? <Icon name="check" size={13} /> : <i aria-hidden="true" />}{here.said}</span>
            {runs(m) && m.words && <small title={m.words.measured ? t('Measured here, as it answered') : t('An estimate, until it has answered here once')}>{pace(m.words)}</small>}
          </>}
        </td>
        <td role="cell" className="om-act">{go}</td>
      </tr>
      {(below || open) && <tr role="row" className="om-under"><td role="cell" colSpan={6}>{below}{open && children}</td></tr>}
    </tbody>
  )
}

// A model a search of Hugging Face found, as a row has it. name: its own, so two of one name are told apart.
const foundRow = (r) => ({
  ...r, ...(r.pick || {}), id: r.pick?.id || `found:${r.repo}`, label: r.name, bytes: r.pick?.bytes || 0, file: r.pick?.file || null,
  why: r.pick ? r.pick.why : r.why, cant: !r.pick, untried: true, recommended: false, gpu: !!r.pick?.gpu, hosted: r.from || r.repo, runsHosted: r.runsHosted, found: r,
})
const SORT_NAMES = { best: tx('Best for this computer'), small: tx('Smallest'), fast: tx('Fastest'), new: tx('Newest') }

// ---------- The page ----------
export default function OpenModels({ phone = false, onOpenAgent, onNewAgent = null }) {
  const [kinds, setKinds] = useState(() => known('/agent-kinds'))
  useEffect(() => { ask('/agent-kinds').then(setKinds, () => {}) }, [])
  const [going, setGoing] = useState(false)
  const poll = usePoll('/llm', going ? 1000 : 15_000)
  const theirs = usePoll('/local-models', 60_000)
  const [rest, setRest] = useState(null) // the catalogue: null, { models } or { error }
  const load = useCallback(() => { api('/llm/catalog').then(setRest, (e) => setRest({ models: [], error: e.status === 404 ? null : e.message })) }, [])
  const [mine, setMine] = useState(null) // the answer to what you just pressed, until the next look
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null) // { id, message, code, url }
  const [asked, setAsked] = useState(null) // what's being asked about in place: "remove:<id>", "chat:<id>", "hosted:<id>"
  const [q, setQ] = useState('')
  const [good, setGood] = useState('')
  const [sort, setSort] = useState('best')
  const [fits, setFits] = useState(true)
  const [open, setOpen] = useState(null) // the row that's open, by its model's id
  const [hub, setHub] = useState(null) // a search of Hugging Face: null, { q, loading }, { q, error } or { q, results, left }
  const page = useRef(null)
  const box = useRef(null)
  const last = useRef(0)
  useEffect(() => { setMine(null) }, [poll.data])
  const s = mine || poll.data
  // (Again once there's a Hugging Face key and what it runs is known: those have Run on Hugging Face.)
  const there = s?.models ? `${!!s.hubKey} ${[...s.models, ...s.hidden].filter((m) => m.runsHosted).length}` : ''
  useEffect(() => { load() }, [load, there])
  const now = !!s?.models?.some((m) => m.downloading && !m.downloading.error)
  const was = useRef(false)
  useEffect(() => {
    setGoing(now)
    // One just came (or stopped): the model lists everywhere are told.
    if (was.current && !now) settingsChanged()
    was.current = now
  }, [now])

  // Everything there is, a model once, what's downloaded on top: as it was when the page opened (or was
  // sorted), so a row stays where it is as you press Download.
  const all = useMemo(() => (s?.computer && rest ? together(s, rest.models).map((m) => ({ ...m, bytes: m.disk || m.mb * 1e6 })) : null), [s, rest])
  // The size of model that runs well here, said over the list: never less than one in it that does (a
  // model with less to keep in memory for what it reads can be a little larger).
  const upTo = Math.max(s?.computer?.upToGB || 0, ...(all || []).filter((m) => m.level === 'good' && !m.slow).map((m) => (m.bytes >= 1e10 ? Math.round(m.bytes / 1e9) : 0)))
  const top = useRef(null)
  if (all && !top.current) top.current = new Set(all.filter(isMine).map((m) => m.id))
  const resort = (by) => { top.current = null; setSort(by) }

  // Where it was opened: at its search, with what's too big, or at one model.
  const [goTo, setGoTo] = useState(() => askedModels())
  useEffect(() => {
    const on = (e) => { if (e.detail) setGoTo(e.detail) }
    window.addEventListener('bridge-models-at', on)
    return () => window.removeEventListener('bridge-models-at', on)
  }, [])
  const ready = !!all
  useEffect(() => {
    if (!goTo || !ready) return undefined
    takeModels()
    const m = goTo.model && all.find((x) => x.id === goTo.model)
    if (goTo.section === 'big' || (m && !runs(m) && !isMine(m))) setFits(false)
    if (m) { setQ(''); setGood(''); setOpen(m.id) }
    const id = setTimeout(() => {
      const row = m && page.current?.querySelector(`[data-om-model="${CSS.escape(m.id)}"]`)
      if (row) { row.scrollIntoView({ block: 'center' }); if (!phone) row.querySelector('.om-act button, .om-open')?.focus({ preventScroll: true }) } else if (goTo.section === 'hub' && !phone) box.current?.focus()
      setGoTo(null)
    }, 60)
    return () => clearTimeout(id)
  }, [goTo, ready]) // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (id, fn) => {
    setBusy(true); setErr(null); setAsked(null)
    try {
      const r = await fn()
      if (r?.models) setMine(r)
      settingsChanged()
      poll.refresh()
    } catch (e) { setErr({ id, message: e.message, code: e.code, url: e.data?.url }) } finally { setBusy(false) }
  }
  // A chat with it, opened (in the "Chats" space, as New Agent's are).
  const chat = async (id, model) => {
    setBusy(true); setErr(null); setAsked(null)
    try { onOpenAgent?.((await api('/chats', { method: 'POST', body: { kind: 'chat', model } })).paneId) } catch (e) { setErr({ id, message: e.message, code: e.code }) } finally { setBusy(false) }
  }
  const search = async () => {
    const said = q.trim()
    if (!said) return
    const n = ++last.current
    setHub({ q: said, loading: true })
    try {
      const r = await api(`/llm/hf/search?q=${enc(said)}`)
      if (n === last.current) setHub({ ...r, q: said })
    } catch (e) { if (n === last.current) setHub({ q: said, error: e.message }) }
  }
  const type = (v) => { setQ(v); if (hub) { last.current++; setHub(null) } }

  const wrap = (body) => (
    <div className={`om${phone ? ' phone' : ''}`} ref={page}>
      <PaneHeader icon="cube" title={t('Open Models')} subtitle={<span className="sub-where">{t('Free, private, no internet needed')}</span>} />
      <div className="om-body">{body}</div>
    </div>
  )
  const loading = <div className="skeleton-rows"><div /><div /><div /></div>
  if (!s) return wrap(poll.error ? <Problem text={poll.error} retry={() => poll.refresh()} /> : loading)
  // (A phone of a computer with an older Bridge AI, which doesn't say what this shows.)
  if (!s.computer) return wrap(<p className="om-none">{t('Update Bridge AI on your computer to see its open models here.')}</p>)
  if (!all) return wrap(loading)

  const c = { platform: s.machine?.platform, ...s.computer }
  const none = !s.offered // none can run here
  const here = fits && !none
  // (One a search found is in its results, not in the list as well.)
  const results = (hub?.results || []).map(foundRow)
  const listed = all.filter((m) => !results.some((r) => r.id === m.id) || !m.custom)
  const { rows, of, fit } = filtered(listed, { q, good, here })
  const shown = sorted(rows, sort, top.current)
  const extra = results.filter((r) => !listed.some((m) => m.id === r.id || (m.repo && m.repo === r.repo))).map((r) => { const have = s.models.find((m) => m.id === r.id); return have ? { ...r, ...have, label: r.label, bytes: r.bytes } : r })
  const others = good ? [] : (theirs.data?.models || []).filter((m) => !m.builtin).map((m) => ({ id: m.id, label: m.label, by: String(m.provider || '').split(',')[0], theirs: true })).filter((m) => matches(m, q))
  const hasOne = all.some((m) => m.have && runs(m))
  const larger = here ? of - fit - rows.filter((m) => !runs(m)).length : 0

  // The coding agents here that a model is good enough for, the one it does best with first (its
  // agents, in server/llm.js).
  const agents = (m) => (m.agents || []).map((a) => (kinds || []).find((k) => k.kind === a)).filter(Boolean)
  const short = (m) => c.freeMemGB != null && m.room && s.loadedModel !== m.id && m.room > c.freeMemGB
  // (The largest one that's here and fits in what's free, to offer instead of one that doesn't.)
  const lighter = (m) => s.models.filter((x) => x.have && x.room && x.room < m.room && x.room <= c.freeMemGB).sort((a, b) => b.room - a.room)[0]
  const talk = (m) => (short(m) && asked !== `chat:${m.id}` ? setAsked(`chat:${m.id}`) : chat(m.id, `bridge:${m.id}`))
  const get = (m) => act(m.id, () => api('/llm/download', { method: 'POST', body: m.found && !s.models.some((x) => x.id === m.id) ? { hf: { repo: m.repo, rev: m.rev, files: m.found.pick.files } } : { model: m.id } }))

  // The one thing to do with it.
  const doing = (m) => {
    if (m.downloading && !m.downloading.error) return <><button type="button" className="btn small" disabled={busy} onClick={() => act(m.id, () => api('/llm/pause', { method: 'POST', body: { model: m.id } }))}>{t('Pause')}</button>{cancel(m)}</>
    if (m.downloading || m.paused) return <><button type="button" className="btn small" disabled={busy} onClick={() => get(m)}>{m.downloading ? t('Try Again') : t('Resume')}</button>{cancel(m)}</>
    if (m.have) return runs(m) ? <button type="button" className="btn small" disabled={busy} onClick={() => talk(m)}><Icon name="chat" size={12} /> {t('Chat')}</button> : null
    if (runs(m)) return <button type="button" className={`btn small${m.recommended && !hasOne ? ' primary' : ''}`} disabled={busy} title={t('Download {name}', { name: m.label })} onClick={() => get(m)}><Icon name="download" size={12} /> {t('Download')}</button>
    return m.runsHosted && asked !== `hosted:${m.id}` ? <button type="button" className="btn small" disabled={busy} title={t('Run on Hugging Face')} onClick={() => setAsked(`hosted:${m.id}`)}><Icon name="cloud" size={12} /> {t('Run on Hugging Face')}</button> : null
  }
  const cancel = (m) => <button type="button" className="om-x" disabled={busy} aria-label={t('Cancel the download of {name}', { name: m.label })} title={t('Cancel')} onClick={() => act(m.id, () => api(`/llm?model=${enc(m.id)}`, { method: 'DELETE' }))}><Icon name="x" size={13} /></button>
  // What's asked or said under a row, whether it's open or not.
  const below = (m) => {
    const less = asked === `chat:${m.id}` ? lighter(m) : null
    const list = [
      m.downloading?.error && <Problem key="d" text={m.downloading.error} code={m.downloading.code} url={m.downloading.url} />,
      m.cant && open !== m.id && <p key="w" className="om-none">{m.why}</p>,
      asked === `remove:${m.id}` && <Ask key="r" danger busy={busy} text={t('Remove {name}? It frees {size}. Having it back is another download.', { name: m.label, size: gb(m.bytes) })} yes={t('Remove')} onYes={() => act(m.id, () => api(`/llm?model=${enc(m.id)}`, { method: 'DELETE' }))} onNo={() => setAsked(null)} />,
      asked === `chat:${m.id}` && <Ask key="c" busy={busy} yes={t('Chat Anyway')} onYes={() => talk(m)} onNo={() => setAsked(null)} instead={less && { label: t('Chat with {model}', { model: less.label }), go: () => chat(m.id, `bridge:${less.id}`) }} text={shortSaid({ need: m.room, free: c.freeMemGB, smaller: less })} />,
      asked === `hosted:${m.id}` && <Ask key="h" busy={busy} text={t('This one runs on Hugging Face, not here. What you write in the chat goes to Hugging Face and the company running the model for it, and Hugging Face bills your account for each answer.')} yes={t('Chat on Hugging Face')} onYes={() => chat(m.id, `huggingface:${m.hosted}`)} onNo={() => setAsked(null)} />,
      (err?.id === m.id || (err && m.repo && err.id === m.repo)) && <Problem key="e" text={err.message} code={err.code} url={err.url || (err.code === 'gated' ? m.url : null)} />,
    ].filter(Boolean)
    return list.length ? list : null
  }
  const row = (m, more) => (
    <Row key={m.id} m={m} c={c} open={open === m.id} onOpen={m.theirs ? null : () => setOpen(open === m.id ? null : m.id)} act={m.theirs ? <button type="button" className="btn small" disabled={busy} aria-label={t('Chat with {name}', { name: m.label })} onClick={() => chat(m.id, m.id)}><Icon name="chat" size={12} /> {t('Chat')}</button> : doing(m)} below={below(m)} {...more}>
      <Details m={m} c={c} s={s} act={act} busy={busy} setAsked={setAsked} agents={agents(m)} onNewAgent={onNewAgent} />
    </Row>
  )
  const said = (body, key) => <tbody key={key} role="rowgroup" className="om-said"><tr role="row"><td role="cell" colSpan={6}>{body}</td></tr></tbody>
  const asks = q.trim()

  return wrap(
    <>
      <p className="om-this" aria-label={phone ? t('Your computer') : t('This computer')}>
        <b>{joined([c.chip, c.card && (c.cardGB ? t('{card} with {n} GB', { card: c.card, n: c.cardGB }) : c.card), t('{n} GB of memory', { n: c.memGB })])}</b>
        {none ? <span title={s.detail || undefined}><Icon name="alert" size={13} /> {s.why || t('None can run on this computer')}</span>
          : <span>{c.processorOnly ? t('Runs models up to about {n} GB well, on its processor', { n: upTo.toLocaleString(locale()) }) : t('Runs models up to about {n} GB well', { n: upTo.toLocaleString(locale()) })}</span>}
      </p>
      {s.short && <Problem text={t("{model} is loaded with little memory free, so the computer may be slow until it lets go. Closing apps you don't need helps.", { model: s.models.find((m) => m.id === s.short.model)?.label || t('A model') })} />}
      <form className="om-filters" role="search" onSubmit={(e) => { e.preventDefault(); if (!shown.length && !others.length && s.runtime?.ok) search() }}>
        <span className="om-search"><Icon name="search" size={13} /><input ref={box} type="search" className="st-input" value={q} onChange={(e) => type(e.target.value)} placeholder={t('Search')} aria-label={t('Search models')} spellCheck={false} autoCapitalize="off" autoCorrect="off" enterKeyHint="search" maxLength={160} /></span>
        <select className="st-input" value={good} onChange={(e) => setGood(e.target.value)} aria-label={t('Good at')} data-om-filter="good">
          <option value="">{t('Good at anything')}</option>
          {Object.keys(GOOD).map((k) => <option key={k} value={k}>{upper(t(GOOD[k]))}</option>)}
        </select>
        <select className="st-input" value={sort} onChange={(e) => resort(e.target.value)} aria-label={t('Sort')} data-om-filter="sort">
          {Object.entries(SORT_NAMES).map(([k, v]) => <option key={k} value={k}>{phone && k === 'best' ? t('Best first') : t(v)}</option>)}
        </select>
        <label className="om-switch">
          <span><span>{phone ? t('Runs on your computer') : t('Runs on this computer')}</span><small aria-live="polite" data-om-count>{t('{n} of {all} run here', { n: fit, all: of })}</small></span>
          <input type="checkbox" className="tg" role="switch" checked={here} disabled={none} onChange={(e) => setFits(e.target.checked)} />
        </label>
      </form>
      {rest.error && <Problem text={rest.error} retry={load} />}
      <table className="om-table" role="table" aria-label={t('Open Models')}>
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col" className="om-name">{t('Model')}</th><th role="columnheader" scope="col" className="om-good">{t('Good at')}</th><th role="columnheader" scope="col" className="om-size">{t('Download')}</th><th role="columnheader" scope="col" className="om-needs">{t('Needs')}</th><th role="columnheader" scope="col" className="om-here">{phone ? t('On your computer') : t('On this computer')}</th><th role="columnheader" scope="col" className="om-act"><span className="om-hid">{t('What to do')}</span></th>
        </tr></thead>
        {others.map((m) => row(m, { 'data-om-theirs': m.id }))}
        {shown.map((m) => row(m, { 'data-om-model': m.id }))}
        {(asks || !shown.length) && larger > 0 && said(<>{larger === 1 ? t('1 more needs a larger computer.') : t('{n} more need a larger computer.', { n: larger })} <button type="button" className="link-btn" onClick={() => setFits(false)}>{t('Show')}</button></>, 'larger')}
        {!shown.length && !others.length && !larger && said(asks ? t('Nothing in the list matches “{q}”.', { q: asks }) : t('Nothing in the list is like that.'), 'none')}
        {extra.length > 0 && said(<b>{t('On Hugging Face')}</b>, 'hub')}
        {extra.map((m) => row(m, { 'data-om-found': m.repo }))}
      </table>
      {asks && s.runtime?.ok && <div className="om-hub" aria-live="polite">
        {!hub && <button type="button" className="ghost-btn om-ask-hub" onClick={search}><Icon name="search" size={13} /> <span>{t('Search Hugging Face for “{q}”', { q: asks })}</span></button>}
        {hub?.loading && <><p className="om-none">{t('Asking Hugging Face, and checking what fits…')}</p>{loading}</>}
        {hub?.error && <Problem text={hub.error} retry={search} />}
        {hub?.results && !extra.length && <p className="om-none">{results.length ? t('Hugging Face has nothing more for “{q}”.', { q: hub.q }) : t('Nothing to chat with matches “{q}” there. Try a shorter name.', { q: hub.q })}</p>}
        {hub?.left > 0 && <p className="om-none">{hub.left === 1 ? t("Left out: 1 that isn't a model to chat with.") : t("Left out: {n} that aren't models to chat with.", { n: hub.left })}</p>}
      </div>}
    </>,
  )
}

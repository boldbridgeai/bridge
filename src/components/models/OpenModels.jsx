import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, settingsChanged, usePoll } from '../../api.js'
import { ask, known } from '../../known.js'
import { t, tx, locale } from '../../i18n/index.js'
import { askedModels, takeModels } from './open.js'
import './models.css'

// Open Models, a place of its own (the sidebar's row, More's on a phone, ⌘K, the model picker's More
// open models, Settings › Model Providers): the open models this computer can run, free and offline
// (server/llm.js, on llama.cpp; Settings held them until 3.31). On a phone, those of the computer
// it's paired with, which are downloaded and run there.
//   This computer, in words: its chip and memory, and how large a model it runs well.
//   On this computer: what's downloaded or on its way, the one Bridge AI's own jobs use, Chat, a
//     coding agent on it where it's good enough for one that's installed (New Agent, set to it), Remove, and the room left on the disk; the ones Ollama and LM Studio have, to chat with too.
//   Good for this computer: the models Bridge AI knows that run here, the recommended one first,
//     each with who made it, how it fits, how fast it should be and what it's good at.
//   From Hugging Face: a search, and what's trending. Nothing is asked of Hugging Face before you
//     press one of them, and nothing downloads before you press Download.
//   Too big for this computer: what they need, and with your Hugging Face key, Run on Hugging Face,
//     which says first that what you write leaves the computer and that Hugging Face bills it.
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
  quick: tx('quick answers'), writing: tx('writing'), summaries: tx('summaries'), coding: tx('coding'),
  reasoning: tx('working through problems'), long: tx('long documents'), pictures: tx('seeing pictures'),
}
// On a phone it's the computer it's paired with that they run on: "your computer", not "this".
const OnPhone = createContext(false)
const fitSaid = (level, phone, slow) => (level === 'good' ? (slow ? t('Fits, but slow') : t('Good fit')) : level === 'tight' ? (slow ? t('Tight and slow') : t('Tight')) : phone ? t('Too big for your computer') : t('Too big for this computer'))
const joined = (list) => list.filter(Boolean).join(' · ')
const goodAt = (codes) => {
  const said = (codes || []).filter((c) => GOOD[c]).map((c) => t(GOOD[c]))
  return said.length ? t('Good at {list}', { list: new Intl.ListFormat(locale(), { type: 'conjunction' }).format(said) }) : null
}
// The coding agents a model has been found good enough for (server/llm.js agents), by name.
const AGENTS = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode' }
const agentsOf = (m) => new Intl.ListFormat(locale(), { type: 'conjunction' }).format((m.agents || []).map((k) => AGENTS[k]).filter(Boolean))
const speedSaid = (w) => (!w ? null : w.high <= 1 ? t('about a word a second') : w.measured ? t('{n} words a second here', { n: w.low }) : w.low === w.high ? t('about {n} words a second', { n: w.low }) : t('about {low} to {high} words a second', { low: w.low, high: w.high }))
const leftSaid = (s) => (s == null || !Number.isFinite(s) ? null : s < 60 ? t('less than a minute left') : s < 5400 ? t('about {n} min left', { n: Math.round(s / 60) }) : t('about {n} hours left', { n: Math.round(s / 3600) }))
const byline = (m) => joined([m.packager ? t('{maker}, packaged by {packager}', { maker: m.by, packager: m.packager }) : m.basedOn ? t('{maker}, from a model by {other}', { maker: m.by, other: m.basedOn }) : m.by, m.license])

// How a model is here: a check or a dot with a word, how fast, and what it's good at. In the list of
// those too big (plain), what they'd need is said in place of that word.
function How({ m, plain }) {
  const phone = useContext(OnPhone)
  const big = m.level === 'no'
  const needs = m.needs ? t('Runs well with {n} GB of memory', { n: m.needs }) : t('Needs more than 512 GB of memory')
  return (
    <p className="om-how">
      <span className={`om-fit ${m.level}`}>{m.level === 'good' && !m.slow ? <Icon name="check" size={13} /> : <i aria-hidden="true" />}{m.code === 'gpu' ? t('Too slow without a graphics card') : big && plain ? needs : fitSaid(m.level, phone, m.slow)}</span>
      {big && !plain && m.code !== 'gpu' && <span>{needs}</span>}
      {m.words && <span title={m.words.measured ? t('Measured here, as it answered') : t('An estimate, until it has answered here once')}>{speedSaid(m.words)}</span>}
      {goodAt(m.good) && <span className="om-good">{goodAt(m.good)}</span>}
      {agentsOf(m) && <span className="om-good">{t('Good enough to run {list}', { list: agentsOf(m) })}</span>}
    </p>
  )
}

// What else there is to know, folded: how much it reads and takes, its file, its page.
function More({ m, children }) {
  return (
    <details className="om-more">
      <summary><Icon name="chevron" size={12} /> {t('Details')}</summary>
      <div className="om-more-in">
        <ul>
          {m.pages && m.level !== 'no' && <li>{t('Reads about {n} pages at a time', { n: m.pages })}</li>}
          {m.takes && <li>{m.level === 'no' ? t('Would take about {n} GB of memory', { n: Math.ceil(m.takes) }) : t('Takes about {n} GB of memory while it runs', { n: m.takes < 10 ? m.takes.toLocaleString(locale()) : Math.round(m.takes) })}</li>}
          {m.words && !m.words.measured && <li>{t("Its speed is an estimate, from how fast the computer's memory is. Once it has answered here, it's what was measured.")}</li>}
          {m.rough && <li>{t("Packed small to fit, so its answers are rougher than the full model's")}</li>}
          {m.file && <li className="om-file">{joined([m.file, m.quant])}</li>}
        </ul>
        {m.url && <a className="link-btn" href={m.url} target="_blank" rel="noreferrer">{t('Its page on Hugging Face')} <Icon name="external" size={11} /></a>}
        {children}
      </div>
    </details>
  )
}

// Something to agree to before it's done, in place: what it means, and Yes or Not Now.
function Ask({ text, yes, onYes, onNo, busy, danger = false, instead = null }) {
  const first = useRef(null)
  useEffect(() => { first.current?.focus() }, [])
  return (
    <div className="om-ask" role="group" aria-label={text}>
      <p>{text}</p>
      <span className="om-acts">
        {instead && <button type="button" ref={first} className="btn small" disabled={busy} onClick={instead.go}>{instead.label}</button>}
        <button type="button" ref={instead ? null : first} className={instead ? 'ghost-btn' : `btn small${danger ? ' danger-soft' : ''}`} disabled={busy} onClick={onYes}>{yes}</button>
        <button type="button" className="ghost-btn" onClick={onNo}>{t('Not Now')}</button>
      </span>
    </div>
  )
}

// One model: its name and maker, how it is here, what to do with it (acts), and under them whatever's
// going on with it.
function Row({ m, tag = null, acts, below = null, details = true, more = null, plain = false, ...rest }) {
  return (
    <li className="om-row" {...rest}>
      <div className="om-main">
        <div className="om-name"><b title={m.label}>{m.label}</b>{tag}</div>
        <p className="om-by">{joined([byline(m), m.size])}</p>
        {m.level && <How m={m} plain={plain} />}
      </div>
      <span className="om-acts">{acts}</span>
      {below}
      {details && <More m={m}>{more}</More>}
    </li>
  )
}

// A download going, stopped or paused: how far, and Pause, Resume and Cancel.
function Progress({ m, act, busy }) {
  const d = m.downloading || m.paused
  const stopped = !!m.downloading?.error
  const going = !!m.downloading && !stopped
  return (
    <div className="om-progress">
      <span className="vs-bar" role="progressbar" aria-valuenow={d.percent} aria-valuemin={0} aria-valuemax={100} aria-label={t('Downloading {model}', { model: m.label })}><span style={{ width: `${d.percent}%` }} /></span>
      <div className="om-progress-row">
        <span className="om-got">{joined([going ? t('Downloading {n}%', { n: d.percent }) : stopped ? t('Stopped at {n}%', { n: d.percent }) : t('Paused at {n}%', { n: d.percent }), t('{got} of {total}', { got: gb(d.got || 0), total: gb(d.total || 0) }), going ? leftSaid(d.seconds) : null])}</span>
        <span className="om-acts">
          {going
            ? <button type="button" className="btn small" disabled={busy} onClick={() => act(m.id, () => api('/llm/pause', { method: 'POST', body: { model: m.id } }))}><Icon name="pause" size={12} /> {t('Pause')}</button>
            : <button type="button" className="btn small" disabled={busy} onClick={() => act(m.id, () => api('/llm/download', { method: 'POST', body: { model: m.id } }))}><Icon name="download" size={12} /> {stopped ? t('Try Again') : t('Resume')}</button>}
          <button type="button" className="ghost-btn" disabled={busy} onClick={() => act(m.id, () => api(`/llm?model=${enc(m.id)}`, { method: 'DELETE' }))}>{t('Cancel')}</button>
        </span>
      </div>
      {stopped && <Problem text={m.downloading.error} code={m.downloading.code} url={m.downloading.url} />}
    </div>
  )
}
// What went wrong and what to do about it, with the way there.
function Problem({ text, code, url }) {
  return (
    <p className="om-problem" role="alert">
      <Icon name="alert" size={13} /> <span>{text} {url && <a className="link-btn" href={url} target="_blank" rel="noreferrer">{t('Open its page')}</a>} {(code === 'gated' || code === 'key') && <button type="button" className="link-btn" onClick={() => openSettings('providers-hosted')}>{t('Hugging Face key')}</button>}</span>
    </p>
  )
}

// A model that's too big here, on Hugging Face's computers instead: with your key, and once you've
// read what that means.
function RunHosted({ id, hosted, runs, chat, asked, setAsked, busy }) {
  if (!hosted || !runs || asked !== `hosted:${id}`) return null
  return <Ask busy={busy} text={t('This one runs on Hugging Face, not here. What you write in the chat goes to Hugging Face and the company running the model for it, and Hugging Face bills your account for each answer.')} yes={t('Chat on Hugging Face')} onYes={() => chat(id, `huggingface:${hosted}`)} onNo={() => setAsked(null)} />
}

// ---------- From Hugging Face ----------
function Files({ repo, act, busy, models }) {
  const phone = useContext(OnPhone)
  const [s, setS] = useState(null) // null, { files } or { error }
  const load = useCallback(() => { setS(null); api(`/llm/hf/files?repo=${enc(repo)}`).then(setS, (e) => setS({ error: e.message })) }, [repo])
  useEffect(() => { load() }, [load])
  if (!s) return <div className="skeleton-rows"><div /><div /></div>
  if (s.error) return <p className="om-problem" role="alert"><Icon name="alert" size={13} /> <span>{s.error} <button type="button" className="link-btn" onClick={load}>{t('Try Again')}</button></span></p>
  if (!s.files?.length) return <p className="om-none">{s.why || t('It has no file Bridge AI can run.')}</p>
  return (
    <ul className="om-files" aria-label={t('Files')}>
      {s.files.map((f) => {
        const mine = models.find((x) => x.id === f.id)
        return (
          <li key={f.id} data-om-file={f.file}>
            <span className="om-file-name"><b>{f.quant}</b> <span title={f.file}>{f.noSum ? joined([gb(f.bytes), t('Hugging Face gives no way to check it, so it can\'t be downloaded here')]) : joined([gb(f.bytes), fitSaid(f.level, phone, f.slow), f.fits ? speedSaid(f.words) : f.needs ? t('Runs well with {n} GB of memory', { n: f.needs }) : null, f.recommended ? t('The one picked') : null])}</span></span>
            {f.fits && (mine && (mine.have || mine.downloading || mine.paused)
              ? <span className="om-done"><Icon name="check" size={13} /> {mine.have ? t('Downloaded') : t('On its way')}</span>
              : <button type="button" className="ghost-btn" disabled={busy} aria-label={t('Download {name}', { name: f.file })} onClick={() => act(repo, () => api('/llm/download', { method: 'POST', body: { hf: { repo: s.repo, rev: s.rev, files: f.files } } }))}><Icon name="download" size={12} /> {t('Download')}</button>)}
          </li>
        )
      })}
    </ul>
  )
}

function Found({ r, s, act, busy, err, chat, asked, setAsked }) {
  const [files, setFiles] = useState(false)
  const p = r.pick
  const mine = p && s.models.find((x) => x.id === p.id)
  const here = mine && (mine.have || mine.downloading || mine.paused)
  const m = { ...r, label: r.name, ...(p ? { size: gb(p.bytes), level: p.level, slow: p.slow, code: p.code, needs: p.needs, words: mine?.words || p.words, pages: p.pages, takes: p.takes, rough: p.rough, file: p.file, quant: p.quant } : {}) }
  const get = () => act(r.repo, () => api('/llm/download', { method: 'POST', body: { hf: { repo: r.repo, rev: r.rev, files: p.files } } }))
  return (
    <Row
      m={m} data-om-found={r.repo} details={!!p}
      tag={r.gated ? <span className="om-tag">{t('Asks you to agree first')}</span> : null}
      acts={!p ? null : here
        ? mine.have && <span className="om-done"><Icon name="check" size={13} /> {t('Downloaded')}</span>
        : p.fits ? <button type="button" className="btn small" disabled={busy} onClick={get}><Icon name="download" size={12} /> {t('Download')}</button>
          : r.runsHosted && asked !== `hosted:${r.repo}` ? <button type="button" className="btn small" disabled={busy} onClick={() => setAsked(`hosted:${r.repo}`)}><Icon name="cloud" size={12} /> {t('Run on Hugging Face')}</button> : null}
      below={<>
        {!p && <p className="om-none">{r.why} <a className="link-btn" href={r.url} target="_blank" rel="noreferrer">{t('Its page on Hugging Face')}</a></p>}
        {mine && (mine.downloading || mine.paused) && <Progress m={mine} act={act} busy={busy} />}
        {err?.id === r.repo && <Problem text={err.message} code={err.code} url={err.url || (err.code === 'gated' ? r.url : null)} />}
        <RunHosted id={r.repo} hosted={r.from || r.repo} runs={r.runsHosted} chat={chat} asked={asked} setAsked={setAsked} busy={busy} />
      </>}
      more={p && (files ? <Files repo={r.repo} act={act} busy={busy} models={s.models} /> : <button type="button" className="link-btn" onClick={() => setFiles(true)}>{t('Choose another file')}</button>)}
    />
  )
}

function Hub({ s, act, busy, err, chat, asked, setAsked, phone }) {
  const [q, setQ] = useState('')
  const [state, setState] = useState(null) // null, { loading }, { error } or { results, left, trending, q }
  const last = useRef(0)
  const ask = async (trending) => {
    const said = q.trim()
    if (!trending && !said) return
    const n = ++last.current
    setState({ loading: true, trending })
    try {
      const r = await api(`/llm/hf/search?${trending ? 'trending=1' : `q=${enc(said)}`}`)
      if (n === last.current) setState({ ...r, trending, q: said })
    } catch (e) { if (n === last.current) setState({ error: e.message, trending }) }
  }
  return (
    <section className="om-sec" id="om-hub" aria-labelledby="om-hub-h">
      <div className="om-sec-head"><h3 id="om-hub-h">{t('From Hugging Face')}</h3></div>
      <p className="om-note">{t('Thousands more, published there by anyone. Bridge AI asks Hugging Face only when you press Search or Trending, and downloads only when you press Download.')}</p>
      <form className="om-search" role="search" onSubmit={(e) => { e.preventDefault(); ask(false) }}>
        <input type="search" className="st-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={phone ? t('Search models') : t('A model or its maker: Qwen, Mistral, DeepSeek…')} aria-label={t('Search Hugging Face')} spellCheck={false} autoCapitalize="off" autoCorrect="off" enterKeyHint="search" maxLength={160} />
        <button type="submit" className="btn" disabled={!q.trim() || !!state?.loading}><Icon name="search" size={13} /> {t('Search')}</button>
        <button type="button" className="btn" disabled={!!state?.loading} onClick={() => ask(true)}><Icon name="trend" size={13} /> {t('Trending')}</button>
      </form>
      <div aria-live="polite" className="om-found">
        {state?.loading && <><p className="om-note">{t('Asking Hugging Face, and checking what fits…')}</p><div className="skeleton-rows"><div /><div /><div /></div></>}
        {state?.error && <p className="om-problem" role="alert"><Icon name="alert" size={13} /> <span>{state.error} <button type="button" className="link-btn" onClick={() => ask(state.trending)}>{t('Try Again')}</button></span></p>}
        {state?.results && (state.results.length
          ? <>
            <p className="om-note">{state.trending ? t('Trending on Hugging Face now, the ones that run here first.') : t('Found on Hugging Face, the ones that run here first.')} {t("Bridge AI hasn't tried these.")}</p>
            <ul className="om-list">{state.results.map((r) => <Found key={r.repo} r={r} s={s} act={act} busy={busy} err={err} chat={chat} asked={asked} setAsked={setAsked} />)}</ul>
          </>
          : <p className="om-none">{state.trending ? t('Nothing to chat with is trending there now.') : t('Nothing to chat with matches “{q}” there. Try a shorter name.', { q: state.q })}</p>)}
        {state?.left > 0 && <p className="om-note">{state.left === 1 ? t("Left out: 1 that isn't a model to chat with.") : t("Left out: {n} that aren't models to chat with.", { n: state.left })}</p>}
      </div>
    </section>
  )
}

// ---------- The page ----------
const FIRST = 4
export default function OpenModels({ phone = false, onOpenAgent, onNewAgent = null }) {
  const [kinds, setKinds] = useState(() => known('/agent-kinds'))
  useEffect(() => { ask('/agent-kinds').then(setKinds, () => {}) }, [])
  const [going, setGoing] = useState(false)
  const poll = usePoll('/llm', going ? 1000 : 15_000)
  const others = usePoll('/local-models', 60_000)
  const [mine, setMine] = useState(null) // the answer to what you just pressed, until the next look
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null) // { id, message, code, url }
  const [asked, setAsked] = useState(null) // what's being asked about in place: "remove:<id>", "chat:<id>", "hosted:<id>"
  const [all, setAll] = useState(false)
  const [allBig, setAllBig] = useState(false)
  const page = useRef(null)
  useEffect(() => { setMine(null) }, [poll.data])
  const s = mine || poll.data
  const now = !!s?.models?.some((m) => m.downloading && !m.downloading.error)
  const was = useRef(false)
  useEffect(() => {
    setGoing(now)
    // One just came (or stopped): the model lists everywhere are told.
    if (was.current && !now) settingsChanged()
    was.current = now
  }, [now])

  // Where it was opened: at a section, or at one model.
  const [goTo, setGoTo] = useState(() => askedModels())
  useEffect(() => {
    const on = (e) => { if (e.detail) setGoTo(e.detail) }
    window.addEventListener('bridge-models-at', on)
    return () => window.removeEventListener('bridge-models-at', on)
  }, [])
  const ready = !!s?.computer
  useEffect(() => {
    if (!goTo || !ready) return undefined
    takeModels()
    const known = goTo.model && [...s.models, ...s.hidden].some((m) => m.id === goTo.model)
    if (known) { setAll(true); setAllBig(true) }
    const id = setTimeout(() => {
      const at = (known && page.current?.querySelector(`[data-om-model="${CSS.escape(goTo.model)}"]`)) || (goTo.section && page.current?.querySelector(`#om-${goTo.section}`))
      at?.scrollIntoView({ block: 'start' })
      if (!phone) at?.querySelector('button, input, summary')?.focus({ preventScroll: true })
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

  // The coding agents here that a model is good enough for, the one it does best with first (its
  // agents, in server/llm.js).
  const runs = (m) => (m.agents || []).map((a) => (kinds || []).find((k) => k.kind === a)).filter(Boolean)

  const head = (
    <header className="om-head">
      <div className="om-titles">
        <h2><Icon name="cube" size={16} /> {t('Open Models')}</h2>
        <p>{phone ? t('Models that run on your computer: free, private, no internet needed.') : t('Models that run on this computer: free, private, no internet needed.')}</p>
      </div>
    </header>
  )
  const wrap = (body) => <OnPhone.Provider value={phone}><div className={`om${phone ? ' phone' : ''}`} ref={page}>{head}<div className="om-body">{body}</div></div></OnPhone.Provider>
  if (!s) return wrap(poll.error ? <p className="om-problem" role="alert"><Icon name="alert" size={13} /> <span>{poll.error} <button type="button" className="link-btn" onClick={() => poll.refresh()}>{t('Try Again')}</button></span></p> : <div className="skeleton-rows"><div /><div /><div /></div>)
  // (A phone of a computer with an older Bridge AI, which doesn't say what this shows.)
  if (!s.computer) return wrap(<p className="om-none">{t('Update Bridge AI on your computer to see its open models here.')}</p>)

  const c = s.computer
  const shown = (m) => ({ ...m, size: gb(m.disk || m.mb * 1e6), file: null })
  // (One from Hugging Face that nothing has come of yet is here too, to be started again or taken off.)
  const here = [...s.models.filter((m) => m.have || m.downloading || m.paused || m.custom), ...s.hidden.filter((m) => m.have)]
  const good = s.models.filter((m) => !m.custom && !here.includes(m)).sort((a, b) => b.recommended - a.recommended || !!a.slow - !!b.slow || (a.level === 'tight') - (b.level === 'tight'))
  // (No llama.cpp here at all, as in the Docker image: none is "too big", and only what Hugging Face
  // could run in its place is worth showing.)
  const cant = !s.runtime?.ok
  const big = s.hidden.filter((m) => !m.have && (!cant || m.hosted)).map((m) => (cant ? { ...m, level: null, takes: null } : m))
  const theirs = (others.data?.models || []).filter((m) => !m.builtin)
  const hasOne = here.some((m) => m.have && m.level !== 'no')
  const short = (m) => c.freeMemGB != null && m.room && s.loadedModel !== m.id && m.room > c.freeMemGB
  // (The largest one that's here and fits in what's free, to offer instead of one that doesn't.)
  const lighter = (m) => s.models.filter((x) => x.have && x.room && x.room < m.room && x.room <= c.freeMemGB).sort((a, b) => b.room - a.room)[0]
  const talk = (m) => (short(m) && asked !== `chat:${m.id}` ? setAsked(`chat:${m.id}`) : chat(m.id, `bridge:${m.id}`))
  // None that fits is good enough for a coding agent: which is, and what it takes.
  const able = [...s.models, ...s.hidden].filter((m) => m.agents?.length && !m.custom).sort((a, b) => a.memGB - b.memGB)
  const least = !cant && !able.some((m) => m.level !== 'no') ? able[0] : null
  const list = all ? good : good.slice(0, FIRST)
  const bigList = allBig ? big : big.slice(0, 3)
  const canHost = big.some((m) => m.hosted)
  const jobs = t('Tidying what you say, short notes and other jobs set to stay on this computer')

  return wrap(
    <>
      <section className="om-this" aria-label={phone ? t('Your computer') : t('This computer')}>
        <h3>{joined([c.chip, c.card && (c.cardGB ? t('{card} with {n} GB', { card: c.card, n: c.cardGB }) : c.card), t('{n} GB of memory', { n: c.memGB })])}</h3>
        <p>{!s.offered ? <span title={s.detail || undefined}><Icon name="alert" size={13} /> {s.why || t('None can run on this computer')}.</span>
          : c.processorOnly ? t("Runs small models well, up to about {n} GB: there's no graphics card it can use, so they run on its processor.", { n: c.upToGB.toLocaleString(locale()) })
            : t('Runs models up to about {n} GB well.', { n: c.upToGB.toLocaleString(locale()) })}</p>
        {least && <p data-om-agents-need>{least.code === 'gpu' ? t('A coding agent needs a larger model than runs well here: {model}, on a computer with {n} GB of memory and a graphics card it can use.', { model: least.label, n: least.memGB }) : t('A coding agent needs a larger model than runs well here: {model}, on a computer with {n} GB of memory.', { model: least.label, n: least.memGB })}</p>}
        {s.short && <p className="om-problem"><Icon name="alert" size={13} /> <span>{t("{model} is loaded with little memory free, so the computer may be slow until it lets go. Closing apps you don't need helps.", { model: s.models.find((m) => m.id === s.short.model)?.label || t('A model') })}</span></p>}
      </section>

      {(s.offered || here.length > 0) && (
        <section className="om-sec" id="om-here" aria-labelledby="om-here-h">
          <div className="om-sec-head"><h3 id="om-here-h">{phone ? t('On your computer') : t('On this computer')}</h3>{c.freeDisk != null && <span className="om-range">{t('{size} free on its disk', { size: gb(c.freeDisk) })}</span>}</div>
          {here.length ? (
            <ul className="om-list">
              {here.map((m) => (
                <Row
                  key={m.id} m={shown(m)} data-om-model={m.id}
                  tag={m.using ? <span className="om-tag on" title={jobs}><Icon name="check" size={12} /> {t("In use for Bridge AI's jobs")}</span> : null}
                  acts={!m.have ? (m.downloading || m.paused ? null : (
                    <>
                      <button type="button" className="btn small" disabled={busy} onClick={() => act(m.id, () => api('/llm/download', { method: 'POST', body: { model: m.id } }))}><Icon name="download" size={12} /> {t('Download')}</button>
                      <button type="button" className="ghost-btn" disabled={busy} aria-label={t('Remove {name}', { name: m.label })} onClick={() => act(m.id, () => api(`/llm?model=${enc(m.id)}`, { method: 'DELETE' }))}>{t('Remove')}</button>
                    </>
                  )) : (
                    <>
                      {m.level !== 'no' && <button type="button" className={`btn small${m.using ? ' primary' : ''}`} disabled={busy} onClick={() => talk(m)}><Icon name="chat" size={12} /> {t('Chat')}</button>}
                      {m.level !== 'no' && onNewAgent && runs(m).length > 0 && <button type="button" className="btn small" disabled={busy} data-om-agent onClick={() => onNewAgent({ mode: 'project', kind: runs(m)[0].kind, model: `bridge:${m.id}` })}><Icon name="bot" size={12} /> {runs(m).length > 1 ? t('Start an Agent') : t('Start {agent}', { agent: runs(m)[0].label })}</button>}
                      {m.level !== 'no' && !m.using && <button type="button" className="btn small" disabled={busy} title={jobs} onClick={() => act(m.id, async () => { await api('/settings', { method: 'PATCH', body: { llmModel: m.id } }); return api('/llm') })}>{t("Use for Bridge AI's Jobs")}</button>}
                      <button type="button" className="ghost-btn" disabled={busy} aria-label={t('Remove {name}', { name: m.label })} onClick={() => setAsked(`remove:${m.id}`)}>{t('Remove')}</button>
                    </>
                  )}
                  below={<>
                    {(m.downloading || m.paused) && <Progress m={m} act={act} busy={busy} />}
                    {asked === `remove:${m.id}` && <Ask danger busy={busy} text={t('Remove {name}? It frees {size}. Having it back is another download.', { name: m.label, size: gb(m.disk || m.mb * 1e6) })} yes={t('Remove')} onYes={() => act(m.id, () => api(`/llm?model=${enc(m.id)}`, { method: 'DELETE' }))} onNo={() => setAsked(null)} />}
                    {asked === `chat:${m.id}` && (() => {
                      const less = lighter(m)
                      const o = { n: Math.ceil(m.room), free: Math.floor(c.freeMemGB), model: less?.label }
                      return (
                        <Ask
                          busy={busy} yes={t('Chat Anyway')} onYes={() => talk(m)} onNo={() => setAsked(null)}
                          instead={less && { label: t('Chat with {model}', { model: less.label }), go: () => chat(m.id, `bridge:${less.id}`) }}
                          text={less ? t('It takes about {n} GB of memory, and about {free} GB is free now, so the computer would slow down. {model}, which you have too, fits in what\'s free.', o)
                            : t("It takes about {n} GB of memory, and about {free} GB is free now, so the computer would slow down. Close apps you don't need first, or go ahead.", o)}
                        />
                      )
                    })()}
                    {err?.id === m.id && <Problem text={err.message} code={err.code} url={err.url} />}
                  </>}
                />
              ))}
            </ul>
          ) : <p className="om-none">{good[0]?.recommended ? t('Nothing yet. {name}, just below, is the one to start with.', { name: good[0].label }) : t('Nothing yet.')}</p>}
          {hasOne && <p className="om-note">{t('Each one is in every model list too.')} <button type="button" className="link-btn" onClick={() => openSettings('models')}>{t("Which of Bridge AI's jobs stay here")}</button></p>}
          {theirs.length > 0 && (
            <div className="om-theirs">
              <h4>{t('In Ollama and LM Studio')}</h4>
              <ul className="om-files">{theirs.map((m) => (
                <li key={m.id} data-om-theirs={m.id}>
                  <span className="om-file-name"><b title={m.label}>{m.label}</b> <span>{String(m.provider || '').split(',')[0]}</span></span>
                  <button type="button" className="ghost-btn" disabled={busy} aria-label={t('Chat with {name}', { name: m.label })} onClick={() => chat(m.id, m.id)}><Icon name="chat" size={12} /> {t('Chat')}</button>
                  {err?.id === m.id && <Problem text={err.message} />}
                </li>
              ))}</ul>
            </div>
          )}
        </section>
      )}

      {good.length > 0 && (
        <section className="om-sec" id="om-fit" aria-labelledby="om-fit-h">
          <div className="om-sec-head"><h3 id="om-fit-h">{phone ? t('Good for your computer') : t('Good for this computer')}</h3></div>
          <ul className="om-list">
            {list.map((m) => (
              <Row
                key={m.id} m={shown(m)} data-om-model={m.id}
                tag={m.recommended ? <span className="om-tag rec">{t('Recommended')}</span> : null}
                acts={<button type="button" className={`btn small${m.recommended && !hasOne ? ' primary' : ''}`} disabled={busy} onClick={() => act(m.id, () => api('/llm/download', { method: 'POST', body: { model: m.id } }))}><Icon name="download" size={12} /> {t('Download')}</button>}
                below={<>
                  {m.level === 'tight' && <p className="om-none">{t('It runs, and leaves little memory for your other apps while it does.')}</p>}
                  {err?.id === m.id && <Problem text={err.message} code={err.code} url={err.url} />}
                </>}
              />
            ))}
          </ul>
          {good.length > FIRST && <button type="button" className="ghost-btn om-all" aria-expanded={all} onClick={() => setAll((v) => !v)}><Icon name={all ? 'up' : 'down'} size={12} /> {all ? t('Show fewer') : t('Show {n} more', { n: good.length - FIRST })}</button>}
        </section>
      )}

      {s.runtime?.ok && <Hub s={s} act={act} busy={busy} err={err} chat={chat} asked={asked} setAsked={setAsked} phone={phone} />}

      {big.length > 0 && (
        <section className="om-sec" id="om-big" aria-labelledby="om-big-h">
          <div className="om-sec-head"><h3 id="om-big-h">{cant ? t('On Hugging Face instead') : phone ? t('Too big for your computer') : t('Too big for this computer')}</h3></div>
          {canHost && <p className="om-note">{s.hubKey
            ? t('Some of these can run on Hugging Face instead, with your key: not free, and not on your own computer.')
            : <>{t('Some of these can run on Hugging Face instead, with a key of yours. Hugging Face bills it.')} <button type="button" className="link-btn" onClick={() => openSettings('providers-hosted')}>{t('Add a Hugging Face key')}</button></>}</p>}
          <ul className="om-list">
            {bigList.map((m) => (
              <Row
                key={m.id} plain m={shown(m)} data-om-model={m.id}
                acts={m.runsHosted && asked !== `hosted:${m.id}` ? <button type="button" className="btn small" disabled={busy} onClick={() => setAsked(`hosted:${m.id}`)}><Icon name="cloud" size={12} /> {t('Run on Hugging Face')}</button> : null}
                below={<>
                  <RunHosted id={m.id} hosted={m.hosted} runs={m.runsHosted} chat={chat} asked={asked} setAsked={setAsked} busy={busy} />
                  {err?.id === m.id && <Problem text={err.message} code={err.code} />}
                </>}
              />
            ))}
          </ul>
          {big.length > 3 && <button type="button" className="ghost-btn om-all" aria-expanded={allBig} onClick={() => setAllBig((v) => !v)}><Icon name={allBig ? 'up' : 'down'} size={12} /> {allBig ? t('Show fewer') : t('Show {n} more', { n: big.length - 3 })}</button>}
        </section>
      )}
    </>,
  )
}

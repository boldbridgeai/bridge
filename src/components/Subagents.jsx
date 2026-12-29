import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from './Icon.jsx'
import AgentMark from './settings/agentMark.jsx'
import { api, usePoll } from '../api.js'
import { usePersisted } from './layout.jsx'
import { copyText } from '../copy.js'
import { modelLabel } from '../models.js'
import { useShown, Exact } from './AllOf.jsx'
import { shown as seenAs } from '../../shared/unseen.js'
import { t, tx } from '../i18n/index.js'
import './subagents.css'

// What the agent has going on in the background, live, in a tray that sits on the message box at
// the same width: its subagents, the shells it left running and its monitors, one row each with
// what it's doing now. Open a row for more: a subagent's steps, brief and report; a shell's
// command and latest output; a monitor's latest news.
const LABEL = { waiting: tx('Needs approval'), running: tx('Running'), done: tx('Done'), failed: tx('Failed'), killed: tx('Stopped'), stopped: tx('Stopped'), ended: tx('Ended'), setAside: tx('Set aside') }
const label = (s) => (LABEL[s] ? t(LABEL[s]) : s)
const KIND = { agent: [tx('{n} subagent'), tx('{n} subagents')], shell: [tx('{n} shell'), tx('{n} shells')], monitor: [tx('{n} monitor'), tx('{n} monitors')] }
const ICON = { agent: 'layers', shell: 'terminal', monitor: 'eye' }
const since = (iso) => {
  if (!iso) return ''
  const s = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000))
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}
const ago = (iso) => { const time = since(iso); return !time || /^\d+s$/.test(time) ? t('just now') : t('{time} ago', { time }) }
const lastLine = (s) => String(s || '').split('\n').map((l) => l.trim()).filter(Boolean).pop() || ''
const exitCode = (summary) => /exit code (\d+)/.exec(summary || '')?.[1]
const counted = (n, kind) => t(KIND[kind][n === 1 ? 0 : 1], { n })
// A subagent on another agent: which, and its model by its name; and what it used, in tokens.
const worksOn = (it) => [it.providerLabel, it.model && modelLabel(it.model)].filter(Boolean).join(' · ')
const used = (u) => { const n = (u?.in || 0) + (u?.out || 0); return !n ? null : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n) }
const listed = (parts) => (parts.length < 2 ? parts.join('') : t('{list} and {last}', { list: parts.slice(0, -1).join(', '), last: parts.at(-1) }))
const tally = (rows) => listed(['agent', 'shell', 'monitor'].map((k) => [rows.filter((r) => r.kind === k).length, k]).filter(([n]) => n).map(([n, k]) => counted(n, k)))

// What a row says it's doing now: { tool, text, code }
function doing(it) {
  if (it.kind === 'shell') { const l = lastLine((it.output || []).join('\n')); return { text: l || t('No output yet'), code: !!l } }
  if (it.kind === 'monitor') return { text: lastLine(it.event) || t('Watching, nothing yet') }
  if (it.fromScreen) return { tool: it.type, text: it.description }
  const last = it.steps.at(-1)
  if (!last) return { text: t('Starting…') }
  return last.kind === 'tool' ? { tool: last.tool, text: last.hint, code: true } : { text: last.text.split('\n')[0] }
}
// A subagent's check (multisubagent.js), said as what it ran: "Your check: npm test passed".
const CHECK = { passed: tx('Your check: {cmd} passed'), failed: tx('Your check: {cmd} failed (exit code {code})'), timeout: tx('Your check: {cmd} took too long'), skipped: tx('Your check: {cmd}, skipped'), running: tx('Your check: {cmd}, running'), waiting: tx('Your check: {cmd}, waiting for your OK') }
const filesIn = (q) => q?.files ?? q?.filesChanged?.length ?? 0
const filesLine = (q) => (filesIn(q) === 1 ? t('1 file (+{ins} -{del})', { ins: q.insertions || 0, del: q.deletions || 0 }) : t('{n} files (+{ins} -{del})', { n: filesIn(q), ins: q.insertions || 0, del: q.deletions || 0 }))
const shortCmd = (c) => { const s = String(c || '').replace(/\s+/g, ' ').trim(); return s.length > 60 ? `${s.slice(0, 59)}…` : s }
export const checkSays = (c) => (c && CHECK[c.state] ? t(CHECK[c.state], { cmd: shortCmd(c.command), code: c.exitCode ?? '?' }) : null)
function finished(it) {
  const code = exitCode(it.summary)
  if (it.crossProvider) {
    if (it.status === 'setAside') return t('Set aside when Bridge AI restarted')
    const q = it.quality
    const c = it.check
    const bits = [label(it.status)]
    if (it.applied === 'applied') bits.push(t('Applied'))
    else if (it.applied === 'discarded') bits.push(t('Discarded'))
    else if (it.blocked || it.overlap) bits.push(t("Can't be applied"))
    else if (c?.state === 'passed') bits.push(t('Check passed'))
    else if (c?.state === 'failed' || c?.state === 'timeout') bits.push(t('Check failed'))
    else if (c?.state === 'skipped') bits.push(t('Check skipped'))
    else if (it.mode === 'worktree' && filesIn(q) && !c) bits.push(t('No check'))
    if (filesIn(q)) bits.push(filesLine(q))
    return bits.join(' · ')
  }
  if (it.kind === 'agent') return `${label(it.status)} · ${t('{n} steps', { n: it.tools })}`
  return `${label(it.status)}${code != null ? ` · ${t('exit code {code}', { code })}` : ''}`
}

// Output, kept scrolled to its newest line unless you've scrolled up to read.
function Out({ text }) {
  const ref = useRef(null)
  const pinned = useRef(true)
  useLayoutEffect(() => { const e = ref.current; if (e && pinned.current) e.scrollTop = e.scrollHeight }, [text])
  return <pre className="sa-out" ref={ref} onScroll={(ev) => { const e = ev.currentTarget; pinned.current = e.scrollHeight - e.scrollTop - e.clientHeight < 8 }}>{text}</pre>
}

function Step({ s }) {
  return s.kind === 'tool'
    ? <li className="sa-step"><span className="sa-tool">{s.tool}</span><span className="sa-hint">{s.hint}</span><time>{ago(s.ts)}</time></li>
    : <li className="sa-step say"><span className="sa-say">{s.text}</span><time>{ago(s.ts)}</time></li>
}

// What a subagent asks of you (multisubagent.js): its check to run, or its changes to apply. Shown
// over the list, folded or not, until it's answered; from here (canOk) or said where it can be.
// A check worth a second look, said in plain words before Run check (server/multisubagent.js warningsOf).
const WARN = { shell: tx('pipes text into a shell or a program that runs it'), decode: tx('decodes hidden text'), eval: tx('runs text as a command (eval)'), escape: tx("spells out characters in code ($'…')"), fetch: tx('downloads from the internet') }
// Files, as code: the first few, and the rest once asked for; or every one of them (all), in a box that
// scrolls once they'd fill several screens.
const SCROLLS = 60
// onSeen(text): once the last of a box's has been on show.
function Files({ list, max = 6, all = false, onSeen = null }) {
  const [more, setMore] = useState(false)
  const boxed = all && list?.length > SCROLLS
  const show = useShown(boxed && onSeen ? list.join('\n') : null, { onSeen })
  if (!list?.length) return null
  const cut = !all && !more && list.length > max
  return (
    <><ul className={`sa-ask-files${boxed ? ` many ${onSeen ? show.cls : ''}` : ''}`} {...(boxed ? { tabIndex: 0, ...(onSeen ? { ref: show.box.ref, onScroll: show.box.onScroll } : {}) } : {})}>
      {boxed && onSeen && <li className="sa-file-end">{show.top}</li>}
      {(cut ? list.slice(0, max) : list).map((f, i) => <li key={i}><code><bdi>{f}</bdi></code></li>)}
      {boxed && onSeen && <li className="sa-file-end">{show.end}</li>}
      {cut && <li><button type="button" className="sa-more" onClick={() => setMore(true)}>{t('and {n} more', { n: list.length - max })}</button></li>}
    </ul>{boxed && onSeen && show.hint}</>
  )
}
// A subagent's lists of files, whole. Its row has the first of each (it.long: how many there are of the
// ones cut); the rest is asked for once. { it, whole, why (what went wrong), again }.
const lists = new Map()
function useWhole(it, paneId) {
  const key = it.long ? JSON.stringify([paneId, it.id, it.long]) : null
  const [got, setGot] = useState(null) // { key, all, why }
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!key) return undefined
    let here = true
    if (!lists.has(key)) {
      if (lists.size > 8) lists.delete(lists.keys().next().value)
      lists.set(key, api(`/agents/${encodeURIComponent(paneId)}/subagents/${encodeURIComponent(it.id)}/files`))
    }
    lists.get(key).then((all) => here && setGot({ key, all }), (e) => { lists.delete(key); if (here) setGot({ key, why: e.message }) })
    return () => { here = false }
  }, [key, tries])
  const all = got?.key === key ? got.all : null
  if (!key || !all) return { it, whole: !key, why: key && got?.key === key ? got.why : null, again: () => { setGot(null); setTries(tries + 1) } }
  const l = (k, was) => (it.long[k] ? all[k] : was)
  return {
    whole: true,
    it: { ...it, held: l('held', it.held), denied: l('denied', it.denied), runs: l('runs', it.runs), merged: l('merged', it.merged), overlap: l('overlap', it.overlap), quality: it.quality && { ...it.quality, filesChanged: l('files', it.quality.filesChanged) }, diff: it.diff && { ...it.diff, notText: l('notText', it.diff.notText) } },
  }
}
// Files only a person applies: what your settings keep from your agents, and what tools follow.
const risky = (it) => !!(it.denied || it.held)
const badCheck = (it) => ['failed', 'timeout'].includes(it.check?.state)
// (With no more to say of it than that it has no passing check, its button is just Apply.)
const applyWords = (it, words) => (risky(it) || badCheck(it) ? t('Apply anyway') : words)
// The agent's own name for a part, as its words: on a line of its own, never in one of Bridge AI's, and
// whichever way it's written it turns nothing around it (bdi).
const Named = ({ it }) => <p className="sa-ask-name"><span>{t('Your agent calls it')}</span><bdi>{it.description}</bdi></p>
// What to know of its changes before they're applied, all of it and always, whatever else the card asks
// or the button says: files your settings keep from your agents, ones tools follow by themselves (every
// one of both, those a command can come from first), a check that didn't pass, what they no longer fit or
// are put together with, and what isn't text. (One that no longer fits: that alone.)
// onSeen(k, files): the end of a list in a box has been on show (useBoxes: Apply waits for that).
function useBoxes(it) {
  const [got, setGot] = useState({})
  const wait = !it.overlap && ['denied', 'held'].some((k) => it[k]?.length > SCROLLS && got[k] !== it[k].join('\n'))
  return { wait, onSeen: (k, files) => setGot((was) => ({ ...was, [k]: files })) }
}
function Cautions({ it, more, onSeen = null }) {
  const c = it.check?.state
  const said = it.overlap ? [['overlap', it.overlap.length ? t('These have changed in your folder since it started, so its changes no longer fit:') : t('Your folder has changed since it started, so its changes no longer fit.'), it.overlap, true]] : [
    it.denied && ['denied', t('Your settings keep your agents from changing these files:'), it.denied, true],
    it.held && ['held', t('It changes settings or instructions that tools and agents follow by themselves. These can make tools run commands without asking you:'), it.held, true],
    it.needs !== 'verify' && c !== 'passed' && ['check', badCheck(it) ? t("Its check didn't pass.") : t('It has no passing check.')],
    it.merged && ['merged', t('These have changed in your folder too since it started. Applying keeps both changes:'), it.merged],
    it.diff?.notText?.length && ['notText', t("These aren't text, so what's in them can't be shown here:"), it.diff.notText],
  ].filter(Boolean)
  return (
    <>
      {said.map(([k, words, files, all]) => (
        <div key={k} className="sa-caution" data-caution={k}>
          <p className="sa-note sa-warn" role="note"><Icon name="alert" size={12} /><span>{words}</span></p>
          {all && files.length > 6 && <p className="sa-note">{t('{n} files, the ones a command can come from first.', { n: (it.long?.[k] || files.length).toLocaleString() })}</p>}
          <Files list={files} all={all} onSeen={onSeen && k !== 'overlap' ? (x) => onSeen(k, x) : null} />
        </div>
      ))}
      {!more.whole && (more.why
        ? <p className="sa-note error-text" role="alert">{t("The rest of its files couldn't be listed: {why}", { why: more.why })} <button type="button" className="sa-more" onClick={more.again}>{t('Try again')}</button></p>
        : <p className="sa-note">{t('Listing the rest of its files…')}</p>)}
    </>
  )
}
// Its changes to read, all of them: the first part as it's opened, more as you ask, and how much there
// is. onAll: the last of it has been shown.
function Diff({ it, paneId, onAll }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [next, setNext] = useState(0)
  const [patch, setPatch] = useState(null)
  const [state, setState] = useState(null) // 'busy', or what went wrong
  const [copied, setCopied] = useState(null)
  const at = `/agents/${encodeURIComponent(paneId)}/subagents/${encodeURIComponent(it.id)}/diff`
  const all = useShown(open && text && next === null ? text : null, { onSeen: () => onAll?.(it.id), needs: false })
  const load = async (from) => {
    setState('busy')
    try {
      const d = await api(`${at}?from=${from}`)
      setText((was) => (from ? was : '') + d.text)
      setNext(d.next)
      setState(null)
    } catch (e) { setState(e.message) }
  }
  const toggle = (e) => {
    const on = e.currentTarget.open
    setOpen(on)
    if (!on || text || state === 'busy') return
    load(0)
    // (Ready before it's asked for: a browser copies only as you press.)
    if (it.diff.copies) api(`${at}?whole=1`).then(setPatch).catch(() => {})
  }
  const copy = async () => { setCopied(await copyText(patch.patch) ? 'yes' : 'no'); setTimeout(() => setCopied(null), 2500) }
  if (!it.diff) return null
  const shown = text ? text.split('\n').length - (text.endsWith('\n') ? 1 : 0) : 0
  return (
    <details className="sa-brief sa-diff" open={open} onToggle={toggle}>
      <summary>{t('Its changes, line by line ({n} lines)', { n: it.diff.lines.toLocaleString() })}</summary>
      {text && <pre {...all.box} className={`sa-out ${all.cls}`} tabIndex={0} aria-label={t('The diff')}>{all.top}<Exact text={text} />{all.end}</pre>}
      {state === 'busy' && !text && <p className="sa-note">{t('Loading…')}</p>}
      {state && state !== 'busy' && <p className="sa-note error-text" role="alert">{state}</p>}
      {text && (
        <div className="sa-diff-foot">
          {next !== null && <span className="sa-note">{t('{n} of {all} lines shown', { n: shown.toLocaleString(), all: it.diff.lines.toLocaleString() })}</span>}
          {next !== null && <button type="button" className="btn small" disabled={state === 'busy'} onClick={() => load(next)}>{state === 'busy' ? t('Loading…') : t('Show more')}</button>}
          {patch && <button type="button" className="btn small" onClick={copy}>{copied === 'yes' ? t('Copied') : copied === 'no' ? t("Couldn't copy") : t('Copy as a patch')}</button>}
        </div>
      )}
      {text && patch?.hidden && <p className="sa-note" data-patch-hidden>{t("The patch has characters in it that can't be seen once copied. They're written out here, like {example}.", { example: '\u27e8U+202E\u27e9' })}</p>}
    </details>
  )
}
// Apply, and once more in its place when there's more of it than has been shown. (seen: all of it has.)
// The quiet one of the buttons when it changes what tools take commands from, or what you keep from your
// agents.
function Apply({ it, seen, busy, disabled, words, onApply }) {
  const [asked, setAsked] = useState(false)
  const look = `btn small${risky(it) ? '' : ' primary'}`
  if (!asked || seen) return <button type="button" className={look} disabled={disabled} onClick={() => (it.diff?.long && !seen ? setAsked(true) : onApply())}>{busy ? t('Applying…') : words}</button>
  return (
    <span className="sa-ask-all" role="group" aria-label={t('Apply all of them?')}>
      <span>{t("There are {n} lines, more than you've been shown.", { n: it.diff.lines.toLocaleString() })}</span>
      <button type="button" className={look} disabled={disabled} onClick={onApply}>{busy ? t('Applying…') : t('Apply all of them')}</button>
      <button type="button" className="btn small" disabled={disabled} onClick={() => setAsked(false)}>{t('Not yet')}</button>
    </span>
  )
}
function Ask({ it: row, paneId, canOk, seen, onAll, onRefresh, onNote }) {
  const [busy, setBusy] = useState(null)
  const more = useWhole(row, paneId)
  const it = more.it
  const boxes = useBoxes(it)
  // (Its check runs once all of its command has been on show.)
  const cmd = useShown(it.needs === 'verify' ? seenAs(it.check?.command) : null)
  const act = async (what, endpoint, body) => {
    setBusy(what)
    try {
      const r = await api(`/agents/${encodeURIComponent(paneId)}/subagents/${encodeURIComponent(it.id)}/${endpoint}`, { method: 'POST', body })
      if (r?.message) onNote?.(r.message)
      onRefresh?.()
    } catch (e) {
      onNote?.(e.message)
      onRefresh?.()
    } finally {
      setBusy(null)
    }
  }
  const q = it.quality
  if (it.needs === 'budget') {
    return (
      <div className="sa-ask" role="group" aria-label={t('Keep going?')} data-subagent-ask="budget">
        <p className="sa-ask-q">
          <Icon name="layers" size={14} />
          <span><b>{t('{n} subagent runs this session. Keep going?', { n: it.runsSoFar })}</b> {t('Your main agent wants to start another. An OK allows {more} more.', { more: it.runsMore })}</span>
        </p>
        <Named it={it} />
        {!canOk ? <p className="sa-note">{t("OK it in Bridge AI's own window on this computer, or on a phone paired with it.")}</p> : (
          <div className="sa-ask-acts">
            <button type="button" className="btn small primary" disabled={!!busy} onClick={() => act('more', 'budget', { ok: true })}>{busy === 'more' ? t('Starting…') : t('Keep going')}</button>
            <button type="button" className="btn small" disabled={!!busy} onClick={() => act('stop', 'budget', { ok: false })}>{t('Stop here')}</button>
          </div>
        )}
      </div>
    )
  }
  const verify = it.needs === 'verify'
  const warn = (it.check?.warn || []).filter((w) => WARN[w])
  const where = <p className="sa-note">{t("OK it in Bridge AI's own window on this computer, or on a phone paired with it.")}</p>
  const dont = <button type="button" className={`btn small${risky(it) ? ' primary' : ''}`} disabled={!!busy} onClick={() => act('decline', 'apply', { decline: true })}>{t("Don't apply")}</button>
  return (
    <div className="sa-ask" role="group" aria-label={verify ? t('Run its check?') : t('Apply its changes?')} data-subagent-ask={it.needs}>
      <p className="sa-ask-q">
        <AgentMark kind={it.provider} label={it.providerLabel} size={14} />
        <b>{verify
          ? t('{agent} finished. Run its check in its own copy of your folder?', { agent: it.providerLabel })
          : t('Apply its changes to your folder? {files}.', { files: filesIn(q) ? filesLine(q) : t('No files') })}</b>
      </p>
      <Named it={it} />
      {verify && <pre {...cmd.box} className={`sa-out sa-ask-cmd ${cmd.cls}`} data-command>{cmd.top}<Exact text={seenAs(it.check?.command)} />{cmd.end}</pre>}
      {verify && cmd.hint}
      {verify && warn.length > 0 && <p className="sa-note sa-warn" role="note"><Icon name="alert" size={12} /><span>{t('Look closely: this command {list}.', { list: listed(warn.map((w) => t(WARN[w]))) })}</span></p>}
      {verify && (it.runs?.length
        ? <><p className="sa-note">{t('It runs in a fresh copy of your folder with its changes, on this computer with your rights, so it can run what {agent} wrote. It changed these, which a check may run:', { agent: it.providerLabel })}</p><Files list={it.runs} /></>
        : <p className="sa-note">{t('It runs in a fresh copy of your folder with its changes, on this computer with your rights.')}</p>)}
      {verify && <p className="sa-note">{t('Nothing runs until you say so.')}</p>}
      <Cautions it={it} more={more} onSeen={boxes.onSeen} />
      <Diff it={it} paneId={paneId} onAll={onAll} />
      {!canOk ? where : (
        <div className="sa-ask-acts">
          {verify ? <>
            <button type="button" className="btn small primary" disabled={!!busy || !cmd.seen} onClick={() => act('run', 'verify', { ok: true })}>{busy === 'run' ? t('Starting…') : t('Run check')}</button>
            <button type="button" className="btn small" disabled={!!busy} onClick={() => act('skip', 'verify', { ok: false })}>{t('Skip')}</button>
          </> : <>
            {risky(it) && dont}
            <Apply it={it} seen={seen} busy={busy === 'apply'} disabled={!!busy || !more.whole || boxes.wait} words={applyWords(it, t('Apply'))} onApply={() => act('apply', 'apply', { anyway: it.applyAs === 'anyway', all: true })} />
            {!risky(it) && dont}
          </>}
        </div>
      )}
    </div>
  )
}

// Its changes no longer fit your folder: which files, its changes to read and copy, and what you can do.
// Nothing here applies them (nor does the server). onAsk: a message to the agent, sent as yours. So it's
// fixed words and the run's id, in the shape Bridge AI gives one (multisubagent.js): never its name, a
// file's or anything else an agent wrote, which could be @screen, or say something as you. Its own tools
// tell the agent which files (get_subagent).
const RUN_ID = /^ms-[0-9a-z]{6,12}-[0-9a-f]{6}$/
function NoFit({ it: row, paneId, onAll, onRefresh, onNote, onAsk }) {
  const [busy, setBusy] = useState(null)
  const [asked, setAsked] = useState(false)
  const more = useWhole(row, paneId)
  const it = more.it
  const ask = async () => {
    setBusy('ask')
    try {
      if (await onAsk(t('Run subagent {id} again on the files as they are now, then discard the old one.', { id: row.id }))) setAsked(true)
    } finally { setBusy(null) }
  }
  const discard = async () => {
    setBusy('discard')
    try {
      const r = await api(`/agents/${encodeURIComponent(paneId)}/subagents/${encodeURIComponent(it.id)}/apply`, { method: 'POST', body: { discard: true } })
      onNote?.(r?.message)
    } catch (e) { onNote?.(e.message) } finally { onRefresh?.(); setBusy(null) }
  }
  return (
    <div className="sa-ask" role="group" aria-label={t("Its changes can't be applied")} data-subagent-ask="overlap">
      <p className="sa-ask-q">
        <AgentMark kind={it.provider} label={it.providerLabel} size={14} />
        <b>{t("Its changes can't be applied. Your folder is as it was.")}</b>
      </p>
      <Named it={it} />
      <Cautions it={it} more={more} />
      <Diff it={it} paneId={paneId} onAll={onAll} />
      <div className="sa-ask-acts">
        {onAsk && RUN_ID.test(row.id) && <button type="button" className="btn small primary" disabled={!!busy || asked} onClick={ask}>{asked ? t('Asked') : t('Ask it to redo this on the new files')}</button>}
        <button type="button" className="btn small" disabled={!!busy} onClick={discard}>{t('Discard')}</button>
      </div>
    </div>
  )
}

function Detail({ it: row, Rich, paneId, canOk = true, seen, onAll, onRefresh, onNote }) {
  const [actBusy, setActBusy] = useState(null)
  const more = useWhole(row, paneId)
  const it = more.it
  const boxes = useBoxes(it)
  const runAct = async (endpoint, body, msg) => {
    setActBusy(endpoint)
    try {
      const r = await api(`/agents/${encodeURIComponent(paneId)}/subagents/${encodeURIComponent(it.id)}/${endpoint}`, { method: 'POST', body })
      onNote?.(r?.message || msg)
      onRefresh?.()
    } catch (e) {
      onNote?.(e.message)
      onRefresh?.()
    } finally {
      setActBusy(null)
    }
  }
  if (it.fromScreen) {
    return <div className="sa-detail"><p className="sa-note">{t("Only its terminal shows this one; its steps aren't in the agent's logs. Open the terminal view to follow it.")}</p></div>
  }
  if (it.kind !== 'agent') {
    return (
      <div className="sa-detail">
        {it.by && <p className="sa-note">{t('Started by its subagent “{name}”.', { name: it.by })}</p>}
        {it.summary && it.status !== 'running' && <p className="sa-note">{it.summary}</p>}
        {it.kind === 'shell' && (
          <section>
            <h5>{it.status === 'running' ? t('Latest output') : t('Last output')}</h5>
            {it.output?.length ? <Out text={it.output.join('\n')} /> : <p className="sa-note">{t('Nothing yet.')}</p>}
          </section>
        )}
        {it.kind === 'monitor' && (
          <section>
            <h5>{t('Latest news')}</h5>
            {it.event ? <Out text={it.event} /> : <p className="sa-note">{t('Nothing yet.')}</p>}
          </section>
        )}
        {it.command && (
          <details className="sa-brief">
            <summary>{t('The command')}</summary>
            <pre className="sa-out">{it.command}</pre>
          </details>
        )}
      </div>
    )
  }
  const q = it.quality
  const c = it.check
  const active = it.status === 'running' || it.status === 'waiting'
  return (
    <div className="sa-detail">
      {it.crossProvider && (
        <div className="sa-xp-bar">
          <span className="sa-xp-pill">{worksOn(it)}</span>
          <span className="sa-xp-pill muted">{it.mode === 'worktree' ? t('Own copy of your folder') : t('Read-only')}</span>
          {it.account?.label && <span className="sa-xp-pill muted" title={t('The account it runs on')}><span>{it.account.label}</span></span>}
          {used(it.usage) && <span className="sa-xp-pill muted">{t('{n} tokens', { n: used(it.usage) })}</span>}
          {active && (
            <button type="button" className="btn small" disabled={!!actBusy} onClick={() => runAct('cancel', {}, t('Subagent stopped.'))}>
              <Icon name="stop" size={11} /> {t('Stop')}
            </button>
          )}
          {it.canApply && !it.needs && canOk && (
            <Apply it={it} seen={seen} busy={actBusy === 'apply'} disabled={!!actBusy || !more.whole || boxes.wait} words={applyWords(it, t('Apply changes'))} onApply={() => runAct('apply', { anyway: it.applyAs === 'anyway', all: true }, t('Applied its changes.'))} />
          )}
          {it.canDiscard && (
            <button type="button" className="btn small" disabled={!!actBusy} onClick={() => runAct('apply', { discard: true }, t('Discarded its changes.'))}>
              {t('Discard')}
            </button>
          )}
        </div>
      )}
      {it.crossProvider && it.canApply && !it.needs && !canOk && <p className="sa-note">{t("Its changes are applied in Bridge AI's own window on this computer, or on a phone paired with it.")}</p>}
      {it.applyOff && <p className="sa-note sa-off">{t("Bridge AI applies a subagent's changes only on a Mac for now. Here you can read them, and copy them as a patch.")}</p>}
      {it.crossProvider && !it.needs && it.canDiscard && !it.blocked && !it.overlap && <Cautions it={it} more={more} onSeen={boxes.onSeen} />}
      {it.canApply && (risky(it) || badCheck(it)) && !it.needs && <p className="sa-note">{t("Apply anyway only if you've read its changes.")}</p>}
      {it.leftOut && <p className="sa-note">{it.leftOut}</p>}
      {it.error && <p className="sa-note error-text">{it.error}</p>}
      {it.blocked && <p className="sa-note error-text">{it.blocked}</p>}
      {q && (q.filesChanged?.length > 0 || c || q.warnings?.length > 0) && (
        <section className="sa-quality">
          <h5>
            {t('Its changes')}
            {c && <span className={`sa-qbadge ${c.state === 'passed' ? 'ok' : c.state === 'failed' || c.state === 'timeout' ? 'bad' : ''}`} title={c.command}>{checkSays(c)}</span>}
            {q.filesChanged?.length > 0 && <span className="sa-qstat">{filesLine(q)}</span>}
          </h5>
          {q.warnings?.map((w, i) => <p key={i} className="sa-note">{w}</p>)}
          <Files list={q.filesChanged} />
          {filesIn(q) > q.filesChanged.length && <p className="sa-note">{t('{n} files in all: its changes below have each of them.', { n: filesIn(q).toLocaleString() })}</p>}
          {c?.output && (
            <details className="sa-brief" open={c.state === 'failed'}>
              <summary>{t("Your check's output")}</summary>
              <pre className="sa-out">{c.output}</pre>
            </details>
          )}
          <Diff it={it} paneId={paneId} onAll={onAll} />
        </section>
      )}
      {it.result && (
        <section>
          <h5>{it.status === 'done' ? t('What it reported') : t('Last message')}</h5>
          <div className="sa-result"><Rich text={it.result} /></div>
        </section>
      )}
      {it.steps?.length > 0 && (
        <section>
          <h5>{it.status === 'running' ? t('Latest steps') : t('Last steps')} {!it.crossProvider && <span>· {t('{n} tool calls in all', { n: it.tools })}</span>}</h5>
          <ol className="sa-steps">{it.steps.map((s, i) => <Step key={i} s={s} />)}</ol>
        </section>
      )}
      {it.brief && (
        <details className="sa-brief">
          <summary>{t('The brief it was given')}</summary>
          <p>{it.brief}</p>
        </details>
      )}
    </div>
  )
}

export default function Subagents({ paneId, working, onKey = null, hideApproval = false, onNote = null, onAsk = null, Rich = ({ text }) => <p>{text}</p> }) {
  const [openId, setOpenId] = useState(null)
  const [showDone, setShowDone] = useState(false)
  const [collapsed, setCollapsed] = usePersisted('cc-sa-collapsed', false)
  const [sending, setSending] = useState(false)
  // The subagents whose changes you've been shown to the end.
  const [seen, setSeen] = useState({})
  const onAll = (id) => setSeen((was) => ({ ...was, [id]: true }))
  // A shell can keep running after the agent's turn ends: keep up with it while anything runs.
  const [busy, setBusy] = useState(false)
  // (Idle with nothing running, less often while that stays so: quiet.)
  const { data, refresh } = usePoll(`/agents/${encodeURIComponent(paneId)}/subagents`, working || busy ? 2500 : 15000, { quiet: working || busy ? 0 : 60000 })
  useEffect(() => setBusy(!!data?.running || !!data?.approval), [data?.running, data?.approval])
  // (A subagent waiting on you is kept up with too.)
  const items = [...(data?.items || []).map((i) => ({ ...i, kind: 'agent' })), ...(data?.tasks || [])]
  const approval = data?.approval || null
  const asks = items.filter((i) => i.crossProvider && i.needs)
  const noFit = items.filter((i) => i.crossProvider && i.overlap && !i.needs)
  const canOk = data?.canOk !== false
  // The tray grows upward into the chat; cap it so some of the conversation stays visible (on a
  // phone, where it took most of the screen, at a third of it).
  const trayRef = useRef(null)
  const [maxH, setMaxH] = useState(320)
  useLayoutEffect(() => {
    const fit = () => {
      const c = trayRef.current?.closest('.console')
      if (c) setMaxH(Math.max(120, Math.round((c.clientHeight - 230) * (window.innerWidth < 600 ? 0.35 : 0.6))))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [openId, collapsed, items.length, !!approval, asks.length, noFit.length])
  // (While a card asks you something, the chat's own empty-state words give way to it: styles.css.)
  const asking = asks.length + noFit.length > 0
  useEffect(() => {
    const body = trayRef.current?.closest('.console')?.querySelector('.console-body')
    body?.classList.toggle('sa-asking', asking)
    return () => body?.classList.remove('sa-asking')
  }, [asking, !!trayRef.current])

  if (!items.length && !approval) return null
  const isActive = (i) => i.status === 'running' || i.status === 'waiting'
  const running = items.filter(isActive)
  const recentDone = items.filter((i) => !isActive(i) && Date.now() - new Date(i.updatedAt) < 15 * 60 * 1000)
  const rows = showDone || !running.length ? items : [...running, ...recentDone]
  const hidden = items.length - rows.length

  const sendAction = async (key) => {
    if (!onKey || sending) return
    setSending(true)
    try { await onKey([key]) } finally { setTimeout(() => { refresh?.(); setSending(false) }, 450) }
  }

  // Nothing running and nothing asked for: one quiet line.
  if (!running.length && !approval && !noFit.length && !showDone) {
    return (
      <div className="sa-tray quiet" ref={trayRef}>
        <button className="sa-head" onClick={() => setShowDone(true)}>
          <Icon name="layers" size={13} />
          <span className="sa-title">{t('Recently: {list}', { list: tally(items) })}</span>
          <span className="sa-sub">{t('none running')}</span>
          <Icon name="chevron" size={11} className="sa-caret rot-up" />
        </button>
      </div>
    )
  }

  const atWork = running.filter((i) => !(i.crossProvider && i.needs))
  const summary = atWork.length
    ? `${t('{list} running', { list: tally(atWork) })}${asks.length ? ` · ${t('{n} need your OK', { n: asks.length })}` : ''}${recentDone.length ? ` · ${t('{n} just finished', { n: recentDone.length })}` : ''}`
    : asks.length ? (asks.length === 1 ? t('1 needs your OK') : t('{n} need your OK', { n: asks.length })) : approval || !noFit.length ? t('Approval waiting') : noFit.length === 1 ? t("1 can't be applied") : t("{n} can't be applied", { n: noFit.length })
  return (
    <div className={`sa-tray ${collapsed ? 'collapsed' : ''}${approval || asks.length ? ' needs-approval' : ''}`} ref={trayRef}>
      <div className="sa-head">
        <button className="sa-head-main" onClick={() => setCollapsed(!collapsed)} aria-expanded={!collapsed}>
          <span className="sa-dots">{(running.length ? running : [{ id: 'appr', status: 'waiting' }]).slice(0, 5).map((r) => <span key={r.id} className={`sa-dot s-${r.status}`} />)}</span>
          <span className="sa-title">{t('In the background')}</span>
          <span className="sa-sub">{summary}</span>
          {collapsed && running[0] && <span className="sa-peek">{running.map((r, i) => <Fragment key={r.id}>{i > 0 && ' · '}<bdi>{r.description}</bdi></Fragment>)}</span>}
        </button>
        {!collapsed && hidden > 0 && <button className="sa-link" onClick={() => setShowDone(true)}>{t('Show {n} finished', { n: hidden })}</button>}
        {!collapsed && showDone && running.length > 0 && <button className="sa-link" onClick={() => setShowDone(false)}>{t('Hide finished')}</button>}
        <button className="sa-icon" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? t('Show what runs in the background') : t('Hide what runs in the background')} title={collapsed ? t('Show') : t('Hide')}>
          <Icon name="chevron" size={12} className={collapsed ? 'rot-up' : 'rot90'} />
        </button>
      </div>
      {approval && onKey && !hideApproval && (
        <div className="sa-approval" role="alert" data-subagent-approval>
          <span className="sa-approval-text">{approval.text}</span>
          <span className="sa-approval-acts">
            {approval.actions.map((act) => (
              <button key={act.key} type="button" className={`btn small${act.primary ? ' primary' : ''}`} disabled={sending} onClick={() => sendAction(act.key)}>
                <kbd>{act.badge}</kbd> {t(act.label)}
              </button>
            ))}
          </span>
        </div>
      )}
      {asks.map((it) => <Ask key={it.id} it={it} paneId={paneId} canOk={canOk} seen={!!seen[it.id]} onAll={onAll} onRefresh={refresh} onNote={onNote} />)}
      {noFit.map((it) => <NoFit key={it.id} it={it} paneId={paneId} onAll={onAll} onRefresh={refresh} onNote={onNote} onAsk={onAsk} />)}
      {!collapsed && rows.length > 0 && (
        <ul className="sa-list" style={{ maxHeight: maxH }}>
          {rows.map((it) => {
            const d = doing(it)
            const key = `${it.kind}:${it.id}`
            const open = openId === key
            return (
              <li key={key} className={`sa-item k-${it.kind} ${open ? 'open' : ''}`}>
                <button className="sa-row" onClick={() => setOpenId(open ? null : key)} aria-expanded={open}>
                  <span className={`sa-dot s-${it.status}`} title={label(it.status)} />
                  <span className={`sa-name${it.crossProvider ? ' xp' : ''}`}>
                    {it.crossProvider && it.provider
                      ? <AgentMark kind={it.provider} label={it.providerLabel} size={14} />
                      : <Icon name={ICON[it.kind]} size={12} className="sa-kind" />}
                    {it.crossProvider ? <bdi className="sa-xp-what">{it.description}</bdi> : it.fromScreen ? it.type : it.description}
                    {it.crossProvider && <span className="sa-xp-tag">{worksOn(it)}</span>}
                  </span>
                  <span className="sa-now">
                    {isActive(it)
                      ? <>{d.tool && !it.fromScreen && !it.needs && <b>{d.tool}</b>}<span className={d.code && !it.needs ? 'code' : 'prose'}>{it.crossProvider && it.needs ? (it.needs === 'verify' ? t('Needs your OK to run its check') : it.needs === 'budget' ? t('Waits for your OK to keep going') : t('Needs your OK to apply')) : it.status === 'waiting' && !it.fromScreen ? t('Waiting for approval') : d.text}</span></>
                      : <span className={`sa-state s-${it.status}`}>{finished(it)}</span>}
                  </span>
                  <span className="sa-time">{it.fromScreen ? it.elapsed || '' : isActive(it) ? since(it.startedAt) : ago(it.updatedAt)}</span>
                  <Icon name="chevron" size={11} className={`sa-caret ${open ? 'rot90' : ''}`} />
                </button>
                {open && <Detail it={it} Rich={Rich} paneId={paneId} canOk={canOk} seen={!!seen[it.id]} onAll={onAll} onRefresh={refresh} onNote={onNote} />}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

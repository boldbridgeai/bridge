import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import CopyButton from '../CopyButton.jsx'
import PermissionFix from '../PermissionFix.jsx'
import { api } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { bytes, when, useScreen } from './MachineTool.jsx'
import { MinimizeAct } from './JobTray.jsx'

// What's Using Space's Recommendations (server/tools/space.js): what can go from the computer it
// shows, how much each gives back and whether it comes back by itself, in two lists: what comes back
// (ticked to start with) and what to look at first. Every path each one would move is a click away,
// and all of them are shown again before anything goes: Move to Trash asks, naming the computer, and
// only then are they moved to its Trash, never deleted outright. The same on a phone, for the computer
// it shows. It looks as it opens when it hasn't looked for a while: it only reads names and sizes.
const STALE = 6 * 3600e3
const NAME = { xcode: tx('Xcode\'s build files'), simulators: tx('Simulators not used in 6 months'), npm: tx('npm\'s cache'), pnpm: tx('pnpm\'s store'), cargo: tx('Cargo\'s cache'), homebrew: tx('Homebrew\'s downloads'), yarn: tx('Yarn\'s cache'), pip: tx('pip\'s cache'), devicesupport: tx('Xcode\'s iPhone symbols'), docker: tx('Docker\'s images and build cache'), iphone: tx('Older iPhone and iPad backups'), 'disk-images': tx('Old disk images in Downloads'), duplicates: tx('Second copies of downloads') }
const PHASE = { xcode: tx('Xcode\'s build files'), simulators: tx('simulators'), caches: tx('caches'), docker: tx('Docker'), iphone: tx('iPhone backups'), downloads: tx('Downloads'), apps: tx('apps') }
const nameOf = (x) => (x.kind === 'apps' ? x.name : t(NAME[x.kind] || x.name))
const day = (ms) => new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
function subOf(x) {
  const n = x.paths.length
  switch (x.kind) {
    case 'xcode': return n > 1 ? t('Made again on the next build · {n} projects', { n }) : t('Made again on the next build')
    case 'simulators': return n === 1 ? t('One simulator · Xcode makes a new one when you need it') : t('{n} simulators · Xcode makes new ones when you need them', { n })
    case 'npm': case 'pnpm': case 'yarn': return t('Downloaded again when a project needs it')
    case 'pip': return t('Downloaded again when a package is installed')
    case 'devicesupport': return t('Copied again from your iPhone when you next connect it')
    case 'cargo': return t('Crates downloaded again on the next build')
    case 'homebrew': return t('Downloaded again when something is installed')
    case 'docker': return t('Docker says it can free this · it frees its own')
    case 'iphone': return t('{n} not made again in 90 days · look first', { n })
    case 'disk-images': return n === 1 ? t('One older than 90 days · look first') : t('{n} older than 90 days · look first', { n })
    case 'duplicates': return t('{n} with the same name and size as a file beside them · look first', { n })
    case 'apps': {
      const opened = x.last ? t('Last opened {date}', { date: day(x.last) }) : t('Never opened')
      return x.left ? `${opened} · ${x.left === 1 ? t('with 1 file it left in Library') : t('with {n} files it left in Library', { n: x.left })}` : opened
    }
    default: return ''
  }
}
const sizeOf = (l) => l.reduce((n, x) => n + x.size, 0)
// A path as it is, with nothing in it that turns text around, hides or looks like nothing: control
// characters, direction marks, invisible joiners, line and paragraph separators, soft hyphens,
// variation selectors, tag characters and Hangul fillers, each shown as ⟨U+202E⟩.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b-\u200f\u2028-\u202e\u2060-\u2069\u3164\ufe00-\ufe0f\ufeff\uffa0\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]/gu
const shown = (p) => String(p).replace(HIDDEN, (c) => `⟨U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`)

export default function SpaceRecs({ door = 'page', here, onOverview, onJob = null, onMinimize = null }) {
  const [s, load, loadErr] = useScreen('space-recs', '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [ticked, setTicked] = useState(null) // the ids ticked, once you've changed them
  const [open, setOpen] = useState(() => new Set()) // the ones whose paths are shown
  const [asking, setAsking] = useState(false) // Move to Trash's OK, with every path
  const [moving, setMoving] = useState(false)
  const [done, setDone] = useState(null)
  const job = s?.job || null
  const running = job?.state === 'running'
  // (Its run, for the screen's Minimize: MachineTool.jsx.)
  useEffect(() => { onJob?.(job) }, [job?.id, job?.state]) // eslint-disable-line react-hooks/exhaustive-deps
  const kept = s?.kept?.[0] || null
  // What's shown: the look kept (what went to the Trash taken off it), else the one that just ended.
  const fresh = job?.state === 'done' && job.data?.items ? job.data : null
  const last = kept && (!fresh || Date.parse(kept.at) >= Date.parse(fresh.at)) ? kept : fresh || kept
  const failed = job && job.state === 'failed' && (!last || Date.parse(job.ended || job.at) > Date.parse(last.at)) ? job.error : null
  const items = useMemo(() => last?.items || [], [last])
  const computer = s?.computer || t('this computer')
  // Who may move them: this computer's own window, or your phone (s.person); a browser tab or another
  // of your computers sees what's there, and is told where to move them from.
  const mover = !!s?.person
  useEffect(() => { setTicked(null); setAsking(false) }, [last?.at])
  // (An app goes to the Trash from the computer itself: macOS may ask there first.)
  const can = (x) => !x.advice && (here || x.kind !== 'apps')
  const on = useMemo(() => new Set(ticked ?? items.filter((x) => x.tick && can(x)).map((x) => x.id)), [ticked, items]) // eslint-disable-line react-hooks/exhaustive-deps
  const picked = items.filter((x) => on.has(x.id) && can(x))
  const count = picked.reduce((n, x) => n + x.paths.length, 0)
  const tick = (id) => setTicked(() => { const n = new Set(on); if (n.has(id)) n.delete(id); else n.add(id); return [...n] })

  const start = async (opts = {}) => {
    if (busy || running) return
    setBusy(true); setErr(null); setDone(null)
    try { await api('/tools/run', { method: 'POST', body: { tool: 'space-recs', opts, door, wait: 300 } }); await load() } catch (e) { setErr({ why: e.message, fix: e.data?.fix || null }) } finally { setBusy(false) }
  }
  const stop = () => job && api(`/tools/jobs/${job.id}/stop`, { method: 'POST' }).then(load, () => load())
  // Looks as it opens, when it hasn't looked in a while.
  const auto = useRef(false)
  useEffect(() => { if (s && !running && !auto.current && (!kept || Date.now() - Date.parse(kept.at) > STALE)) { auto.current = true; start() } }) // eslint-disable-line react-hooks/exhaustive-deps

  const move = async () => {
    setMoving(true); setErr(null)
    try {
      const r = await api('/tools/space/trash', { method: 'POST', body: { at: last.at, items: picked.map((x) => ({ id: x.id, paths: x.paths.map((p) => p.p) })) } })
      setDone(r); setAsking(false); setTicked(null); setOpen(new Set())
      await load()
    } catch (e) { setErr({ why: e.message, fix: e.data?.fix || null }); setAsking(false) } finally { setMoving(false) }
  }

  const regrow = items.filter((x) => x.regrows)
  const look = items.filter((x) => !x.regrows && x.kind !== 'apps')
  const apps = items.filter((x) => x.kind === 'apps')
  const skip = (id) => last?.skipped?.find((x) => x.id === id)
  const why = err || failed
  const row = (x) => (
    <li key={x.id} data-rec={x.id} className={on.has(x.id) ? 'on' : ''}>
      <div className="tl-rec-row">
        {x.advice ? <span className="tl-rec-box" aria-hidden="true"><Icon name="info" size={14} /></span> : null}
        <label className="tl-rec-main">
          {!x.advice && <input type="checkbox" checked={on.has(x.id) && can(x)} onChange={() => tick(x.id)} disabled={moving || !can(x)} />}
          <span className="tl-rec-name"><b>{nameOf(x)}</b><span className="muted small">{subOf(x)}</span></span>
          <span className="tl-rec-size">{bytes(x.size)}</span>
        </label>
        {x.paths.length > 0 && (
          <button type="button" className="win-btn tl-rec-more" aria-expanded={open.has(x.id)} onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); return n })}
            aria-label={t('What goes: {name}', { name: nameOf(x) })} title={t('What goes')}><Icon name="chevron" size={12} /></button>
        )}
      </div>
      {x.advice && <p className="small tl-rec-advice"><span className="muted">{t('In a terminal:')}</span> <code>{x.advice}</code> <CopyButton text={x.advice} /></p>}
      {open.has(x.id) && <Paths list={x.paths} />}
    </li>
  )
  const group = (label, list, note = null) => list.length > 0 && (
    <section className="tl-recs-group" aria-label={label}>
      <div className="tl-big-head"><span className="tl-label">{label}</span>{note && <span className="muted small">{note}</span>}</div>
      <ul className="tl-recs-list">{list.map(row)}</ul>
    </section>
  )

  return (
    <>
      <div className="tl-recs" data-state={running ? 'running' : last ? 'done' : 'new'}>
        {!s && !loadErr && <div className="skeleton-rows"><div /><div /></div>}
        {loadErr && !s && <div className="tl-error" role="alert"><b>{loadErr}</b></div>}
        {running && (
          <div className="tl-measuring" role="status">
            <span className={`tl-bar${job.fraction == null ? ' busy' : ''}`}><i style={job.fraction == null ? undefined : { width: `${Math.round(job.fraction * 100)}%` }} /></span>
            <span className="muted small">{t('Looking at {what}…', { what: t(PHASE[job.data?.phase] || 'this computer') })}</span>
          </div>
        )}
        {asking && last ? (
          <section className="tl-confirm" role="alertdialog" aria-labelledby="tl-confirm-q">
            <h4 id="tl-confirm-q">{picked.length === 1 ? t('Move this to the Trash on {computer}?', { computer }) : t('Move these {n} to the Trash on {computer}?', { n: picked.length, computer })}</h4>
            <p className="muted small">{count === 1 ? t('{size}, one path, listed below. Nothing is deleted: it stays in the Trash until the Trash is emptied, which gives the room back.', { size: bytes(sizeOf(picked)) }) : t('{size} in all, {n} paths, each listed below. Nothing is deleted: they stay in the Trash until the Trash is emptied, which gives the room back.', { size: bytes(sizeOf(picked)), n: count })}</p>
            <ul className="tl-confirm-list">
              {picked.map((x) => <li key={x.id} data-rec={x.id}><div><b>{nameOf(x)}</b><span className="tl-rec-size">{bytes(x.size)}</span></div><Paths list={x.paths} all /></li>)}
            </ul>
            {!here && <p className="small tl-line"><Icon name="laptop" size={12} /> <span>{t('They go to the Trash on {computer}, not on this device.', { computer })}</span></p>}
            <div className="tl-confirm-acts">
              <button type="button" className="ghost-btn" onClick={() => setAsking(false)} disabled={moving} autoFocus>{t('Cancel')}</button>
              <button type="button" className="btn small danger" onClick={move} disabled={moving}><Icon name="trash" size={12} /> {moving ? t('Moving…') : t('Move to Trash')}</button>
            </div>
          </section>
        ) : (
          <>
            {(s?.aside || []).length > 0 && (
              <div className="tl-error" role="alert" data-aside>
                <b>{t('Not in the Trash, and not back where it was:')}</b>
                <ul className="tl-failed">{s.aside.slice(0, 8).map((x) => <li key={`${x.from}${x.at}`}><code>{shown(x.from)}</code> <span className="muted small">{t('It\'s {where}.', { where: shown(x.where) })}</span></li>)}</ul>
              </div>
            )}
            {done && (
              <div className="tl-done" role="status">
                {done.moved.length > 0 && <p><Icon name="check" size={13} /> <span><b>{t('{size} moved to the Trash on {computer}.', { size: bytes(done.bytes), computer: done.computer || computer })}</b> <span className="muted small">{t('Empty the Trash to get the room back; until then it\'s all there.')}</span></span></p>}
                {done.failed.length > 0 && (
                  <div className="tl-error" role="alert"><b>{done.failed.length === 1 ? t('One couldn\'t be moved:') : t('{n} couldn\'t be moved:', { n: done.failed.length })}</b>
                    <ul className="tl-failed">{done.failed.slice(0, 12).map((f) => <li key={f.path}><code>{shown(f.path)}</code> <span className="muted small">{f.why}</span></li>)}</ul>
                  </div>
                )}
              </div>
            )}
            {last && items.some((x) => !x.advice) && (
              <div className="tl-tip">
                <Icon name="sparkle" size={14} />
                <span><b>{t('{size} can go', { size: bytes(last.total) })}</b>
                  <span className="muted small">{last.regrows > 0 ? t('{size} of it comes back by itself: build files, simulators and caches are made again when they\'re needed.', { size: bytes(last.regrows) }) : t('None of it comes back by itself: look at each first.')}</span></span>
              </div>
            )}
            {last && !items.length && !running && (
              <p className="tl-recs-none">{t('Nothing to suggest: no big caches, build files, old downloads or unused apps here.')} {onOverview && <button type="button" className="link-btn" onClick={onOverview}>{t('See the biggest folders')}</button>}</p>
            )}
            {group(t('Comes back by itself'), regrow)}
            {group(t('Look first'), look)}
            {group(t('Apps not opened in 6 months'), apps, here ? t('Each with the files it left in Library') : t('These go to the Trash from the computer itself'))}
            {last && <Skipped skip={skip} skipAll={(id) => (last.skipped || []).filter((x) => x.id === id)} here={here && s?.person === 'window'} start={start} running={running} />}
            {last && items.some((x) => !x.advice) && !mover && <p className="small tl-line muted" data-why="person"><Icon name="info" size={12} /> <span>{t('Move to Trash works in this computer\'s own Bridge AI window, or on your phone.')}</span></p>}
            {last && <p className="muted small tl-runs">{t('Looked {when}. Only names, sizes and dates are read, never what a file says.', { when: when(last.at) })}</p>}
          </>
        )}
        {why && <div className="tl-error" role="alert"><b>{why.why}</b>{why.fix && <span className="muted small">{why.fix}</span>}</div>}
        {job?.state === 'stopped' && !last && <p className="muted small tl-done-note" role="status">{t('Stopped before it finished.')}</p>}
      </div>
      {s && !asking && (
        <footer className="modal-foot">
          <span className="muted small tl-where"><Icon name="trash" size={12} /> {t('To the Trash after your OK, never deleted outright.')}</span>
          {running
            ? <span className="tl-foot-acts">{onMinimize && <MinimizeAct onClick={onMinimize} />}<button type="button" className="btn small" onClick={stop}>{t('Stop')}</button></span>
            : <span className="tl-foot-acts">
              <button type="button" className="btn small" disabled={busy} onClick={() => start()}>{busy ? t('Starting…') : last ? t('Look Again') : t('Look')}</button>
              <button type="button" className="btn small primary" disabled={!picked.length || busy || !mover} onClick={() => { setDone(null); setAsking(true) }}>{picked.length ? t('Move to Trash ({size})', { size: bytes(sizeOf(picked)) }) : t('Move to Trash')}</button>
            </span>}
        </footer>
      )}
    </>
  )
}

// Every path one would move, from ~, with its size (all: the OK's list, with none left out).
function Paths({ list, all = false }) {
  const few = all ? list : list.slice(0, 30)
  return (
    <ul className="tl-paths">
      {few.map((p) => <li key={p.p}><code>{shown(p.p)}</code><span className="tl-rec-size">{bytes(p.size)}</span></li>)}
      {list.length > few.length && <li className="muted small">{t('and {n} more, all shown before they go', { n: list.length - few.length })}</li>}
    </ul>
  )
}

// What wasn't looked at, and what would let it in: Downloads (macOS asks first: Look in Downloads, at
// the computer), iPhone backups (Full Disk Access), Docker not running, Spotlight not keeping dates.
function Skipped({ skip, skipAll, here, start, running }) {
  const dl = skip('downloads'), fda = skip('iphone'), docker = skip('docker'), spot = skip('apps'), linked = skipAll('linked')
  if (!dl && !fda && !docker && !spot && !linked.length) return null
  return (
    <div className="tl-recs-skipped">
      {dl && (
        <p className="small tl-line muted" data-skip="downloads"><Icon name="info" size={12} /> <span>{t('Old disk images and second copies in Downloads: macOS asks before Bridge AI looks there.')} {here
          ? <button type="button" className="link-btn" disabled={running} onClick={() => start({ downloads: true })}>{t('Look in Downloads')}</button>
          : t('Look in Downloads from Bridge AI\'s own window on the computer, where macOS asks.')}</span></p>
      )}
      {fda && (here
        ? <PermissionFix pane="full-disk" onCheck={() => start()}><p className="small">{t('Older iPhone and iPad backups: Bridge AI needs Full Disk Access to look at them. Nothing leaves this computer.')}</p></PermissionFix>
        : <p className="small tl-line muted" data-skip="iphone"><Icon name="info" size={12} /> <span>{t('Older iPhone and iPad backups need Full Disk Access to look at: allow it on the computer, in System Settings › Privacy & Security › Full Disk Access.')}</span></p>)}
      {docker && <p className="small tl-line muted" data-skip="docker"><Icon name="info" size={12} /> <span>{t('Docker isn\'t running, so what it could free isn\'t known: open Docker, then look again.')}</span></p>}
      {linked.some((x) => x.why !== 'cloud') && <p className="small tl-line muted" data-skip="linked"><Icon name="info" size={12} /> <span>{t('Not looked in: {list}. Each links to a folder macOS asks about first.', { list: linked.filter((x) => x.why !== 'cloud').map((x) => shown(x.p)).join(', ') })}</span></p>}
      {linked.some((x) => x.why === 'cloud') && <p className="small tl-line muted" data-skip="cloud"><Icon name="info" size={12} /> <span>{t('Not looked in: {list}. Each is in a cloud drive, whose files may not all be on this computer.', { list: linked.filter((x) => x.why === 'cloud').map((x) => shown(x.p)).join(', ') })}</span></p>}
      {spot && <p className="small tl-line muted" data-skip="apps"><Icon name="info" size={12} /> <span>{t('Spotlight isn\'t keeping when apps were last opened here, so no app is suggested.')}</span></p>}
    </div>
  )
}

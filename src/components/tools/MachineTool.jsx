import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { api, onThisComputer } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { FolderField, Buttons } from './fields.jsx'
import { groupName, groupColor, openTool, minimize, forget, keepsGoing } from './toolsapi.js'
import { MinimizeButton, MinimizeAct } from './JobTray.jsx'
import SpaceRecs from './SpaceRecs.jsx'

// A tool with a screen of its own (src/tools.js screen: server/tools/machine.js): Network Speed on
// a dial, What's Using Space as one bar of the disk and its biggest folders, Battery Health and Disk
// Speed as one big number with the rest beside it. The same screen on the computer and on a phone,
// for the computer it's looking at (api() goes to that one): what it found last, kept there, and a
// run going now, whoever started it, with how far it's got and Stop. Started from here, it runs on
// that computer. Show in Finder is the computer's own; a phone shows the folders to read. Each
// says what to do about its reading: What's Using Space's Recommendations (SpaceRecs.jsx), what's
// using the battery and the accessories' batteries, whether calls will be smooth and how quickly the
// relay answers, and a nearly full disk that slows writing.
// While one runs (not Battery Health, which reads at once), Minimize, beside Close and beside Stop,
// puts it in the tray (JobTray.jsx), the screen gone and the rest of the window yours; closed while
// it runs, it does the same, said the first time. Its card brings the screen back, at the same tab.

// ---------- Numbers, as people read them ----------
const nf = (n, d = 0) => (n == null || !Number.isFinite(Number(n)) ? '—' : Number(n).toLocaleString(locale(), { maximumFractionDigits: d, minimumFractionDigits: 0 }))
// Speeds with a figure or two after the point only when they're small (2.4 Mbps, 412 Mbps).
const speed = (n) => nf(n, n != null && n < 10 ? 1 : 0)
export function bytes(n) {
  if (n == null || !Number.isFinite(n)) return '—'
  const u = [t('bytes'), 'KB', 'MB', 'GB', 'TB']
  let i = 0, x = n
  while (x >= 1000 && i < u.length - 1) { x /= 1000; i++ }
  return `${nf(x, i === 0 ? 0 : x >= 100 ? 0 : 1)} ${u[i]}`
}
// When, said shortly: a time today, else the day and time.
export function when(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const today = new Date().toDateString() === d.toDateString()
  return today ? d.toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' }) : d.toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
// A list in words: "A, B and C"; and lists of lists: "A and B (why), and C (why)".
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${t('and')} ${l.at(-1)}`)
const andThen = (l) => (l.length < 2 ? l.join('') : l.length === 2 ? `${l[0]}, ${t('and')} ${l[1]}` : `${l.slice(0, -1).join(', ')}, ${t('and')} ${l.at(-1)}`)
const RPM = (rpm) => (rpm == null ? null : rpm >= 6000 ? t('Excellent') : rpm >= 1000 ? t('Good') : rpm > 300 ? t('Fair') : t('Poor'))
const rpmTone = (rpm) => (rpm == null ? '' : rpm >= 1000 ? 'good' : rpm > 300 ? '' : 'warn')
const finder = (platform) => (platform === 'win32' ? t('Show in File Explorer') : platform === 'linux' ? t('Show in Files') : t('Show in Finder'))

// Esc closes it, wherever the focus is (as a tool's form does).
function useEscape(onClose) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); ref.current() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [])
}

// The screen's state on the computer it shows: asked as it opens, every moment while it runs, and
// when the computer says its tools changed.
export function useScreen(id, folder) {
  const [s, setS] = useState(null)
  const [err, setErr] = useState(null)
  const q = useRef(folder)
  q.current = folder
  const load = useCallback(async () => {
    try { setS(await api(`/tools/screen/${id}${q.current ? `?folder=${encodeURIComponent(q.current)}` : ''}`)); setErr(null) } catch (e) { setErr(e.message) }
  }, [id])
  useEffect(() => { const tm = setTimeout(load, folder ? 250 : 0); return () => clearTimeout(tm) }, [load, folder])
  const running = s?.job?.state === 'running'
  useEffect(() => { if (!running) return undefined; const tm = setInterval(load, 700); return () => clearInterval(tm) }, [running, load])
  useEffect(() => { const on = (e) => { if (e.detail === 'tools') load() }; window.addEventListener('bridge-changed', on); return () => window.removeEventListener('bridge-changed', on) }, [load])
  return [s, load, err]
}

// ---------- The dial ----------
// Half a circle, filled to frac (0 to 1), its number in the middle. busy: the run is going.
const ARC = Math.PI * 85
export function Dial({ frac, big, unit, label, busy = false, tone = '', ends = null }) {
  const f = Math.max(0, Math.min(1, Number(frac) || 0))
  return (
    <div className={`tl-dial${busy ? ' busy' : ''}${tone ? ` ${tone}` : ''}`} role="img" aria-label={label}>
      <svg viewBox="0 0 200 118" aria-hidden="true">
        <path className="trk" d="M 15 100 A 85 85 0 0 1 185 100" />
        {f > 0.004 && <path className="val" d="M 15 100 A 85 85 0 0 1 185 100" style={{ strokeDasharray: `${f * ARC} ${ARC + 20}` }} />}
        {ends && <><text x="15" y="117" textAnchor="middle">{ends[0]}</text><text x="185" y="117" textAnchor="middle">{ends[1]}</text></>}
      </svg>
      <div className="tl-dial-num"><b>{big}</b>{unit && <span>{unit}</span>}</div>
    </div>
  )
}
// Mbps or MB/s on a dial: a log scale, so 10 and 1,000 both read.
const logFrac = (v, top) => (v == null ? 0 : Math.log10(1 + Math.max(0, v)) / Math.log10(1 + top))

// One row of what it found: its name, and its value.
const Kv = ({ k, children, tone = '' }) => <div className={tone}><span className="muted small">{k}</span><b>{children}</b></div>

// ---------- The screen ----------
export default function MachineTool({ cat, tool, door = 'page', tab: firstTab = null, onClose }) {
  const [folder, setFolder] = useState('')
  // What's Using Space: its Recommendations first (what to do), or the Overview (the disk by kind).
  const [tab, setTab] = useState(firstTab === 'overview' ? 'overview' : 'recs')
  const recs = tool.id === 'space' && tab === 'recs'
  const [opts, setOpts] = useState(() => Object.fromEntries((tool.opts || []).filter((o) => o.type !== 'folder').map((o) => [o.id, o.default])))
  const [s, load, loadErr] = useScreen(tool.id, (tool.opts || []).some((o) => o.type === 'folder') ? folder : '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const here = onThisComputer()

  const job = s?.job || null
  const running = job?.state === 'running'
  // Its runs going now (What's Using Space's Recommendations has one of its own, SpaceRecs.jsx), each
  // minimized with the tab that shows it.
  const [recsJob, setRecsJob] = useState(null)
  const runs = tool.id === 'battery' ? [] : [[job, 'overview'], [recsJob, 'recs']].filter(([x]) => x?.state === 'running')
  const going = runs.length > 0
  const hide = () => { for (const [x, at] of runs) minimize(x, { screen: tool.id, tab: tool.id === 'space' ? at : null }) }
  const mini = () => { hide(); onClose() }
  // Closed: what it found has been seen (not in the tray any more); while it runs, minimized.
  const close = () => {
    if (going) { mini(); keepsGoing(t(tool.name)); return }
    for (const x of [job, recsJob]) if (x) forget(x.id)
    onClose()
  }
  useEscape(close)
  // (Gone while it runs, another opened in its place: in the tray too.)
  const gone = useRef(null)
  gone.current = hide
  useEffect(() => () => gone.current(), [])
  const kept = s?.kept || []
  // What's shown: the run that just finished, else the last one kept.
  const last = (job?.state === 'done' && job.data) || kept[0] || null
  // How the latest run ended when it didn't finish (said, never left silent).
  const failed = job && (job.state === 'failed' || job.state === 'stopped') && (!kept[0] || Date.parse(job.ended || job.at) > Date.parse(kept[0].at)) ? job : null

  const start = async () => {
    if (busy || running) return
    setBusy(true); setErr(null)
    try {
      const o = { ...opts }
      if ((tool.opts || []).some((x) => x.type === 'folder')) o.folder = folder.trim()
      await api('/tools/run', { method: 'POST', body: { tool: tool.id, opts: o, door, wait: 300 } })
      await load()
    } catch (e) { setErr({ why: e.message, fix: e.data?.fix || null }) } finally { setBusy(false) }
  }
  const stop = () => job && api(`/tools/jobs/${job.id}/stop`, { method: 'POST' }).then(load, () => load())
  // Battery Health reads at once: there's nothing to send or write.
  const read = useRef(false)
  useEffect(() => { if (tool.id === 'battery' && s && !running && !read.current) { read.current = true; start() } }) // eslint-disable-line react-hooks/exhaustive-deps

  const body = tool.id === 'net-speed' ? <NetSpeed s={s} job={job} last={last} kept={kept} running={running} />
    : tool.id === 'space' ? <Space s={s} job={job} last={last} running={running} here={here} platform={cat?.platform} folder={folder} setFolder={setFolder} />
      : tool.id === 'battery' ? <Battery job={job} last={last} running={running} />
        : <DiskSpeed s={s} job={job} last={last} kept={kept} running={running} folder={folder} setFolder={setFolder} opts={opts} setOpts={setOpts} tool={tool} />
  const label = tool.id === 'net-speed' ? (last ? t('Test Again') : t('Start Test'))
    : tool.id === 'space' ? (last ? t('Measure Again') : t('Measure'))
      : tool.id === 'battery' ? t('Read Again')
        : (last ? t('Test Again') : t('Start Test'))
  // (Not while the folder typed can't be used, or the disk's nearly full: said beside it.)
  const blocked = !!s?.error || (tool.id === 'disk-speed' && s?.full)
  const why = err || (failed && failed.state === 'failed' ? failed.error : null)

  return createPortal(
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="modal tl-dialog tl-screen" role="dialog" aria-label={t(tool.name)} data-tool={tool.id} data-tab={tool.id === 'space' ? tab : undefined} data-state={running ? 'running' : last ? 'done' : 'new'}>
        <header className="modal-head">
          <span className="tl-head-ico" data-c={tool.color || groupColor(tool.group)}><Icon name={tool.icon} size={16} /></span>
          <h3>{t(tool.name)}</h3>
          <span className="tl-head-group muted small" title={t('The computer this runs on')}>{s?.computer || groupName(cat, tool.group)}</span>
          {going && <MinimizeButton onClick={mini} />}
          <button type="button" className="win-btn" onClick={close} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        {tool.id === 'space' && (
          <div className="seg tl-tabs" role="tablist" aria-label={t('What\'s Using Space')}>
            {[['recs', t('Recommendations')], ['overview', t('Overview')]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} data-tab={id} onClick={() => setTab(id)}>{label}</button>)}
          </div>
        )}
        {recs && <SpaceRecs door={door} here={here} onOverview={() => setTab('overview')} onJob={setRecsJob} onMinimize={mini} />}
        {!recs && !s && !loadErr && <div className="skeleton-rows"><div /><div /></div>}
        {!recs && loadErr && !s && <div className="tl-error" role="alert"><b>{loadErr}</b></div>}
        {!recs && s && body}
        {!recs && why && <div className="tl-error" role="alert"><b>{why.why}</b>{why.fix && <span className="muted small">{why.fix}</span>}</div>}
        {!recs && failed?.state === 'stopped' && !err && <p className="muted small tl-done-note" role="status">{t('Stopped before it finished.')}</p>}
        {!recs && s && (
          <footer className="modal-foot">
            <span className="muted small tl-where">{tool.id === 'net-speed' && s.note?.text ? <><Icon name="info" size={12} /> {t(s.note.text)}</> : tool.id === 'disk-speed' ? t('Its test file is deleted after, whatever happens.') : tool.id === 'space' ? t('It only reads sizes: nothing is moved or deleted.') : t('Read on the computer: nothing is sent anywhere.')}</span>
            {running
              ? <span className="tl-foot-acts">{going && <MinimizeAct onClick={mini} />}<button type="button" className="btn small" onClick={stop}>{t('Stop')}</button></span>
              : <button type="button" className="btn small primary" disabled={busy || blocked} onClick={start}>{busy ? t('Starting…') : label}</button>}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  )
}

// ---------- Network Speed ----------
function NetSpeed({ s, job, last, kept, running }) {
  const d = running ? job.data || {} : last || {}
  const apple = (running ? d.via : last?.via || s.via) === 'apple'
  const phase = d.phase
  // Live: the speed now (Cloudflare's), or how far the Mac's test has got.
  const live = running && d.now != null
  const big = running ? (live ? speed(d.now) : `${nf(d.seconds || 0)} s`) : speed(d.down)
  const unit = running ? (live ? (phase === 'upload' ? t('Mbps up') : t('Mbps down')) : t('Testing…')) : t('Mbps down')
  const frac = running ? (live ? logFrac(d.now, 1000) : job.fraction || 0) : logFrac(d.down, 1000)
  const earlier = kept.filter((k) => k !== last && k.at !== last?.at).slice(0, 4)
  return (
    <div className="tl-reading tl-net">
      <Dial frac={frac} big={big} unit={unit} busy={running} ends={['0', '1 Gbps']}
        label={running ? t('Testing the network') : last ? t('{n} Mbps down', { n: speed(last.down) }) : t('Not tested yet')} />
      <div className="tl-kv">
        <Kv k={t('Download')}>{d.down != null ? `${speed(d.down)} Mbps` : '—'}</Kv>
        <Kv k={t('Upload')}>{d.up != null ? `${speed(d.up)} Mbps` : '—'}</Kv>
        <Kv k={t('Responsiveness')} tone={rpmTone(d.rpm)}>{d.rpm != null ? <><span className="tl-word">{RPM(d.rpm)}</span> <span className="muted small">{t('{n} RPM', { n: nf(d.rpm) })}</span></> : '—'}</Kv>
        <Kv k={t('Idle latency')}>{d.latency != null ? `${nf(d.latency, 1)} ms` : '—'}</Kv>
      </div>
      {!running && last && <Calls d={last} />}
      <p className="muted small tl-runs">
        {running ? (phase === 'relay' ? t('Timing how quickly your relay answers…') : apple ? t('This Mac\'s own test measures download and upload together, for about 20 seconds.') : phase === 'latency' ? t('Measuring how quickly it answers…') : phase === 'upload' ? t('Measuring the upload…') : t('Measuring the download…'))
          : last ? <>{t('Tested {when} with {how}', { when: when(last.at), how: last.via === 'apple' ? t('the Mac\'s own speed test') : t('Cloudflare\'s speed test') })}{earlier.length > 0 && <><br />{t('Earlier: {list}', { list: earlier.map((k) => t('{n} Mbps {when}', { n: speed(k.down), when: when(k.at) })).join(' · ') })}</>}</>
            : t('Not tested yet.')}
      </p>
      {running && <span className={`tl-bar${job.fraction == null ? ' busy' : ''}`}><i style={job.fraction == null ? undefined : { width: `${Math.round(job.fraction * 100)}%` }} /></span>}
    </div>
  )
}

// ---------- Battery Health ----------
function Battery({ job, last, running }) {
  const d = last || {}
  const low = (d.accessories || []).filter((a) => Math.min(...[a.main, a.left, a.right].filter((x) => x != null)) < 20)
  const good = /^(good|normal)$/i.test(d.condition || '')
  const how = d.charging ? t('charging') : d.full ? t('charged') : d.plugged ? t('on power') : t('on battery')
  const charge = d.charge != null ? <>{nf(d.charge)}% <span className="tl-word muted small">· {how}</span></> : '—'
  return (
    <div className="tl-reading tl-battery">
      <Dial frac={(d.max || 0) / 100} big={d.max != null ? `${nf(d.max)}%` : running ? '…' : '—'} unit={t('of what it held new')} busy={running && !last} tone={d.max != null && d.max < 80 ? 'warn' : ''}
        label={d.max != null ? t('Maximum capacity {n}%', { n: nf(d.max) }) : t('Reading the battery')} ends={['0', '100%']} />
      <div className="tl-kv">
        <Kv k={t('Condition')} tone={d.condition ? (good ? 'good' : 'warn') : ''}>{d.condition ? <span className="tl-word">{t(d.condition)}</span> : '—'}</Kv>
        <Kv k={t('Charge cycles')}>{d.cycles != null ? nf(d.cycles) : '—'}</Kv>
        <Kv k={t('Charge now')}>{charge}</Kv>
        {d.plugged && d.watts != null && <Kv k={t('Charger')}>{t('{n} W', { n: nf(d.watts) })}{d.charger ? <span className="muted small tl-sub"> {d.charger}</span> : null}</Kv>}
        {d.temperature != null && <Kv k={t('Temperature')}>{t('{n} °C', { n: nf(d.temperature, 1) })}</Kv>}
      </div>
      {last && (d.max != null && d.max < 80 ? <p className="tl-tip warn"><Icon name="alert" size={14} /> <span><b>{t('It holds {n}% of what it did new', { n: nf(d.max) })}</b><span className="muted small">{t('Under 80%, Apple suggests a battery service: System Settings › Battery shows where.')}</span></span></p>
        : d.apps?.length > 0 && !d.plugged ? <p className="tl-tip"><Icon name="battery" size={14} /> <span><b>{t('{app} uses the most power now', { app: d.apps[0].name })}</b><span className="muted small">{t('Quit what you aren\'t using to make the charge last.')}</span></span></p> : null)}
      {last && d.advice && <ChargerTip a={d.advice} />}
      {low.length > 0 && <p className="tl-tip warn"><Icon name="alert" size={14} /> <span><b>{low.length === 1 ? t('{name} needs charging soon', { name: low[0].name }) : t('{n} accessories need charging soon', { n: low.length })}</b><span className="muted small">{t('Under 20% left.')}</span></span></p>}
      {d.apps?.length > 0 && (
        <section className="tl-power" aria-label={t('Using the most power now')}>
          <span className="tl-label">{t('Using the most power now')}</span>
          <ul className="tl-folders">{d.apps.map((a) => <li key={a.name}><span className="tl-folder"><Icon name="gauge" size={14} /><span className="tl-folder-name">{a.name}</span><span className="tl-folder-size">{nf(a.power, 1)}</span><span className="tl-folder-bar" aria-hidden="true"><i style={{ width: `${(a.power / Math.max(...d.apps.map((x) => x.power), 1)) * 100}%` }} /></span></span></li>)}</ul>
          <span className="muted small">{t('Energy impact, as Activity Monitor shows it: higher uses more.')}</span>
        </section>
      )}
      {d.accessories?.length > 0 && (
        <section className="tl-power tl-acc" aria-label={t('Accessories')}>
          <span className="tl-label">{t('Accessories')}</span>
          <ul className="tl-folders">{d.accessories.map((a) => {
            const levels = [a.main != null && `${nf(a.main)}%`, a.left != null && t('L {n}%', { n: nf(a.left) }), a.right != null && t('R {n}%', { n: nf(a.right) }), a.case != null && t('Case {n}%', { n: nf(a.case) })].filter(Boolean).join(' · ')
            const least = Math.min(...[a.main, a.left, a.right, a.case].filter((x) => x != null))
            return <li key={a.name} data-acc={a.kind || ''}><span className="tl-folder"><Icon name={a.kind === 'headphones' ? 'volume' : a.kind === 'keyboard' ? 'keyboard' : a.kind === 'trackpad' ? 'trackpad' : 'battery'} size={14} /><span className="tl-folder-name">{a.name}</span><span className="tl-folder-size">{levels}</span><span className={`tl-folder-bar${least < 20 ? ' warn' : ''}`} aria-hidden="true"><i style={{ width: `${least}%` }} /></span></span></li>
          })}</ul>
        </section>
      )}
      <p className="muted small tl-runs">{last ? (d.source === 'mac' ? t('From this Mac\'s own battery report, {when}.', { when: when(d.at) }) : d.source === 'windows' ? t('From Windows\' battery report, {when}.', { when: when(d.at) }) : t('From what Linux says of the battery, {when}.', { when: when(d.at) })) : running ? t('Reading the battery…') : ''}
        {last && d.derived && ` ${t('Its condition is worked out from what it holds: under 80% of new reads as worn.')}`}</p>
    </div>
  )
}

// What to do about the charger (server/tools/machine.js batteryAdvice): draining while plugged in,
// or a slow one it isn't charging on.
function ChargerTip({ a }) {
  const draining = a.kind === 'draining'
  return (
    <p className="tl-tip warn" data-tip={a.kind}><Icon name="alert" size={14} />
      <span><b>{draining ? t('Draining while plugged in') : t('Not charging on a {n} W charger', { n: nf(a.watts) })}</b>
        <span className="muted small">{draining ? (a.watts ? t('Its {n} W charger gives less than this computer is using now. A charger with more watts keeps up.', { n: nf(a.watts) }) : t('The charger gives less than this computer is using now. A charger with more watts keeps up.')) : t('A charger with more watts charges it, even while it works hard.')}</span></span>
    </p>
  )
}

// ---------- Disk Speed ----------
// How fast that is for its kind of drive (machine.js diskVerdict): the computer's own, or external.
const SPEED = {
  'fast-internal': ['good', 'check', tx('Fast for the computer\'s own disk'), tx('Plenty of speed for builds, big media files and memory swap.')],
  'healthy-internal': ['good', 'check', tx('Healthy for the computer\'s own disk'), tx('Solid everyday speed for apps and documents.')],
  'slow-internal': ['warn', 'alert', tx('Slower than the computer\'s own SSD usually is'), tx('Something else reading or writing a lot (a backup, a big copy, a sync) slows it. Test again once that\'s done.')],
  'fast-external': ['good', 'check', tx('Fast for an external drive'), tx('It runs at USB-C or Thunderbolt\'s full speed.')],
  'healthy-external': ['', 'info', tx('Usual for an external USB drive'), tx('Fine for backups and everyday files, though slower than the computer\'s own disk.')],
  'slow-external': ['warn', 'alert', tx('Slow for an external drive'), tx('Try a faster USB-C cable, or plug it straight into the computer instead of a hub.')],
}
function Speed({ verdict }) {
  const v = SPEED[verdict]
  if (!v) return null
  return <p className={`tl-tip${v[0] ? ` ${v[0]}` : ''}`} data-tip={verdict}><Icon name={v[1]} size={14} /> <span><b>{t(v[2])}</b><span className="muted small">{t(v[3])}</span></span></p>
}
function DiskSpeed({ s, job, last, kept, running, folder, setFolder, opts, setOpts, tool }) {
  const d = running ? job.data || {} : last || {}
  const live = running && d.now != null
  const big = running ? (live ? nf(d.now) : '…') : nf(d.read)
  const unit = running ? (d.phase === 'read' ? t('MB/s reading') : t('MB/s writing')) : t('MB/s read')
  const frac = running ? (live ? logFrac(d.now, 10000) : 0) : logFrac(d.read, 10000)
  const size = tool.opts.find((o) => o.id === 'size')
  const earlier = kept.filter((k) => k.at !== last?.at).slice(0, 3)
  const fullness = s.disk || (last && { free: last.free, total: last.total, name: last.disk })
  return (
    <div className="tl-reading tl-disk">
      <Dial frac={frac} big={big} unit={unit} busy={running} ends={['0', '10 GB/s']} label={running ? t('Testing the disk') : last ? t('Read {n} MB/s, write {w} MB/s', { n: nf(last.read), w: nf(last.write) }) : t('Not tested yet')} />
      <div className="tl-kv">
        <Kv k={t('Write speed')}>{d.write != null ? `${nf(d.write)} MB/s` : '—'}</Kv>
        <Kv k={t('Read speed')}>{d.read != null ? `${nf(d.read)} MB/s` : '—'}</Kv>
        <Kv k={t('Test file')}>{last?.size || d.size ? t('{size} in {folder}', { size: bytes(running ? d.size : last.size), folder: running ? (folder || s.folder) : last.folder }) : '—'}</Kv>
      </div>
      <p className="muted small tl-runs">
        {running ? (d.phase === 'read' ? t('Reading the test file back…') : t('Writing the test file…'))
          : last ? <>{t('Tested {when}{disk}', { when: when(last.at), disk: last.disk ? ` · ${last.disk}` : '' })}{last.cached && <><br /><Icon name="info" size={11} /> {t('The read may be from memory: this computer kept the test file cached.')}</>}{earlier.length > 0 && <><br />{t('Earlier: {list}', { list: earlier.map((k) => t('read {r}, write {w} MB/s {when}', { r: nf(k.read), w: nf(k.write), when: when(k.at) })).join(' · ') })}</>}</>
            : t('Not tested yet.')}
      </p>
      {running && <span className={`tl-bar${job.fraction == null ? ' busy' : ''}`}><i style={job.fraction == null ? undefined : { width: `${Math.round(job.fraction * 100)}%` }} /></span>}
      {!running && <Fullness disk={fullness} />}
      {!running && last?.verdict && !nearlyFull(fullness) && <Speed verdict={last.verdict} />}
      {!running && (
        <div className="tl-screen-form">
          <FolderField f={{ id: 'folder', label: 'Folder', placeholder: 'The computer\'s temporary folder', title: s.home }} value={folder} set={setFolder} />
          <Buttons o={size} v={opts.size} set={(x) => setOpts((o) => ({ ...o, size: x }))} />
          {s.error && <p className="small tl-line warn"><Icon name="alert" size={12} /> <span>{s.error}</span></p>}
          {s.asks && <p className="small tl-line muted"><Icon name="info" size={12} /> <span>{t('macOS asks before Bridge AI writes in {folder}: Start Test, and choose Allow.', { folder: s.folder })}</span></p>}
          {s.disk && !s.error && <p className={`small tl-line${s.full ? ' warn' : ' muted'}`}>{s.full ? <><Icon name="alert" size={12} /> <span>{t('{disk} is nearly full ({free} free of {total}), so Disk Speed won\'t write its test file on it.', { disk: s.disk.name || t('This disk'), free: bytes(s.disk.free), total: bytes(s.disk.total) })}</span></> : t('{disk}: {free} free of {total}', { disk: s.disk.name || t('This disk'), free: bytes(s.disk.free), total: bytes(s.disk.total) })}</p>}
        </div>
      )}
    </div>
  )
}

// A disk under 10% free writes slower: an SSD has fewer free blocks to spread its writes over, and
// macOS less room for its swap and updates. Said with Make Room (What's Using Space's
// Recommendations).
export const nearlyFull = (disk) => !!disk?.total && disk.free / disk.total < 0.1
function Fullness({ disk }) {
  if (!nearlyFull(disk)) return null
  return (
    <p className="tl-tip warn" data-tip="full"><Icon name="alert" size={14} />
      <span><b>{t('Under 10% free slows writing')}</b><span className="muted small">{t('{disk} has {free} free of {total}. With more room, it writes faster.', { disk: disk.name || t('This disk'), free: bytes(disk.free), total: bytes(disk.total) })}</span></span>
      <button type="button" className="btn small" onClick={() => openTool('space', [], 'page', { tab: 'recs' })}>{t('Make Room')}</button>
    </p>
  )
}

// ---------- Network Speed: will calls be smooth? ----------
// The verdict and why (server/tools/machine.js callsOf), the jitter, and how quickly the relay answers.
const CALL_WHY = { upload: tx('the upload is under the 3 Mbps a video call sends'), download: tx('the download is under the 3 Mbps a video call takes'), latency: tx('answers take over 100 ms'), jitter: tx('answers come unevenly (jitter over 30 ms)'), busy: tx('it slows down when something else uses the connection') }
function Calls({ d }) {
  const c = d.calls
  return (
    <>
      {c && (
        <p className={`tl-tip${c.level === 'smooth' ? ' good' : ' warn'}`} data-calls={c.level}>
          <Icon name={c.level === 'smooth' ? 'check' : 'alert'} size={14} />
          <span><b>{c.level === 'smooth' ? t('Calls will be smooth') : c.level === 'poor' ? t('Calls will struggle') : t('Calls may stutter')}</b>
            <span className="muted small">{c.level === 'smooth' ? t('Enough upload for video, and quick, steady answers.') : `${c.why.map((w) => t(CALL_WHY[w])).join('; ').replace(/^./, (x) => x.toUpperCase())}.`}</span></span>
        </p>
      )}
      {(d.jitter != null || d.relay) && (
        <div className="tl-kv tl-kv-row">
          {d.jitter != null && <Kv k={t('Jitter')} tone={d.jitter > 30 ? 'warn' : ''}>{`${nf(d.jitter, 1)} ms`}</Kv>}
          {d.relay && <Kv k={t('Your relay answers in')} tone={d.relay.error ? 'warn' : ''}>{d.relay.error ? t('No answer') : `${nf(d.relay.ms)} ms`}</Kv>}
        </div>
      )}
    </>
  )
}

// ---------- What's Using Space ----------
// The kinds, in the bar's order, each its colour (src/styles.css --series-*: checked for colour
// blindness against each other in this order), then the rest of what's used and what's free.
const KINDS = [['developer', 'Developer'], ['documents', 'Documents'], ['pictures', 'Pictures'], ['media', 'Music & Video'], ['archives', 'Archives & Disk Images'], ['apps', 'Apps'], ['other', 'Other Files']]
const REASON = { asks: 'macOS asks first', library: 'apps\' own files', private: 'apps\' private data', photos: 'the Photos library', cloud: 'a cloud drive', keys: 'it holds keys', disk: 'another disk', denied: 'not allowed in', unreadable: 'couldn\'t be read' }
function Space({ s, job, last, running, here, platform, folder, setFolder }) {
  const [at, setAt] = useState([]) // the folders opened, from the one measured
  const d = running ? job.data || {} : null
  const r = last
  useEffect(() => { setAt([]) }, [r?.at])
  const disk = r?.disk || s.disk
  const segs = useMemo(() => {
    if (!disk?.total) return []
    if (!r) return [{ id: 'rest', label: t('Used'), size: disk.used }]
    return [...KINDS.map(([id, label]) => ({ id, label: t(label), size: r.kinds?.[id] || 0 })).filter((x) => x.size > 0), { id: 'rest', label: t('Everything Else'), size: r.rest || 0, sub: t('the system, apps and what wasn\'t measured') }]
  }, [r, disk])
  let node = r?.tree || null
  for (const name of at) node = node?.kids?.find((k) => k.name === name) || node
  const kids = node?.kids || []
  const most = Math.max(1, ...kids.map((k) => k.size), node?.own || 0)
  const reveal = (rel) => r?.root && api(`/agents/${encodeURIComponent(r.root)}/fileop`, { method: 'POST', body: { op: 'reveal', path: [r.path, rel].filter(Boolean).join('/') } }).catch(() => {})
  const skipped = useMemo(() => {
    const by = new Map()
    for (const x of r?.skipped || []) { const l = by.get(x.reason) || []; l.push(x.path); by.set(x.reason, l) }
    return [...by]
  }, [r])
  return (
    <div className="tl-reading tl-space">
      {disk?.total > 0 && (
        <div className="tl-disk-sum">
          <span><b>{bytes(disk.used)}</b> <span className="muted">{t('of {total} used', { total: bytes(disk.total) })}</span></span>
          <span className="muted small">{[disk.name, t('{free} free', { free: bytes(disk.free) })].filter(Boolean).join(' · ')}</span>
        </div>
      )}
      {disk?.total > 0 && (
        <div className="tl-space-bar" role="img" aria-label={t('The disk by kind: {list}', { list: [...segs, { label: t('Free'), size: disk.free }].map((x) => `${x.label} ${bytes(x.size)}`).join(', ') })}>
          {segs.filter((x) => x.size / disk.total > 0.002).map((x) => <i key={x.id} className={`k-${x.id}`} style={{ width: `${(x.size / disk.total) * 100}%` }} title={`${x.label}: ${bytes(x.size)}`} />)}
        </div>
      )}
      {disk?.total > 0 && (
        <ul className="tl-legend" aria-label={t('Kinds')}>
          {segs.map((x) => <li key={x.id} title={x.sub}><i className={`k-${x.id}`} /><span>{x.label}</span><span className="tl-size">{bytes(x.size)}</span></li>)}
          <li><i className="k-free" /><span>{t('Free')}</span><span className="tl-size">{bytes(disk.free)}</span></li>
        </ul>
      )}
      {running && (
        <div className="tl-measuring" role="status">
          <span className={`tl-bar${job.fraction == null ? ' busy' : ''}`}><i style={job.fraction == null ? undefined : { width: `${Math.round(job.fraction * 100)}%` }} /></span>
          <span className="muted small">{t('Measuring {folder}: {files} files, {size} so far', { folder: d.folder || '', files: nf(d.files || 0), size: bytes(d.size || 0) })}{d.at ? ` · ${d.at}` : ''}</span>
        </div>
      )}
      {!running && (
        <div className="tl-screen-form">
          <FolderField f={{ id: 'folder', label: 'Folder', placeholder: 'Your home folder (~)' }} value={folder} set={setFolder} />
          {s.error && <p className="small tl-line warn"><Icon name="alert" size={12} /> <span>{s.error}</span></p>}
          {s.asks && <p className="small tl-line muted"><Icon name="info" size={12} /> <span>{t('macOS asks before Bridge AI reads {folder}: Measure, and choose Allow.', { folder: s.folder })}</span></p>}
        </div>
      )}
      {r && (
        <section className="tl-big" aria-label={t('Biggest folders')}>
          <div className="tl-big-head">
            <span className="tl-label">{t('Biggest folders')}</span>
            <nav className="tl-crumbs" aria-label={t('Where')}>
              <button type="button" className={at.length ? '' : 'on'} onClick={() => setAt([])}>{r.folder}</button>
              {at.map((n, i) => <span key={i}><Icon name="chevron" size={10} /><button type="button" className={i === at.length - 1 ? 'on' : ''} onClick={() => setAt(at.slice(0, i + 1))}>{n}</button></span>)}
            </nav>
            <span className="muted small">{t('Measured {when}', { when: when(r.at) })}</span>
          </div>
          <ul className="tl-folders">
            {kids.map((k) => (
              <li key={k.path} data-folder={k.path}>
                <button type="button" className="tl-folder" disabled={!k.kids?.length} onClick={() => setAt([...at, k.name])} title={k.kids?.length ? t('What\'s in {name}', { name: k.name }) : undefined}>
                  <Icon name={k.pkg ? 'file' : 'folder'} size={14} />
                  <span className="tl-folder-name">{k.name}</span>
                  <span className="tl-folder-size">{bytes(k.size)}</span>
                  <span className="tl-folder-bar" aria-hidden="true"><i style={{ width: `${(k.size / most) * 100}%` }} /></span>
                </button>
                {here && r.root && <button type="button" className="win-btn" onClick={() => reveal(k.path)} aria-label={`${finder(platform)}: ${k.name}`} title={finder(platform)}><Icon name="folder-open" size={14} /></button>}
              </li>
            ))}
            {node?.own > 0 && <li className="tl-folder-own"><span className="tl-folder"><Icon name="file" size={14} /><span className="tl-folder-name muted">{t('Files here')}</span><span className="tl-folder-size">{bytes(node.own)}</span><span className="tl-folder-bar" aria-hidden="true"><i style={{ width: `${(node.own / most) * 100}%` }} /></span></span>{here && r.root && <span className="tl-folder-pad" />}</li>}
            {node?.rest && <li className="tl-folder-own"><span className="tl-folder"><Icon name="folder" size={14} /><span className="tl-folder-name muted">{t('{n} smaller folders', { n: nf(node.rest.n) })}</span><span className="tl-folder-size">{bytes(node.rest.size)}</span><span /></span>{here && r.root && <span className="tl-folder-pad" />}</li>}
            {!kids.length && !node?.own && <li className="muted small tl-empty">{t('Nothing in it takes any room.')}</li>}
          </ul>
          {skipped.length > 0 && (
            <p className="small tl-skipped muted" data-skipped={skipped.length}>
              <Icon name="info" size={11} /> {t('Not measured: {list}.', { list: andThen(skipped.map(([reason, paths]) => `${and(paths.length > 3 ? [...paths.slice(0, 3), t('{n} more', { n: paths.length - 3 })] : paths)} (${t(REASON[reason] || reason)})`)) })} {t('Pick one on the computer to measure it.')}
            </p>
          )}
          {r.partial && <p className="small tl-line warn"><Icon name="alert" size={12} /> <span>{t('It stopped before the end: there were too many files. Pick a folder inside it to measure that.')}</span></p>}
          {!here && <p className="muted small">{t('{action} works on the computer itself.', { action: finder(platform) })}</p>}
        </section>
      )}
    </div>
  )
}

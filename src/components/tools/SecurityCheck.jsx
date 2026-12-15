import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { api, onThisComputer } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { copyText } from '../../copy.js'
import { useScreen, when } from './MachineTool.jsx'
import SecurityLocal from './SecurityLocal.jsx'
import { groupColor, minimize, forget, keepsGoing } from './toolsapi.js'
import { MinimizeButton, MinimizeAct } from './JobTray.jsx'

// Post-Quantum Check, two tabs: A Website, and This Computer (SecurityLocal.jsx: where the computer it
// shows still starts with classical key exchange, and the two fixes). tab: the one to open at.
//
// A Website (server/tools/security.js): type a website, or a mail or SSH
// server, and Check. Each address it has (the site and www, its sign-in, API and payment names, its
// mail servers, SSH) as one row: quantum-safe key exchange or not, its TLS version, STARTTLS for
// mail; TLS 1.0 and 1.1 in a row of their own; what to ask whoever runs it for; the certificates'
// kinds, reported, not counted. As the screens of This Computer do (MachineTool.jsx), it runs on
// the computer, from there or from your phone (which says so), the last few checks are kept there,
// and a run going now shows its rows as they come in, with Stop. Only a person starts it: this
// computer's own app window, or your phone (s.person); a browser tab is told where it works.
// Copy Report: the result as plain text. While a check runs, Minimize (beside Close, and beside
// Stop) puts it in the tray (JobTray.jsx), as a tool's form does; closed while it runs, the same.

const ROLE = { website: tx('Website'), signin: tx('Sign-in'), api: tx('API'), payment: tx('Payment'), mail: tx('Mail'), ssh: tx('SSH'), server: tx('Server') }
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${t('and')} ${l.at(-1)}`)
const hostOf = (r) => (r.port && r.port !== 443 && r.role !== 'mail' && r.role !== 'ssh' ? `${r.host}:${r.port}` : r.host)

// One address's result, in a few words: { text, tone: good | bad | na, why }.
export function verdict(r) {
  if (r.state === 'waiting') return { text: t('Queued'), tone: 'na' }
  if (r.state === 'checking') return { text: t('Checking…'), tone: 'na busy' }
  if (r.state === 'near') return { text: t('On your network: not checked'), tone: 'na', why: r.why }
  if (r.state === 'skipped') return { text: t('Not checked'), tone: 'na', why: r.why }
  if (r.state === 'stopped') return { text: t('Stopped'), tone: 'na' }
  if (r.state !== 'ok') return { text: r.proto === 'ssh' ? t('Not open') : t('No answer'), tone: 'na', why: r.why }
  if (r.starttls === false) return { text: t('No STARTTLS'), tone: 'bad' }
  // (Reached, but the check ran out of handshakes or time before it asked about the hybrids.)
  if (r.pq == null) return { text: t('Not checked'), tone: 'na', why: r.why }
  const parts = [r.pq ? r.group : r.group ? t('{group} only', { group: r.group }) : t('No hybrid'), r.version, r.proto === 'smtp' ? 'STARTTLS' : null].filter(Boolean)
  return { text: parts.join(' · '), tone: r.pq ? 'good' : r.pq === false ? 'bad' : 'na' }
}

// The rows as shown: an address's result beside the others of its kind that say the same, and TLS
// 1.0 and 1.1 in a row of their own.
function rowsOf(rows) {
  const out = []
  for (const r of rows) {
    const v = verdict(r)
    const same = out.find((x) => x.role === r.role && x.v.text === v.text && x.v.tone === v.tone && !v.why && !x.v.why)
    if (same) same.hosts.push(hostOf(r))
    else out.push({ role: r.role, hosts: [hostOf(r)], v, key: `${r.role}:${r.host}:${r.port}` })
  }
  const tlsRows = rows.filter((r) => r.state === 'ok' && r.proto !== 'ssh' && r.starttls !== false)
  const took = tlsRows.filter((r) => r.old?.length)
  if (took.length) {
    const versions = [...new Set(took.flatMap((r) => r.old))]
    out.push({ role: 'old', hosts: took.map(hostOf), v: { text: versions.length > 1 ? t('TLS 1.0 and 1.1 still taken') : t('{version} still taken', { version: versions[0] }), tone: 'bad' }, key: 'old' })
  } else if (tlsRows.length && tlsRows.every((r) => Array.isArray(r.old))) out.push({ role: 'old', hosts: [tlsRows.length === 1 ? hostOf(tlsRows[0]) : t('every address')], v: { text: t('TLS 1.0 and 1.1 refused'), tone: 'good' }, key: 'old' })
  return out
}

// What to ask whoever runs it for (security.js summary's asks), in words.
function askWords(a, rows) {
  const hosts = and(a.hosts)
  if (a.kind === 'pq') return [t('Turn on X25519MLKEM768 for {hosts}', { hosts }), t('Hybrid post-quantum key exchange: without it, what\'s sent could be saved now and read once quantum computers can. OpenSSL 3.5, BoringSSL and most CDNs have it.')]
  if (a.kind === 'ssh') return [t('Offer mlkem768x25519-sha256 on {hosts}', { hosts }), t('OpenSSH 9.9 and later have it (sntrup761x25519-sha512 since 9.0), for SSH\'s key exchange.')]
  if (a.kind === 'starttls') return [t('Offer STARTTLS on {hosts}', { hosts }), t('Without it, mail to them travels unencrypted.')]
  if (a.kind === 'old') return [t('Turn off TLS 1.0 and 1.1 on {hosts}', { hosts }), t('Browsers stopped offering them in 2020, and they\'re weaker than TLS 1.2.')]
  if (a.kind === 'soon') {
    const days = Math.min(...a.hosts.map((h) => rows.find((r) => r.host === h)?.cert?.days ?? 99))
    return [t('Renew the certificate for {hosts}', { hosts }), days < 1 ? t('It runs out today.') : days === 1 ? t('It runs out tomorrow.') : t('It runs out in {n} days.', { n: days })]
  }
  const whys = [...new Set(a.hosts.map((h) => rows.find((r) => r.host === h)?.cert?.why).filter(Boolean))]
  const CERT = { expired: tx('It has expired, so browsers warn before they open it.'), early: tx('It isn\'t valid yet, so browsers warn before they open it.'), self: tx('It\'s signed by itself, so browsers warn before they open it.'), name: tx('It\'s for another name, so browsers warn before they open it.'), chain: tx('This computer couldn\'t trace it to an authority it trusts: its chain may be incomplete.') }
  return [t('Fix the certificate for {hosts}', { hosts }), whys.map((w) => t(CERT[w] || CERT.chain)).join(' ')]
}

// The certificates' kinds, each with the addresses that have it.
function certsOf(rows) {
  const by = new Map()
  for (const r of rows) if (r.cert?.kind) by.set(r.cert.kind, [...(by.get(r.cert.kind) || []), hostOf(r)])
  return [...by]
}

// The result as plain text, for Copy Report.
function report(d, computer) {
  const rows = rowsOf(d.rows || [])
  const lines = [`${t('Post-Quantum Check')}: ${d.port ? `${d.target}:${d.port}` : d.target}`, t('Checked {when} from {computer}', { when: new Date(d.at).toLocaleString(locale()), computer: computer || t('this computer') }), '', d.counted ? t('{safe} of {n} addresses take quantum-safe key exchange.', { safe: d.safe, n: d.counted }) : t('Nothing could be checked.'), '']
  for (const r of rows) lines.push(`${r.role === 'old' ? t('Old TLS') : t(ROLE[r.role] || ROLE.server)}: ${r.hosts.join(', ')}: ${r.v.text}${r.v.why ? ` (${r.v.why})` : ''}`)
  if (d.asks?.length) { lines.push('', t('What to ask for:')); for (const a of d.asks) { const [b, s] = askWords(a, d.rows); lines.push(`- ${b}. ${s}`) } }
  const certs = certsOf(d.rows || [])
  if (certs.length) lines.push('', `${t('Certificates')}: ${certs.map(([k, h]) => `${k} (${h.join(', ')})`).join('; ')}. ${t('Reported, not counted: no public quantum-safe certificates are issued yet.')}`)
  return lines.join('\n')
}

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

export default function SecurityCheck({ tool, door = 'page', tab: at = null, onClose }) {
  const [s, load, loadErr] = useScreen(tool.id)
  const [tab, setTab] = useState(at === 'here' ? 'here' : 'site')
  const [host, setHost] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [pick, setPick] = useState(null) // an earlier check, shown instead of the last
  const inputRef = useRef(null)
  const here = onThisComputer()

  const job = s?.job || null
  const running = job?.state === 'running'
  // Minimized while it checks: in the tray, the screen gone; closed while it checks, the same. Closed
  // after, what it found has been seen.
  const mini = () => { minimize(job, { screen: tool.id, tab: 'site' }); onClose() }
  const close = () => {
    if (running) { mini(); keepsGoing(t(tool.name)); return }
    if (job) forget(job.id)
    onClose()
  }
  useEscape(close)
  const gone = useRef(null)
  gone.current = running ? () => minimize(job, { screen: tool.id, tab: 'site' }) : null
  useEffect(() => () => gone.current?.(), [])
  const kept = s?.kept || []
  const latest = (job?.state === 'done' && job.data) || kept[0] || null
  const last = pick != null && kept[pick] ? kept[pick] : latest
  const failed = job && (job.state === 'failed' || job.state === 'stopped') && (!kept[0] || Date.parse(job.ended || job.at) > Date.parse(kept[0].at)) ? job : null
  // The address last checked, to check again.
  useEffect(() => { if (host == null && s) setHost(latest ? (latest.port ? `${latest.target}:${latest.port}` : latest.target) : '') }, [s]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (s && !latest) inputRef.current?.focus() }, [!!s]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (running) setPick(null) }, [running])
  // Seconds until it may run again (a few a minute), counted down here.
  const [wait, setWait] = useState(0)
  useEffect(() => { setWait(s?.wait || 0) }, [s?.wait])
  useEffect(() => { if (!wait) return undefined; const tm = setTimeout(() => setWait((w) => Math.max(0, w - 1)), 1000); return () => clearTimeout(tm) }, [wait])

  const person = !!s?.person
  const start = async (e) => {
    e?.preventDefault()
    if (busy || running || !person || !String(host || '').trim()) return
    setBusy(true); setErr(null); setPick(null)
    try {
      await api('/tools/run', { method: 'POST', body: { tool: tool.id, opts: { host: host.trim() }, door, wait: 300 } })
      await load()
    } catch (x) { setErr({ why: x.message, fix: x.data?.fix || null }); load() } finally { setBusy(false) }
  }
  const stop = () => job && api(`/tools/jobs/${job.id}/stop`, { method: 'POST' }).then(load, () => load())
  const why = err || (failed && failed.state === 'failed' ? failed.error : null)
  const shown = running ? job.data || { target: String(host || '').trim(), rows: [] } : last
  const rows = useMemo(() => rowsOf(shown?.rows || []), [shown])
  const earlier = kept.map((k, i) => ({ k, i })).filter(({ k }) => k.at !== last?.at).slice(0, 4)

  return createPortal(
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="modal tl-dialog tl-screen pq-screen" role="dialog" aria-label={t(tool.name)} data-tool={tool.id} data-tab={tab} data-state={running ? 'running' : last ? 'done' : 'new'} data-at={running ? undefined : last?.at}>
        <header className="modal-head">
          <span className="tl-head-ico" data-c={tool.color || groupColor(tool.group)}><Icon name={tool.icon} size={16} /></span>
          <h3>{t(tool.name)}</h3>
          {s?.computer && <span className="tl-head-group muted small" title={t('The computer this runs on')}>{s.computer}</span>}
          {running && <MinimizeButton onClick={mini} />}
          <button type="button" className="win-btn" onClick={close} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <div className="seg tl-tabs" role="tablist" aria-label={t(tool.name)}>
          {[['site', t('A Website')], ['here', t('This Computer')]].map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} data-tab={id} onClick={() => setTab(id)}>{label}</button>)}
        </div>
        {tab === 'here' && <SecurityLocal computer={s?.computer || null} />}
        {tab === 'site' && !s && !loadErr && <div className="skeleton-rows"><div /><div /></div>}
        {tab === 'site' && !s && loadErr && <div className="tl-error" role="alert"><b>{loadErr}</b></div>}
        {tab === 'site' && s && (
          <>
            <form className="pq-in" onSubmit={start}>
              <label className="na-dir pq-host">
                <Icon name="globe" size={13} />
                <input ref={inputRef} value={host ?? ''} onChange={(e) => setHost(e.target.value)} placeholder="example.com" aria-label={t('Website, or a mail or SSH server')}
                  spellCheck="false" autoCapitalize="off" autoCorrect="off" autoComplete="off" inputMode="url" enterKeyHint="go" disabled={running} />
              </label>
              {running
                ? <><MinimizeAct onClick={mini} /><button type="button" className="btn small" onClick={stop}>{t('Stop')}</button></>
                : <button type="submit" className="btn small primary" disabled={busy || !person || !!wait || !String(host || '').trim()}>{busy ? t('Starting…') : t('Check')}</button>}
            </form>
            {!person
              ? <p className="small tl-line muted" data-why="person"><Icon name="info" size={12} /> <span>{t('Post-Quantum Check runs in this computer\'s own Bridge AI window, or on your phone.')}</span></p>
              : wait > 0 && !running
                ? <p className="small tl-line muted" data-why="wait"><Icon name="clock" size={12} /> <span>{t('It runs at most {n} times a minute: check again in {s} s.', { n: s.perMinute, s: wait })}</span></p>
                : <p className="small tl-line muted pq-hint"><Icon name="info" size={12} /> <span>{here ? t('A website, or a mail or SSH server: example.com, mail.example.com:587, git.example.com:22.') : t('Checked from {computer}: the addresses are reached from there, not from this phone.', { computer: s.computer || t('your computer') })}</span></p>}
            {why && <div className="tl-error" role="alert"><b>{why.why}</b>{why.fix && <span className="muted small">{why.fix}</span>}</div>}
            {failed?.state === 'stopped' && !err && <p className="muted small tl-done-note" role="status">{t('Stopped before it finished.')}</p>}
            {shown ? <Result d={shown} rows={rows} running={running} /> : !why && (
              <p className="tl-tip pq-empty"><Icon name="shield" size={14} /> <span><b>{t('Is it ready for “harvest now, decrypt later”?')}</b><span className="muted small">{t('Type a website and press Check. Each of its web, sign-in, API, payment, mail and SSH servers is asked for a handshake that offers only post-quantum key exchange.')}</span></span></p>
            )}
            {!running && last && (
              <p className="muted small tl-runs pq-runs">
                {t('Checked {when} from {computer}', { when: when(last.at), computer: s.computer || t('this computer') })}{last.handshakes ? ` · ${last.handshakes === 1 ? t('1 handshake') : t('{n} handshakes', { n: last.handshakes })}` : ''}
                {earlier.length > 0 && <><br />{t('Earlier:')} {earlier.map(({ k, i }, n) => <span key={k.at}>{n > 0 && ' · '}<button type="button" className="link-btn" onClick={() => { setPick(i === 0 ? null : i); setHost(k.port ? `${k.target}:${k.port}` : k.target) }}>{k.port ? `${k.target}:${k.port}` : k.target} {k.counted ? `${k.safe}/${k.counted}` : '—'}</button> <span>{when(k.at)}</span></span>)}</>}
              </p>
            )}
            <footer className="modal-foot">
              <span className="muted small tl-where"><Icon name="info" size={12} /> {t('Only a handshake with each address, as a browser starts one: nothing else is sent, and nothing is logged in to.')}</span>
              {!running && last && <CopyReport text={() => report(last, s.computer)} />}
            </footer>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

function CopyReport({ text }) {
  const [said, setSaid] = useState(null)
  const copy = async () => { const ok = await copyText(text()); setSaid(ok ? 'ok' : 'no'); setTimeout(() => setSaid(null), ok ? 1500 : 4000) }
  return <button type="button" className="btn small" onClick={copy} title={said === 'no' ? t('Couldn\'t copy. Select the text and copy it yourself.') : undefined}><Icon name={said === 'ok' ? 'check' : said === 'no' ? 'alert' : 'copy'} size={12} /> {said === 'ok' ? t('Copied') : said === 'no' ? t('Couldn\'t copy') : t('Copy Report')}</button>
}

// ---------- What it found ----------
function Result({ d, rows, running }) {
  const list = d.rows || []
  const bad = list.filter((r) => r.state === 'ok' && (r.pq === false || r.starttls === false))
  const certs = certsOf(list)
  const unreached = !running && !d.counted
  return (
    <div className="pq-result">
      {!running && (
        <div className="pq-sum" data-safe={d.safe} data-counted={d.counted}>
          <span className="pq-big">{d.counted ? `${d.safe}/${d.counted}` : '—'}</span>
          <span>
            <b>{unreached ? t('Nothing could be checked') : d.counted === 1 ? (d.safe ? t('It takes quantum-safe key exchange') : t('It doesn\'t take quantum-safe key exchange')) : t('addresses take quantum-safe key exchange')}</b>
            <span className="muted small">{unreached ? t('None of its addresses answered: each row says why.')
              : !bad.length ? (d.counted === 1 ? t('What\'s sent to it is safe from being saved now and read later.') : t('What\'s sent to them is safe from being saved now and read later.'))
                : bad.length === 1 ? t('{host} doesn\'t: what\'s sent to it could be saved now and read later.', { host: hostOf(bad[0]) })
                  : t('{hosts} don\'t: what\'s sent to them could be saved now and read later.', { hosts: and(bad.map(hostOf)) })}</span>
          </span>
        </div>
      )}
      {running && (
        <div className="pq-going" role="status">
          <span className={`tl-bar${d?.total ? '' : ' busy'}`}><i style={d?.total ? { width: `${Math.round(((d.done || 0) / d.total) * 100)}%` } : undefined} /></span>
          <span className="muted small">{d?.phase === 'names' || !d?.total ? t('Looking up {host}\'s addresses…', { host: d?.target || '' }) : t('Checking {done} of {n} addresses of {host}…', { done: Math.min(d.total, (d.done || 0) + 1), n: d.total, host: d.target })}</span>
        </div>
      )}
      {rows.length > 0 && (
        <ul className="pq-rows" aria-label={t('Addresses')}>
          {rows.map((r) => (
            <li key={r.key} data-role={r.role} data-tone={r.v.tone}>
              <span className="pq-c"><span className="pq-k">{r.role === 'old' ? t('Old TLS') : t(ROLE[r.role] || ROLE.server)}</span><span className="pq-h" title={r.hosts.join(', ')}>{r.hosts.join(', ')}</span></span>
              <span className={`pq-v ${r.v.tone}`}>{r.v.text}</span>
              {r.v.why && <span className="pq-why muted small">{r.v.why}</span>}
            </li>
          ))}
        </ul>
      )}
      {!running && d.mailNote === 'none' && <p className="muted small tl-line"><Icon name="mail" size={12} /> <span>{t('{host} says it takes no mail.', { host: d.target })}</span></p>}
      {!running && d.mailNote === 'unlisted' && d.whole && <p className="muted small tl-line"><Icon name="mail" size={12} /> <span>{t('{host} lists no mail servers.', { host: d.target.replace(/^www\./, '') })}</span></p>}
      {!running && d.asks?.length > 0 && (
        <section className="pq-asks" aria-label={t('What to ask for')}>
          <span className="tl-label">{t('What to ask whoever runs it for')}</span>
          {d.asks.map((a) => { const [b, sub] = askWords(a, list); return <p key={a.kind} className="tl-tip warn" data-ask={a.kind}><Icon name="alert" size={14} /> <span><b>{b}</b><span className="muted small">{sub}</span></span></p> })}
        </section>
      )}
      {!running && certs.length > 0 && (
        <p className="muted small pq-certs"><Icon name="lock" size={11} /> {t('Certificates: {list}.', { list: certs.map(([k, h]) => (certs.length === 1 ? k : `${k} (${h.join(', ')})`)).join('; ') })} {t('Reported, not counted: no public quantum-safe certificates are issued yet.')}</p>
      )}
    </div>
  )
}

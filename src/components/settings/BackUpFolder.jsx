import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, onThisComputer } from '../../api.js'
import { t } from '../../i18n/index.js'
import { Line, More } from './Advanced.jsx'

// Settings › Back Up & Move › Back Up to a Folder and Restore From a Folder (server/backupfolder.js):
// your meetings, their recordings and your dictations, copied to a folder you pick, every day, every
// week or when you click Back Up Now; and brought back from one, on this computer or another. It
// always says where things stand: the last backup, whether it worked and if not why and what to do,
// the next one, what it holds and what the next one takes against what's free there. It says plainly
// that the folder isn't encrypted. Restoring shows what comes first, and replaces nothing newer here
// unless you tick it.

// A size as people read it: 412 MB, 1.2 GB.
export function sizeOf(n) {
  const u = ['bytes', 'KB', 'MB', 'GB', 'TB']
  let x = Math.max(0, Number(n) || 0)
  let i = 0
  while (x >= 1000 && i < u.length - 1) { x /= 1000; i++ }
  return i === 0 ? `${x} ${t('bytes')}` : `${x < 10 ? x.toFixed(1) : Math.round(x)} ${u[i]}`
}
// today at 10:04, yesterday at 10:04, 1 Dec at 10:04.
function whenOf(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const diff = Math.round((day(d) - day(new Date())) / 864e5)
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return diff === 0 ? t('today at {time}', { time }) : diff === -1 ? t('yesterday at {time}', { time }) : diff === 1 ? t('tomorrow at {time}', { time }) : t('{date} at {time}', { date: d.toLocaleDateString([], { month: 'short', day: 'numeric' }), time })
}
const meetingsN = (n) => (n === 1 ? t('1 meeting') : t('{n} meetings', { n }))
const dictationsN = (n) => (n === 1 ? t('1 dictation') : t('{n} dictations', { n }))
const recordingsN = (n) => (n === 1 ? t('1 recording') : t('{n} recordings', { n }))
const PARTS = () => [
  ['meetings', t('Meetings'), t('notes, summaries, transcripts, pictures and the files sent with them, meeting memory and templates')],
  ['recordings', t('Recordings'), t('the meetings\' audio and screen video, and the dictations\' recordings kept')],
  ['dictations', t('Dictations'), t('what you said, and where it went')],
]
const picker = () => (onThisComputer() ? window.bridgeApp?.pickFolder || null : null)

// Where things stand: running, the last backup (worked, with what's in it, or didn't, with why and
// what to do), and the next one.
function Status({ s }) {
  const r = s.running
  if (r && r.how !== 'restore') {
    const said = r.phase === 'copying' ? t('Backing up: copying {done} of {total} ({bytes} of {of})…', { done: r.done, total: r.total, bytes: sizeOf(r.bytes), of: sizeOf(r.of) })
      : r.phase === 'reading' ? t('Backing up: looking at {done} of {total} files…', { done: r.done, total: r.total })
        : r.phase === 'tidying' ? t('Backing up: taking out older backups…') : t('Backing up: looking at what\'s changed…')
    return <p className="st-note small" role="status" data-state="running"><Icon name="refresh" size={13} /><span>{said}</span></p>
  }
  const l = s.last
  const next = s.next ? (Date.parse(s.next) <= Date.now() + 60e3 ? t('The next one runs soon.') : t('Next: {when}.', { when: whenOf(s.next) })) : s.folder ? t('It runs when you click Back Up Now.') : ''
  if (!l) return <p className="muted small" data-state="never">{s.folder ? `${t('Not backed up yet.')} ${next}` : t('Pick a folder to start.')}</p>
  if (!l.ok) {
    return (
      <div className="st-note bad small" role="alert" data-state="failed">
        <Icon name="alert" size={13} />
        <span>
          {t('The last backup didn\'t work ({when}): {why}', { when: whenOf(l.at), why: l.error })} {l.fix && <b>{l.fix}</b>}
          {s.lastOk && <span className="bkf-sub">{t('The last one that worked was {when}.', { when: whenOf(s.lastOk.at) })} {next}</span>}
        </span>
      </div>
    )
  }
  return (
    <div className="st-note ok small" role="status" data-state="ok">
      <Icon name="check" size={13} />
      <span>
        {l.copiedBytes ? t('Last backed up {when}: {size} in all, {new} of it new.', { when: whenOf(l.at), size: sizeOf(l.bytes), new: sizeOf(l.copiedBytes) }) : t('Last backed up {when}: {size} in all, nothing new since the one before.', { when: whenOf(l.at), size: sizeOf(l.bytes) })}{' '}
        {[l.meetings ? meetingsN(l.meetings) : null, l.dictations ? dictationsN(l.dictations) : null, l.recordings ? recordingsN(l.recordings) : null].filter(Boolean).join(', ')}{l.meetings || l.dictations || l.recordings ? '.' : ''} {next}
        {l.waited?.length > 0 && <span className="bkf-sub">{l.waited.length === 1 ? t('{title} was still recording, so it waits for the next backup.', { title: l.waited[0].title }) : t('{n} meetings were still recording, so they wait for the next backup.', { n: l.waited.length })}</span>}
        {l.problems?.map((p) => <span key={p} className="bkf-sub">{p}</span>)}
      </span>
    </div>
  )
}

export function FolderBackup() {
  const [s, setS] = useState(null)
  const [err, setErr] = useState(null)
  const [typed, setTyped] = useState(null) // the folder as it's being typed
  const [keepTyped, setKeepTyped] = useState(null)
  const [est, setEst] = useState(null)
  const [busy, setBusy] = useState(null)
  const live = useRef(false)
  const load = () => api('/backup-folder').then((x) => { setS(x); live.current = !!x.running }, (e) => setErr(e.message))
  // (Every 2.5 s while it runs, else every 10 s.)
  useEffect(() => { let n = 0; load(); const id = setInterval(() => { if (!document.hidden && (live.current || ++n % 4 === 0)) load() }, 2500); return () => clearInterval(id) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // What the next backup takes, against what's free there: again as the folder, what's in it, or the
  // last backup changes.
  const key = s ? [s.folder, s.present, s.parts.meetings, s.parts.recordings, s.parts.dictations, s.last?.at, !!s.running].join('|') : ''
  useEffect(() => {
    if (!s?.folder || !s.present || s.running) { setEst(null); return }
    let gone = false
    api('/backup-folder/estimate').then((x) => { if (!gone) setEst(x) }, () => { if (!gone) setEst(null) })
    return () => { gone = true }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return err ? <section className="st-sec" data-setting="backup-folder"><h4>{t('Back Up to a Folder')}</h4><p className="error-text small" role="alert">{err}</p></section> : null

  const save = async (body, what = 'save') => {
    setBusy(what)
    setErr(null)
    try { setS(await api('/backup-folder', { method: 'PUT', body })); return true } catch (e) { setErr(e.data?.fix ? `${e.message} ${e.data.fix}` : e.message); return false } finally { setBusy(null) }
  }
  const pick = async (p) => { if (p && p !== s.folder && (await save({ folder: p }, 'folder'))) setTyped(null) }
  const choose = async () => { const p = await picker()?.(s.folder || undefined).catch(() => null); if (p) pick(p) }
  const now = async () => {
    setBusy('run')
    setErr(null)
    try { const r = await api('/backup-folder/run', { method: 'POST', body: {} }); setS((x) => ({ ...x, running: r.running })); live.current = true } catch (e) { setErr(e.message) }
    setBusy(null)
    load()
  }
  const sz = s.sizes || {}
  const partLine = (k) => (k === 'meetings' ? `${meetingsN(sz.meetings?.n || 0)} · ${sizeOf(sz.meetings?.bytes)}` : k === 'dictations' ? `${dictationsN(sz.dictations?.n || 0)} · ${sizeOf(sz.dictations?.bytes)}` : `${recordingsN(sz.recordings?.files || 0)} · ${sizeOf(sz.recordings?.bytes)}`)
  const value = typed ?? s.folder ?? ''
  const ch = picker()
  return (
    <section className="st-sec bk bkf" data-setting="backup-folder">
      <h4>{t('Back Up to a Folder')}</h4>
      <p className="muted small">{t('Your meetings, their recordings and your dictations, copied to a folder you pick: an external drive, iCloud Drive, Dropbox, OneDrive or a folder on your network.')} <More>{t('Each backup copies only what changed since the one before, so a recording is copied once. The last backups are kept, as many as you say, and what none of them needs is taken out. A meeting still recording waits for the next one.')}</More></p>
      <Status s={s} />
      <div className="st-row bkf-where">
        <input className="st-input mono" value={value} placeholder={t('A folder, such as an external drive')} aria-label={t('Back up to')} spellCheck={false}
          onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && typed?.trim()) pick(typed.trim()) }} onBlur={() => { if (typed?.trim() && typed.trim() !== s.folder) pick(typed.trim()) }} />
        {ch && <button type="button" className="btn small" disabled={!!busy} onClick={choose}><Icon name="folder" size={12} /> {t('Choose…')}</button>}
      </div>
      {s.places?.length > 0 && (
        <div className="bkf-places" role="group" aria-label={t('Places to back up to')}>
          {s.places.map((p) => (
            <button key={p.path} type="button" className={`bkf-place ${s.folder === p.path ? 'is-on' : ''}`} disabled={!!busy} onClick={() => pick(p.path)} title={p.path} aria-pressed={s.folder === p.path}>
              <Icon name={p.kind === 'cloud' ? 'cloud' : 'drive'} size={12} /> <span>{p.label}</span>
            </button>
          ))}
        </div>
      )}
      <p className="st-note small" data-encrypted="no"><Icon name="unlock" size={13} /><span>{t('Not encrypted: anyone who can open this folder can read your meetings and dictations and play their recordings. Keep it somewhere only you can open.')}</span></p>
      {s.folder && !s.present && <p className="st-note bad small" role="alert"><Icon name="alert" size={13} /><span>{s.kind === 'drive' ? t('{folder} isn\'t there now: plug in the drive it\'s on (or connect to the network share) before the next backup.', { folder: s.shown }) : s.kind === 'cloud' ? t('{folder} isn\'t there now: check the cloud\'s own app is signed in.', { folder: s.shown }) : t('{folder} isn\'t there now: pick it again, or another folder.', { folder: s.shown })}</span></p>}
      {s.folder && s.present && s.sameDisk && <p className="st-note warn small"><Icon name="alert" size={13} /><span>{t('This folder is on the same disk as Bridge AI, so it won\'t help if this disk fails. An external drive or a cloud\'s folder is safer.')}</span></p>}
      <div className="bkf-parts">
        {PARTS().map(([k, label, sub]) => (
          <label key={k} className="st-check" data-part={k}>
            <input type="checkbox" checked={s.parts[k]} disabled={!!busy} onChange={(e) => save({ parts: { [k]: e.target.checked } })} />
            <span><b>{label}</b> <span className="muted small">{sub} · {partLine(k)}</span></span>
          </label>
        ))}
      </div>
      <Line label={t('How often')} hint={t('Not while a meeting records: after it.')}>
        <select className="st-input" value={s.every} disabled={!!busy} onChange={(e) => save({ every: e.target.value })} aria-label={t('How often')}>
          <option value="off">{t('Only when I click Back Up Now')}</option>
          <option value="day">{t('Every day')}</option>
          <option value="week">{t('Every week')}</option>
        </select>
      </Line>
      <Line label={t('Backups to keep')} hint={t('The newest ones. Older ones are taken out at the next backup.')}>
        <input type="number" className="st-input bkf-keep" min={1} max={s.keepMost} value={keepTyped ?? s.keep} aria-label={t('Backups to keep')}
          onChange={(e) => setKeepTyped(e.target.value)} onBlur={async () => { if (keepTyped != null && Number(keepTyped) !== s.keep) await save({ keep: Number(keepTyped) }); setKeepTyped(null) }} />
      </Line>
      <div className="st-row bkf-now">
        <button type="button" className="btn small primary" disabled={!s.folder || !!s.running || !!busy} onClick={now}><Icon name="archive" size={12} /> {s.running && s.running.how !== 'restore' ? t('Backing Up…') : t('Back Up Now')}</button>
        {est && (
          <span className="muted small" data-estimate="">
            {est.first ? t('The first backup: {total}.', { total: sizeOf(est.total) }) : est.upTo ? t('This backup: {total} in all, up to {new} of it new.', { total: sizeOf(est.total), new: sizeOf(est.upTo) }) : t('This backup: {total} in all, nothing new since the last one.', { total: sizeOf(est.total) })}
            {est.free != null && ` ${t('{free} free there.', { free: sizeOf(est.free) })}`}
            {est.free != null && s.kind === 'cloud' && ` ${t('(That\'s this computer\'s space: the cloud\'s own plan has a limit of its own.)')}`}
          </span>
        )}
      </div>
      {est && !est.fits && <p className="st-note bad small" role="alert" data-space="short"><Icon name="alert" size={13} /><span>{t('That\'s more than the {free} free there.', { free: sizeOf(est.free) })} {est.fix}</span></p>}
      {err && <p className="st-note bad small" role="alert"><Icon name="alert" size={13} /><span>{err}</span></p>}
    </section>
  )
}

// A backup's line in the list: when, how big, what's in it.
const backupLine = (x) => (x.damaged ? t('{name}: damaged', { name: x.name }) : x.newer ? t('{when}: made by a newer Bridge AI', { when: whenOf(x.at) })
  : `${whenOf(x.at)} · ${sizeOf(x.bytes)} · ${[meetingsN(x.meetings), dictationsN(x.dictations), x.recordings ? recordingsN(x.recordings) : null].filter(Boolean).join(', ')}`)

// What a restore would do: each part to tick, what comes, what's kept as it is here (a meeting
// changed here since: ticked, it's replaced, this computer's kept aside), and what it copies.
function RestorePlan({ plan, parts, setParts, replace, setReplace, busy, onRestore, onCancel }) {
  const c = plan.counts
  const box = (k, label, n) => <label className="bk-part" data-part={k}><input type="checkbox" checked={parts[k]} disabled={busy} onChange={(e) => setParts({ ...parts, [k]: e.target.checked })} /> <b>{label}</b>{n ? <span className="muted small"> · {n}</span> : null}</label>
  const newer = plan.meetings.filter((m) => m.state === 'newer-here')
  const lines = [
    c.new ? (c.new === 1 ? t('1 meeting to add') : t('{n} meetings to add', { n: c.new })) : null,
    c.adds ? (c.adds === 1 ? t('1 meeting here gets what it\'s missing') : t('{n} meetings here get what they\'re missing', { n: c.adds })) : null,
    c.older ? (c.older === 1 ? t('1 meeting older here is updated') : t('{n} meetings older here are updated', { n: c.older })) : null,
    c.same ? (c.same === 1 ? t('1 meeting here already has what it has') : t('{n} meetings here already have what it has', { n: c.same })) : null,
    c.recording ? (c.recording === 1 ? t('1 meeting recording here now is left as it is') : t('{n} meetings recording here now are left as they are', { n: c.recording })) : null,
  ].filter(Boolean)
  return (
    <div className="bk-plan" role="region" aria-label={t('What comes back')}>
      <p className="small">{t('From {name}, backed up {when}. Nothing changes here until you restore it.', { name: plan.from.computer || t('a computer'), when: whenOf(plan.from.at) })}</p>
      {box('meetings', t('Meetings'), String(plan.parts.meetings))}
      {box('recordings', t('Recordings'), plan.parts.recordings ? `${plan.parts.recordings}, ${sizeOf(plan.parts.recordingBytes)}` : null)}
      {box('dictations', t('Dictations'), String(plan.parts.dictations))}
      {lines.length > 0 && <ul className="bk-list small" data-plan="meetings">{lines.map((l) => <li key={l}>{l}</li>)}</ul>}
      {parts.dictations && <p className="muted small bk-list" data-plan="dictations">{plan.dictations.add ? t('{n} dictations to add; {here} here already, kept as they are.', { n: plan.dictations.add, here: plan.dictations.here }) : t('Every dictation in it is here already.')}</p>}
      {plan.lists.filter((x) => x.state !== 'same').length > 0 && <p className="muted small bk-list">{t('Meeting memory, the people you merged and your templates: what it has that isn\'t here is added.')}</p>}
      {newer.length > 0 && (
        <div className="bkf-newer" data-plan="newer">
          <p className="small">{newer.length === 1 ? t('1 meeting changed here since this backup. It keeps what it has here, and gets only what it\'s missing, unless you tick it:') : t('{n} meetings changed here since this backup. Each keeps what it has here, and gets only what it\'s missing, unless you tick it:', { n: newer.length })}</p>
          <ul className="bkf-list">
            {newer.map((m) => (
              <li key={m.id} data-meeting={m.id}>
                <label className="small"><input type="checkbox" checked={replace.includes(m.id)} disabled={busy} onChange={(e) => setReplace(e.target.checked ? [...replace, m.id] : replace.filter((x) => x !== m.id))} /> {t('Replace {title} with the backup\'s (this computer\'s is kept aside)', { title: m.title })}</label>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted small">{plan.free == null ? t('It copies {size} here.', { size: sizeOf(plan.bytes) }) : t('It copies {size} here; {free} is free.', { size: sizeOf(plan.bytes), free: sizeOf(plan.free) })}</p>
      <div className="st-row">
        <button type="button" className="btn small primary" disabled={busy || !Object.values(parts).some(Boolean)} onClick={onRestore}><Icon name="upload" size={12} /> {busy ? t('Restoring…') : t('Restore')}</button>
        <button type="button" className="btn small" disabled={busy} onClick={onCancel}>{t('Cancel')}</button>
      </div>
    </div>
  )
}

export function FolderRestore({ onComputer, folder = null, shown = null }) {
  const [from, setFrom] = useState('')
  const [found, setFound] = useState(null)
  const [pickd, setPickd] = useState(null) // { dir, name }
  const [parts, setParts] = useState({ meetings: true, recordings: true, dictations: true })
  const [replace, setReplace] = useState([])
  const [plan, setPlan] = useState(null)
  const [done, setDone] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  // (The plan again as what's ticked changes.)
  useEffect(() => {
    if (!pickd) { setPlan(null); return }
    let gone = false
    api('/backup-folder/plan', { method: 'POST', body: { ...pickd, parts, replace } }).then((p) => { if (!gone) setPlan(p) }, (e) => { if (!gone) { setPlan(null); setErr(e.message) } })
    return () => { gone = true }
  }, [pickd?.dir, pickd?.name, parts.meetings, parts.recordings, parts.dictations, replace.join()]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!onComputer) {
    return (
      <section className="st-sec bk bkf" data-setting="backup-folder-restore">
        <h4>{t('Restore From a Folder')}</h4>
        <p className="muted small">{t('Restore from a folder on the computer itself.')}</p>
      </section>
    )
  }
  const look = async (p = from) => {
    setBusy('look')
    setErr(null)
    setFound(null)
    setPickd(null)
    setDone(null)
    try {
      const r = await api('/backup-folder/look', { method: 'POST', body: { folder: p.trim() } })
      setFound(r)
      // (The newest of the only computer there, picked.)
      const one = r.backups.length === 1 ? r.backups[0] : null
      const first = one?.list.find((x) => !x.damaged && !x.newer)
      if (first) setPickd({ dir: one.dir, name: first.name })
    } catch (e) { setErr(e.message) }
    setBusy(null)
  }
  const ch = picker()
  const choose = async () => { const p = await ch?.(from || folder || undefined).catch(() => null); if (p) { setFrom(p); look(p) } }
  const restore = async () => {
    setBusy('restore')
    setErr(null)
    try {
      const r = await api('/backup-folder/restore', { method: 'POST', body: { ...pickd, parts, replace } })
      setDone(r)
      setPlan(null)
      setPickd(null)
      setFound(null)
      setReplace([])
    } catch (e) { setErr(e.data?.fix ? `${e.message} ${e.data.fix}` : e.message) }
    setBusy(null)
  }
  return (
    <section className="st-sec bk bkf" data-setting="backup-folder-restore">
      <h4>{t('Restore From a Folder')}</h4>
      <p className="muted small">{t('From a folder you backed up to, on this computer or another: pick a backup and what to bring back. Nothing newer here is replaced unless you tick it.')}</p>
      <div className="st-row bkf-where">
        <input className="st-input mono" value={from} placeholder={t('The folder you backed up to')} aria-label={t('Restore from')} spellCheck={false} onChange={(e) => setFrom(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && from.trim()) look() }} />
        {ch && <button type="button" className="btn small" disabled={!!busy} onClick={choose}><Icon name="folder" size={12} /> {t('Choose…')}</button>}
        <button type="button" className="btn small primary" disabled={!!busy || !from.trim()} onClick={() => look()}><Icon name="search" size={12} /> {busy === 'look' ? t('Looking…') : t('Look')}</button>
      </div>
      {folder && !from && !found && <button type="button" className="link-btn small bkf-use" onClick={() => { setFrom(folder); look(folder) }}>{t('Look in {folder}', { folder: shown || folder })}</button>}
      {found && (
        <div className="bkf-found" role="region" aria-label={t('Backups found')}>
          {found.backups.map((b) => (
            <div key={b.dir} className="bkf-computer" data-computer={b.computer}>
              <b className="small">{b.mine ? t('{name} (this computer)', { name: b.computer }) : b.computer}</b>
              {!b.list.length ? <p className="muted small">{t('No backups in it yet.')}</p> : (
                <ul className="bkf-list">
                  {b.list.map((x) => (
                    <li key={x.name} data-backup={x.name}>
                      <label className="small"><input type="radio" name="bkf-backup" checked={pickd?.dir === b.dir && pickd?.name === x.name} disabled={!!busy || x.damaged || x.newer} onChange={() => { setDone(null); setReplace([]); setPickd({ dir: b.dir, name: x.name }) }} /> {backupLine(x)}</label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      )}
      {plan && pickd && <RestorePlan plan={plan} parts={parts} setParts={setParts} replace={replace} setReplace={setReplace} busy={busy === 'restore'} onRestore={restore} onCancel={() => { setPickd(null); setFound(null) }} />}
      {done && (
        <div className="bk-plan" role="status" data-restored="">
          <p className="small"><Icon name="check" size={13} /> {done.files || done.dictations ? t('Restored: {list}.', { list: [done.meetings.length ? meetingsN(done.meetings.length) : null, done.dictations ? dictationsN(done.dictations) : null, done.recordings ? recordingsN(done.recordings) : null].filter(Boolean).join(', ') || t('{n} files', { n: done.files }) }) : t('Nothing needed restoring: this computer has it all.')}</p>
          {done.kept?.length > 0 && <p className="muted small">{t('Kept as they are here, with only what they were missing added: {titles}.', { titles: done.kept.map((m) => m.title).join(', ') })}</p>}
          {done.left?.length > 0 && <p className="muted small">{t('Left as they are, recording here now: {titles}.', { titles: done.left.map((m) => m.title).join(', ') })}</p>}
          {done.keptIn && <p className="muted small">{t('What was replaced is kept in {folder}.', { folder: done.keptIn })}</p>}
          {done.problems?.map((p) => <p key={p} className="st-note bad small"><Icon name="alert" size={13} /><span>{p}</span></p>)}
        </div>
      )}
      {err && <p className="st-note bad small" role="alert"><Icon name="alert" size={13} /><span>{err}</span></p>}
    </section>
  )
}

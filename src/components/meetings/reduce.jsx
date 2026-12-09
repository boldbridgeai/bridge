import { useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, onThisComputer, usePoll, refetch } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { size } from './video.jsx'

// Reduce Size (server/meetshrink.js): a meeting's video of the screen made again smaller, in its
// place, on the computer that keeps it: from its Video view (ReducePanel, under the video), from the
// meeting's details (ReduceChip, beside how much room its video takes), and every video above a size
// from Settings › Meetings & Voice (ReduceAll). Each says how big it is now and about how big it would
// be, shows how it's going with Cancel, and then how it went. The work is the computer's, so a phone
// paired with it starts one there too; a browser tab, a program or an agent can't (the server says
// where it works: canStart).
const NAMES = { small: tx('Small'), medium: tx('Medium') }
const LIVE = ['waiting', 'reducing', 'checking']
export const liveJob = (j) => !!j && LIVE.includes(j.state)
const pct = (p) => `${Math.round((p || 0) * 100)}%`
const reduceErr = (e) => e?.message || t("Couldn't start it")

// How it stands on the computer: what makes it there (encoder, or why nothing does), the ones asked
// for (jobs), whether this window or phone may start one (canStart) and the computer's name; to:
// every meeting's videos above that size too (all). Looked at each second while one is under way.
// (Started or stopped here: every view of it looks again now, the meeting's details too.)
export function useReduce(to = null) {
  const [quick, setQuick] = useState(false)
  const { data, refresh } = usePoll(`/meeting-videos/reduce${to ? `?to=${to}` : ''}`, quick ? 1000 : 15000)
  const busy = (data?.jobs || []).some(liveJob)
  useEffect(() => { setQuick(busy) }, [busy])
  return { data, refresh: () => { refresh(); refetch('/meeting-videos/reduce') }, busy, go: () => setQuick(true) }
}
export const jobFor = (data, id, vid) => (data?.jobs || []).find((j) => j.id === String(id) && j.vid === String(vid)) || null

// Where it can't be started from here, why (the server's own words for the rest, as it refuses).
const whyNot = (data) => (data?.canStart === false ? t("Reduce size works in Bridge AI's own window on {computer}, or on a phone paired with it.", { computer: data.computer || t('your computer') }) : data && !data.encoder ? data.why : null)
const howWords = (data) => (data?.encoder === 'avconvert'
  ? t("It's made again on {computer} with macOS's own converter, then checked before it takes this one's place. If anything goes wrong, this one stays as it is.", { computer: onThisComputer() ? t('this computer') : data.computer || t('your computer') })
  : t("It's made again on {computer} with ffmpeg, then checked before it takes this one's place. If anything goes wrong, this one stays as it is.", { computer: onThisComputer() ? t('this computer') : data?.computer || t('your computer') }))
const stateWords = (j) => (j.state === 'waiting' ? t('Waiting: another video is being made smaller first.')
  : j.state === 'checking' ? t('Checking the smaller video before it takes this one\'s place…')
    : t('Making it smaller… {n}', { n: pct(j.progress) }))

// A bar for how far it's got.
const Bar = ({ p, label }) => <span className="mt-reduce-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((p || 0) * 100)} aria-label={label}><i style={{ width: pct(p) }} /></span>

// Under the video in its Video view: how big it is now and about how big at each size smaller (Small
// first), Reduce size, then how it's going (Cancel), and how it went. onDone: it's in place (the
// meeting looks again); onEnded: it ended otherwise (failed, or Cancel), said here; onClose: closed.
export function ReducePanel({ id, v, reduce, onDone, onEnded, onClose, onMsg }) {
  const { data, refresh, go: quicker } = reduce
  const sizes = Object.keys(v.smaller || {})
  const [to, setTo] = useState(sizes[0] || 'small')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState(null) // why it didn't start, or how it ended here
  const job = jobFor(data, id, v.id)
  const live = liveJob(job)
  // Opened under the video: brought into sight (a tall video leaves it below the fold).
  const box = useRef(null)
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest' }) }, [])
  // How it ended, once, while this is open: in place (the meeting looks again), or why not.
  const seen = useRef(live ? job.at : null)
  useEffect(() => {
    if (live) { seen.current = job.at; return }
    if (!job || seen.current !== job.at) return
    seen.current = null
    if (job.state === 'done') { onMsg?.({ text: t('Reduced from {from} to {to}.', { from: size(job.from), to: size(job.bytes) }) }); onDone?.() } else { setSaid(job.why || t('Stopped. The video is as it was.')); onEnded?.() }
  }, [live, job?.state]) // eslint-disable-line react-hooks/exhaustive-deps
  const start = async () => {
    setBusy(true)
    setSaid(null)
    try { const j = await api(`/meetings/${encodeURIComponent(id)}/videos/${encodeURIComponent(v.id)}/reduce`, { method: 'POST', body: { to } }); seen.current = j.at; quicker(); refresh() } catch (e) { setSaid(reduceErr(e)) } finally { setBusy(false) }
  }
  const cancel = () => api('/meeting-videos/reduce/cancel', { method: 'POST', body: { id, vid: v.id } }).then(refresh, (e) => setSaid(reduceErr(e)))
  if (live) {
    return (
      <div ref={box} className="mt-reduce" role="group" aria-label={t('Reduce size')} data-state={job.state}>
        <div className="mt-reduce-line"><Icon name="shrink" size={13} /> <span className="mt-reduce-now">{stateWords(job)}</span></div>
        <Bar p={job.state === 'waiting' ? 0 : job.progress} label={t('Making it smaller')} />
        <div className="mt-reduce-acts">
          <span className="muted small">{t('{from} now, to {size}', { from: size(job.from), size: t(NAMES[job.to] || NAMES.small) })}{onThisComputer() ? '' : ` · ${t('on {computer}', { computer: data?.computer || t('your computer') })}`}</span>
          <span className="mt-grow" />
          <button type="button" className="btn small" onClick={cancel}>{t('Cancel')}</button>
        </div>
      </div>
    )
  }
  const no = whyNot(data)
  const k = v.smaller?.[to] ? to : sizes[0]
  return (
    <div ref={box} className="mt-reduce" role="group" aria-label={t('Reduce size')}>
      {k
        ? <p className="mt-reduce-line"><Icon name="shrink" size={13} /> <span>{t('{now} now. At {size}, about {after}.', { now: size(v.bytes), size: t(NAMES[k]), after: size(v.smaller[k]) })}</span></p>
        : <p className="mt-reduce-line muted">{t("It's already about as small as Small makes it.")}</p>}
      {sizes.length > 1 && (
        <div className="seg mt-reduce-sizes" role="radiogroup" aria-label={t('Size')}>
          {sizes.map((x) => <button key={x} type="button" role="radio" aria-checked={x === k} className={x === k ? 'on' : ''} onClick={() => setTo(x)}>{t(NAMES[x])} · {t('about {size}', { size: size(v.smaller[x]) })}</button>)}
        </div>
      )}
      {data && !no && <p className="muted small">{howWords(data)}</p>}
      {no && <p className="mt-reduce-why small" data-why={data?.canStart === false ? 'person' : 'encoder'} role="status"><Icon name="alert" size={12} /> <span>{no}</span></p>}
      {said && <p className="mt-reduce-why small" role="status"><Icon name="alert" size={12} /> <span>{said}</span></p>}
      <div className="mt-reduce-acts">
        <span className="mt-grow" />
        <button type="button" className="btn small" onClick={onClose}>{t('Cancel')}</button>
        <button type="button" className="btn small primary" onClick={start} disabled={busy || !k || !data || !!no}><Icon name="shrink" size={12} /> {t('Reduce size')}</button>
      </div>
    </div>
  )
}

// Beside how much room a meeting's video takes, in its details: Reduce size, with about how big it
// would be, where one would come out smaller (a click opens it in the Video view), or how one is going.
export function ReduceChip({ id, videos = [], onOpen }) {
  const { data } = useReduce()
  const job = (data?.jobs || []).find((j) => j.id === String(id) && liveJob(j))
  const v = videos.find((x) => x.smaller)
  if (job) return <button type="button" className="path-chip mt-video-reduce on" onClick={onOpen} title={stateWords(job)}><Icon name="shrink" size={10} /> <span>{job.state === 'waiting' ? t('Waiting to reduce') : t('Reducing · {n}', { n: pct(job.progress) })}</span></button>
  if (!v) return null
  const k = Object.keys(v.smaller)[0]
  return <button type="button" className="path-chip mt-video-reduce" onClick={onOpen} title={t('About {after} at {size} instead of {now}. Click to make it smaller.', { after: size(v.smaller[k]), size: t(NAMES[k]), now: size(v.bytes) })}><Icon name="shrink" size={10} /> <span>{t('Reduce size')} · {t('about {size}', { size: size(v.smaller[k]) })}</span></button>
}

// Settings › Meetings & Voice: every meeting's video of the screen kept on the computer, and those
// bigger than a size (Small unless picked) made smaller, one after another: about how much room that
// gives back, asked first, how it's going (Cancel), then how it went.
export function ReduceAll() {
  const [to, setTo] = useState('small')
  const reduce = useReduce(to)
  const { data, refresh, busy, go: quicker } = reduce
  const [asking, setAsking] = useState(false)
  const [since, setSince] = useState(null) // when Reduce all was pressed here
  const [said, setSaid] = useState(null)
  const all = data?.all
  if (!all) return null
  const jobs = data.jobs || []
  // The ones of this go: since Reduce all was pressed here, or (opened again meanwhile) since the
  // first one still waiting or being made.
  const from = since ?? (jobs.some(liveJob) ? Math.min(...jobs.filter(liveJob).map((j) => Date.parse(j.at))) : null)
  const batch = from == null ? [] : jobs.filter((j) => Date.parse(j.at) >= from - 1000)
  const now = batch.find((j) => j.state === 'reducing' || j.state === 'checking')
  const ended = batch.filter((j) => !liveJob(j))
  const done = ended.filter((j) => j.state === 'done')
  const failed = ended.filter((j) => j.state === 'failed')
  const no = whyNot(data)
  const where = onThisComputer() ? t('this computer') : data.computer || t('your computer')
  const start = async () => {
    setSaid(null)
    const at = Date.now()
    try { await api('/meeting-videos/reduce', { method: 'POST', body: { to } }); setSince(at); setAsking(false); quicker(); refresh() } catch (e) { setSaid(reduceErr(e)); setAsking(false) }
  }
  const cancel = () => api('/meeting-videos/reduce/cancel', { method: 'POST', body: { all: true } }).then(refresh, (e) => setSaid(reduceErr(e)))
  return (
    <div className="mt-reduce-all" data-setting="reduce-videos">
      <b>{t('Reduce all videos')}</b>
      <p className="muted small">
        {!all.count ? t('No videos of the screen are kept on {computer}.', { computer: where })
          : `${all.count === 1 ? t('1 video of the screen takes {size} on {computer}.', { size: size(all.bytes), computer: where }) : t('{n} videos of the screen take {size} on {computer}.', { n: all.count, size: size(all.bytes), computer: where })} ${all.over === 0 ? t('None is bigger than {size} makes it.', { size: t(NAMES[all.to]) }) : all.over === 1 ? t('1 is bigger than {size} makes it: about {after} instead of {now}.', { size: t(NAMES[all.to]), after: size(all.about), now: size(all.from) }) : t('{n} are bigger than {size} makes them: about {after} instead of {now}.', { n: all.over, size: t(NAMES[all.to]), after: size(all.about), now: size(all.from) })}`}
      </p>
      {busy && batch.length > 0 ? (
        <div className="mt-reduce" role="group" aria-label={t('Reduce all videos')} data-state="reducing">
          <div className="mt-reduce-line"><Icon name="shrink" size={13} /> <span className="mt-reduce-now">{now ? t('Making videos smaller: {n} of {total}, {title}, {p}', { n: ended.length + 1, total: batch.length, title: now.title || t('a meeting'), p: now.state === 'checking' ? t('checking') : pct(now.progress) }) : t('Making videos smaller: {n} of {total}', { n: ended.length, total: batch.length })}</span></div>
          <Bar p={(ended.length + (now?.progress || 0)) / Math.max(1, batch.length)} label={t('Making videos smaller')} />
          <div className="mt-reduce-acts"><span className="mt-grow" /><button type="button" className="btn small" onClick={cancel}>{t('Cancel')}</button></div>
        </div>
      ) : asking ? (
        <div className="mt-reduce mt-reduce-ask" role="group" aria-label={t('Reduce all videos')}>
          <p className="mt-reduce-line"><span>{all.over === 1 ? t('Make 1 video smaller, at {size}? About {after} instead of {now}.', { size: t(NAMES[all.to]), after: size(all.about), now: size(all.from) }) : t('Make {n} videos smaller, at {size}? About {after} instead of {now}.', { n: all.over, size: t(NAMES[all.to]), after: size(all.about), now: size(all.from) })}</span></p>
          <p className="muted small">{t('One at a time on {computer}, each checked before it takes its original\'s place. One that can\'t be made smaller stays as it is.', { computer: where })}</p>
          <div className="mt-reduce-acts">
            <span className="mt-grow" />
            <button type="button" className="btn small" onClick={() => setAsking(false)}>{t('Cancel')}</button>
            <button type="button" className="btn small primary" onClick={start}><Icon name="shrink" size={12} /> {all.over === 1 ? t('Reduce 1 video') : t('Reduce {n} videos', { n: all.over })}</button>
          </div>
        </div>
      ) : all.count > 0 && (
        <div className="st-row">
          <span className="small muted">{t('Bigger than')}</span>
          <select className="st-input mt-reduce-to" value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('Make them smaller at')}>
            {Object.keys(NAMES).map((k) => <option key={k} value={k}>{t(NAMES[k])}</option>)}
          </select>
          <button type="button" className="btn small" disabled={!all.over || !!no} onClick={() => { setSaid(null); setAsking(true) }}><Icon name="shrink" size={12} /> {t('Reduce all videos…')}</button>
        </div>
      )}
      {!busy && done.length + failed.length > 0 && (
        <p className="small mt-reduce-done" role="status">
          {done.length > 0 && (done.length === 1 ? t('Reduced 1 video from {from} to {to}.', { from: size(done[0].from), to: size(done[0].bytes) }) : t('Reduced {n} videos from {from} to {to}.', { n: done.length, from: size(done.reduce((n, j) => n + j.from, 0)), to: size(done.reduce((n, j) => n + j.bytes, 0)) }))}
          {failed.length > 0 && ` ${failed.length === 1 ? t("1 couldn't be made smaller and is as it was: {why}", { why: failed[0].why }) : t("{n} couldn't be made smaller and are as they were. The first: {why}", { n: failed.length, why: failed[0].why })}`}
        </p>
      )}
      {all.over > 0 && no && <p className="mt-reduce-why small" data-why={data?.canStart === false ? 'person' : 'encoder'} role="status"><Icon name="alert" size={12} /> <span>{no}</span></p>}
      {said && <p className="mt-reduce-why small" role="status"><Icon name="alert" size={12} /> <span>{said}</span></p>}
    </div>
  )
}

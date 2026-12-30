import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Icon, { StatusDot, Gi } from '../Icon.jsx'
import { copyText } from '../../copy.js'
import Lightbox from '../Lightbox.jsx'
import { Menu } from '../Rail.jsx'
import { api, usePoll, onThisComputer, refetch } from '../../api.js'
import { openSettings } from '../SignIn.jsx'
import { t, tx, locale, tn } from '../../i18n/index.js'
import { usePersisted, Handle, PaneHeader, NextStep, useMedia, store } from '../layout.jsx'
import { useMeetings, clock, length, ScreenButton, ScreenWhy, SectionButton, openMeeting, takeAt, useBars, useElapsed, strainWords, Tick } from './recording.jsx'
import { openToKeep } from '../memory/open.js'
import { byDay, day, timeOf, useSelection, BulkBar } from './bulk.jsx'
import { useMeetingMenu, foldersOf, ConfirmDelete, FolderPick, FolderRename, chiefSaid, useKeepDays } from './actions.jsx'
import { didArchive, didMerge, didPart, takeOut as takenOut } from './undoing.js'
import RecentlyDeleted, { MEETING_KINDS } from '../trash/RecentlyDeleted.jsx'
import { openDeleted, peekDeleted, takeDeleted } from '../trash/kept.js'
import { exportAndSay, saveTranscript, freshen } from './exporting.js'
import ShareMeeting from './share.jsx'
import ExportDialog from './exportall.jsx'
import { canShareOut } from '../../share/out.js'
import { useMeeting } from './meetingpoll.js'
import { useNotes, edit as typeNotes, forget as forgetNotes } from './notesaver.js'
import { AskPanel, NeedsModel, useAgentsHere, agentsWay, askedAlready, md } from './ask.jsx'
import { FixWord, TranscribeAgain, useChatModels, NOTE_LANGS, Dialog, openMemory } from './tools.jsx'
import { Menu as AtMenu } from '../FileExtras.jsx'
import { FilesPane, linkFiles } from './context.jsx'
import FileMapRelated from '../FileMapRelated.jsx'
import { AssistPane, setAssist } from './assist.jsx'
import { BoardPane, BoardLink, setBoard } from './board.jsx'
import { openBoard, whiteboards as studioHere } from '../whiteboard/links.js'
import AiAssist from '../AiAssist.jsx'
import PermissionFix from '../PermissionFix.jsx'
import { useScreenAccess, useAllowCall, allowSteps } from './allowcall.jsx'
import { MicFix } from '../Composer.jsx'
import { sendPicture, pictureUrl } from './screen.js'
import { canRecordScreen } from './videorec.js'
import { VideoChoice, VideoChip, VideoAllow, size as sizeWords } from './video.jsx'
import { choiceName, captureWords } from './choice.jsx'
import { VideoPane, VideoNotes } from './player.jsx'
import { ReduceChip } from './reduce.jsx'
import { useCropping, CropButton } from './cropping.jsx'
import { unpictured, unpicturedNote } from '../../../shared/unpictured.js'
import './meetings.css'
import SpeechSetup, { MeetingsSetup } from './SpeechSetup.jsx'
import { FilesPanel } from './TranscribeFiles.jsx'
import { pick as pickToTranscribe, canPickFolder } from './transcribefiles.js'
import { useScreenActions } from '../../screenActions.js'
import { ActionItems, HandOn, SinceLastTime } from './work.jsx'
import { MergePick, MergeHint, Merged } from './merge.jsx'
import { useFeature } from '../../trials.js'
import { InsightsView } from './insights.jsx'
import { PeopleView } from './people.jsx'
import Memory, { useElsewhere } from '../memory/Memory.jsx'
import { setMemoryAll, peekPerson, takePerson } from '../memory/open.js'
import { useHanded } from '../../handed.js'
import { ANY as ANY_DICTATION } from '../dictations/shared.jsx'
import { Dictations } from '../../lazy.jsx'
import { sayPlace } from '../../backForward.js'
import { where } from '../settings/search.js'
import { TemplatePick, FilledNotes, FilledState, HistoryDialog, useTemplates, templateName } from './mynotes.jsx'
import { FollowUp } from './followup.jsx'
import { EarlyNotes } from './early.jsx'
import { TodosView } from './todos.jsx'
import { TagChips, TagFilter, askTag, peekTag, takeTag } from './tags.jsx'
import { GranolaPanel, useGranolaOpen, openGranola, ImportedFrom } from './granola.jsx'
import { SmartView, SmartMany } from './smart.jsx'
import ObsidianOffer from './obsidianoffer.jsx'
import { diskLowWords, diskStopWords, sleptWords, napsWords, awakeWords } from './safe.js'
import ReportThis, { Failure } from '../ReportThis.jsx'
import ModelSelect from '../picker/ModelSelect.jsx'
import { undoable } from '../../undoable.js'

// The meeting pages: the list of meetings, and one meeting with your notes beside its transcript, the
// summary, questions about it, and its action items for the Chief of Staff. The recording itself is
// kept by recording.jsx, so it goes on while you look at anything else.

// Notes being written by a model on this computer: which part it's on, and about how long is left
// when that can be told (server/meetings.js progress).
function writingText(p) {
  if (!p) return t('Writing the summary…')
  const step = p.of > 1 ? t('Writing the summary on this computer, part {step} of {of}…', { step: p.step, of: p.of }) : t('Writing the summary on this computer…')
  if (!p.eta) return step
  return `${step} ${p.eta < 90 ? t('About a minute left.') : t('About {n} minutes left.', { n: Math.round(p.eta / 60) })}`
}

function Meter({ level = 0, label, lit = null }) {
  const bars = 5
  const on = lit ?? Math.min(bars, Math.round(Math.sqrt(level) * bars * 1.4))
  return (
    <span className="mt-meter" title={label} aria-label={t('{label} level', { label })}>
      {Array.from({ length: bars }, (_, i) => <i key={i} className={i < on ? 'on' : ''} />)}
      <small>{label}</small>
    </span>
  )
}

const span = (ms) => (ms < 90_000 ? t('{n} seconds', { n: Math.max(1, Math.round(ms / 1000)) }) : t('{n} minutes', { n: Math.round(ms / 60_000) }))

// Names for who's talking on a call, with nothing for you to do: Screen Recording lets Bridge AI
// look at the call's window as people talk and read the names it shows. Asked for here, the first
// time a call records with that turned on (Settings › Meetings & Voice › Screen: off unless turned
// on), saying why; Allow shows macOS's own window, then where to turn it on, and
// once that's open, that macOS applies it when Bridge AI restarts, with Restart, and Reset and ask
// again if it's still off after (allowcall.jsx). Not now hides it on this device.
const ASKED_SCREEN = 'cc-asked-screen'
function AskScreen() {
  const { data, refresh, here } = useScreenAccess()
  const [gone, setGone] = useState(() => { try { return localStorage.getItem(ASKED_SCREEN) === '1' } catch { return false } })
  const [asked, setAsked] = useState(false)
  const [err, setErr] = useState(null) // macOS couldn't be asked, and why
  const a = useAllowCall('screen', { recording: true, started: data?.started, onAsked: refresh })
  // (Only with the call's window watched by itself, turned on in Settings: data.watch.)
  if (!here || gone || data?.allowed !== false || !data?.watch) return null
  const allow = async () => { setErr(null); try { await api('/calls/screen', { method: 'POST' }); setAsked(true) } catch (e) { setErr(t("Couldn't ask macOS: {error}", { error: e.message })) } refresh() }
  const later = () => { setGone(true); try { localStorage.setItem(ASKED_SCREEN, '1') } catch { /* asks again next time */ } }
  const steps = asked || a.stage !== 'off'
  const s = allowSteps('screen', a)
  return (
    <p className="mt-ask-screen small" role="status">
      <Icon name="users" size={12} /> <span><b>{t("Names for who's talking.")}</b> {steps
        ? t('Turn on Bridge AI under System Settings › Privacy & Security › Screen & System Audio Recording, in Screen Recording.')
        : t('Screen Recording puts the names your call shows on the transcript. Only the words are kept, never the picture.')}{steps && s.say}{err && <span className="error-text"> {err}</span>}</span>
      {steps ? s.acts : <button type="button" className="btn small" onClick={allow}>{t('Allow')}</button>}
      {!a.sure && <button type="button" className="ghost-btn" onClick={later}>{t('Not now')}</button>}
    </p>
  )
}
// A call that's silent while it records: what to turn on (the second list on System Settings' page,
// which the top one doesn't cover), then Restart and Reset as for the screen (allowcall.jsx). Unless
// macOS lets Bridge AI hear it (access, the server's): then the silence is the call's own.
function QuietCall({ access }) {
  const { data } = useScreenAccess()
  const a = useAllowCall('sound', { recording: true, started: data?.started, access })
  const s = allowSteps('sound', a, { link: true })
  if (access === 'allowed') return <p className="mt-hint-call mt-quiet-call muted small" role="status">{t('No sound from the call.')} {t('macOS lets Bridge AI hear it, so nothing has played yet. If people are talking, check the call\'s sound plays on this Mac.')}</p>
  return (
    <p className="mt-hint-call mt-quiet-call muted small" role="status">
      {t('No sound from the call yet. If one is playing and this stays quiet, turn on Bridge AI in System Audio Recording Only: the second list under System Settings › Privacy & Security › Screen & System Audio Recording. Bridge AI on in Screen Recording, the list above it, doesn\'t cover the sound.')}{s.say} {s.acts}
    </p>
  )
}

// Your mic's meter, drawn again only when its bars change (recording.jsx useBars); and the
// recording's time, each second: each on its own, so the meeting's page isn't drawn again for them.
function MicMeter({ label }) { return <Meter lit={useBars('you')} label={label} /> }
function RecTime({ rec }) { return <b className="mt-rectime"><Tick text={clock(useElapsed(rec))} /></b> }

// A sleep while it records, said while it's asleep and for 20 minutes after it woke.
const sleptNow = (n) => (n && (!n.to || Date.now() - Date.parse(n.to) < 20 * 60e3) ? n : null)

// The controls while this meeting records. The call's level comes from the server (data.levels).
// AI Assist's Suggest what to ask is in the meeting's header, with the rest of what AI Assist does.
function RecordingBar({ id, data }) {
  const m = useMeetings()
  // A phone stops the mic of an app that isn't in front, or once its screen locks.
  const phone = useMedia('(pointer: coarse)') || !!window.bridgeNative || !!window.bridgeAndroid
  if (m?.rec?.id !== id) return null
  const r = m.rec
  const call = data?.call === 'on' ? 'on' : r.call
  // The computer's last sleep while it records, said for a while after it woke (sleptNow).
  const slept = sleptNow(data?.slept)
  return (
    <div className={`mt-recbar${r.paused ? ' paused' : ''}`} role="group" aria-label={t('Recording')}>
      <span className="rec-dot" aria-hidden="true" />
      <RecTime rec={r} />
      <span className="mt-recstate">{r.paused ? t('Paused') : t('Recording')}</span>
      {/* What it captures, in words (choice.jsx): Notes and sound, or with the screen while one is watched. */}
      <span className="mt-capture small" title={captureWords({ screen: m.screen, picking: !!m.picking, call: call === 'on' })}>{choiceName(m.screen || m.picking ? 'screen' : 'notes')}</span>
      <MicMeter label={t('You')} />
      {call === 'on' ? <Meter level={data?.levels?.them} label={t('Call')} /> : <span className="mt-nocall muted small" title={data?.callError || call || ''}>{t('Your mic only')}</span>}
      {m.screen && <span className="mt-watching small" title={t('A picture is kept each time {name} changes', { name: m.screen.label })}><Icon name="eye" size={12} /> <span>{m.screen.label}</span></span>}
      {/* The computer kept awake for it (the desktop app): said in a word that takes no room, the whole of it on hover. */}
      {data?.keptAwake && !r.paused && <span className="mt-awake" role="img" aria-label={t('Kept awake')} title={awakeWords()}><Icon name="sun" size={13} /></span>}
      <VideoChip m={m} />
      {data?.sections?.length > 0 && <span className="mt-watching small" title={t("The part of the meeting it's in now")}><Icon name="flag" size={12} /> <span>{data.sections[data.sections.length - 1].title}</span></span>}
      {/* Its buttons, together: with no room beside what it says they go on a row of their own, Stop still last. */}
      <div className="mt-recacts">
      {/* Record the screen too: before a screen is watched, the choice (with a size picked in Settings); while one is,
          without a video of it, one from now (with Settings at Off too: this meeting's, at Small). */}
      {!m.screen && <VideoChoice m={m} />}
      {m.screen && !m.screen.video && canRecordScreen() && <button type="button" className="btn small" onClick={() => m.watchScreen({ video: true }).catch(m.noteScreen)} title={t("Keep a video of {name} from now, with the meeting's sound, on this computer", { name: m.screen.label })}><Icon name="record" size={12} /> {t('Record the screen')}</button>}
      <ScreenButton m={m} />
      <SectionButton m={m} />
      {r.paused
        ? <button type="button" className="btn small" onClick={m.resume}><Icon name="record" size={13} /> {t('Resume')}</button>
        : <button type="button" className="btn small" onClick={m.pause}><Icon name="pause" size={13} /> {t('Pause')}</button>}
      <button type="button" className="btn small danger-soft" onClick={m.stop}><Icon name="stop" size={13} /> {t('Stop')}</button>
      </div>
      {r.trouble && <p className="mt-trouble small" role="status">{r.trouble}</p>}
      {data?.strain?.hot && <p className="mt-trouble small mt-strain" role="status"><Icon name="gauge" size={12} /> {strainWords(data.strain, { video: !!m.screen?.video?.light })}</p>}
      {m.screenNote && <p className="mt-trouble small mt-screen-note" role="status"><ScreenWhy e={m.screenNote} recording className="" role={null} /> <button type="button" className="link-btn" onClick={m.clearScreenNote}>{t('OK')}</button></p>}
      {data?.disk?.low && <p className="mt-trouble small mt-disk" role="status"><Icon name="alert" size={12} /> {diskLowWords(data.disk)}</p>}
      {slept && <p className="mt-trouble small mt-slept" role="status"><Icon name="moon" size={12} /> {sleptWords(slept)}</p>}
      {r.missed > 0 && !slept && <p className="mt-trouble small mt-missed" role="status">{phone ? t('Not recorded: {time}, while the phone was locked or another app was in front. It carried on after.', { time: span(r.missed) }) : t('Not recorded: {time}, while the computer was asleep or the mic was taken. It carried on after.', { time: span(r.missed) })}</p>}
      {phone && !r.missed && <p className="mt-hint-call muted small">{t('Keep Bridge AI in front while it records: a phone stops the mic of an app in the background.')}</p>}
      {data?.callError && <p className="mt-trouble small" role="status">{data.callError} {t('Your mic still records.')} <ReportThis cause={data.callCause} /></p>}
      {call === 'on' && !m.screen && <AskScreen />}
      {call === 'on' && data?.callQuiet && <QuietCall access={data.callAccess} />}
    </div>
  )
}


// A meeting Bridge AI closed in the middle of (server meetings.js recover): what was kept, then
// Recover (meetings.js recoverCut: what was recorded after its last line transcribed from the sound
// kept, then its notes written), how that's going or went, and Resume recording.
function Interrupted({ data, canResume, busy, onResume, onRecover }) {
  const x = data.interrupted
  const recovering = !!x.recovering && !x.recovered
  return (
    <p className="mt-interrupted small" role="status">
      <Icon name="alert" size={12} /> <span>{t('Recording stopped when Bridge AI closed at {time}. What was recorded until then is kept.', { time: timeOf(x.at) })}</span>
      {recovering ? <span className="muted"> {t('Recovering: transcribing what was recorded after its last line…')}</span>
        : x.recovered ? <span className="muted"> {x.recovered.lines === 1 ? t('Recovered: 1 more line from what was recorded.') : t('Recovered: {n} more lines from what was recorded.', { n: x.recovered.lines })}</span>
          : <> <button type="button" className="link-btn mt-recover" onClick={onRecover} disabled={busy === 'recover'} title={t('Transcribe what was recorded after its last line, then write its notes')}>{busy === 'recover' ? t('Recovering…') : t('Recover')}</button></>}
      {canResume && !recovering && <> <button type="button" className="link-btn" onClick={onResume} disabled={busy === 'resume'}>{t('Resume recording')}</button></>}
    </p>
  )
}

// Part of a meeting that couldn't be transcribed (or none of it was), by the transcript: why, and
// Transcribe Again while there's something to transcribe it from.
function Missed({ x, some, recording, busy, onAgain }) {
  const mins = x.seconds ? Math.max(1, Math.round(x.seconds / 60)) : 0
  return (
    <p className="mt-stale mt-missed small" role="status">
      <Icon name="alert" size={12} /> <b>{!some && !recording ? t("This meeting wasn't transcribed.") : mins > 1 ? t('About {n} minutes of this meeting are missing from the transcript.', { n: mins }) : t('Part of this meeting is missing from the transcript.')}</b> <span>{x.why}</span>
      {onAgain ? <> <button type="button" className="link-btn" onClick={onAgain} disabled={busy}>{busy ? t('Transcribing…') : t('Transcribe Again')}</button></> : !x.again && <span className="muted"> {t("Its sound wasn't kept, so it can't be transcribed again.")}</span>} <ReportThis cause={x.cause} />
    </p>
  )
}
// Recorded before the speech model was here: transcribed by itself once it is (server meetings.js
// watchSpeech), and what's in the way when the download needs you.
function WaitsForSpeech({ w, some, busy, onGet }) {
  const model = w.label || t('the speech model')
  return (
    <p className="mt-stale mt-waits small" role="status">
      <Icon name={w.needsYou ? 'alert' : 'clock'} size={12} /> <b>{some ? t('Part of this meeting is still to be transcribed.') : t("This meeting isn't transcribed yet.")}</b>{' '}
      <span>{w.needsYou ? (w.error ? t("{model} couldn't be downloaded: {error}", { model, error: w.error }) : t('{model} is needed for it, and it isn\'t downloading.', { model }))
        : w.percent != null ? t("What was said is kept, and it's transcribed by itself once {model} is downloaded ({n}% so far).", { model, n: w.percent }) : t("What was said is kept, and it's transcribed by itself once {model} is ready.", { model })}</span>
      {w.needsYou && w.model && <> <button type="button" className="link-btn" onClick={onGet} disabled={busy === 'speech'}>{t('Download it')}</button></>}
    </p>
  )
}
// Notes typed that the server doesn't have yet (notesaver.js).
const NotSaved = ({ why }) => <p className="mt-unsaved muted small" role="status"><Icon name="alert" size={12} /> {t("Not saved yet. What you typed is kept here, and saved by itself as soon as it can be.")}{why ? ` ${why}` : ''}</p>
// When something is tried again: the time, with its day when that isn't today.
function againAt(at) {
  const d = new Date(at)
  const today = d.toDateString() === new Date().toDateString()
  return d.toLocaleString(locale(), { ...(today ? {} : { weekday: 'short', month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' })
}

// A meeting recording in another window, or on the computer seen from a phone: Pause (or Resume) and
// Stop here too, as the floating card and the menu bar have them. The window recording it follows
// (recording.jsx: it stops or pauses its mic once the server says so).
// The computer under strain is said here too (from a phone, say): what it's doing less of. The
// screen being recorded there as a video (videos): how big it is so far, and Stop recording the
// screen, which the window recording it does with its next piece; the meeting's sound records on.
function Elsewhere({ id, phone, paused, strain, disk, slept, awake, videos = [], onDone, onMsg }) {
  const [busy, setBusy] = useState(null)
  const go = (op) => async () => {
    setBusy(op)
    try { await api(`/meetings/${encodeURIComponent(id)}/${op}`, { method: 'POST' }); refetch('/meetings'); onDone?.() } catch (e) { onMsg({ error: true, text: e.message }) } finally { setBusy(null) }
  }
  const film = videos.find((v) => v.state === 'recording')
  return (
    <div className="mt-elsewhere" role="group" aria-label={t('Recording')}>
      <span className="muted small">{phone ? t('This meeting is recording on another device.') : t('This meeting is recording in another window.')}{awake && !paused ? ` ${t('Its computer stays awake while it records.')}` : ''}</span>
      {paused
        ? <button type="button" className="btn small" disabled={!!busy} onClick={go('resume')}><Icon name="record" size={13} /> {t('Resume')}</button>
        : <button type="button" className="btn small" disabled={!!busy} onClick={go('pause')}><Icon name="pause" size={13} /> {t('Pause')}</button>}
      <button type="button" className="btn small danger-soft" disabled={!!busy} onClick={go('stop')}><Icon name="stop" size={13} /> {t('Stop')}</button>
      {film && (
        <span className="mt-video-chip small mt-elsewhere-video" title={t('Recording the screen as a video. Click to stop: what was recorded is kept, and your sound is still recorded.')}>
          <span className="rec-dot" aria-hidden="true" /><Icon name="video" size={12} /><span className="mt-video-size">{t('Screen')} · {sizeWords(film.bytes)}</span>
          <button type="button" className="ghost-btn" disabled={!!busy || film.stopping} onClick={go(`videos/${encodeURIComponent(film.id)}/stop`)} aria-label={t('Stop recording the screen')} title={t('Stop recording the screen')}><Icon name="x" size={11} /></button>
        </span>
      )}
      {strain?.hot && <p className="mt-trouble small mt-strain" role="status"><Icon name="gauge" size={12} /> {strainWords(strain)}</p>}
      {disk?.low && <p className="mt-trouble small mt-disk" role="status"><Icon name="alert" size={12} /> {diskLowWords(disk)}</p>}
      {slept && <p className="mt-trouble small mt-slept" role="status"><Icon name="moon" size={12} /> {sleptWords(slept)}</p>}
    </div>
  )
}

// A calendar event happening now or starting within 10 minutes, to take notes for: on a call, the
// one it's for (eventNow).
function useNextEvent() {
  const { data } = usePoll('/calls/event', 30_000)
  return data?.event || null
}

// Who spoke how much: each speaker's share of the time anyone talked, from the transcript's lines
// (who said each, as named or told apart by voice), longest first. With fewer than two, nothing.
const lineWho = (l, me) => l.name || (l.me ? me || t('You') : l.voice ? t('Speaker {n}', { n: l.voice }) : l.src === 'them' ? t('Them') : me || t('You'))
export function talkTime(lines, me) {
  const by = new Map()
  for (const l of lines) if (l.text && l.t1 > l.t0) { const k = lineWho(l, me); by.set(k, (by.get(k) || 0) + (l.t1 - l.t0)) }
  const all = [...by.values()].reduce((a, b) => a + b, 0)
  return all ? [...by].map(([who, s]) => ({ who, s, pct: Math.round((s / all) * 100) })).sort((a, b) => b.s - a.s) : []
}
const TalkTime = memo(function TalkTime({ lines, me }) {
  const rows = talkTime(lines, me)
  if (rows.length < 2) return null
  const top = rows.slice(0, 6)
  const rest = rows.slice(6).reduce((a, r) => a + r.pct, 0)
  return (
    <div className="mt-talk" role="img" aria-label={t('Who spoke how much: {list}', { list: rows.map((r) => `${r.who} ${r.pct}%`).join(', ') })}>
      <div className="mt-talk-bar">{top.map((r, i) => <i key={r.who} className={`c${i}`} style={{ flexGrow: r.s }} title={t('{who}: {pct}%, {time}', { who: r.who, pct: r.pct, time: clock(r.s) })} />)}</div>
      <div className="mt-talk-keys">
        {top.map((r, i) => <span key={r.who}><i className={`c${i}`} />{r.who} <b>{r.pct}%</b></span>)}
        {rest > 0 && <span className="muted">{t('{n} more', { n: rows.length - 6 })} <b>{rest}%</b></span>}
      </div>
    </div>
  )
})

// Search: the words in a found meeting's line, marked.
function Marked({ text, terms }) {
  if (!terms?.length) return text
  const esc = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return String(text).split(new RegExp(`(${esc.join('|')})`, 'gi')).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))
}
const WHERE = { people: tx('With'), summary: tx('Summary'), notes: tx('Your notes'), screen: tx('On the screen'), files: tx('Files') }

// Search finds words anywhere in a meeting (the server looks through transcripts, summaries and your
// notes), and shows the line it found them in. Archived meetings only when looking in the archive.
function useSearch(q, archived = false) {
  const [hits, setHits] = useState(null) // { results: Map(id -> hit), terms }
  useEffect(() => {
    if (!q.trim()) { setHits(null); return }
    let on = true
    const t = setTimeout(() => api(`/meetings/search?q=${encodeURIComponent(q.trim())}${archived ? '&archived=1' : ''}`).then((r) => on && setHits({ q, archived, results: new Map(r.results.map((x) => [x.id, x])), terms: r.terms || [] })).catch(() => {}), 200)
    return () => { on = false; clearTimeout(t) }
  }, [q, archived])
  return hits?.archived === archived ? hits : null
}

// Meeting Insights turned itself on (5 meetings recorded here): said once, in a line over the list,
// with the way to look (Insights, the tab here) and Turn off. Any of them, or ×, and it's
// gone at once and isn't said again on any device. What it adds up, and that it's never sent, is in
// its tooltip, and by its switch in Settings.
function InsightsOn({ n, onShow }) {
  const [gone, setGone] = useState(false)
  const done = async (off = false) => {
    setGone(true)
    try { await api('/meetings/auto-insights', { method: 'POST', body: { off } }); refetch('/meetings'); refetch('/config') } catch { if (off) setGone(false) /* it's still on: the way to turn it off stays */ }
  }
  if (gone) return null
  return (
    <div className="mt-insights-on" role="status">
      <Icon name="trend" size={14} />
      <span className="mt-insights-line" title={t('With {n} meetings recorded on this computer, Insights and People add them up: the time you spend in meetings, when, in which series and with whom. Worked out here and never sent. Its switch is in {place}.', { place: where('meeting-insights'), n })}><b>{t('Meeting Insights is on.')}</b> <span className="muted">{t('It adds up your meetings on this computer.')}</span></span>
      <button type="button" className="link-btn" onClick={() => { onShow(); done() }} aria-label={t('Show Meeting Insights')}>{t('Show')}</button>
      <button type="button" className="link-btn" onClick={() => done(true)}>{t('Turn off')}</button>
      <button type="button" className="ghost-btn" onClick={() => done()} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={13} /></button>
    </div>
  )
}

// When a folder's meetings were, from the first to the last: "10–12 Dec", "28 Nov – 3 Dec", with the
// year when it isn't this one, as the language writes a range.
function spanOf(list) {
  const at = list.map((x) => new Date(x.startedAt)).filter((d) => !Number.isNaN(+d)).sort((a, b) => a - b)
  if (!at.length) return ''
  const year = at[0].getFullYear() !== new Date().getFullYear() || at.at(-1).getFullYear() !== new Date().getFullYear()
  const f = new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) })
  try { return f.formatRange(at[0], at.at(-1)) } catch { return f.format(at[0]) }
}
const SETUP = 'cc-meet-setup'
// Memory always; Insights and People with Meeting Insights on (the same Insights is the Insights page's
// Meetings tab: insights/Insights.jsx). Dictations is a tab too once a dictation is kept, after
// Meetings: what you said with the dictation key (dictations/Dictations.jsx). One header and one row
// of tabs, the same whichever is shown: only the page under it changes.
// To-dos: the action items that are yours, from every meeting (todos.jsx), always.
const HOME_TABS = [['list', 'meeting', tx('Meetings')], ['todos', 'check', tx('To-dos')], ['insights', 'trend', tx('Insights')], ['people', 'users', tx('People')], ['memory', 'book', tx('Memory')]]
const ASK_ALL = [tx('What did I agree to do this week?'), tx("What's still open from this week?"), tx('Write my weekly update from these meetings')]
const ASK_ONE = [tx('Draft a follow-up email'), tx('What did I agree to do?'), tx("What's still open?")]
// A file you transcribed: a recording, nobody's meeting.
const ASK_FILE = [tx('Sum it up in a few lines'), tx('What are the main points?'), tx('What questions were asked?')]

export function MeetingsHome({ onOpen }) {
  const m = useMeetings()
  const { data, error } = usePoll('/meetings', 5000)
  const models = useChatModels() // none: asking about your meetings isn't offered (NeedsModel)
  const [q, setQ] = useState('')
  const [err, setErr] = useState(null)
  const next = useNextEvent()
  // Your notes on the next meeting, before it starts (early.jsx), opened from its card.
  const [nextNotes, setNextNotes] = useState(false)
  const narrow = useMedia('(max-width: 560px)') // a phone: the search box's shorter hint fits
  const touch = useMedia('(pointer: coarse)') // nothing to drop a file from
  // Which meetings: every one that isn't archived, one folder's, the archived ones, or what's in
  // Recently Deleted (trash/RecentlyDeleted.jsx). A folder's
  // tab picked: its row under the filters (what it holds, Combined summary, Export…); a right-click on
  // its tab: Export… and Rename…; on a phone, Rename… under ⋯.
  const [place, setPlace] = useState('') // '' | a folder's name | ':archived' | ':deleted'
  const [folderDo, setFolderDo] = useState(null) // { kind: 'export' | 'rename', folder }
  const [folderMenu, setFolderMenu] = useState(null) // where a folder tab's menu opens: { x, y, folder }
  const [smartOf, setSmartOf] = useState(null) // a folder, its Smart Summary open (smart.jsx)
  const all = data?.meetings || []
  const folders = foldersOf(all.filter((x) => !x.archived))
  const archivedN = all.filter((x) => x.archived).length
  const deletedN = data?.deleted || 0
  // (A folder just renamed isn't in the list until it's asked for again: its tab stays picked.)
  const renamed = useRef(null)
  useEffect(() => {
    if (renamed.current && folders.includes(renamed.current)) renamed.current = null
    if (data && place && place !== renamed.current && (place === ':archived' ? !archivedN : place === ':deleted' ? !deletedN : !folders.includes(place))) setPlace('')
  }, [data, place, archivedN, deletedN, folders.join('|')]) // eslint-disable-line react-hooks/exhaustive-deps
  const hits = useSearch(q, place === ':archived')
  // Memory beside the list (memory/Memory.jsx), what came up in your meetings to start with; Insights and
  // People too, with Meeting Insights on (insights.jsx, people.jsx). ⌘K opens any of them, through the tab kept here and
  // bridge-meetings-tab for a list already open (memory/open.js meetingsAt). And Dictations in place
  // of all of them, the meetings' own tab kept meanwhile (for the sidebar's Meetings).
  const insightsOn = useFeature('meeting-insights')
  const [tabKept, setTab] = usePersisted('cc-meet-tab', 'list')
  const tab = tabKept === 'memory' || tabKept === 'todos' || (insightsOn && (tabKept === 'insights' || tabKept === 'people')) ? tabKept : 'list'
  const [kind, setKind] = usePersisted('cc-meet-kind', 'meetings')
  const dictations = kind === 'dictations'
  const view = dictations ? 'dictations' : tab // which tab is on
  const dictated = usePoll(ANY_DICTATION, 60000).data?.total ?? null
  const anyDictation = dictated > 0 || dictations
  const elsewhere = useElsewhere()
  // Whose names Memory shows to start with: Dictations' when it's gone to from there.
  const [memFrom, setMemFrom] = useState('meetings')
  const tabs = HOME_TABS.filter(([v]) => insightsOn || v === 'list' || v === 'memory' || v === 'todos')
  // Someone's page asked for from elsewhere (a meeting's guests) before Meetings was open.
  const [person, setPerson] = useHanded(peekPerson, takePerson)
  // Only the meetings with a tag (tags.jsx): one picked here, or on a meeting's page.
  const [tag, setTag] = useHanded(peekTag, takeTag)
  useEffect(() => {
    if (tag) { setTab('list'); setKind('meetings') }
    const on = () => { const x = takeTag(); if (x) { setTag(x); setTab('list'); setKind('meetings'); setPerson(null) } }
    window.addEventListener('bridge-meetings-tag', on)
    return () => window.removeEventListener('bridge-meetings-tag', on)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Turned on by itself once there were meetings to add up (server/index.js): the tabs at once, and
  // a note saying so until it's read.
  const autoOn = data?.insightsOn
  useEffect(() => { if (autoOn && !insightsOn) refetch('/config') }, [autoOn, insightsOn])
  // Recently Deleted asked for from the sidebar.
  const [toDeleted, setToDeleted] = useHanded(peekDeleted, takeDeleted)
  useEffect(() => { if (toDeleted && deletedN) { setPlace(':deleted'); setToDeleted(null) } }, [toDeleted, deletedN]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const on = () => { if (takeDeleted()) setToDeleted(true) }; window.addEventListener('bridge-meetings-deleted', on); return () => window.removeEventListener('bridge-meetings-deleted', on) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Listening from as soon as the page is there; and a tab asked for while it was opening (after it
  // first read the kept one, before it listened: a phone's Meetings tapped again just after a reload)
  // is taken now, as the kept one says.
  useLayoutEffect(() => {
    const kept = store.get('cc-meet-kind', 'meetings')
    if (kept !== kind) setKind(kept)
    const keptTab = store.get('cc-meet-tab', 'list')
    if (keptTab !== tabKept) setTab(keptTab)
    const on = (e) => {
      const to = e.detail?.tab || 'list'
      takePerson()
      setKind(to === 'dictations' ? 'dictations' : 'meetings')
      if (to !== 'dictations' && to !== 'meetings') setTab(to)
      if (to === 'memory') setMemFrom('meetings')
      setPerson(e.detail?.person || null)
    }
    window.addEventListener('bridge-meetings-tab', on)
    return () => window.removeEventListener('bridge-meetings-tab', on)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // Which tab, for Back and Forward (src/backForward.js): Dictations, Memory, To-dos, Insights and People are places.
  useEffect(() => { sayPlace('view:meetings', dictations ? 'dictations' : tab, dictations ? t('Dictations') : tab === 'list' ? null : t(HOME_TABS.find(([v]) => v === tab)?.[2] || '')) }, [tab, dictations])
  const inPlace = all.filter((x) => (place === ':deleted' ? false : place === ':archived' ? x.archived : !x.archived && (!place || x.folder === place)))
  const inFolder = !!place && !place.startsWith(':') && folders.includes(place)
  const list = inPlace.filter((x) => !tag || (x.tags || []).some((y) => y.name.toLowerCase() === tag.toLowerCase())).filter((x) => !q.trim() || !hits || hits.results.has(x.id))
  // What was asked for last, to carry on once the mic is allowed (MicFix).
  const last = useRef(null)
  // Put away (carrying on a meeting that stopped when Bridge AI closed was asked, and closed): nothing opens.
  const go = async (o) => { setErr(null); last.current = o; try { const id = await m.start(o); if (id) onOpen?.(id) } catch (e) { setErr(e) } }
  const groups = byDay(list)
  const selection = useSelection(list)
  const { sel, toggle } = selection
  const menu = useMeetingMenu({ list: all, onOpen: (id) => onOpen?.(id), onGone: () => selection.clear(), selection })
  // On a phone (or any touch screen) a row's box shows only while selecting (⋯ › Select), and a tap
  // on the row then selects it rather than opening it.
  const phoneList = narrow || touch
  // Ask about your meetings, open under its button (as it was, when there are answers in it).
  const [asking, setAsking] = useState(() => askedAlready('/meetings/ask'))
  const n = all.length - archivedN
  // Bring In From Granola (granola.jsx): opened from ⋯ here, the empty list or anywhere (openGranola).
  const [granola, setGranola] = useGranolaOpen()
  const [more, setMore] = useState(false)
  useEffect(() => { if (granola) { setTab('list'); setKind('meetings') } }, [granola]) // eslint-disable-line react-hooks/exhaustive-deps
  // The first time (no meetings yet): the setup, until Done or Later.
  const [setupDone, setSetupDone] = useState(() => { try { return localStorage.getItem(SETUP) === '1' } catch { return false } })
  const first = data && !all.length && !setupDone && !m?.rec
  const doneSetup = () => { setSetupDone(true); try { localStorage.setItem(SETUP, '1') } catch { /* no storage: it shows again next time */ } }
  const screenActs = useScreenActions('view:meetings')
  const show = (v) => {
    if (v === 'memory' && view !== 'memory') { const from = dictations ? 'dictations' : 'meetings'; setMemFrom(from); setMemoryAll(from, false) }
    if (v !== 'dictations') setTab(v)
    setKind(v === 'dictations' ? 'dictations' : 'meetings')
    setPerson(null)
  }
  // ⋯ (and ⌘K while Meetings is in front): Select (as it was, first), Transcribe a file (or a
  // folder), then the rest.
  const homeItems = [
    view === 'list' && list.length > 0 && { icon: 'check', label: t('Select'), run: () => selection.start() },
    { icon: 'upload', label: t('Transcribe a file…'), run: () => pickToTranscribe() },
    canPickFolder() && { icon: 'folder', label: t('Transcribe a folder…'), run: () => pickToTranscribe({ folder: true }) },
    view === 'list' && inFolder && { icon: 'edit', label: t('Rename "{folder}"…', { folder: place }), run: () => setFolderDo({ kind: 'rename', folder: place }) },
    { icon: 'download', label: t('Bring In From Granola'), run: () => setGranola(true) },
  ]
  screenActs.current = homeItems
  return (
    <div className="mt-view">
      <PaneHeader icon="meeting" title={t('Meetings')} subtitle={(
        <>
          {dictations ? <span className="sub-where mt-when dc-count">{dictated == null ? t('Dictations') : dictated === 1 ? t('{n} dictation', { n: 1 }) : t('{n} dictations', { n: dictated })} · {elsewhere ? t('On {name}', { name: elsewhere }) : t('On this computer')}</span> : <span className="sub-where mt-when">{data ? (n === 1 ? t('{n} meeting', { n }) : t('{n} meetings', { n })) : t('Meetings')}</span>}
          {!dictations && data?.folder && <button type="button" className="path-chip" onClick={() => api('/meetings/folder/open', { method: 'POST' }).catch((e) => setErr(e))} onContextMenu={(e) => { e.preventDefault(); navigator.clipboard?.writeText(data.folder) }} title={`${t('Where notes are saved: {path}', { path: data.folder })}\n${t('Click to open it; right-click to copy')}`}><Icon name="folder" size={10} /> <span>{data.folder.replace(/^\/Users\/[^/]+/, '~')}</span></button>}
        </>
      )}>
        <div className="seg" role="tablist" aria-label={t('Show')}>
          {tabs.flatMap(([v, icon, label]) => [
            <button key={v} type="button" role="tab" data-view={v} data-kind={v === 'list' ? 'meetings' : undefined} aria-selected={view === v} className={view === v ? 'on' : ''}
              title={v === 'memory' ? t('People, organizations and words from your meetings and dictations') : undefined}
              onClick={() => show(v)}><Icon name={icon} size={14} /><span>{t(label)}</span></button>,
            v === 'list' && anyDictation && <button key="dictations" type="button" role="tab" data-view="dictations" data-kind="dictations" aria-selected={dictations} className={dictations ? 'on' : ''} onClick={() => show('dictations')}><Icon name="wave" size={14} /><span>{t('Dictations')}</span></button>,
          ])}
        </div>
        {!m?.rec && <VideoChoice m={m} hint={false} />}
        {!m?.rec && <button type="button" className="btn small primary" onClick={() => go({})} aria-label={t('Start recording')}><Icon name="record" size={13} /> <span className="mt-rec-word">{t('Start recording')}</span></button>}
        {/* Start recording is the one main action; transcribing a file and the rest are under ⋯. */}
        <span className="menu-anchor">
          <button type="button" className="win-btn mt-home-more" onClick={() => setMore(!more)} aria-label={t('More')} aria-haspopup="menu" aria-expanded={more} title={t('More')}><Icon name="more" size={14} /></button>
          {more && <Menu onClose={() => setMore(false)} items={homeItems} />}
        </span>
      </PaneHeader>
    {dictations ? <Dictations /> : tab === 'memory' ? <Memory key={memFrom} from={memFrom} onFrom={anyDictation ? setMemFrom : null} /> : <div className={`mt-home${selection.selecting ? ' mt-selecting' : ''}${phoneList ? ' mt-touch' : ''}`}>
      {tab === 'insights' && <InsightsView onPerson={(pid) => { setTab('people'); setPerson(pid) }} onOpen={onOpen} onPeople={() => { setTab('people'); setPerson(null) }} />}
      {tab === 'people' && <PeopleView onOpen={onOpen} person={person} setPerson={setPerson} />}
      {tab === 'todos' && <TodosView onOpen={onOpen} onMeetings={() => setTab('list')} />}
      {tab === 'list' && <>
      {autoOn && insightsOn && <InsightsOn n={autoOn.meetings} onShow={() => { setTab('insights'); setPerson(null) }} />}
      {first ? <MeetingsSetup onDone={doneSetup} /> : <SpeechSetup recording={!!m?.rec} />}
      <FilesPanel />
      <GranolaPanel open={granola} onClose={() => setGranola(false)} />
      {!m?.rec && <VideoAllow m={m} className="mt-video-allow-home" />}
      {next && !m?.rec && (
        <div className="mt-next">
          <Gi icon="calendar" color="red" size={14} />
          <div><b>{next.title}</b><span className="muted small">{timeOf(next.start)}{next.attendees?.length ? ` · ${(next.attendees.length === 1 ? t('{n} person', { n: 1 }) : t('{n} people', { n: next.attendees.length }))}` : ''}</span></div>
          <button type="button" className={`btn small${nextNotes ? ' on' : ''}`} onClick={() => setNextNotes(!nextNotes)} aria-expanded={nextNotes} title={t('Your notes on it, before it starts: they\'re the notes it opens with')}><Icon name="edit" size={12} /> {t('Notes')}</button>
          <button type="button" className="btn small primary" onClick={() => go({ title: next.title, event: next })}>{t('Take notes')}</button>
        </div>
      )}
      {next && !m?.rec && nextNotes && <div className="mt-next-notes"><EarlyNotes event={next} onOpen={onOpen} heading={false} autoFocus /></div>}
      {err && (err.code === 'mic' ? <MicFix stale={err.stale} onClose={() => setErr(null)} onAllowed={() => go(last.current || {})} /> : <p className="error-text small" role="alert"><Failure error={err} /></p>)}
      {error && !data && <p className="error-text small">{error}</p>}
      {data && !all.length && !first && (
        <NextStep className="mt-empty" icon="meeting" title={t('Record a meeting, get notes you can act on.')}
          actions={!m?.rec && <button type="button" className="btn small primary" onClick={() => go({})}><Icon name="record" size={13} /> {t('Record a meeting')}</button>}>
          <p>{t("Your mic and the call's sound, turned into a transcript as you talk, then a summary with decisions and action items. Write your own notes alongside if you like; they shape the summary.")}</p>
          <p className="muted small">{touch ? t('Or transcribe a recording on this device: tap ⋯, then Transcribe a file.') : t('Or transcribe a recording you have: drop audio or video here, or use Transcribe a file under ⋯.')}</p>
          {!granola && <p className="muted small">{t('Coming from Granola?')} <button type="button" className="link-btn" onClick={openGranola}>{t('Bring In From Granola')}</button></p>}
        </NextStep>
      )}
      {/* Search, Ask and Since last time (for what's next), in one row: the last two open under it, so
          the first meeting is on the screen as the page opens. */}
      {place !== ':deleted' && (all.length > 0 || (next && !m?.rec)) && (
        <div className="mt-findrow">
          {all.length > 0 && <input className="mt-search" type="search" placeholder={place === ':archived' ? t('Search the archive') : narrow ? t('Search meetings') : t('Search what was said, your notes and summaries')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('Search meetings')} />}
          {n > 0 && <button type="button" className={`btn small mt-ask-open${asking ? ' on' : ''}`} aria-expanded={asking} onClick={() => setAsking(!asking)} title={sel.size ? t('Ask about the {n} selected', { n: sel.size }) : t('Ask about your meetings')} aria-label={sel.size ? t('Ask about the {n} selected', { n: sel.size }) : t('Ask about your meetings')}><Icon name="wand" size={13} className="mt-ask-wand" /> {t('Ask')}{sel.size > 0 && ` · ${sel.size}`}</button>}
          {next && !m?.rec && <SinceLastTime className="mt-since-next" path={`/meetings/since?${new URLSearchParams({ title: next.title || '', people: (next.attendees || []).join(','), start: next.start || '' })}`} onOpen={onOpen} />}
          {n > 0 && asking && (models?.length === 0 ? <NeedsModel className="mt-askall" what={t('Questions about your meetings need a model.')} /> : (
            <AskPanel path="/meetings/ask" body={sel.size ? { ids: [...sel] } : null} onOpen={onOpen} className="mt-askall" autoFocus={!phoneList}
              placeholder={sel.size ? t('Ask about the {n} selected', { n: sel.size }) : t('Ask about your meetings')} suggestions={ASK_ALL} />
          ))}
        </div>
      )}
      {(folders.length > 0 || archivedN > 0 || deletedN > 0) && (
        <div className="mt-places" role="tablist" aria-label={t('Which meetings')}>
          <button type="button" role="tab" aria-selected={!place} className={!place ? 'on' : ''} onClick={() => setPlace('')}>{t('All')}</button>
          {folders.map((f) => <button key={f} type="button" role="tab" data-folder={f} aria-selected={place === f} className={place === f ? 'on' : ''} onClick={() => setPlace(f)} onContextMenu={(e) => { e.preventDefault(); setFolderMenu({ x: e.clientX, y: e.clientY, folder: f }) }}><Icon name="folder" size={12} /> {f}</button>)}
          {archivedN > 0 && <button type="button" role="tab" aria-selected={place === ':archived'} className={place === ':archived' ? 'on' : ''} onClick={() => setPlace(':archived')} title={t('Left out of search and of questions about your meetings')}><Icon name="archive" size={12} /> {t('Archived')} · {archivedN}</button>}
          {deletedN > 0 && <button type="button" role="tab" data-deleted aria-selected={place === ':deleted'} className={place === ':deleted' ? 'on' : ''} onClick={() => setPlace(':deleted')} title={t('Kept for {n} days, to restore', { n: data.keepDays })}><Icon name="trash" size={12} /> {t('Recently Deleted')} · {deletedN}</button>}
        </div>
      )}
      {place === ':deleted' && <RecentlyDeleted kinds={MEETING_KINDS} />}
      {/* A folder picked (a workshop over three days): what it holds, then its Combined summary
          across its meetings (smart.jsx) and Export… (exportall.jsx), in one row under the filters. */}
      {inFolder && (
        <div className="mt-folder-row" role="group" aria-label={place}>
          <span className="mt-folder-what"><Icon name="folder" size={13} /><b>{place}</b><span className="muted">{`· ${inPlace.length === 1 ? t('1 meeting') : t('{n} meetings', { n: inPlace.length })}${inPlace.length ? ` · ${spanOf(inPlace)}` : ''}`}</span></span>
          <span className="mt-folder-acts">
            {inPlace.length > 1 && <button type="button" className="btn small mt-folder-combined" onClick={() => setSmartOf(place)} title={t('One document across its {n} meetings, to send as it is.', { n: inPlace.length })}><Icon name="layers" size={12} /> {t('Combined summary')}</button>}
            <button type="button" className="btn small mt-folder-export" onClick={() => setFolderDo({ kind: 'export', folder: place })} title={t('Every meeting in {folder}, as a zip with everything or one document', { folder: place })}><Icon name="export" size={12} /> {t('Export…')}</button>
          </span>
        </div>
      )}
      {folderMenu && <AtMenu x={folderMenu.x} y={folderMenu.y} onClose={() => setFolderMenu(null)} items={[
        { icon: 'export', label: t('Export…'), run: () => setFolderDo({ kind: 'export', folder: folderMenu.folder }) },
        { icon: 'edit', label: t('Rename…'), run: () => setFolderDo({ kind: 'rename', folder: folderMenu.folder }) },
      ]} />}
      {folderDo?.kind === 'export' && <ExportDialog folder={folderDo.folder} onClose={() => setFolderDo(null)} />}
      {folderDo?.kind === 'rename' && <FolderRename folder={folderDo.folder} list={all} onClose={() => setFolderDo(null)} onDone={(to) => { if (place === folderDo.folder) { renamed.current = to; setPlace(to) } }} />}
      {smartOf && <SmartMany folder={smartOf} onClose={() => setSmartOf(null)} />}
      <TagFilter meetings={inPlace} tag={tag} onTag={setTag} />
      {q.trim() && hits?.q === q && !list.length && place !== ':deleted' && (
        <NextStep inline className="mt-filter-empty" icon="search" color="gray" title={t('Nothing matches "{q}".', { q: q.trim() })}
          actions={<button type="button" className="btn small" onClick={() => setQ('')}><Icon name="x" size={12} /> {t('Clear search')}</button>} />
      )}
      {tag && !q.trim() && !list.length && place !== ':deleted' && (
        <NextStep inline className="mt-filter-empty" icon="tag" color="gray" title={t('No meetings with {name} here.', { name: tag })}
          actions={<button type="button" className="btn small" onClick={() => setTag(null)}>{t('Show all meetings')}</button>} />
      )}
      {/* The list's head: Select (on a phone, ⋯ › Select), then Select all while selecting. */}
      {list.length > 0 && (selection.selecting || !phoneList) && (
        <div className="mt-pickbar muted small">
          {selection.selecting
            ? <button type="button" className="link-btn mt-select-all" onClick={sel.size === list.length ? () => { selection.clear(); selection.start() } : selection.all}>{sel.size === list.length ? t('Select none') : t('Select all')}</button>
            : <>
              <button type="button" className="ghost-btn small mt-select" onClick={selection.start}><Icon name="check" size={12} /> {t('Select')}</button>
              <span className="mt-select-hint">{t('Select a few to export them, put them in a folder or send them to Chief of Staff.')}</span>
            </>}
        </div>
      )}
      {groups.map((g) => (
        <section key={g.d} className="mt-group">
          <h3>{g.d}</h3>
          {g.items.map((x) => {
            const hit = q.trim() && hits?.results.get(x.id)
            // The combined meeting it's part of: a tag that opens it.
            const whole = x.partOf ? all.find((y) => y.id === x.partOf && y.parts?.includes(x.id)) : null
            return (
              <div key={x.id} className={`mt-row${sel.has(x.id) ? ' picked' : ''}`}>
                <label className="mt-tick-hit"><input type="checkbox" className="mt-pick" checked={sel.has(x.id)} onChange={(e) => toggle(x.id, { range: e.nativeEvent.shiftKey })} aria-label={t('Select {title}', { title: x.title })} /></label>
                <button type="button" className="mt-row-open" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || (phoneList && selection.selecting)) { toggle(x.id, { range: e.shiftKey }); return } onOpen?.(x.id) }} onContextMenu={(e) => menu.open(e, x)}>
                  {x.file && <span className="mt-row-file" title={t('Transcribed from {name}', { name: x.file.name })}><Icon name="wave" size={13} /></span>}
                  <span className="mt-row-main">
                    <b>{hit?.where === 'title' ? <Marked text={x.title} terms={hits.terms} /> : x.title}</b>
                    <span className="muted small">{timeOf(x.startedAt)} · {x.status === 'recording' ? t('recording') : x.status === 'paused' ? t('paused') : length(x.seconds)}{x.event?.attendees?.length ? ` · ${(x.event.attendees.length === 1 ? t('{n} person', { n: 1 }) : t('{n} people', { n: x.event.attendees.length }))}` : ''}{!place && x.folder ? <span className="mt-in"> · <Icon name="folder" size={10} /> {x.folder}</span> : null}{x.tags?.length ? <span className="mt-in mt-row-tags"> · <Icon name="tag" size={10} /> {x.tags.slice(0, 2).map((y) => y.name).join(', ')}{x.tags.length > 2 ? ` +${x.tags.length - 2}` : ''}</span> : null}{x.parts ? <span className="mt-in mt-nparts"> · <Icon name="layers" size={10} /> {t('{n} parts', { n: x.parts.length })}</span> : null}{x.mergeHint ? <span className="mt-in mt-rest" title={t('Open it to merge them into one meeting')}> · <Icon name="branch" size={10} /> {t('The rest of {title}', { title: x.mergeHint.title })}</span> : null}</span>
                    {hit?.snippet && <span className="mt-hit small"><b>{hit.where === 'transcript' ? `${hit.who} ${hit.t}` : t(WHERE[hit.where])}</b> <Marked text={hit.snippet} terms={hits.terms} /></span>}
                  </span>
                  {x.status === 'recording' && <span className="rec-dot" aria-label={t('Recording')} />}
                  {x.status === 'transcribing' && <span className="muted small">{x.file ? t('transcribing…') : t('finishing…')}</span>}
                  {x.hasSummary && <Icon name="sparkle" size={13} className="muted" />}
                </button>
                {whole && <button type="button" className="mt-partof" onClick={() => onOpen?.(whole.id)} title={t('Part of "{title}", a combined meeting. Click to open it.', { title: whole.title })}><Icon name="layers" size={10} /> <span>{whole.title}</span></button>}
              </div>
            )
          })}
        </section>
      ))}
      <BulkBar selection={selection} list={all} onOpen={onOpen} />
      {menu.msg && <p className={`small ${menu.msg.error ? 'error-text' : 'muted'}`} role="status">{menu.msg.text}{menu.msg.act && <> <button type="button" className="link-btn" onClick={menu.msg.act.run}>{menu.msg.act.label}</button></>}</p>}
      {menu.node}
      </>}
    </div>}
    </div>
  )
}

// One line of the transcript: who, when, what. Edit it in place; a line you edited, one meeting
// memory or the cleanup fixed, one with the call's words cut out of it (your mic heard the call), or
// one the cleanup left out says what was heard (and an edit or a fix can be undone). Click who said
// it to name them. me: your name, for your lines (You until Settings has it).
const markOf = (l) => (l.edited ? [tx('edited'), tx('Heard: {text}')]
  : l.dropped ? [tx('left out'), tx("Left out by the cleanup: nobody said it, or it's the call heard by your mic. Heard: {text}")]
    : l.cleaned ? [tx('cleaned up'), tx('Fixed by the cleanup, from what the meeting is about. Heard: {text}')]
      : l.fixed ? [tx('fixed'), tx('Heard: {text}')]
        : l.trimmed ? [tx('trimmed'), tx('Your mic heard the call too, so what they said is left out of your line. Heard: {text}')] : null)
// Who said a line, as it shows: a name, you, a voice told apart, else Them or You; a file's line
// nobody's named yet is a speaker's (server/meetings.js speaker).
const whoSaid = (l, me) => l.name || (l.me ? me || t('You') : l.voice ? t('Speaker {n}', { n: l.voice }) : l.file ? t('Speaker') : l.src === 'them' ? t('Them') : me || t('You'))
// With a video of the screen (player.jsx): its time plays the video from there (onPlay), and while
// the video's beside it (playing) so does a click on the line; now: it's being said in the video.
// Drawn again only when what it shows changes: an hour's transcript has a thousand of them, and the
// page looks at the meeting every second and a half while it records (meetingpoll.js keeps each line
// that didn't change the same).
const Line = memo(function Line({ l, id, me, onSaved, onError, onWho, onPlay, playing = false, now = false, cited = false }) {
  const [edit, setEdit] = useState(null)
  const [note, setNote] = useState(null) // a note at this line's time, while it's written
  // Tapped (a phone, where nothing hovers): its Add a note and Edit show, until it's tapped again.
  const [open, setOpen] = useState(false)
  const put = async (text) => {
    try { await api(`/meetings/${encodeURIComponent(id)}/lines`, { method: 'PATCH', body: { key: l.key, text } }); setEdit(null); onSaved() } catch (e) { onError(e.message) }
  }
  const unclean = async () => {
    try { await api(`/meetings/${encodeURIComponent(id)}/cleanup/undo`, { method: 'POST', body: { key: l.key } }); onSaved() } catch (e) { onError(e.message) }
  }
  const mark = markOf(l)
  const addNote = async () => {
    if (!note?.trim()) { setNote(null); return }
    try { await api(`/meetings/${encodeURIComponent(id)}/note`, { method: 'POST', body: { text: note, at: l.t0 } }); setNote(null); onSaved() } catch (e) { onError(e.message) }
  }
  return (
    <div className={`mt-line src-${l.src}${l.edited ? ' edited' : ''}${l.dropped ? ' dropped' : ''}${open ? ' open' : ''}${now ? ' now' : ''}${cited ? ' cited' : ''}${playing && onPlay ? ' plays' : ''}`} data-cited={cited ? '' : undefined} onClick={(e) => {
      if (e.target.closest('button, input, textarea, a') || window.getSelection()?.toString()) return
      if (playing && onPlay && edit == null && note == null) onPlay(l.t0)
      if (l.key) setOpen((o) => !o)
    }}>
      <button type="button" className={`mt-who${l.name ? ' named' : ''}${l.guess ? ' guess' : ''}`} disabled={!l.key || !onWho} onClick={(e) => onWho?.(e, l)}
        title={l.name ? (l.byVoice ? t('{name}: known by their voice. Click to change', { name: l.name }) : l.guess ? t('{name}: worked out from the meeting. Click to change', { name: l.name }) : t('{name}. Click to change', { name: l.name })) : l.voice && !l.me ? t('Speaker {n}, told apart by voice. Click to name them, once for all their lines', { n: l.voice }) : t('Who said it? Click to name them')}>{whoSaid(l, me)}</button>
      {onPlay
        ? <button type="button" className="mt-t mt-t-play" onClick={() => onPlay(l.t0)} aria-label={t('Play the video from {time}', { time: clock(l.t0) })} title={t('Play the video from {time}', { time: clock(l.t0) })}>{clock(l.t0)}</button>
        : <span className="mt-t">{clock(l.t0)}</span>}
      {l.key && edit == null && (
        <span className="mt-line-acts">
          {l.edited && <button type="button" className="link-btn small" onClick={() => put(null)} title={t('Heard: {text}', { text: l.heard })}>{t('Undo')}</button>}
          {!l.edited && (l.cleaned || l.dropped) && <button type="button" className="link-btn small" onClick={unclean} title={t('Heard: {text}', { text: l.heard })}>{l.dropped ? t('Restore') : t('Undo')}</button>}
          <button type="button" className="ghost-btn" onClick={() => setNote('')} aria-label={t('Add a note here')} title={t('Add a note at {time}', { time: clock(l.t0) })}><Icon name="plus" size={12} /></button>
          <button type="button" className="ghost-btn" onClick={() => setEdit(l.text)} aria-label={t('Edit this line')} title={t('Edit this line')}><Icon name="edit" size={12} /></button>
        </span>
      )}
      {edit != null ? (
        <span className="mt-text mt-line-edit">
          <textarea value={edit} onChange={(e) => setEdit(e.target.value)} autoFocus rows={Math.min(6, Math.ceil(edit.length / 70) + 1)} aria-label={t('Line text')}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) { e.preventDefault(); put(edit) } if (e.key === 'Escape') setEdit(null) }} />
          <span className="mt-line-edit-acts"><button type="button" className="btn small primary" onClick={() => put(edit)}>{t('Save')}</button><button type="button" className="ghost-btn" onClick={() => setEdit(null)}>{t('Cancel')}</button></span>
        </span>
      ) : (
        <span className="mt-text">{l.text}{mark && <span className="mt-fixed" title={t(mark[1], { text: l.heard })}>{t(mark[0])}</span>}</span>
      )}
      {note != null && (
        <input className="mt-line-note" value={note} onChange={(e) => setNote(e.target.value)} autoFocus placeholder={t('A note at {time}, Enter to keep it', { time: clock(l.t0) })} aria-label={t('A note at {time}', { time: clock(l.t0) })}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addNote() } if (e.key === 'Escape') setNote(null) }} onBlur={() => { if (!note.trim()) setNote(null) }} />
      )}
    </div>
  )
})

// The transcript's lines, with its sections, the screen's pictures and your stamped notes where they
// happened: drawn again only when one of them, or what they do, changes, not each time the meeting's
// page is (every look at it while it records, and the window's own changes).
const Timeline = memo(function Timeline({ timeline, id, me, onSaved, onError, onWho, onPlay, playing, nowLine, onOpenPic, citedLine = null }) {
  return timeline.map((x, i) => (x.k === 'line'
    ? <Line key={x.l.key || `${x.l.t0}-${x.l.src}-${i}`} l={x.l} id={id} me={me} onSaved={onSaved} onError={onError} onWho={onWho} onPlay={onPlay} playing={playing} now={x.l === nowLine} cited={x.l === citedLine} />
    : x.k === 'sec'
      ? <SectionHead key={`sec-${x.i}-${x.s.t}`} id={id} s={x.s} i={x.i} onChange={onSaved} onError={onError} />
      : x.k === 'pic'
        ? <Picture key={`pic-${x.c.id}`} id={id} c={x.c} onOpen={() => onOpenPic(x.c)} onChange={onSaved} onError={onError} />
        : <div key={`note-${x.i}`} className="mt-mark"><Icon name="edit" size={11} /><span className="mt-t">{clock(x.n.t)}</span><span>{x.n.text}</span></div>))
})

// Your notes stamped with a time ("- [12:04] ..."), from a quick note or a note on a line.
const STAMP = /^\s*[-*]\s*\[((?:\d+:)?\d{1,2}:\d{2})\]\s+(.+)$/
const secs = (c) => c.split(':').map(Number).reduce((a, b) => a * 60 + b, 0)
const stamped = (notes) => String(notes || '').split('\n').map((x) => STAMP.exec(x)).filter(Boolean).map((x) => ({ t: secs(x[1]), text: x[2] }))
// The pictures your notes show ("![...](captures/...)").
const inNotes = (notes) => [...String(notes || '').matchAll(/!\[[^\]]*\]\(<?(captures\/[^)\s>]+)>?\)/g)].map((x) => x[1])

// Where a section starts in the transcript (New section, while it recorded): its name, changed in
// place, and x to take it out (what was said in it goes to the one before).
function SectionHead({ id, s, i, onChange, onError }) {
  const [name, setName] = useState(null)
  const cancel = useRef(false)
  const save = async () => {
    if (name == null) return
    if (cancel.current || !name.trim() || name.trim() === s.title) { cancel.current = false; setName(null); return }
    try { await api(`/meetings/${encodeURIComponent(id)}/sections/${i}`, { method: 'PATCH', body: { title: name } }); setName(null); onChange() } catch (e) { onError(e.message) }
  }
  const remove = async () => { try { await undoable(() => api(`/meetings/${encodeURIComponent(id)}/sections/${i}`, { method: 'DELETE' }), { text: t('Removed {name}.', { name: s.title }), back: t('{title} is back.', { title: s.title }), changed: () => onChange() }) } catch (e) { onError(e.message) } }
  return (
    <div className="mt-sec">
      <Icon name="flag" size={12} />
      {name != null
        ? <input value={name} onChange={(e) => setName(e.target.value)} autoFocus aria-label={t('Section name')} maxLength={120} onKeyDown={(e) => { if (e.key === 'Escape') cancel.current = true; if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} onBlur={save} />
        : <button type="button" className="mt-sec-name" onClick={() => setName(s.title)} title={t('Click to rename')}>{s.title}</button>}
      <span className="mt-t">{clock(s.t)}</span>
      <span className="mt-grow" />
      <button type="button" className="ghost-btn" onClick={remove} aria-label={t('Remove {name}', { name: s.title })} title={t('Remove this section. What was said in it goes to the section before.')}><Icon name="x" size={12} /></button>
    </div>
  )
}

// A picture of the screen in the transcript, at its time: the words read on it, and its note.
function Picture({ id, c, onOpen, onChange, onError }) {
  const [note, setNote] = useState(null)
  const cancel = useRef(false)
  // Saved when the box loses focus (Enter does that); Escape leaves it as it was.
  const save = async () => {
    if (note == null) return
    if (cancel.current || note === c.note) { cancel.current = false; setNote(null); return }
    try { await api(`/meetings/${encodeURIComponent(id)}/captures/${c.id}`, { method: 'PATCH', body: { note } }); setNote(null); onChange() } catch (e) { onError(e.message) }
  }
  const keepDays = useKeepDays()
  const remove = async () => { if (!keepDays && !window.confirm(t('Remove this picture from the meeting?'))) return; try { await takenOut(() => api(`/meetings/${encodeURIComponent(id)}/captures/${c.id}`, { method: 'DELETE' }), { text: t('Picture removed.'), back: t('The picture is back.') }, onChange) } catch (e) { onError(e.message) } }
  return (
    <figure className="mt-pic">
      <button type="button" className="mt-pic-img" onClick={onOpen} aria-label={t('The screen at {time}, larger', { time: clock(c.t) })}><img src={pictureUrl(id, c)} alt={c.note || t('The screen at {time}', { time: clock(c.t) })} loading="lazy" /></button>
      <figcaption>
        <span className="mt-t">{clock(c.t)}</span>
        {note != null
          ? <input value={note} onChange={(e) => setNote(e.target.value)} autoFocus placeholder={t('What it shows')} aria-label={t('A note on this picture')} onKeyDown={(e) => { if (e.key === 'Escape') cancel.current = true; if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur() }} onBlur={save} />
          : <button type="button" className="mt-pic-note" onClick={() => setNote(c.note || '')} title={t('Add a note on what it shows')}>{c.note || (c.kind === 'auto' ? t('The screen changed') : t('Captured'))}{c.source ? <small> · {c.source}</small> : null}</button>}
        <span className="mt-grow" />
        {c.read === 'reading' && <small className="muted">{t('Reading it…')}</small>}
        <CropButton id={id} c={c} onChange={onChange} onError={onError} />
        <button type="button" className="ghost-btn" onClick={remove} aria-label={t('Remove this picture')} title={t('Remove')}><Icon name="trash" size={12} /></button>
      </figcaption>
      {c.text && <details className="mt-pic-text"><summary className="small muted">{t('The words on it')}</summary><p className="small">{c.text}</p></details>}
    </figure>
  )
}

const modelName = (models, id) => models?.find((x) => x.id === id)?.label || id

// A menu's choices as a list in a dialog, each a whole row to tap (a phone): the same items as
// the menu ({ icon, label, run } or 'sep').
function PickSheet({ title, items, onClose }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="mt-pick-list" role="menu" aria-label={title}>
        {items.filter(Boolean).map((it, i) => (it === 'sep' ? <div key={i} className="mt-pick-sep" role="separator" />
          : <button key={i} type="button" role="menuitem" className={`mt-pick-opt${it.danger ? ' danger' : ''}`} onClick={() => { onClose(); it.run() }}><Icon name={it.icon || 'dot'} size={16} /><span>{it.label}</span></button>))}
      </div>
    </Dialog>
  )
}

// The summary split around its action items, so each item gets its own Start an agent and To Chief
// of Staff, and Send action items to Chief of Staff goes right under them: under ## Action items, or
// the first heading with a checklist when the notes are in another language (as the server finds
// them). head: before them; heading: theirs; items: the section as written; tail: after. n: how many.
function atActions(summary) {
  const parts = String(summary || '').split(/\n(?=##\s)/)
  let i = parts.findIndex((x) => /^\s*##\s*Action items/i.test(x))
  if (i < 0) i = parts.findIndex((x) => /^\s*##\s/.test(x) && /^\s*[-*]\s*\[[ xX]\]/m.test(x))
  const n = i < 0 ? 0 : (parts[i].match(/^\s*[-*]\s*\[ \]/gm) || []).length
  if (!n) return null
  const [heading, ...body] = parts[i].replace(/^\s+/, '').split('\n')
  return { head: parts.slice(0, i).join('\n'), heading, items: body.join('\n'), tail: parts.slice(i + 1).join('\n'), n }
}

// What a summary was written from (the server's summaryFrom), each opening where it is.
// What the meeting proposed to its projects' memory (server/projmemory.js fromMeeting), one quiet
// line under the summary, with Look over (To Keep); or why it couldn't. Nothing for a meeting with no
// project tag.
function MemoryLine({ memory }) {
  if (!memory) return null
  if (memory.error && !memory.projects?.length) return <p className="muted small mt-memline" data-memory-line role="status"><Icon name="book" size={12} /> {t("Project Memory couldn't be written: {error}", { error: memory.error })}</p>
  return (memory.projects || []).map((r) => {
    const n = r.decisions + r.owners
    const parts = [r.decisions && (r.decisions === 1 ? t('1 decision') : t('{n} decisions', { n: r.decisions })), r.owners && (r.owners === 1 ? t('1 owner') : t('{n} owners', { n: r.owners }))].filter(Boolean)
    return (
      <p key={r.id} className="muted small mt-memline" data-memory-line={r.name} role="status">
        <Icon name="book" size={12} />{' '}
        {r.error ? t("{name}'s memory couldn't be written: {error}", { name: r.name, error: r.error })
          : n ? <>{t("{what} proposed to {name}'s memory", { what: parts.join(t(' and ')), name: r.name })}{memory.noTranscript ? ` ${t('(no transcript to cite)')}` : ''} · <button type="button" className="link-btn" onClick={() => openToKeep(`p.${r.id}`)}>{t('Look over')}</button></>
            : r.refused || r.same ? t("Nothing new for {name}'s memory: what this meeting decided was kept or dropped before.", { name: r.name })
              : t("No decisions, or owners with dates, to propose to {name}'s memory.", { name: r.name })}
      </p>
    )
  })
}

function WrittenFrom({ from, onView }) {
  const chips = [
    from.notes > 0 && { key: 'notes', label: `${t('Your notes')} · ${from.notes}`, view: 'mine', mine: true },
    from.screen > 0 && { key: 'screen', label: `${t('The screen')} · ${from.screen}`, view: 'files' },
    from.pictures > 0 && { key: 'pictures', label: `${t('Pictures')} · ${from.pictures}`, view: 'files' },
    from.files > 0 && { key: 'files', label: `${t('Files')} · ${from.files}`, view: 'files' },
    from.invite && { key: 'invite', label: t('The invite') },
    from.parts ? { key: 'parts', label: `${t('Meetings')} · ${from.parts}`, view: 'parts' } : { key: 'transcript', label: t('Transcript'), view: 'transcript' },
  ].filter(Boolean)
  if (chips.length < 2 && !from.parts) return null // the transcript alone: nothing to point out
  return (
    <p className="mt-from small" data-from={chips.map((c) => c.key).join(' ')}>
      <span className="muted">{t('Written from')}</span>
      {chips.map((c) => (c.view
        ? <button key={c.key} type="button" className={`mt-from-chip${c.mine ? ' mine' : ''}`} onClick={() => onView(c.view)}>{c.label}</button>
        : <span key={c.key} className="mt-from-chip">{c.label}</span>))}
    </p>
  )
}

// The meeting, in a tab: a header like an agent's (its name, then when, how long, who and where
// its notes are saved, each changed or opened in place; its state, the views, Save and the rest in
// ⋯), then the view: the summary, your notes, the transcript or its files, with the transcript
// beside the first three on a wide screen. Each has its own Copy. While it records, your notes stay
// in view whatever else you look at: beside it on a wide screen, above it on a phone.
// Board: AI Assist's live board, a beta feature (board.jsx), there once the server says how it is.
// A combined meeting (several as one) has its summary, your notes on it and the meetings in it.
// Smart Summary: a document to send as it is, written once by AI Assist (smart.jsx), once it ends:
// the Summary view's other half (SummaryHalves), so the views' row keeps its room (the header's
// name, when and who, a phone's 44 px targets), and the row's Summary stays lit on either.
const VIEWS = [['summary', 'sparkle', tx('Summary')], ['assist', 'bulb', tx('Suggestions')], ['board', 'shapes', tx('Board')], ['mine', 'edit', tx('My notes')], ['transcript', 'chat', tx('Transcript')], ['video', 'video', tx('Video')], ['parts', 'layers', tx('Meetings')], ['files', 'paperclip', tx('Files')]]
// The kinds of meeting the summary's Template picks from (server meetings.js KINDS), by their names
// in the packs: the server's own are in English.
const KIND_NAMES = { general: tx('Any meeting'), one_on_one: tx('1:1'), standup: tx('Standup'), customer: tx('Customer call'), interview: tx('Interview'), brainstorm: tx('Brainstorm') }
// The least the meeting's name (with its icon) keeps in the header before the views go to icons.
const TITLE_ROOM = 140
const WHO_ROOM = 120 // of the names of who was there, a first name and some
// Resume recording is offered in the header for this long after a meeting ended (stopped by
// mistake, or by itself); after, it's in ⋯.
const RESUME_MS = 4 * 3600e3
const here = onThisComputer
const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+/, '~')
// For <input type="datetime-local">: the time where you are.
const localInput = (iso) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) }

// A meeting that isn't there any more (deleted, here or on another device, or merged into another)
// while its tab was open, or opened from a link to it: said, with the way on, rather than the
// meeting as it was or Loading… for ever.
function MeetingGone({ id, list, onBack }) {
  useEffect(() => { refetch('/meetings') }, [])
  const into = (list?.meetings || []).find((x) => (x.merged || []).some((y) => y.id === id))
  return (
    <div className="mt-view">
      <div className="mt-page">
        <div className="mt-gone" role="status">
          <p><b>{t("This meeting isn't here any more.")}</b> {into ? t('It was merged into {title}.', { title: into.title }) : t('It was deleted, here or on another of your devices.')}</p>
          <div className="mt-gone-acts">
            {into && <button type="button" className="btn small primary" onClick={() => { onBack?.(); openMeeting(into.id) }}>{t('Open it')}</button>}
            <button type="button" className="btn small" onClick={() => onBack?.()}>{t('All meetings')}</button>
            {!into && list?.deleted > 0 && <button type="button" className="btn small" onClick={() => { onBack?.(); openDeleted() }}><Icon name="trash" size={12} /> {t('Recently Deleted')}</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

// The Summary view's two halves, the summary and the Smart Summary, side by side over it.
function SummaryHalves({ on, onPick }) {
  return (
    <div className="sm-halves" role="tablist" aria-label={t('Summary')}>
      {[['summary', 'sparkle', tx('Summary')], ['smart', 'doc', tx('Smart Summary')]].map(([v, icon, label]) => (
        <button key={v} type="button" role="tab" data-half={v} aria-selected={on === v} className={on === v ? 'on' : ''} onClick={() => onPick(v)}><Icon name={icon} size={13} /> {t(label)}</button>
      ))}
    </div>
  )
}

// The summary wasn't written because there's no model here at all: what to set up, not Try again
// (nothing to try it with) or another model (there isn't one). An agent first, for the plan you may
// already pay for, as New says (Home.jsx); then write it from here.
function NoModelYet({ saved, onAgain }) {
  const [kinds, setKinds] = useState(null)
  useEffect(() => { api('/agent-kinds').then(setKinds, () => setKinds([])) }, [])
  const agents = <button type="button" className="link-btn" onClick={() => openSettings('agents')}>{kinds?.length ? t('Sign in to an agent') : t('Install an agent')}</button>
  const addKey = <button type="button" className="link-btn" onClick={() => openSettings('providers')}>{t('add an API key')}</button>
  const again = <button type="button" className="link-btn" onClick={onAgain}>{t('write it')}</button>
  return (
    <div className="mt-sumerr mt-nomodel" role="status">
      <p className="small"><b>{t('The summary wasn\'t written: there\'s no model on this computer to write it with yet.')}</b></p>
      <p className="muted small">{saved ? t('Your notes and the transcript are kept and saved.') : t('Your notes and the transcript are kept.')} {tn('{agents} to use the plan you already pay for (Claude Code with Claude, Codex with ChatGPT), or {add}, then {again}.', { agents, add: addKey, again })}</p>
    </div>
  )
}

// The view a meeting was on as its board was opened, for coming back to it from there.
const viewBefore = new Map()

export function MeetingPage({ id, onBack }) {
  const m = useMeetings()
  const live = m?.rec?.id === id
  // Stopped from this window: "Stopping…" until its page has it from the server stopped, rather than
  // that it's recording in another window (the server has it recording until its last words are in).
  // A stop the server never takes shows it recording again after 10 s, with Stop.
  const [endingId, setEndingId] = useState(null)
  const ending = endingId === id || m?.stopping === id
  // (Its transcript and pictures as what changed since the last look: meetingpoll.js.)
  const { data, refresh, errorCode } = useMeeting(id, live || ending ? 1500 : 4000)
  useEffect(() => { if (m?.stopping === id) setEndingId(id) }, [m?.stopping, id])
  useEffect(() => {
    if (!ending) return
    if (data && data.status !== 'recording' && data.status !== 'paused') { setEndingId(null); return }
    if (m?.stopping === id) return
    refresh()
    const t = setTimeout(() => setEndingId(null), 10_000)
    return () => clearTimeout(t)
  }, [ending, data?.status, m?.stopping, id]) // eslint-disable-line react-hooks/exhaustive-deps
  useCropping(id, data, refresh)
  const { data: list } = usePoll('/meetings', 60_000)
  const models = useChatModels()
  // No model at all (no agent signed in, no key, none on this computer): what needs one isn't offered,
  // and one line says what it takes.
  const noModel = models?.length === 0
  const agentsHere = useAgentsHere(noModel)
  // The phone layout (App.jsx): the header keeps to the name and the views, and when it was, who
  // was there and where it's saved go at the top of the page, scrolling with it. One column, even
  // on a phone on its side, which has the width for two but not the height.
  const phone = !useMedia('(min-width: 900px)')
  const wide = useMedia('(min-width: 761px)') && !phone
  const touch = useMedia('(pointer: coarse)')
  // A touch screen or a narrow one: who said a line is picked from a list, not a small menu.
  const sheet = touch || !wide
  const [view, setView] = useState(null) // summary | assist | board | mine | transcript | files
  const [showLeft, setShowLeft] = useState(false) // the lines the cleanup left out, shown
  const [calWhy, setCalWhy] = useState(null) // why the calendar couldn't be read: calendarAccess, ...
  const [calAgain, setCalAgain] = useState(0)
  const [split, setSplit] = usePersisted('cc-mt-split', true) // the transcript beside the view (wide)
  // Your notes as you type them, saved by itself until the server has them (notesaver.js).
  const { text: notes, unsaved, why: unsavedWhy } = useNotes(id, data)
  const [title, setTitle] = useState(null)
  const [when, setWhen] = useState(null) // the date and time, while it's changed
  const [people, setPeople] = useState(null) // who was there, while it's changed
  const [tagging, setTagging] = useState(false) // ⋯'s Add a tag…, the box open
  // On a phone a meeting opens on what it's for (Pause and Stop, or its summary): its details and the
  // summary's controls are under one row over it, opened by a tap (and by ⋯'s Add a tag…, whose box is in there).
  const [topOpen, setTopOpen] = useState(false)
  useEffect(() => setTopOpen(false), [id])
  useEffect(() => { if (tagging) setTopOpen(true) }, [tagging])
  const [opts, setOpts] = useState(null) // { language, model, kind } for the next summary
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const [menu, setMenu] = useState(false)
  const [fix, setFix] = useState(null) // { from } while fixing a word
  const [sel, setSel] = useState(null) // { text, top, left }: words picked in the transcript
  const [dialog, setDialog] = useState(null) // 'again' | 'calendar' | 'delete' | 'folder' | 'add' | 'merge' | 'share' | 'export'
  const [micErr, setMicErr] = useState(null) // Resume recording, and macOS is blocking the mic
  const [whoAt, setWhoAt] = useState(null) // { x, y, l }: the menu for who said a line
  const [naming, setNaming] = useState(null) // { l, name }: a name typed for a line
  const [events, setEvents] = useState(null) // calendar events around when it was recorded
  const [evMenu, setEvMenu] = useState(null) // { x, y, others }
  const [tw, setTw] = usePersisted('cc-mt-transcript-w', 0) // the transcript's width, once dragged
  const [big, setBig] = useState(null) // the picture shown full size (an index in pics)
  const [dropping, setDropping] = useState(false)
  const [playFrom, setPlayFrom] = useState(null) // { t, n }: a line's time, for the video to play from
  // A minute it was opened at (openMeeting's at: a source in project memory): that line, marked.
  const [citeAt, setCiteAt] = useState(null)
  const [playAt, setPlayAt] = useState(null) // where in the meeting the video is
  const [reduceAsk, setReduceAsk] = useState(null) // { n }: Reduce size opened from its details
  const [editMine, setEditMine] = useState(false) // your notes as you typed them, over them filled in
  const [history, setHistory] = useState(false) // History: earlier versions of the notes and summary
  const [follow, setFollow] = useState(false) // the follow-up email: open, or 'new' (drafted as it opens)
  const templates = useTemplates().data?.templates || []
  const mineRef = useRef(null)
  const colsRef = useRef(null)
  const pageRef = useRef(null)
  const listRef = useRef(null)
  const tRef = useRef(null)
  const pinned = useRef(true)
  // What was last sent for the name, the time and who: a change is compared with that, not with
  // the page's copy of the meeting, which can be a moment behind.
  const sent = useRef({})
  const focused = useRef(null) // the meeting whose notes got the cursor as it recorded
  const atNotesEnd = useRef(null) // the meeting whose notes were opened at their end
  const wasRecording = useRef(false)
  const wasWriting = useRef(false)
  // A panel too short for the columns to keep room to read in (a small window, the Agents panel
  // under it): the page flows as one instead (meetings.css .mt-page.flow). A phone's flows already.
  const [flow, setFlow] = useState(false)
  const loaded = !!data
  useEffect(() => {
    const el = pageRef.current
    if (!el || phone || typeof ResizeObserver === 'undefined') { setFlow(false); return }
    const ro = new ResizeObserver(() => setFlow(el.clientHeight > 0 && el.clientHeight < 440))
    ro.observe(el)
    return () => ro.disconnect()
  }, [loaded, phone])
  // The views by their icons alone (their names in their tooltips) once the meeting's name would be
  // squeezed out of the header: in a longer language (German, French) or a narrower window, before
  // the pane's own width says so (styles.css, at 880 px), as the header has more in it than most.
  // Their names come back once there's room for them and the meeting's name.
  // On a phone (meetings.css): each view with its name under its icon while they all fit; when they
  // would with AI Assist up beside ⋯, it goes there (aiUp). Where they don't even then (a video,
  // Suggestions and the Board besides the rest; a narrow phone), the one you're on keeps its name and
  // the others are their icons, a whole 44 px each, with AI Assist up when it takes its room for
  // that. Worked out from the names, whichever is picked, so nothing moves as you go from one to the
  // next. On a phone on its side the views are beside the meeting's name, by their icons once names
  // don't fit. Looked at again as the phone turns, or the views change.
  const [tight, setTight] = useState(false)
  const [aiUp, setAiUp] = useState(false)
  // Resume recording in a word, and with tight by its icon alone.
  const [tighter, setTighter] = useState(false)
  const tighterAt = useRef(0) // how wide the header has to be for its words again
  const tightAt = useRef(0) // how wide the header has to be for both (a phone: { w, n }, as it was)
  const phoneViews = useCallback(() => {
    const head = pageRef.current?.parentElement?.querySelector(':scope > .pane-head')
    const seg = head?.querySelector('.seg')
    const w = head?.clientWidth
    if (!seg || !w) return
    const n = seg.children.length
    const now = head.parentElement.classList
    if (!matchMedia('(orientation: landscape) and (max-height: 520px)').matches) {
      const hs = getComputedStyle(head)
      const room = w - parseFloat(hs.paddingLeft) - parseFloat(hs.paddingRight) - 8
      const pen = document.createElement('canvas').getContext('2d')
      pen.font = `500 11px ${getComputedStyle(seg).fontFamily}`
      const names = [...seg.children].map((b) => Math.ceil(pen.measureText(b.textContent.trim()).width) + 1)
      const all = names.reduce((s, x) => s + Math.max(44, x + 8), 0)
      const one = (n - 1) * 44 + Math.max(...names) + 8
      const named = all <= room
      setTight(!named)
      setAiUp(named ? all > room - 50 : one > room - 50)
      return
    }
    if (tightAt.current && (w > tightAt.current.w || n < tightAt.current.n)) { tightAt.current = 0; setTight(false); setAiUp(false) } else if (!now.contains('tight')) {
      if ([...seg.querySelectorAll(':scope > button > span')].some((s) => s.scrollWidth > s.clientWidth + 1)) { tightAt.current = { w, n }; setTight(true) }
    } else if (!now.contains('ai-up') && [...seg.children].some((b) => b.offsetWidth < 44)) { tightAt.current = { w, n }; setAiUp(true) }
  }, [])
  useLayoutEffect(() => { if (phone) phoneViews() })
  useEffect(() => {
    const head = pageRef.current?.parentElement?.querySelector(':scope > .pane-head')
    const title = head?.querySelector('.pane-title')
    tightAt.current = 0
    tighterAt.current = 0
    setTight(false)
    setTighter(false)
    setAiUp(false)
    if (!title || typeof ResizeObserver === 'undefined') return
    // (Looked at again once the views are icons: a name still at its narrowest hasn't changed its
    // width, so nothing else says so.)
    let again = 0
    const look = phone ? phoneViews : () => {
      const w = head.clientWidth
      if (!w) return
      // Who was there, readable under the name, comes before the views' words too: they have icons.
      const who = title.querySelector('.mt-people > span')
      const room = Math.max(TITLE_ROOM, who ? who.getBoundingClientRect().left - title.getBoundingClientRect().left + Math.min(WHO_ROOM, who.scrollWidth) + 8 : 0)
      if (!tightAt.current && title.clientWidth < room) { tightAt.current = w + room - title.clientWidth; setTight(true); again = requestAnimationFrame(look); return }
      if (tightAt.current && w >= tightAt.current) { tightAt.current = 0; setTight(false) }
      // The name itself, without its icon: Resume recording's words give way to it before the views' do.
      const name = title.querySelector('.pane-titles')?.clientWidth ?? TITLE_ROOM
      if (!tighterAt.current && name < TITLE_ROOM) { tighterAt.current = w + TITLE_ROOM - name; setTighter(true) } else if (tighterAt.current && w >= tighterAt.current) { tighterAt.current = 0; setTighter(false) }
    }
    const ro = new ResizeObserver(look)
    ro.observe(head)
    ro.observe(title)
    return () => { ro.disconnect(); cancelAnimationFrame(again) }
  }, [loaded, phone, phoneViews])
  // Voices in a room: whether they can be told apart here, and Who spoke's answer once it's done.
  const { data: vst } = usePoll(data ? '/meetings/voices' : null, 60_000)
  const told = useRef(null) // when Who spoke was asked: the voices' time before
  useEffect(() => {
    if (!told.current || !data || data.voicesWork) return
    if ((data.voices?.at || null) === told.current.at) return
    told.current = null
    const n = data.voices?.speakers || 0
    setMsg({ text: n >= 2 ? t('Told {n} voices apart. Click Speaker on a line to name them, once for all their lines.', { n }) : t('Only one voice was heard clearly, so the lines stay as they are.') })
  }, [data?.voicesWork, data?.voices?.at]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setCiteAt(takeAt(id)) }, [id])
  useEffect(() => { const on = (e) => { if (e.detail?.id === id && e.detail.at != null) { const at = takeAt(id); if (at != null) setCiteAt(at) } }; window.addEventListener('bridge-open-meeting', on); return () => window.removeEventListener('bridge-open-meeting', on) }, [id])
  useEffect(() => { setTitle(null); setWhen(null); setPeople(null); setView(viewBefore.get(id) || null); viewBefore.delete(id); setOpts(null); setSel(null); setMenu(false); setWhoAt(null); setNaming(null); setPlayFrom(null); setPlayAt(null); setReduceAsk(null); setEditMine(false); setHistory(false); setFollow(false); sent.current = {} }, [id])
  const viewRef = useRef(null)
  viewRef.current = view
  useEffect(() => { const on = () => { if (viewRef.current) viewBefore.set(id, viewRef.current) }; window.addEventListener('bridge-open-board', on); return () => window.removeEventListener('bridge-open-board', on) }, [id])
  // While it records, your notes are in view whatever else is (pinned); after, it leads with the
  // summary again, whatever was picked while it recorded (unless you're still writing your notes).
  const isRecording = data?.status === 'recording' || data?.status === 'paused'
  useEffect(() => {
    if (wasRecording.current && !isRecording) setView(mineRef.current && document.activeElement === mineRef.current ? 'mine' : null)
    wasRecording.current = isRecording
  }, [isRecording])
  // Long notes, opened while it records: at their end, where you write next, not at their first line.
  const notesHere = data?.notes != null
  useEffect(() => {
    const el = mineRef.current
    if (!isRecording || !notesHere || !el || atNotesEnd.current === id) return
    atNotesEnd.current = id
    el.scrollTop = el.scrollHeight
  }, [isRecording, notesHere, id])
  // Your notes after the meeting are as tall as what's in them (meetings.css field-sizing), also
  // where the browser can't do that by itself.
  useLayoutEffect(() => {
    const el = mineRef.current
    if (!el || window.CSS?.supports?.('field-sizing', 'content')) return
    if (isRecording) el.style.height = ''
    else if (el.scrollHeight > el.clientHeight + 1) el.style.height = `${el.scrollHeight + 2}px`
  })
  // The cursor in your notes, ready to write, once as it records (not on a phone, where that would
  // bring up the keyboard over the meeting; nor while you're typing somewhere else).
  useEffect(() => {
    const el = mineRef.current
    if (!isRecording || !wide || touch || focused.current === id || !el || !el.offsetParent) return
    const a = document.activeElement
    if (a && a !== document.body && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return
    focused.current = id
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
  }, [isRecording, wide, touch, id, data?.notes != null]) // eslint-disable-line react-hooks/exhaustive-deps
  // Recorded without the calendar event it was for: the events around then, to take its people from.
  // Named after one while another was on too (back to back, or double-booked): the others, to say
  // it was one of those instead.
  const noPeople = !!data && !data.parts && !(data.event?.attendees || []).length
  const ofEvent = data?.event?.title ? `${data.event.title}|${data.event.start || ''}` : null
  // When the calendar can't be read (Bridge AI isn't allowed to yet), that's said, with Allow access.
  useEffect(() => {
    setEvents(null)
    setCalWhy(null)
    if (!noPeople && !ofEvent) return
    let on = true
    api(`/meetings/${encodeURIComponent(id)}/events`).then((r) => on && setEvents(r.events || [])).catch((e) => { if (on) { setEvents([]); setCalWhy(e.code || null) } })
    return () => { on = false }
  }, [id, noPeople, ofEvent, calAgain])
  const t0 = data ? Date.parse(data.startedAt) : 0
  const otherEvents = ofEvent ? (events || []).filter((ev) => `${ev.title}|${ev.start}` !== ofEvent && Date.parse(ev.start) - 10 * 60_000 <= t0 && Date.parse(ev.end) > t0) : []
  // (A template of your own picked for it is its Template: t:<id>.)
  useEffect(() => { if (data && !opts) setOpts({ language: data.summaryLanguage || 'auto', model: data.summaryModelPick || '', kind: data.template ? `t:${data.template.id}` : data.kind || 'general' }) }, [data, opts])
  // The transcript follows along while you're at its end, as it's written. After the meeting it's
  // there to be read: from its start.
  const writing = isRecording || data?.status === 'transcribing'
  useEffect(() => {
    const el = listRef.current
    if (el && pinned.current && writing) el.scrollTop = el.scrollHeight
    else if (el && wasWriting.current && !writing) el.scrollTop = 0
    wasWriting.current = writing
  }, [data?.transcript?.length, view, split, writing])
  // Another view, where the whole page scrolls (a phone, a short window): from its top, not from
  // as far down as the last one was.
  useEffect(() => {
    const page = pageRef.current, cols = colsRef.current
    if (!page || !cols) return
    if (page.scrollTop > cols.offsetTop) page.scrollTop = cols.offsetTop
    // While it records your notes are over it there: the one you picked comes up, if it's further down.
    const it = view && cols.querySelector(':scope > .mt-mynotes.pinned') && cols.querySelector(':scope > section:not(.pinned):not(.off)')
    if (!it) return
    const p = page.getBoundingClientRect(), r = it.getBoundingClientRect()
    const more = Math.min(r.bottom - p.bottom + 8, r.top - p.top - 8)
    if (more > 0 && (r.height < p.height || r.top - p.top > p.height / 2)) page.scrollTop += more
  }, [view])

  const editNotes = (v) => typeNotes(id, v, data?.notes || '')
  const patch = (body) => api(`/meetings/${encodeURIComponent(id)}`, { method: 'PATCH', body }).then(() => { refresh(); refetch('/meetings') }).catch((e) => setMsg({ error: true, text: e.message }))
  const saveTitle = () => { if (title != null && title.trim() && title !== (sent.current.title ?? data?.title)) { sent.current.title = title; patch({ title }) } }
  const saveWhen = () => {
    const v = when
    setWhen(null)
    if (!v || !Date.parse(v)) return
    const iso = new Date(v).toISOString()
    if (iso !== new Date(sent.current.startedAt ?? data.startedAt).toISOString()) { sent.current.startedAt = iso; patch({ startedAt: iso }) }
  }
  const savePeople = () => {
    const v = people
    setPeople(null)
    if (v == null) return
    const list = v.split(',').map((x) => x.trim()).filter(Boolean).join(', ')
    if (list !== (sent.current.people ?? (data.event?.attendees || []).join(', '))) { sent.current.people = list; patch({ people: list.split(', ') }) }
  }
  const act = async (name, fn) => {
    setBusy(name); setMsg(null)
    try { const r = await fn(); refresh(); return r } catch (e) { setMsg({ error: true, text: e.message }) } finally { setBusy(null) }
  }
  const summarize = () => act('summary', () => api(`/meetings/${encodeURIComponent(id)}/summary`, { method: 'POST', body: { kind: opts?.kind, model: opts?.model || undefined, language: opts?.language } }).then(() => setView('summary')))
  // A template of your own for it: its outline goes into your notes, and the summary looks for what it says.
  const pickTemplate = (tid) => act('template', async () => {
    const r = await api(`/meetings/${encodeURIComponent(id)}/template`, { method: 'POST', body: { id: tid } })
    setOpts(null)
    setMsg({ text: r.template ? t('Template: {name}. Its outline is in your notes, and the summary looks for what it says.', { name: templateName(r.template) }) : t('No template for this meeting.') })
  })
  // Your notes filled in from the transcript (again), each line kept as you typed it.
  const fillIn = () => act('fill', async () => { setView('mine'); setEditMine(false); await api(`/meetings/${encodeURIComponent(id)}/fill`, { method: 'POST' }) })
  const toChief = () => act('chief', async () => { const r = await api(`/meetings/${encodeURIComponent(id)}/chief`, { method: 'POST' }); setMsg({ text: chiefSaid(r) }); refetch(`/meetings/${encodeURIComponent(id)}/work`) })
  // Save: Bridge AI's version, over a note you changed too, with yours kept beside it (said).
  const save = () => act('save', async () => { const r = await api(`/meetings/${encodeURIComponent(id)}/save`, { method: 'POST' }); const to = r.files?.length > 1 ? t('Saved to {path} and its transcript', { path: tilde(r.file) }) : t('Saved to {path}', { path: tilde(r.file) }); setMsg({ text: r.kept?.length ? `${to}. ${t('Your changed version is kept beside it: {file}', { file: tilde(r.kept[0]).replace(/^.*[\\/]/, '') })}` : to }) })
  const reveal = () => act('reveal', () => api(`/meetings/${encodeURIComponent(id)}/reveal`, { method: 'POST' }))
  // As one file with its pictures in it, to share: Word or PDF (exporting.js).
  const exportAs = (format) => busy !== 'export' && act('export', () => exportAndSay(data, format, ({ text, error, act: a }) => setMsg({ text, error, act: a })))
  // A Word file or PDF beside your notes made before the meeting last changed (a screenshot since,
  // or made by an earlier version): made again by itself, or Save as Word again offered (exporting.js
  // freshen). On this computer, once it's done: as it opens, and again as it changes; never over
  // what something you asked for is saying. One look at a time, each after the last (one made
  // again by itself takes a moment).
  const busyNow = useRef(null)
  busyNow.current = busy
  const idNow = useRef(id)
  idNow.current = id
  const freshening = useRef(Promise.resolve())
  const exportsAt = data && onThisComputer() && Object.keys(data.exported || {}).length && !['recording', 'paused', 'transcribing'].includes(data.status)
    ? [id, data.status, data.title, data.summarizedAt, data.savedAt, (data.captures || []).map((c) => `${c.id}.${c.v || 0}`).join()].join('|') : null
  useEffect(() => {
    if (!exportsAt) return
    const m = data
    const here = () => idNow.current === m.id
    const tm = setTimeout(() => { freshening.current = freshening.current.then(() => here() && freshen(m, (x) => { if (here() && !busyNow.current) setMsg(x) }, exportAs)).catch(() => {}) }, 1500)
    return () => clearTimeout(tm)
  }, [exportsAt]) // eslint-disable-line react-hooks/exhaustive-deps
  // Every way to save it, the same from the header's download button as from ⋯.
  // The transcript alone, as text or subtitles (server/meetings.js transcriptFile): saved beside the
  // note on this computer, or to this device through the relay (a phone).
  const textAs = (format) => busy !== 'export' && act('export', async () => setMsg(await saveTranscript(id, format)))
  const said1 = (data?.transcript || []).some((l) => l.text && !l.dropped)
  // Export… (exportall.jsx): it as a zip with everything (its video too) or one document; once it's
  // recorded.
  const saveItems = [
    data && !['recording', 'paused'].includes(data.status) && { icon: 'export', label: t('Export…'), title: t('Its summary, transcript, notes, pictures and video, as a zip or one document'), run: () => setDialog('export') },
    data && !['recording', 'paused'].includes(data.status) && '-',
    { icon: 'download', label: t('Save as Markdown'), run: save },
    { icon: 'doc', label: t('Save as Word (.docx)'), run: () => exportAs('docx') },
    { icon: 'file', label: t('Save as PDF'), run: () => exportAs('pdf') },
    said1 && '-',
    said1 && { icon: 'file', label: t('Save the transcript as text (.txt)'), run: () => textAs('txt') },
    said1 && { icon: 'doc', label: t('Save the transcript as Markdown (.md)'), run: () => textAs('md') },
    said1 && { icon: 'video', label: t('Save as subtitles (.srt)'), run: () => textAs('srt') },
    said1 && { icon: 'video', label: t('Save as subtitles (.vtt)'), run: () => textAs('vtt') },
  ]
  const copy = async (text, done) => { try { await navigator.clipboard.writeText(text); setMsg({ text: done }) } catch { setMsg({ error: true, text: t("Couldn't copy") }) } }
  const remove = () => setDialog('delete')
  // Resume recording: this meeting again, from where it had got to. Why not is said (another one
  // recording, its last words still being transcribed, no mic).
  const resumeRec = async () => {
    setBusy('resume'); setMsg(null); setMicErr(null)
    try { await m.recordAgain(id); refresh() } catch (e) { if (e.code === 'mic') setMicErr(e); else setMsg({ error: true, text: e.message }) } finally { setBusy(null) }
  }
  // A combined meeting's meetings: one more, or one taken out (it stays as it is, on its own).
  const keepDays = list?.keepDays || null
  const addPart = (p) => act('parts', async () => { await api(`/meetings/${encodeURIComponent(id)}/parts`, { method: 'POST', body: { id: p.id } }); refetch('/meetings'); didPart(id, p, true) })
  const takeOut = (p) => {
    if (!keepDays && data.partList.length <= 2 && !window.confirm(t('With one meeting left, this combined meeting is separated: its combined summary and your notes on it go, and the meetings stay as they are. Take it out?'))) return
    act('parts', async () => {
      const r = await api(`/meetings/${encodeURIComponent(id)}/parts/${encodeURIComponent(p.id)}`, { method: 'DELETE' })
      refetch('/meetings')
      if (keepDays) didPart(id, p, false, r)
      if (r.separated) onBack?.()
    })
  }
  // Merged (the suggestion, or Merge with…): the meeting they're one of now, which says so (Merged)
  // with its summary being written or out of date. When that's the other one, this one has gone into
  // it, so it opens in this one's place.
  const merged = (r) => {
    didMerge(r)
    if (r.id === id) { refresh(); return }
    onBack?.()
    openMeeting(r.id)
  }
  const archive = (on) => act('archive', async () => { await api(`/meetings/${encodeURIComponent(id)}`, { method: 'PATCH', body: { archived: on } }); didArchive([data], { done: [id] }, on) })
  // Who said a line: a name (null: back to You or Them). The first one named offers the same name
  // for every line from the call (a call with one other person).
  const nameLine = (l, name) => act('who', async () => {
    await api(`/meetings/${encodeURIComponent(id)}/speakers`, { method: 'PATCH', body: { key: l.key, name } })
    const others = lines.filter((x) => x.src === 'them' && x.key !== l.key && !x.name).length
    setMsg(name && l.src === 'them' && others ? { text: t('{name} said that.', { name }), act: { label: t('{name} said all {n} lines from the call', { name, n: others + 1 }), run: () => act('who', async () => { const r = await api(`/meetings/${encodeURIComponent(id)}/speakers`, { method: 'PATCH', body: { key: l.key, name, all: true } }); setMsg({ text: t('{name} said {n} lines.', { name, n: r.named }) }) }) } } : null)
  })
  // In a room: a voice named once names every line of theirs (null: back to Speaker n).
  const nameVoice = (n, who) => act('who', async () => {
    await api(`/meetings/${encodeURIComponent(id)}/voices/${n}`, { method: 'PATCH', body: who })
    const k = lines.filter((x) => x.voice === n).length
    setMsg({ text: who.me ? t('That was you: {n} lines.', { n: k }) : who.name ? t('{name} said {n} lines.', { name: who.name, n: k }) : t('Back to Speaker {n}.', { n }) })
  })
  // Who spoke, in a room: the voices told apart (the model downloaded first, once), then named.
  const tellVoices = () => act('who', async () => {
    told.current = { at: data.voices?.at || null }
    const r = await api(`/meetings/${encodeURIComponent(id)}/voices`, { method: 'POST' })
    setMsg({ text: r.working?.state === 'downloading' ? t("Downloading the voice model ({mb} MB, once), then telling the voices apart. It all stays on this computer.", { mb: vst?.mb || 30 }) : t('Telling the voices apart, on this computer…') })
  })
  const nameAll = () => act('who', async () => {
    setMsg({ text: t('Working out who said each line from the call…') })
    const r = await api(`/meetings/${encodeURIComponent(id)}/speakers`, { method: 'POST', body: { model: opts?.model || undefined } })
    setMsg({ text: r.named ? t("Named who said {n} of the {total} lines from the call. A line it couldn't place stays Them; click a name to change it.", { n: r.named, total: r.of }) : t("It couldn't tell who said which line. Click Them on a line to name them.") })
  })
  const cleanUp = () => act('clean', async () => {
    setMsg({ text: t('Cleaning up the transcript: fixing misheard words and names, and leaving out what nobody said…') })
    // (On its own row's model, Titles and tidy-ups: the summary's Model is the notes'.)
    const r = await api(`/meetings/${encodeURIComponent(id)}/cleanup`, { method: 'POST', body: {} })
    setMsg({ text: r.fixed || r.dropped ? t('Fixed {n} lines and left out {left}. Each says what was heard; Undo puts one back.', { n: r.fixed, left: r.dropped }) : t('Nothing needed fixing.') })
  })
  const uncleanAll = () => act('clean', async () => { await api(`/meetings/${encodeURIComponent(id)}/cleanup/undo`, { method: 'POST', body: {} }); setMsg({ text: t('The transcript is back to what was heard.') }) })
  // A deck of it, written by the notes model, opened in Studio (its own folder) to present, change
  // or send as PowerPoint.
  const makeDeck = () => act('deck', async () => {
    setMsg({ text: t('Writing a deck of this meeting…') })
    const r = await api(`/meetings/${encodeURIComponent(id)}/deck`, { method: 'POST' })
    setMsg(null)
    window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: { root: r.root, path: r.path } }))
  })
  const takeEvent = (ev) => act('event', async () => { await api(`/meetings/${encodeURIComponent(id)}/event`, { method: 'POST', body: { event: ev } }); setMsg({ text: ev.attendees?.length ? t('Took the {n} people invited to "{title}" from your calendar.', { n: ev.attendees.length, title: ev.title }) : t('Took the details of "{title}" from your calendar.', { title: ev.title }) }) })
  // Words picked in the transcript: a Fix button by them.
  const picked = () => setTimeout(() => {
    const s = window.getSelection()
    const text = s?.toString().replace(/\s+/g, ' ').trim()
    if (!text || text.length < 2 || text.length > 60 || !s.rangeCount || !listRef.current?.contains(s.anchorNode)) { setSel(null); return }
    const r = s.getRangeAt(0).getBoundingClientRect(), box = tRef.current.getBoundingClientRect()
    setSel({ text, top: r.bottom - box.top + 6, left: Math.max(0, Math.min(r.left - box.left, box.width - 180)) })
  }, 0)

  // Pictures pasted or dropped in your notes: kept with the meeting, and shown where you put them.
  const putPictures = async (files) => {
    let add = ''
    for (const f of files) {
      try { const c = await sendPicture(id, f, { kind: 'paste' }); add += `\n![${(f.name && !/^image\.\w+$/.test(f.name) ? f.name.replace(/\.\w+$/, '') : `Picture at ${clock(c.t)}`).replace(/[[\]]/g, '')}](${c.file})\n` } catch (e) { setMsg({ error: true, text: e.message }) }
    }
    if (!add) return
    // What's in the box now (you may have typed on while they went up), with them where the cursor is.
    const el = mineRef.current
    const cur = el ? el.value : notes ?? data?.notes ?? ''
    const at = el ? el.selectionStart : cur.length
    editNotes(cur.slice(0, at) + add + cur.slice(at))
    refresh()
  }
  const onPasteNotes = (e) => {
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'))
    if (!files.length) return
    e.preventDefault()
    putPictures(files)
  }
  // Files dropped on the meeting: pictures on your notes go in them; anything else is linked.
  const onDrop = (e) => {
    const files = [...(e.dataTransfer?.files || [])]
    setDropping(false)
    if (!files.length) return
    e.preventDefault()
    const onNotes = mineRef.current && (e.target === mineRef.current || mineRef.current.contains(e.target))
    const pics = onNotes ? files.filter((f) => f.type.startsWith('image/')) : []
    if (pics.length) putPictures(pics)
    const rest = files.filter((f) => !pics.includes(f))
    if (rest.length) linkFiles(id, rest).then((n) => { setMsg({ text: n === 1 ? t("Linked {n} file to this meeting. They're read when the notes are written.", { n }) : t("Linked {n} files to this meeting. They're read when the notes are written.", { n }) }); refresh() }, (err) => setMsg({ error: true, text: err.message }))
  }

  // Each line's handlers stay the same from one look at the meeting to the next, so a line that
  // didn't change isn't drawn again (Line); and the timeline is worked out again only when what's in
  // it changes, not each time the page is drawn.
  const lineError = useCallback((text) => setMsg({ error: true, text }), [])
  const lineWho = useCallback((e, l) => setWhoAt({ x: e.clientX, y: e.clientY, l }), [])
  // A line's time plays the video from there; the line being said as it plays is marked.
  const play = useCallback((at) => { setView('video'); setSel(null); setPlayFrom((p) => ({ t: at, n: (p?.n || 0) + 1 })) }, [])
  const allLines = data?.transcript
  const keptLines = useMemo(() => (allLines || []).filter((l) => !l.dropped), [allLines])
  const notesNow = notes ?? data?.notes
  const marksNow = useMemo(() => stamped(notesNow), [notesNow])
  const capsNow = data?.captures
  // (Sections come with each look at the meeting as a new list: the same ones are the same list.)
  const sectionsKey = JSON.stringify(data?.sections || [])
  const sectionsNow = useMemo(() => data?.sections, [sectionsKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // A picture opened full size: by its place among the meeting's pictures as they are now.
  const picsNow = useRef([])
  const openPicNow = useCallback((c) => setBig(Math.max(0, picsNow.current.findIndex((p) => p.c.id === c.id))), [])
  const timelineNow = useMemo(() => [
    ...(sectionsNow || []).map((x, i) => ({ k: 'sec', t: x.t - 0.5, s: x, i })),
    ...(showLeft ? allLines || [] : keptLines).map((l) => ({ k: 'line', t: l.t0, l })),
    ...(capsNow || []).filter((c) => c.kind !== 'paste').map((c) => ({ k: 'pic', t: c.t, c })),
    ...marksNow.map((n, i) => ({ k: 'note', t: n.t, n, i })),
  ].sort((a, b) => a.t - b.t), [sectionsNow, showLeft, allLines, keptLines, capsNow, marksNow])

  // Opened at a minute: its transcript shown, scrolled to that line.
  const haveData = !!data
  useEffect(() => {
    if (citeAt == null || !haveData) return
    setView('transcript')
    const go = setTimeout(() => listRef.current?.querySelector('[data-cited]')?.scrollIntoView({ block: 'center' }), 250)
    return () => clearTimeout(go)
  }, [citeAt, haveData])
  const screenActs = useScreenActions(`view:meeting:${id}`)
  if (errorCode === 'no_meeting') return <MeetingGone id={id} list={list} onBack={onBack} />
  if (!data) return <div className="mt-view"><div className="mt-page"><p className="muted small mt-loading">{t('Loading…')}</p>{unsaved && <NotSaved why={unsavedWhy} />}</div></div>
  const done = data.status === 'done'
  const recording = isRecording
  const combined = !!data.parts
  const partList = data.partList || []
  // What's beside the summary and your notes: the transcript, or a combined meeting's meetings.
  const side = combined ? 'parts' : 'transcript'
  // While it records, your notes are always shown, so the views are what goes with them: the
  // transcript, or AI Assist's suggestions when they're on. After, the summary once it's being written.
  // With the live board on (and Suggest what to ask off), its Board.
  const lb = data.liveBoard || null
  // Nothing (or not all of it) transcribed: the transcript says why, and has Transcribe Again. Where
  // it isn't beside your notes (a phone), it's what opens, rather than an empty My notes.
  const sayWhy = done && !(wide && split) && (!!data.missing || !keptLines.some((l) => l.text))
  const showing = recording
    ? (view && view !== 'mine' && view !== 'video' && view !== 'smart' ? view : data.assist ? 'assist' : lb?.on ? 'board' : 'transcript')
    : view || (combined || data.summary || data.summarizing || data.summaryError || data.summaryNext ? 'summary' : data.file || sayWhy ? 'transcript' : 'mine')
  // A video of the screen (Record the screen too), once it's recorded: a view of its own, beside the
  // transcript, whose lines play it from their time.
  const videos = data.videos || []
  const hasVideo = !recording && videos.some((v) => v.bytes > 0)
  // (The Smart Summary is in the Summary view: its tab is the Summary's.)
  const halves = !combined && !recording
  const lit = halves && showing === 'smart' ? 'summary' : showing
  // With no summary, or one that couldn't be written, its controls are what the page is for: shown.
  const topRow = phone
  const topShown = !topRow || topOpen
  // (Not while one is on its way: then the page says that.)
  const coming = !data.summary && (!!data.summaryNext || !!data.summarizing)
  const sumTools = topShown || (!data.summary && !coming) || !!data.summaryError
  const views = VIEWS.filter(([v]) => (combined ? ['summary', 'mine', 'parts'].includes(v) : v !== 'parts') && (v !== 'assist' || recording || data.assist || data.assistItems?.length) && (v !== 'board' || (!!lb && (recording || lb.on || !!lb.id))) && (v !== 'mine' || !recording) && (v !== 'video' || (!recording && videos.length > 0)))
  // The lines the cleanup left out are kept, and shown on request (Put back on one keeps it).
  const all = data.transcript || []
  const lines = keptLines
  const left = all.length - lines.length
  // Heard by a light model on this computer: Large turbo would hear names and jargon better.
  const light = lines.find((l) => /^(whisper\.cpp (Small|Base)|Whisper (small|base))\b/.test(l.engine || ''))?.engine?.replace(/^whisper\.cpp /, '') || null
  // A file you transcribed (server/meetfiles.js): no recording to carry on, nobody's meeting to merge.
  const fromFile = !!data.file
  const again = data.status === 'transcribing' && ((data.again && !data.again.done) || fromFile)
  // (Their names as the server has them, in English: meetings.js KINDS, each in the packs.)
  const kinds = (list?.kinds || [{ id: 'general', label: KIND_NAMES.general }]).map((k) => ({ ...k, label: t(KIND_NAMES[k.id] || k.label) }))
  const o = opts || { language: 'auto', model: '', kind: 'general' }
  // The transcript as a timeline: what was said, with the screen's pictures and your stamped notes
  // where they happened.
  const caps = data.captures || []
  const shots = caps.filter((c) => c.kind !== 'paste')
  const marks = marksNow
  const parts = data.sections || []
  const timeline = timelineNow
  const shown = inNotes(notes ?? data.notes).map((f) => caps.find((c) => c.file === f)).filter(Boolean)
  const pics = [...shots, ...caps.filter((c) => c.kind === 'paste')].map((c) => ({ c, src: pictureUrl(id, c), name: c.note ? t('{name} at {time}', { name: c.note, time: clock(c.t) }) : c.kind === 'paste' ? t('Picture at {time}', { time: clock(c.t) }) : t('The screen at {time}', { time: clock(c.t) }) }))
  picsNow.current = pics
  const openPic = openPicNow
  // The transcript beside the view (wide), always beside the video; while it records, what's picked
  // beside your notes.
  const watching = showing === 'video'
  const beside = !recording && wide && (split || watching) && showing !== side
  const two = recording ? wide : beside
  let nowLine = null
  if (watching && playAt != null) for (const l of lines) if (l.t0 <= playAt + 0.5 && (!nowLine || l.t0 >= nowLine.t0)) nowLine = l
  let citedLine = null
  if (citeAt != null) for (const l of lines) if (l.t0 <= citeAt + 0.5 && (!citedLine || l.t0 >= citedLine.t0)) citedLine = l
  // As text: who said what, and a heading where each section starts.
  const said = () => {
    const out = []
    let s = -1
    for (const l of lines.filter((x) => x.text)) {
      while (s + 1 < parts.length && l.t0 >= parts[s + 1].t - 0.5) out.push(`\n## ${parts[++s].title}\n`)
      out.push(`[${clock(l.t0)}] ${whoSaid(l, data.me)}: ${l.text}`)
    }
    return out.join('\n').trim()
  }
  const heard = lines.some((l) => l.src === 'them' && l.text)
  // A room: your mic only. Its voices can be told apart where that runs (vst.offered), and on a
  // call the voices on it, and your mic's too with a room on the call: only a voice on your mic can
  // be you.
  const room = !heard && lines.some((l) => l.src === 'you' && l.text)
  const voiced = (room || heard) && data.voices?.speakers >= 2
  const canTell = (room || heard) && done && !!vst?.offered
  const working = data.voicesWork
  const names = [...new Set([...(data.event?.attendees || []), ...lines.map((l) => l.name).filter(Boolean)])]
  const voiceItems = (l) => [
    ...names.filter((x) => x !== l.name && x !== data.me).slice(0, 12).map((x) => ({ icon: 'users', label: x, run: () => nameVoice(l.voice, { name: x }) })),
    !l.me && l.src === 'you' && { icon: 'user', label: t("That's me"), run: () => nameVoice(l.voice, { me: true }) },
    { icon: 'edit', label: t('Someone else…'), run: () => setNaming({ l, name: '', voice: l.voice }) },
    'sep',
    { icon: 'edit', label: t('Only this line…'), run: () => setNaming({ l, name: '' }) },
    (l.name || l.me) && { icon: 'undo', label: t('Back to Speaker {n}', { n: l.voice }), run: () => nameVoice(l.voice, { name: null }) },
    'sep',
    { icon: 'wand', label: t('Work out who each voice is'), run: nameAll },
  ]
  const whoItems = (l) => (l.voice ? voiceItems(l) : [
    ...names.filter((x) => x !== l.name).slice(0, 12).map((x) => ({ icon: 'users', label: x, run: () => nameLine(l, x) })),
    { icon: 'edit', label: t('Someone else…'), run: () => setNaming({ l, name: '' }) },
    l.name && 'sep',
    l.name && { icon: 'undo', label: l.src === 'them' ? t('Back to Them') : t('Back to You'), run: () => nameLine(l, null) },
    heard && 'sep',
    heard && { icon: 'wand', label: t('Work out who said each line'), run: nameAll },
    canTell && !voiced && 'sep',
    canTell && !voiced && { icon: 'users', label: t('Tell the voices apart'), run: tellVoices },
  ])
  // What couldn't be transcribed (server meetings.js missingOf), and trying it again: only what was
  // missed, or all of it from its recording (which asks with what).
  const missing = data.missing
  const missedAgain = missing?.again === 'parts' ? () => act('retry', () => api(`/meetings/${encodeURIComponent(id)}/retry`, { method: 'POST' })) : missing?.again ? () => setDialog('again') : null
  const state = data.status === 'recording' ? ['rec', t('Recording')] : data.status === 'paused' ? ['paused', t('Paused')]
    : again ? ['working', data.progress != null ? t('Transcribing {n}%', { n: data.progress }) : t('Transcribing')] : data.status === 'transcribing' || data.waiting ? ['working', t('Finishing')] : data.cleaning ? ['working', t('Cleaning up')] : data.summarizing ? ['working', t('Writing notes')]
      : data.summaryNext && !data.summary && !data.summaryError ? ['working', t('Finishing')]
      : data.waits ? ['working', t('Transcript later')] : missing ? ['blocked', lines.length ? t('Part missing') : t('Not transcribed')]
      : data.summaryError ? (noModel ? ['done', t('Transcribed')] : ['blocked', t('Notes later')]) : ['done', t('Done')]
  const who = data.event?.attendees || []
  const savedDir = data.saved ? tilde(data.saved.replace(/\/[^/]+$/, '')) : null
  const held = !data.saveError && data.savedHeld?.length > 0
  // AI Assist, at the header's right end (before ⋯): suggestions while it records, then the
  // summary, the transcript's cleanup, who said what, a question about it and a deck of it.
  const asking = () => { const box = pageRef.current?.querySelector('.mt-askbox input'); box?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); box?.focus({ preventScroll: true }) }
  const suggesting = () => act('assist', async () => { const on = !data.assist; await setAssist(id, on); if (on) setView('assist') })
  const boarding = () => act('board', async () => { const on = !lb?.on; await setBoard(id, on); if (on) setView('board') })
  // With no model, what it would take instead (the board kept from before still opens).
  const assists = () => (noModel ? [
    !recording && lb?.id && { label: t('Open the board'), hint: t('The whiteboard AI Assist kept of this meeting'), run: () => openBoard(lb.id) },
    { note: t('AI Assist needs a model to write with.') },
    { label: agentsWay(agentsHere), hint: t('To use the plan you already pay for (Claude Code with Claude, Codex with ChatGPT)'), run: () => openSettings('agents') },
    { label: t('Add an API key'), hint: where('providers'), run: () => openSettings('providers') },
  ] : [
    recording && { label: t('Suggest what to ask'), hint: t('While it records: what to ask, raise or check next, from what\'s said, the invite and the files'), on: !!data.assist, run: suggesting },
    recording && lb && { label: t('Keep a live board'), hint: t('While it records: what\'s decided, what\'s blocked and who does what, on a whiteboard of its own'), on: !!lb.on, run: boarding },
    !recording && lb?.id && { label: t('Open the board'), hint: t('The whiteboard AI Assist kept of this meeting'), run: () => openBoard(lb.id) },
    !recording && (lines.length > 0 || combined) && { label: data.summary ? t('Write the summary again') : t('Write the summary'), hint: combined ? t('An overview across its meetings, from their summaries and notes') : t('With the language, model and template under Summary'), disabled: busy === 'summary' || data.summarizing, run: summarize },
    done && !combined && !fromFile && lines.length > 0 && String(notes ?? data.notes ?? '').trim() && { label: data.filled?.lines ? t('Fill in my notes again') : t('Fill in my notes'), hint: t('Each line you typed kept, with what the meeting said about it under it'), disabled: busy === 'fill' || !!data.filled?.working, run: fillIn },
    done && !combined && (data.summary || lines.length > 0) && { label: data.smart?.at ? t('Open the Smart Summary') : t('Write the Smart Summary'), hint: t('A document to send as it is: topics, decisions, action items as a table and the screenshots where they belong'), run: () => setView('smart') },
    done && !fromFile && (data.summary || lines.length > 0) && { label: t('Draft the follow-up email'), hint: t('In your own voice, to the people invited, for you to send from your mail app'), run: () => { setView('summary'); setFollow(data.followUp ? true : 'new') } },
    done && lines.length > 0 && { label: data.cleanedAt ? t('Clean up the transcript again') : t('Clean up the transcript'), hint: t('Misheard words and names fixed, and what nobody said left out'), disabled: busy === 'clean', run: cleanUp },
    heard && { label: t('Work out who said each line'), hint: t('From names said, the screen and who was invited'), disabled: busy === 'who', run: nameAll },
    canTell && voiced && { label: t('Work out who each voice is'), hint: t('From names said and who was invited'), disabled: busy === 'who' || !!working, run: nameAll },
    (lines.length > 0 || data.summary) && (fromFile
      ? { label: t('Ask about this recording'), hint: t('What was said, by whom, a summary or a list'), run: asking }
      : { label: t('Ask about this meeting'), hint: t("What was decided, who's doing what, a follow-up email"), run: asking }),
    // Into Studio, where there's one (not the demo or the phone apps' Cloud agents).
    studioHere && done && (data.summary || lines.length > 0) && { label: t('Make a deck'), hint: t('Written by the model that writes your notes, opened in Studio'), disabled: busy === 'deck', run: makeDeck },
  ])

  // Its tags (tags.jsx): at the top of the page, or with the rest at the top of a phone's, a row of
  // their own under who was there.
  const tagChips = <TagChips id={id} tags={data.tags || []} adding={tagging} onDone={() => setTagging(false)} onOpenTag={(name) => { askTag(name); onBack?.() }} onChange={refresh} onMsg={setMsg} />
  // When it was, who was there and where it's saved: under the name on a wide screen, at the top of
  // the page on a phone.
  const meta = (
    <>
      {when != null
        ? <input className="mt-inline" type="datetime-local" value={when} autoFocus onChange={(e) => setWhen(e.target.value)} onBlur={saveWhen} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setWhen(null) }} aria-label={t('When the meeting was')} />
        : <button type="button" className="sub-where mt-when" disabled={combined} onClick={() => setWhen(localInput(data.startedAt))} title={combined ? t('From its first meeting; how long they were together') : t('When it was. Click to change')}>
          {new Date(data.startedAt).toLocaleString(locale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{done || data.seconds ? ` · ${length(data.seconds)}` : ''}
        </button>}
      {fromFile && <span className="path-chip mt-from-file" title={t('Transcribed from {name}', { name: data.file.name })}><Icon name="wave" size={10} /> <span>{data.file.name}</span></span>}
      {combined && <button type="button" className="path-chip mt-nparts" onClick={() => setView('parts')} title={t('The meetings combined in this one')}><Icon name="layers" size={10} /> <span>{t('{n} parts', { n: partList.length })}</span></button>}
      {data.combined && <button type="button" className="path-chip mt-partof-chip" onClick={() => openMeeting(data.combined.id)} title={t('Part of "{title}", a combined meeting. Click to open it.', { title: data.combined.title })}><Icon name="layers" size={10} /> <span>{data.combined.title}</span></button>}
      {combined ? null : people != null
        ? <input className="mt-inline mt-people-in" value={people} autoFocus placeholder={t('Names, with commas')} onChange={(e) => setPeople(e.target.value)} onBlur={savePeople} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setPeople(null) }} aria-label={t('Who was there')} />
        : <button type="button" className="path-chip mt-people" onClick={() => setPeople(who.join(', '))} title={who.length ? `${who.join(', ')}\n${t('Click to change')}` : t('Who was there? Click to add them')}><Icon name="users" size={10} /> <span>{who.length ? `${who.slice(0, 3).join(', ')}${who.length > 3 ? ` +${who.length - 3}` : ''}` : t('Add people')}</span></button>}
      {phone && !combined && <div className="mt-tagrow">{tagChips}</div>}
      {people == null && !who.length && calWhy === 'calendarAccess' && (
        <button type="button" className="path-chip mt-fromcal warn" onClick={() => setDialog('calendar')} title={t("Bridge AI isn't allowed to see your calendars, so it couldn't take this meeting's name and people from its invite. Click to allow it.")}>
          <Icon name="calendar" size={10} /> <span>{t('Allow calendar')}</span>
        </button>
      )}
      {people == null && !who.length && events?.length > 0 && (
        <button type="button" className="path-chip mt-fromcal" onClick={(e) => (events.length === 1 ? takeEvent(events[0]) : setEvMenu({ x: e.clientX, y: e.clientY }))} disabled={busy === 'event'}
          title={events.length === 1 ? t('Take the people and name from "{title}" in your calendar', { title: events[0].title }) : t('Pick the calendar event it was, for its people and name')}>
          <Icon name="calendar" size={10} /> <span>{events.length === 1 ? t('From "{title}"', { title: events[0].title }) : t('From the calendar')}</span>
        </button>
      )}
      {people == null && otherEvents.length > 0 && (
        <button type="button" className="path-chip mt-otherev" onClick={(e) => setEvMenu({ x: e.clientX, y: e.clientY, others: true })} disabled={busy === 'event'}
          title={t('"{title}" was on then too. Click if this was that meeting instead, for its name and people', { title: otherEvents[0].title })}>
          <Icon name="calendar" size={10} /> <span>{t('Another meeting?')}</span>
        </button>
      )}
      {/* The screen's video: how much room it takes on this computer, a click from the Video view,
          where it plays and Delete video takes it alone (the sound, transcript and pictures stay);
          and Reduce size where it would come out smaller (reduce.jsx), opened there. */}
      {hasVideo && <button type="button" className="path-chip mt-video-room" onClick={() => setView('video')} title={t('The video of the screen, kept on this computer. Click to play, reduce or delete it.')}><Icon name="video" size={10} /> <span>{sizeWords(videos.reduce((n, v) => n + (v.bytes || 0), 0))}</span></button>}
      {hasVideo && <ReduceChip id={id} videos={videos} onOpen={() => { setView('video'); setSel(null); setReduceAsk((x) => ({ n: (x?.n || 0) + 1 })) }} />}
      {/* Saving by itself didn't work (the folder can't be written): why, and Save to try again. A
          note you changed isn't updated by itself: said, and Save writes Bridge AI's version with yours
          kept beside it. With Bridge AI Sync writing this vault's notes, they're in Obsidian. */}
      {held
        ? <button type="button" className="path-chip mt-saved warn" onClick={save} title={`${t("You changed this meeting's note, so it wasn't updated:")}\n${data.savedHeld.map(tilde).join('\n')}\n${t("Click to save Bridge AI's version. Yours is kept beside it.")}`}>
          <Icon name="folder" size={10} /> <span>{t('Not updated')}</span>
        </button>
        : !data.saved && !data.saveError && data.notesSynced
          ? <span className="path-chip mt-saved" title={t('Bridge AI Sync keeps this meeting\'s notes in your Obsidian vault, {vault}.', { vault: tilde(data.notesSynced) })}><Icon name="folder" size={10} /> <span>{t('In Obsidian')}</span></span>
          : <button type="button" className={`path-chip mt-saved${data.saveError ? ' warn' : ''}`} onClick={() => (data.saved && !data.saveError ? (here() ? reveal() : setMsg({ text: tilde(data.saved) })) : save())}
            onContextMenu={async (e) => { if (!data.saved) return; e.preventDefault(); setMsg(await copyText(data.saved) ? { text: t('Path copied') } : { error: true, text: t("Couldn't copy") }) }}
            title={data.saveError ? `${t("Couldn't save it to your notes folder:")} ${data.saveError}\n${t('Click to try again')}` : data.saved ? `${(data.savedFiles || [data.saved]).map(tilde).join('\n')}\n${t('Click to show in Finder; right-click to copy')}` : t('Not saved to your notes folder yet. Click to save it')}>
            <Icon name="folder" size={10} /> <span>{data.saveError ? t("Couldn't save") : savedDir || t('Not saved yet')}</span>
          </button>}
    </>
  )
  // Resume recording: on a meeting that has ended, not a combined one (it has no recording), nor a
  // file's.
  const canResume = done && !combined && !fromFile && !!m?.recordAgain
  const recent = Date.now() - Date.parse(data.endedAt || data.startedAt) < RESUME_MS
  const resumeBtn = <button type="button" className="btn small mt-resume" onClick={resumeRec} disabled={busy === 'resume'} aria-label={busy === 'resume' ? t('Starting…') : t('Resume recording')} title={t('Carry on recording this meeting from where it stopped. Nothing recorded is lost, and the summary is written again when it ends.')}><Icon name="record" size={12} /> <span className="mt-resume-lbl">{busy === 'resume' ? t('Starting…') : t('Resume recording')}</span><span className="mt-resume-short">{t('Resume')}</span></button>
  // The meetings that can join a combined one: not recording, archived, combined or in one already.
  const every = list?.meetings || []
  const addable = combined ? every.filter((x) => x.id !== id && !x.parts && !x.archived && x.status !== 'recording' && x.status !== 'paused' && !every.some((y) => y.id === x.partOf && y.parts?.includes(x.id))) : []
  // ⋯ (and ⌘K while this meeting is in front): saving it, the transcript's fixes, and the rest.
  const moreItems = [
    // The transcript (a combined meeting's meetings) beside what's shown: its own head hides it.
    wide && !recording && showing !== side && !watching && { icon: 'panel-right', label: combined ? (split ? t('Hide the meetings beside it') : t('Show the meetings beside it')) : split ? t('Hide the transcript beside it') : t('Show the transcript beside it'), run: () => setSplit(!split) },
    // Share, on a phone: its notes, sound or video to the phone's share sheet (share.jsx).
    canShareOut() && { icon: 'export', label: t('Share…'), run: () => setDialog('share') },
    ...saveItems,
    data.saved && here() && { icon: 'folder-open', label: t('Show saved notes in Finder'), run: reveal },
    atActions(data.summary) && { icon: 'helm', label: t('Send action items to Chief of Staff'), run: toChief },
    '-',
    canResume && { icon: 'record', label: t('Resume recording'), run: resumeRec },
    done && !combined && !fromFile && { icon: 'branch', label: t('Merge with…'), run: () => setDialog('merge') },
    combined && { icon: 'plus', label: t('Add a meeting…'), run: () => setDialog('add') },
    !combined && { icon: 'edit', label: t('Fix a word everywhere'), run: () => setFix({ from: '' }) },
    lines.length > 0 && { icon: 'copy', label: t('Copy the transcript'), run: () => copy(said(), t('Copied the transcript.')) },
    done && !combined && { icon: 'refresh', label: t('Transcribe again…'), run: () => setDialog('again') },
    done && data.cleanedAt && { icon: 'undo', label: t('Undo the cleanup'), run: uncleanAll },
    data.pending > 0 && { icon: 'refresh', label: t('Transcribe the missed parts again'), run: () => act('retry', () => api(`/meetings/${encodeURIComponent(id)}/retry`, { method: 'POST' })) },
    { icon: 'book', label: t('Open Memory'), run: openMemory },
    data.versions > 0 && { icon: 'clock', label: t('History'), run: () => setHistory(true) },
    canTell && !voiced && { icon: 'users', label: t('Tell the voices apart'), run: tellVoices },
    '-',
    { icon: 'folder', label: data.folder ? t('In "{folder}": move…', { folder: data.folder }) : t('Move to a folder…'), run: () => setDialog('folder') },
    !combined && { icon: 'tag', label: t('Add a tag…'), run: () => setTagging(true) },
    !live && data.status !== 'recording' && data.status !== 'paused' && (data.archived
      ? { icon: 'archive', label: t('Unarchive'), run: () => archive(false) }
      : { icon: 'archive', label: t('Archive'), run: () => archive(true) }),
    combined ? { icon: 'split', label: t('Separate…'), danger: true, run: remove } : { icon: 'trash', label: fromFile ? t('Delete transcript…') : t('Delete meeting…'), danger: true, run: remove },
  ]
  screenActs.current = moreItems
  const head = (
    <PaneHeader icon="meeting" title={<input className="mt-title" value={title ?? data.title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setTitle(null); e.currentTarget.blur() } }} aria-label={t('Meeting title')} title={t('Click to rename')} />}
      leading={onBack && <><button type="button" className="win-btn back" onClick={onBack} aria-label={t('All meetings')} title={t('All meetings')}><Icon name="chevron" size={16} className="flip" /></button><Gi icon="meeting" color="red" size={14} className="pane-icon" /></>}
      subtitle={phone ? null : meta}>
      <span className={`state-tag mt-state st-${state[0]}`}>{state[0] === 'rec' ? <span className="rec-dot" aria-hidden="true" /> : <StatusDot status={state[0] === 'paused' ? 'idle' : state[0]} size={7} />}{state[1]}</span>
      {canResume && recent && !phone && resumeBtn}
      {data.archived && <button type="button" className="state-tag mt-state mt-archived" onClick={() => archive(false)} title={t('Archived: left out of search and of questions about your meetings. Click to take it out of the archive.')}><Icon name="archive" size={11} /> {t('Archived')}</button>}
      <div className="seg" role="tablist" aria-label={t('Show')}>
        {views.map(([v, icon, label]) => (
          <button key={v} type="button" role="tab" data-view={v} aria-selected={lit === v} aria-label={t(label)} className={lit === v ? 'on' : ''} onClick={() => { setView(v); setSel(null) }}
            title={v === 'transcript' ? (lines.length === 1 ? t('{n} line', { n: lines.length }) : t('{n} lines', { n: lines.length })) : v === 'parts' ? t('{n} meetings combined', { n: partList.length }) : v === 'files' ? t('{n} files and links, {pictures} pictures', { n: (data.links || []).length, pictures: shots.length }) : t(label)}>
            <Icon name={icon} size={14} /><span>{t(label)}</span>
          </button>
        ))}
      </div>
      <AiAssist className="btn small mt-ai-btn" compact={phone} on={recording && (!!data.assist || !!lb?.on)} items={assists} />
      <span className="menu-anchor">
        <button type="button" className="win-btn" onClick={() => setMenu(!menu)} aria-label={t('More actions')} title={t('More')}><Icon name="more" size={14} /></button>
        {menu && <Menu onClose={() => setMenu(false)} items={moreItems} />}
      </span>
    </PaneHeader>
  )

  // A combined meeting's meetings, where a meeting has its transcript: each opens, or is taken out.
  const partsPane = combined && (
    <section className={`mt-transcript mt-parts${beside || showing === 'parts' ? '' : ' off'}`} aria-label={t('Meetings in it')}>
      <div className="mt-thead mt-phead">
        <span className="muted small">{t('{n} meetings, {time} together', { n: partList.length, time: length(data.seconds) })}</span>
        <span className="mt-grow" />
        <button type="button" className="ghost-btn" onClick={() => setDialog('add')} disabled={busy === 'parts'} title={t('Add another meeting to this combined one')}><Icon name="plus" size={12} /><span className="lbl"> {t('Add a meeting')}</span></button>
        {beside && <button type="button" className="ghost-btn mt-thide" onClick={() => setSplit(false)} aria-label={t('Hide the meetings')} title={t('Hide the meetings (the view gets the room)')}><Icon name="panel-right" size={14} /></button>}
      </div>
      <div className="mt-lines mt-part-list">
        {partList.map((p) => (
          <div key={p.id} className="mt-part">
            <button type="button" className="mt-part-open" onClick={() => openMeeting(p.id)} title={t('Open this meeting: its transcript, notes and summary')}>
              <b>{p.title}</b>
              <span className="muted small">{day(p.startedAt)}, {timeOf(p.startedAt)} · {p.status === 'recording' ? t('recording') : p.status === 'paused' ? t('paused') : length(p.seconds)}{p.hasSummary ? '' : ` · ${t('no summary yet')}`}</span>
            </button>
            <button type="button" className="ghost-btn" onClick={() => takeOut(p)} disabled={busy === 'parts'} aria-label={t('Take {title} out', { title: p.title })} title={t('Take it out of this combined meeting. It stays as it is, on its own.')}><Icon name="x" size={12} /></button>
          </div>
        ))}
        <p className="muted small mt-hint">{t('Each meeting keeps its own transcript, notes and summary: open one to read or change them. The summary here is an overview across them.')}</p>
      </div>
    </section>
  )
  const transcriptPane = combined ? partsPane : (
    <section ref={tRef} className={`mt-transcript${beside || showing === 'transcript' || watching ? '' : ' off'}`} aria-label={t('Transcript')}>
      <div className="mt-thead mt-phead">
        <span className="muted small">{again && fromFile && !data.again ? (data.progress != null ? t('Transcribing: {n}%', { n: data.progress }) : t('Transcribing…')) : again ? (data.progress != null ? t('Transcribing again: {n}%', { n: data.progress }) : t('Transcribing again…')) : lines.length ? `${lines.length === 1 ? t('{n} line', { n: lines.length }) : t('{n} lines', { n: lines.length })}${shots.length ? `, ${shots.length === 1 ? t('{n} picture', { n: shots.length }) : t('{n} pictures', { n: shots.length })}` : ''}` : t('Transcript')}</span>
        <span className="mt-grow" />
        {heard && !canTell && <button type="button" className="ghost-btn" onClick={nameAll} disabled={busy === 'who'} aria-label={t('Who spoke')} title={t('Work out who said each line from the call: from names said, the screen and who was invited. Or click Them on a line to name them yourself.')}><Icon name="users" size={12} /><span className="lbl"> {t('Who spoke')}</span></button>}
        {canTell && <button type="button" className="ghost-btn mt-voices-btn" onClick={voiced ? nameAll : tellVoices} disabled={busy === 'who' || !!working} aria-label={t('Who spoke')} title={voiced ? t('Work out who each voice is: from names said and who was invited. Or click Speaker on a line to name them yourself.') : heard ? t('Tell the voices on the call apart, on this computer, then work out who each one is.') : t('Tell the voices in the room apart, on this computer, then work out who each one is.')}><Icon name="users" size={12} /><span className="lbl"> {t('Who spoke')}</span></button>}
        {/* (Fix a word, Transcribe again and Copy the transcript are in the meeting's ⋯.) */}
        {beside && !watching && <button type="button" className="ghost-btn mt-thide" onClick={() => { setSplit(false); setSel(null) }} aria-label={t('Hide the transcript')} title={t('Hide the transcript (the view gets the room)')}><Icon name="panel-right" size={14} /></button>}
      </div>
      {!fromFile && <TalkTime lines={lines} me={data.me} />}
      {data.waits ? !recording && <WaitsForSpeech w={data.waits} some={lines.length > 0} busy={busy} onGet={() => act('speech', () => api(`/speech/models/${encodeURIComponent(data.waits.model)}`, { method: 'POST' }))} />
        : missing && !again && <Missed x={missing} some={lines.length > 0} recording={recording} busy={busy === 'retry'} onAgain={recording && missing.again !== 'parts' ? null : missedAgain} />}
      <div className="mt-lines" ref={listRef} onMouseUp={picked} onTouchEnd={picked} onScroll={(e) => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; setSel(null) }}>
        {!lines.length && !(recording && data.partial) && (recording || !data.waits) && !(missing && !again) && <p className="muted small mt-hint">{recording ? t('The transcript appears here as people talk, a few seconds behind.') : data.waiting || again ? t('Transcribing…') : !data.error && data.seconds > 0 ? t('No one was heard speaking in the {time} recorded, so nothing was transcribed.', { time: length(data.seconds) }) : t('Nothing was transcribed.')}{done && !lines.length && <> <button type="button" className="link-btn" onClick={() => setDialog('again')}>{t('Transcribe it again')}</button></>}</p>}
        <Timeline timeline={timeline} id={id} me={data.me} onSaved={refresh} onError={lineError} onWho={lineWho} onPlay={hasVideo ? play : undefined} playing={watching} nowLine={nowLine} onOpenPic={openPicNow} citedLine={citedLine} />
        {/* Live words (server/livewords.js): what someone is still saying, before its line is in. */}
        {recording && ['you', 'them'].filter((src) => data.partial?.[src]?.text).map((src) => (
          <div key={`so-far-${src}`} className={`mt-line mt-so-far src-${src}`} aria-live="off">
            <span className="mt-who">{src === 'them' ? t('Them') : data.me || t('You')}</span>
            <span className="mt-t">{clock(data.partial[src].t0)}</span>
            <span className="mt-text">{data.partial[src].cut ? '… ' : ''}{data.partial[src].text}</span>
          </div>
        ))}
        {data.waiting > 0 && lines.length > 0 && !again && <p className="muted small mt-hint">{live ? '…' : t('Finishing the transcript ({n} left)…', { n: data.waiting })}</p>}
        {working && !working.error && <p className="mt-working muted small mt-voices-work" role="status"><span className="aa-spin" /> {working.state === 'downloading' ? t('Downloading the voice model, once: {n}%', { n: working.percent || 0 }) : t('Telling the voices apart: {n}%', { n: working.percent || 0 })}</p>}
        {working?.error && <p className="muted small mt-hint" role="status">{t("The voices weren't told apart: {error}", { error: working.error })} <button type="button" className="link-btn" onClick={tellVoices}>{t('Try again')}</button></p>}
        {!working && data.namesError && done && !Object.values(data.voices?.names || {}).some((x) => x?.name || x?.me) && <p className="muted small mt-hint" role="status">{t("The voices weren't named: {error}", { error: data.namesError })} <button type="button" className="link-btn" onClick={nameAll}>{t('Try again')}</button></p>}
        {data.cleaning && <p className="mt-working muted small"><span className="aa-spin" /> {t('Cleaning up the transcript…')}</p>}
        {!data.cleaning && data.cleanError && done && <p className="muted small mt-hint">{t("The transcript wasn't cleaned up: {error}", { error: data.cleanError })} <button type="button" className="link-btn" onClick={cleanUp}>{t('Try again')}</button> <ReportThis cause={data.cleanCause} /></p>}
        {done && !again && light && <p className="muted small mt-hint">{t('Transcribed with {engine}, a light speech model that mishears names and jargon more often. Large turbo hears them better.', { engine: light })} <button type="button" className="link-btn" onClick={() => setDialog('again')}>{t('Transcribe again')}</button></p>}
        {left > 0 && <p className="muted small mt-hint">{left === 1 ? t('{n} line left out by the cleanup: nobody said it, or it was the call heard by your mic.', { n: left }) : t('{n} lines left out by the cleanup: nobody said them, or they were the call heard by your mic.', { n: left })} <button type="button" className="link-btn" onClick={() => setShowLeft(!showLeft)}>{showLeft ? t('Hide them') : t('Show them')}</button></p>}
      </div>
      {sel && <button type="button" className="mt-selfix btn small" style={{ top: sel.top, left: sel.left }} onMouseDown={(e) => e.preventDefault()} onClick={() => { setFix({ from: sel.text }); setSel(null) }}><Icon name="edit" size={12} /> {t('Fix "{text}"', { text: sel.text.length > 24 ? `${sel.text.slice(0, 24)}…` : sel.text })}</button>}
    </section>
  )

  // Your notes: a view of its own after the meeting; while it records, always there (pinned), with
  // its name and what it's for over it, and its template (an outline to write under). Once the
  // meeting's notes are written, filled in from the transcript (mynotes.jsx): each line as you typed
  // it, what the meeting said about it under it, set apart; Edit shows them as you typed them.
  const filledNow = !recording && !combined && data.filled?.lines ? data.filled : null
  const showFilled = !!filledNow && !editMine
  const filledText = () => (filledNow?.lines || []).flatMap((l) => (l.pic ? [] : [l.text, ...(l.add || []).map((a) => `  - ${unpictured(a.text)}${a.t != null ? ` (${clock(a.t)})` : ''}`)])).join('\n').trim()
  const mine = (
    <section key="mine" className={`mt-notes mt-mynotes${recording ? ' pinned' : ''}`} aria-label={t('Your notes')}>
      <div className="mt-phead mt-thead">
        {recording
          ? <label htmlFor={`mt-mine-${id}`} className="mt-mynotes-name"><Icon name="edit" size={14} /> <b>{t('My notes')}</b>{marks.length > 0 && <small className="muted"> · {t('{n} with their time', { n: marks.length })}</small>}</label>
          : <span className="muted small">{showFilled ? t('Your notes, filled in') : marks.length ? t('Your notes, {n} with their time', { n: marks.length }) : t('Your notes')}</span>}
        <span className="mt-grow" />
        {!combined && !fromFile && <TemplatePick value={data.template} onPick={pickTemplate} disabled={busy === 'template'} />}
        {filledNow && <button type="button" className="ghost-btn mn-edit" onClick={() => setEditMine(!editMine)} aria-pressed={editMine} title={editMine ? t('Your notes filled in from the transcript') : t('Your notes as you typed them, to change')}><Icon name={editMine ? 'wand' : 'edit'} size={12} /><span className="lbl"> {editMine ? t('Filled in') : t('Edit')}</span></button>}
        {data.versions > 0 && <button type="button" className="ghost-btn mn-history-btn" onClick={() => setHistory(true)} aria-label={t('History')} title={t('Earlier versions of your notes and the summary')}><Icon name="clock" size={12} /><span className="lbl"> {t('History')}</span></button>}
        <button type="button" className="ghost-btn" onClick={() => copy(showFilled ? filledText() : notes ?? data.notes ?? '', t('Copied your notes.'))} disabled={!(notes ?? data.notes)} aria-label={t('Copy your notes')} title={t('Copy your notes')}><Icon name="copy" size={12} /><span className="lbl"> {t('Copy')}</span></button>
      </div>
      {recording && <p className="muted small mt-shapes">{data.canRead ? t("What you write here, the slides it sees and the meeting's files shape the summary.") : t("What you write here and the meeting's files shape the summary.")}</p>}
      {!recording && !combined && <FilledState f={data.filled} modelName={(x) => modelName(models, x)} onFill={fillIn} busy={busy === 'fill'} />}
      {showFilled
        ? <FilledNotes f={filledNow} onTime={hasVideo ? play : undefined} />
        : <textarea id={`mt-mine-${id}`} ref={mineRef} className="mt-mine" value={notes ?? data.notes ?? ''} onChange={(e) => editNotes(e.target.value)} onPaste={onPasteNotes} placeholder={recording ? t('Write as you go: a word or two is enough. Paste a picture to keep it here.') : t('Your notes. Paste or drop a picture to keep it here.')} aria-label={t('Your notes')} />}
      {unsaved && <NotSaved why={unsavedWhy} />}
      {!recording && !combined && !fromFile && done && !filledNow && !data.filled?.working && String(notes ?? data.notes ?? '').trim() && lines.length > 0 && data.summary && (
        <p className="muted small"><Icon name="wand" size={11} className="mn-wand" /> {t('Fill in my notes keeps each line you typed and adds what the meeting said about it under it.')} <button type="button" className="link-btn" onClick={fillIn} disabled={busy === 'fill'}>{t('Fill in my notes')}</button></p>
      )}
      {shown.length > 0 && <div className="mt-gallery small-thumbs" aria-label={t('Pictures in your notes')}>{shown.map((c) => <button key={c.id} type="button" className="mt-thumb" onClick={() => openPic(c)}><img src={pictureUrl(id, c)} alt="" loading="lazy" /></button>)}</div>}
    </section>
  )
  const todo = atActions(data.summary)
  const halvesRow = halves && <SummaryHalves on={showing === 'smart' ? 'smart' : 'summary'} onPick={(v) => { setView(v); setSel(null); setTopOpen(false) }} />
  const main = showing === 'summary' ? (
    <section key="summary" className="mt-notes" aria-label={t('Summary')}>
      {sumTools && halvesRow}
      {sumTools && <div className="mt-phead mt-toolbar">
        {done && (
          <div className="mt-tools" role="group" aria-label={t('The summary')}>
            <button type="button" className="mt-tool lead" onClick={summarize} disabled={busy === 'summary' || data.summarizing || !!data.summaryNext}><Icon name="wand" size={13} /> {data.summary ? t('Regenerate') : t('Summarize')}</button>
            <label className="mt-tool" title={t('The language the notes are written in')}><small>{t('Language')}</small>
              <select value={o.language} onChange={(e) => setOpts({ ...o, language: e.target.value })} aria-label={t('Language of the notes')}>{NOTE_LANGS.map(([v, l]) => <option key={v} value={v}>{v === 'auto' ? t('Auto') : t(l)}</option>)}</select>
            </label>
            <label className="mt-tool" title={t('The model that writes the notes')}><small>{t('Model')}</small>
              <ModelSelect label={t('Model for the notes')} value={o.model} onChange={(id) => setOpts({ ...o, model: id })} items={models} tops={[{ id: '', name: t('Automatic') }]} />
            </label>
            {!combined && <label className="mt-tool" title={t('What kind of meeting it was, for what the notes look for')}><small>{t('Template')}</small>
              <select value={o.kind} onChange={(e) => setOpts({ ...o, kind: e.target.value })} aria-label={t('Template')}>
                {kinds.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                {/* Your own template for it, picked in My notes or by its name. */}
                {o.kind.startsWith('t:') && <option value={o.kind}>{templateName(templates.find((x) => `t:${x.id}` === o.kind) || data.template || { name: t('Your template') })}</option>}
              </select>
            </label>}
          </div>
        )}
        <span className="mt-grow" />
        {data.versions > 0 && <button type="button" className="ghost-btn mn-history-btn" onClick={() => setHistory(true)} title={t('Earlier versions of your notes and the summary')}><Icon name="clock" size={12} /> {t('History')}</button>}
        {data.summary && <button type="button" className="ghost-btn" onClick={() => copy(unpicturedNote(data.summary), t('Copied the summary.'))} title={t('Copy the summary')}><Icon name="copy" size={12} /> {t('Copy')}</button>}
      </div>}
      {/* What it's doing, over the summary: at the end of a long one, Regenerate looked as if it did nothing. */}
      {/* Just ended, before its summary is being written: what it's doing, and that the summary is next. */}
      {data.summaryNext && !recording && !data.summarizing && !data.summary && !data.summaryError && <p className="mt-working muted small" role="status"><span className="aa-spin" /> {data.cleaning ? t('Cleaning up the transcript. Your summary is next.') : t('Finishing the transcript. Your summary is next.')}</p>}
      {data.summarizing && <p className="mt-working muted small"><span className="aa-spin" /> {writingText(data.summaryProgress)}</p>}
      {/* Written with part of the meeting missing from the transcript. */}
      {data.summary && !data.summarizing && data.summaryPart !== false && (missing || data.waits) && !(recording || again) && (
        <p className="mt-stale mt-part-only small" role="status"><Icon name="alert" size={12} /> <span>{t('This summary was written from part of the meeting: some of it is missing from the transcript.')}</span>{missedAgain && !data.waits && <> <button type="button" className="link-btn" onClick={missedAgain} disabled={busy === 'retry'}>{t('Transcribe Again')}</button></>}</p>
      )}
      {/* Written before more was recorded (Resume recording, or a recording merged in), or before a combined meeting's meetings changed. */}
      {data.summary && data.summaryStale && !data.summarizing && (
        <p className="mt-stale small" role="status"><Icon name="alert" size={12} /> <span>{data.summaryStale === 'parts' ? t('This summary is out of date: a meeting in it was added, taken out or summarized again since it was written.') : data.summaryStale === 'merged' ? t('This summary is out of date: another recording was merged into this meeting since it was written.') : data.summaryStale === 'heard' ? t('This summary is out of date: more of the meeting was transcribed since it was written.') : t('This summary is out of date: more was recorded since it was written.')}</span> <button type="button" className="link-btn" onClick={summarize} disabled={busy === 'summary'}>{t('Regenerate')}</button></p>
      )}
      {data.summary ? (todo ? (
        <>
          {todo.head.trim() && <div className="mt-summary md" dangerouslySetInnerHTML={{ __html: md(todo.head) }} />}
          <ActionItems id={id} heading={todo.heading} fallback={todo.items} onMsg={setMsg} chief={data.chief} onChief={toChief} sending={busy === 'chief'} />
          {todo.tail.trim() && <div className="mt-summary md" dangerouslySetInnerHTML={{ __html: md(todo.tail) }} />}
        </>
      ) : (
        <>
          <div className="mt-summary md" dangerouslySetInnerHTML={{ __html: md(data.summary) }} />
          {/* Handed on by themselves, with no action items to hand on: said, not left unsaid. */}
          {data.handoff && <HandOn id={id} run={data.handoff} onMsg={setMsg} onDone={refresh} />}
        </>
      ))
        : !data.summarizing && !data.summaryError && !(data.summaryNext && !recording) && <p className="muted small mt-hint">{combined ? t('No summary yet. Summarize writes an overview across its meetings, from their summaries and notes.') : done ? t('No summary yet. Summarize writes one from the transcript, your notes, the screen and the files.') : t('The summary is written when the meeting ends. Meanwhile, My notes is yours to write in.')}</p>}
      {/* The follow-up email, drafted in your voice (followup.jsx): open, or a line saying it's there. */}
      {follow ? <FollowUp key={id} id={id} kept={data.followUp} start={follow === 'new'} modelName={(x) => modelName(models, x)} onMsg={setMsg} onClose={() => setFollow(false)} />
        : data.followUp && <p className="muted small mn-follow-line"><Icon name="mail" size={12} /> {t('Your follow-up email is drafted, to send from your mail app.')} <button type="button" className="link-btn" onClick={() => setFollow(true)}>{t('Open it')}</button></p>}
      {data.summary && data.summaryFrom && !data.summarizing && <WrittenFrom from={data.summaryFrom} onView={(v) => { setView(v); if (v === 'transcript') setSel(null) }} />}
      {data.summary && !data.summarizing && <MemoryLine memory={data.memory} />}
      {data.summary && !data.summarizing && done && <ObsidianOffer id={id} />}
      {lb?.id && <BoardLink b={lb} onView={() => setView('board')} />}
      {shots.length > 0 && data.summary && (
        <div className="mt-gallery" aria-label={t('From the screen')}>
          <b className="mt-gallery-head">{t('From the screen')}</b>
          {shots.map((c) => <button key={c.id} type="button" className="mt-thumb" onClick={() => openPic(c)} title={c.note || t('The screen at {time}', { time: clock(c.t) })}><img src={pictureUrl(id, c)} alt="" loading="lazy" /><small>{clock(c.t)}{c.note ? ` · ${c.note}` : ''}</small></button>)}
        </div>
      )}
      {data.summaryError && !data.summarizing && data.summaryCode === 'no_model' && <NoModelYet saved={!!data.saved} onAgain={summarize} />}
      {data.summaryError && !data.summarizing && data.summaryCode !== 'no_model' && (
        <div className="mt-sumerr" role="status">
          <p className="small"><b>{!data.summaryTried?.length ? t("The summary couldn't be written:") : data.summaryTried.length === 1 ? t("The summary couldn't be written with {model}:", { model: modelName(models, data.summaryTried[0]) }) : data.summaryTried.length === 2 ? t("The summary couldn't be written with {model} or {other}:", { model: modelName(models, data.summaryTried[0]), other: modelName(models, data.summaryTried[1]) }) : t("The summary couldn't be written with {model} or the {n} other models you have:", { model: modelName(models, data.summaryTried[0]), n: data.summaryTried.length - 1 })}</b> {data.summaryError}</p>
          <p className="muted small">{data.saved ? t('Your notes and the transcript are kept and saved.') : t('Your notes and the transcript are kept.')} {data.summaryRetryAt
            ? tn('It tries again by itself at {time}, or {now}, or pick another model above.', { time: againAt(data.summaryRetryAt), now: <button type="button" className="link-btn" onClick={summarize}>{t('try now')}</button> })
            : tn('{again}, or pick another model above.', { again: <button type="button" className="link-btn" onClick={summarize}>{t('Try again')}</button> })} <ReportThis cause={data.summaryCause} /></p>
        </div>
      )}
      {data.summary && data.summaryNote && !data.summarizing && <p className="muted small">{data.summaryNote.replace(/[a-z]+:[\w./:-]+/gi, (x) => modelName(models, x))}</p>}
    </section>
  ) : showing === 'smart' ? <SmartView key={id} data={data} modelName={(x) => modelName(models, x)} onMsg={setMsg} head={halvesRow} />
    : showing === 'mine' ? mine : showing === 'assist' ? (
    <section key="assist" className="mt-notes" aria-label={t('Suggestions')}><AssistPane id={id} data={data} onChange={refresh} onMsg={setMsg} /></section>
  ) : showing === 'board' && lb ? (
    <section key="board" className="mt-notes" aria-label={t('Board')}><BoardPane id={id} data={data} onChange={refresh} onMsg={setMsg} models={models} /></section>
  ) : showing === 'files' ? (
    <section key="files" className="mt-notes" aria-label={t('Files')}><FilesPane id={id} data={data} onChange={refresh} onMsg={setMsg} shots={shots} pictureUrl={pictureUrl} onOpenPic={openPic} /></section>
  ) : watching ? (
    <section key="video" className="mt-notes mt-video-view" aria-label={t('Video')}><VideoPane id={id} videos={videos} at={playFrom} onTime={setPlayAt} onChange={refresh} onMsg={setMsg} reduceAsk={reduceAsk} onAsked={() => setReduceAsk(null)} /></section>
  ) : null

  return (
    <div className={`mt-view${tight ? ' tight' : ''}${tighter ? ' tighter' : ''}${aiUp ? ' ai-up' : ''}`}>
      {head}
      <div ref={pageRef} className={`mt-page${dropping ? ' dropping' : ''}${flow ? ' flow' : ''}`} onDragOver={(e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); setDropping(true) } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false) }} onDrop={onDrop}>
        {topRow && (
          <button type="button" className={`mt-top${topOpen ? ' open' : ''}`} aria-expanded={topOpen} onClick={() => setTopOpen(!topOpen)}>
            <span className="mt-top-when">{topOpen ? t('Details') : <>{new Date(data.startedAt).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {length(data.seconds)}</>}</span>
            {!topOpen && (data.saveError || held) && <span className="mt-top-warn"><Icon name="alert" size={13} /> {data.saveError ? t("Couldn't save") : t('Not updated')}</span>}
            {!topOpen && <span className="mt-top-more">{t('Details')}</span>}<Icon name="down" size={14} />
          </button>
        )}
        {phone && topShown && <div className="mt-meta">{meta}</div>}
        {!phone && !combined && ((data.tags || []).length > 0 || tagging) && <div className="mt-tagrow">{tagChips}</div>}
        <RecordingBar id={id} data={data} />
        {ending && (data.status === 'recording' || data.status === 'paused') && <div className="mt-elsewhere" role="status"><span className="muted small">{t('Stopping…')}</span></div>}
        {!live && !ending && (data.status === 'recording' || data.status === 'paused') && <Elsewhere id={id} phone={phone} paused={data.status === 'paused'} strain={data.strain} disk={data.disk} slept={sleptNow(data.slept)} awake={!!data.keptAwake} videos={data.videos} onDone={refresh} onMsg={setMsg} />}
        {!combined && (recording || Date.now() - Date.parse(data.startedAt) < 36 * 3600e3) && <SinceLastTime path={`/meetings/${encodeURIComponent(id)}/since`} onOpen={(mid) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: mid } }))} />}
        {(data.status === 'recording' || data.status === 'paused') && <SpeechSetup recording />}
        {canResume && recent && phone && (sumTools || coming) && <div className="mt-resume-row">{resumeBtn}</div>}
        {/* Bridge AI closed while it recorded (server meetings.js recover): said here, with Recover (what was
            recorded after its last line transcribed, then its notes) and Resume recording. */}
        {data.interrupted && (done || data.interrupted.recovering) && <Interrupted data={data} canResume={canResume} busy={busy} onResume={resumeRec} onRecover={() => act('recover', () => api(`/meetings/${encodeURIComponent(id)}/recover`, { method: 'POST' }))} />}
        {data.carriedOn && !recording && <p className="mt-interrupted mt-carried small muted" role="note"><Icon name="refresh" size={12} /> <span>{t('Bridge AI stopped at {time} while this recorded, and it carried on as soon as it was back.', { time: timeOf(data.carriedOn.cut) })}</span></p>}
        {/* Stopped by itself as the disk filled up, and the computer's sleeps while it recorded. */}
        {data.diskStop && !recording && <p className="mt-interrupted mt-diskstop small" role="status"><Icon name="alert" size={12} /> <span>{diskStopWords(data.diskStop)}</span></p>}
        {!recording && (data.sleeps || []).length > 0 && <p className="mt-slept small muted" role="note"><Icon name="moon" size={12} /> <span>{napsWords(data.sleeps)}</span></p>}
        {!combined && <ImportedFrom data={data} />}
        {!combined && <MergeHint data={data} onMerged={merged} onMsg={setMsg} />}
        {!combined && <Merged data={data} onDone={refresh} onMsg={setMsg} />}
        {micErr && <MicFix stale={micErr.stale} onClose={() => setMicErr(null)} onAllowed={resumeRec} />}
        {msg && <p className={`small mt-msg ${msg.error ? 'error-text' : 'muted'}`} role="status">{msg.text}{msg.act && <> <button type="button" className="link-btn" onClick={msg.act.run}>{msg.act.label}</button></>}</p>}
        {/* A video of the screen that ended early, or wasn't kept: why (the Video view says it too). */}
        {!recording && !watching && <VideoNotes videos={videos} />}
        <div ref={colsRef} className={`mt-cols${two ? '' : ' single'}${two && tw ? ' sized' : ''}${recording ? ' pinned' : ''}`} style={two && tw ? { '--mt-tw': `${tw}px` } : undefined}>
          {recording ? mine : main}
          {two && <Handle axis="x" size={tw || Math.round((colsRef.current?.clientWidth || 900) * 0.44)} min={260} max={Math.max(320, (colsRef.current?.clientWidth || 900) - 320)} invert onSize={setTw} onToggle={recording || watching ? undefined : () => setSplit(false)} label={recording ? t('Resize split') : t('Resize the transcript')} />}
          {recording && main}
          {transcriptPane}
        </div>
        {!combined && !recording && <FileMapRelated meetingId={id} links={data.links} onLinked={refresh} onMsg={setMsg} />}
        {(lines.length > 0 || data.summary || combined) && (noModel
          ? <NeedsModel what={combined ? t('Questions about these meetings need a model.') : fromFile ? t('Questions about this recording need a model.') : t('Questions about this meeting, and its follow-up email, need a model.')} />
          : <AskPanel key={id} path={`/meetings/${encodeURIComponent(id)}/ask`} placeholder={combined ? t('Ask about these meetings') : fromFile ? t('Ask about this recording') : t('Ask about this meeting')} suggestions={done ? (fromFile ? ASK_FILE : ASK_ONE) : []} />)}
        {fix && <FixWord id={id} from={fix.from} onClose={() => setFix(null)} onDone={(t) => { setMsg({ text: t }); refresh() }} />}
        {history && <HistoryDialog id={id} onClose={() => setHistory(false)} onRestored={(what) => { forgetNotes(id); refresh(); setView(what === 'summary' ? 'summary' : 'mine'); if (what === 'notes') setEditMine(true); setMsg({ text: what === 'summary' ? t('The summary is back as it was. What was there is in History.') : t('Your notes are back as they were. What was there is in History.') }) }} />}
        {dialog === 'again' && <TranscribeAgain ids={[id]} onClose={() => setDialog(null)} onDone={(t) => { setMsg({ text: t }); refresh() }} />}
        {dialog === 'calendar' && (
          <Dialog title={t('Your calendar')} onClose={() => setDialog(null)}>
            <PermissionFix pane="calendars" onCheck={() => { setCalAgain((n) => n + 1); refetch('/calendar') }}><p className="small">{t('With your calendar, a meeting takes its name and people from its invite as it starts recording, so the transcript can say who said what. Your events stay on this Mac.')}</p></PermissionFix>
          </Dialog>
        )}
        {dialog === 'delete' && <ConfirmDelete items={[data]} onClose={() => setDialog(null)} onDone={(action) => { if (action === 'delete') onBack?.(); else refresh() }} />}
        {dialog === 'add' && (
          <Dialog title={t('Add a meeting')} onClose={() => setDialog(null)}>
            <div className="mt-fix mt-add-part">
              {addable.length ? (
                <div className="mt-pick-list" role="menu" aria-label={t('Add a meeting')}>
                  {addable.slice(0, 60).map((x) => <button key={x.id} type="button" role="menuitem" className="mt-pick-opt" onClick={() => { setDialog(null); addPart(x) }}><Icon name="meeting" size={16} /><span>{x.title} <small className="muted">{day(x.startedAt)}, {timeOf(x.startedAt)} · {length(x.seconds)}</small></span></button>)}
                </div>
              ) : <p className="muted small">{t('No other meeting can be added: each one is recording, archived, or part of a combined meeting already.')}</p>}
              <div className="mt-dialog-acts"><button type="button" className="ghost-btn" onClick={() => setDialog(null)}>{t('Cancel')}</button></div>
            </div>
          </Dialog>
        )}
        {dialog === 'share' && <ShareMeeting id={id} title={data.title} onClose={() => setDialog(null)} />}
        {dialog === 'export' && <ExportDialog items={[data]} onClose={() => setDialog(null)} />}
        {dialog === 'folder' && <FolderPick items={[data]} folders={foldersOf(list?.meetings)} onClose={() => setDialog(null)} onDone={refresh} />}
        {dialog === 'merge' && <MergePick m={data} list={list?.meetings} onClose={() => setDialog(null)} onDone={merged} />}
        {whoAt && (sheet
          ? <PickSheet title={t('Who said it?')} items={whoItems(whoAt.l)} onClose={() => setWhoAt(null)} />
          : <AtMenu x={whoAt.x} y={whoAt.y} items={whoItems(whoAt.l)} onClose={() => setWhoAt(null)} />)}
        {evMenu && (() => {
          const items = (evMenu.others ? otherEvents : events || []).map((ev) => ({ icon: 'calendar', label: `${ev.title} · ${timeOf(ev.start)}${ev.attendees?.length ? ` · ${(ev.attendees.length === 1 ? t('{n} person', { n: 1 }) : t('{n} people', { n: ev.attendees.length }))}` : ''}`, run: () => takeEvent(ev) }))
          return sheet ? <PickSheet title={evMenu.others ? t('Which meeting was it?') : t('From the calendar')} items={items} onClose={() => setEvMenu(null)} /> : <AtMenu x={evMenu.x} y={evMenu.y} onClose={() => setEvMenu(null)} items={items} />
        })()}
        {naming && (
          <Dialog title={t('Who said it?')} onClose={() => setNaming(null)}>
            <form className="mt-fix" onSubmit={(e) => { e.preventDefault(); if (naming.name.trim()) { if (naming.voice) nameVoice(naming.voice, { name: naming.name.trim() }); else nameLine(naming.l, naming.name.trim()); setNaming(null) } }}>
              <p className="muted small mt-quote">"{naming.l.text.length > 160 ? `${naming.l.text.slice(0, 160)}…` : naming.l.text}"</p>
              <label><span>{t('Name')}</span><input value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} autoFocus maxLength={80} placeholder={t('Their name')} aria-label={t('Their name')} /></label>
              <div className="mt-dialog-acts"><button type="button" className="ghost-btn" onClick={() => setNaming(null)}>{t('Cancel')}</button><button type="submit" className="btn primary small" disabled={!naming.name.trim()}>{t('Name them')}</button></div>
            </form>
          </Dialog>
        )}
        {big != null && pics[big] && <Lightbox pics={pics} at={big} onAt={setBig} onClose={() => setBig(null)} />}
        {dropping && <div className="mt-drop" aria-hidden="true"><Icon name="paperclip" size={18} /> {t('Drop to link them to this meeting. A picture dropped on your notes goes in them.')}</div>}
      </div>
    </div>
  )
}

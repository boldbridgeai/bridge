import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { useMeetings } from '../meetings/recording.jsx'
import { useScreenAccess, useAllowCall, allowSteps } from '../meetings/allowcall.jsx'
import { api, usePoll } from '../../api.js'
import { useSettings, useSwitch, SaveNote } from './General.jsx'
import { useTrial, useFeature } from '../../trials.js'
import { openMemory } from '../meetings/tools.jsx'
import { where } from './search.js'
import { t, tx, currentLang, locale } from '../../i18n/index.js'
import { MEETING_KEYS } from '../../../shared/mentions.js'
import { Advanced, Line, More, Needs } from './Advanced.jsx'
import { BetaSwitch } from './Beta.jsx'
import { RemindersSettings } from '../meetings/reminders.jsx'
import { TemplatesDialog, useTemplates, templateName } from '../meetings/mynotes.jsx'
import ObsidianSync, { SavingState } from './ObsidianSync.jsx'
import { SIZES, SCREEN_SIZES, sizeOf, hourBytes, canRecordScreen } from '../meetings/videorec.js'
import { size as sizeWords } from '../meetings/video.jsx'
import { ReduceAll } from '../meetings/reduce.jsx'
import { choiceName } from '../meetings/choice.jsx'
import { cleanRules } from '../../../shared/capture.js'
import '../meetings/meetings.css'

// Settings › Meetings & Voice › Meetings: its beta feature's switch first (Live Meeting Board);
// which engine turns speech into text (on this computer, or a service you have a key for), the
// language, names and terms, the model that writes the notes and what it does by itself (the
// summary, cleaning up, naming who spoke, and on a Mac Speakers From the Call's Video beside it,
// preparing: on unless turned off, and what each reads goes to that model, so which and where it
// runs is said there), AI Assist's live board (a beta feature: on for every meeting, and what it
// sends where), Answers in AI Assist (meetings.answers: off until you turn it on; what it answers
// from, and what goes where, the web too), calls and their sound (and, in
// the desktop app, the floating card's reminder before a meeting), cropping pictures of a call,
// Meeting Insights (meetings.insights: on by itself once 5 meetings are recorded here, unless you
// set it), saving them as Markdown (how it's gone, said under it) and Bridge AI Sync for Obsidian
// (ObsidianSync.jsx). Under Advanced: the other speech services, suggesting what to ask, who
// spoke, the key that mentions a meeting in a message, the floating card, and where and how notes
// are saved. Server: speech.js, meetings.js.
// Screen recording's sizes, as Settings names them (videorec.js SIZES has what each is).
const SCREEN = { off: [tx('Off'), tx('Pictures of the screen are still kept as it changes; no video is made.')], small: [tx('Small'), tx('Light, and slides and shared screens stay readable.')], medium: [tx('Medium'), tx('Sharper, and smoother when things move.')], full: [tx('Full quality'), tx("The screen's own detail, up to 4K.")] }
const LANGS = [['auto', 'Detect it'], ['en', 'English'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['nl', 'Dutch'], ['hi', 'Hindi'], ['zh', 'Chinese'], ['ja', 'Japanese'], ['ko', 'Korean'], ['ar', 'Arabic'], ['ru', 'Russian'], ['pl', 'Polish'], ['tr', 'Turkish'], ['sv', 'Swedish'], ['uk', 'Ukrainian']]
const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+/, '~')
const WHAT = [['both', tx('The summary and the transcript, two linked notes')], ['one', tx('One note with everything')], ['summary', tx('The summary only')], ['transcript', tx('The transcript only')]]
// A language's name in the app's own (Spanish, Español, スペイン語), else as written above.
const langName = (id, label) => { try { return new Intl.DisplayNames([currentLang()], { type: 'language' }).of(id) || label } catch { return label } }

// When a Call Starts: the call's card asks once (meetings/choice.jsx), and what was kept there with
// Always for (meetings.captureRules, shared/capture.js) is listed here, each with its choice to
// change and Remove. A rule changed to record is a person's change (the server says so otherwise).
const RULE_CHOICES = ['notes', 'screen', 'skip']
const ruleTitle = (r) => (r.by === 'calendar' ? t('Meetings on the {calendar} calendar', { calendar: r.value }) : r.by === 'outside' ? t('Meetings with people outside your company') : t('{app} calls', { app: r.value }))
function CallRules({ m, set }) {
  const rules = cleanRules(m.captureRules)
  const [err, setErr] = useState(null)
  const put = (list) => { setErr(null); set({ captureRules: list }).catch((e) => setErr(e.message)) }
  return (
    <section className="st-sec" data-setting="call-rules">
      <h4>{t('When a Call Starts')}</h4>
      <p className="muted small">{t("The call's card asks once: Notes and sound, Notes, sound and screen, or Not this one. Pick Always for its calendar, its app or people outside your company there, and later calls go that way by themselves.")}</p>
      {rules.length
        ? (
          <div className="cc-rules" role="list">
            {rules.map((r) => (
              <div key={r.id} className="st-row cc-rule" role="listitem">
                <span className="small cc-rule-for">{ruleTitle(r)}</span>
                <select className="st-input cc-rule-choice" value={r.choice} aria-label={t('What to capture for {what}', { what: ruleTitle(r) })} onChange={(e) => put(rules.map((x) => (x.id === r.id ? { ...x, choice: e.target.value } : x)))}>
                  {RULE_CHOICES.map((c) => <option key={c} value={c}>{choiceName(c)}</option>)}
                </select>
                <button type="button" className="ghost-btn" onClick={() => put(rules.filter((x) => x.id !== r.id))} aria-label={t('Remove {what}', { what: ruleTitle(r) })} title={t('Remove. The card asks again for these calls.')}><Icon name="x" size={12} /></button>
              </div>
            ))}
          </div>
        )
        : <p className="muted small cc-rules-none">{t('None kept yet.')}</p>}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </section>
  )
}

// Your templates: their names, and Edit templates for the rest (mynotes.jsx).
function YourTemplates() {
  const { data } = useTemplates()
  const [open, setOpen] = useState(false)
  const list = data?.templates || []
  return (
    <section className="st-sec" data-setting="your-templates">
      <h4>{t('Your Templates')}</h4>
      <p className="muted small">{t('An outline your notes start with, and what the summary looks for. One picks itself for a meeting whose calendar title has its words, or you pick it on the meeting.')}</p>
      <div className="st-row"><span className="small">{list.length ? list.map(templateName).join(', ') : t('None yet.')}</span><button type="button" className="btn small" onClick={() => setOpen(true)}><Icon name="edit" size={12} /> {t('Edit templates')}</button></div>
      {open && <TemplatesDialog onClose={() => setOpen(false)} />}
    </section>
  )
}

// Where notes are saved, the way Granola's and Meetily's Obsidian plugins set it: for the summary
// note and the transcript note each, a folder, subfolders and a file name, from a pattern.
function SaveNotes({ set, pickFolder }) {
  const sv = usePoll('/meetings/saving', 30_000)
  const [f, setF] = useState(null)
  const [moving, setMoving] = useState(null)
  useEffect(() => { if (sv.data && !f) setF(sv.data) }, [sv.data, f])
  if (!f || !sv.data) return <div className="skeleton-rows"><div /></div>
  const d = sv.data
  const put = (key, setting, v) => { setF({ ...f, [key]: v }); if (v !== d[key]) set({ [setting]: typeof v === 'string' ? v.trim() : v }).then(() => sv.refresh()) }
  const field = (key, setting, label, ph) => (
    <label className="st-pattern"><span>{label}</span>
      <input className="st-input mono" value={f[key] ?? ''} placeholder={ph} onChange={(e) => setF({ ...f, [key]: e.target.value })} onBlur={(e) => e.target.value !== d[key] && put(key, setting, e.target.value)} aria-label={label} />
    </label>
  )
  const folderRow = (key, setting, label) => (
    <div className="st-pattern"><span>{label}</span>
      <div className="st-row">
        <input className="st-input mono" value={f[key] ?? ''} onChange={(e) => setF({ ...f, [key]: e.target.value })} onBlur={(e) => e.target.value.trim() && e.target.value !== d[key] && put(key, setting, e.target.value)} aria-label={label} />
        {pickFolder && <button type="button" className="btn small" onClick={async () => { const p = await pickFolder(d[key]).catch(() => null); if (p) put(key, setting, p) }}>{t('Choose…')}</button>}
      </div>
    </div>
  )
  const move = async () => { setMoving('…'); try { const r = await api('/meetings/move-saved', { method: 'POST' }); setMoving(`${r.moved === 1 ? t('Moved {n} meeting.', { n: r.moved }) : t('Moved {n} meetings.', { n: r.moved })}${r.failed.length ? ` ${t("{n} couldn't be: {error}", { n: r.failed.length, error: r.failed[0].error })}` : ''}`); sv.refresh() } catch (e) { setMoving(e.message) } }
  return (
    <>
      <div className="st-row"><span>{t('Save')}</span>
        <select className="st-input" value={f.what} onChange={(e) => put('what', 'saveWhat', e.target.value)} aria-label={t('What to save')}>{WHAT.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}</select>
      </div>
      {f.what !== 'transcript' && (
        <div className="st-group"><b className="small">{f.what === 'one' ? t('Notes') : t('Summary notes')}</b>
          {folderRow('folder', 'folder', t('Folder'))}
          {field('noteSub', 'noteSub', t('Subfolders'), t('none'))}
          {field('noteName', 'noteName', t('File name'), '{title}-summary')}
        </div>
      )}
      {(f.what === 'both' || f.what === 'transcript') && (
        <div className="st-group"><b className="small">{t('Transcripts')}</b>
          {folderRow('transcriptFolder', 'transcriptFolder', t('Folder'))}
          {field('transcriptSub', 'transcriptSub', t('Subfolders'), t('none'))}
          {field('transcriptName', 'transcriptName', t('File name'), '{title}-transcript')}
        </div>
      )}
      <p className="muted small">{t('In the patterns: {patterns}. Empty subfolders: none.', { patterns: '{year} {month} {day} {quarter} {date} {time} {title} {kind}' })}</p>
      <p className="muted small mono mt-path">{d.example.map(tilde).join(' and ')}</p>
      <label className="st-check"><input type="checkbox" checked={f.frontmatter} onChange={(e) => put('frontmatter', 'frontmatter', e.target.checked)} />
        <span><b>{t('Front matter')}</b> <span className="muted small">{t("YAML at the top of each note: the meeting's date, people and more.")} <More>{t("YAML at the top of each note: the meeting's id, date, length, kind, people, and the link between the two notes.")}</More></span></span></label>
      <div className="st-row st-speakers"><span>{t('Speakers')}</span>
        <input className="st-input" value={f.you} onChange={(e) => setF({ ...f, you: e.target.value })} onBlur={(e) => e.target.value.trim() && e.target.value !== d.you && put('you', 'youLabel', e.target.value)} aria-label={t('Your mic, as')} placeholder="You" />
        <input className="st-input" value={f.them} onChange={(e) => setF({ ...f, them: e.target.value })} onBlur={(e) => e.target.value.trim() && e.target.value !== d.them && put('them', 'themLabel', e.target.value)} aria-label={t('The call, as')} placeholder="Them" />
      </div>
      <label className="st-check"><input type="checkbox" checked={f.people} onChange={(e) => put('people', 'linkPeople', e.target.checked)} />
        <span><b>{t('Link people and projects')}</b> <span className="muted small">{t('Who was there, and the projects it was about, as [[links]] for Obsidian.')} <More>{t("In the front matter (people, projects), or under the title with front matter off. Each person is linked by name, so their note gathers their meetings; the projects are the ones Memory knows the meeting for.")}</More></span></span></label>
      {f.people && field('peopleFolder', 'peopleFolder', t('People folder'), t('none'))}
      <label className="st-check"><input type="checkbox" checked={f.keep} onChange={(e) => put('keep', 'keepSaved', e.target.checked)} />
        <span><b>{t('Keep saved notes up to date')}</b> <span className="muted small">{t('Saved again when it changes, unless you changed the note yourself.')} <More>{t("A new summary, title or notes save the meeting again. In an Obsidian vault, what you write outside Bridge AI's part of a note stays as it is. A note whose Bridge AI part you changed is left as you made it, and Save on the meeting writes Bridge AI's version with yours kept beside it. Off: a meeting is written once, and later changes stay in Bridge AI.")}</More></span></span></label>
      {d.misplaced > 0 && (
        <div className="st-note"><Icon name="folder" size={13} /> {d.misplaced === 1 ? t("{n} saved meeting is somewhere these settings don't put it now.", { n: d.misplaced }) : t("{n} saved meetings are somewhere these settings don't put them now.", { n: d.misplaced })}
          <button type="button" className="btn small" disabled={moving === '…'} onClick={move}>{d.misplaced === 1 ? t('Move it here') : t('Move them here')}</button></div>
      )}
      {moving && moving !== '…' && <p className="muted small" role="status">{moving}</p>}
    </>
  )
}
// Names from the call's window: Screen Recording, with why, and Allow (macOS asks once; after that
// it's turned on in System Settings, and applies once Bridge AI restarts: Restart, and Reset and ask
// again if it's still off after, as on a meeting: meetings/allowcall.jsx). Only on the computer it's
// for, where it can be asked. Looked at again whenever you come back to the window.
function ScreenNames() {
  const { data, refresh, here } = useScreenAccess()
  const rec = !!useMeetings()?.rec
  const [asked, setAsked] = useState(false)
  const [err, setErr] = useState(null) // macOS couldn't be asked, and why
  const a = useAllowCall('screen', { recording: rec, started: data?.started, onAsked: refresh })
  if (!here || data?.allowed == null) return null
  const steps = !data.allowed && (asked || a.stage !== 'off')
  const s = allowSteps('screen', a)
  return (
    <div className="st-row st-screen-names">
      <span><b>{t('Names from the call')}</b> <span className="muted small">{data.allowed
        ? t('Screen Recording is on: the names your call shows go on the transcript. Only the words are kept, never the picture.')
        : steps ? t('Turn on Bridge AI under System Settings › Privacy & Security › Screen & System Audio Recording, in Screen Recording.')
          : t('Screen Recording puts the names your call shows on the transcript. Only the words are kept, never the picture.')}{steps && s.say}</span>{err && <span className="error-text small"> {err}</span>}</span>
      {!data.allowed && (steps
        ? <span className="st-screen-acts">{s.acts}</span>
        : <button type="button" className="btn small" onClick={async () => { setErr(null); try { await api('/calls/screen', { method: 'POST' }); setAsked(true) } catch (e) { setErr(t("Couldn't ask macOS: {error}", { error: e.message })) } refresh() }}>{t('Allow')}</button>)}
    </div>
  )
}
// Voices in a room, and a room on a call (server/voices.js), only where it can run: told apart by the voice model, and,
// if you want, remembered by voice once named. Turning it on downloads the model (30 MB) with its
// progress here; otherwise it waits for the first Who spoke on a meeting.
function RoomVoices({ v, m, set, refresh }) {
  const [msg, setMsg] = useState(null)
  const on = (yes) => set({ roomVoices: yes }).then(() => { if (yes && !v.have) return api('/meetings/voices/download', { method: 'POST' }).then(refresh) }).catch((e) => setMsg(e.message))
  const forget = () => api('/meetings/voices/forget', { method: 'POST' }).then(() => { setMsg(t('Forgotten.')); refresh() }).catch((e) => setMsg(e.message))
  return (
    <section className="st-sec st-voices" data-setting="who-spoke">
      <h4>{t('Who Spoke')}</h4>
      <label className="st-check">
        <input type="checkbox" checked={m.roomVoices === true} onChange={(e) => on(e.target.checked)} />
        <span><b>{t('Tell voices apart in a room')}</b> <span className="muted small">{t('Speaker 1, Speaker 2 and so on, worked out on this computer.')} <More>{`${t('It uses a small voice model ({model}, {mb} MB, {license}), downloaded the first time.', { model: v.label, mb: v.mb, license: v.license })} ${t('With your mic only (no call), each line says Speaker 1, Speaker 2 and so on, by voice, worked out on this computer. In a room on a call, the voices on your mic are told apart too, beside the call\'s. Name a speaker once and all their lines take the name.')}${v.live ? '' : ` ${t('On this computer it runs once a meeting ends, so the transcript keeps up while it records.')}`}`}</More></span></span>
      </label>
      <label className="st-check">
        <input type="checkbox" checked={m.callVoices !== false} onChange={(e) => set({ callVoices: e.target.checked })} />
        <span><b>{t('Tell voices apart on a call')}</b> <span className="muted small">{t('Once the call ends, on this computer.')} <More>{t("The call's sound is one for everyone on it, so each voice is told apart the same way, once the call ends, and named from what's said, who was invited and the names the call showed. By itself, on this computer: the model downloads after the first call with more than one other person.")}</More></span></span>
      </label>
      <label className="st-check">
        <input type="checkbox" checked={m.learnVoice !== false} onChange={(e) => set({ learnVoice: e.target.checked })} />
        <span><b>{t('Learn my voice')}</b> <span className="muted small">{t('So a room knows which voice is you. Kept on this computer only.')} {v.mine ? t('Learned.') : ''} <More>{t("From your mic on calls where it hears only you, so a meeting in a room knows which voice is you without your naming it. With others in the room on your mic, only from the voice that already sounds like you. It's a few hundred numbers for how your voice sounds, on this computer only.")}</More></span></span>
      </label>
      <ScreenNames />
      {v.downloading && <p className={`small ${v.downloading.error ? 'error-text' : 'muted'}`} role="status">{v.downloading.error || t('Downloading the voice model: {n}%', { n: v.downloading.percent })}</p>}
      <label className="st-check">
        <input type="checkbox" checked={m.rememberVoices === true} onChange={(e) => set({ rememberVoices: e.target.checked })} />
        <span><b>{t('Remember voices you name')}</b> <span className="muted small">{t('Named by voice next time. Kept on this computer only.')} <More>{t("Then someone you've named is named by their voice in the next meeting. What's kept is a few hundred numbers for how each voice sounds, with their name, on this computer only, and never sent anywhere.")}</More></span></span>
      </label>
      {v.known > 0 && <div className="st-row"><button type="button" className="btn small" onClick={forget}><Icon name="trash" size={12} /> {v.known === 1 ? t('Forget {n} voice', { n: v.known }) : t('Forget {n} voices', { n: v.known })}</button></div>}
      {msg && <p className="muted small" role="status">{msg}</p>}
    </section>
  )
}
// Settings › Model Providers at its speech services, where their keys go; Speech to Text, the tab after Dictation.
const openSpeechKeys = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers-speech' } }))
const openVoice = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'voice' } }))
const openProviders = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } }))
// Meeting notes' model is picked in one place: Models for Each Task.
const openModelJobs = () => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'model-jobs' } }))

export default function Meetings({ onOpenAgent }) {
  const { s, save, note } = useSettings()
  const sp = usePoll('/speech', 3000)
  const [models, setModels] = useState(null)
  const [auto, setAuto] = useState(null) // the model Automatic is, as the server picks it (server/index.js pickFor)
  const [short, setShort] = useState(null) // with Auto, the model on this computer that writes short meetings' notes
  const [vocab, setVocab] = useState(null)
  const [instr, setInstr] = useState(null)
  const saving = usePoll('/meetings/saving', 30_000).data // how saving has gone (meetings.js savingState)
  // Preparing for meetings needs the calendar: only where there's one (a Mac).
  const conf = usePoll('/config', 10 * 60 * 1000).data
  const calendar = conf?.calendar === true
  const home = useFeature('home') // Home: named only when it's there
  const liveBoard = useTrial('meeting-board') // AI Assist's live board, a beta feature
  const [web, setWeb] = useState(null) // the route that looks things up on the web (consult.js: Perplexity), once asked
  const [insightsOn, setInsights] = useSwitch(s?.effective?.meetings?.insights === true, (insights) => save({ meetings: { insights } }))
  // Out of Beta Features in 3.23.1 (server/index.js FEATURES): Speakers From the Call's Video, on a
  // Mac, on unless turned off; Answers in AI Assist off until turned on.
  const [answersOn, setAnswers] = useSwitch(s?.effective?.meetings?.answers === true, (answers) => save({ meetings: { answers } }))
  const [videoOn, setVideo] = useSwitch(s?.effective?.meetings?.callVideo !== false, (callVideo) => save({ meetings: { callVideo } }))
  const macServer = conf?.platform === 'darwin' // (Apple's Vision reads the call's pictures, on the computer that records)
  const screen = useScreenAccess(macServer && videoOn).data // it looks only once Screen Recording is on
  useEffect(() => { api('/consult').then((l) => setWeb((Array.isArray(l) ? l : []).find((x) => x.id === 'perplexity') || { available: false }), () => setWeb({ available: false })) }, [])
  useEffect(() => { api('/chat/models').then((r) => { setModels(r.models || []); setAuto(r.automatic || null); setShort(r.short || null) }).catch(() => setModels([])) }, [])
  const m = s?.effective?.meetings || {}
  // Watching the call's window by itself (server/sights.js watchOn): only when turned on here, by a
  // person (this computer's own window, or a phone paired with it: the server says why not elsewhere).
  const watchOn = m.screenWatch === true
  useEffect(() => { if (s) { setVocab(m.vocabulary || ''); setInstr(m.instructions || '') } }, [s]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!s || !sp.data) return <div className="skeleton-rows"><div /><div /><div /></div>
  const d = sp.data
  const set = (patch) => save({ meetings: patch }).then(() => sp.refresh())
  const mac = window.bridgeApp?.platform === 'darwin'
  const win = window.bridgeApp?.platform === 'win32'
  const hide = ['sharing', 'always', 'never'].includes(m.floatHide) ? m.floatHide : 'sharing'
  const card = !['off', 'menubar'].includes(m.floatCard) || (m.floatCard === 'menubar' && !mac)
  // Reminded before meetings, unless turned off: before there was a switch of its own, Prepare for
  // each meeting off meant none (server/meetprep.js reminds).
  const remind = typeof m.remind === 'boolean' ? m.remind : m.prep !== false
  const model = d.local.models.find((x) => x.id === d.local.model)
  const pickFolder = window.bridgeApp?.pickFolder
  // A speech service: first when it's the one picked or its key is saved, else under Advanced.
  const service = (x) => (
    <label key={x.id} className={`mt-engine ${d.engine === x.id ? 'on' : ''}`}>
      <input type="radio" name="engine" checked={d.engine === x.id} onChange={() => set({ engine: x.id })} />
      <span className="mt-engine-main"><b>{x.custom ? t('Another OpenAI-style service') : x.label}</b><small>{x.custom ? t('Its address, key and model, in {place}', { place: where('providers-speech') }) : x.price[x.model] ? t('{model}, {price} an hour', { model: x.model, price: x.price[x.model] }) : x.model}</small></span>
      {x.ready ? <span className="mt-state good">{t('Key saved')}</span> : <button type="button" className="link-btn" onClick={(e) => { e.preventDefault(); openSpeechKeys() }}>{x.custom ? t('Set it up') : t('Add a key')}</button>}
    </label>
  )
  const mine = d.services.filter((x) => x.ready || d.engine === x.id)
  const others = d.services.filter((x) => !mine.includes(x))
  // The model that writes the notes, and with it names who spoke and prepares: which, and where it
  // runs, said where each is turned on (what it reads leaves this computer unless it's local). It's
  // picked in one place, Models for Each Task's Meeting notes (auto: the one that gives now).
  const notes = models && auto ? models.find((x) => x.id === auto) || null : null
  const by = notes ? (notes.via === 'local' ? t('{model}, on this computer', { model: notes.label }) : t('{model}, at {provider}', { model: notes.label, provider: notes.provider })) : null
  const prepWhy = home ? t("Fifteen minutes before a meeting with other people, AI Assist suggests goals and questions, with the model that writes your notes, from who's coming, last time with them, the invite and your mail with them. Off, it does this only when you ask, with AI Assist on the meeting in Calendar, or Prepare on Home.")
    : t("Fifteen minutes before a meeting with other people, AI Assist suggests goals and questions, with the model that writes your notes, from who's coming, last time with them, the invite and your mail with them. Off, it does this only when you ask, with AI Assist on the meeting in Calendar.")

  return (
    <div className="st-sections st-meet">
      <SaveNote note={note} />
      {/* The beta feature of meetings, its switch marked Beta, at the top of the tab. */}
      <BetaSwitch id="meeting-board" />

      <section className="st-sec" data-setting="transcribe">
        <h4>{t('Transcribe with')}</h4>
        <p className="muted small">{t('On this computer it\'s free and private; a service costs a little per hour of audio.')} <More>{t("Speech is turned into text as you talk, a few seconds at a time. On this computer it's free and never leaves this computer; a service is quicker on an older computer and costs a little per hour of audio.")}</More></p>
        {d.auto && (d.apple?.available || d.engine === 'apple') && <p className="small">{d.engine === 'apple' ? t("Using the Mac's own speech until the speech model is on this computer. Pick one to keep it.") : t("Using the speech model on this computer when it's ready, else the Mac's own speech. Pick one to keep it.")}</p>}
        <div className="mt-engines" role="radiogroup" aria-label={t('Speech engine')}>
          <label className={`mt-engine ${d.engine === 'local' ? 'on' : ''}`}>
            <input type="radio" name="engine" checked={d.engine === 'local'} onChange={() => set({ engine: 'local' })} />
            <span className="mt-engine-main"><b>{t('On this computer')}</b><small>{t('{model}, the speech model picked in Speech Models. Free and private.', { model: model?.label || 'Parakeet' })}</small></span>
            <span className={`mt-state ${d.local.ready ? 'good' : ''}`}>{d.local.ready ? t('Ready') : t('Needs a download')}</span>
          </label>
          {(d.apple?.available || d.engine === 'apple') && (
            <label className={`mt-engine ${d.engine === 'apple' ? 'on' : ''}`}>
              <input type="radio" name="engine" checked={d.engine === 'apple'} onChange={() => set({ engine: 'apple' })} />
              <span className="mt-engine-main"><b>{t("The Mac's own speech")}</b><small>{t("Apple's transcriber, built into macOS 26 and later. Nothing to install, free and private.")}</small></span>
              <span className={`mt-state ${d.apple?.available ? 'good' : ''}`}>{d.apple?.available ? t('Ready') : t('Not on this Mac')}</span>
            </label>
          )}
          {mine.map(service)}
        </div>
        {d.engine === 'local' && (
          <div className="st-row" data-setting="meetings-speech-model">
            <span className="muted small">{model?.have
              ? t('{model}, the one voice notes and dictation use too.', { model: model.label })
              : d.standIn === 'apple' ? t("{model} isn't downloaded yet, so the Mac's own speech is used until it is.", { model: model?.label || 'Parakeet' })
                : t("{model} isn't downloaded yet. It downloads when your first meeting starts, or now from Speech Models.", { model: model?.label || 'Parakeet' })}</span>
            <button type="button" className="btn small" onClick={openVoice}><Icon name="mic" size={12} /> {t('Speech models')}</button>
          </div>
        )}
      </section>
      {others.length > 0 && (
        <Advanced order={10}>
          <section className="st-sec" data-setting="speech-services">
            <h4>{t('Speech Services')}</h4>
            <p className="muted small">{t('Quicker on an older computer. Each costs a little per hour of audio, with your own key.')}</p>
            <div className="mt-engines" role="radiogroup" aria-label={t('Speech services')}>{others.map(service)}</div>
          </section>
        </Advanced>
      )}

      <section className="st-sec" data-setting="meeting-language">
        <Line label={t('Language')} title={t('An English-only model always listens for English.')}>
          <select className="st-input" value={m.language || 'auto'} onChange={(e) => set({ language: e.target.value })} aria-label={t('Meeting language')}>
            {LANGS.map(([id, label]) => <option key={id} value={id}>{id === 'auto' ? t('Detect it') : langName(id, label)}</option>)}
          </select>
        </Line>
        {d.engine === 'local' && Array.isArray(model?.languages) && m.language && m.language !== 'auto' && !model.languages.includes(m.language) && <p className="st-note warn small"><Icon name="info" size={13} /> {t("{model} doesn't hear this language. Pick Whisper in Speech Models, or a speech service above.", { model: model.label })}</p>}
      </section>

      <section className="st-sec" data-setting="names-terms">
        <h4>{t('Names and terms')}</h4>
        <p className="muted small">{t("Memory keeps the names and words from your meetings and dictations, so they're heard and spelled right.")} <More>{t("Memory keeps the people, organizations and words from your meetings and dictations: how they're spelled, how they get misheard, who and what they are. The speech engine listens for them, transcripts show them fixed, and notes get them right. It grows as you fix words and as summaries are written.")}</More></p>
        <div className="st-row"><button type="button" className="btn small" onClick={() => (onOpenAgent ? onOpenAgent('view:memory') : openMemory())}><Icon name="book" size={12} /> {t('Open Memory')}</button>
          {/* The names it gets wrong, as a list beside your snippets (Dictation's Words and Snippets). */}
          <button type="button" className="link-btn" data-open="dictation-words" onClick={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'dictation-words' } }))}>{t('Words and Snippets')}</button></div>
        <input className="st-input" value={vocab ?? ''} onChange={(e) => setVocab(e.target.value)} onBlur={() => vocab !== (m.vocabulary || '') && set({ vocabulary: vocab.trim() })} placeholder={t('More words to listen for, e.g. Kubernetes, OKRs')} aria-label={t('More words to listen for')} title={t("The meeting's title and invitees are added by themselves.")} />
      </section>

      <section className="st-sec" data-setting="notes-model">
        <h4>{t('Notes are written by')}</h4>
        <p className="muted small" data-notes-where>{!models ? '\u00a0'
          : !notes ? t('No model to write them yet: sign in to an agent, or add one in {place}.', { place: where('providers') })
          : notes.via === 'local' ? t('{model} runs on this computer: what it reads stays here.', { model: notes.label })
            : t('{model}, at {provider}: the transcript, and what each one below reads, go there.', { model: notes.label, provider: notes.provider })}</p>
        {short && <p className="muted small" data-notes-short>{t('Meetings up to about {n} minutes are written by {model} on this computer instead (Auto, in {place}).', { n: short.minutes, model: short.label, place: where('model-jobs') })}</p>}
        <div className="st-row" data-notes-pick>
          <span className="muted small">{t('Picked in {place}, with the models to fall back on.', { place: where('model-jobs') })}</span>
          <button type="button" className="btn small" onClick={openModelJobs}>{t('Change it')}</button>
        </div>
        <label className="st-check">
          <input type="checkbox" checked={m.autoSummary !== false} onChange={(e) => set({ autoSummary: e.target.checked })} />
          <span><b>{t('Write the summary when a meeting ends')}</b> <span className="muted small">{t('Otherwise, Summarize on the meeting when you want it.')}</span></span>
        </label>
        {/* On unless turned off, and each sends what it reads to that model: said here, not under Advanced. */}
        <label className="st-check" data-setting="transcript-cleanup">
          <input type="checkbox" checked={m.cleanup ?? m.autoSummary !== false} onChange={(e) => set({ cleanup: e.target.checked })} />
          <span><b>{t('Clean up the transcript when a meeting ends')}</b> <span className="muted small">{t('Misheard words fixed from the invite, its files and Memory; Undo puts a line back.')} <More>{t('The model fixes misheard words and names from what the meeting is about (its invite, files and Memory) and leaves out words nobody said. Each fixed line says what was heard, and Undo puts it back.')}</More></span></span>
        </label>
        <label className="st-check" data-setting="name-speakers">
          <input type="checkbox" checked={m.nameSpeakers !== false} onChange={(e) => set({ nameSpeakers: e.target.checked })} />
          <span><b>{t('Name who spoke on the call')}</b> <span className="muted small">{t('From names said, the invite and what the call shows on screen, before the first summary.')} <More>{t("Before the first summary, the model works out who said each of Them's lines from names said, the invite and the screen. On a Mac, a watched screen is read while the call talks, and those pictures aren't kept. With one other person invited, it's them. In a room, the voices told apart are named the same way.")}</More></span></span>
        </label>
        {/* Speakers From the Call's Video, on a Mac: on unless turned off, with naming who spoke on and
            the call's window watched (Screen, below), and looking only once Screen Recording is on
            (server/sights.js), which it says. */}
        {macServer && (
          <div data-setting="call-video">
            <Needs {...(m.nameSpeakers === false ? { what: t('Name who spoke on the call'), on: false, onTurnOn: () => set({ nameSpeakers: true }) } : { what: t("Watch the call's window by itself"), on: watchOn, onTurnOn: () => set({ screenWatch: true }) })}>
              <label className="st-check">
                <input type="checkbox" checked={videoOn} onChange={(e) => setVideo(e.target.checked)} />
                <span><b>{t("Speakers From the Call's Video")}</b> <span className="muted small">{t('On a call, whose mouth moves on its video names who said what.')} <More>{t("While a call records and someone talks, a few pictures of the call's window are read on this Mac for whose mouth is moving and the name under that face, so the transcript says who said what, people sharing a room's camera too. Only who was seen talking, and when, is kept: never the pictures. It needs Screen Recording, as names from the screen do.")}</More></span></span>
              </label>
              {videoOn && screen?.allowed === false && <p className="muted small" data-video-screen>{t('It waits for Screen Recording, which names from the call need too ({place}).', { place: where('who-spoke') })}</p>}
            </Needs>
          </div>
        )}
        {calendar && <label className="st-check" data-setting="prep">
          <input type="checkbox" checked={m.prep !== false} onChange={(e) => set({ prep: e.target.checked })} />
          <span><b>{t('Prepare for each meeting')}</b> <span className="muted small">{by
            ? t('Fifteen minutes before, AI Assist reads the invite and your mail with the people invited, with {by}.', { by })
            : t('Fifteen minutes before, AI Assist reads the invite and your mail with the people invited, with the model above.')} <More>{`${prepWhy}${window.bridgeApp?.desktop ? ` ${t('In the desktop app, the floating card shows them ten minutes before, with Join.')}` : ''}`}</More></span></span>
        </label>}
      </section>

      {/* AI Assist's live board, a beta feature: on for every meeting or not, and what it sends where. */}
      {liveBoard && (
        <section className="st-sec" data-setting="meeting-board">
          <h4 className="st-wand"><Icon name="wand" size={13} /> {t('Live Board')}</h4>
          <label className="st-check">
            <input type="checkbox" checked={m.board === true} onChange={(e) => set({ board: e.target.checked })} />
            <span><b>{t('Keep a live board, in every meeting')}</b> <span className="muted small">{t("Decisions, a timeline, who does what and open questions, on a whiteboard of the meeting's own.")} <More>{t("While a meeting records, AI Assist keeps a whiteboard of it from what's said: what's decided, a timeline with owners and dates, who does what and the open questions, each a suggestion to keep or discard. The Board on a meeting turns it on or off there, and for the meetings after.")}</More></span></span>
          </label>
          <p className="muted small" data-board-where>{!models ? ' ' : !notes ? t('No model to keep it with yet: sign in to an agent, or add one in {place}.', { place: where('providers') })
            : notes.via === 'local' ? t("While a meeting records, about once a minute, what's been said since and what's on the board go to {model}, on this computer: they stay here.", { model: notes.label })
              : t("While a meeting records, about once a minute, what's been said since and what's on the board go to {model} ({provider}). Nothing else is sent.", { model: notes.label, provider: notes.provider })}</p>
        </section>
      )}

      {/* Answers in AI Assist: off until turned on; what it does and what goes where (the web too) said
          whether it's on or not, so it's known before it's turned on. */}
      <section className="st-sec" data-setting="assist-answers">
        <h4 className="st-wand"><Icon name="wand" size={13} /> {t('Answers in AI Assist')}</h4>
        <label className="st-check">
          <input type="checkbox" checked={answersOn} onChange={(e) => setAnswers(e.target.checked)} />
          <span><b>{t('Answer questions raised in a meeting')}</b> <span className="muted small">{t('A question raised while AI Assist is on is answered on a card, from your meetings and files first.')} <More>{t('While a meeting records with AI Assist on, a question raised that has a general or factual answer is answered on a card: from your past meetings, notes, files and meeting memory first, else from what the model knows, which may be out of date.')}</More></span></span>
        </label>
        <p className="muted small" data-answers-model>{!models ? ' ' : !notes ? t('No model to answer with yet: sign in to an agent, or add one in {place}.', { place: where('providers') })
          : notes.via === 'local' ? t('The questions, and the past meetings that may answer them, go to {model}, on this computer: they stay here.', { model: notes.label })
            : t('The questions, and the past meetings that may answer them, go to {model} ({provider}) with what AI Assist reads already.', { model: notes.label, provider: notes.provider })}</p>
        <p className="muted small" data-answers-web>{!web ? ' ' : web.available
          ? t('A question that needs current facts is looked up on the web with your Perplexity key. Only the question goes to Perplexity, never the transcript, your notes or files.')
          : <>{t('To look up questions that need current facts on the web, add a Perplexity key. Only the question would go to Perplexity, never the transcript, your notes or files.')} <button type="button" className="link-btn" onClick={openProviders}>{t('Open Model Providers')}</button></>}</p>
      </section>

      <section className="st-sec" data-setting="calls">
        <h4>{t('Calls')}</h4>
        {/* The floating card's reminder before a meeting (desktop/main.js): only in the desktop app,
            with a calendar, and only while there's a card to show it on. The card's own menu turns
            it off too, and says it's turned back on here. */}
        {calendar && window.bridgeApp?.desktop && (
          <div data-setting="meeting-remind">
            <Needs what={t('the floating card')} on={card} onTurnOn={() => set({ floatCard: 'meetings' })}>
              <label className="st-check">
                <input type="checkbox" checked={remind} onChange={(e) => set({ remind: e.target.checked })} disabled={!card} />
                <span><b>{t('Remind me before meetings')}</b> <span className="muted small">{t('The floating card, ten minutes before a meeting with other people, with Join.')} <More>{t('Ten minutes before a meeting with other people, the floating card shows it with Join and what to go in with. Its menu puts it off until a minute before, hides it until the next meeting or turns these reminders off. Never over a screen you share.')}</More></span></span>
              </label>
            </Needs>
          </div>
        )}
        <label className="st-check" data-setting="call-audio">
          <input type="checkbox" checked={m.callAudio !== false} onChange={(e) => set({ callAudio: e.target.checked })} disabled={!d.canRecordCall} />
          <span><b>{t('Record the other side of calls')}</b> <span className="muted small">{d.canRecordCall ? t('What your Mac plays (Zoom, Meet, Teams), so the transcript says You or Them. macOS asks once.') : t('On a Mac with macOS 14.2 or later. Here your mic records the meeting, which still hears a call on speakers.')}</span></span>
        </label>
        <label className="st-check">
          <input type="checkbox" checked={m.detect !== false} onChange={(e) => set({ detect: e.target.checked })} disabled={!d.canWatchCalls} />
          <span><b>{t('Notice calls')}</b> <span className="muted small">{d.canWatchCalls ? t('Ask what to capture when a call starts. Nothing is recorded until you choose, or a choice you kept below says so.') : t('In the desktop app on a Mac with macOS 14 or later.')} <More>{d.canWatchCalls ? t('When Zoom, Teams, Meet, FaceTime, Slack or another call app starts using your mic, ask once: Notes and sound, Notes, sound and screen, or Not this one; when the call ends, offer to stop. Nothing is recorded until you choose, or a choice you kept says so.') : undefined}</More></span></span>
        </label>
        <label className="st-check">
          <input type="checkbox" checked={m.autoStop !== false} onChange={(e) => set({ autoStop: e.target.checked })} disabled={!d.canWatchCalls || m.detect === false} />
          <span><b>{t('Stop by itself when the call ends')}</b> <span className="muted small">{t('Two minutes after, unless you keep it going.')}</span></span>
        </label>
        {/* Worked out on this computer from the picture alone (meetings/crop.js); both pictures are kept. */}
        <label className="st-check" data-setting="crop-shots">
          <input type="checkbox" checked={m.cropShots !== false} onChange={(e) => set({ cropShots: e.target.checked })} />
          <span><b>{t("Crop pictures of a call to what's shared")}</b> <span className="muted small">{m.cropShots !== false
            ? t("The slide or page, without the people and the call's buttons. Whole screen on a picture puts it back.")
            : t('Pictures stay whole. Crop on a picture of a call crops that one.')} <More>{t("When a watched screen shows a call, its pictures keep the slide or page being shared, and leave out the people beside it, the call's buttons and its window. Only when the picture plainly shows a call, and never into what's shared. Worked out on this computer; the picture as it was taken is kept too.")}</More></span></span>
        </label>
      </section>

      {(d.canWatchCalls || cleanRules(m.captureRules).length > 0) && <CallRules m={m} set={set} />}

      {/* The screen, off unless turned on (the owner, 9 Dec: a Take notes start brought up a screen
          prompt): a meeting records its sound and notes only. Two choices, each for every computer:
          the call's window watched by itself while a call records (meetings.screenWatch: names and
          who's talking read off it, server/meetings.js lookAround, sights.js), and a video of the
          screen at a size (below). Watch screen and Record screen on a meeting's card start either
          for that meeting.
          How big a meeting's video of the screen is made (videorec.js SIZES), for every computer:
          Off unless a size is picked (since 3.27.0; Small before), and then none is made unless
          Record screen is pressed for a meeting (on its floating card or recording bar), at Small.
          With a size, Record the screen too by Start recording is offered as well. Where a picker
          is, the window being shared can be picked alone (not on macOS 14 nor Windows, where it's
          the whole main screen). Under it, every video kept made smaller (Reduce all videos,
          reduce.jsx). */}
      <section className="st-sec" data-setting="screen-video">
        <h4>{t('Screen')}</h4>
        <p className="muted small">{t("The screen is off unless you turn it on: a meeting records its sound and your notes. Notes, sound and screen, on a call's card or a meeting's floating card, watches it for that meeting.")}</p>
        <label className="st-check" data-setting="screen-watch">
          <input type="checkbox" checked={watchOn} onChange={(e) => set({ screenWatch: e.target.checked })} />
          <span><b>{t("Watch the call's window by itself")}</b> <span className="muted small">{t("While a call records, the names its window shows and who's talking on its video, for who said what. Only the words are kept, never a picture.")} <More>{t('Bridge AI asks for Screen Recording the first time it needs it, on the meeting, never before. Off, nothing on the screen is looked at unless you press Watch screen or Record screen.')}</More></span></span>
        </label>
        <b className="small mt-screen-sub">{t('Screen recording')}</b>
        <div role="radiogroup" aria-label={t('Screen recording')}>
          {SCREEN_SIZES.map((k) => {
            const S = SIZES[k]
            const on = sizeOf(m.screenVideo) === k
            return (
              <label key={k} className={`mt-engine ${on ? 'on' : ''}`} data-size={k}>
                <input type="radio" name="screen-video" checked={on} onChange={() => set({ screenVideo: k })} />
                <span className="mt-engine-main"><b>{t(SCREEN[k][0])}</b><small>{t(SCREEN[k][1])}{S ? ` ${t('Up to {w} pixels wide, {fps} frames a second: at most about {size} an hour.', { w: S.w, fps: S.fps, size: sizeWords(hourBytes(k)) })}` : ''}</small></span>
              </label>
            )
          })}
        </div>
        {canRecordScreen() && <p className="muted small">{sizeOf(m.screenVideo) === 'off' ? t("To record one meeting's screen anyway, press Record screen on its floating card or recording bar. It's made at Small.") : t("A meeting's screen is recorded when you tick Record the screen too by Start recording, or press Record screen on its floating card.")}</p>}
        {canRecordScreen() && !window.bridgeApp?.screenByHelper && !win && sizeOf(m.screenVideo) !== 'off' && <p className="muted small">{t('To record one window only, pick that window when asked which screen.')}</p>}
        <ReduceAll />
      </section>

      {/* Meeting Insights: on by itself once there are meetings to add up, unless you set it (server/index.js insightsByItself). */}
      <section className="st-sec" data-setting="meeting-insights">
        <label className="st-check">
          <input type="checkbox" checked={insightsOn} onChange={(e) => setInsights(e.target.checked)} />
          <span><b>{t('Meeting Insights')}</b> <span className="muted small">{t('Your meetings added up, and the people you meet.')}{conf?.featuresAuto?.['meeting-insights'] && insightsOn ? ` ${t('Turned on by itself on {date}, once there were meetings to add up.', { date: new Date(conf.featuresAuto['meeting-insights']).toLocaleDateString(locale(), { month: 'long', day: 'numeric' }) })}` : ''} <More>{t('Your meetings added up (how much time, when in the week, which series, your share of the talk) and the people you meet, worked out on this computer. It turns on by itself once 5 meetings are recorded here, unless you turn it off.')}</More></span></span>
        </label>
      </section>

      {/* Your own templates (meetnotes.js): an outline your notes start with, and what the summary looks for. */}
      <YourTemplates />

      {/* Your to-dos in Apple Reminders: on a Mac with Reminders only (todos.js). */}
      <RemindersSettings />

      <section className="st-sec" data-setting="save-markdown">
        <label className="st-check">
          <input type="checkbox" checked={m.autoSave !== false} onChange={(e) => set({ autoSave: e.target.checked, ...(m.folder ? {} : { folder: d.folder }) })} />
          <span><b>{t('Save every meeting as Markdown')}</b> <span className="muted small">{t('In {folder}, for Obsidian or any notes app.', { folder: tilde(d.folder) })} <More>{t('As it ends, and again with its summary once that\'s written.')}</More></span></span>
        </label>
        <SavingState data={saving} />
      </section>

      <ObsidianSync s={s} save={save} saving={{ auto: m.autoSave !== false }} />

      <Advanced order={20}>
        <section className="st-sec" data-setting="meeting-assist">
          <h4 className="st-wand"><Icon name="wand" size={13} /> {t('AI Assist')}</h4>
          <label className="st-check">
            <input type="checkbox" checked={m.assist === true} onChange={(e) => set({ assist: e.target.checked })} />
            <span><b>{t('Suggest what to ask, in every meeting')}</b> <span className="muted small">{t('While a meeting records, what to ask or check next.')} <More>{t("While a meeting records, AI Assist reads along with the model that writes your notes and suggests what to ask or check next, from what's said, the invite and the files that go with it. AI Assist › Suggest what to ask on a meeting turns it on or off there, and for the meetings after.")}</More></span></span>
          </label>
          <label className="st-row" title={t("The slider on a meeting's Suggestions, while it records, changes it too")}>
            <span>{t('How often it suggests something')}</span>
            <select className="st-input" value={['low', 'high'].includes(m.assistLevel) ? m.assistLevel : 'medium'} onChange={(e) => set({ assistLevel: e.target.value })} aria-label={t('How often AI Assist suggests something')}>
              <option value="low">{t('Low: one thing, every few minutes, only when something stands out')}</option>
              <option value="medium">{t('Medium: up to three, about once a minute')}</option>
              <option value="high">{t('High: up to three, about every 30 seconds')}</option>
            </select>
          </label>
          <textarea className="st-input" rows={2} value={instr ?? ''} onChange={(e) => setInstr(e.target.value)} onBlur={() => instr !== (m.instructions || '') && set({ instructions: instr.trim() })} placeholder={t('e.g. Keep it under ten bullets. Note any numbers mentioned.')} aria-label={t('Your own instructions for every summary')} title={t('Your own instructions for every summary, if you like')} />
        </section>
      </Advanced>

      {d.voices?.offered && <Advanced order={30}><RoomVoices v={d.voices} m={m} set={set} refresh={() => sp.refresh()} /></Advanced>}

      <Advanced order={40}>
        <section className="st-sec" data-setting="mention-meeting">
          <Line label={t('Mention a Meeting')} hint={t('Type it in a message box to give an agent a meeting to read.')}
            title={`${t('In an agent\'s message box, type it and a few words of the meeting\'s name, and pick it: the agent gets the meeting as a file to read, with its summary and action items, your notes and the transcript.')} ${t('Meetings recorded on your other computers are offered too.')}`}>
            <select className="st-input" value={MEETING_KEYS.includes(m.mentionKey) ? m.mentionKey : '@'} onChange={(e) => set({ mentionKey: e.target.value === '@' ? null : e.target.value })} aria-label={t('The key that mentions a meeting')}>
              {MEETING_KEYS.map((k) => <option key={k} value={k}>{k === '@' ? t('@, with the files') : k}</option>)}
            </select>
          </Line>
        </section>
      </Advanced>

      {window.bridgeApp?.desktop && (
        <Advanced order={50}>
          <section className="st-sec" data-setting="float-card">
            <Line label={t('The floating card')} hint={card
              ? t('Over your other windows: the recording, with Pause and Stop, and Take notes when a call starts.')
              : m.floatCard === 'menubar' && mac ? t('The time in the menu bar while a meeting records. It stays out of a window you share.') : t('Nothing over your other windows.')}
>
              <select className="st-input" value={m.floatCard === 'menubar' && !mac ? 'meetings' : m.floatCard || 'meetings'} onChange={(e) => set({ floatCard: e.target.value })} aria-label={t('The floating card')}>
                <option value="meetings">{t('During calls and meetings')}</option>
                <option value="always">{t('Always, with what needs you')}</option>
                {mac && <option value="menubar">{t('In the menu bar instead')}</option>}
                <option value="off">{t('Off')}</option>
              </select>
            </Line>
            {card && (
              <label className="st-check">
                <input type="checkbox" checked={m.floatHover !== false} onChange={(e) => set({ floatHover: e.target.checked })} />
                <span><b>{t('Open it when I point at it')}</b> <span className="muted small">{t('Otherwise it stays a slim bar until you click it.')}</span></span>
              </label>
            )}
            {/* Out of a screen you share (desktop/floatshare.js). On a Mac, asking for a window to be
                left out of pictures of the screen no longer holds (macOS 15 and later lets most calls'
                screen sharing take it), so while something shares or records the screen the card
                goes to the menu bar and comes back after; Never leaves it where it is. Only what
                still holds is said. Windows keeps a window out of a share as asked, but can't tell
                when the screen is shared, so it's on or off. Linux can't keep a window out at all. */}
            {card && mac && (
              <Line label={t('Hide it from screen sharing')} title={t("macOS 15 and later can show a call you share your screen on a window that asks to be left out, so while you share, the card goes to the menu bar instead. A reminder before a meeting waits until you stop sharing, whatever this says.")} hint={hide === 'sharing'
                ? t('While you share or record your screen, it goes to the menu bar and comes back after. Your screenshots show it.')
                : hide === 'always' ? t("It goes to the menu bar while you share, and asks to be left out of your screenshots too, where macOS still keeps to that.") : t('It stays on the screen while you share, so anyone you share your screen with may see it.')}>
                <select className="st-input" value={hide} onChange={(e) => set({ floatHide: e.target.value })} aria-label={t('Hide it from screen sharing')}>
                  <option value="sharing">{t('While I share my screen')}</option>
                  <option value="always">{t('Always, screenshots too')}</option>
                  <option value="never">{t('Never')}</option>
                </select>
              </Line>
            )}
            {card && win && (
              <label className="st-check">
                <input type="checkbox" checked={hide !== 'never'} onChange={(e) => set({ floatHide: e.target.checked ? 'always' : 'never' })} />
                <span><b>{t('Keep it out of screenshots and screen sharing')}</b> <span className="muted small">{t("So a call you share your screen on doesn't see it. Turn this off to take a screenshot of it.")}</span></span>
              </label>
            )}
          </section>
        </Advanced>
      )}

      <Advanced order={60}>
        <section className="st-sec" data-setting="save-notes">
          <h4>{t('Save notes as Markdown')}</h4>
          <p className="muted small">{t("Laid out like Granola's and Meetily's Obsidian plugins.")} <More>{t("Save on a meeting writes it for Obsidian or any notes app, laid out like Granola's and Meetily's Obsidian plugins, so they sit side by side.")}</More></p>
          <SaveNotes set={set} pickFolder={pickFolder} />
        </section>
      </Advanced>
    </div>
  )
}

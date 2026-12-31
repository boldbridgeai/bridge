import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toolInWords, openTool, atOnce } from './tools/toolsapi.js'
import Icon from './Icon.jsx'
import { api, apiUrl, failedAnswer, noAnswer, usePoll } from '../api.js'
import { removeKept } from './trash/kept.js'
import { usePersisted } from './layout.jsx'
import Lightbox from './Lightbox.jsx'
import { Menu } from './Rail.jsx'
import PermissionFix from './PermissionFix.jsx'
import { openSettings } from './SignIn.jsx'
import { t, tx, locale } from '../i18n/index.js'
import { keyLabel } from '../../shared/dictation/keys.js'
import { withoutTold } from '../../shared/chieftold.js'
import { endsInFence, hasScreen, mentionText, openFence, screenQuoted } from '../../shared/remote.js'
import { LiveWords } from '../dictation/Pill.jsx'
import { useDictation, registerBox, setDrafts, noteBoxFocus, press, release, finish, cancel, dismiss, retry, settings, keysPlatform, dictationKey, listeningHint, eventTime } from '../dictation/controller.js'
import { useBusy } from '../busy.js'
import { draftsChanged } from '../drafts.jsx'
import { useEnter, SendKeys } from './EnterHint.jsx'
import { backInBox, putBack, whyNot } from '../sendbox.js'
import { modKey } from '../enter.js'
import { useScreenRow, screenItem, screenAside, fixScreen, NOT_ASKED } from './ScreenUse.jsx'
import ReportThis, { Failure } from './ReportThis.jsx'

// Drafts survive navigation and reloads: one per agent, kept in this browser.
const draftKey = (id) => `cc-draft-${id}`
const loadDraft = (id) => { try { return JSON.parse(localStorage.getItem(draftKey(id))) || { text: '', files: [] } } catch { return { text: '', files: [] } } }
// Attached images numbered in order (Image 1, Image 2), so you can refer to one in your message.
const numbered = (files) => {
  const imgs = files.filter((f) => f.image)
  return { count: imgs.length, of: (f) => imgs.indexOf(f) + 1 || null }
}
// Sent messages per agent, newest last, for ↑/↓ recall like a terminal.
const histKey = (id) => `cc-hist-${id}`
const loadHist = (id) => { try { return JSON.parse(localStorage.getItem(histKey(id))) || [] } catch { return [] } }
const pushHist = (id, text) => {
  if (!text) return
  const h = loadHist(id).filter((t) => t !== text)
  h.push(text)
  try { localStorage.setItem(histKey(id), JSON.stringify(h.slice(-100))) } catch { /* storage full or blocked */ }
}
const saveDraft = (id, d) => {
  try {
    if (!d.text && !d.files.length) localStorage.removeItem(draftKey(id))
    else localStorage.setItem(draftKey(id), JSON.stringify(d))
  } catch { /* private mode */ }
  draftsChanged()
}
// The message boxes open now, by agent: what each holds (saved 250 ms after a change) and a way to
// change it, for carryDraft.
const boxes = new Map()
// The conversation goes on in another pane (restarted on another model or account, handed to another
// agent): what was in its message box goes with it, after anything already in the new one's.
export function carryDraft(from, to) {
  if (!from || !to || from === to) return
  const d = boxes.get(from)?.now() || loadDraft(from)
  if (!d.text.trim() && !d.files.length) return
  const there = boxes.get(to)?.now() || loadDraft(to)
  // (why: one in it wasn't sent, and it still says so there.)
  const why = there.why || d.why
  const both = { text: there.text.trim() ? `${there.text.replace(/\s+$/, '')}\n\n${d.text}` : d.text, files: [...there.files, ...d.files.filter((f) => !there.files.some((x) => x.path === f.path))], ...(why ? { why } : {}) }
  for (const [id, x] of [[from, { text: '', files: [] }], [to, both]]) { saveDraft(id, x); boxes.get(id)?.set(x) }
}
// Files for an agent's next message, whether or not it's the one on screen; its text only if nothing's
// written yet.
export function addToDraft(id, { text = '', files = [] }) {
  const d = boxes.get(id)?.now() || loadDraft(id)
  const x = { text: d.text.trim() ? d.text : text, files: [...d.files, ...files] }
  saveDraft(id, x)
  boxes.get(id)?.set(x)
}

// Shown when voice notes and dictation need something first (here, the dictation bar and the
// desktop app's dictation window). The speech model: what it is and its size, in the server's
// words, one button to download it with progress, then what you said, kept meanwhile
// (initial.audio: dictation/controller.js holds it), turned into text by onReady, which sends it
// again.
// The speech model picked couldn't run, so another wrote what was said (server/speech.js localOrElse;
// fb: its fellBack): beside the line saying so, Download again for a model whose files were damaged
// (unless it's downloading again already), and Fix, where speech to text is set up.
export function FellBack({ fb }) {
  const [asked, setAsked] = useState(false)
  if (!fb) return null
  return (
    <>
      {fb.files && !fb.downloading && <button type="button" className="link-btn" disabled={asked} onClick={() => { setAsked(true); api(`/speech/models/${encodeURIComponent(fb.from)}`, { method: 'POST' }).catch(() => setAsked(false)) }}>{asked ? t('Downloading…') : t('Download again')}</button>}
      <button type="button" className="link-btn" onClick={() => openSettings('meetings-voice')}>{t('Fix')}</button>
    </>
  )
}

export function VoiceSetup({ initial, onReady, onClose }) {
  const [v, setV] = useState(initial)
  const [started, setStarted] = useState(!!initial.downloading)
  const [err, setErr] = useState(null)
  const audio = !!initial.audio && !!onReady // what you said, waiting for the model
  const sent = useRef(false)
  useEffect(() => {
    if (v.ready && !audio) { const t = setTimeout(onClose, 5000); return () => clearTimeout(t) }
    if (!started || v.error || v.ready) return
    const t = setInterval(() => api('/voice').then(setV).catch(() => {}), 1000)
    return () => clearInterval(t)
  }, [v.ready, v.error, started, audio, onClose])
  // The model's here: what you said, now.
  useEffect(() => {
    if (!v.ready || !audio || sent.current) return
    sent.current = true
    onReady()
  }, [v.ready, audio, onReady])
  const setup = async () => {
    setErr(null)
    try { setV(await api('/voice/setup', { method: 'POST' })); setStarted(true) } catch (e) { setErr(e) }
  }
  const model = v.model || {}
  const touch = matchMedia('(pointer: coarse)').matches
  let text, actions = null
  if (v.ready && audio) text = t('Turning what you said into text…')
  else if (v.ready) text = t('Voice notes are ready. Tap the mic and talk.')
  else if (v.error) { text = <>{t("The speech model didn't download: {error}", { error: v.error })} <ReportThis cause={v.cause} /></>; actions = <button type="button" className="btn small primary" onClick={setup}>{t('Try again')}</button> }
  else if (v.downloading) text = audio ? t("Downloading {model}… {percent}%. What you said is kept, and turned into text when it's done.", { model: model.label, percent: v.downloading.percent }) : t('Downloading {model}… {percent}%', { model: model.label, percent: v.downloading.percent })
  else if (model.partly) {
    // Downloaded before, and its files since cut short or found damaged (set aside): downloaded again.
    text = t("{model}'s files are incomplete or damaged, so it can't run. Download it again to fix it ({mb} MB).", { model: model.label, mb: model.mb })
    actions = <button type="button" className="btn small primary" onClick={setup}><Icon name="download" size={12} /> {audio ? t('Download again, then transcribe') : t('Download again')}</button>
  } else {
    // In your language from what's needed; else the server's own words from its answer.
    text = model.label ? t('Speech to text needs a one-time download: {model}, {mb} MB. It stays on this computer, and so does what you say.', { model: model.label, mb: model.mb }) : initial.ask || t('Speech to text needs a one-time download.')
    if (touch && !audio) text = `${text} ${t("Your keyboard's own mic works meanwhile.")}`
    actions = <button type="button" className="btn small primary" onClick={setup}><Icon name="download" size={12} /> {audio ? t('Download, then transcribe') : t('Download')}</button>
  }
  return (
    <div className="voice-setup" role="status" aria-live="polite">
      <p>{text}</p>
      {v.downloading && !v.ready && <span className="vs-bar" role="progressbar" aria-valuenow={v.downloading.percent} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${v.downloading.percent}%` }} /></span>}
      {err && <p className="error-text small"><Failure error={err} /></p>}
      <div className="vs-actions">
        <button type="button" className="ghost-btn" onClick={onClose}>{v.ready || started ? t('Close') : t('Not now')}</button>
        {actions}
      </div>
    </div>
  )
}

// The desktop app with the mic turned off for it: one button to allow it (PermissionFix asks macOS
// first, notices when it's on, and offers Reset and ask again when it's stuck).
// stale: macOS lists Bridge AI as allowed and blocks the mic all the same, an answer kept from a
// version signed differently (up to 3.4.2): Reset and ask again straight away. onAllowed: what was
// waiting for the mic (a meeting's recording) carries on.
export function MicFix({ onClose, stale = false, onAllowed }) {
  const [ok, setOk] = useState(false)
  return (
    <div className="voice-setup" role="status" aria-live="polite">
      {ok ? <p>{t('The microphone is on. Tap the mic and talk.')}</p>
        : <PermissionFix pane="microphone" stale={stale} onCheck={() => { setOk(true); onAllowed?.() }}><p>{stale
          ? t('macOS shows Bridge AI as allowed to use the microphone, but that answer is from an earlier version of the app and still blocks it. Reset it, then choose Allow when macOS asks.')
          : t('Bridge AI needs the microphone for voice notes, dictation and meetings. What you say is turned into text on this computer.')}</p></PermissionFix>}
      <div className="vs-actions"><button type="button" className="ghost-btn" onClick={onClose}>{ok ? t('Close') : t('Not now')}</button></div>
    </div>
  )
}

// ---------- What every message box has: attaching and talking ----------
// The chat's box (Composer, below) and the first message of a new agent (StartBox.jsx) are made of
// these, so both look and act the same, also when something can't be done.

// The most one file can be (server/index.js /api/upload).
const ATTACH_MB = 50
// Photos and files for a message, picked, pasted or dropped: each goes to the computer the box is for
// (another of your devices', when its page is shown) and into the draft (setDraft) as a chip. What
// couldn't be is said (setNote). count, setCount: how many are on their way.
export function useAttach({ setDraft, setNote, count, setCount }) {
  const [dragging, setDragging] = useState(false)
  const upload = async (fileList) => {
    for (const f of Array.from(fileList || [])) {
      const name = f.name || 'photo.jpg'
      if (f.size > ATTACH_MB * 1024 * 1024) { setNote(t("{name} is too big to attach: a file can be up to {n} MB. If it's on the computer already, say where it is instead.", { name, n: ATTACH_MB })); continue }
      setCount((n) => n + 1)
      const url = apiUrl(`/upload?name=${encodeURIComponent(name)}`)
      try {
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': f.type || 'application/octet-stream' }, body: f }).catch((e) => { throw noAnswer(url, e) })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.path) throw failedAnswer(url, res, data)
        const image = f.type.startsWith('image/')
        setDraft((d) => ({ ...d, files: [...d.files, { name, path: data.path, image, size: f.size, preview: image ? apiUrl(`/upload/raw?path=${encodeURIComponent(data.path)}`) : null }] }))
      } catch (e) { setNote(t('Upload failed: {error}', { error: e.message })) } finally { setCount((n) => n - 1) }
    }
  }
  // Pasted screenshots/photos and dropped files upload like the paperclip.
  const filesFrom = (dt) => {
    const out = [...(dt?.files || [])]
    if (!out.length) for (const it of dt?.items || []) if (it.kind === 'file') { const f = it.getAsFile(); if (f) out.push(f) }
    return out.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `pasted-${Date.now()}${i ? `-${i}` : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })))
  }
  const onPaste = (e) => {
    const files = filesFrom(e.clipboardData)
    if (!files.length) return // plain text pastes normally
    e.preventDefault()
    upload(files)
  }
  const dropProps = {
    onDragOver: (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); setDragging(true) } },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false) },
    onDrop: (e) => { const files = filesFrom(e.dataTransfer); setDragging(false); if (files.length) { e.preventDefault(); upload(files) } },
  }
  const said = !count ? null : count > 1 ? t('Uploading {n} files…', { n: count }) : t('Uploading {n} file…', { n: count })
  return { upload, onPaste, dropProps, dragging, said }
}
// How the files go with a message: plain paths, in the order of the chips. Claude turns each into an
// image in that order, so "image 2" means the same to it as the second chip. (Labels between the
// paths stop that.)
export const withFiles = (text, files) => `${text}${files.length ? `\n\nAttached: ${files.map((f) => f.path).join(' ')}` : ''}`.trim()

// The files attached, as chips over what's written; an image opens full size.
export function Attached({ files, onRemove }) {
  const [viewing, setViewing] = useState(null) // index of the attached image shown full size
  const nums = numbered(files)
  const pics = files.filter((f) => f.image && f.preview).map((f) => ({ path: f.path, src: f.preview, name: nums.count > 1 ? t('Image {n} · {name}', { n: nums.of(f), name: f.name }) : f.name }))
  return (
    <>
      {files.length > 0 && (
        <div className="attach-row">
          {files.map((f) => {
            const n = nums.count > 1 ? nums.of(f) : null
            const label = f.image ? (n ? t('Image {n}', { n }) : f.name) : f.name
            return (
              <span key={f.path} className={`attach-chip ${f.image && f.preview ? 'pic' : ''}`} title={f.image ? (n ? t('{name} · click to view. Call it "image {n}" in your message.', { name: f.name, n }) : t('{name} · click to view', { name: f.name })) : f.path}>
                {f.image && f.preview
                  ? <button type="button" className="attach-view" onClick={() => setViewing(pics.findIndex((p) => p.path === f.path))} aria-label={t('View {name}', { name: label })}><img className="attach-thumb" src={f.preview} alt="" />{n && <span className="pic-num">{n}</span>}</button>
                  : <Icon name={f.image ? 'image' : 'file'} size={12} />}
                <span className="attach-name">{label}</span>
                <button type="button" aria-label={t('Remove {name}', { name: label })} onClick={() => onRemove(f)}><Icon name="x" size={11} /></button>
              </span>
            )
          })}
        </div>
      )}
      {viewing != null && pics[viewing] && <Lightbox pics={pics} at={viewing} onAt={setViewing} onClose={() => setViewing(null)} />}
    </>
  )
}

// Where the words said go: at the cursor, or at the end in a box you haven't been in yet (a draft
// that was there already: its cursor is before the first word, where nobody put it).
const been = new WeakSet()
export const beenIn = (el) => { been.add(el) }
export const caretIn = (el) => (el && been.has(el) ? [el.selectionStart, el.selectionEnd] : null)
// Dictation (dictation/controller.js) as the box registered by this id has it: the mic button or the
// dictation key, held to talk or tapped to keep listening. caretNow: where in the box the words go.
export function useBoxMic(id, caretNow) {
  const dict = useDictation((s) => (s.target?.kind === 'composer' && s.target.id === id ? s : QUIET))
  const mine = dict !== QUIET
  const [setup, setSetup] = useState(null)
  const closeSetup = useCallback(() => { setSetup(null); dismiss() }, [])
  useEffect(() => { setSetup(mine && dict.setup ? dict.setup : null) }, [mine, dict.setup])
  // The mic button: held, it listens until let go (wherever the pointer is by then); a click or a
  // tap keeps listening until ✓.
  const down = (e) => {
    if (e.button !== 0 || dict.phase === 'working') return
    e.preventDefault()
    press({ kind: 'composer', id, caret: caretNow() }, eventTime(e))
    const up = (u) => { window.removeEventListener('pointerup', up, true); window.removeEventListener('pointercancel', up, true); release(eventTime(u)) }
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
  }
  const recording = mine && (dict.phase === 'opening' || dict.phase === 'listening')
  const busy = mine && dict.phase === 'working'
  const [, tick] = useState(0)
  useEffect(() => { if (!recording) return; const t = setInterval(() => tick((n) => n + 1), 500); return () => clearInterval(t) }, [recording])
  return {
    dict, recording, busy, setup, closeSetup, down,
    // (A key pressed on the button: no pointer to hold.)
    click: (e) => { if (e.detail === 0) { press({ kind: 'composer', id, caret: caretNow() }); release() } },
    secs: recording ? Math.max(0, Math.floor((Date.now() - dict.since) / 1000)) : 0,
    touch: matchMedia('(pointer: coarse)').matches,
    keyName: keyLabel(dictationKey(settings()), keysPlatform()),
    said: !busy ? null : dict.early ? t('Still writing out the last one…') : t('Transcribing on your computer…'),
    note: mine && dict.phase === 'idle' && !dict.setup && dict.note,
  }
}
// What the mic needs first, or what became of it, and the box's own note, over the box.
export function BoxNotes({ mic, note }) {
  const { dict, setup } = mic
  return (
    <>
      {setup && (setup.mic ? <MicFix stale={setup.stale} onClose={mic.closeSetup} /> : <VoiceSetup initial={setup} onReady={retry} onClose={mic.closeSetup} />)}
      {note && <div className="comp-note" role="status">{note}</div>}
      {mic.note && <div className="comp-note" role="status">{mic.note} {dict.noteCause && <ReportThis cause={dict.noteCause} />} {dict.retry && <button type="button" className="link-btn" onClick={() => retry()}>{t('Try again')}</button>} {dict.useService && <button type="button" className="link-btn" onClick={() => retry(dict.useService.id)}>{t('Use {service} for this', { service: dict.useService.label })}</button>} <FellBack fb={dict.fellBack} /> <button type="button" className="link-btn" onClick={dismiss}>{t('Close')}</button></div>}
    </>
  )
}
// While it listens, in place of what's written: how long, and the live words (dictation/controller.js)
// or how loud.
export function RecBar({ mic }) {
  const { dict, secs } = mic
  return (
    <div className="rec-bar" role="status" aria-live="polite">
      <Icon name="mic" size={14} className="listen-mic" />
      <span className="rec-time">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
      {dict.live ? <LiveWords text={dict.live} className="rec-live" />
        : <span className="rec-meter"><span style={{ transform: `scaleX(${0.08 + dict.level * 0.92})` }} /></span>}
    </div>
  )
}
// ...and in place of its buttons: Cancel, and ✓ to stop.
export function RecActs({ mic }) {
  const { dict } = mic
  return (
    <>
      <span className="comp-hint">{mic.touch ? (dict.mode === 'free' ? t("Listening… tap ✓ when you're done") : t('Talking… let go to add it')) : listeningHint(dict.mode, mic.keyName)}</span>
      <button type="button" className="comp-text-btn" onClick={cancel}>{t('Cancel')}</button>
      <button type="button" className="send rec-stop" onClick={finish} disabled={dict.phase !== 'listening'} aria-label={t('Stop and transcribe')} title={t('Stop and transcribe')}><Icon name="check" size={16} /></button>
    </>
  )
}
export function MicButton({ mic }) {
  return (
    <button type="button" className={`comp-btn mic-btn ${mic.busy ? 'busy' : ''}`} onPointerDown={mic.down} onContextMenu={(e) => e.preventDefault()} disabled={mic.busy} aria-label={t('Dictate')} onClick={mic.click}
      title={mic.touch ? t('Hold to talk, or tap and talk. Turned into text on your computer.') : t('Hold to talk, or click and talk. {key} works too. Turned into text on your computer.', { key: mic.keyName })}>
      <Icon name={mic.busy ? 'refresh' : 'mic'} size={16} className={mic.busy ? 'spin' : ''} />
    </button>
  )
}
// Attaching, and whatever else the box has (items), under one +. Escape closes only its menu, not a
// sheet the box is in.
export function BoxPlus({ label, title, items }) {
  const [more, setMore] = useState(false)
  useEffect(() => {
    if (!more) return undefined
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setMore(false) } }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [more])
  return (
    <span className="comp-more">
      <button type="button" className={`comp-btn ${more ? 'on' : ''}`} onClick={() => setMore((v) => !v)} aria-label={label} aria-haspopup="menu" aria-expanded={more} title={title}><Icon name="plus" size={17} /></button>
      {more && <Menu align="left up" onClose={() => setMore(false)} items={items} />}
    </span>
  )
}
// Words said into what's written, where the cursor was (or over what was selected): the text then,
// and where the cursor goes.
export function saidInto(was, said, caret) {
  const a = Math.min(caret?.[0] ?? was.length, was.length)
  const b = Math.min(Math.max(caret?.[1] ?? a, a), was.length)
  const before = was.slice(0, a), after = was.slice(b)
  const ins = `${before && !/\s$/.test(before) ? ' ' : ''}${said}${after && !/^\s/.test(after) ? ' ' : ''}`
  return { text: before + ins + after, at: a + ins.length }
}
// A saved prompt after what's written: the text then, and what's selected in it (its first {{blank}},
// to type over; else its end).
export function promptInto(was, text) {
  const before = was.trim() ? `${was.replace(/\s+$/, '')}\n\n` : ''
  const all = before + text
  BLANK.lastIndex = before.length
  const m = BLANK.exec(all)
  BLANK.lastIndex = 0
  return { text: all, from: m ? m.index : all.length, to: m ? m.index + m[0].length : all.length }
}

// "/" menu: built-ins, skills and plugin commands, with choices for commands that take one.
function useSlash(url) {
  const [cmds, setCmds] = useState(null)
  const load = () => { if (!cmds && url) api(url).then((d) => setCmds(d.commands || [])).catch(() => setCmds([])) }
  useEffect(() => { setCmds(null) }, [url])
  return { cmds, load }
}

// "@" menu: files and folders under the agent's folder, searched as you type (while the menu shows
// only meetings too, so going back to the files has those for what's typed). While the answer for
// what's typed is on its way (waiting), the last answer's that have it in their path.
function useMentions(url, query) {
  const [got, setGot] = useState(null) // { url, q, items }
  const [cwd, setCwd] = useState(null)
  useEffect(() => {
    if (!url || query == null) { setGot(null); return }
    let live = true
    const t = setTimeout(() => {
      api(`${url}?q=${encodeURIComponent(query)}`).then((d) => { if (live) { setGot({ url, q: query, items: d.items || [] }); setCwd(d.cwd || null) } }).catch(() => { if (live) setGot({ url, q: query, items: [] }) })
    }, query ? 90 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [url, query])
  if (query == null || got?.url !== url) return { items: null, waiting: true, cwd }
  if (got.q === query) return { items: got.items, waiting: false, cwd }
  const q = query.toLowerCase()
  return { items: q ? got.items.filter((f) => !f.label && f.path !== query && f.path.toLowerCase().includes(q)) : [], waiting: true, cwd }
}
// Meetings to mention, found as you type after the meeting key (Settings › Voice & Meetings): on the
// computer the agent runs on (its own, where the file it reads will be) and on the ones linked to it,
// which that computer asks (one that's offline or slow is named in unreachable, not waited for).
// While the answer for what's typed is on its way (waiting), the last answer's meetings that match it
// stand in; asked again after the list was closed, that's so until it's answered again. It asks for
// one more than the list shows, so the list knows when there are older ones and says so.
const MEETINGS_N = 20
// With a word after @, the meetings with it among the files: every one, up to this many rows; with
// more, the latest and a row for them all (Meetings, with the word kept).
const MEETINGS_AMONG = 5
const wordsOf = (q) => String(q || '').toLowerCase().split(/\s+/).filter(Boolean)
function useMeetingMentions(query) {
  const [got, setGot] = useState(null) // { q, meetings, here, from, unreachable, update, failed }
  useEffect(() => {
    if (query == null) { setGot((g) => g && { ...g, q: null }); return }
    let live = true
    const t = setTimeout(() => {
      api(`/meetings/mentions?n=${MEETINGS_N + 1}&q=${encodeURIComponent(query)}`)
        .then((d) => { if (live) setGot({ q: query, meetings: d.meetings || [], here: d.here || null, from: d.from || [], unreachable: d.unreachable || [], update: d.update || [] }) })
        .catch(() => { if (live) setGot({ q: query, meetings: [], here: null, from: [], unreachable: [], update: [], failed: true }) })
    }, query ? 120 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [query])
  if (query == null || !got) return null
  if (got.q === query) return got
  const words = wordsOf(query)
  return { ...got, meetings: got.meetings.filter((m) => words.every((w) => String(m.title || '').toLowerCase().includes(w))), waiting: true }
}
// Mail to mention, found as you type after @ (Mail, picked from the top of the menu, or a word after
// @): Apple Mail's, on the computer the agent runs on and the Macs linked to it, which that computer
// asks, as for meetings. available: there's mail to mention on one of them; setup: why there's none
// on this one. The last answer's threads that match what's typed stand in while the next is on its way.
const MAIL_N = 20
function useMailMentions(query) {
  const [got, setGot] = useState(null) // { q, messages, available, reason, setup, here, from, unreachable, failed }
  useEffect(() => {
    if (query == null) { setGot((g) => g && { ...g, q: null }); return }
    let live = true
    const t = setTimeout(() => {
      api(`/mail/mentions?n=${MAIL_N}&q=${encodeURIComponent(query)}`)
        .then((d) => { if (live) setGot({ q: query, messages: d.messages || [], available: !!d.available, reason: d.reason || null, setup: d.setup || null, here: d.here || null, from: d.from || [], unreachable: d.unreachable || [] }) })
        .catch(() => { if (live) setGot({ q: query, messages: [], available: false, reason: null, setup: null, here: null, from: [], unreachable: [], failed: true }) })
    }, query ? 120 : 0)
    return () => { live = false; clearTimeout(t) }
  }, [query])
  if (query == null || !got) return null
  if (got.q === query) return got
  const words = wordsOf(query)
  return { ...got, messages: got.messages.filter((m) => words.every((w) => `${m.subject} ${m.from}`.toLowerCase().includes(w))), waiting: true }
}
// The @ list for what's typed (word), kept still: a row someone is about to tap doesn't move because
// another answer came. Files, meetings, mail and the screen each answer on their own, as slow as
// their computer, so a new word's rows wait for them all (ready), STEADY_MS at most, or until what
// goes first is in (top: the files), TOP_MS at most; the list is as it was until then (waiting: null
// when there was none). What comes after that goes under what's shown, headed, until the word
// changes, and what's shown stays. With no row to show yet there's none to keep still: the first that
// come are laid out as if in time. id: a new one each time the list is laid out. made: what's in it,
// from what has answered: { rows, jumps, title, empty, end }. scope: which list it is; another one of
// one kind (single: Meetings, Mail) is shown as soon as it's picked. of: whose list; another agent's box
// starts with none.
const STEADY_MS = 300
const TOP_MS = 600
const sortOf = (r) => (r.file ? 'file' : r.mail ? 'mail' : r.meeting || r.key === 'meetings-more' ? 'meeting' : 'also')
const SORTS = { file: tx('Files'), meeting: tx('Meetings'), mail: tx('Mail'), also: tx('Also mention') }
function useSteady(word, made, { ready, top, scope, single, of }) {
  const kept = useRef({ of, asked: null, waited: 0, word: null, scope: null, view: null, id: 0 }).current
  const [, again] = useState(0)
  useEffect(() => {
    if (word == null) return
    const timers = [STEADY_MS, TOP_MS].map((ms) => setTimeout(() => { kept.waited = ms; again((n) => n + 1) }, ms))
    return () => timers.forEach(clearTimeout)
  }, [word, of]) // eslint-disable-line react-hooks/exhaustive-deps
  if (word == null || kept.of !== of) Object.assign(kept, { of, asked: null, word: null, scope: null, view: null })
  if (word == null) return null
  if (kept.asked !== word) { kept.asked = word; kept.waited = 0 }
  const same = kept.word === word
  const wait = !ready && kept.waited < (top ? STEADY_MS : TOP_MS) && !(single && kept.view && kept.scope !== scope)
  if (!same && wait) return kept.view && { ...kept.view, waiting: true }
  if (!same || !kept.view.rows.length) {
    if (!same || made.rows.length) kept.id++
    // more: something hasn't answered as it's laid out, so there's room for it (SlashMenu's tail).
    kept.view = { ...made, id: kept.id, below: [], more: !ready && !made.empty, looking: !ready, ticks: made.rows.some((r) => r.tick) || (!ready && scope !== 'mail') }
  } else {
    const { id, more, ticks, jumps, rows: shown } = kept.view
    const now = new Map(made.rows.map((r) => [r.key, r]))
    const rows = shown.map((r) => (now.has(r.key) ? { ...now.get(r.key), group: r.group } : r))
    const have = new Set(shown.map((r) => r.key))
    let last = sortOf(rows.at(-1))
    for (const r of made.rows) {
      if (have.has(r.key)) continue
      const sort = sortOf(r)
      rows.push({ ...r, group: sort === last ? undefined : t(SORTS[sort]) })
      last = sort
    }
    // The places to go to (a row over the list) that come late go under it too.
    kept.view = { ...made, id, more, ticks, rows, looking: !ready, ...(jumps.length ? { below: [] } : { jumps: [], below: made.jumps }) }
  }
  kept.word = word
  kept.scope = scope
  return kept.view
}
const mailWhen = (m) => new Date(m.received).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const listOf = (names) => { try { return new Intl.ListFormat(locale(), { type: 'conjunction' }).format(names) } catch { return names.join(', ') } }
const meetingWhen = (m) => {
  const at = new Date(m.startedAt).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  const s = Math.round(m.seconds || 0)
  const long = s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : `${Math.max(1, Math.round(s / 60))} min`
  return m.status === 'recording' || m.status === 'paused' ? `${at} · ${t('recording')}` : `${at} · ${long}`
}
// Ticked in the @ list to add together: at most this many meetings and files at once (the list says
// so when it's reached). Mail and the screen are one at a time.
const TICK_MAX = { meeting: 10, file: 20 }
const tickKind = (it) => (it.meeting ? 'meeting' : 'file')
// Dictation as a message box sees it when it isn't the one recording.
const QUIET = { phase: 'idle', level: 0 }
// A file said in dictation (@payments.ts): the one file of that name in the agent's folder, by its
// path there. Left as said when there's none or more than one.
// Words said for an agent whose message box isn't on the page now: into its draft, there when it is.
// (In at once, so they're there however soon you're back; a file said aloud becomes its mention after.)
setDrafts(async (id, said, caret) => {
  const put = (words) => { const d = loadDraft(id); saveDraft(id, { ...d, text: words(d.text) }); window.dispatchEvent(new CustomEvent('bridge-draft', { detail: { pane: id } })) }
  put((was) => saidInto(was, said, caret).text)
  const text = await mentionFiles(said, `/agents/${encodeURIComponent(id)}/mentions`)
  // (Not over anything typed meanwhile.)
  if (text !== said && !boxes.has(id)) put((was) => was.replace(said, () => text))
})
async function mentionFiles(text, url) {
  if (!url) return text
  let out = text
  for (const m of [...text.matchAll(/(^|\s)@([^\s@/"]+\.\w+)/g)].slice(0, 5)) {
    const name = m[2]
    const items = await Promise.race([api(`${url}?q=${encodeURIComponent(name)}`).then((d) => d.items || [], () => []), new Promise((r) => setTimeout(() => r([]), 1500))])
    const hits = items.filter((f) => !f.dir && !f.place && typeof f.path === 'string' && f.path.split('/').pop().toLowerCase() === name.toLowerCase())
    if (hits.length === 1) out = out.replace(`@${name}`, mentionText(hits[0].path))
  }
  return out
}

const SOURCE_LABEL = { skill: tx('skill'), plugin: tx('plugin'), project: tx('project') }

// A row can be a meeting or an email (kind 'meeting' or 'mail': its icon and badge, so it doesn't
// look like a file) or a jump to another list (kind 'jump', with an arrow). empty: said when there
// are no rows (the meetings or the mail, still on their way or none). end: said after the rows (where
// the older meetings are). back: Esc goes back rather than closing. note: what the
// foot says about what's shown, on a phone too; warn: it's what's missing (a computer that didn't
// answer).
// ticks: the rows ticked to add together (a row with tick can be: a meeting or a file), by key;
// onTick ticks or unticks one (⌘/Ctrl-click, its box, or any click once one is ticked); add: the
// button that adds them ({ label, run }); tickKey: what ticks a row, said in the foot.
// scopes: the tabs over an @ list (Files, Meetings, Mail: { key, icon, label, active, run }), kept at
// its top while the rows scroll; a row with group starts a part of the list under that heading.
// still: the id of a list whose rows stay where they are (useSteady): while it's the same the menu,
// held at its foot by the message box, keeps its height, and what comes later is under its rows.
// tail: the line after the rows for what hasn't answered yet, with room under it (LATE_ROOM) for that;
// '' once it has, its line kept. below: jumps that came late, after the rows. canAdd: rows here can be
// ticked, so the foot has room for Add from the start (on a phone, Add itself, not to be pressed yet)
// and ticking the first takes none from the rows.
const LATE_ROOM = 96
// If the rows do move, a tap already on its way would land on another one: for this long after,
// nothing in the menu can be pressed.
const MOVED_MS = 250
const placeOf = (e, list) => { const { left, top, right, bottom } = e.getBoundingClientRect(); return { key: e.dataset.key, left, top, right, bottom, x: (left + right) / 2, y: (top + bottom) / 2, scrolls: list.contains(e) } }
function SlashMenu({ items, sel, onPick, onHover, title, mention, jumps = [], below = [], scopes = [], empty = null, end = null, tail = null, back = false, note = '', warn = false, ticks = null, onTick = null, add = null, canAdd = false, tickKey = null, still = null, phone = false }) {
  const ref = useRef(null)
  const menuRef = useRef(null)
  const kept = useRef({ still: null, height: 0, places: null, scrolled: 0, scrolledTo: 0, timer: 0 }).current
  useEffect(() => { ref.current?.querySelector('.slash-item.on')?.scrollIntoView({ block: 'nearest' }) }, [sel])
  useEffect(() => () => clearTimeout(kept.timer), []) // eslint-disable-line react-hooks/exhaustive-deps
  // Never taller than the room between the message box and its pane's head: the tabs over the pane
  // and the agent's name stay in sight, and so does the top of the list, its tabs and jumps.
  useLayoutEffect(() => {
    const m = menuRef.current
    const pane = m?.closest('.pane')
    if (!m || !pane) return
    const head = pane.querySelector('.pane-head')
    const top = head ? head.getBoundingClientRect().bottom : pane.getBoundingClientRect().top
    const room = Math.floor((m.offsetParent || m.parentElement).getBoundingClientRect().top - top - 14)
    m.style.maxHeight = room > 0 ? `${Math.max(160, Math.min(420, window.innerHeight * 0.55, room))}px` : ''
  })
  useLayoutEffect(() => {
    const m = menuRef.current
    const list = ref.current
    if (!m || !list || still == null) { kept.places = null; return }
    if (kept.still !== still) {
      kept.still = still
      m.style.height = ''
      list.scrollTop = 0
      kept.height = Math.ceil(m.getBoundingClientRect().height) + (tail != null ? LATE_ROOM : 0)
    }
    m.style.height = `${kept.height}px`
    // Moved: where something to press was on the screen (as it was last scrolled), there's something
    // else now.
    const was = kept.places
    const box = list.getBoundingClientRect()
    const seen = (p, y = p.y) => !p.scrolls || (y >= box.top && y <= box.bottom)
    const now = [...m.querySelectorAll('button')].map((e) => placeOf(e, list))
    const moved = was?.some((w) => {
      const y = w.scrolls ? w.y + kept.scrolled - kept.scrolledTo : w.y
      return seen(w, y) && now.some((n) => n.key !== w.key && w.x >= n.left && w.x <= n.right && y >= n.top && y <= n.bottom && (!n.scrolls || seen(n, y)))
    })
    kept.places = now
    kept.scrolled = kept.scrolledTo = list.scrollTop
    if (!moved) return
    m.dataset.moved = ''
    clearTimeout(kept.timer)
    kept.timer = setTimeout(() => { delete m.dataset.moved }, MOVED_MS)
  })
  // Only a pointer that moved over the list chooses a row: Safari sends a mousemove as the list
  // scrolls under one resting on it, which would take the choice from ↑/↓ (and Space would tick the
  // wrong row). The first one only says where it is.
  const pointer = useRef('')
  const hover = (e, i) => {
    const at = `${e.clientX},${e.clientY}`
    if (pointer.current && at !== pointer.current) onHover(i)
    pointer.current = at
  }
  if (!items.length && !jumps.length && !below.length && !scopes.length && !empty && !add) return null
  const ticking = !!ticks?.size
  const goTo = (list) => list.length > 0 && (
    <div className="mention-jumps">
      <span>{t('Go to')}</span>
      {list.map((j) => <button key={j.key} data-key={`go:${j.key}`} className="mention-jump" title={j.file?.path} onClick={() => onPick(j)}><Icon name={j.back || j.label === '..' ? 'chevron' : 'folder'} size={11} className={j.back ? 'rot-back' : j.label === '..' ? 'rot-up' : ''} />{j.label === '..' ? t('Up') : j.label}</button>)}
    </div>
  )
  const click = (e, it) => (it.tick && onTick && (e.metaKey || e.ctrlKey || ticking || e.target.closest?.('.slash-tick')) ? onTick(it) : onPick(it))
  return (
    <div ref={menuRef} className={`slash-menu ${mention ? 'mention-menu' : ''} ${ticking ? 'ticking' : ''}`} role="listbox" aria-multiselectable={onTick ? true : undefined} onMouseDown={(e) => e.preventDefault()}>
      {scopes.length > 0 && (
        <div className="mention-scopes" role="tablist" aria-label={t('Filter mentions')}>
          {scopes.map((s) => (
            <button key={s.key} data-key={`tab:${s.key}`} type="button" role="tab" aria-selected={!!s.active} className={`mention-scope${s.active ? ' on' : ''}`} onClick={s.run}>
              {s.icon && <Icon name={s.icon} size={12} />}{s.label}
            </button>
          ))}
        </div>
      )}
      {/* What's in it scrolls on its own, so the foot is never over a row (a tap there would be the foot's). */}
      <div className="slash-list" ref={ref} onScroll={(e) => { kept.scrolledTo = e.currentTarget.scrollTop }}>
        {goTo(jumps)}
        {title && <div className="slash-title">{title}</div>}
        {items.map((it, i) => (
          <div key={it.key} className="slash-row-wrap">
            {it.group && <div className="slash-group" aria-hidden="true">{it.group}</div>}
            <button role="option" data-key={it.key} aria-selected={i === sel} aria-checked={it.tick && onTick ? !!ticks?.has(it.key) : undefined} className={`slash-item${it.kind ? ` k-${it.kind}` : ''} ${i === sel ? 'on' : ''}${it.tick && onTick ? ' can-tick' : ''}${ticks?.has(it.key) ? ' ticked' : ''}${it.away ? ' away' : ''}`} aria-disabled={it.away ? true : undefined} title={it.away || it.title || undefined} onMouseMove={(e) => hover(e, i)} onClick={(e) => click(e, it)}>
              <b>{it.tick && onTick && <span className="slash-tick" aria-hidden="true"><i><Icon name="check" size={10} /></i></span>}{it.icon && <Icon name={it.icon} size={12} />}{it.label}</b>
              <span className="slash-desc">{it.description}</span>
              {it.badge && <span className={`slash-badge${it.token ? ' token' : ''}`}>{it.badge}</span>}
              {it.kind === 'jump' && <Icon name="chevron" size={12} className="slash-go" />}
            </button>
          </div>
        ))}
        {!items.length && empty && <div className="slash-empty" role="status">{empty}</div>}
        {goTo(below)}
        {items.length > 0 && end && <div className="slash-empty slash-more" role="status">{end}</div>}
        {tail != null && <div className="slash-tail" role="status">{tail || '\u00a0'}</div>}
      </div>
      <div className={`slash-foot ${note ? 'has-note' : ''} ${canAdd ? 'can-add' : ''}`}>
        <span className="slash-keys"><kbd>↑</kbd><kbd>↓</kbd> {t('choose')} · <kbd>⏎</kbd> {t('or')} <kbd>Tab</kbd> {t('pick')} · <kbd>Esc</kbd> {back ? t('back') : t('close')}{mention && tickKey !== 'Space' && items.some((it) => it.file) && <> · <kbd>Space</kbd> {t('after a folder to use it')}</>}{tickKey && items.some((it) => it.tick) && <> · <kbd>{tickKey}</kbd> {t('tick several')}</>}</span>
        {note && <span className={`slash-note ${warn ? 'warn' : ''}`} role="status">{warn && <Icon name="alert" size={11} />}{note}</span>}
        {canAdd && <span className="slash-adds">{(add || phone) && <button data-key="add" className={`btn small slash-add ${add ? 'primary' : ''}`} disabled={!add} onClick={add?.run}>{add ? add.label : t('Add')}</button>}</span>}
      </div>
    </div>
  )
}

// Saved prompts: pick one to put in the box, save what's in the box as one, rename or delete.
const BLANK = /\{\{[^{}\n]{0,40}\}\}/g
export function SavedPrompts({ current, onPick, onClose }) {
  const [list, setList] = useState(null)
  const [q, setQ] = useState('')
  const [naming, setNaming] = useState(null) // { id?, name } while saving or renaming
  const [err, setErr] = useState(null)
  const ref = useRef(null)
  const load = () => api('/prompts').then((d) => setList(d.prompts)).catch((e) => setErr(e.message))
  useEffect(() => { load() }, [])
  useEffect(() => {
    const down = (e) => { if (!ref.current?.contains(e.target)) onClose() }
    document.addEventListener('mousedown', down)
    return () => document.removeEventListener('mousedown', down)
  }, [onClose])
  const shown = (list || []).filter((p) => !q || `${p.name}\n${p.text}`.toLowerCase().includes(q.toLowerCase()))
  const saveName = async (e) => {
    e.preventDefault()
    try {
      if (naming.id) await api(`/prompts/${naming.id}`, { method: 'PATCH', body: { name: naming.name } })
      else await api('/prompts', { method: 'POST', body: { name: naming.name, text: current } })
      setNaming(null); load()
    } catch (x) { setErr(x.message) }
  }
  return (
    <div className="saved-pop" ref={ref} role="dialog" aria-label={t('Saved prompts')} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className="saved-head">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Saved prompts')} aria-label={t('Find a saved prompt')} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} />
      </div>
      <div className="saved-list">
        {list && !list.length && <p className="muted small pad">{t('Nothing saved yet. Write a message you send often, then save it below. Use {blank}-style blanks for the parts that change.', { blank: '{{week}}' })}</p>}
        {shown.map((p) => naming?.id === p.id ? (
          <form key={p.id} className="saved-name" onSubmit={saveName}><input autoFocus value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} aria-label={t('Prompt name')} /><button className="btn small">{t('Save')}</button></form>
        ) : (
          <div key={p.id} className="saved-item">
            <button type="button" className="saved-pick" onClick={() => { onPick(p); api(`/prompts/${p.id}/used`, { method: 'POST' }).catch(() => {}) }} title={p.text}>
              <b>{p.name}</b><span className="muted small">{p.text.replace(/\s+/g, ' ').slice(0, 90)}</span>
            </button>
            <button type="button" className="win-btn" onClick={() => setNaming({ id: p.id, name: p.name })} aria-label={t('Rename {name}', { name: p.name })} title={t('Rename')}><Icon name="edit" size={12} /></button>
            <button type="button" className="win-btn" onClick={async () => { setErr(null); try { await removeKept(`/prompts/${p.id}`, p.name, { changed: () => load() }) } catch (e) { setErr(t("Couldn't delete it: {error}", { error: e.message })); load() } }} aria-label={t('Delete {name}', { name: p.name })} title={t('Delete')}><Icon name="trash" size={12} /></button>
          </div>
        ))}
      </div>
      {err && <p className="error-text small pad">{err}</p>}
      {naming && !naming.id
        ? <form className="saved-name saved-foot" onSubmit={saveName}><input autoFocus value={naming.name} onChange={(e) => setNaming({ ...naming, name: e.target.value })} placeholder={t('Name it, like Weekly update')} aria-label={t('Prompt name')} /><button className="btn small primary" disabled={!naming.name.trim()}>{t('Save')}</button></form>
        : <button type="button" className="saved-foot ghost-btn" disabled={!current.trim()} onClick={() => setNaming({ name: '' })} title={current.trim() ? t('Save what you wrote as a prompt') : t('Write something in the message box first')}><Icon name="plus" size={12} /> {t('Save the message box as a prompt')}</button>}
    </div>
  )
}

// tools: more controls for the tools row (the agent's model chip). phone: the phone's layout, where
// the row under what you write is +, the mic, the model and send, each a whole 40px target, and
// what the agent is doing (Working, Stop, Send now) and what the box is doing (uploading,
// transcribing) are a line over the box, so the row never runs out of room.
export default function Composer({ id, placeholder, onSend, keysOpen, onToggleKeys, busy: agentBusy = false, prefill = null, editing = null, onEditChange, onDraft, mirroring = false, onStop, queuedCount = 0, commandsUrl, filesUrl, onInteractive, historyUrl, tools = null, phone = false, sayTools = false }) {
  const [draft, setDraft] = useState(() => loadDraft(id))
  const [note, setNote] = useState(null)
  const [uploading, setUploading] = useState(0)
  const [savedOpen, setSavedOpen] = useState(false)
  // A saved prompt goes in the box (after what's there); its first {{blank}} is selected to type over.
  const pickSaved = (p) => {
    setSavedOpen(false)
    const { text, from, to } = promptInto(draft.text, p.text)
    setDraft((d) => ({ ...d, text }))
    caretTo(from, to)
  }
  // Tab jumps to the next {{blank}} (wrapping around) while there is one.
  const nextBlank = (el) => {
    const all = [...el.value.matchAll(BLANK)]
    if (!all.length) return false
    const m = all.find((x) => x.index >= el.selectionEnd) || all[0]
    el.selectionStart = m.index
    el.selectionEnd = m.index + m[0].length
    return true
  }
  const taRef = useRef(null)
  const fileRef = useRef(null)
  // Where the caret (or a selection) goes once the box shows the text just put in it (a pick from the
  // @ or / menu, a saved prompt, a message brought back with ↑, dictation, an edit): put there in the
  // same update as that text (the layout effect below), never a frame later. A frame later, a select
  // all and Delete made in between (a quick hand, a busy computer) was undone by it, so the Delete
  // took nothing and the text you'd cleared stayed in the box. One asked for before you did something
  // in the box (a key, a click, typing) is dropped: what you did last wins.
  const caretWant = useRef(null)
  const moves = useRef(0) // what you've done in the box: each key, click and change
  const moved = () => { moves.current++ }
  const caretTo = (from, to = from) => { caretWant.current = { from, to, at: moves.current } }
  useLayoutEffect(() => {
    const want = caretWant.current
    if (!want) return
    caretWant.current = null
    const el = taRef.current
    if (!el || want.at !== moves.current) return
    const n = el.value.length
    el.focus()
    el.setSelectionRange(Math.min(want.from, n), Math.min(want.to, n))
  })

  // (A draft's why: there's one in it that wasn't sent, and why (sendbox.js backInBox). Said for as long as
  // it's in the box, not for a moment: it's read when you're back.)
  useEffect(() => { setDraft(loadDraft(id)); setNote(null); hist.current = null }, [id])
  // The agent this box is for while it's open, for a send that fails once it isn't.
  const openFor = useRef(null)
  useEffect(() => {
    openFor.current = id
    const on = (e) => {
      const x = e.detail
      if (x?.pane !== id || x.taken) return
      x.taken = true
      takeBack(x)
    }
    window.addEventListener('bridge-not-sent', on)
    return () => { openFor.current = null; window.removeEventListener('bridge-not-sent', on) }
  }, [id])
  // Its draft changed from outside (Remote Screen's Hand to an agent put @screen in it): taken now.
  useEffect(() => {
    const on = (e) => { if (e.detail?.pane === id) setDraft(loadDraft(id)) }
    window.addEventListener('bridge-draft', on)
    return () => window.removeEventListener('bridge-draft', on)
  }, [id])
  // Editing a sent message: its text comes into the box; what you had typed is put back after.
  const stash = useRef(null)
  useEffect(() => {
    if (!prefill) return
    // Added to what you're writing (a picture from Preview), not an edit.
    if (prefill.append) {
      // add: goes after what you've written (a file mentioned from Files); otherwise only into an empty box.
      setDraft((d) => ({ text: !d.text.trim() ? prefill.text || '' : prefill.add ? `${d.text.trimEnd()}${prefill.block || endsInFence(d.text) ? `\n${prefill.block && openFence(d.text) ? `${openFence(d.text)}\n` : ''}` : ' '}${prefill.text}` : d.text, files: [...d.files, ...(prefill.files || [])] }))
      caretTo(Infinity)
      return
    }
    if (stash.current == null) stash.current = draft
    setDraft({ text: prefill.text, files: [] })
    caretTo(Infinity)
  }, [prefill?.n]) // eslint-disable-line react-hooks/exhaustive-deps
  const endEdit = (cancelled) => {
    if (stash.current) setDraft(stash.current)
    stash.current = null
    if (cancelled) onEditChange?.(null)
  }
  // ↑ on the first line walks back through what you've sent here; ↓ on the last line comes forward.
  const hist = useRef(null) // { list, i, saved } while browsing
  // The agent's own past messages (typed anywhere), fetched when the box gets focus.
  const past = useRef(null)
  const pastAt = useRef(0)
  useEffect(() => { past.current = null; pastAt.current = 0 }, [historyUrl])
  const loadPast = () => {
    if (!historyUrl || Date.now() - pastAt.current < 30000) return
    pastAt.current = Date.now()
    api(historyUrl).then((d) => {
      past.current = (d.messages || []).filter((m) => m.role === 'user' && m.text && !m.text.startsWith('<') && !m.text.startsWith('[Request interrupted'))
        .map((m) => withoutTold(m.text).replace(/\n*\((Sent|Started) by .*chief of staff[^)]*\)$/, '').trim())
    }).catch(() => {})
  }
  const recall = (e) => {
    const el = e.currentTarget
    const up = e.key === 'ArrowUp'
    if (el.selectionStart !== el.selectionEnd) return false
    const before = el.value.slice(0, el.selectionStart)
    const after = el.value.slice(el.selectionStart)
    if (up ? before.includes('\n') : after.includes('\n')) return false
    if (!hist.current) {
      if (!up) return false
      // What you sent from here, plus what the agent's own history shows (sent from anywhere).
      const list = [...new Set([...(past.current || []), ...loadHist(id)])]
      if (!list.length || (draft.text && !list.includes(draft.text))) return false
      hist.current = { list, i: list.length, saved: draft.text }
    }
    const h = hist.current
    const i = h.i + (up ? -1 : 1)
    if (i < 0) return true
    if (i >= h.list.length) { hist.current = null; setDraft((d) => ({ ...d, text: h.saved })); return true }
    h.i = i
    setDraft((d) => ({ ...d, text: h.list[i] }))
    caretTo(up ? 0 : Infinity)
    return true
  }
  useEffect(() => { const t = setTimeout(() => saveDraft(id, draft), 250); return () => clearTimeout(t) }, [id, draft])
  // Listed in boxes for carryDraft, and saved as it is when the box closes or moves to another agent
  // (with what was typed in its last 250 ms).
  const draftRef = useRef(draft)
  draftRef.current = draft
  // One that wasn't sent, back in it: kept at once, or it was gone if the box closed in that moment.
  const takeBack = (x) => { const d = putBack(draftRef.current, x); draftRef.current = d; setDraft(d); saveDraft(id, d) }
  useEffect(() => {
    const box = { now: () => draftRef.current, set: (d) => { draftRef.current = d; setDraft(d) } }
    boxes.set(id, box)
    return () => { if (boxes.get(id) === box) boxes.delete(id); saveDraft(id, draftRef.current) }
  }, [id])
  useEffect(() => { onDraft?.(draft.text) }, [draft.text]) // eslint-disable-line react-hooks/exhaustive-deps
  // A message being typed: the desktop app doesn't update by itself under it (busy.js).
  useBusy('draft', !!(draft.text.trim() || draft.files.length))
  // Height: grows with the text up to 200px, unless you've dragged the grip to set your own.
  const [manualH, setManualH] = usePersisted('cc-composer-h', null)
  const fit = () => {
    const el = taRef.current
    if (!el || !el.clientWidth) return
    if (manualH) { el.style.height = `${manualH}px`; return }
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }
  useEffect(fit, [draft.text, manualH]) // eslint-disable-line react-hooks/exhaustive-deps
  // A restored draft can arrive while the box is hidden or still 0 wide; size it once it shows.
  useEffect(() => {
    const el = taRef.current
    if (!el) return
    let w = el.clientWidth
    const ro = new ResizeObserver(() => { if (el.clientWidth !== w) { w = el.clientWidth; fit() } })
    ro.observe(el)
    return () => ro.disconnect()
  }) // eslint-disable-line react-hooks/exhaustive-deps
  const grip = useRef(null)
  const onGripDown = (e) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    grip.current = { y: e.clientY, h: taRef.current?.offsetHeight || 40 }
  }
  const onGripMove = (e) => {
    if (!grip.current) return
    const h = Math.round(Math.max(40, Math.min(window.innerHeight * 0.7, grip.current.h + (grip.current.y - e.clientY))))
    setManualH(h)
  }
  const onGripUp = () => { grip.current = null }

  // Dictation: what's said goes in this box at its cursor; a file said as "at payments dot ts" becomes
  // a mention of the one file of that name in the agent's folder.
  const caretNow = () => caretIn(taRef.current)
  const mic = useBoxMic(id, caretNow)
  const { recording } = mic
  const [dictated, setDictated] = useState(false)
  useEffect(() => { if (!dictated) return; const t = setTimeout(() => setDictated(false), 1200); return () => clearTimeout(t) }, [dictated])
  const filesRef = useRef(filesUrl)
  filesRef.current = filesUrl
  const rootRef = useRef(null)
  useEffect(() => registerBox(id, {
    visible: () => !!rootRef.current?.getClientRects().length,
    insert: async (said, caret, { quiet = false } = {}) => {
      const text = await mentionFiles(said, filesRef.current)
      const next = saidInto(draftRef.current.text, text, caret)
      hist.current = null
      setDraft({ ...draftRef.current, text: next.text })
      setDictated(true)
      // (Typing somewhere else by now: the cursor stays there.)
      if (!quiet) caretTo(next.at)
    },
  }), [id]) // eslint-disable-line react-hooks/exhaustive-deps
  const attach = useAttach({ setDraft, setNote, count: uploading, setCount: setUploading })

  // now: while the agent is working, send this now (Send now) rather than in its turn, never stopping it.
  const send = async (now = false) => {
    const text = draft.text.trim()
    if (!text && !draft.files.length) return
    // sayTools (Chief of Staff's box): with files attached, a message that's only a tool's name
    // ("compress", "merge these") runs that tool on them now, with no model (tools/toolsapi.js); one
    // that asks something first (a password) opens its form with them. Anything more goes as it is.
    const tool = sayTools && draft.files.length && !editing ? toolInWords(text, draft.files) : null
    if (tool) {
      const files = draft.files.map((f) => ({ upload: f.path, name: f.name, size: f.size }))
      pushHist(id, text)
      setDraft({ text: '', files: [] })
      saveDraft(id, { text: '', files: [] })
      openTool(tool.id, files, 'say', { now: atOnce(tool) })
      return
    }
    const message = withFiles(text, draft.files)
    const prev = { text: draft.text, files: draft.files }
    pushHist(id, text)
    hist.current = null
    draftRef.current = { text: '', files: [] }
    setDraft(draftRef.current)
    saveDraft(id, draftRef.current)
    const wasEditing = !!editing
    const pane = id
    // (@screen asks only from what's written here, never from an attached file's name.)
    const ok = await onSend(message, { now: now === true, asks: hasScreen(text) })
    // Not sent: what you wrote comes back, in front of anything you've written since. On another agent by
    // then, or somewhere else: in this one's box all the same, and why, said when you're back.
    const why = ok === false ? whyNot(pane) : null
    if (ok === false && openFor.current !== pane) backInBox({ pane, ...prev }, why)
    else if (ok === false) takeBack(prev)
    else if (wasEditing) endEdit(false)
  }

  // Slash menu state: shown while the box holds just "/word", while picking an argument, or when
  // opened from the "/" toolbar button (even over an existing draft so you can prepend a command).
  const slash = useSlash(commandsUrl)
  const [slashSel, setSlashSel] = useState(0)
  const [argFor, setArgFor] = useState(null)
  const [slashOff, setSlashOff] = useState(false)
  const [slashForced, setSlashForced] = useState(false)
  const typed = commandsUrl ? /^\/([\w:.-]*)$/.exec(draft.text) : null
  const slashActive = !!commandsUrl && (!!argFor || (!!typed && !slashOff) || slashForced)
  useEffect(() => { if (slashActive) slash.load() }, [slashActive]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSlashSel(0); setSlashForced(false); if (!draft.text.startsWith('/')) { setSlashOff(false); setArgFor(null) } }, [draft.text])
  useEffect(() => { setSlashForced(false); setArgFor(null); setSlashOff(false) }, [commandsUrl])
  let slashItems = []
  let slashTitle = null
  let slashEmpty = null
  if (argFor) {
    slashTitle = `/${argFor.name}`
    slashItems = argFor.args.map((a) => ({ key: a.value || 'all', label: a.label, description: a.description, arg: a }))
  } else if (slashActive) {
    if (slash.cmds == null) {
      slashTitle = t('Commands')
      slashEmpty = t('Loading commands…')
    } else {
      const q = (typed ? typed[1] : '').toLowerCase()
      const rank = (c) => (c.name.startsWith(q) ? 0 : c.name.includes(q) ? 1 : q.length >= 3 && `${c.description || ''} ${c.hint || ''}`.toLowerCase().includes(q) ? 2 : 9)
      slashItems = slash.cmds.map((c) => ({ c, r: rank(c) })).filter((x) => x.r < 9).sort((a, b) => a.r - b.r).slice(0, 40)
        .map(({ c }) => ({
          key: c.name,
          label: `/${c.name}`,
          description: c.hint ? `${c.description} · ${c.hint}` : c.description,
          badge: SOURCE_LABEL[c.source] ? t(SOURCE_LABEL[c.source]) : c.mode === 'terminal' ? t('terminal') : null,
          cmd: c,
        }))
      if (slashItems.length) slashTitle = t('Commands')
      else if (slashForced) { slashTitle = t('Commands'); slashEmpty = t('No commands available') }
    }
  }
  const sendRaw = async (text, interactive) => {
    pushHist(id, text)
    setDraft({ text: '', files: draft.files })
    setArgFor(null)
    setSlashForced(false)
    const ok = await onSend(text)
    if (ok !== false && interactive) onInteractive?.()
  }
  const pickSlash = (it) => {
    if (it.arg) return sendRaw(it.arg.value ? `/${argFor.name} ${it.arg.value}` : `/${argFor.name}`, argFor.terminal || !it.arg.value)
    const c = it.cmd
    if (c.mode === 'pick') { setArgFor(c); setSlashSel(0); return }
    if (c.mode === 'terminal') return sendRaw(`/${c.name}`, true)
    const existing = slashForced && !draft.text.startsWith('/') ? draft.text.trimStart() : ''
    const next = existing ? `/${c.name} ${existing}` : `/${c.name} `
    setDraft((d) => ({ ...d, text: next }))
    setSlashForced(false)
    setSlashOff(true)
    caretTo(next.length)
  }
  const toggleSlash = () => {
    if (!commandsUrl) return
    if (slashActive) {
      setSlashForced(false)
      setArgFor(null)
      if (draft.text === '/') setDraft((d) => ({ ...d, text: '' }))
      else setSlashOff(true)
      taRef.current?.focus()
      return
    }
    slash.load()
    if (!draft.text.trim()) {
      setDraft((d) => ({ ...d, text: '/' }))
      setSlashOff(false)
      setArgFor(null)
      caretTo(1)
    } else if (typed) {
      setSlashOff(false)
      taRef.current?.focus()
    } else {
      setSlashForced(true)
      setSlashOff(false)
      setArgFor(null)
      taRef.current?.focus()
    }
  }

  // "@" menu state: the word at the caret starting with @ (quoted paths allowed while typing).
  const [caret, setCaret] = useState(0)
  const [mentionOff, setMentionOff] = useState(null)
  const before = draft.text.slice(0, caret)
  const at = filesUrl && !slashItems.length ? /(^|\s)@("[^"]*|[^\s"@]*)$/.exec(before) : null
  const atStart = at ? at.index + at[1].length : -1
  const mentionQ = at && mentionOff !== atStart ? at[2].replace(/^"/, '') : null
  // The @ whose menu is only meetings (Meetings, picked from the top of it): what's typed after it
  // looks for meetings, not files. Another @, or this one gone, and it's the files again.
  const [meetAt, setMeetAt] = useState(-1)
  useEffect(() => { if (meetAt !== atStart) setMeetAt(-1) }, [atStart]) // eslint-disable-line react-hooks/exhaustive-deps
  const onlyMeet = mentionQ != null && meetAt === atStart
  // The same for mail (Mail, picked from the top of it).
  const [mailAt, setMailAt] = useState(-1)
  useEffect(() => { if (mailAt !== atStart) setMailAt(-1) }, [atStart]) // eslint-disable-line react-hooks/exhaustive-deps
  const onlyMail = mentionQ != null && mailAt === atStart && !onlyMeet
  const onlyList = onlyMeet || onlyMail
  const { items: found, waiting: filesWait, cwd: agentCwd } = useMentions(filesUrl, mentionQ)
  // The agent's folder by its name alone, on Windows too (C:\Users\me\launch is launch).
  const cwdName = agentCwd ? agentCwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || null : null
  const baseName = (p) => p.replace(/\/$/, '').split('/').pop()
  const parentOf = (p) => (p.replace(/\/$/, '').includes('/') ? p.replace(/[^/]+\/?$/, '') : '')
  const toItem = (f) => ({ key: `${f.label || ''}:${f.path}`, label: f.label || baseName(f.path) + (f.dir ? '/' : ''), description: f.hint || (mentionQ?.endsWith('/') ? '' : parentOf(f.path)), badge: f.dir && !f.label ? t('folder') : null, file: f, tick: !f.dir && !f.label })
  // With just "@", the way up and the usual places sit in a row above this folder's list.
  const isJump = (f) => f.place || (f.label === '..' && mentionQ === '')
  const mentionItems = mentionQ != null && found && !onlyList ? found.filter((f) => !isJump(f)).map(toItem) : []
  const mentionJumps = mentionQ != null && found && !onlyList ? found.filter(isJump).map(toItem) : []
  // Meetings, mentioned with the meeting key (Settings › Voice & Meetings). With @ and nothing after it, the
  // Meetings row (under the files, and a tab over them) makes the menu your meetings, the latest first
  // and then those that match what you type (Esc, or Backspace with nothing typed, goes back to the
  // files); with a word after @, the meetings whose name has it come under the files with it (first
  // when no file has it), every one of them (with more than MEETINGS_AMONG, the latest and a row that
  // opens Meetings with the word, so none is left out without a word). With another key, only
  // meetings. Meetings lists the latest MEETINGS_N, its end saying when there are older ones. Each
  // from this computer or one linked to it, which this one asks (useMeetingMentions).
  // A meeting goes in as @ and the file the agent reads (forAgents on the server): its summary, your
  // notes, the transcript; one on another computer, as a copy of that file here.
  const conf = usePoll('/config', 10 * 60 * 1000).data
  const meetKey = conf?.meetingKey || '@'
  const keyAt = meetKey !== '@' && filesUrl && !slashItems.length ? new RegExp(`(^|\\s)${meetKey.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}([^\\s]*)$`).exec(before) : null
  const keyStart = keyAt ? keyAt.index + keyAt[1].length : -1
  // Queries that look like a path or filename extension (e.g. src/app.js, notes.md) stay pure files.
  const looksLikeFile = (q) => /[/~."\\]/.test(q) || /\.[a-z0-9]{1,8}$/i.test(q)
  const meetQ = meetKey !== '@' ? (keyAt && mentionOff !== keyStart ? keyAt[2] : null) : mentionQ == null || onlyMail ? null : onlyMeet || !looksLikeFile(mentionQ) ? mentionQ : null
  const meetFound = useMeetingMentions(meetQ)
  const meetsOnly = !!keyAt || onlyMeet
  const meetHits = meetQ != null && meetFound ? meetFound.meetings : []
  const meetOlder = meetHits.length > MEETINGS_N
  // (One fewer too while there may be more to come, so the row for them all has its place.)
  const meetAmong = meetHits.length > MEETINGS_AMONG || meetFound?.waiting ? MEETINGS_AMONG - 1 : MEETINGS_AMONG
  const meetItems = meetHits.slice(0, meetsOnly ? MEETINGS_N : meetAmong).map((m) => ({
    key: `meeting:${m.machine || ''}:${m.id}`, kind: 'meeting', icon: 'meeting', label: m.title, badge: t('meeting'), meeting: m, tick: true,
    description: m.device ? `${meetingWhen(m)} · ${m.device}` : meetingWhen(m),
  }))
  const toMeetings = { key: 'meetings', kind: 'jump', icon: 'meeting', label: t('Meetings'), description: t('Your recorded meetings, on every computer'), toMeetings: true }
  const meetRest = Math.min(meetHits.length, MEETINGS_N) - meetItems.length
  const meetMore = !meetsOnly && !meetFound?.waiting && meetRest > 0 ? [{ key: 'meetings-more', kind: 'jump', icon: 'meeting', label: t('{n} more meetings', { n: meetOlder ? `${meetRest}+` : meetRest }), description: t('Every meeting matching "{query}"', { query: meetQ }), toMeetings: true }] : []
  // Mail, mentioned with @ (Apple Mail, on this computer or a Mac linked to it): with @ and nothing
  // after it, Mail is a row under the files (and a tab over them), which makes the menu your latest
  // mail and then the threads that match what you type (Esc, or Backspace with nothing typed, goes
  // back); with a word after @, the threads whose subject or sender has it come under the files with
  // it. The row is there when this computer has mail to mention, or would once Bridge AI may read it
  // (Full Disk Access, which the list then says), or a linked Mac answered with some. A thread goes
  // in as @ and the file the agent reads (forAgents on the server): each message in it as text, its
  // attachments beside it; one on another computer, as a copy of that file here.
  const mailHere = usePoll(filesUrl ? '/mail/mentions?here=1&n=1' : null, 10 * 60 * 1000).data
  const mailQ = mentionQ == null || onlyMeet ? null : onlyMail || !looksLikeFile(mentionQ) ? mentionQ : null
  const mailFound = useMailMentions(mailQ)
  const hasMail = !!(mailHere?.available || mailHere?.reason === 'noAccess' || mailFound?.available)
  const mailItems = (mailQ != null && mailFound ? mailFound.messages : []).slice(0, onlyMail ? MAIL_N : 3).map((m) => ({
    key: `mail:${m.machine || ''}:${m.id}`, kind: 'mail', icon: 'mail', label: m.subject, badge: t('email'), mail: m,
    description: [m.mine ? t('You') : m.from, mailWhen(m), m.device].filter(Boolean).join(' · '),
  }))
  const toMail = { key: 'mail', kind: 'jump', icon: 'mail', label: t('Mail'), description: t('Your email threads, from Mail on your Macs'), toMail: true }
  // The screen (@screen, ScreenUse.jsx; server/screenuse.js): this agent may see and use the screen of
  // the computer it runs on for the task in this message. The row after Mail, with @ and nothing after
  // it, or first for a word after @ that starts "screen"; only where it can work on that computer
  // (that computer says: an agent that can have the tools, a desktop it can control). When something
  // is needed first (the Beta Feature, Accessibility, Screen Recording, the agent started again with
  // the tools), the row says what, with what one click does as its badge; picked, it does that. Ready,
  // picking it puts @screen in.
  // Typed out (@scr, @screen), the row is first whatever that computer says: while it's asked, and
  // where it can't be given, saying why (screenAside), never only files whose names match.
  const screenRow = useScreenRow(id, mentionQ != null && !onlyList && !keyAt)
  const typedScreen = mentionQ?.length >= 3 && 'screen'.startsWith(mentionQ.toLowerCase())
  const screenAt = screenItem(screenRow.st) || (typedScreen ? screenAside(screenRow) : null)
  const screenHit = !!screenAt && (mentionQ === '' || typedScreen)
  // The order: this folder's files first, with @ alone or a word after it, so meetings, mail and the
  // screen never push them down; under them, headed, the rows for Meetings, Mail and the screen (@
  // alone) or the meetings and threads with the word, which come first when no file has it. A word
  // that starts "screen" (@scr) puts the Screen row first. With @ alone the rows under the files come
  // with them, however long those take (the tabs are there meanwhile). The tabs over the list (mentionScopes) go to
  // Files, Meetings or Mail in one click or tap; the rows do the same from the keyboard.
  const withGroup = (list, label) => (list.length ? [{ ...list[0], group: label }, ...list.slice(1)] : [])
  const otherJumps = [...(meetKey === '@' ? [toMeetings] : []), ...(hasMail ? [toMail] : []), ...(screenHit ? [screenAt] : [])]
  const otherMatches = [...meetItems, ...meetMore, ...mailItems]
  const otherLabel = meetItems.length && mailItems.length ? t('Meetings and mail') : meetItems.length ? t('Meetings') : mailItems.length ? t('Mail') : t('Also mention')
  const madeRows = meetsOnly ? meetItems : onlyMail ? mailItems
    : mentionQ === ''
      ? filesWait ? [] : [...mentionItems, ...(mentionItems.length ? withGroup(otherJumps, t('Also mention')) : otherJumps)]
      : typedScreen
        ? [...(screenHit ? [screenAt] : []), ...mentionItems, ...(mentionItems.length ? withGroup(otherMatches, otherLabel) : otherMatches)]
        : [...mentionItems, ...(mentionItems.length ? withGroup(otherMatches, otherLabel) : otherMatches)]
  const mentionScopes = !keyAt && (meetKey === '@' || hasMail) ? [
    { key: 'files', icon: 'folder', label: t('Files'), active: !onlyList, run: () => { setMeetAt(-1); setMailAt(-1); taRef.current?.focus() } },
    ...(meetKey === '@' ? [{ key: 'meetings', icon: 'meeting', label: t('Meetings'), active: onlyMeet, run: () => { setMailAt(-1); setMeetAt(atStart); setArmed(true); taRef.current?.focus() } }] : []),
    ...(hasMail ? [{ key: 'mail', icon: 'mail', label: t('Mail'), active: onlyMail, run: () => { setMeetAt(-1); setMailAt(atStart); taRef.current?.focus() } }] : []),
  ] : []
  const menuOpen = keyAt ? meetQ != null : mentionQ != null
  const menuStart = keyAt ? keyStart : atStart
  // What the menu says: what's in it (its title), and in its foot a computer whose meetings aren't
  // in it, and why (or, with only meetings, the computers they're from).
  const where = mentionQ == null ? '' : /^[~/]/.test(mentionQ) ? mentionQ.replace(/[^/]*$/, '') || '~/' : mentionQ.endsWith('/') ? mentionQ : mentionQ ? t('Matching "{query}"', { query: mentionQ }) : `${cwdName || t('This folder')}/`
  const allTitle = hasMail ? (meetKey === '@' ? t('Files, meetings and mail') : t('Files and mail')) : t('Files and meetings')
  const menuTitle = meetsOnly ? (meetQ ? t('Meetings matching "{query}"', { query: meetQ }) : t('Meetings'))
    : onlyMail ? (mailQ ? t('Mail matching "{query}"', { query: mailQ }) : t('Mail'))
      : (meetKey === '@' || hasMail) && mentionQ === '' ? <>{allTitle}<span className="slash-where">{where}</span></>
        : meetItems.length && mailItems.length ? t('Files, meetings and mail matching "{query}"', { query: mentionQ })
          : meetItems.length ? t('Files and meetings matching "{query}"', { query: mentionQ })
            : mailItems.length ? t('Files and mail matching "{query}"', { query: mentionQ }) : where
  const update = (name) => t('Update Bridge AI on {name} to mention its meetings here', { name })
  const meetWarn = meetQ != null && meetFound ? [
    ...meetFound.update.map(update),
    ...meetFound.unreachable.map((name) => t("{name} isn't reachable", { name })),
    ...(meetFound.failed ? [t("Couldn't get your meetings just now")] : []),
  ].join(' · ') : ''
  const meetFrom = meetsOnly && meetFound?.from.length && meetFound.here ? t('Meetings on {names}', { names: listOf([meetFound.here, ...meetFound.from]) }) : ''
  const meetEnd = meetsOnly && meetOlder ? t('These are the latest {n}. Type more of a name to find an older one.', { n: MEETINGS_N }) : null
  // Mail's: a Mac that didn't answer, said while there's mail in the menu (each name once, after the
  // meetings'); with only mail, the computers it's from.
  const unreached = new Set(meetQ != null && meetFound ? meetFound.unreachable : [])
  const mailWarn = mailQ != null && mailFound && (onlyMail || mailItems.length || mentionQ === '') ? [
    ...mailFound.unreachable.filter((name) => !unreached.has(name)).map((name) => t("{name} isn't reachable", { name })),
    ...(mailFound.failed && onlyMail ? [t("Couldn't get your mail just now")] : []),
  ].join(' · ') : ''
  const mailFrom = onlyMail && mailFound?.from.length ? t('Mail on {names}', { names: listOf([...(mailFound.available && mailFound.reason == null && mailFound.here ? [mailFound.here] : []), ...mailFound.from]) }) : ''
  const warn = [meetWarn, mailWarn].filter(Boolean).join(' · ')
  // With none to show, the meetings say so: after Meetings is picked, and after another key alone
  // (a word after that key with no meeting to match, "#123", leaves the menu closed, as it was).
  const meetEmpty = (onlyMeet || (keyAt && !meetQ)) && !meetItems.length ? (!meetFound || meetFound.waiting ? t('Looking for meetings…') : meetQ ? t('No meetings match "{query}"', { query: meetQ }) : t('No meetings yet')) : null
  // With no mail to show, after Mail is picked: on its way, why there's none here (Full Disk Access),
  // none matching, or none lately.
  const mailEmpty = onlyMail && !mailItems.length ? (!mailFound || mailFound.waiting ? t('Looking for mail…') : !mailFound.available ? (mailFound.setup || t("Couldn't get your mail just now")) : mailQ ? t('No mail matches "{query}"', { query: mailQ }) : t('No mail in your inbox in the last 30 days')) : null
  // The list as it's shown: what has answered, laid out once for what's typed and then kept still
  // (useSteady). Its rows, chosen (mentionSel), ticked and picked, are always the ones on the screen.
  const scope = keyAt ? 'key' : onlyMeet ? 'meetings' : onlyMail ? 'mail' : 'all'
  const word = menuOpen ? `${scope}:${menuStart}:${keyAt ? meetQ : mentionQ}` : null
  const meetIn = meetQ == null || !!(meetFound && !meetFound.waiting)
  const mailIn = mailQ == null || !!(mailFound && !mailFound.waiting)
  const screenIn = !!screenRow.asked
  const view = useSteady(word, {
    rows: madeRows, title: menuTitle, end: meetEnd,
    empty: meetEmpty || mailEmpty || (scope === 'all' && mentionQ === '' && filesWait ? t('Looking…') : null),
    jumps: keyAt ? [] : onlyList ? [{ key: 'back', label: allTitle, back: true }] : mentionJumps,
  }, {
    of: filesUrl, scope, single: onlyList, top: meetsOnly || onlyMail || !filesWait,
    ready: meetsOnly ? meetIn : onlyMail ? mailIn
      : !filesWait && (mentionQ === '' ? screenIn && (hasMail || mailIn) : meetIn && mailIn && (!typedScreen || screenIn)),
  })
  const steady = !!view && !view.waiting
  // One from a computer that turns out not to answer keeps its place, but there's nothing to get: it's
  // dimmed, and picked it says why. (Asked again, the list comes without it.)
  const awayOf = (it) => {
    const m = it.meeting || it.mail
    const gone = it.meeting ? meetIn && meetFound?.unreachable : mailIn && mailFound?.unreachable
    return m?.machine && gone && gone.includes(m.device) ? t("{name} isn't reachable", { name: m.device }) : null
  }
  const atItems = (view?.rows || []).map((it) => { const away = awayOf(it); return away ? { ...it, away } : it })
  const listEmpty = view?.empty || null
  // A note goes by itself after a few seconds, but not from under a list that's open: the list stands on
  // it, so it came down a line as a row was about to be pressed (the press did nothing, or was another row's).
  const listOpen = slashItems.length > 0 || (!!view && !!(atItems.length || view.jumps.length || view.below.length || mentionScopes.length || listEmpty))
  useEffect(() => { if (!note || listOpen) return; const t = setTimeout(() => setNote(null), 6000); return () => clearTimeout(t) }, [note, listOpen])
  // The row chosen, by its key in the list as it was laid out: the first in a new one, and the same
  // one when rows come after it.
  const [chosen, setChosen] = useState(null) // { id, key }
  const mentionSel = view && chosen?.id === view.id ? Math.max(0, atItems.findIndex((x) => x.key === chosen.key)) : 0
  const setMentionSel = (i) => setChosen(view && atItems[i] ? { id: view.id, key: atItems[i].key } : null)
  const pickMeeting = async (it) => {
    const m = it.meeting
    const from = menuStart
    const to = caret
    // An older Bridge AI there can't give a meeting's words, so there's nothing to put in: it says so.
    if (m.old) { setNote(update(m.device)); return }
    if (m.machine) setNote(t('Getting {title} from {name}…', { title: m.title, name: m.device }))
    let ref
    try { ref = await api(`/meetings/${encodeURIComponent(m.id)}/for-agents`, { method: 'POST', body: m.machine ? { machine: m.machine } : undefined }) } catch (e) {
      setNote(e.code === 'update' ? update(m.device) : e.code === 'offline' ? t("{name} isn't reachable", { name: m.device }) : e.message)
      return
    }
    if (m.machine) setNote(null)
    const ins = `${mentionText(ref.path)} `
    setDraft((d) => ({ ...d, text: d.text.slice(0, from) + ins + d.text.slice(to) }))
    const pos = from + ins.length
    setCaret(pos)
    caretTo(pos)
  }
  // An email the same way: the thread as a file, from this computer or a copy from the Mac it's on.
  const pickMail = async (it) => {
    const m = it.mail
    const from = menuStart
    const to = caret
    setNote(m.machine ? t('Getting {title} from {name}…', { title: m.subject, name: m.device }) : t('Getting {title} from Mail…', { title: m.subject }))
    let ref
    try { ref = await api(`/mail/${encodeURIComponent(m.id)}/for-agents`, { method: 'POST', body: m.machine ? { machine: m.machine } : undefined }) } catch (e) {
      setNote(e.code === 'offline' ? t("{name} isn't reachable", { name: m.device }) : e.message)
      return
    }
    setNote(null)
    const ins = `${mentionText(ref.path)} `
    setDraft((d) => ({ ...d, text: d.text.slice(0, from) + ins + d.text.slice(to) }))
    const pos = from + ins.length
    setCaret(pos)
    caretTo(pos)
  }
  // The Screen row: @screen in, once it's ready; else its one fix (then the row is asked again), or
  // what's needed and where, said under the box.
  const pickScreen = async (it) => {
    if (it.aside) { setNote(it.aside === 'checking' ? t('Still checking whether this agent can use the screen. Pick Computer Use again in a moment.') : it.description); return }
    const st = it.screen
    if (!st.ready) {
      if (await fixScreen(st, id, { note: setNote, restarted: (pane) => { carryDraft(id, pane); window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: pane, replace: id } })) } })) screenRow.refresh()
      return
    }
    const from = atStart
    const ins = '@screen '
    setDraft((d) => ({ ...d, text: d.text.slice(0, from) + ins + d.text.slice(caret) }))
    const pos = from + ins.length
    setCaret(pos)
    caretTo(pos)
  }
  // @ from a button (the + on a phone), for someone who doesn't know to type it: the menu of what can
  // be mentioned, files, meetings, mail and Computer Use (@screen), at the caret.
  const mentionNow = () => {
    const el = taRef.current
    const from = Math.min(draft.text.length, el ? el.selectionStart ?? caret : caret)
    const ins = from && !/\s/.test(draft.text[from - 1]) ? ' @' : '@'
    setDraft((d) => ({ ...d, text: d.text.slice(0, from) + ins + d.text.slice(from) }))
    const pos = from + ins.length
    setCaret(pos)
    setMentionOff(null)
    caretTo(pos)
  }
  const pickMention = (it) => {
    if (it.away) { setNote(it.away); return }
    if (it.screen) { pickScreen(it); return }
    if (it.toMeetings) { setMailAt(-1); setMeetAt(atStart); setArmed(true); return }
    if (it.toMail) { setMeetAt(-1); setMailAt(atStart); return }
    if (it.back) { setMeetAt(-1); setMailAt(-1); return }
    if (it.meeting) { pickMeeting(it); return }
    if (it.mail) { pickMail(it); return }
    const p = it.file.path
    const end = caret
    const ins = it.file.dir ? `@${/\s/.test(p) ? `"${p}` : p}` : `${mentionText(p)} `
    const text = draft.text.slice(0, atStart) + ins + draft.text.slice(end)
    setDraft((d) => ({ ...d, text }))
    const pos = atStart + ins.length
    setCaret(pos)
    // Folders keep the menu open so you can keep drilling in.
    caretTo(pos)
  }
  // Several at once: meetings and files ticked in the list (Space once you've moved in it with ↑/↓,
  // ⌘/Ctrl-click, a row's box, or on a phone its box), then Add or Enter puts each in as its own
  // @path, in the order ticked, as picking them one by one would, leaving out one the message has
  // already. Ticks stay while you look in a folder or go to the meetings and back; they go with the menu.
  const [ticks, setTicks] = useState(() => new Map())
  const [armed, setArmed] = useState(false) // moving in the list with ↑/↓ since you last typed: Space ticks
  useEffect(() => { setTicks(new Map()) }, [menuOpen, menuStart])
  useEffect(() => { setArmed(false) }, [mentionQ, meetQ])
  const ticked = [...ticks.values()]
  const tickedN = { meeting: ticked.filter((x) => x.meeting).length, file: ticked.filter((x) => !x.meeting).length }
  const tickIn = (was, it) => {
    const next = new Map(was)
    if (next.delete(it.key)) return next
    const k = tickKind(it)
    return [...was.values()].filter((x) => tickKind(x) === k).length >= TICK_MAX[k] ? was : next.set(it.key, it)
  }
  const tickRow = (it) => {
    setArmed(true)
    if (it.away && !ticks.has(it.key)) { setNote(it.away); return }
    setTicks(tickIn(ticks, it))
  }
  const addTicked = async () => {
    const list = [...ticks.values()]
    if (!list.length) return
    const from = menuStart
    const to = caret
    setTicks(new Map())
    const paths = []
    const missed = []
    for (const it of list) {
      if (!it.meeting) { paths.push(it.file.path); continue }
      const m = it.meeting
      if (m.old) { missed.push(update(m.device)); continue }
      if (m.machine) setNote(t('Getting {title} from {name}…', { title: m.title, name: m.device }))
      try { paths.push((await api(`/meetings/${encodeURIComponent(m.id)}/for-agents`, { method: 'POST', body: m.machine ? { machine: m.machine } : undefined })).path) } catch (e) {
        missed.push(e.code === 'update' ? update(m.device) : e.code === 'offline' ? t("{name} isn't reachable", { name: m.device }) : e.message)
      }
    }
    // What couldn't go in is said, each reason once; the rest goes in.
    setNote(missed.length ? [...new Set(missed)].join(' · ') : null)
    if (!paths.length) return
    const d = draftRef.current
    const head = d.text.slice(0, from)
    const tail = d.text.slice(to)
    const has = (p) => new RegExp(`(^|\\s)${mentionText(p).replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}(?=\\s|$)`).test(`${head} ${tail}`)
    const words = [...new Set(paths)].filter((p) => !has(p)).map(mentionText)
    const ins = words.length ? `${words.join(' ')} ` : ''
    setDraft({ ...d, text: head + ins + tail })
    const pos = from + ins.length
    setCaret(pos)
    caretTo(pos)
  }
  const addLabel = !ticked.length ? null
    : !tickedN.file ? (tickedN.meeting === 1 ? t('Add 1 meeting') : t('Add {n} meetings', { n: tickedN.meeting }))
      : !tickedN.meeting ? (tickedN.file === 1 ? t('Add 1 file') : t('Add {n} files', { n: tickedN.file })) : t('Add {n}', { n: ticked.length })
  const tickCap = [
    ...(tickedN.meeting >= TICK_MAX.meeting ? [t('Up to {n} meetings at once', { n: TICK_MAX.meeting })] : []),
    ...(tickedN.file >= TICK_MAX.file ? [t('Up to {n} files at once', { n: TICK_MAX.file })] : []),
  ].join(' · ')
  // Keys pressed while a new word's rows are on their way (useSteady) are for those rows, not the last
  // word's still shown: done once they're there.
  const early = useRef([])
  useEffect(() => { early.current = [] }, [word])
  useEffect(() => {
    const keys = early.current
    if (!steady || !keys.length) return
    early.current = []
    let at = 0
    let marked = ticks
    for (const k of keys) {
      const it = atItems[at]
      if (k.key === 'ArrowDown') at = Math.max(0, Math.min(at + 1, atItems.length - 1))
      else if (k.key === 'ArrowUp') at = Math.max(at - 1, 0)
      else if (k.key === ' ') { if (it?.tick && !it.away) marked = tickIn(marked, it) }
      else {
        if (it) pickMention(it)
        // None to pick: Enter does what it does in the box.
        else if (k.key === 'Enter' && !listEmpty && enter.onKeyDown({ ...k, preventDefault() {} }, taRef.current) === 'newline') {
          setDraft((d) => ({ ...d, text: `${d.text.slice(0, caret)}\n${d.text.slice(caret)}` }))
          setCaret(caret + 1)
          caretTo(caret + 1)
        }
        return
      }
    }
    setMentionSel(at)
    setTicks(marked)
  }, [steady, word]) // eslint-disable-line react-hooks/exhaustive-deps
  const trackCaret = (e) => setCaret(e.currentTarget.selectionStart ?? 0)
  // Enter (src/enter.js): while it works, ⌘Enter is Send now (⌘Enter Sends: queues, as
  // Enter does in the others). A phone's keyboard on the screen makes a new line, the send button sends.
  const enter = useEnter(draft.text, (e) => send(agentBusy && enter.mode !== 'mod' && (e.metaKey || e.ctrlKey)), { onScreen: 'newline' })

  const onKeyDown = (e) => {
    moved()
    // An input method's Enter ends the word it's putting together: it neither sends nor picks.
    if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) return
    if (editing && e.key === 'Escape') { e.preventDefault(); endEdit(true); return }
    // In the meetings or the mail: Esc, or Backspace with nothing typed after the @, goes back to the
    // files. With none to pick (still on their way, or none yet), Enter waits rather than sending the
    // @ or the key, and Esc after another key closes the menu.
    if (onlyList && (e.key === 'Escape' || (e.key === 'Backspace' && at[2] === '' && e.currentTarget.selectionStart === e.currentTarget.selectionEnd))) { e.preventDefault(); e.stopPropagation(); setMeetAt(-1); setMailAt(-1); return }
    // With some ticked, Enter adds them all (Tab too, on a row that can be ticked; on a folder or
    // Meetings it goes there, as it does).
    if (menuOpen && ticks.size && ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && (atItems[mentionSel]?.tick || !atItems.length)))) { e.preventDefault(); addTicked(); return }
    if (menuOpen && !steady && !e.shiftKey && !e.altKey && (['ArrowDown', 'ArrowUp', 'Enter', 'Tab'].includes(e.key) || (e.key === ' ' && (armed || ticks.size)))) {
      e.preventDefault()
      if (e.key.startsWith('Arrow')) setArmed(true)
      early.current.push({ key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey })
      return
    }
    if (menuOpen && listEmpty && (e.key === 'Enter' || e.key === 'Tab')) { e.preventDefault(); return }
    if (keyAt && listEmpty && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMentionOff(menuStart); return }
    if (menuOpen && (!steady || listEmpty || atItems.length || (!keyAt && mentionJumps.length))) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setArmed(true); setMentionSel(Math.min(mentionSel + 1, atItems.length - 1)); return }
      if (e.key === 'ArrowUp') { e.preventDefault(); setArmed(true); setMentionSel(Math.max(mentionSel - 1, 0)); return }
      // Space ticks the row once you're choosing in the list; while you type it's a space, as ever
      // (after a folder it uses the folder; after a word it ends it).
      if (e.key === ' ' && (armed || ticks.size) && atItems[mentionSel]?.tick && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); tickRow(atItems[mentionSel]); return }
      if (((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') && atItems[mentionSel]) { e.preventDefault(); pickMention(atItems[mentionSel]); return }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMentionOff(menuStart); return }
    }
    if (slashItems.length || (slashActive && slashEmpty)) {
      if (e.key === 'ArrowDown' && slashItems.length) { e.preventDefault(); setSlashSel((i) => Math.min(i + 1, slashItems.length - 1)); return }
      if (e.key === 'ArrowUp' && slashItems.length) { e.preventDefault(); setSlashSel((i) => Math.max(i - 1, 0)); return }
      if (((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') && slashItems[slashSel]) { e.preventDefault(); pickSlash(slashItems[slashSel]); return }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setSlashOff(true); setSlashForced(false); setArgFor(null); return }
    }
    if (e.key === 'Tab' && !e.shiftKey && nextBlank(e.currentTarget)) { e.preventDefault(); return }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.metaKey && recall(e)) { e.preventDefault(); return }
    // A message brought back with ↑, not changed since, goes again with Enter wherever ↑ left the caret.
    const v = e.currentTarget.value
    enter.onKeyDown(e, hist.current ? { value: v, selectionStart: v.length, selectionEnd: v.length } : e.currentTarget)
  }

  const canSend = !!(draft.text.trim() || draft.files.length) && !uploading
  // Sending now waits its turn: the agent is working (a sent message's edit goes in at once).
  const queues = agentBusy && !editing
  // The caret back in what's written (src/enter.js), so Enter is a new line there (not after ↑).
  const keys = { mode: enter.mode, mid: enter.mid && !hist.current }
  const status = mic.said || attach.said
  const stopBtn = onStop && <button className="stop-btn" onClick={onStop} title={t('Stop what the agent is doing')} aria-label={t('Stop the agent')}><Icon name="stop" size={phone ? 13 : 11} /> {t('Stop')}</button>
  // Send now never stops what the agent is doing (Stop does): it takes it in as it works, or it goes
  // first the moment the agent is free (server/index.js steer).
  const nowBtn = <button className="now-btn" onClick={() => send(true)} title={t('Send this now, without stopping what the agent is doing: it takes it in as it works, or it goes first the moment the agent is free')}>{t('Send now')}</button>

  return (
    <div className="composer-stack">
      {editing && (
        <div className="edit-bar" role="status">
          <Icon name="edit" size={12} />
          <span>{t('Editing a sent message. Sending it takes back everything after it.')}</span>
          {editing.canUndoFiles && <label><input type="checkbox" checked={!!editing.undoFiles} onChange={(e) => onEditChange?.({ ...editing, undoFiles: e.target.checked })} /> {t('Also undo file changes since then')}</label>}
          <button className="link-btn" onClick={() => endEdit(true)}>{t('Cancel')} <kbd>Esc</kbd></button>
        </div>
      )}
      <SlashMenu items={slashItems} sel={slashSel} onHover={setSlashSel} onPick={pickSlash} title={slashTitle} empty={slashEmpty} />
      {view && <SlashMenu items={atItems} sel={mentionSel} onHover={setMentionSel} onPick={pickMention} title={view.title} note={[warn, tickCap].filter(Boolean).join(' · ') || meetFrom || mailFrom} warn={!!warn} empty={listEmpty} end={view.end} back={onlyList}
        scopes={mentionScopes} jumps={view.jumps} below={view.below} mention still={view.id} tail={view.more ? (view.looking ? t('Looking…') : '') : null} canAdd={view.ticks || ticks.size > 0} phone={phone}
        ticks={ticks} onTick={tickRow} tickKey={armed || ticks.size ? 'Space' : `${modKey()}-click`} add={addLabel && { label: addLabel, run: addTicked }} />}
      <BoxNotes mic={mic} note={note || ((draft.text.trim() || draft.files.length) && draft.why) || null} />
      {screenQuoted(draft.text) && <div className="comp-note" role="status">{t(NOT_ASKED)}</div>}
      {phone && (agentBusy || status) && (
        <div className="comp-busy">
          <span className="comp-busy-text" role="status">
            {status && <span>{status}</span>}
            {agentBusy && <span className="comp-busy-work"><span className="comp-busy-dot" aria-hidden="true" />{t('Working')}{queuedCount ? ` · ${t('{n} queued', { n: queuedCount })}` : ''}</span>}
          </span>
          {agentBusy && canSend && !recording && nowBtn}
          {agentBusy && stopBtn}
        </div>
      )}
      <div ref={rootRef} className={`composer ${recording ? 'rec' : ''} ${attach.dragging ? 'drop' : ''} ${manualH ? 'sized' : ''} ${dictated ? 'dictated' : ''}`} {...attach.dropProps} onPaste={attach.onPaste}>
        <div className="comp-grip" role="separator" aria-orientation="horizontal" aria-label={t('Resize the message box')} title={manualH ? t('Drag to resize · double-click to fit the text again') : t('Drag to make the box taller')}
          onPointerDown={onGripDown} onPointerMove={onGripMove} onPointerUp={onGripUp} onPointerCancel={onGripUp} onDoubleClick={() => setManualH(null)}
          tabIndex={0} onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const cur = taRef.current?.offsetHeight || 40; setManualH(Math.max(40, Math.min(window.innerHeight * 0.7, cur + (e.key === 'ArrowUp' ? 40 : -40)))) }
            if (e.key === 'Escape' || e.key === 'Enter') setManualH(null)
          }}><span /></div>
        <Attached files={draft.files} onRemove={(f) => setDraft((d) => ({ ...d, files: d.files.filter((x) => x.path !== f.path) }))} />
        {recording ? <RecBar mic={mic} /> : (
          <textarea
            ref={taRef}
            value={draft.text}
            rows={1}
            placeholder={placeholder}
            onChange={(e) => { moved(); hist.current = null; setDraft((d) => ({ ...d, text: e.target.value, ...(d.why && !e.target.value.trim() ? { why: null } : {}) })); trackCaret(e); enter.box.onSelect(e) }}
            onSelect={(e) => { trackCaret(e); enter.box.onSelect(e) }}
            onPointerDown={moved}
            onFocus={(e) => { loadPast(); noteBoxFocus(id); beenIn(e.currentTarget); enter.box.onFocus(e) }}
            onBlur={enter.box.onBlur}
            onKeyDown={onKeyDown}
            data-composer={id}
          />
        )}
        <div className="comp-tools">
          {recording ? <RecActs mic={mic} /> : (
            <>
              {/* Slash commands, attaching, saved prompts and the keys under one +; @ beside it where
                  there's room (a narrow box, a phone's, has it in the + too). */}
              <BoxPlus label={t('Attach, saved prompts and keys')} title={t('Attach, slash commands, saved prompts, keys')} items={[
                { icon: 'paperclip', label: t('Attach a photo or file'), run: () => fileRef.current?.click() },
                commandsUrl && { icon: 'slash', label: t('Slash commands'), run: toggleSlash },
                filesUrl && { icon: 'at', label: t('Mention: files, meetings, Computer Use'), run: mentionNow },
                { icon: 'star', label: t('Saved prompts'), run: () => setSavedOpen(true) },
                onToggleKeys && { icon: 'keyboard', label: keysOpen ? t('Hide the keys') : t('Keys: Esc, arrows, 1, 2, 3'), run: onToggleKeys },
              ]} />
              {filesUrl && <button className={`comp-btn comp-wide at-btn ${mentionQ != null ? 'on' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={mentionNow} aria-label={t('Mention')} title={t('Mention a file, a meeting or Computer Use (@)')}><Icon name="at" size={16} /></button>}
              <span className="saved-wrap">
                {savedOpen && <SavedPrompts current={draft.text} onPick={pickSaved} onClose={() => setSavedOpen(false)} />}
              </span>
              <MicButton mic={mic} />
              {tools}
              <input ref={fileRef} type="file" multiple hidden onChange={(e) => { attach.upload(e.target.files); e.target.value = '' }} />
              {phone ? <span className="comp-hint" /> : <>
              <span className={`comp-hint ${status ? 'status' : ''}`}>{status || (agentBusy
                // While it works, a message waits its turn (held by your computer), or goes now
                // without stopping it (Send now).
                // The keys as Enter Key has them (src/enter.js): with the caret back in what you
                // wrote, Enter is a new line there, so only ⌘⏎ is said.
                ? <span className="busy-hint">{t('Working')}{queuedCount ? ` · ${t('{n} queued', { n: queuedCount })}` : ''}<span className="hide-touch">{keys.mode === 'mod'
                  ? <> · <kbd>{modKey()}⏎</kbd> {t('queue')}</>
                  : <>{!keys.mid && <> · <kbd>⏎</kbd> {t('queue')}</>} · <kbd>{modKey()}⏎</kbd> {t('send now')}</>}</span></span>
                : mirroring ? <span className="hide-touch">{t("Shows in the agent's input line above as you type")} · <kbd>{keys.mode === 'mod' || keys.mid ? `${modKey()}⏎` : '⏎'}</kbd> {t('send')}</span>
                : <span className="hide-touch"><SendKeys enter={keys} /></span>)}</span>
              {agentBusy && stopBtn}
              {agentBusy && canSend && nowBtn}
              </>}
              <button className={`send ${queues ? 'queue' : ''}`} onClick={() => send(false)} disabled={!canSend} aria-label={editing ? t('Send edit') : queues ? t('Queue message') : t('Send')}
                title={queues ? t('Queue: sends when the agent is free') : t('Send')}>
                <Icon name={queues ? 'clock' : 'send'} size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

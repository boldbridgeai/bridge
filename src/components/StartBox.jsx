// What a new agent is started with: the box in Home and New (Home.jsx), New Agent's First message and
// a cloud agent's task. Typed, said or attached as in a chat's box, with the same parts
// (Composer.jsx). There's one draft for them all, kept in this browser for the computer shown, so
// what's in it is there again after New Agent is closed, after a reload, and under More options; it
// goes once an agent starts with it. Words still being turned into text, and files still on their
// way, go into it with every box closed too.
import { useLayoutEffect, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { store } from './layout.jsx'
import { registerBox, noteBoxFocus, getState, finish } from '../dictation/controller.js'
import { useAttach, useBoxMic, caretIn, beenIn, withFiles, saidInto, promptInto, Attached, BoxNotes, RecBar, RecActs, MicButton, BoxPlus, SavedPrompts } from './Composer.jsx'
import { cloudOnly } from '../api.js'
import { fromClosed, putBack } from '../sendbox.js'
import { t } from '../i18n/index.js'

const ID = 'new'
const KEY = 'cc-start-draft'
const draftOf = (d) => ({ text: typeof d?.text === 'string' ? d.text : '', files: Array.isArray(d?.files) ? d.files.filter((f) => typeof f?.path === 'string') : [], ...(typeof d?.why === 'string' ? { why: d.why } : {}) })
// What you had in it while New Agent has a message written for you instead (lend): { lent, text, files }.
const ASIDE = 'cc-start-aside'
// The draft with yours back: a message written for you goes if you left it as it was, and stays before
// yours if you changed it.
const joined = (d, was) => (!was ? d : { text: [d.text === was.lent ? '' : d.text, was.text].filter((x) => x.trim()).join('\n\n'), files: [...d.files, ...was.files] })
const kept = () => {
  const d = draftOf(store.get(KEY, null)), a = store.get(ASIDE, null)
  if (!a) return d
  // (Reloaded with New Agent still open.)
  const both = joined(d, { ...draftOf(a), lent: a.lent })
  store.set(KEY, both)
  store.drop(ASIDE)
  return both
}
// { text, files, why, uploading, note }: the draft (why: one in it wasn't sent, and why, said for as long as
// something's in it), how many files are on their way, what to say.
let now = null
const subs = new Set()
const read = () => (now ||= { ...kept(), uploading: 0, note: null })
const change = (p) => {
  const was = read()
  now = { ...was, ...p }
  if (!now.text.trim() && !now.files.length) now.why = null
  if (now.text !== was.text || now.files !== was.files) { if (now.text || now.files.length) store.set(KEY, { text: now.text, files: now.files, ...(now.why ? { why: now.why } : {}) }); else store.drop(KEY) }
  for (const f of subs) f()
}
const subscribe = (f) => { subs.add(f); return () => subs.delete(f) }
const setDraft = (f) => { const { text, files } = f(read()); change({ text, files }) }
const setNote = (note) => change({ note })
// New Agent opened with a message written for you (Insights' findings): that one is in the box, and what
// you had begun yourself is back once it closes, started or not. Returns what puts it back.
export function lend(text) {
  const { text: mine, files, why } = read()
  const was = { lent: text, text: mine, files }
  store.set(ASIDE, was)
  change({ text, files: [], note: null, why: null })
  return () => { const { text: is, files: has } = read(); store.drop(ASIDE); change({ ...joined({ text: is, files: has }, was), why }) }
}
const setCount = (f) => change({ uploading: f(read().uploading) })

// The boxes on screen: { root, caret(from, to) }.
const shown = new Set()
const seen = (b) => !!b.root()?.getClientRects().length
const inSheet = (b) => seen(b) && !!b.root().closest('.modal')
// Held for an agent that was closed and can't be opened again: back in this box when one is on screen
// (waits: how many your computer has, App.jsx).
let waits = 0
const takeBack = () => { if (waits && shown.size) fromClosed(null, (x) => change(putBack(read(), x))) }
export const notSentWaits = (n) => { waits = n; takeBack() }
// The one you're at: a sheet's, over Home's.
const front = () => [...shown].find(inSheet) || [...shown].filter(seen).at(-1)
registerBox(ID, {
  get name() { return t('New Agent') },
  start: true,
  visible: () => [...shown].some(seen),
  // Over what's behind it: with nothing focused, the words are for it (controller.js fallbackBox).
  over: () => [...shown].some(inSheet),
  // No box to show how it's going, so the pill does (Dictation.jsx).
  away: () => !shown.size,
  insert: (said, caret) => {
    const next = saidInto(read().text, said, caret)
    change({ text: next.text })
    front()?.caret(next.at)
  },
})

// attach: files can go with it (not to a cloud agent, whose computer hasn't them).
// message: what's sent; words: what it's about, for a name; ready: nothing's still on its way into it.
export function useStartBox({ attach: canAttach = true } = {}) {
  const s = useSyncExternalStore(subscribe, read)
  const ta = useRef(null)
  const root = useRef(null)
  const file = useRef(null)
  const [dictated, setDictated] = useState(false)
  const want = useRef(null) // where the caret goes once the box shows the text just put in it
  useLayoutEffect(() => {
    const el = ta.current
    if (!want.current || !el) return
    const [from, to] = want.current
    want.current = null
    el.focus()
    el.setSelectionRange(from, to)
  })
  useEffect(() => {
    if (cloudOnly) return undefined
    const me = { root: () => root.current, caret: (from, to = from) => { want.current = [from, to]; setDictated(true) } }
    shown.add(me)
    change({}) // (which one is in front: StartNotes)
    takeBack()
    return () => {
      shown.delete(me)
      change({})
      // Closed while it listens: what was said so far goes in. (Not when another of these takes its place.)
      setTimeout(() => {
        const d = getState()
        if (!shown.size && d.target?.kind === 'composer' && d.target.id === ID && (d.phase === 'opening' || d.phase === 'listening')) finish()
      })
    }
  }, [])
  useEffect(() => { if (!dictated) return undefined; const id = setTimeout(() => setDictated(false), 1200); return () => clearTimeout(id) }, [dictated])
  useEffect(() => { if (!s.note) return undefined; const id = setTimeout(() => setNote(null), 6000); return () => clearTimeout(id) }, [s.note])
  const mic = useBoxMic(ID, () => caretIn(ta.current))
  // As tall while it listens as it was: nothing under it moves, so the tap that started it can't land
  // on something else.
  const tall = useRef(0)
  useLayoutEffect(() => { if (!mic.recording && root.current) tall.current = root.current.offsetHeight })
  const attach = useAttach({ setDraft, setNote, count: s.uploading, setCount })
  const files = canAttach ? s.files : []
  return {
    text: s.text, files, setText: (text) => change({ text }), message: withFiles(s.text.trim(), files), words: s.text.trim() || files[0]?.name || '',
    clear: () => change({ text: '', files: [], note: null }),
    ready: !mic.recording && !mic.busy && !(canAttach && s.uploading), said: mic.said || (canAttach ? attach.said : null),
    left: canAttach ? 0 : s.files.length,
    mic, attach, note: s.note || s.why || null, canAttach, dictated, ta, root, file,
    saved: (p) => { const x = promptInto(s.text, p.text); change({ text: x.text }); want.current = [x.from, x.to] },
    // The box itself: class names for how it's going, its height, and what's dropped on it or pasted in it.
    look: `${mic.recording ? ' rec' : ''}${attach.dragging && canAttach ? ' drop' : ''}${dictated ? ' dictated' : ''}`,
    takes: { ...(canAttach ? { ...attach.dropProps, onPaste: attach.onPaste } : {}), style: mic.recording && tall.current ? { minHeight: tall.current } : undefined },
  }
}

// Its files, over what's written.
export const StartFiles = ({ box }) => <Attached files={box.files} onRemove={(f) => setDraft((d) => ({ ...d, files: d.files.filter((x) => x.path !== f.path) }))} />
// What's written, or how long it's been listening in its place (children: the textarea).
export const StartWords = ({ box, children }) => (box.mic.recording ? <RecBar mic={box.mic} /> : children)
export const boxProps = (box) => ({ ref: box.ta, value: box.text, 'data-composer': ID, onFocus: (e) => { noteBoxFocus(ID); beenIn(e.currentTarget) } })
// (In the one in front only: with the sheet over New Agent's own page, not under it too.)
export const StartNotes = ({ box }) => (front() && front().root() !== box.root.current ? null : <BoxNotes mic={box.mic} note={box.note} />)
// + and the mic, as in a chat's box; the rest of the row (children) isn't there while it listens.
// (The phone's Cloud Agents have neither: there's no computer to turn words into text, or to keep files.)
export function StartActs({ box, children }) {
  const [saved, setSaved] = useState(false)
  if (cloudOnly) return children || null
  if (box.mic.recording) return <RecActs mic={box.mic} />
  return (
    <>
      {box.canAttach && <BoxPlus label={t('Attach, saved prompts')} title={t('Attach, saved prompts')} items={[
        { icon: 'paperclip', label: t('Attach a photo or file'), run: () => box.file.current?.click() },
        { icon: 'star', label: t('Saved prompts'), run: () => setSaved(true) },
      ]} />}
      {box.canAttach && <span className="saved-wrap">{saved && <SavedPrompts current={box.text} onPick={(p) => { setSaved(false); box.saved(p) }} onClose={() => setSaved(false)} />}</span>}
      <MicButton mic={box.mic} />
      <input ref={box.file} type="file" multiple hidden onChange={(e) => { box.attach.upload(e.target.files); e.target.value = '' }} />
      {children}
    </>
  )
}

// The whole box, in a sheet (New Agent's First message, a cloud agent's task).
export default function StartBox({ box, label, rows = 3, autoFocus = false, placeholder, onKeyDown }) {
  return (
    <div className="start-stack">
      <StartNotes box={box} />
      <div ref={box.root} className={`composer start-box${box.look}`} {...box.takes}>
        <StartFiles box={box} />
        <StartWords box={box}>
          <textarea {...boxProps(box)} rows={rows} autoFocus={autoFocus} aria-label={label} placeholder={placeholder} onChange={(e) => box.setText(e.target.value)} onKeyDown={onKeyDown} />
        </StartWords>
        {!cloudOnly && <div className="comp-tools"><StartActs box={box}><span className={`comp-hint ${box.said ? 'status' : ''}`} role="status">{box.said}</span></StartActs></div>}
      </div>
      {box.left > 0 && <span className="muted small">{box.left === 1 ? t("The file you attached isn't sent: a cloud agent only has what's in the repository.") : t("The files you attached aren't sent: a cloud agent only has what's in the repository.")}</span>}
    </div>
  )
}

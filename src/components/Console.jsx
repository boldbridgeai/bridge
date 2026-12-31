import { createContext, Fragment, useContext, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import AwayNote, { isAway, awayWord } from './Reopening.jsx'
import { SignInCard } from './SpaceAccounts.jsx'
import Icon, { StatusDot } from './Icon.jsx'
import { copyText } from '../copy.js'
import CopyButton from './CopyButton.jsx'
import { Terminal, FilesView, ChangesView, PreviewView } from '../lazy.jsx'
import { ConductorChip } from './Conductor.jsx'
import Subagents from './Subagents.jsx'
import ChiefTasks, { ChiefBoard } from './ChiefTasks.jsx'
import ChiefThreads from './ChiefThreads.jsx'
import Question, { parseScreen } from './Question.jsx'
import { expectOf, inChat, newAt } from './questionParse.js'
import AskCard from './AskCard.jsx'
import { useMoving, useShown, Exact } from './AllOf.jsx'
import { shown as seenAs } from '../../shared/unseen.js' // (what wouldn't show as it is, as its code)
import FirstRunCard, { showsFirstRun } from './FirstRun.jsx'
import { InstallAgentButton } from './SignIn.jsx'
import Composer, { addToDraft, carryDraft } from './Composer.jsx'
import { useScreenGate, ScreenUseBar, NOT_ASKED } from './ScreenUse.jsx'
import ModelChip, { heldWhy } from './ModelChip.jsx'
import { SubagentModelsChip } from './SubagentModelsPicker.jsx'
import MoveFolder from './MoveFolder.jsx'
import Lightbox from './Lightbox.jsx'
import { addAccount } from '../addaccount.js'
import { leftOf, nameOf } from './AccountMenu.jsx'
import CloudConsole from './CloudConsole.jsx'
import { useEnter, EnterHint } from './EnterHint.jsx'
import { BesideSplit, ViewTabs, useBeside } from './Beside.jsx'
import { carryBeside, isBeside, takeFile } from './besideStore.js'
import { PaneHeader } from './layout.jsx'
import { tildePath, Menu } from './Rail.jsx'
import { useRead } from '../readit.js'
import { settleItems } from '../settled.jsx'
import { useScreenActions } from '../screenActions.js'
import { agentName } from '../agentTitle.js'
import { api, usePoll, useLive, fmtTime, openInTerminal, useOutbox, relayOutbox, BASE } from '../api.js'
import { send as sendMessage, useSending, landed, arrived, inItsBox, fromClosed } from '../sendbox.js'
import { startsNew } from '../../shared/newchat.js'
import { standing } from '../../shared/standing.js'
import { asksAgain, askedIn, codeBlock, hasScreen, mentionText, GIVEN } from '../../shared/remote.js'
import { withoutTold } from '../../shared/chieftold.js'
import { TalkBar } from '../voice/Talk.jsx'
import FindBar from './FindBar.jsx'
import { LocalTrouble, localDoing } from './models/LocalAgent.jsx'
import { pageFinder, openFind } from '../find.js'
import { t, tx } from '../i18n/index.js'
import { whiteboards, isMermaid, boardFromMermaid } from './whiteboard/links.js'
import { useFeature } from '../trials.js'
import { makeRoutine, fromMessage } from './routineDraft.js'
import { sayPlace } from '../backForward.js'
import { useFolders, useFolderShown } from '../folders.js'
import { looksLikePath, hrefPath, BARE, tabPath, quickFind, ReplyPictures } from './FileLinks.jsx'
import { STUDIO_FIRST, toStudio } from './files/fsapi.js'
import { chatBlocks } from '../chatmd.js'
import UsedMemories from './memory/UsedMemories.jsx'
import { stepKind, stepsLine, stepText, planCount, plansIn, took, STEP_ICON } from '../steps.js'
import { unpaste } from '../../shared/plaintext.js'
import { undoable } from '../undoable.js'
import { goneWhy, asksNow } from '../needs.js'

const KEYS = [
  ['1', '1'], ['2', '2'], ['3', '3'], ['enter', '⏎ Enter'], ['esc', 'Esc'],
  ['up', '↑'], ['down', '↓'], ['tab', 'Tab'], ['shift+tab', '⇧Tab'], ['ctrl+c', '⌃C'],
]
const keysFor = (kind) => (kind === 'agy'
  ? [['ctrl+k', '⌃K'], ['alt+j', '⌥J'], ...KEYS]
  : kind === 'gemini' ? [['ctrl+y', '⌃Y'], ...KEYS] : KEYS)

// Paths in chat open in the Files view of the same agent: found where they are first
// (FileLinks.jsx), since an agent names them from wherever it was working.
const PathCtx = createContext(null)
const PaneCtx = createContext(null) // the agent whose chat it is

function CodeSpan({ text }) {
  const openPath = useContext(PathCtx)
  if (openPath && looksLikePath(text)) {
    return <button className="path-link" onClick={() => openPath(text)} title={t('Open in Files')}><code>{text}</code></button>
  }
  return <code>{text}</code>
}

// A path in the words themselves (html/roadmap.html, review-qr.png), or a Markdown link to one.
function PathWords({ text }) {
  const openPath = useContext(PathCtx)
  if (!openPath) return text
  const out = []
  let at = 0
  for (const m of text.matchAll(BARE)) {
    const from = m.index + m[1].length
    if (!looksLikePath(m[2])) continue
    out.push(text.slice(at, from), <button key={from} className="path-link words" onClick={() => openPath(m[2])} title={t('Open in Files')}>{m[2]}</button>)
    at = from + m[2].length
  }
  if (!at) return text
  out.push(text.slice(at))
  return out
}
// A web link (http or https only), opened outside the app: its own words, never its Markdown.
const webHref = (href) => { try { const u = new URL(href); return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null } catch { return null } }
function WebLink({ href, children }) {
  return <a className="web-link" href={href} target="_blank" rel="noopener noreferrer" title={href}>{children}</a>
}
function LinkSpan({ label, href, raw }) {
  const openPath = useContext(PathCtx)
  const web = webHref(href)
  if (web) return <WebLink href={web}>{label}</WebLink>
  const p = hrefPath(href)
  if (!openPath || !p) return raw
  return <button className="path-link words" onClick={() => openPath(p)} title={p}>{label}</button>
}
// A web address written out (https://github.com/acme/app/pull/3), less what ends the sentence.
const BARE_URL = /(https?:\/\/[^\s<>()[\]`"]*[^\s<>()[\]`".,;:!?'])/

// Minimal, safe markdown: code fences, headings, tables, lists, **bold**, `code`, links to files and
// web links. No HTML is injected.
function Inline({ text }) {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\([^)\s]+\))/).map((s, j) => {
    if (s.length > 2 && s.startsWith('`') && s.endsWith('`')) return <CodeSpan key={j} text={s.slice(1, -1)} />
    if (s.length > 4 && s.startsWith('**') && s.endsWith('**')) return <strong key={j}>{s.slice(2, -2)}</strong>
    const link = /^\[([^\]\n]+)\]\(([^)\s]+)\)$/.exec(s)
    if (link) return <LinkSpan key={j} label={link[1]} href={link[2]} raw={s} />
    if (!s) return s
    return <Fragment key={j}>{s.split(BARE_URL).map((w, i) => {
      const web = i % 2 === 1 && webHref(w)
      return web ? <WebLink key={i} href={web}>{w}</WebLink> : w && <PathWords key={i} text={w} />
    })}</Fragment>
  })
}

const cells = (row) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())

function Table({ rows }) {
  const body = rows.filter((r) => !/^\s*\|?\s*:?-{2,}/.test(r))
  const [head, ...rest] = body.map(cells)
  return (
    <div className="md-table-wrap">
      <table className="md-table">
        <thead><tr>{head.map((c, i) => <th key={i}><Inline text={c} /></th>)}</tr></thead>
        <tbody>{rest.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}><Inline text={c} /></td>)}</tr>)}</tbody>
      </table>
    </div>
  )
}

// A list in a reply (chatmd.js), its items' words drawn as the rest of the reply's.
function List({ list }) {
  const items = list.items.map((it, i) => <li key={i}><Inline text={it.text} />{it.lists.map((l, j) => <List key={j} list={l} />)}</li>)
  return list.ordered ? <ol className="md-list" start={list.start !== 1 ? list.start : undefined}>{items}</ol> : <ul className="md-list">{items}</ul>
}

// Prose as its lines, tables, lists and headings (chatmd.js), each line ended as it was.
function Prose({ text }) {
  const blocks = chatBlocks(text)
  return blocks.map((b, i) => {
    if (b.type === 'table') return <Table key={i} rows={b.rows} />
    if (b.type === 'list') return <List key={i} list={b.list} />
    return <Fragment key={i}>{b.heading ? <strong className="md-h"><Inline text={b.text} /></strong> : <Inline text={b.text} />}{i < blocks.length - 1 ? '\n' : ''}</Fragment>
  })
}

// Each run of prose is in a span: Safari doesn't mark Find's matches (find.js) in text that sits
// straight in a box beside a code block.
function RichText({ text }) {
  const parts = text.split(/```[^\n]*\n?/)
  return parts.map((part, i) =>
    i % 2 === 1 ? <Fragment key={i}><pre className="code">{part.replace(/\n$/, '')}</pre>{whiteboards && isMermaid(part) && <MermaidBoard text={part} />}</Fragment> : <span key={i}><Prose text={part} /></span>,
  )
}

// A diagram in Mermaid, opened as a whiteboard of shapes to move and edit.
function MermaidBoard({ text }) {
  const pane = useContext(PaneCtx)
  const [busy, setBusy] = useState(false)
  return <button type="button" className="btn small wb-open-mermaid" disabled={busy} onClick={() => { setBusy(true); boardFromMermaid(text, t('Diagram from a chat'), pane).catch((e) => window.alert(e.message)).finally(() => setBusy(false)) }}><Icon name="shapes" size={12} /> {t('Open as a whiteboard')}</button>
}

// Under a reply in Bridge AI's own chat (server/chatagent.js): the model that gave it, and when
// Auto went past your smartest one first, which and why, in a line of its own; when Auto gave a
// short question to your flow's model for short work, so. One on this computer that took more memory
// than was free says so too, with one that's downloaded and takes less.
const tightSaid = (m) => (!m.tight ? '' : m.tight.smaller
  ? t('Little memory was free for it, so it may be slow. {model} is downloaded and takes less.', { model: m.tight.smaller })
  : t("Little memory was free for it, so it may be slow. Closing apps you don't need helps."))
function answeredBy(m) {
  const name = m.by.local ? t('{model}, on this computer', { model: m.by.name }) : m.by.name
  const i = m.instead
  if (!i) return m.short ? t('{model}, for a short question', { model: name }) : name
  const why = i.kind === 'limit' ? (i.resets ? t("{model}'s limit is reached until {time}", { model: i.name, time: i.resets }) : t("{model}'s limit is reached", { model: i.name }))
    : i.kind === 'overload' ? t('{model} is too busy to answer now', { model: i.name })
    : i.kind === 'offline' ? t("{model} couldn't be reached", { model: i.name }) : t("{model} couldn't answer", { model: i.name })
  return t('Answered by {model}: {why}', { model: name, why })
}
function AnsweredBy({ m }) {
  return (
    <div className={`msg-by ${m.instead ? 'instead' : ''}`} data-model={m.by.name}>
      <Icon name={m.instead ? 'repeat' : m.by.local ? 'laptop' : 'sparkle'} size={11} />
      <span>{answeredBy(m)}{m.tight && `. ${tightSaid(m)}`}</span>
    </div>
  )
}

function groupMessages(messages) {
  const out = []
  for (const m of messages) {
    const last = out.at(-1)
    if (m.role === 'tool' && last?.role === 'tools') last.items.push(m)
    else if (m.role === 'tool') out.push({ role: 'tools', items: [m], ts: m.ts })
    else out.push(m)
  }
  return out
}

// A run of steps between its words, said plainly ("Searched · Read a file · Ran 2 commands", or the
// one step's own line), opening to each step; a plan it wrote shows as its list (src/steps.js).
function ToolGroup({ items, plans }) {
  const [open, setOpen] = useState(false)
  const lastPlan = items.findLastIndex((m) => plans.has(m))
  const one = items.length === 1 && lastPlan < 0
  const kind = stepKind(items[0])
  return (
    <div className="tool-group">
      <button className="tool-summary" onClick={() => setOpen(!open)} aria-expanded={open}>
        <Icon name={items.length === 1 ? STEP_ICON[kind] : 'tool'} size={12} />
        <span className={one && kind === 'run' ? 'step-cmd' : undefined}>{one ? stepText(items[0], t) : stepsLine(items, t)}</span>
        {!one && <Icon name="chevron" size={11} className={open ? 'rot90' : ''} />}
      </button>
      {open && !one && (
        <ul className="tool-list">{items.map((m, i) => {
          const k = stepKind(m)
          return (
            <Fragment key={i}>
              <li>
                <Icon name={STEP_ICON[k]} size={11} />
                {plans.has(m) ? <span>{t('Updated its plan')} · {planCount(plans.get(m), t)}</span> : <span className={k === 'run' ? 'step-cmd' : undefined}>{stepText(m, t)}</span>}
              </li>
              {i === lastPlan && <li className="tl-plan"><PlanList plan={plans.get(m)} /></li>}
            </Fragment>
          )
        })}</ul>
      )}
    </div>
  )
}

// An agent's plan (TodoWrite, update_plan, write_todos): each step, done, under way or to come.
function PlanList({ plan }) {
  return (
    <ol className="plan-list">
      {plan.map((p, i) => (
        <li key={i} className={`pl-${p.status}`}>
          <span className="pl-mark" aria-label={p.status === 'done' ? t('Done') : p.status === 'active' ? t('Under way') : t('To do')}>{p.status === 'done' ? <Icon name="check" size={10} /> : null}</span>
          <span>{p.text}</span>
        </li>
      ))}
    </ol>
  )
}

// While it works on a plan: the plan, as it stands, above what it's doing now.
function LivePlan({ plan }) {
  return (
    <div className="chat-plan" role="status" aria-label={t('Its plan')}>
      <div className="cp-head"><Icon name="list" size={12} /><b>{t('Plan')}</b><span>{planCount(plan, t)}</span></div>
      <PlanList plan={plan} />
    </div>
  )
}

// "[Request interrupted by user]" isn't a new message from you: what follows carries on the same
// reply, as does one it took in between two steps (mid). Claude Code logs it as yours when its turn
// is stopped (Stop, Esc, or Esc at a permission prompt: "... for tool use"), so Chat shows it as
// what it is, a line saying it stopped, not a message you sent.
const INTERRUPTED = /^\[Request interrupted by user[^\]]*\]\s*$/
const stoppedMark = (m) => m.role === 'user' && INTERRUPTED.test(m.text || '')
const opensReply = (m) => m.role === 'user' && !m.mid && !/^\[Request interrupted/.test(m.text || '')

// The replies that changed files, by the index of each one's last part: the index of your message
// that started it (-1 when that's further back than Chat has loaded) and its edit steps.
function replyEdits(messages) {
  const out = new Map()
  let from = -1, last = -1, items = []
  const close = () => { if (items.length) out.set(last, { from, items }) }
  messages.forEach((m, i) => {
    if (opensReply(m)) { close(); from = i; items = []; return }
    last = i
    if (m.role === 'tools') items.push(...m.items.filter((t) => t.changes?.length))
  })
  close()
  return out
}

// How long each reply that took steps worked, from your message to its last part, said by its
// last words ("Worked for 2m 10s"): by that message's index. Not the one still under way (working).
function replyTook(messages, working) {
  const out = new Map()
  let from = null, words = -1, steps = false, end = null
  const close = () => { const d = from && end && steps && words >= 0 && took(from, end, t); if (d && Date.parse(end) - Date.parse(from) >= 10000) out.set(words, d) }
  messages.forEach((m, i) => {
    if (opensReply(m)) { close(); from = m.ts; words = -1; steps = false; end = null; return }
    if (m.role === 'tools') { steps = true; end = m.items.at(-1)?.ts || end }
    else if (m.role === 'assistant' && !m.terminal) { words = i; end = m.ts || end }
  })
  if (!working) close()
  return out
}

// What a reply changed: "Changed 3 files" under it, opening to each file with that reply's own
// diff. It comes from the agent's edits in its transcript, so other work in the folder doesn't mix in.
function ReplyChanges({ items, paneId, cwd, onUndo, onReview }) {
  const openPath = useContext(PathCtx)
  const [open, setOpen] = useState(false)
  const [got, setGot] = useState(null) // { files } or { error }
  const [undoing, setUndoing] = useState(false)
  const calls = items.map((t) => t.call).join(',')
  useEffect(() => {
    if (!open) return
    let live = true
    api(`/agents/${encodeURIComponent(paneId)}/transcript/diffs?calls=${encodeURIComponent(calls)}`).then((r) => live && setGot(r), (e) => live && setGot({ error: e.message }))
    return () => { live = false }
  }, [open, calls, paneId])
  const files = new Map()
  for (const c of items.flatMap((t) => t.changes)) {
    const f = files.get(c.path) || files.set(c.path, { path: c.path, add: 0, del: 0 }).get(c.path)
    f.add += c.add
    f.del += c.del
  }
  const all = [...files.values()]
  const sum = (k) => all.reduce((n, f) => n + f[k], 0)
  const rel = (p) => (p.startsWith(`${cwd}/`) ? p.slice(cwd.length + 1) : p)
  return (
    <div className="reply-changes">
      <div className="rc-bar">
        <button className="tool-summary" onClick={() => setOpen(!open)} aria-expanded={open}>
          <Icon name="file" size={12} />
          <span>{all.length === 1 ? t('Changed {name}', { name: rel(all[0].path).split('/').pop() }) : t('Changed {n} files', { n: all.length })}</span>
          <span className="chg-n"><span className="plus">+{sum('add')}</span><span className="minus">−{sum('del')}</span></span>
          <Icon name="chevron" size={11} className={open ? 'rot90' : ''} />
        </button>
        {onUndo && <button className="msg-edit-btn rc-undo" disabled={undoing} onClick={async () => { setUndoing(true); try { await onUndo() } finally { setUndoing(false) } }}
          title={t('Put the files and the chat back to just before the message that started this reply')}><Icon name="undo" size={11} /> {undoing ? t('Undoing…') : t('Undo this reply')}</button>}
        {onReview && <button className="msg-edit-btn rc-review" onClick={onReview} title={t('Everything changed in the folder, to look through, undo a file, commit or push')}><Icon name="branch" size={11} /> {t('Review in Changes')}</button>}
      </div>
      {open && (
        <div className="rc-files">
          {all.map((f) => {
            const d = got?.files?.find((x) => x.path === f.path)
            return (
              <div key={f.path} className="rc-file">
                <div className="rc-head">
                  <button className="path-link" onClick={() => openPath?.(f.path)} title={t('Open in Files')}><code>{rel(f.path)}</code></button>
                  <span className="chg-n"><span className="plus">+{f.add}</span><span className="minus">−{f.del}</span></span>
                </div>
                {d ? (
                  <div className="rc-diff">
                    <pre className="diff-view">
                      {d.lines.map((l, i) => <div key={i} className={`dl ${l.startsWith('@@') ? 'hunk' : l[0] === '+' ? 'plus' : l[0] === '-' ? 'minus' : ''}`}>{l === '@@' ? '⋯' : l || ' '}</div>)}
                      {d.cut > 0 && <div className="dl meta">{t('{n} more lines not shown; open the file to see it all', { n: d.cut })}</div>}
                    </pre>
                  </div>
                ) : <div className="rc-note muted small">{got?.error || (got ? t('No diff found for this file') : t('Loading…'))}</div>}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Claude Code rewrites attached image paths as "[Image #N]", so compare messages without
// attachment markers when matching a "sending…" bubble to the message the agent received.
// Paths on an "Attached:" line become chips; any other words there are just text.
const isPath = (w) => /^(~|\/|\.{1,2}\/)/.test(w) || /\/[^/\s]+\.\w{1,5}$/.test(w)
const splitAttached = (text) => {
  const files = []
  const body = String(text || '').replace(/(^|\n)[ \t]*Attached:[ \t]*([^\n]*)/g, (_, pre, list) => {
    const words = list.trim().split(/\s+/).filter(Boolean)
    files.push(...words.filter(isPath))
    const rest = words.filter((w) => !isPath(w)).join(' ')
    return rest ? `${pre}${rest}` : pre
  })
  return { body, files }
}
// Claude turns an attached image path into "[Image #3]" and "[Image: source: /path]"; the image itself is shown separately.
const IMAGE_MARK = /\[Image (?:#\d+|: source: [^\]\n]+)\]\s*/g
// Claude Code wraps text you pasted in <pasted_content> tags: the text alone is shown (unpaste). What
// Chief of Staff was told with it (shared/chieftold.js) isn't yours to read.
const normMsg = (t) => splitAttached(withoutTold(unpaste(t)).replace(IMAGE_MARK, '').replace(/<\/?image\b[^>]*>/g, '')).body.replace(/\s+/g, ' ').trim()
// The agent's copy can differ from what was sent: Claude rewrites attachments, and text already
// in its input box could get merged in. Containment covers both.
const sameMsg = (a, b) => {
  const x = normMsg(a)
  const y = normMsg(b)
  if (!x || !y) return false
  return x === y || (y.length >= 40 && x.startsWith(y.slice(0, 80))) || (x.length >= 40 && y.startsWith(x.slice(0, 80))) || (y.length >= 12 && x.includes(y))
}

// A user message with its attachments shown as chips instead of raw markers and paths.
const IMG = /\.(png|jpe?g|gif|webp)$/i
const uploadUrl = (p) => `${BASE}/api/upload/raw?path=${encodeURIComponent(p)}`
// Said to the Chief of Staff with Talk (voice/talk.js, server/talk.js): your words, marked as said,
// without what Bridge AI copied for it to answer from (its pane ids among it); and a report to be
// said aloud without its mark.
const SAID = /^\(Said out loud\) ([\s\S]*?)(?:\n\nWhat Bridge AI shows now, copied by Bridge AI[\s\S]*)?$/
const REPORTED = /^\(Spoken report\) /
// Your message, with what you attached still there to look at: images as thumbnails that open
// full size (pasted into the agent, read back from its transcript; or attached here), other
// files as chips that open them.
function UserText({ text, images = [], paneId }) {
  const [view, setView] = useState(null) // index into pics
  // (Its paste tags off first: they'd come before its mark, and after what Chief of Staff was told, from
  // another computer on an earlier version.)
  const own = withoutTold(unpaste(text))
  const said = SAID.exec(own)
  const split = splitAttached((said ? said[1] : own.replace(REPORTED, '')).replace(IMAGE_MARK, ''))
  const body = split.body.trim()
  const pics = [
    ...images.map((im) => ({ src: `${BASE}/api/agents/${encodeURIComponent(paneId)}/image?uuid=${encodeURIComponent(im.uuid)}&i=${im.i}`, name: t('Pasted image') })),
    ...split.files.filter((f) => IMG.test(f)).map((f) => ({ src: uploadUrl(f), name: f.split('/').pop() })),
  ].map((p, k, all) => ({ ...p, name: all.length > 1 ? t('Image {n} · {name}', { n: k + 1, name: p.name }) : p.name }))
  // "[Image #2]" with no image we can show (sent before Bridge AI kept them): a plain chip.
  const lost = images.length ? [] : [...String(text).matchAll(/\[Image #(\d+)\]/g)].map((m) => t('Image {n}', { n: m[1] }))
  const others = split.files.filter((f) => !IMG.test(f))
  return (
    <>
      {said && <span className="msg-said"><Icon name="mic" size={11} /> {t('Said out loud')}</span>}
      {body && <RichText text={body} />}
      {pics.length > 0 && (
        <div className="msg-pics">
          {pics.map((p, i) => <button key={i} className="msg-pic" onClick={() => setView(i)} title={t('{name} (click to view)', { name: p.name })}><img src={p.src} alt={p.name} loading="lazy" />{pics.length > 1 && <span className="pic-num">{i + 1}</span>}</button>)}
        </div>
      )}
      {(others.length > 0 || lost.length > 0) && (
        <div className="msg-attach">
          {others.map((f) => <a key={f} className="msg-chip" href={uploadUrl(f)} target="_blank" rel="noreferrer" title={f}><Icon name="file" size={11} /> {f.split('/').pop()}</a>)}
          {lost.map((c) => <span key={c} className="msg-chip"><Icon name="image" size={11} /> {c}</span>)}
        </div>
      )}
      {view != null && <Lightbox pics={pics} at={view} onAt={setView} onClose={() => setView(null)} />}
    </>
  )
}

// While an agent works, what it's doing right now, read from its status line ("Reading files…",
// "Running tests (32s)"), so you see progress between messages instead of a bare spinner.
// eslint-disable-next-line no-control-regex
const plainText = (s) => String(s || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r/g, '')
// (Antigravity CLI's "esc to cancel" is a line of its own, under what it's doing: "Thinking... 12s".)
function activityFrom(ansi) {
  const lines = plainText(ansi).split('\n').map((l) => l.trim()).filter(Boolean).slice(-16)
  const at = lines.findLastIndex((l) => /esc to (interrupt|cancel)|ctrl\+c to (interrupt|cancel)/i.test(l) || /^[✻✳✶✢✽·*]\s+[A-Z][\w'-]*…/.test(l))
  if (at < 0) return null
  const status = /^(esc|ctrl\+c) to (interrupt|cancel)$/i.test(lines[at]) && /(…|\.\.\.)\s*\(?\d+s\)?$/.test(lines[at - 1] || '') ? lines[at - 1] : lines[at]
  return status
    .replace(/^[^\p{L}\p{N}]+/u, '') // spinner glyphs
    .replace(/\s*[·•(]?\s*(esc|ctrl\+c) to (interrupt|cancel)\)?/i, '')
    .replace(/[(·•\s]+$/, '')
    .replace(/\(\s*\)$/, '')
    .replace(/\(([^()]*)$/, '($1)') // Codex: "Working (4s • esc to interrupt)"
    .trim()
}
function LiveActivity({ paneId, local = null }) {
  const { data } = usePoll(`/agents/${encodeURIComponent(paneId)}/screen?lines=24`, 700)
  // (On a model of this computer's: loading it, or how far it is with reading, which its terminal can't say.)
  const text = localDoing(local) || activityFrom(data?.ansi)
  return (
    <div className="live-activity" aria-live="polite" aria-label={t('Agent is working')}>
      <span className="typing"><span /><span /><span /></span>
      {text && <span className="live-text">{text}</span>}
    </div>
  )
}

// A message waiting for the agent to be free, in the order they'll go: change it or take it back
// until it goes. Changing it holds the agent's messages until you're done (two minutes at most).
function QueuedMsg({ q, agent, actions, next = false, behind = false }) {
  const [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false)
  const ready = !!q.id && !q.sending && !q.local
  // Opened to change: all of it in view, Save and Cancel too.
  const ref = useRef(null)
  const editing = draft != null
  useEffect(() => { if (editing) ref.current?.scrollIntoView({ block: 'nearest' }) }, [editing])
  const start = () => { setDraft(q.text); actions.hold(q.id, true) }
  const stop = () => { setDraft(null); actions.hold(q.id, false) }
  const save = async () => {
    const text = draft.trim()
    if (!text || text === q.text) return stop()
    setBusy(true)
    if (await actions.edit(q.id, text)) setDraft(null)
    setBusy(false)
  }
  // Enter as in the message box (src/enter.js), saving the change: from the end of it, or ⌘Enter. A
  // phone's keyboard on the screen makes a new line, as before, and Save saves.
  const enter = useEnter(draft, () => { if (!busy) save() }, { onScreen: 'newline' })
  // Send Anyway, on the next to go: held for a question that has no card here to answer it on. The
  // server says whether it's offered (never to a browser tab), and asks who it is again when it's pressed.
  const stuck = next && ready && !q.failed && !q.pick && !editing && !isWorking(agent) && (waitsOnYou(agent) || !!q.why)
  const { data: anyway } = usePoll(`/agents/${encodeURIComponent(agent.paneId)}/queue/anyway`, 2000, { enabled: stuck })
  // (What its screen shows, as the card under the chat has it: it goes only while that's still there.)
  const { data: on } = usePoll(`/agents/${encodeURIComponent(agent.paneId)}/screen?lines=60&ask=1`, 900, { enabled: stuck && !!anyway?.offer })
  const name = agent.chief ? t('Chief of Staff') : agent.kindLabel || agent.kind
  const sendAnyway = async () => { setBusy(true); await actions.anyway(q, onCard.get(agent.paneId) ?? on?.ansi ?? ''); setBusy(false) }
  return (
    <div ref={ref} className={`msg user queued ${editing ? 'editing' : ''}`}>
      <div className="msg-text">
        {editing
          ? <textarea className="queued-edit" value={draft} autoFocus rows={Math.min(8, Math.max(2, draft.split('\n').length))} onChange={(e) => { setDraft(e.target.value); enter.box.onSelect(e) }} aria-label={t('Change this message')}
            {...enter.box} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); stop() } else enter.onKeyDown(e) }} />
          : q.pick
            // A model menu's change, held with your messages (server/models.js): what it will type.
            ? <span className="queued-pick"><Icon name="gauge" size={12} /> {t('Model change: {command}', { command: q.text })}</span>
            : <UserText text={q.text} paneId={agent.paneId} />}
      </div>
      <div className="msg-time">
        <Icon name="clock" size={11} />
        {/* failed: typed in, but the agent didn't take it (server/queue.js); it waits for you. */}
        {q.failed ? <span className="queued-failed" role="alert">{q.failed}</span> : q.sending ? t('Sending…') : q.waiting ? t('Waiting for the connection to your computer…') : q.quiet ? t('No answer from your computer yet. It\'s kept here until there is one.') : agent.signIn?.out && !q.now ? t('Waiting for you to sign in to {name}', { name: agent.signIn.label }) : waitsOnYou(agent) ? t('Waits for your answer to {name}, then it\'s sent', { name }) : behind ? t('Waits for the message in {name}\'s box', { name }) : q.why === MAY_ASK && !isWorking(agent) ? t('Held: {name} may be asking you something. Look in the Terminal tab.', { name }) : q.why && !isWorking(agent) ? t('Held: {reason}', { reason: heldWhy(q.why) }) : agent.chief ? t('Queued, sends when Chief of Staff is free') : t('Queued, sends when the agent is free')}
        {editing
          // The hint before Save, so going from the box to Save moves neither button.
          ? <><EnterHint show={enter.mid} save /><button className="link" disabled={busy} onClick={save}>{t('Save')}</button><button className="link" disabled={busy} onClick={stop}>{t('Cancel')}</button></>
          : ready && <>{q.failed && <button className="link" onClick={() => actions.edit(q.id, q.text)}>{t('Send again')}</button>}{!q.failed && !q.now && agent.signIn?.out && <button className="link" onClick={() => actions.now(q.id)}>{t('Send now')}</button>}{!q.pick && <button className="link" onClick={start}>{t('Edit')}</button>}<button className="link" onClick={() => actions.remove(q.id)}>{t('Remove')}</button>{stuck && anyway?.offer && <><button className="link" disabled={busy} onClick={sendAnyway}>{t('Send Anyway')}</button><small className="queued-anyway">{t('What\'s typed could answer a question on {name}\'s screen.', { name })}</small></>}</>}
      </div>
    </div>
  )
}

// Held because its agent waits on an answer from you (server/promptsafe.js), as a message, or as its
// state in the agents' list says it (Codex's own question takes a message: asks.js).
const FOR_ANSWER = /^a question (?:is waiting|came up) for your answer$/
// Held because its screen is a choice between a yes and a no, in a shape Bridge AI doesn't know.
const MAY_ASK = 'it may be asking you something'
// (takes: it says so with nothing to answer, its box free, and takes a message.)
const waitsOnYou = (a) => !a.takes && (a.asking ? a.asking.status : a.status) === 'blocked'

// going: this agent's messages on their way from here or just answered (sendbox.js); queued: what
// your computer holds for it; delivered: what it sent it lately, until the chat shows each.
// A long conversation comes as its latest messages first (TAIL), and the rest a page at a time as
// it's scrolled up to (nearTop): on a phone's slow link, all of it came before the end showed.
const TAIL = 60
// A reply that ends asking only whether to carry on with its own work ("Shall I continue with the
// next part?", "say keep going"): not a permission, so no card, but Continue a tap away (agents.js
// caps.carryOn). Not one that asks to go ahead with something ("proceed with dropping the table",
// "force-push to main"), nor one that names something risky near it: that's answered in words.
// Never sent by itself.
const CARRY_ON = /^(?:(?:shall|should|can|may) i |do you want me to |want me to )?(?:continue|keep going|carry on|go on)(?: with (?:the )?(?:next|remaining|rest of the) (?:part|step|phase|batch|one|file|item)s?)?\s*\?$|\bsay ["“']?(?:keep going|continue)\b/i
const RISKY = /\b(?:delet|drop|remov|rm\b|reset|force|push|deploy|production|prod\b|wipe|truncat|overwrit|migrat|publish|releas|merg|kill|uninstall|destroy|revert|secret|password|credential)/i
const asksToGoOn = (m) => {
  if (m?.role !== 'assistant' || m.terminal) return false
  const last = String(m.text || '').trim().split('\n').filter((l) => l.trim()).slice(-2)
  return CARRY_ON.test(String(last.at(-1) || '').trim()) && !RISKY.test(last.join('\n'))
}

// A message as itself from one look to the next: its id, or (Codex's have none) when and what.
const keyOf = (m) => m.id || `${m.ts}|${m.role}|${m.tool || ''}|${String(m.text || m.hint || '').slice(0, 80)}`
const NONE_OLDER = { messages: [], more: undefined, busy: false, error: null, gap: false }
// Typed into the agent and answered (not held for it): in its hands, whether or not its chat has it.
const typedIn = (x) => !!x.answer && x.way !== 'queue' && !x.answer.queued
// On its way to be held for the agent, or held.
const toBeHeld = (x) => (x.way !== 'prompt' || !!x.answer?.queued) && !typedIn(x)

function Chat({ agent, going = [], queued = [], delivered = [], outbox = [], queuedActions, onEdit, onUndo, onReview, editingText, onOpenTerminal, accounts, onLimit, onContinue, onCarryOn }) {
  const { data, error } = useLive(`/agents/${encodeURIComponent(agent.paneId)}/transcript`, 2000, { tail: TAIL })
  const routinesOn = useFeature('routines') // Make a routine of a message you sent (Scheduled Routines)
  const onOpenFile = useContext(PathCtx) // a picture under a reply, opened in Files
  // Stopped at its limit, for the account menu (its other accounts can pick it up now).
  const stopped = !!data?.limit
  useEffect(() => { onLimit?.(stopped); return () => onLimit?.(false) }, [stopped]) // eslint-disable-line react-hooks/exhaustive-deps
  const scrollRef = useRef(null)
  const stick = useRef(true)
  const place = useRef({ top: 0, left: 0, tall: 0 }) // where it was last scrolled to, what was left under it, and how tall it was
  // Scrolled up from its end: the button back to it (Newest, below), and the last message there was then.
  const [left, setLeft] = useState(null)
  // At its end, Chat follows what comes. Up from it on purpose, however little, it stays where you
  // are (a small scroll up was taken for its end, and the next reply pulled it back down) until you go
  // back: on the way down, close to it is there. Only by your scrolling: a chat that got shorter (what's
  // under it opening, its working line gone) is moved up by the browser, which leaves it following, or
  // not, as it was.
  const follow = (el) => {
    if (!el.clientHeight) return // (not on screen: nothing scrolled)
    const was = place.current
    const under = el.scrollHeight - el.scrollTop - el.clientHeight
    const tall = el.scrollHeight - el.clientHeight
    const down = el.scrollTop > was.top
    if (under <= 1 ? down || tall === was.tall : down && under < 60 && under < was.left) stick.current = true
    else if (el.scrollTop < was.top && tall === was.tall) stick.current = false
    place.current = { top: el.scrollTop, left: under, tall }
    setLeft((x) => (stick.current ? null : x || { at: newest.current }))
  }
  const newest = useRef(null)
  const toEnd = (el) => { el.scrollTop = el.scrollHeight; place.current = { top: el.scrollTop, left: 0, tall: el.scrollHeight - el.clientHeight } }
  const toNewest = () => { const el = scrollRef.current; if (!el) return; stick.current = true; toEnd(el); setLeft(null) }
  // Older messages, loaded on request: Chat starts with the end of the agent's log, which after
  // long work and a few /compacts holds only the latest part of the conversation.
  const [older, setOlder] = useState(NONE_OLDER)
  const conv = data?.conv || null
  const nowOn = useRef('')
  nowOn.current = `${agent.paneId}|${conv}`
  const page = (at, want) => api(`/agents/${encodeURIComponent(agent.paneId)}/transcript/earlier?before=${at.before}${at.after ? `&after=${encodeURIComponent(at.after)}` : ''}${conv ? `&conv=${encodeURIComponent(conv)}` : ''}${want ? `&want=${want}` : ''}`)
  const more = older.more === undefined ? data?.more : older.more
  const anchor = useRef(null) // the scroll height and place before older messages went in above
  // want: how many messages to read (Find reads bigger pages); the error, if it couldn't.
  const loading = useRef(null) // the page of older ones being read
  const solid = useRef(null) // the messages above the gap being filled (fill)
  const loadEarlier = async ({ want } = {}) => {
    // (Asked of the page as it is, not as last drawn: a scroll and a draw can both ask for the same one.)
    if (!more || older.busy || loading.current || solid.current) return
    const mine = loading.current = {}
    setOlder((o) => ({ ...o, busy: true, error: null }))
    const on = nowOn.current
    try {
      const r = await page(more, want)
      if (loading.current !== mine || nowOn.current !== on) return
      loading.current = null
      if (r.moved) { setOlder((o) => ({ ...o, busy: false })); return }
      anchor.current = scrollRef.current ? { height: scrollRef.current.scrollHeight, top: scrollRef.current.scrollTop } : null
      setOlder((o) => { const had = new Set(o.messages.map(keyOf)); return { ...o, messages: [...r.messages.filter((m) => !had.has(keyOf(m))), ...o.messages], more: r.more, busy: false, error: null } })
    } catch (e) { if (loading.current !== mine || nowOn.current !== on) return; loading.current = null; setOlder((o) => ({ ...o, busy: false, error: e.message })); return e.message }
  }
  // The live end moves on under the older messages: it starts again at the last few once the page has
  // been away (its connection dropped, Bridge AI restarted), and a long log is read only so far back.
  // What it no longer has goes above with the rest; what came meanwhile and isn't in either is asked
  // for, a page at a time, with a line saying so in its place. Another conversation (conv: /clear, a
  // new one in the same terminal) starts with nothing above it.
  const was = useRef(null) // { on, list, more }: the live end as last seen
  const fill = async (known, from) => {
    const on = nowOn.current
    const mine = solid.current = { known } // (its own, so one begun later, further on, takes over from it)
    const over = () => nowOn.current !== on || solid.current !== mine
    const place = new Map(known.map((m, i) => [keyOf(m), i]))
    let got = []
    let at = from
    let whole = false
    let wait = 1000
    for (let i = 0; i < 15 && at;) {
      // (Not answered, or not yet for this conversation: the connection has only just come back, or
      // Bridge AI has only just started. Asked again, with what's above still there: it was let go of,
      // and Chat was back at its last few.)
      const r = await page(at, 200).catch(() => null)
      if (over()) return
      if (!r || r.moved) { await new Promise((done) => setTimeout(done, wait)); if (over()) return; wait = Math.min(wait * 2, 15000); continue }
      wait = 1000
      i++
      const k = r.messages.findLastIndex((m) => place.has(keyOf(m)))
      if (k >= 0) { got = [...known.slice(0, place.get(keyOf(r.messages[k])) + 1), ...r.messages.slice(k + 1), ...got]; whole = true; break }
      got = [...r.messages, ...got]
      at = r.more
    }
    solid.current = null
    // (Not joined up: only what follows on is kept, and Show earlier messages goes on from there.)
    setOlder((o) => ({ ...o, messages: got, more: whole ? o.more : at || null, gap: false }))
  }
  useEffect(() => () => { solid.current = null }, []) // (closed: nothing more is asked for)
  useLayoutEffect(() => {
    if (!data) return
    const prev = was.current
    const list = data.messages || []
    was.current = { on: nowOn.current, list, more: data.more || null }
    if (!prev || prev.on !== nowOn.current) {
      solid.current = null
      loading.current = null
      anchor.current = null
      if (prev) { stick.current = true; place.current = { top: 0, left: 0, tall: 0 }; setLeft(null) }
      setOlder((o) => (o === NONE_OLDER ? o : NONE_OLDER))
      return
    }
    if (!list.length || !prev.list.length) return
    const first = keyOf(list[0])
    const i = prev.list.findIndex((m) => keyOf(m) === first)
    if (i === 0) return
    // (Gone back to before it, by an edit or an undo: what's above ends there.)
    const j = older.messages.findIndex((m) => keyOf(m) === first)
    if (i < 0 && j >= 0) { solid.current = null; setOlder((o) => ({ ...o, messages: o.messages.slice(0, j), gap: false })); return }
    // (At its end with nothing older loaded: what's above is asked for as it's scrolled to.)
    if (older.more === undefined && stick.current) return
    const above = older.more === undefined ? prev.more : older.more
    if (solid.current) { fill(solid.current.known, data.more); return }
    if (i > 0) { setOlder((o) => ({ ...o, messages: [...o.messages, ...prev.list.slice(0, i)], more: above })); return }
    const known = [...older.messages, ...prev.list]
    loading.current = null // (a page on its way goes above what's there now)
    if (!data.more) { setOlder(NONE_OLDER); return }
    setOlder((o) => ({ ...o, messages: known, more: above, busy: false, gap: true }))
    fill(known, data.more)
  }, [data, agent.paneId]) // eslint-disable-line react-hooks/exhaustive-deps
  // What's above, once you've scrolled up near it: the earlier messages, a page at a time, as Show
  // earlier messages does (and again while it's still near once they're in). Not while Find is on a
  // match, which reads them in itself as it needs them.
  const nearTop = () => {
    const el = scrollRef.current
    if (el && el.scrollTop < 400 && !stick.current && !finder.current?.holding() && more && !older.busy && !older.error) loadEarlier()
  }
  useEffect(nearTop, [more, older.busy, older.messages.length, data]) // eslint-disable-line react-hooks/exhaustive-deps
  // Find (⌘F) looks through the whole conversation: what's shown, and the earlier messages, read
  // in a page at a time while there's something to find.
  const history = useRef(null)
  history.current = { more: !!more, busy: older.busy, load: () => loadEarlier({ want: 200 }) }
  const finder = useRef(null)
  if (!finder.current) finder.current = pageFinder({ root: () => scrollRef.current?.querySelector('.chat-col'), scroller: () => scrollRef.current, history: () => history.current })
  const recent = data?.messages || []
  newest.current = recent.length ? keyOf(recent.at(-1)) : null
  const recentKeys = new Set(recent.map(keyOf))
  // (Not another conversation's, in the moment before they're let go of.)
  const above = was.current && was.current.on !== nowOn.current ? [] : older.messages
  const all = [...above.filter((m) => !recentKeys.has(keyOf(m))), ...(older.gap && above.length ? [{ role: 'event', id: 'gap', status: '', text: t('Loading the messages in between…') }] : []), ...recent]
  const messages = groupMessages(all)
  // Edit goes back through the agent's own rewind, which reaches only since its last /compact.
  const editFrom = messages.findLastIndex((m) => m.summary != null) + 1
  // Undo this reply uses the same rewind, so the same limit, and only while the agent is idle.
  const replies = replyEdits(messages)
  const worked = replyTook(messages, isWorking(agent))
  // The plan it's working to (its latest, since your last message), while it works and some is left.
  const plans = plansIn(all)
  const sinceAsk = all.slice(all.findLastIndex(opensReply) + 1)
  const plan = plans.get(sinceAsk.findLast((m) => plans.has(m)))
  const livePlan = isWorking(agent) && plan?.some((p) => p.status !== 'done') ? plan : null
  const canUndo = !!onUndo && agent.status !== 'working' && agent.status !== 'blocked'

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    // Set, not added to: Chrome keeps the place itself when you're not at the top (scroll anchoring).
    if (anchor.current != null) { el.scrollTop = anchor.current.top + el.scrollHeight - anchor.current.height; anchor.current = null; return }
    // Not while Find is on a match: new messages come in below it, and it stays where it is.
    if (stick.current && !finder.current.holding()) toEnd(el)
  }, [data, going, queued.length, delivered.length, outbox.length, older.messages.length])
  // And when the chat itself changes size (what the agent has running opening under it, a card
  // growing its buttons), as it's drawn: else its end waits out of sight for the next message,
  // then jumps up, under the pointer about to press it. While Find is on a match, the match stays
  // in view instead, when the chat gets shorter under it.
  const sized = useRef(null)
  useEffect(() => {
    const el = scrollRef.current
    if (el === sized.current?.el) return
    sized.current?.ro.disconnect()
    sized.current = null
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((seen) => {
      if (finder.current.holding()) { if (seen.some((x) => x.target === el)) finder.current.keep() } else if (stick.current && anchor.current == null) toEnd(el)
    })
    ro.observe(el)
    for (const c of el.children) ro.observe(c)
    sized.current = { el, ro }
  })
  useEffect(() => () => sized.current?.ro.disconnect(), [])

  // In the chat since it went in (`at`, by your computer's clock, as the chat's times are): a message
  // the same as an earlier one ("yes") doesn't count as there before it is.
  // (Several it took in at once are one message in its chat, a line each.)
  // (Only attachments: each agent writes those its own way, so the next one without words is it.)
  const inChat = (text, at) => recent.some((m) => m.role === 'user' && ((!normMsg(text) && !!at && !normMsg(m.text)) || sameMsg(m.text, text) || String(m.text || '').split('\n').some((l) => normMsg(l) && normMsg(l) === normMsg(text))) && (!at || !m.ts || Date.parse(m.ts) >= Date.parse(at) - 3000))
  // Typed in now (or on the way to be): until the chat has it.
  // One sent before this conversation began (since) isn't on its way to it, nor is what began it.
  const since = data?.since ? Date.parse(data.since) : 0
  const past = (text, at) => startsNew(agent.kind, text) || (!!since && !!at && Date.parse(at) < since)
  const oldest = data?.more ? Date.parse(recent[0]?.ts || '') || 0 : 0
  const over = (x) => typedIn(x) && (inChat(x.text, x.answer.at) || past(x.text, x.answer.at) || Date.parse(x.answer.at) < oldest)
  const shownPending = going.filter((x) => !toBeHeld(x) && !over(x))
  const overIds = data ? going.filter(over).map((x) => x.cid).join(' ') : ''
  useEffect(() => { if (overIds) arrived(new Set(overIds.split(' '))) }, [overIds])
  // Held by your computer, and the ones on their way to be.
  const known = new Set([...queued, ...delivered].flatMap((q) => [q.id, q.cid]).filter(Boolean))
  const toHold = going.filter((x) => toBeHeld(x) && !known.has(x.cid) && !known.has(x.answer?.id))
  // (One behind another your computer hasn't answered for yet waits for that too.)
  const stuckAt = toHold.find((x) => !x.answer && (x.waiting || x.quiet))
  // (One left in its box is said above the message box: AgentConsole.)
  const inBox = queued.some((q) => q.handed)
  const held = [...queued.filter((q) => !q.handed), ...toHold.map((x) => ({ id: x.cid, cid: x.cid, text: x.text, local: true, ...(x.answer ? {} : { waiting: stuckAt?.waiting, quiet: stuckAt?.quiet }) }))]
  const sentNow = delivered.filter((d) => !past(d.text, d.at) && !inChat(d.text, d.at))
  // Sent from the phone while your computer was offline: once delivered and in the chat, the
  // message there says so instead.
  const outIn = (o) => o.kind === 'say' && o.state === 'delivered' && inChat(o.text)
  const fromOutbox = outbox.filter(outIn)
  const shownOutbox = outbox.filter((o) => !outIn(o))
  const fromPhone = (m) => m.role === 'user' && fromOutbox.some((o) => sameMsg(m.text, o.text))

  // No chat to show, or none yet (a new session): say so rather than leave the space blank.
  const nothing = data && (!data.supported || (!recent.length && !more && !isWorking(agent)))
  // A new agent still on its first-run screens (sign-in and so on): walk through them here.
  const firstRun = showsFirstRun(agent) && <FirstRunCard agent={agent} onOpenTerminal={onOpenTerminal} />
  // Made from its terminal (server/termchat.js): an agent whose own log Bridge AI can't read. Said at
  // the top, with the terminal a tap away; its replies are as the terminal showed them.
  const termMade = !!data?.terminal || (!agent.caps?.chat && !agent.chief && !agent.cloud)
  // (One with a log of its own, not found yet: Antigravity CLI's, until its first message.)
  const kindName = agent.kindLabel || agent.kind
  // (On a phone, only its first words, so it doesn't cover the chat.)
  // Its log not found a while after a message went in, or there but unreadable (server/index.js
  // chatOf): said plainly, with what its terminal showed instead and the terminal a tap away.
  const problem = data?.problem
  const fromScreen = !!recent.length && recent.every((m) => m.screen)
  const termLead = problem ? t('{name}\'s replies aren\'t showing here: open Terminal to see them.', { name: kindName })
    : agent.caps?.chat ? t('Replies show in the terminal until Bridge AI finds {name}\'s own log of this conversation.', { name: kindName }) : t('Replies show in the terminal.')
  const termWhy = problem
    ? `${problem.reason === 'unreadable' ? t('Bridge AI can\'t read the log this version of {name} writes{version}.', { name: kindName, version: problem.version ? ` (${problem.version})` : '' })
      : problem.reason === 'unsure' ? t('Another {name} in this folder was sent the same words at the same moment, so Bridge AI can\'t tell yet which conversation is this one\'s. The next message to either settles it.', { name: kindName })
      : problem.reason === 'stale' ? t('What you sent lately isn\'t in the log Bridge AI found for {name}, so it may be writing this conversation somewhere else.', { name: kindName })
      : t('Bridge AI hasn\'t found {name}\'s log of this conversation.', { name: kindName })} ${fromScreen ? t('Below is what its terminal shows last.') : t('This chat has your messages and what its terminal showed after each.')}`
    : agent.caps?.chat ? t('Until then this chat has your messages and what its terminal showed after each.') : t('{name} keeps its conversation where Bridge AI doesn\'t read it, so this chat has your messages and what its terminal showed after each.', { name: kindName })
  const termSays = `${termLead} ${termWhy}`
  // (Not while the page itself is out of touch, or the agent isn't back yet: said in their own words.)
  const behind = !!data?.behind && !error && !isAway(agent) && !agent.gone
  const termNote = termMade && (
    <div className={`chat-term-note${problem ? ' problem' : ''}`} role="note">
      <Icon name="terminal" size={13} />
      <span>{termLead} <span className="term-why">{termWhy}</span></span>
      <button type="button" className="btn small" onClick={onOpenTerminal}>{t('Open Terminal')}</button>
    </div>
  )
  if (nothing && !behind && !shownPending.length && !held.length && !sentNow.length && !shownOutbox.length) {
    if (agent.gone && !agent.cloud) return <div className="chat-empty"><GoneNote agent={agent} name={kindName} /></div>
    if (firstRun) return <div className="chat-empty firstrun-wrap">{firstRun}</div>
    if (agent.status === 'blocked') return null // its question card, below, says what's needed
    if (termMade) {
      return (
        <div className="chat-empty term-empty">
          <Icon name="terminal" size={28} />
          <p>{termSays}</p>
          <button type="button" className="btn" onClick={onOpenTerminal}><Icon name="terminal" size={13} /> {t('Open Terminal')}</button>
        </div>
      )
    }
    return (
      <div className="chat-empty">
        <Icon name={agent.chief ? 'helm' : 'chat'} size={28} />
        <p>{agent.chief ? t('Tell it what you need. It sends the work to the right agent, starts new ones when nothing fits, and tells you when they finish.')
          : !agent.sessionId && data && !data.supported ? t('No messages here yet. Once it has started a conversation, it shows up here; the terminal always has everything.') : t('No messages yet.')}</p>
      </div>
    )
  }

  return (
    <div className="chat" data-find="chat" ref={scrollRef} onScroll={(e) => {
      follow(e.currentTarget)
      nearTop()
    }}>
      {/* Find's bar, held at the top while the chat scrolls under it */}
      <div className="find-dock"><FindBar host={scrollRef} finder={finder.current} label={t('Find in this chat')} /></div>
      <div className="chat-col">
        {agent.gone && !agent.cloud ? <GoneNote agent={agent} name={kindName} /> : termNote}
        {!data && !error && <div className="skeleton-rows"><div /><div /><div /></div>}
        {error && <div className="error-text">{error}</div>}
        {more && (
          <div className="chat-earlier">
            <button className="ghost-btn" onClick={() => loadEarlier()} disabled={older.busy}><Icon name={older.busy ? 'refresh' : 'up'} size={12} className={older.busy ? 'spin' : ''} /> {older.busy ? t('Loading…') : t('Show earlier messages')}</button>
            {older.error && <span className="error-text small">{older.error}</span>}
          </div>
        )}
        {data && !more && older.messages.length > 0 && <div className="chat-earlier muted small">{t('Start of the conversation')}</div>}
        {messages.flatMap((m, i) => { const k = m.id || m.items?.[0]?.id || i; const r = replies.get(i); return [(
          m.role === 'tools'
            ? <ToolGroup key={k} items={m.items} plans={plans} />
            : stoppedMark(m)
            ? <div key={k} className="chat-event ev-stopped"><span className="ev-dot" /><span>{t('Stopped')}</span><time>{fmtTime(m.ts)}</time></div>
            : m.role === 'event'
            ? m.summary
              ? <details key={k} className="chat-summary"><summary className={`chat-event ev-${m.status}`}><span className="ev-dot" /><span>{m.text}</span><time>{fmtTime(m.ts)}</time><Icon name="chevron" size={10} className="sum-caret" /></summary><div className="chat-summary-body"><RichText text={m.summary} /></div></details>
              : <div key={k} className={`chat-event ev-${m.status}`}><span className="ev-dot" /><span>{m.text}</span><time>{fmtTime(m.ts)}</time></div>
            : (
              <div key={k} className={`msg ${m.role} ${editingText && m.role === 'user' && m.text === editingText ? 'editing' : ''} ${fromPhone(m) ? 'from-phone' : ''}`}>
                {/* Its last words, after steps: how long it worked on it, as Codex's app says. */}
                {worked.has(i) && <div className="msg-took"><Icon name="clock" size={11} /> {t('Worked for {time}', { time: worked.get(i) })}</div>}
                <div className="msg-text">{m.role === 'user' ? <UserText text={m.text} images={m.images} paneId={agent.paneId} /> : m.terminal ? <pre className="term-reply">{m.text}</pre> : <><RichText text={m.text} /><ReplyPictures text={m.text} pane={agent.paneId} onOpen={onOpenFile} /></>}</div>
                {m.role === 'assistant' && m.by && <AnsweredBy m={m} />}
                <div className="msg-time">
                  {fmtTime(m.ts)}
                  {m.terminal && m.role === 'assistant' && <span className="msg-from-term"><Icon name="terminal" size={11} /> {t('From its terminal')}</span>}
                  {fromPhone(m) && <span className="msg-sent"><Icon name="check" size={11} /> {t('Delivered from your phone')}</span>}
                  {m.role === 'user' && !m.mid && onEdit && i >= editFrom && <button className="msg-edit-btn" onClick={() => onEdit({ original: m.text, back: messages.slice(i).filter((x) => x.role === 'user' && !x.mid).length })}
                    aria-label={t('Edit this message')} title={t('Edit and resend: the agent goes back to this point')}><Icon name="edit" size={11} /> {t('Edit')}</button>}
                  {routinesOn && m.role === 'user' && !m.mid && m.text && !m.text.startsWith('<') && !agent.cloud && <button className="msg-edit-btn msg-routine-btn" onClick={() => makeRoutine(fromMessage(agent, withoutTold(m.text), m.ts))}
                    aria-label={t('Make this a routine')} title={t('Make this a routine: send it again on a schedule')}><Icon name="repeat" size={11} /> {t('Routine')}</button>}
                </div>
              </div>
            )),
          // Under a reply's last part: what it changed in files, and Undo (back through the agent's
          // rewind). Keyed by your message, so it stays open while the reply grows.
          r && <ReplyChanges key={`chg-${messages[r.from]?.id || r.from}`} items={r.items} paneId={agent.paneId} cwd={agent.cwd}
            onUndo={canUndo && r.from >= 0 && r.from >= editFrom ? () => onUndo({ id: messages[r.from].id, original: messages[r.from].text, back: messages.slice(r.from).filter(opensReply).length }) : null} onReview={onReview} />,
        ] })}
        {sentNow.map((d) => (
          <div key={d.id} className="msg user pending">
            <div className="msg-text"><UserText text={d.text} paneId={agent.paneId} /></div>
            <div className="msg-time"><Icon name="check" size={11} /> {t('Sent')}</div>
          </div>
        ))}
        {shownPending.map((p) => (
          <div key={p.cid} className="msg user pending">
            <div className="msg-text"><UserText text={p.text} paneId={agent.paneId} /></div>
            <div className="msg-time">{p.waiting ? t('Waiting for the connection to your computer…')
              : p.quiet && !p.answer ? t('No answer from your computer yet. It\'s kept here until there is one.')
              : typedIn(p) && behind ? t('Sent')
              : typedIn(p) && isWorking(agent) && (p.way === 'steer' || Date.now() - p.at > 10000) ? t('Sent. It shows here once the agent takes it in.')
              : typedIn(p) && Date.now() - p.at > 30000 ? <span className="warn-text">{t("Sent, but not in the agent's chat yet. Check the Terminal tab before you send it again.")}</span>
              : Date.now() - p.at > 30000 ? <span className="warn-text">{t("Not in the agent's chat yet. Check the Terminal tab; ↑ in the message box brings it back to resend.")}</span>
              : t('sending…')}</div>
          </div>
        ))}
        {shownOutbox.map((o) => (
          <div key={o.id} className={`msg user outbox s-${o.state}`}>
            <div className="msg-text">{o.kind === 'answer' ? t('Answer: {text}', { text: o.text }) : <UserText text={o.text} paneId={agent.paneId} />}</div>
            <div className="msg-time">
              <Icon name={o.state === 'waiting' ? 'clock' : o.state === 'delivered' ? 'check' : 'x'} size={11} /> {o.status}
              {o.state !== 'delivered' && relayOutbox && <button className="link" onClick={() => relayOutbox.dismiss(o.id)}>{o.state === 'waiting' ? t('Cancel') : t('Dismiss')}</button>}
            </div>
          </div>
        ))}
        {/* Its terminal has what this doesn't (server/chatlag.js): said where that would be. */}
        {behind && <BehindNote name={kindName} onOpenTerminal={onOpenTerminal} />}
        {/* Stopped at its limit: said so, though its screen may still show it working. */}
        {data?.limit && <LimitCard agent={agent} limit={data.limit} accounts={accounts} />}
        <SignInCard agent={agent} held={held.length + shownPending.length + sentNow.length} onContinue={onCarryOn} />
        {livePlan && !data?.limit && <LivePlan plan={livePlan} />}
        {isWorking(agent) && !data?.limit && <LiveActivity paneId={agent.paneId} local={agent.local} />}
        {/* Under its replies: the project memory this conversation used (Bridge AI's own chat keeps
            what it was given by its session). Nothing while there's none. */}
        {!isWorking(agent) && <UsedMemories pane={agent.paneId} thread={agent.kind === 'chat' && agent.sessionId ? agent.sessionId : null} />}
        {onContinue && !behind && !isWorking(agent) && agent.status !== 'blocked' && !data?.limit && !shownPending.length && !sentNow.length && !held.length && !agent.signIn && !agent.signInBack && asksToGoOn(recent.at(-1)) && (
          <div className="chat-carry"><button type="button" className="btn small" onClick={onContinue}><Icon name="play" size={11} /> {t('Continue')}</button></div>
        )}
        {firstRun}
        {held.map((q, i) => <QueuedMsg key={q.cid || q.id} q={q} agent={agent} actions={queuedActions} next={!inBox && i === held.findIndex((x) => !x.past)} behind={inBox && !q.past} />)}
      </div>
      {/* Scrolled up: back to the newest message, held at the foot of the chat. */}
      {left && (
        <div className="chat-newest">
          <button type="button" className={left.at !== newest.current ? 'news' : ''} onClick={toNewest} aria-label={t('Go to the newest message')} title={t('Go to the newest message')}>
            <Icon name="down" size={15} />{left.at !== newest.current && <span>{t('New messages')}</span>}
          </button>
        </div>
      )}
    </div>
  )
}

// Its terminal shows what Chat hasn't got, or what you sent isn't in its log (server/chatlag.js): one
// line, with its terminal a tap away, gone once Chat has it.
function BehindNote({ name, onOpenTerminal }) {
  return (
    <div className="chat-behind" role="status">
      <Icon name="clock" size={13} />
      <span>{t('This chat may be behind. {name}\'s terminal has the latest.', { name })}</span>
      <button type="button" className="btn small" onClick={onOpenTerminal}>{t('Open Terminal')}</button>
    </div>
  )
}

// Stopped at a usage limit (its log says so, until it replies again): when that resets, whether
// it carries on by itself then, and the other accounts it can carry on with now. accounts:
// { others, onContinue } for an agent that can move (Claude Code, Codex), once they're read.
// The limits agents name most, as whole sentences in your language; any other is named as the agent said it.
const LIMIT_IN = { session: tx('{name} hit its session limit'), weekly: tx('{name} hit its weekly limit') }
function LimitCard({ agent, limit, accounts }) {
  const kindName = agent.kindLabel || agent.kind
  // All but those known to be out too.
  const room = (accounts?.others || []).filter((x) => !(x.usable && x.percentRemaining === 0))
  return (
    <div className="chat-limit" role="status">
      <div className="cl-head"><Icon name="clock" size={14} /><b>{limit.window ? (LIMIT_IN[limit.window] ? t(LIMIT_IN[limit.window], { name: kindName }) : t('{name} hit its {window} limit', { name: kindName, window: limit.window })) : t('{name} hit its usage limit', { name: kindName })}</b>{limit.resets && <span>{t('Resets {time}', { time: limit.resets })}</span>}</div>
      <p>{limit.auto ? t('It carries on by itself at {time}.', { time: limit.auto })
        : !limit.resets ? t("It won't carry on by itself.")
        : accounts ? t("It won't carry on by itself. Send it a message once it resets, or carry on with another account now.") : t("It won't carry on by itself. Send it a message once it resets.")}</p>
      {accounts && (room.length > 0
        ? <div className="cl-acts">{room.map((x) => {
          const l = leftOf(x)
          return <button key={x.id} className="btn" onClick={() => accounts.onContinue(x)}><Icon name="users" size={13} /> {l ? t('Continue now on {name} · {pct}% left', { name: nameOf(x), pct: l.pct }) : t('Continue now on {name}', { name: nameOf(x) })}</button>
        })}</div>
        : accounts.others.length > 0
          ? <p className="muted small">{t('Your other {name} accounts are out of usage too.', { name: kindName })}</p>
          : <div className="cl-acts"><button className="ghost-btn" onClick={() => addAccount(agent.kind)}><Icon name="plus" size={13} /> {t('Add another {name} account to carry on with', { name: kindName })}</button></div>)}
    </div>
  )
}

// Working, also under a question it asked while working (it shows as needing you then).
const isWorking = (a) => a.status === 'working' || !!a.asking?.working

// What an agent's card shows now: its screen as read, for Send Anyway on the message over it (QueuedMsg).
const onCard = new Map()
function BlockedCard({ agent, onKey: press, onOpenTerminal, pane, onNote }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState(null) // why the last answer wasn't given
  const { data, refresh } = usePoll(`/agents/${encodeURIComponent(agent.paneId)}/screen?lines=60&ask=1`, 900)
  useEffect(() => { if (data?.ansi != null) onCard.set(agent.paneId, data.ansi); return () => { onCard.delete(agent.paneId) } }, [agent.paneId, data?.ansi])
  const q = inChat(parseScreen(data?.ansi))
  // eslint-disable-next-line no-control-regex
  const plain = (data?.ansi || '').replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '')
  const tail = plain.split('\n').filter((l) => l.trim() && !/^[─━\s]+$/.test(l)).slice(-12).join('\n')
  // Grok Build's own menus at its start (trusting a folder, signing in, a notice): each row's words, with
  // the key for it at the row's end.
  const menu = agent.kind === 'grok' && !q ? [...tail.matchAll(/^\s*(\S.*?\S)\s{2,}([a-z])\s*$/gm)].slice(-2).map((m) => ({ label: m[1], key: m[2] })) : []
  const byKey = /\bquit$/i.test(menu.at(-1)?.label || '') ? menu : [] // (each ends in its Quit)
  // (What it asks can't be told from the rest: every line that was read, not its last few, and a key that
  // may say yes waits until all of it has been on show, as an answer does. Its way out never does.)
  // (Grok Build's is drawn in the middle of its terminal: only its words, down to the menu.)
  const lines = plain.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim() && !/^[─━\s]+$/.test(l))
  const upTo = byKey.length ? lines.findLastIndex((l) => l.trim().startsWith(byKey[0].label)) : -1
  const every = seenAs(upTo < 0 ? lines.join('\n') : lines.slice(0, upTo).map((l) => l.trim()).join('\n'))
  const whole = useShown(q ? null : every, { look: data })
  const wait = !data || !whole.seen
  const { moving, over } = useMoving(q ? newAt(q) : whole.id)
  const onKey = (k) => { over(); press(k) }
  const why = wait ? t('Scroll to the end to answer Yes') : undefined
  const send = async (steps, picked) => {
    setBusy(true)
    over()
    // Which question it answers, and what you picked: with your computer offline, the phone keeps
    // the answer for it, and it's only given if the same question is still waiting.
    const label = picked || steps.map((st) => st.text || (st.keys || []).map((k) => q?.options.find((o) => o.n === k)?.label || k).join(' ')).join(', ')
    // A menu without numbers is answered with arrows from where its pointer is: that has to match too.
    const expect = expectOf(q, steps)
    setSaid(null)
    try {
      const r = await api(`/panes/${encodeURIComponent(agent.paneId)}/input`, { method: 'POST', body: { steps, ...(expect ? { expect, label } : {}) } })
      if (r?.changed) {
        // Not typed: it moved on. Said here, over what it asks now, or under the chat if it asks nothing.
        const now = await api(`/agents/${encodeURIComponent(agent.paneId)}/screen?lines=60&ask=1`).catch(() => null)
        if (now && !parseScreen(now.ansi)) onNote?.(goneWhy(r))
        else setSaid(asksNow())
        refresh?.()
      }
    } catch (e) { if (e.code !== 'consentDeclined') setSaid(e.message) }
    setTimeout(() => { refresh?.(); setBusy(false) }, 450)
  }
  return (
    <div className="blocked-card" role="alert">
      <div className="blocked-head"><StatusDot status="blocked" /> {q?.kind === 'menu' || !q ? t('Needs You') : t('Question for you')} <button className="link" onClick={onOpenTerminal}>{t('Open in Terminal')}</button></div>
      {agent.setup === 'trust' && <p className="blocked-why">{t('{name} asks whether you trust the files in this folder. If you say yes, it can read and change them; say no to stop it.', { name: agent.kindLabel || t('The agent') })}</p>}
      {said && <p className="blocked-why" role="status">{said}</p>}
      {moving && !said && <p className="blocked-why" role="status">{t('What it shows keeps changing, so it can\'t be read to its end here. Open in Terminal to answer.')}</p>}
      {q ? <Question key={newAt(q)} q={q} send={send} busy={busy} keysIn={pane} /> : (
        <>
          <pre {...whole.box} className={`blocked-screen ${whole.cls}`}>{whole.top}{every ? <Exact text={every} /> : t('Loading…')}{whole.end}</pre>
          {whole.hint}
          <div className="blocked-actions">
            {agent.kind === 'agy' && <button className="btn primary" disabled={wait} title={why} onClick={() => onKey(['ctrl+k'])}><kbd>⌃K</kbd> {t('Approve')}</button>}
            {agent.kind === 'agy' && <button className="btn" onClick={() => onKey(['alt+j'])}><kbd>⌥J</kbd> {t('Next')}</button>}
            {agent.kind === 'gemini' && <button className="btn" disabled={wait} title={why} onClick={() => onKey(['ctrl+y'])}><kbd>⌃Y</kbd> {t('Auto-approve')}</button>}
            {byKey.length > 0 ? byKey.map((x) => <button key={x.key} className="btn" disabled={wait && !/^(?:no|quit|cancel|exit)\b/i.test(x.label)} onClick={() => onKey([x.key])}>{x.label}</button>) : <>
              {['1', '2', '3'].map((k) => <button key={k} className="btn" disabled={wait} title={why} onClick={() => onKey([k])}>{k}</button>)}
              <button className={`btn${agent.kind === 'agy' ? '' : ' primary'}`} disabled={wait} title={why} onClick={() => onKey(['enter'])}>Enter</button>
              <button className="btn" onClick={() => onKey(['esc'])}>Esc</button>
              {[['up', '↑'], ['down', '↓'], ['tab', 'Tab']].map(([k, label]) => <button key={k} className="btn" onClick={() => onKey([k])}>{label}</button>)}
            </>}
          </div>
        </>
      )}
    </div>
  )
}

export function MateEmpty({ onLaunch, launching, error, code }) {
  // Its agent isn't installed: install it here, and the chief starts once it's there.
  const missing = code?.startsWith('install:') ? code.slice(8) : null
  return (
    <div className="mate-hero">
      <div className="hero-mark" data-c="purple"><Icon name="helm" size={30} /></div>
      <h3>{t('Chief of Staff isn\'t running')}</h3>
      <p>{t('Your Chief of Staff is the one agent you talk to. It sends each request to the agent already working on that topic, starts a new one in the right space when nothing fits, and reports back when the work is done.')}</p>
      <button className="btn primary" onClick={onLaunch} disabled={launching}><Icon name="helm" /> {launching ? t('Launching…') : t('Start Chief of Staff')}</button>
      {error && <p className={missing ? 'muted' : 'error-text'}>{error}</p>}
      {missing && <InstallAgentButton kind={missing} label={t('Install it')} onCheck={onLaunch} />}
    </div>
  )
}

// Tasks: the chief of staff's board (ChiefTasks.jsx), only on its console.
const VIEWS = [['chat', 'chat', tx('Chat')], ['tasks', 'columns', tx('Tasks')], ['terminal', 'terminal', tx('Terminal')], ['files', 'folder', tx('Files')], ['changes', 'branch', tx('Changes')], ['preview', 'play', tx('Preview')]]

// ⌃` (Ctrl+` elsewhere): Chat ⇄ Terminal in any agent, as Codex's app has it, from the message box,
// the chat or the terminal itself (Terminal.jsx lets it through). From Files, Changes or Preview it goes
// to the terminal, and back to where you were; what's beside the chat stays.
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const SWITCH_KEY = MAC ? '⌃`' : 'Ctrl+`'
export const isSwitchKey = (e) => e.ctrlKey && !e.metaKey && !e.altKey && (e.code === 'Backquote' || e.key === '`')

function readViews() { try { return JSON.parse(localStorage.getItem('cc-agent-views') || '{}') } catch { return {} } }
const keepView = (paneId, view) => { try { localStorage.setItem('cc-agent-views', JSON.stringify({ ...readViews(), [paneId]: view })) } catch { /* private mode */ } }
// The view an agent opens on: the one it was left on, else Chat, or Terminal where Bridge AI can't read
// its conversation. sides: on a computer's layout, where Files, Changes and Preview are kept apart from
// the one they go back to (besideStore.js).
const viewOf = (agent, sides = false) => {
  const v = agent && readViews()[agent.paneId]
  return (v && !(sides && isBeside(v)) ? v : null) || (agent?.caps?.chat ? 'chat' : 'terminal')
}
// Show an agent's Chat, where its question card is (opening a "needs you" notification), or another
// of its views (the chief of staff's Tasks, from the sidebar).
export function showView(paneId, view) {
  keepView(paneId, view)
  setTimeout(() => window.dispatchEvent(new CustomEvent('cc-set-view', { detail: { paneId, view } })), 60)
}
export const showChat = (paneId) => showView(paneId, 'chat')
// Its program ended (closed in its terminal, crashed, stopped by the computer): said, with Restart.
function GoneNote({ agent, name }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const restart = async () => {
    setBusy(true); setError(null)
    try { await api(`/agents/${encodeURIComponent(agent.paneId)}/restart`, { method: 'POST', body: {} }) } catch (e) { setError(e.message); setBusy(false) }
  }
  return (
    <div className="chat-term-note chat-gone problem" role="status">
      <Icon name="alert" size={13} />
      <span>{error || t('{name} has stopped. Restart it to carry on in this conversation.', { name })}</span>
      <button type="button" className="btn small" onClick={restart} disabled={busy}>{busy ? t('Restarting…') : t('Restart')}</button>
    </div>
  )
}

// Carry Chat / Terminal / Files view selection when an agent restarts in place into a new paneId.
export function carryAgentView(from, to) {
  if (!from || !to || from === to) return
  carryBeside(from, to)
  try {
    const v = readViews()
    if (!v[from]) return
    const next = { ...v, [to]: v[from] }
    delete next[from]
    localStorage.setItem('cc-agent-views', JSON.stringify(next))
  } catch { /* private mode */ }
}

// Cloud agents (Cursor, Copilot, Jules, Claude in their own cloud) have a view of their own.
export default function Console(props) {
  return props.agent?.cloud ? <CloudConsole {...props} Rich={RichText} /> : <AgentConsole {...props} />
}

// agents and onThread (the chief of staff): the fleet's agents for its thread bar, and how to show
// another thread in its place. steer: a bot's session (bots/SessionView.jsx), its Chat and Terminal
// only, where what you send is Step in ({ send(text), stop(), placeholder }): it goes through the
// session, which tells it the owner stepped in, never typed straight in, and Stop stops its turn.
function AgentConsole({ agent, variant = 'focus', controls = {}, onBack, onOpenInHerdr, onPopOut, extraActions, queued = [], delivered = [], agents, onThread, steer = null }) {
  // (Drawn on its own view from the first: starting on Chat, one with none flashed it before its Terminal.)
  // main: the conversation (Chat, Terminal, the chief of staff's Tasks). On a computer's layout Files,
  // Changes or Preview is over it or beside it (Beside.jsx); on a phone each is a main view too.
  const sides = variant !== 'mobile' && !steer
  const [main, setMain] = useState(() => viewOf(agent, sides))
  const besides = useBeside(agent?.paneId, { on: sides, has: (v) => isBeside(v) && !agent?.plainChat, tabs: !agent?.chief })
  // view: what has the conversation's place.
  const view = besides.over ? besides.at : main
  const [openPath, setOpenPath] = useState(null)
  // side: beside the chat or in its place, for Files and Changes; not said, as their tab opens them.
  const setView = (v, side) => {
    if (sides && isBeside(v)) { besides.open(v, side); return }
    setMain(v)
    keepView(agent.paneId, v)
    if (besides.over) besides.close()
  }
  const pickView = (v) => (sides && isBeside(v) ? besides.pick(v) : setView(v))
  // Left on one of them by a version before 3.31 or a phone's layout, or a link that opens it: there.
  useLayoutEffect(() => {
    const v = agent && readViews()[agent.paneId]
    if (!sides || !v || !isBeside(v)) return
    keepView(agent.paneId, main)
    if (!agent.plainChat) besides.open(v)
  }, [agent?.paneId, sides]) // eslint-disable-line react-hooks/exhaustive-deps
  // Where it is, when that's quick to say (most are in the agent's folder, or where its
  // conversation worked); else Files opens it as written and says what it finds (FindFile).
  // side: beside the chat, so a file a message names is read with the message still there (this once: its
  // tab opens Files as it did). From Changes' Open file, where Changes is.
  const openFile = async (raw, side) => {
    const p = tabPath(raw, agent.cwd)
    // (An Office file opens in Studio, once it's known to be there: given longer to say, over a phone's link.)
    const one = await quickFind(agent.paneId, p.replace(/\/$/, ''), STUDIO_FIRST.test(p) ? 3000 : 400)
    if (one && !one.dir && toStudio(agent.paneId, one.path)) return
    setOpenPath(one ? `${one.path}${one.dir ? '/' : ''}` : p.replace(/\/$/, ''))
    setView('files', side)
  }
  const openFromChat = (raw) => openFile(raw, true)
  const going = useSending(agent?.paneId)
  // What your computer holds or has sent: shown from there from now on (sendbox.js landed).
  const heldIds = [...queued, ...delivered].map((q) => q.cid).filter(Boolean).join(' ')
  useEffect(() => { if (heldIds) landed(new Set(heldIds.split(' '))) }, [heldIds])
  // Held for it when it was closed, before they could go in: back in its message box, with why.
  useEffect(() => { if (agent?.notSent && !steer) fromClosed(agent.paneId) }, [agent?.paneId, agent?.notSent]) // eslint-disable-line react-hooks/exhaustive-deps
  // One of those from the queue made room in its box.
  const giveBackRef = useRef(null)
  const inBox = queued.filter((q) => q.handed)
  const roomMade = delivered.filter((q) => q.cleared).at(-1)
  useEffect(() => { if (roomMade) giveBackRef.current?.(roomMade.cleared) }, [roomMade?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [flash, setFlash] = useState(null)
  const [opening, setOpening] = useState(false) // Open in your terminal app, waiting to hear it did
  const [atLimit, setAtLimit] = useState(false) // stopped at its usage limit (its chat says, from its log)
  useRead(agent, !controls.minimized && !atLimit && (view === 'chat' || view === 'terminal'))
  const [btw, setBtw] = useState(null) // a /btw side question and its answer
  // Editing a sent message: it goes into the message box; sending it rewinds the agent to just
  // before it. { original, back, undoFiles }, and prefill puts the text in the box.
  const [editTarget, setEditTarget] = useState(null)
  const [prefill, setPrefill] = useState(null)
  const picture = useRef(null)
  const here = useRef(true)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  // After Undo this reply: the message it went back to, offered to edit and send again.
  const [undone, setUndone] = useState(null)
  useEffect(() => { setEditTarget(null); setUndone(null) }, [agent?.paneId])
  const [keysOpen, setKeysOpen] = useState(false)
  const [termFocus, setTermFocus] = useState(0)
  const [menu, setMenu] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [moving, setMoving] = useState(false) // Move to another folder…
  const paneRef = useRef(null)
  const outbox = useOutbox(agent?.paneId)
  const folderOf = useFolders()
  useFolderShown(agent?.plainChat ? null : agent?.paneId, agent?.cwd, paneRef)
  // Continue on another account: Claude Code and Codex, once there's a conversation to resume.
  // (Not one on a model of this computer's, which has no account: Hand Off takes it to one.)
  const movable = (agent?.kind === 'claude' || agent?.kind === 'codex') && !!agent?.sessionId && !agent.local
  const quota = usePoll('/quota', 5 * 60 * 1000, { enabled: movable })
  const grp = quota.data?.accounts?.find((g) => g.kind === agent?.kind)
  const accts = grp?.accounts || []
  // The account it's on. One started outside Bridge AI is taken to be on your usual login; when
  // that's off the list but signed in as one you listed (Personal, say), it's that one.
  const onId = agent ? agent.accountId || `${agent.kind}-default` : null
  const usual = grp?.usual?.id === onId && !accts.some((x) => x.id === onId) ? grp.usual : null
  const curId = usual?.sameAs || onId
  // Not the one it's on (with your usual login off the list and no other it's the same as, every
  // listed one is another).
  const others = movable ? accts.filter((x) => x.id !== curId) : []
  // The account it's on, in the header, when it isn't your usual login (as in the sidebar).
  const onAccount = agent?.account || null
  // @screen in a message (ScreenUse.jsx): from a phone or another computer, what that computer asks
  // first (its password, someone there to allow it), over the message box; turned away, not sent.
  const screenGate = useScreenGate(agent?.paneId, setFlash)
  // The sidebar's "Browse folder" asks an open agent to switch views.
  useEffect(() => {
    const on = (e) => { if (e.detail?.paneId === agent?.paneId) { setView(e.detail.view); if (e.detail.path) { takeFile(agent.paneId); setOpenPath(e.detail.path) } } }
    window.addEventListener('cc-set-view', on)
    return () => window.removeEventListener('cc-set-view', on)
  })
  // (Asked for before this was here to hear it.)
  useEffect(() => { const p = takeFile(agent?.paneId); if (p) setOpenPath(p) }, [agent?.paneId])

  useEffect(() => {
    setFlash(null)
    setMain(viewOf(agent, sides))
  }, [agent?.paneId, agent?.kind])
  // ⌃`: Chat ⇄ Terminal (SWITCH_KEY), for the agent you're in: the one the key was pressed in, or with
  // nothing focused, the first one showing. Typing goes where it lands: the terminal, or the message box.
  const before = useRef({ view: 'chat', main: 'chat' }) // the view to go back to from the terminal, and what it was over
  useEffect(() => { if (view !== 'terminal') before.current = { view, main } }, [view, main])
  useEffect(() => {
    if (!agent || controls.minimized) return undefined
    const on = (e) => {
      if (!isSwitchKey(e) || e.defaultPrevented) return
      const pane = paneRef.current
      const inside = e.target?.closest?.('.pane.console')
      if (!pane || (inside ? inside !== pane : [...document.querySelectorAll('.pane.console:not(.is-min)')].find((el) => el.offsetParent) !== pane)) return
      e.preventDefault()
      if (view === 'terminal') {
        // (Back to Files is over the chat again, not the terminal. With one beside the terminal: the chat.)
        const was = before.current
        const over = isBeside(was.view) && !besides.beside
        if (over) { setMain(was.main); keepView(agent.paneId, was.main) }
        setView(over || !isBeside(was.view) ? was.view : 'chat')
        if (variant !== 'mobile') setTimeout(() => pane.querySelector('.composer textarea')?.focus(), 40)
      } else { setView('terminal'); setTermFocus(Date.now()) }
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  })
  // Which view, for Back and Forward (src/backForward.js): each is a place of the agent's tab.
  useEffect(() => { if (agent?.paneId) sayPlace(agent.paneId, view, t(VIEWS.find(([v]) => v === view)?.[2] || '')) }, [agent?.paneId, view])
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), flash.length > 60 ? 8000 : 3000); return () => clearTimeout(t) }, [flash])
  // Its first-run screens have their own card (FirstRun.jsx), so no raw keys for those; nor has Chat any
  // for a question, whose own card has its answers (and which of them can be given from there).
  const firstRunNow = showsFirstRun(agent)
  useEffect(() => { if (agent?.status === 'blocked' && !agent.asking && !firstRunNow && view === 'terminal') setKeysOpen(true) }, [agent?.status, !!agent?.asking, firstRunNow, view]) // eslint-disable-line react-hooks/exhaustive-deps

  // In the Terminal tab, what you type below shows up live in the agent's own input line (only
  // the difference is sent: backspaces, then new text). Sending replaces that line with your
  // message as usual, so nothing doubles up. Only while the input box is showing (not a menu).
  const mirrored = useRef('')
  const mirrorTimer = useRef(null)
  const mirrorOn = view === 'terminal' && !!agent?.caps?.inputBox && agent?.status !== 'blocked' && !steer
  const draftNow = useRef('')
  const syncMirror = useCallback(() => {
    clearTimeout(mirrorTimer.current)
    mirrorTimer.current = setTimeout(() => {
      const want = mirrorOn ? draftNow.current : ''
      const have = mirrored.current
      if (want === have || !agent) return
      const a = Array.from(have)
      const b = Array.from(want)
      let p = 0
      while (p < a.length && p < b.length && a[p] === b[p]) p++
      const steps = []
      if (a.length > p) steps.push({ keys: Array(a.length - p).fill('backspace') })
      b.slice(p).join('').split('\n').forEach((part, i) => { if (i) steps.push({ keys: ['shift+enter'] }); if (part) steps.push({ text: part }) })
      mirrored.current = want
      // Not typed when a picker or menu covers the input box; it catches up on the next change.
      if (steps.length) api(`/panes/${encodeURIComponent(agent.paneId)}/input`, { method: 'POST', body: { steps, atPrompt: true } })
        .then((r) => { if (r?.notAtPrompt && mirrored.current === want) mirrored.current = have }).catch(() => {})
    }, 120)
  }, [mirrorOn, agent?.paneId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { syncMirror() }, [mirrorOn]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(mirrorTimer.current), [])
  useEffect(() => { mirrored.current = '' }, [agent?.paneId])

  const screenActs = useScreenActions(agent?.paneId)
  if (!agent) return null
  const pid = encodeURIComponent(agent.paneId)
  const minimized = controls.minimized

  // Sent, and still in its input box when that was cleared for the next message
  // (Stop puts what it hadn't taken in back there): back in the message box, never lost.
  const giveBack = (cleared) => {
    const mine = going.filter((x) => typedIn(x) && normMsg(x.text) && normMsg(cleared).includes(normMsg(x.text)))
    if (!mine.length) return false
    arrived(new Set(mine.map((x) => x.cid)))
    // (Once the message box has emptied itself of the message that was just sent.)
    setTimeout(() => setPrefill({ text: cleared, append: true, add: true, n: Date.now() }), 150)
    setFlash(t('{name} hadn\'t taken in "{text}", so it\'s back in the message box', { name: agent.kindLabel || agent.kind, text: cleared.length > 60 ? `${cleared.slice(0, 60)}…` : cleared }))
    return true
  }
  giveBackRef.current = giveBack

  // review: a review from the Changes tab, always a new message (never the edit you have open).
  // asks: whether your own words in it ask for the computer's screen (@screen). Only what you wrote
  // yourself can: the message box and a review's comments say so, anything else the app sends doesn't.
  const send = async (text, { now = false, review = false, asks = false } = {}) => {
    if (steer) return steer.send(text)
    // (A sent message changed: one in it that didn't ask then, in words the app wrote, still doesn't.)
    if (asks && editTarget && !review && !asksAgain(text, editTarget.original, GIVEN.test(editTarget.original))) { asks = false; setFlash(t(NOT_ASKED)) }
    const screen = await screenGate.check(text, asks)
    if (!screen) return false
    // Whatever was mirrored is replaced by this send (the agent's box is cleared first).
    clearTimeout(mirrorTimer.current)
    const wasMirrored = mirrored.current
    mirrored.current = ''
    draftNow.current = ''
    setUndone(null)
    if (editTarget && !review) {
      const ok = await editSent({ ...editTarget, text, asks, screenNonce: screen.nonce })
      if (ok) setEditTarget(null)
      return ok
    }
    // A side question (/btw): answered in a panel, not the chat; shown here as a card.
    if (agent.caps?.btw && /^\/btw\s/.test(text)) {
      setBtw({ q: text.replace(/^\/btw\s+/, ''), a: null })
      try {
        const r = await api(`/agents/${pid}/prompt`, { method: 'POST', body: { text, typed: 'message', ...(asks ? {} : { screen: false }), ...(screen.nonce ? { screenNonce: screen.nonce } : {}) } })
        if (r?.queued) { setBtw(null); setFlash(t('Held, not lost: {reason} in the agent.', { reason: heldWhy(r.reason) })); return true }
        setBtw({ q: text.replace(/^\/btw\s+/, ''), a: r?.btw || t('No answer came back. Check the Terminal tab.') })
        return true
      } catch (e) { setBtw(null); setFlash(e.message); return false }
    }
    // While it works, or behind messages still waiting for it: your computer holds it and sends it
    // when the agent is free, in the order sent, each on its own and as written (typed in now, an
    // agent folds it in with whatever else is typed meanwhile, or takes it in where its chat doesn't
    // show it). Send now never stops what it's doing: an agent that takes messages while it works
    // (typeAhead) has it typed in at once, any other has it first in line, sent the moment it's free
    // (server/index.js steer). Otherwise it's typed in now, unless the computer finds it busy after
    // all and holds it.
    const behind = queued.length > 0 || going.some(toBeHeld)
    const way = now && agent.status === 'working' ? 'steer' : isWorking(agent) || agent.reopening || behind ? 'queue' : 'prompt'
    const { sent } = sendMessage(agent.paneId, way, text, undefined, { typed: review ? null : 'message', screenNonce: screen.nonce, screen: asks })
    // Typed in the Terminal tab's input line as you wrote (mirrored), but held: cleared there.
    const unmirror = () => { if (wasMirrored) { mirrored.current = wasMirrored; syncMirror() } }
    if (way !== 'prompt') unmirror()
    try {
      const r = await sent
      if (way === 'steer') setFlash(r?.handed || (r?.queued && (inBox.length || FOR_ANSWER.test(r.reason || ''))) ? null : r?.queued ? t('Next in line: it goes the moment {name} is free, without stopping what it\'s doing', { name: agent.kindLabel || agent.kind }) : t('Sent now: {name} takes it in as it works, without stopping', { name: agent.kindLabel || agent.kind }))
      if (way === 'prompt' && r?.queued) unmirror()
      // Something covered the agent's input box; the server holds the message until it's back.
      // It waits on an answer from you: typed in now, your message would have been the answer.
      const asks = r?.queued && FOR_ANSWER.test(r.reason || '')
      if (asks) setFlash(t('Held, not lost: {name} is waiting for your answer. Answer it, and your message goes in after that.', { name: agent.kindLabel || agent.kind }))
      else if (r?.queued && r.reason === MAY_ASK) setFlash(t('Held, not lost: {name} may be asking you something. Look in the Terminal tab. It sends once that\'s answered.', { name: agent.kindLabel || agent.kind }))
      else if (r?.queued && r.reason && r.reason !== 'working' && r.reason !== 'behind' && r.reason !== 'signin') setFlash(t('Held, not lost: {reason} in the agent. It sends once that closes (Esc in the Terminal tab closes most panels).', { reason: heldWhy(r.reason) }))
      if (r?.cleared && r.cleared !== wasMirrored.trim() && !giveBack(r.cleared)) setFlash(t('Cleared "{text}" that was already typed in the agent\'s input box', { text: r.cleared.length > 60 ? `${r.cleared.slice(0, 60)}…` : r.cleared }))
      // Your computer's answer, for what says how it went (queued or sent).
      return r || true
    } catch (e) {
      // Not Now on the line asking for your OK for its provider: it says itself that nothing
      // was sent (AiConsent.jsx), and the message stays in the box.
      if (e.code !== 'consentDeclined') setFlash(e.message === 'agent_blocked' || /blocked/.test(e.message) ? t('Agent is waiting on an answer; use the keys first') : e.message)
      return false
    }
  }

  // Edit a message you sent: the agent rewinds to just before it and gets the new text instead.
  const editSent = async ({ original, back, text, undoFiles, asks = false, screenNonce = null }) => {
    try {
      await api(`/agents/${pid}/rewind`, { method: 'POST', body: { original, back, text, undoFiles, ...(asks ? {} : { screen: false }), ...(screenNonce ? { screenNonce } : {}) } })
      setFlash(undoFiles ? t('Rewound (files too) and sent your edit') : t('Rewound and sent your edit'))
      return true
    } catch (e) { setFlash(e.message); return false }
  }
  // Undo a reply: the files and the chat go back to just before the message that started it,
  // through the agent's own rewind. Nothing is sent; the message is offered back to edit.
  const undoReply = async ({ id, original, back }) => {
    const short = original.length > 80 ? `${original.slice(0, 80)}…` : original
    const later = back > 2 ? `\n\n${t('Your {n} later messages and their replies go too.', { n: back - 1 })}` : back === 2 ? `\n\n${t('Your later message and its reply go too.')}` : ''
    if (!window.confirm(`${t('Undo this reply?')}\n\n${t('The files and the chat go back to just before "{text}". Nothing is sent to the agent.', { text: short })}${later}\n\n${t('Files changed by commands it ran (not by its edits) stay as they are.')}`)) return
    try {
      const r = await api(`/agents/${pid}/undo`, { method: 'POST', body: { id, original, back } })
      setEditTarget(null)
      setUndone({ text: withoutTold(original), files: r.files })
    } catch (e) { setFlash(e.message) }
  }
  // A queued message, before it goes (QueuedMsg). A change that comes too late (it went as it was)
  // goes back in the message box, so what you wrote isn't lost.
  const queuedActions = {
    remove: async (qid) => { try { await undoable(() => api(`/agents/${pid}/queue/${qid}`, { method: 'DELETE' }), { text: t('Taken back: it won\'t be sent.'), back: t('It\'s waiting to be sent again.') }) } catch (e) { setFlash(e.message) } },
    dismiss: async (qid) => { try { await undoable(() => api(`/agents/${pid}/queue/${qid}`, { method: 'DELETE' }), { text: t('Dismissed. Anything still in its box goes with the next message.'), back: t('It\'s back above the message box.') }) } catch (e) { setFlash(e.message) } },
    anyway: async (m, screen) => { try { await api(`/agents/${pid}/queue/${m.id}/anyway`, { method: 'POST', body: { text: m.text, screen } }) } catch (e) { setFlash(e.message) } },
    now: async (qid) => { try { await api(`/agents/${pid}/queue/${qid}`, { method: 'PATCH', body: { now: true } }) } catch (e) { setFlash(e.message) } },
    hold: (qid, on) => api(`/agents/${pid}/queue/${qid}`, { method: 'PATCH', body: { editing: on } }).catch(() => {}),
    edit: async (qid, text) => {
      // (@screen in it now: asked for as a new message's is. One that wasn't your ask, in a file's
      // name or a program's message, still isn't: only one you add.)
      const q = queued.find((x) => x.id === qid)
      const asks = asksAgain(text, q?.text, askedIn(q))
      if (!asks && hasScreen(text)) setFlash(t(NOT_ASKED))
      const screen = await screenGate.check(text, asks)
      if (!screen) return false
      try { await api(`/agents/${pid}/queue/${qid}`, { method: 'PATCH', body: { text, ...(asks ? {} : { screen: false }), ...(screen.nonce ? { screenNonce: screen.nonce } : {}) } }); return true } catch (e) {
        setFlash(e.code === 'gone' ? t('{error} Your change is in the message box.', { error: e.message }) : e.message)
        if (e.code === 'gone') setPrefill({ text, append: true, add: true, n: Date.now() })
        return e.code === 'gone'
      }
    },
  }
  const heldCount = queued.length - inBox.length + going.filter((x) => toBeHeld(x) && !queued.some((q) => q.cid === x.cid || q.id === x.answer?.id) && !delivered.some((d) => d.id === x.answer?.id)).length
  const stop = async () => {
    if (steer) { await steer.stop(); return }
    // (Each agent's own keys for it, server/agents.js stop: Esc, Esc twice, or Ctrl+C.)
    try {
      const r = await api(`/agents/${pid}/stop`, { method: 'POST' })
      const keys = (r.keys || []).map((k) => (k === 'esc' ? 'Esc' : k === 'ctrl+c' ? 'Ctrl+C' : k)).join(' ')
      setFlash(r.idle ? t('It isn\'t working on anything now, so nothing was sent.') : keys === 'Esc' ? t('Sent Esc to interrupt') : t('Sent {keys} to stop it', { keys }))
    } catch (e) { setFlash(e.message) }
  }

  const sendKeys = async (keys) => {
    try { await api(`/agents/${pid}/keys`, { method: 'POST', body: { keys } }); setFlash(t('Sent {keys}', { keys: keys.join(' ') })) } catch (e) { setFlash(e.message) }
  }
  const mute = async (on) => {
    try { await api(`/agents/${pid}/mute`, { method: 'POST', body: { muted: on } }); setFlash(on ? t('Muted: no notifications from this agent until you unmute it') : t('Notifications are back on for this agent')) } catch (e) { setFlash(e.message) }
  }
  const canFork = !!(agent?.caps?.fork && agent?.sessionId) && !steer
  const fork = async () => {
    try {
      const r = await api(`/agents/${pid}/fork`, { method: 'POST' })
      setFlash(t('Forked into a new tab next to this one'))
      window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: r.paneId } }))
    } catch (e) { setFlash(e.message) }
  }
  // Said once the agent shows in the terminal app (the server waits to hear from it), or why not.
  const inTerminal = async () => {
    if (opening) return
    setOpening(true)
    setFlash(t('Opening in your terminal app…'))
    try { setFlash(t('Opened in {app}. Ctrl+] detaches there.', { app: (await openInTerminal(agent.paneId)).app })) } catch (e) { setFlash(e.message) }
    setOpening(false)
  }
  // nudge: it stopped at its usage limit, so it's told to carry on once it's back.
  const continueOn = async (x, { nudge = false, model = null } = {}) => {
    if (!window.confirm(`${t('Continue this conversation on {name}?', { name: nameOf(x) })}\n\n${nudge ? t('The agent stops and starts again signed in as {name}, with the same conversation, and is told to carry on from where it stopped.', { name: nameOf(x) }) : t('The agent stops and starts again signed in as {name}, with the same conversation.', { name: nameOf(x) })}`)) return
    try {
      const r = await api(`/agents/${pid}/continue`, { method: 'POST', body: { account: x.id, ...(nudge ? { nudge: true } : {}), ...(model ? { model } : {}) } })
      carryDraft(agent.paneId, r.paneId)
      carryAgentView(agent.paneId, r.paneId)
      window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: r.paneId, replace: agent.paneId } }))
    } catch (e) { setFlash(e.message) }
  }

  // Moved to another folder: the pane that takes its place opens right where it was.
  const moved = (r) => {
    setMoving(false)
    carryDraft(agent.paneId, r.paneId)
    carryAgentView(agent.paneId, r.paneId)
    window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: r.paneId, replace: agent.paneId } }))
  }

  const title = agent.chief ? t('Chief of Staff') : agentName(agent)
  const kindName = agent.kindLabel || agent.kind
  // Named by you (Rename): the name is its title, so the tab's name isn't said twice.
  const where = agent.chief ? (agent.thread && !agent.thread.main ? t('{name} thread · {kind}', { name: agent.thread.name, kind: kindName }) : t('{kind} · sends work to your agents', { kind: kindName })) : `${agent.workspace}${agent.tab && !agent.named && !/^\d+$/.test(agent.tab) ? ` › ${agent.tab}` : ''} · ${kindName}`
  // Rename: the name it goes by everywhere, over the title the agent gives its own session.
  const canRename = !agent.chief && !!agent.tabId && !steer
  const rename = async (label) => {
    setRenaming(false)
    if (!label) return
    try { await api(`/tabs/${encodeURIComponent(agent.tabId)}/rename`, { method: 'POST', body: { label } }) } catch (e) { setFlash(e.message) }
  }
  const shown = renaming ? <NameInput value={title} onDone={rename} /> : canRename ? <span className="console-title" onDoubleClick={() => setRenaming(true)} title={agent.ownTitle && agent.ownTitle !== title ? t('{title}\nDouble-click to rename', { title: agent.ownTitle }) : t('Double-click to rename')}>{title}</span> : title
  const g = folderOf(agent.cwd)
  // The account it's on, in the message box's model chip, whose menu continues the conversation on
  // another one: there when there's another to go to, or it isn't on your usual login.
  const curAcct = onAccount || nameOf(accts.find((x) => x.id === curId) || usual) || null
  // On your usual login after you took it off the list, and not one you listed: still the one
  // ticked, above the listed ones, by who it's signed in as.
  const listWith = accts.some((x) => x.id === curId) ? accts : [usual || { id: curId, label: curAcct || t('Your usual login'), isDefault: true, named: false, usable: false, status: 'pending', signedIn: true, windows: [] }, ...accts]
  const account = !agent.local && (onAccount || usual?.sameAs || others.length > 0) ? { label: curAcct || t('Your usual login'), current: curId, list: others.length ? listWith : [], atLimit, onContinue: (x, o = {}) => continueOn(x, { ...o, ...(atLimit ? { nudge: true } : {}) }) } : null
  const subtitle = (
    <>
      <span className="sub-where">{where}</span>
      {/* The chief's and the chats' folders are Bridge AI's own: nothing to browse there. */}
      {!agent.chief && !agent.plainChat && (
        <button className="path-chip" onClick={() => setView('files')} title={`${tildePath(agent.cwd)}\n${t('Click to browse; right-click to copy')}`} aria-current={view === 'files' || besides.shown === 'files' ? 'page' : undefined}
          onContextMenu={async (e) => { e.preventDefault(); setFlash(await copyText(agent.cwd) ? t('Path copied') : t('Couldn\'t copy it here: {path}', { path: agent.cwd })) }}>
          <Icon name="folder" size={10} /> <span>{tildePath(agent.cwd)}</span>
          {g && <span className="pc-git"><Icon name="branch" size={10} /><span className="cut">{g.branch}</span>{g.dirty > 0 && <b>+{g.dirty}</b>}</span>}
        </button>
      )}
      {/* Its worktree's Conductor setup: running, failed, or not run yet (Conductor.jsx). */}
      {!agent.chief && !agent.plainChat && <ConductorChip agent={agent} onOpen={() => setView('preview')} />}
    </>
  )

  // ⋯: what isn't the conversation itself. The same in ⌘K while this agent is in front.
  // The views this agent has: a plain chat has no project. Only the chief of staff has Tasks. On a
  // phone the header has room to tap for two (and the one you're in); the others are under ⋯, by name.
  // On a computer they're all tabs, as icons where the header is short; Files and Preview are under ⋯ where
  // even those don't fit, and all three always for the chief of staff, whose folder is Bridge AI's own.
  const views = agent ? VIEWS.filter(([id]) => !(agent.plainChat && isBeside(id)) && (id !== 'tasks' || agent.chief) && (!steer || id === 'chat' || id === 'terminal')) : []
  const inHead = ([id]) => (sides ? !isBeside(id) || (!agent.chief && (id === 'changes' || !besides.tight || id === besides.shown)) : id === 'chat' || id === 'terminal' || id === view || variant !== 'mobile')
  const moreItems = [
    ...views.filter((v) => !inHead(v)).map(([id, icon, label]) => ({ icon, label: t(label), run: () => pickView(id) })),
    views.some((v) => !inHead(v)) && '-',
    // ⌘F does the same; on a phone this is the way in.
    view === 'chat' && agent.caps?.chat && { icon: 'search', label: t('Find in this chat'), run: () => { if (!openFind(paneRef.current)) setFlash(t('No messages to find in yet')) } },
    view === 'terminal' && { icon: 'search', label: t('Find in this terminal'), run: () => openFind(paneRef.current) },
    canFork && { icon: 'split', label: t('Fork this conversation'), run: fork },
    { icon: 'terminal', label: variant === 'mobile' ? t('Open in the computer\'s terminal app') : t('Open in your terminal app'), run: inTerminal, disabled: opening, busy: opening },
    onPopOut && { icon: 'popout', label: t('Open in its own window'), run: onPopOut },
    onOpenInHerdr && { icon: 'external', label: t('Open in Herdr view'), run: () => onOpenInHerdr(agent.paneId) },
    '-',
    canRename && { icon: 'edit', label: t('Rename…'), run: () => setRenaming(true) },
    agent.move && !steer && { icon: 'folder-open', label: t('Move to another folder…'), run: () => setMoving(true) },
    agent.muted
      ? { icon: 'bell', label: t('Unmute notifications'), run: () => mute(false) }
      : { icon: 'bell-off', label: t('Mute notifications'), run: () => mute(true) },
    ...(steer ? [] : settleItems({ ...agent, name: title })),
    others.length > 0 && '-',
    ...others.map((x) => ({ icon: 'users', label: x.usable && x.percentRemaining != null ? t('Continue on {name} ({pct}% left)', { name: nameOf(x), pct: x.percentRemaining }) : t('Continue on {name}', { name: nameOf(x) }), run: () => continueOn(x) })),
  ]
  // A picture from Preview: in the message box of the agent it was taken for. That's this one, unless
  // you've gone to another while it was made: then it waits in that agent's box (a pencil by its name).
  picture.current = ({ pane, text, files }) => {
    if (!here.current || pane !== agent.paneId) { addToDraft(pane, { text, files }); return }
    setView('chat')
    setPrefill({ text, files, append: true, n: Date.now() })
  }
  const sideView = (id) => (id === 'files' ? <FilesView agent={agent} openPath={openPath} onConsumed={() => setOpenPath(null)} onMention={(p) => setPrefill({ text: `${mentionText(p)} `, add: true, append: true, n: Date.now() })} />
    : id === 'changes' ? <ChangesView key={agent.paneId} agent={agent} onOpenFile={(p) => openFile(p, besides.beside)}
      onSendReview={async (t, asks) => { const ok = await send(t, { review: true, asks }); setView(agent.caps?.chat ? 'chat' : 'terminal'); return ok }} />
      : id === 'preview' ? <PreviewView key={agent.paneId} agent={agent} onSendToAgent={(x) => picture.current(x)} /> : null)
  const nameOfView = (id) => t(VIEWS.find(([v]) => v === id)?.[2] || '')
  const messageBox = () => paneRef.current?.querySelector('.composer textarea')

  screenActs.current = [...(sides ? views.filter((v) => isBeside(v[0]) && inHead(v)) : []).map(([id, icon, label]) => ({ icon, label: t(label), run: () => pickView(id) })), ...moreItems]

  return (
    <section ref={paneRef} className={`pane console v-${variant} ${minimized ? 'is-min' : ''}`} aria-label={t('{name} console', { name: title })}>
      <PaneHeader icon={agent.chief ? 'helm' : 'bot'} title={shown} subtitle={subtitle} {...controls}
        leading={onBack && <button className="win-btn back" onClick={onBack} aria-label={t('Back')}><Icon name="chevron" size={16} className="flip" /></button>}>
        <span className={`state-tag st-${standing(agent)}`}><StatusDot status={standing(agent)} size={7} />{{ blocked: t('Needs You'), done: t('Done'), working: t('Working'), idle: t('Idle') }[standing(agent)] || awayWord(agent) || t('Unknown')}</span>
        {agent.muted && <span className="muted-tag" role="img" title={t('Notifications muted (⋯ to unmute)')} aria-label={t('Notifications muted')}><Icon name="bell-off" size={13} /></span>}
        {!minimized && (
          <ViewTabs b={besides} view={view} n={sides ? g?.dirty : 0} tour="views" onPick={pickView}
            views={views.filter(inHead).map(([id, icon, label]) => {
              const keyed = id === 'terminal' || id === 'chat'
              return { id, icon, label: t(label), title: keyed && variant !== 'mobile' ? t('{view} ({key} switches Chat and Terminal)', { view: t(label), key: SWITCH_KEY }) : t(label), keys: keyed ? 'Control+`' : undefined }
            })} />
        )}
        {extraActions}
        {/* One main thing here, the conversation: the rest is under ⋯ (and in ⌘K, useScreenActions). */}
        {!minimized && (
          <span className="menu-anchor">
            <button className="win-btn" onClick={() => setMenu(!menu)} title={t('More')} aria-label={t('More actions')} aria-haspopup="menu" aria-expanded={menu}><Icon name="more" size={14} /></button>
            {menu && <Menu onClose={() => setMenu(false)} items={moreItems} />}
          </span>
        )}
      </PaneHeader>
      {moving && <MoveFolder agent={agent} onClose={() => setMoving(false)} onMoved={moved} />}

      {!minimized && (
        <>
          {agent.chief && agents && onThread && <ChiefThreads agent={agent} agents={agents} onSwitch={onThread} onNote={setFlash} />}
          {isAway(agent) && <AwayNote pane={agent} tabId={agent.tabId} name={title} canClose={!agent.chief && !steer} />}
          <BesideSplit b={besides} name={nameOfView(besides.shown)} main={nameOfView(main)} home={messageBox} view={sideView(besides.shown)}>
          <div className="console-body">
            <PaneCtx.Provider value={agent.paneId}><PathCtx.Provider value={openFromChat}>
              {view === 'chat' && <Chat agent={agent} going={going} queued={queued} delivered={delivered} outbox={outbox} queuedActions={queuedActions} onEdit={agent.caps?.rewind && !steer ? (t) => { setEditTarget({ ...t, undoFiles: false, canUndoFiles: agent.kind === 'claude' }); setPrefill({ text: withoutTold(t.original), n: Date.now() }) } : null}
                onUndo={agent.caps?.undo && !steer ? undoReply : null} editingText={editTarget?.original} onOpenTerminal={() => setView('terminal')}
                onReview={!agent.plainChat && !steer ? () => setView('changes') : null}
                accounts={movable && quota.data ? { others, onContinue: (x) => continueOn(x, { nudge: true }) } : null} onLimit={setAtLimit}
                onContinue={agent.caps?.carryOn ? () => send('Continue') : null} onCarryOn={() => send('Continue')} />}
            </PathCtx.Provider></PaneCtx.Provider>
            <div className="term-wrap" hidden={view !== 'terminal'}>{!isAway(agent) && <Terminal paneId={agent.paneId} active={view === 'terminal'} focusKey={termFocus} onChat={() => setView('chat')} switchKey={SWITCH_KEY}
              onAsk={(text) => { setView('chat'); setPrefill({ text: codeBlock(text), block: true, append: true, add: true, n: Date.now() }); if (variant !== 'mobile') setTimeout(() => paneRef.current?.querySelector('.composer textarea')?.focus(), 40) }} />}</div>
            {!sides && sideView(view)}
            {view === 'tasks' && agent.chief && <ChiefBoard agent={agent} onOpenPath={openFromChat} />}
          </div>

          {agent.asking && view === 'chat' && <AskCard agent={agent} Rich={RichText} onNote={setFlash} onOpenTerminal={() => setView('terminal')} />}
          {(() => {
            const showBlocked = agent.status === 'blocked' && !agent.asking && view === 'chat' && !showsFirstRun(agent) && !outbox.some((o) => o.kind === 'answer' && o.state === 'waiting')
            return (
              <>
                {showBlocked && <BlockedCard agent={agent} onKey={sendKeys} onOpenTerminal={() => setView('terminal')} pane={paneRef} onNote={setFlash} />}
                <div className="composer-wrap" data-tour="composer" hidden={view === 'files' || view === 'changes' || view === 'preview' || view === 'tasks' || (view === 'chat' && showsFirstRun(agent))}>
                  {agent.chief && view === 'chat' && <ChiefTasks agent={agent} onOpenPath={openFromChat} onBoard={() => setView('tasks')} />}
                  {(agent.caps?.subagents || agent.subagentModels?.length > 0 || !!agent.subagents) && view === 'chat' && !(showBlocked && variant === 'mobile') && <Subagents paneId={agent.paneId} working={agent.status === 'working'} onKey={sendKeys} hideApproval={showBlocked} Rich={RichText} onNote={setFlash} onAsk={(text) => send(text, { review: true })} />}
            {agent.asking && view === 'terminal' && (
              <div className="ask-strip" role="status">
                <StatusDot status="blocked" />
                <span className="ask-strip-text"><b>{t('{name} asks you:', { name: agent.kindLabel })}</b> {agent.asking.title}</span>
                <button className="btn small primary" onClick={() => setView('chat')}>{t('Answer')}</button>
              </div>
            )}
            {/* (While its question is on a card, its answers are the card's; and a phone's room.) */}
            {keysOpen && !showBlocked && !(variant === 'mobile' && view === 'chat' && agent.asking) && (
              <div className="keybar" aria-label={t('Send keys')}>
                {keysFor(agent.kind).map(([k, label]) => <button key={k} className="key" onClick={() => sendKeys([k])}>{label}</button>)}
                {flash && <span className="flash">{flash}</span>}
              </div>
            )}
            {agent.local && view === 'chat' && <LocalTrouble agent={agent} send={send} note={setFlash} />}
            {(!keysOpen || showBlocked) && flash && <div className="comp-note">{flash}</div>}
            {/* Left in its box as a question came up (server/queue.js handed), until your Enter there sends it, or Dismiss. */}
            {view === 'chat' && inBox.map((q) => (
              <div key={q.id} className="edit-bar in-box-bar" role="alert">
                <Icon name="alert" size={12} />
                <span>{inItsBox(agent.kindLabel || agent.kind)}<small title={q.text}>{q.text}</small></span>
                <CopyButton text={q.text} className="link-btn" />
                <button className="win-btn" onClick={() => queuedActions.dismiss(q.id)} aria-label={t('Dismiss')} title={t('Dismiss')}><Icon name="x" size={12} /></button>
              </div>
            ))}
            {undone && view === 'chat' && (
              <div className="edit-bar undone-bar" role="status">
                <Icon name="undo" size={12} />
                <span>{undone.files ? t('Reply undone. The files and the chat are back to before your message.') : t('The chat is back to before your message. The agent had no file changes to restore.')}</span>
                <button className="link-btn" onClick={() => { setPrefill({ text: undone.text, append: true, add: true, n: Date.now() }); setUndone(null) }}>{t('Edit and send again')}</button>
                <button className="win-btn" onClick={() => setUndone(null)} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button>
              </div>
            )}
            {btw && view === 'chat' && (
              <div className="btw-card" role="status">
                <div className="btw-head"><Icon name="chat" size={12} /><span>{t('Side question')}</span><button className="win-btn" onClick={() => setBtw(null)} aria-label={t('Close side answer')} title={t('Close')}><Icon name="x" size={12} /></button></div>
                <div className="btw-q">{btw.q}</div>
                <div className="btw-a">{btw.a ? <RichText text={btw.a} /> : <span className="muted"><Icon name="refresh" size={11} className="spin" /> {t('Thinking…')}</span>}</div>
              </div>
            )}
            {/* The Chief of Staff: talk to it, and hear the answer (voice/Talk.jsx). */}
            {agent.chief && view === 'chat' && <TalkBar />}
            {/* Using this computer's screen for its task (@screen), with Stop; and what's asked before a message gives it. */}
            <ScreenUseBar agent={agent} note={setFlash} />
            {screenGate.card}
            <Composer id={agent.paneId} sayTools={!!agent.chief} placeholder={steer?.placeholder || (agent.chief ? t('Tell your chief of staff what you need…') : t('Message {name}…', { name: title }))}
              onSend={send} keysOpen={keysOpen} onToggleKeys={showBlocked ? null : () => setKeysOpen(!keysOpen)}
              busy={isWorking(agent)}
              prefill={prefill} editing={editTarget} onEditChange={(e) => setEditTarget(e)}
              mirroring={mirrorOn} onDraft={(t) => { draftNow.current = t; if (mirrorOn || mirrored.current) syncMirror() }} onStop={stop} queuedCount={heldCount}
              commandsUrl={agent.caps?.commands ? `/agents/${encodeURIComponent(agent.paneId)}/commands` : null}
              filesUrl={`/agents/${encodeURIComponent(agent.paneId)}/mentions`}
              historyUrl={agent.caps?.chat ? `/agents/${encodeURIComponent(agent.paneId)}/transcript` : null}
              tools={<><ModelChip agent={agent} account={account} phone={variant === 'mobile'} onNote={setFlash} onSent={() => { mirrored.current = ''; syncMirror() }} onPicker={async (pk) => {
                // (Its own model list: its command sent as a message is, or its keys pressed.)
                if (pk.keys) { try { await api(`/agents/${pid}/keys`, { method: 'POST', body: { keys: pk.keys } }) } catch (e) { setFlash(e.message); return } } else if ((await send(pk.command)) === false) return
                setView('terminal'); setTermFocus(Date.now())
              }} /><SubagentModelsChip agent={agent} onNote={setFlash} phone={variant === 'mobile'} /></>}
              onInteractive={() => { setView('terminal'); setTermFocus(Date.now()) }} phone={variant === 'mobile'} />
          </div>
              </>
            )
          })()}
          </BesideSplit>
        </>
      )}
    </section>
  )
}

// The agent's name, typed over in its header: Enter keeps it, Escape or clicking away doesn't.
function NameInput({ value, onDone }) {
  const [v, setV] = useState(value)
  return (
    <input className="console-rename" autoFocus value={v} onChange={(e) => setV(e.target.value)} onFocus={(e) => e.target.select()}
      onKeyDown={(e) => { if (e.key === 'Enter') onDone(v.trim() && v.trim() !== value ? v.trim() : null); if (e.key === 'Escape') onDone(null) }}
      onBlur={() => onDone(null)} aria-label={t('New name')} />
  )
}

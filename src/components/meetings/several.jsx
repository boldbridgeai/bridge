import Icon from '../Icon.jsx'
import { api, refetch } from '../../api.js'
import { t } from '../../i18n/index.js'
import { Dialog } from './tools.jsx'

// Several meetings selected in a list (bulk.jsx), together. (Export… of them is exportall.jsx.)
//   Send to Chief of Staff: into its message box as mentions, as @ puts several there (Composer.jsx),
//     for a question of yours, and nothing is sent until you send it. More than AT_MAX are one
//     document attached instead (meetings.js forAgentsMany), which the agent reads as it needs
//     rather than taking every meeting in whole.
// Up to MANY at once, and it says so past that.

export const MANY = 20 // meetings.js MANY
export const AT_MAX = 10 // the meetings @ mentions at once (Composer.jsx TICK_MAX)
export const inOrder = (items) => [...items].sort((a, b) => new Date(a.startedAt) - new Date(b.startedAt))

// ---------- Send to Chief of Staff ----------
// Chief of Staff's main thread, started first if it isn't running (as Tools' Ask Chief of Staff
// does: tools/toolsapi.js askChief): its pane.
async function chiefPane() {
  const f = await api('/fleet')
  let pane = (f.agents.find((a) => a.chief && a.thread?.main) || f.agents.find((a) => a.chief))?.paneId || null
  if (!pane) pane = (await api('/chief/launch', { method: 'POST' })).paneId
  if (!pane) throw new Error(t("Chief of Staff couldn't start."))
  return pane
}
// A file as the message box mentions it (Composer.jsx mentionText): quoted when it has a space.
const atPath = (p) => (/\s/.test(p) ? `@"${p}"` : `@${p}`)
// Into Chief of Staff's message box (its draft, kept in this browser, which an open one takes at once:
// Composer.jsx listens for bridge-draft), after what's there, then Chief of Staff opens at its Chat.
// Each meeting as the file @ gives an agent, in the order they happened (one already there isn't put
// in twice); asOne: the one file of them all, attached. Nothing is sent. -> { n, asOne, missed }.
export async function toChief(items, { asOne = false } = {}) {
  const list = inOrder(items)
  if (list.length > MANY) throw new Error(t('Up to {max} meetings go to Chief of Staff at once, and {n} are selected. Clear a few first.', { max: MANY, n: list.length }))
  const pane = await chiefPane()
  const paths = []
  const files = []
  const missed = []
  if (asOne) {
    const r = await api('/meetings/many/for-agents', { method: 'POST', body: { ids: list.map((x) => x.id) } })
    files.push({ name: r.name, path: r.path, image: false, size: r.size })
  } else {
    for (const m of list) {
      try { paths.push((await api(`/meetings/${encodeURIComponent(m.id)}/for-agents`, { method: 'POST' })).path) } catch (e) { missed.push(t('{title}: {error}', { title: m.title, error: e.message })) }
    }
    if (!paths.length) throw new Error(missed.join(' · '))
  }
  const key = `cc-draft-${pane}`
  let d = { text: '', files: [] }
  try { d = { ...d, ...JSON.parse(localStorage.getItem(key) || 'null') } } catch { /* none kept */ }
  const words = [...new Set(paths)].map(atPath).filter((w) => !` ${d.text} `.includes(` ${w} `))
  if (words.length) d.text = `${d.text.trim() ? d.text.replace(/\s*$/, ' ') : ''}${words.join(' ')} `
  d.files = [...(d.files || []), ...files.filter((f) => !(d.files || []).some((x) => x.path === f.path))]
  try { localStorage.setItem(key, JSON.stringify(d)) } catch { throw new Error(t("This browser won't keep a message for Chief of Staff, so the meetings couldn't go in its message box.")) }
  window.dispatchEvent(new CustomEvent('bridge-draft', { detail: { pane } }))
  window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: pane, view: 'chat' } }))
  refetch('/fleet')
  // Its box, once it's there, with the caret after them, for the question.
  const end = Date.now() + 4000
  const caret = () => {
    const box = document.querySelector(`textarea[data-composer="${CSS.escape(pane)}"]`)
    if (box && box.value.length >= d.text.trimEnd().length) { box.focus({ preventScroll: true }); box.setSelectionRange(box.value.length, box.value.length); return }
    if (Date.now() < end) setTimeout(caret, 100)
  }
  setTimeout(caret, 50)
  return { n: asOne ? list.length : paths.length, asOne, missed }
}
// What it did, in words.
export function chiefPut({ n, asOne, missed = [] }) {
  const ok = asOne ? t("{n} meetings are attached to your message to Chief of Staff, as one document. Ask your question and send it.", { n })
    : n === 1 ? t("The meeting is in Chief of Staff's message box. Ask your question and send it.") : t("{n} meetings are in Chief of Staff's message box. Ask your question and send it.", { n })
  return missed.length ? `${ok} ${missed.length === 1 ? t("One couldn't go in: {why}", { why: missed[0] }) : t("{n} couldn't go in: {why}", { n: missed.length, why: missed.join(' · ') })}` : ok
}

// More than AT_MAX: one document attached instead, said first. Past MANY, it says to clear a few.
export function ChiefMany({ items, onClose, onSend }) {
  const n = items.length
  const over = n > MANY
  return (
    <Dialog title={t('Send {n} meetings to Chief of Staff', { n })} onClose={onClose}>
      <div className="mt-fix mt-confirm">
        {over
          ? <p className="error-text small" role="alert">{t('Up to {max} meetings go to Chief of Staff at once, and {n} are selected. Clear a few first.', { max: MANY, n })}</p>
          : <p>{t("That's more than Chief of Staff takes one by one ({max} at most), so they go in as one document attached to your message: a contents list, then each meeting's summary, notes and transcript. It reads the parts it needs.", { max: AT_MAX })}</p>}
        <p className="muted small">{t('Nothing is sent until you ask your question and send it.')}</p>
        <div className="mt-dialog-acts">
          <button type="button" className="ghost-btn" onClick={onClose} autoFocus>{t('Cancel')}</button>
          {!over && <button type="button" className="btn small primary" onClick={() => { onClose(); onSend() }}><Icon name="paperclip" size={12} /> {t('Attach as one document')}</button>}
        </div>
      </div>
    </Dialog>
  )
}

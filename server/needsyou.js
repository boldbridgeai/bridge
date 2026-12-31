// What needs you on this computer, for the needs-you inbox (src/components/NeedsYou.jsx): agents
// asking for permission or asking a question (the Chief of Staff's questions among them), runs that
// failed (a cloud agent's, one stopped at a usage limit, or one Bridge AI couldn't reopen after it
// restarted, with Try Again), and finished work to look over. Your
// other devices send theirs with their agents (machines.js summary), so the inbox lists everything
// that waits on you, wherever it runs, and each one is answered on the device it's on.
//
// An item is one wait: an agent's pane and its state counter (seq), which moves on whenever the
// agent stops waiting or starts again. So an answer is only ever typed into the question it was
// given for (checked against the question on its screen, as a notification's buttons are), and an
// item you clear stays cleared until that agent has something new.
//
// Each item says when you were last on its agent, its project and its space (seen, engaged.js), and
// from that and since when it has waited, when it or you were last active on it (active): what
// needs you now comes first, and what has been quiet for days is folded and not counted
// (shared/focus.js says how).
//
// Kept in the cache folder (needs-you.json): what you cleared, and since when each item has waited.
import fs from 'node:fs'
import path from 'node:path'
import { cacheFile, writeFileAtomic } from './paths.js'
import { question, pick, MORE } from './notify.js'
import { askRead } from './askread.js'
import { shown, hasUnseen } from '../shared/unseen.js'
import { preview } from './transcripts.js'
import { latest, rank } from '../shared/focus.js'
import { detectLimitOrOffline } from '../shared/router.js'
import { agentName } from '../shared/agentname.js'

const FILE = cacheFile('needs-you.json')
const MAX = 60
const base = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || ''
// Cut at a whole word: an agent's last message never ends in half of one ("…on your list, fr…").
const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); if (t.length <= n) return t; const c = t.slice(0, n); return `${(c.slice(0, c.lastIndexOf(' ')) || c).replace(/[\s,;:.-]+$/, '')}…` }

// What the inbox calls an agent, as every list does (shared/agentname.js), a Chief of Staff thread
// with its topic; and the project it works on.
export const nameOf = (a) => (a.chief ? (a.thread && !a.thread.main ? `Chief of Staff · ${a.thread.name}` : 'Chief of Staff')
  : agentName(a))
export function projectOf(a) {
  if (a.cloud) return a.cloud.repo ? base(a.cloud.repo) : null
  if (a.chief || a.plainChat) return null
  return base(a.worktree?.repo) || base(a.cwd) || null
}

// One agent's item, or null. q: what it's asking (notify.question, or its own words for a cloud
// agent or a question Codex asked); p: its last message (transcripts.preview).
// held: a message that waits to go to it, or came back (queue.js stuck): an item of its own, beside what else it has.
export function itemOf(a, { q = null, p = null, handoff = null, held = null } = {}) {
  if (!a?.paneId || a.shellTab || a.kind === 'shell') return null
  // The Slack Bot's answering agents: what they answered waits in Needs You as itself (frontdesk.js).
  if (a.helper?.list) return null
  const agent = {
    title: nameOf(a), kind: a.kind, kindLabel: a.kindLabel || a.kind, chief: !!a.chief, project: projectOf(a),
    branch: a.cloud?.branch || a.worktree?.branch || null, account: a.account || null, model: a.model || null,
    cloud: a.cloud ? a.cloud.label : null, workspace: a.workspace || null,
  }
  const head = { id: `${a.paneId}@${a.seq ?? 0}`, paneId: a.paneId, seq: a.seq ?? 0, agent }
  if (held) return { ...head, id: `${a.paneId}@held-${held.id}`, type: 'question', held: true, text: clip(held.back ? held.why : `A message is waiting to go to it: ${String(held.why || '').replace(/[.]$/, '')}. Open it to answer, or to send the message anyway.`, 400), about: clip(held.text, 200) || null }
  // (Not back since Bridge AI restarted: one wait however often that's tried, so its own id.)
  if (a.cantReopen) return { ...head, id: `${a.paneId}@reopen`, type: 'failed', reopen: true, text: `It couldn't be reopened after Bridge AI restarted. ${a.cantReopen}` }
  if (a.status === 'blocked') {
    if (a.cloud) {
      // Allowed from here only with all of what it would do on show (whole), and only that (qid).
      const { text: does, key } = a.cloud.allows || {}
      const whole = a.cloud.canApprove && key && does.length <= 2000 && !hasUnseen(does) ? does : null
      return { ...head, type: a.cloud.canApprove ? 'permission' : 'question', text: clip(shown(a.cloud.ask), 300) || null, about: whole || (does ? clip(shown(does), 100) : null), whole, answers: whole ? [{ n: 'approve', title: a.cloud.approveLabel || 'Approve' }] : null, qid: whole ? key : null, pr: a.cloud.prUrl || null }
    }
    if (a.asking) return { ...head, type: 'question', text: clip(a.asking.title, 300), count: a.asking.count || 1 }
    // What it's about: all of it (whole), which its Yes goes under, or else its first line, to open.
    const [ask, ...rest] = String(q?.text || '').split('\n')
    const about = q?.whole || rest.filter((l) => l !== MORE).map((l) => clip(l, 300)).join('\n')
    return { ...head, type: q?.permission ? 'permission' : 'question', text: ask ? clip(ask, 300) : null, about: about || null, whole: q?.whole || null, answers: q?.simple?.map((o) => ({ n: o.n, title: o.title, ...(o.no ? { no: true } : {}) })) || null, qid: q?.id || null }
  }
  if (a.status !== 'done' && !handoff?.exhausted) return null
  if (a.cloud?.failed) return { ...head, type: 'failed', text: clip(a.cloud.error, 300) || null, pr: a.cloud.prUrl || null }
  const said = clip(p?.text, 300)
  if (handoff?.exhausted) {
    const tried = Array.isArray(handoff.triedLabels) && handoff.triedLabels.length ? handoff.triedLabels : (handoff.tried || [])
    const suffix = handoff.stays ? `This space stays on ${handoff.stays}, so it wasn't moved to another account` : tried.length ? `Auto-handoff exhausted (tried: ${tried.join(' → ')})` : 'Auto-handoff exhausted'
    const combined = clip([said || handoff.reason || 'Stopped at limit', suffix].filter(Boolean).join(' · '), 300)
    return {
      ...head, type: 'failed', limit: handoff.trigger !== 'offline', ...(handoff.trigger === 'offline' ? { offline: true } : {}),
      text: combined, autoHandoff: { exhausted: true, why: handoff.why || 'exhausted', tried },
    }
  }
  const hit = detectLimitOrOffline(said)
  if (hit) return { ...head, type: 'failed', limit: hit.kind === 'limit', ...(hit.kind === 'offline' ? { offline: true } : {}), text: said }
  // (Its turn is over, but not what it started: not finished yet, still.js.)
  if (a.still) return null
  return { ...head, type: 'review', text: said || null, pr: a.cloud?.prUrl || null }
}

// An account whose sign-in ended, from the first of its agents that says so.
export function signInItem(a) {
  const { account, label, color, since, others, out } = a.signIn
  return {
    ...itemOf({ ...a, status: 'done', cloud: null }, {}), id: `signin:${account}@${Date.parse(since)}`, type: 'signin', pr: null,
    // (out: its own check says so too; else only the agent does.)
    text: a.signIn.own ? `${label} is signed out` : out ? `${a.kindLabel || a.kind} is signed out of ${label}` : `${a.kindLabel || a.kind} says to sign in to ${label} again`, signIn: { kind: a.kind, account, label, color, agents: others + 1, out: !!out },
  }
}

// Most urgent first: what needs you now before what has gone quiet, each by how much it holds up
// (a permission or a question stops an agent, then a failed run, then finished work) and how
// recently it or you were active on it (shared/focus.js). newest: by when each began, newest first.
export const urgent = (i) => i.type === 'permission' || i.type === 'question' || i.type === 'signin'
export function order(items, by = 'urgent') {
  const at = (i) => Date.parse(i.since || 0) || 0
  return by === 'newest' ? [...items].sort((x, y) => at(y) - at(x)) : rank(items)
}

// What a device on an older Bridge AI says about its agents (no items of its own): who waits on
// you, with nothing to answer from here (opening it does), and what finished.
export function fromAgents(agents) {
  return (Array.isArray(agents) ? agents : []).map((a) => (a?.status === 'blocked' || a?.status === 'done'
    ? { id: `${a.paneId}@old`, paneId: a.paneId, seq: null, type: a.status === 'blocked' ? 'question' : 'review', text: null, answers: null, agent: { title: a.name || nameOf(a), kind: a.kind, kindLabel: a.kindLabel || a.kind, chief: !!a.chief, project: null } }
    : null)).filter(Boolean)
}

// Memory's To Keep (projmemory.js review): one quiet item with how many wait, low urgency, folded
// with what has gone quiet, opening To Keep; never one per proposal, and never a notification.
export const memoryItem = (count) => (Number(count) > 0 ? { id: 'memory', type: 'memory', count: Number(count) } : null)

// engaged: engaged.js's, for when you were last on each agent (none: nothing known).
// heldFor: the messages that wait too long for their agent, of those in fleet (queue.js stuck).
export function make({ rt, fleet, engaged = null, exhaustedOf = null, heldFor = null }) {
  let kept = { cleared: [], since: {} }
  try { const d = JSON.parse(fs.readFileSync(FILE, 'utf8')); kept = { cleared: Array.isArray(d.cleared) ? d.cleared : [], since: d.since && typeof d.since === 'object' ? d.since : {} } } catch { /* none yet */ }
  let timer = null
  const save = () => { clearTimeout(timer); timer = setTimeout(() => { try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); writeFileAtomic(FILE, JSON.stringify(kept)) } catch { /* next change */ } }, 500); timer.unref?.() }

  // What a waiting agent asks, read from its screen: kept for its wait, and looked at again every
  // few seconds (sooner while there's nothing to read yet: its screen may still be drawing).
  const asked = new Map() // `${paneId}@${seq}` -> { at, q }
  const said = new Map() // `${paneId}@${seq}` -> its last message, once it's done (it says no more until it starts again)
  async function questionOf(a) {
    if (a.cloud || a.asking) return null
    const key = `${a.paneId}@${a.seq}`
    const hit = asked.get(key)
    if (hit && Date.now() - hit.at < (hit.q ? 5000 : 1500)) return hit.q
    let q = null
    try { q = question(await askRead(rt, a.paneId)) } catch { /* gone */ }
    asked.set(key, { at: Date.now(), q })
    return q
  }

  // The waits answered from here (`${paneId}@${seq}`): off the list at once, however long the
  // agent's screen takes to redraw (a terminal on Windows can take a while). A new question shows: in a
  // new wait (its seq), or in the same one, asked the moment the last was answered.
  const answered = new Map() // `${paneId}@${seq}` -> the question answered (its id)
  let last = { at: 0, said: null, p: null }
  let gen = 0 // a look begun before an answer isn't kept after it
  // { items, unsure }: unsure, what isn't among them may still wait on you (herdr isn't answering, an agent is
  // still being reopened, or there are more than fit), so nobody takes that for answered.
  async function build() {
    const f = await fleet()
    if (f.down) return { items: [], unsure: true }
    const out = []
    const live = new Set((f.agents || []).map((a) => `${a.paneId}@${a.seq}`))
    for (const k of answered.keys()) if (!live.has(k)) answered.delete(k)
    const signIns = new Set()
    const waits = new Map((heldFor?.(f.agents || []) || []).map((x) => [x.a.paneId, x]))
    for (const a of f.agents || []) {
      if (a.cantReopen) { const it = itemOf(a); if (it) out.push({ ...it, seen: engaged?.of(a) || null }); continue }
      // Its account's sign-in ended (signins.js): one item for the account, however many wait on it.
      if (a.signIn && a.helper?.list) continue
      if (a.signIn) {
        if (!signIns.has(a.signIn.account)) out.push({ ...signInItem(a), seen: engaged?.of(a) || null })
        signIns.add(a.signIn.account)
        continue
      }
      const handoff = exhaustedOf?.(a.paneId) || null
      const held = waits.get(a.paneId) ? itemOf(a, { held: waits.get(a.paneId) }) : null
      if (held) out.push({ ...held, seen: engaged?.of(a) || null })
      if (a.status !== 'blocked' && a.status !== 'done' && !handoff?.exhausted) continue
      const q = a.status === 'blocked' ? await questionOf(a) : null
      if (a.status === 'blocked' && answered.has(`${a.paneId}@${a.seq}`)) {
        if (!q?.id || q.id === answered.get(`${a.paneId}@${a.seq}`)) continue
        answered.delete(`${a.paneId}@${a.seq}`)
      }
      let p = null
      if ((a.status === 'done' || handoff?.exhausted) && !a.cloud) {
        const key = `${a.paneId}@${a.seq}`
        if (!said.has(key)) { try { said.set(key, preview(a)) } catch { said.set(key, null) } }
        p = said.get(key)
      }
      const it = itemOf(a, { q, p, handoff })
      if (it) out.push({ ...it, seen: engaged?.of(a) || null })
    }
    const ids = new Set(out.map((i) => i.id))
    const now = new Date().toISOString()
    let dirty = false
    for (const i of out) if (!kept.since[i.id]) { kept.since[i.id] = now; dirty = true }
    // (One Bridge AI is still reopening, or couldn't, hasn't stopped waiting: what was cleared of its stays cleared.)
    const away = new Set((f.agents || []).filter((a) => a.reopening || a.cantReopen).map((a) => a.paneId))
    // (Nor has one that was cleared, and so is seen, until it does something new: its seq.)
    const over = (k) => !ids.has(k) && !live.has(k) && !away.has(k.slice(0, k.lastIndexOf('@')))
    for (const k of Object.keys(kept.since)) if (over(k)) { delete kept.since[k]; dirty = true }
    const cleared = kept.cleared.filter((k) => !over(k))
    if (cleared.length !== kept.cleared.length) { kept.cleared = cleared; dirty = true }
    for (const m of [asked, said]) for (const k of m.keys()) if (!ids.has(k)) m.delete(k)
    if (dirty) save()
    const all = order(out.filter((i) => !kept.cleared.includes(i.id)).map((i) => ({ ...i, since: kept.since[i.id], active: latest(kept.since[i.id], i.seen?.you, i.seen?.project, i.seen?.space) })))
    return { items: all.slice(0, MAX), unsure: all.length > MAX || (f.agents || []).some((a) => a.reopening) }
  }
  // This computer's items. Asked for by the inbox, the top bar and your other devices at once, so
  // one look serves them all for a moment.
  function look() {
    if (last.p) return last.p
    if (last.said && Date.now() - last.at < 1000) return Promise.resolve(last.said)
    const g = gen
    last.p = build().then((x) => { if (g === gen) last = { at: Date.now(), said: x, p: null }; return x }, (e) => { if (g === gen) last.p = null; throw e })
    return last.p
  }
  const items = () => look().then((x) => x.items)
  const forget = () => { gen++; last = { at: 0, said: null, p: null } }
  // Answered some other way (in its Chat): what it asks now is read again, not kept from before.
  const again = (paneId) => { for (const k of asked.keys()) if (k.startsWith(`${paneId}@`)) asked.delete(k); forget() }

  // An answer from the inbox: one of the question's simple answers, typed if it still asks that.
  // A cloud agent's call or plan is allowed with its own provider (cloud.js).
  async function answer({ paneId, seq, qid, n, shown: had }) {
    forget()
    if (!paneId || !qid || n == null) return { ok: false, why: 'changed' }
    const r = await pick(String(paneId), { seq: seq == null ? null : Number(seq), qid: String(qid), n: String(n), shown: typeof had === 'string' ? had : null })
    if (r.ok && seq != null) answered.set(`${paneId}@${Number(seq)}`, String(qid))
    again(paneId) // (it may ask the next thing already)
    return r
  }
  // Cleared: finished work you've looked at, or a failed run you've dealt with. It comes back
  // only when that agent has something new, or by what this gives back (Undo).
  function clear(id) {
    forget()
    const k = String(id || '')
    if (k && !kept.cleared.includes(k)) { kept.cleared.push(k); save() }
    return () => { forget(); kept.cleared = kept.cleared.filter((x) => x !== k); save() }
  }
  const isCleared = (a) => kept.cleared.includes(`${a.paneId}@${a.seq ?? 0}`)
  return { items, look, again, answer, clear, forget, isCleared }
}

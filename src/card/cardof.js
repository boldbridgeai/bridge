// What the one card shows, worked out from what the app already knows (Card.jsx draws it): the same
// for the menu bar's card (window.jsx) and a phone's (Phone.jsx), and nothing here asks for anything.
//
//   calls   /api/calls: the recording, a call that started, the meetings next (a Mac's calendar), Focus
//   needs   /api/needs-you, counted and ordered by the one rule (shared/focus.js)
//   map     /api/agent-map: every computer's agents, with what each is doing and since when
//   jobs    /api/tools/jobs: the tools' long jobs
//   quota   /api/quota: a plan about to run out is said, one that isn't never is
//   kinds   /api/agent-kinds: the agents there are to start, asked only when none is there
import { needsOf, isQuiet, ASKS } from '../../shared/focus.js'
import { plainOf } from '../../shared/excerpt.js'
import { agentName } from '../../shared/agentname.js'

export const LOST = 3 // looks that fail one after another before what's shown is called old
export const CLOSE = 10 // a plan's limit is said from here down (percent left), as its own red begins
const MIN = 60_000

// An item of what needs you, by the computer it's on too (two computers number their agents alike).
export const uidOf = (i) => `${i.machine || 'here'}|${i.id}|${i.qid || ''}`
// ...and as it stands now: one answered goes at once, and the same agent asking again is back.
export const nowOf = (i) => `${uidOf(i)}|${i.seq ?? i.since ?? ''}`

// How one thing that needs you can be answered from a small view, by the inbox's own rules
// (NeedsYou.jsx), and one more: a Yes only with all of what it's about on show. That's `all`, which the
// computer gives only when it's certain its screen shows the whole of it (questionParse.js wholeOf); a
// command it can't show whole (too long, cut short, or from an older Bridge AI) is read where the agent
// is, and only a No is taken here.
//   off    its computer is offline                    open   only where it asks (with `no`, turned down here)
//   again  it couldn't be reopened: Try Again         pick   its answers, under all of what it's about
//   reply  in words
// cut: what it's about doesn't all show here, so it's read in the agent's own view.
// (A plain No, which lets nothing happen: the computer says which it is; one from before that, by its word.)
const NO = /^(?:no|deny|cancel|reject|decline)$/i
export const isNo = (o) => o?.no === true || (o?.no === undefined && NO.test(String(o?.title || '').trim()))
export function howTo(it) {
  if (it.online === false) return { how: 'off' }
  if (it.reopen) return { how: 'again' }
  if (it.old || it.held || it.type === 'signin') return { how: 'open' }
  if (it.answers?.length) {
    const about = it.type === 'permission' || !!it.about || /…$/.test(it.text || '')
    if (!about) return { how: 'pick', all: null }
    if (it.whole) return { how: 'pick', all: it.whole }
    return { how: 'open', no: it.answers.find(isNo) || null, cut: true }
  }
  return it.type === 'failed' || (it.type === 'question' && !it.qid) ? { how: 'reply' } : { how: 'open', cut: it.type === 'permission' }
}

// (An agent's name and doing are as its own computer sent them: what isn't words is left out.)
const str = (x) => (typeof x === 'string' ? x : '')

// At work on one computer: working, or its turn over while its subagents still work.
const busy = (a) => a.status === 'working' || (a.subagents?.count > 0 && (a.status === 'done' || a.status === 'idle'))
function workingOf(map) {
  const devices = map?.devices || []
  return devices.filter((d) => d.online).flatMap((d) => (d.agents || []).filter(busy).map((a) => ({
    id: `${d.id || 'here'}|${a.paneId}`, paneId: a.paneId, machine: d.id || null,
    // Which computer, for one on another (so only with more than one): what's on this one says none.
    device: d.id ? d.name : null,
    kind: str(a.kind), name: str(a.name) || str(agentName(a)) || 'Agent',
    doing: str(a.doing?.tool) || plainOf(a.doing?.text) || (a.subagents?.count ? plainOf(a.subagents.items?.[0]?.title) : '') || '',
    since: Date.parse(a.statusSince || a.since || '') || null,
  })))
}

// The meeting that's on, else the next (not with Focus on); never the one being recorded. events: a
// calendar's, as /api/calls or /api/calendar gives them.
export function meetingOf(events, { rec = null, focus = false, now = Date.now() } = {}) {
  const list = (Array.isArray(events) ? events : []).filter((m) => m?.start && Date.parse(m.end) > now && !m.allDay && !m.canceled && m.response !== 'declined' && !(rec && m.title === rec.title))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  return list.find((m) => Date.parse(m.start) <= now) || (focus ? null : list[0] || null)
}

// usage: the plan new agents start on, as Status has it (StatusMenu.jsx usageOf): { name, tight }.
const limitOf = (usage, time) => (usage?.tight && usage.tight.pct < CLOSE ? { name: usage.name, pct: usage.tight.pct, model: usage.tight.model ? usage.tight.label : null, resets: usage.tight.resetsAt ? time(usage.tight.resetsAt) : null } : null)

// With no agent waiting: the first thing that something else asks, to name it (Card.jsx askWords).
const askOf = (needs) => { const kind = ASKS.find((k) => needs?.[k]?.length); return kind ? { kind, it: needs[kind][0] } : null }
const NO_JOBS = []
// gone: what was just answered here, off the card at once (nowOf). rec: this page's own recording (a
// phone's), before the computer's. lost: how many looks at what needs you have failed since the last that
// came. Not known is never "nothing": check says it's being asked, couldn't be, or is from a while ago (heard).
// lostCalls: the same of the recording, whose time isn't known then. phone: a call's question is over the phone's page already (CallPrompt).
export function cardOf({ calls = null, needs = null, map = null, jobs = null, usage = null, kinds = null, rec = null, focus = null, gone = null, phone = false, lost = 0, heard = 0, lostCalls = 0, now = Date.now(), time = (x) => new Date(x).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }) {
  const quietly = focus ?? calls?.focus === true
  const c = needs ? needsOf(needs, now) : { items: [], total: 0 }
  const items = c.items.filter((i) => !gone?.has(nowOf(i)))
  const r = rec || calls?.recording || null
  const p = phone ? null : calls?.prompt || null
  const working = workingOf(map)
  const running = Array.isArray(jobs?.running) ? jobs.running : NO_JOBS
  const meeting = meetingOf(calls?.next, { rec: r, focus: quietly, now })
  const others = c.total - c.items.length // what other apps, bots and devices ask, and Home's tasks
  // Finished work to look over, as the bar's chip counts it (App.jsx), and not with Focus on.
  const review = quietly ? 0 : (needs?.items || []).filter((i) => i?.type === 'review' && i.online !== false && !isQuiet(i, now) && !gone?.has(nowOf(i))).length
  // The first day: no agent anywhere, nor one to start here. Setting one up comes first then, in place of
  // the box and New Agent, which could only lead there; a recording needs none, nor do the other actions.
  const none = !!map && !(map.devices || []).some((d) => d.agents?.length)
  const first = !!needs && none && Array.isArray(kinds) && kinds.length === 0
  // The meetings to come, as the menu has them, whose Join and Take Notes aren't on the card now (⋯ has them).
  const coming = (Array.isArray(calls?.next) ? calls.next : []).filter((m) => m?.id && Date.parse(m.end) > now && (!quietly || Date.parse(m.start) <= now))
  return {
    needs: { items: items.map((i) => ({ ...i, uid: uidOf(i), device: i.machine ? str(i.device) || null : null, agent: { ...i.agent, title: i.agent?.title || 'Agent' } })), more: others, ask: items.length ? null : askOf(needs), total: items.length + others, review },
    check: needs ? (lost >= LOST ? 'old' : null) : lost ? 'failed' : 'first', heard: heard || now,
    // Your other computers that can't be heard: what waits on them isn't known either.
    away: (needs?.devices || []).filter((d) => d?.id && d.online === false && !d.notLetIn).map((d) => String(d.name || '')).filter(Boolean),
    recording: r, recOld: !rec && lostCalls >= LOST, call: r ? null : p, meeting, working,
    // (null: it can't say how far it's got.)
    jobs: running.map((j) => ({ id: j.id, name: j.files?.length ? `${j.name} · ${j.files.length > 1 ? j.files.length : j.files[0]}` : j.name, fraction: j.fraction != null ? j.fraction : j.total > 1 ? j.done / j.total : null })),
    awake: jobs?.awake === true, later: coming.filter((m) => !(meeting && !(p && !r) && m.id === meeting.id && near(m, now))),
    limit: limitOf(usage, time), focus: quietly, first, calendarOff: !quietly && ['access', 'setup'].includes(calls?.calendar),
    calendarOut: !quietly && !meeting && calls?.calendar === 'error',
  }
}
// How soon a meeting is worth its buttons: on now, or in the next ten minutes.
export const near = (m, now = Date.now()) => Date.parse(m.start) - now <= 10 * MIN

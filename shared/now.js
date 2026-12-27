// What Home's Now tile shows: one answer, worked out on the computer (server/index.js /api/home), so a
// phone and the computer's window show the same. The first of these that holds:
//   1. a meeting recording: its time, the last thing said, Ask about it, Stop;
//   2. a meeting within 30 minutes (or on now, not recording): when, its title, who's coming, Prep
//      me, Record, Join;
//   3. an agent stopped on you for more than 10 minutes: its question, answered in place;
//   4. otherwise: the next meeting, what's working, and Plan my day (with no to-do open to plan,
//      Start an agent and Take notes instead).
// It changes what it shows, never the order or size of other tiles. calendar: whether there's a
// calendar to read ('ok'), or why not: not read yet ('unread'), macOS doesn't let Bridge AI see it
// ('access'), the last read failed ('error'), none connected ('setup'), or none here ever ('none').
// Only with none connected does the quiet Now say to connect one, asking for nothing.
export const SOON = 30 * 60e3
export const STUCK = 10 * 60e3

const t = (v) => Date.parse(v || '') || 0

// recording: { id, title, startedAt, status, said: { text, who } } or null; events: today's and
// tomorrow's ({ id, title, start, end, join, attendees, attendeeCount }); waits: what needs you
// (Home's items, group 'needs', with their uid and since), in focus order; working: the agents at
// work ({ title, tab, workspace, project }); todos: how many of your to-dos are open.
export function nowOf({ at = Date.now(), recording = null, events = [], waits = [], working = [], todos = 0, calendar = 'ok' } = {}) {
  if (recording) {
    return { show: 'recording', meeting: { id: recording.id, title: recording.title || 'Meeting', startedAt: recording.startedAt || null, paused: recording.status === 'paused', said: recording.said || null } }
  }
  const live = (events || []).filter((e) => !e.allDay && !e.canceled && e.response !== 'declined' && t(e.end) > at)
    .sort((a, b) => t(a.start) - t(b.start))
  const soon = live.find((e) => t(e.start) - at <= SOON)
  if (soon) return { show: 'soon', event: eventOf(soon), on: t(soon.start) <= at }
  const stuck = (waits || []).find((i) => i.kind === 'agent' && (i.type === 'question' || i.type === 'permission') && i.online !== false && at - t(i.since || i.at) > STUCK)
  if (stuck) return { show: 'stuck', id: stuck.id, machine: stuck.machine || null }
  const next = live[0] || null
  const upcoming = live.slice(0, 4).map(eventOf)
  return {
    show: 'quiet',
    next: next ? upcoming[0] : null,
    upcoming,
    moreCount: Math.max(0, live.length - upcoming.length),
    working: (working || []).slice(0, 3).map((a) => ({ title: nameOf(a).slice(0, 80), project: a.project ? String(a.project).slice(0, 60) : null })),
    workingCount: (working || []).length,
    waiting: (waits || []).length,
    todos,
    calendar,
  }
}
// An agent's name: its title, else its tab's (one only numbered isn't a name), else its space's.
const nameOf = (a) => String(a.title || (/^\d+$/.test(String(a.tab || '')) ? '' : a.tab) || a.workspace || '')
const eventOf = (e) => ({
  id: e.id || null, title: String(e.title || '').slice(0, 200) || 'Meeting', start: e.start || null, end: e.end || null,
  join: /^https:\/\//i.test(e.join || '') ? e.join : null,
  people: [].concat(e.attendees || []).slice(0, 8).map((p) => String(p?.name || p?.email || p || '').slice(0, 60)).filter(Boolean),
  count: Number(e.attendeeCount) || [].concat(e.attendees || []).length || 0,
})

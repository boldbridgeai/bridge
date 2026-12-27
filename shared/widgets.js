// Widgets you make (Home's Make Your Own): a short JSON file, <data>/widgets/<id>.json, that Bridge AI
// draws from its own parts (a number, a list, a chart, some text or a button). A widget is data, not
// code: nothing in it is ever run, drawn as markup or used as an address, but an https link that
// opens in your browser. It's checked against this schema before it's drawn or kept (clean()):
// anything else in the file is dropped, and each string is cut to its length.
//
//   title (28 characters), icon and color (from Bridge AI's own lists), kind (live, agent or button),
//   view (number, list, chart, text or button), size [w, h];
//   reads: one source of Bridge AI's own (SOURCES), by name, with its arguments;
//   refresh: how often a Live one reads again (every, in minutes), or when an Agent one runs
//     (schedule, in words: "weekdays at 8:00"). Never which model: an Agent widget runs on the model
//     you pick for quick jobs (Models for Each Task › Titles and tidy-ups), with its tools off, so a
//     widget from a file can't send what it reads somewhere you didn't pick;
//   prompt: an Agent one's prompt (what the model is asked each time) or a Button's words to Chief
//     of Staff;
//   fields: which of the source's fields go where (title, meta, badge, value, label; the link is
//     always the source's own link field, an https address);
//   buttons: up to two, each naming what it does (DOES): open the row's link, open one of Tools'
//     tools (a Button's, by its id: its form, with nothing picked), or a prompt to Chief of Staff, a
//     merge, Fix the Checks or an agent on an issue, each of which asks first, every time (asks is
//     Bridge AI's to say, never the file's);
//   from: the words it was made from.
//
// Three kinds: Live reads what Bridge AI reads itself, with no model, free to keep fresh; Agent runs
// your prompt on a schedule (a Scheduled Routine underneath), on your model for quick jobs; Button
// sends its words to Chief of Staff, or opens a tool, when you press it.

export const ID = /^[a-z0-9][a-z0-9-]{0,39}$/
import { TOOLS } from '../src/tools.js'

export const KINDS = ['live', 'agent', 'button']
export const VIEWS = ['number', 'list', 'chart', 'text', 'button']
export const COLORS = ['blue', 'indigo', 'purple', 'red', 'orange', 'pink', 'green', 'teal', 'gray']
// Bridge AI's own icons a widget may have (src/components/Icon.jsx draws them).
export const ICONS = ['issue', 'git-merge', 'branch', 'list', 'bar-chart', 'trend', 'gauge', 'bell', 'calendar', 'mic', 'file', 'doc', 'image', 'type', 'link', 'phone', 'screen', 'repeat', 'sparkle', 'helm', 'terminal', 'layers', 'mail', 'grid', 'star', 'user', 'users', 'archive', 'search', 'keyboard', 'bot', 'chat', 'home', 'clock', 'check', 'alert', 'flag', 'folder', 'toolbox', 'cloud', 'sun', 'bulb', 'tag']
// The longest each string may be.
export const LIMITS = { title: 28, from: 240, prompt: 600, label: 14, schedule: 60, arg: 80, cell: 120, text: 400 }

// What a widget can read: Bridge AI's own (what it reads itself, with no model) or an MCP server
// you added. Each with what it reads in words (shown before you add one, and on its tile's menu),
// its arguments (each a list to pick from, or a few words), its fields (what each row has), and
// link: the field with the row's https address. via: what it goes through, for what's said when it
// can't (gh not installed or signed out). Mail isn't one: it's read only when you name a thread.
export const SOURCES = {
  agents: { says: 'Your agents on this computer, and what each is doing', args: { only: ['all', 'working', 'waiting'] }, fields: ['title', 'project', 'status', 'doing'], count: 'agents' },
  needs: { says: 'What waits on you: questions, permissions and failed runs', args: {}, fields: ['title', 'agent', 'kind', 'since'], count: 'things need you on this computer' },
  meetings: { says: 'Your meetings, with their notes and action items', args: { days: ['1', '7', '30'] }, fields: ['title', 'when', 'items', 'notes'], count: 'meetings' },
  calendar: { says: 'Your calendar, read-only', args: { days: ['1', '2', '7'] }, fields: ['title', 'start', 'people', 'join'], link: 'join', count: 'meetings' },
  'pull-requests': { says: 'Pull requests, through gh', via: 'gh', args: { which: ['review', 'mine', 'agents'], repo: 'text' }, fields: ['title', 'repo', 'number', 'checks', 'author', 'branch', 'url'], link: 'url', count: 'pull requests' },
  issues: { says: 'Issues assigned to you, through gh', via: 'gh', args: { repo: 'text' }, fields: ['title', 'repo', 'number', 'labels', 'url'], link: 'url', count: 'issues' },
  usage: { says: 'What your models cost, from Usage Across Every Provider', args: { days: ['1', '7', '30'] }, fields: ['provider', 'cost', 'tokens'], count: 'dollars' },
  files: { says: 'Files you opened lately in Studio', args: {}, fields: ['name', 'folder', 'changed'], count: 'files' },
  todos: { says: 'Your to-dos, from your meetings and Reminders', args: {}, fields: ['title', 'due', 'meeting'], count: 'to-dos' },
  routines: { says: 'Your Scheduled Routines and how each last ran', args: {}, fields: ['name', 'next', 'last', 'status'], count: 'routines' },
  mcp: { says: 'An MCP server you added', via: 'mcp', args: { server: 'text', tool: 'text', input: 'text' }, fields: ['title', 'meta', 'value', 'url'], link: 'url', count: 'results' },
}
// What a button does. open: the row's link (https only), in your browser, asking nothing. The rest
// change or send something, so each asks first, every time, saying what it will do (a merge names
// the repo, the branch and the commit). on: the sources whose rows it acts on (none: the widget).
export const DOES = {
  open: { asks: false, on: null },
  // tool: a Button's, opening one of Tools' tools (by its id) with nothing picked: it runs only from
  // its own form's button, so opening it asks nothing.
  tool: { asks: false, on: null },
  chief: { asks: true, on: null },
  merge: { asks: true, on: ['pull-requests'] },
  fix: { asks: true, on: ['pull-requests'] },
  agent: { asks: true, on: ['issues'] },
}
export const FIELD_SLOTS = ['title', 'meta', 'badge', 'value', 'label', 'link']

const str = (v, n) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')
  // Control characters and invisible ones (a tag character a model reads that nobody sees) go.
  .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁯﻿]|[\u{e0000}-\u{e007f}]/gu, ' ')
  .replace(/\s+/g, ' ').trim().slice(0, n)
// A number from anything, or NaN: an object with no prototype can't be made one, and Number throws.
const num = (v) => { try { return Number(v) } catch { return NaN } }
const int = (v, lo, hi, d) => { const n = Math.round(num(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d }
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null)
// An address that may be opened: https only, with no name or password in it, else null.
export function httpsOf(v) {
  const s = str(v, 2000)
  if (!/^https:\/\//i.test(s)) return null
  try { const u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null } catch { return null }
}

// A source's arguments: only its own, each one of its list or a few words.
function argsOf(source, raw) {
  const def = SOURCES[source]?.args || {}
  const o = obj(raw) || {}
  const out = {}
  for (const [k, allow] of Object.entries(def)) {
    const v = str(o[k], LIMITS.arg)
    if (!v) continue
    if (Array.isArray(allow)) { if (allow.includes(v)) out[k] = v } else out[k] = v
  }
  return out
}

// A widget as it may be drawn or kept, or null when it isn't one. words: what it was made from, when
// that's said apart (the maker's answer carries the request it was asked).
export function clean(x, words = null) {
  const o = obj(x)
  if (!o) return null
  const kind = KINDS.includes(o.kind) ? o.kind : o.kind === 'action' ? 'button' : 'live'
  let view = VIEWS.includes(o.view) ? o.view : kind === 'button' ? 'button' : 'list'
  if (kind === 'button') view = 'button'
  if (kind === 'agent' && view === 'button') view = 'text'
  const reads = obj(o.reads)
  const source = typeof reads?.source === 'string' && Object.hasOwn(SOURCES, reads.source) ? reads.source : typeof o.reads === 'string' && Object.hasOwn(SOURCES, o.reads) ? o.reads : null
  const w = {
    title: str(o.title, LIMITS.title) || 'My widget',
    icon: ICONS.includes(o.icon) ? o.icon : 'sparkle',
    color: COLORS.includes(o.color) ? o.color : 'blue',
    kind,
    view,
    size: [int(o.size?.[0], 1, 4, view === 'list' || view === 'text' || view === 'chart' ? 2 : 1), int(o.size?.[1], 1, 3, view === 'list' ? 2 : 1)],
    reads: source && kind !== 'button' ? { source, args: argsOf(source, reads?.args) } : null,
    refresh: null,
    prompt: str(o.prompt, LIMITS.prompt),
    fields: {},
    buttons: [],
    from: str(words ?? o.from, LIMITS.from),
  }
  // A list, text or chart needs two columns.
  if (['list', 'text', 'chart'].includes(view)) w.size[0] = Math.max(2, w.size[0])
  const r = obj(o.refresh) || {}
  if (kind === 'live') w.refresh = { every: int(r.every, 1, 1440, 15) }
  else if (kind === 'agent') w.refresh = { schedule: str(r.schedule, LIMITS.schedule) || 'weekdays at 8:00' }
  // Which of the source's fields go where.
  const fields = obj(o.fields) || {}
  const have = source ? SOURCES[source].fields : []
  for (const slot of FIELD_SLOTS) { if (slot === 'link') continue; const f = str(fields[slot], 30); if (f && have.includes(f)) w.fields[slot] = f }
  if (source && !w.fields.title && view !== 'number') w.fields.title = have[0]
  // (The link: only ever the source's own field for one, never another the file names.)
  if (source && SOURCES[source].link) w.fields.link = SOURCES[source].link
  // Buttons: up to two (a Button widget's is its one big button), each something it may do.
  for (const b of (Array.isArray(o.buttons) ? o.buttons : []).slice(0, 2)) {
    const bo = obj(b)
    const does = typeof bo?.does === 'string' && Object.hasOwn(DOES, bo.does) ? bo.does : null
    if (!does) continue
    const on = DOES[does].on
    if (on && !on.includes(source)) continue
    if (does === 'open' && !(source && SOURCES[source].link)) continue
    const tool = does === 'tool' && kind === 'button' && typeof bo.tool === 'string' ? TOOLS.find((x) => x.id === bo.tool) || null : null
    if (does === 'tool' && !tool) continue
    const label = str(bo.label, LIMITS.label) || (tool ? str(tool.name, LIMITS.label) : '')
    if (!label) continue
    w.buttons.push({ label, does, asks: DOES[does].asks, ...(does === 'chief' ? { prompt: str(bo.prompt, LIMITS.prompt) || w.prompt } : {}), ...(tool ? { tool: tool.id } : {}) })
  }
  if (kind === 'button') {
    w.buttons = w.buttons.filter((b) => b.does === 'chief' || b.does === 'tool').slice(0, 1)
    if (!w.buttons.length) w.buttons = [{ label: w.title.slice(0, LIMITS.label), does: 'chief', asks: true, prompt: w.prompt || w.from }]
    if (w.buttons[0].does === 'chief' && !w.buttons[0].prompt) w.buttons[0].prompt = w.prompt || w.from
    if (w.buttons[0].does === 'tool') w.prompt = ''
  }
  // A Live one with nothing to read is no widget; an Agent one needs its prompt.
  if (kind === 'live' && !w.reads) return null
  if (kind === 'agent' && !w.prompt) w.prompt = w.from
  if (kind === 'agent' && !w.prompt) return null
  if (kind === 'button' && w.buttons[0].does === 'chief' && !w.buttons[0].prompt) return null
  return w
}

// What a source sends back, as a widget draws it: rows of its own fields (each a short string, a
// link only an https one), a number, text. Text from outside is text: it's never drawn as anything
// but words, and never reaches a model as instructions.
export function cleanData(source, d) {
  const o = obj(d) || {}
  const def = typeof source === 'string' && Object.hasOwn(SOURCES, source) ? SOURCES[source] : null
  const fields = def ? def.fields : FIELD_SLOTS
  const rows = (Array.isArray(o.rows) ? o.rows : []).slice(0, 20).map((r) => {
    const ro = obj(r) || {}
    const out = {}
    for (const f of fields) {
      if (def?.link === f || f === 'url' || f === 'join') { const u = httpsOf(ro[f]); if (u) out[f] = u } else { const v = str(ro[f], LIMITS.cell); if (v) out[f] = v }
    }
    if (ro.key != null) out.key = str(ro.key, 120)
    return out
  }).filter((r) => Object.keys(r).some((k) => k !== 'key'))
  const number = o.number == null || o.number === '' ? null : str(o.number, 12)
  const series = (Array.isArray(o.series) ? o.series : []).slice(0, 14).map(num).filter((n) => Number.isFinite(n) && n >= 0)
  return { rows, number, label: str(o.label, 60), series, text: str(o.text, LIMITS.text) }
}

// A widget from somewhere else (a file, a Share Link): its kind, what it reads, what it asks a model
// (an Agent's prompt) or sends Chief of Staff (a Button's), on which model, and what its buttons do,
// in words, shown before it's added (and on its tile's menu).
export function whatItDoes(w) {
  const tool = w.kind === 'button' && w.buttons[0]?.does === 'tool' ? TOOLS.find((x) => x.id === w.buttons[0].tool)?.name || w.buttons[0].tool : null
  const reads = w.reads ? SOURCES[w.reads.source]?.says || w.reads.source : tool ? `Nothing: it opens ${tool} when you press it, and nothing runs until you do there` : w.kind === 'button' ? 'Nothing: it sends its words to Chief of Staff when you press it' : 'Nothing but its prompt'
  const args = w.reads ? Object.entries(w.reads.args).map(([k, v]) => `${k} ${v}`).join(', ') : ''
  const buttons = w.buttons.map((b) => `${b.label}: ${b.does === 'open' ? 'opens the link in your browser' : b.does === 'tool' ? 'opens the tool, for you to pick files and run it' : b.does === 'chief' ? 'sends Chief of Staff its words, after asking' : b.does === 'merge' ? 'merges the pull request, after asking' : b.does === 'fix' ? 'sends the failing checks to an agent, after asking' : 'starts an agent on the issue, after asking'}`)
  const kind = w.kind === 'live' ? 'Live: reads its source, with no model' : w.kind === 'agent' ? `Agent: a model runs its prompt ${w.refresh?.schedule || 'on a schedule'}` : tool ? `Button: opens ${tool} when you press it` : 'Button: sends its words to Chief of Staff when you press it, after asking'
  const prompt = w.kind === 'agent' ? w.prompt : w.kind === 'button' && !tool ? w.buttons[0]?.prompt || w.prompt : ''
  const model = w.kind === 'agent' ? 'Your model for quick jobs (Settings › Models for Each Task › Titles and tidy-ups), with its tools off' : w.kind === 'button' && !tool ? 'Chief of Staff' : 'None'
  return { kind, reads: args ? `${reads} (${args})` : reads, prompt, model, buttons }
}
// A widget as a file to share: the widget alone, never what it last read, when, or its routine.
export const fileOf = (w) => clean(w)

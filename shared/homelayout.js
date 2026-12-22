// How Home is arranged: tiles you drag and resize on a grid, like a phone's home screen. Each tile is
// a live view of one thing (what needs you, your to-dos, the next meeting), an app (Tools, Studio,
// Meetings) or a widget you made (shared/widgets.js), and each says its default size, its smallest
// and its largest, in grid cells (w × h). The computer keeps the arrangement (server/home.js), one
// for its own window and one for each phone, and the page and the server both read a kept one
// through whole(), so one kept by an older or newer Bridge AI is still whole.
//
// Kept: { tiles: the ids on Home in your order, size: { id: [w, h] } for the ones you resized,
// hidden: the ones you took off (never brought back by themselves), sidebar: the places you pinned
// back to the sidebar from a tile's menu }.
//
// Before 3.26 Home was five sections in a column (order and hidden): such an arrangement is carried
// over whole, its order and hidden sections becoming the five tiles' order and hidden ones, and the
// tiles that came since in their default places.

// Each built-in tile: its default size, then the smallest and the largest (w × h). app: an app's tile
// (its icon, name and one line in one cell); was: the section it was before tiles.
export const APPS = ['meetings', 'studio', 'dictation', 'links', 'phone', 'remote', 'bots', 'insights', 'routines', 'backup', 'mcp', 'mail']
export const SHORTCUTS = ['pdf', 'pictures', 'text']
export const TILES = [
  { id: 'now', size: [2, 2], min: [2, 1], max: [4, 3] },
  { id: 'needs', size: [2, 2], min: [2, 1], max: [4, 3], was: 'waiting' },
  { id: 'ready', size: [2, 2], min: [2, 1], max: [4, 3], was: 'ready' },
  { id: 'coming', size: [2, 1], min: [1, 1], max: [4, 3], was: 'coming' },
  { id: 'chief', size: [2, 2], min: [1, 1], max: [4, 3], was: 'chief' },
  { id: 'todos', size: [2, 2], min: [1, 1], max: [4, 3] },
  { id: 'issues', size: [2, 2], min: [2, 1], max: [4, 3] },
  { id: 'start', size: [2, 1], min: [2, 1], max: [4, 2] },
  { id: 'usage', size: [1, 1], min: [1, 1], max: [4, 2] },
  { id: 'recap', size: [2, 1], min: [1, 1], max: [4, 2] },
  { id: 'agents', size: [1, 1], min: [1, 1], max: [4, 3] },
  { id: 'away', size: [2, 1], min: [1, 1], max: [4, 2], was: 'away' },
  { id: 'tools', size: [1, 1], min: [1, 1], max: [4, 3], app: true },
  ...APPS.map((id) => ({ id, size: [1, 1], min: [1, 1], max: [4, 2], app: true })),
  ...SHORTCUTS.map((id) => ({ id, size: [1, 1], min: [1, 1], max: [1, 1], app: true, shortcut: true })),
]
export const TILE = Object.fromEntries(TILES.map((x) => [x.id, x]))
// A built-in tile's id (own, so constructor or __proto__ isn't one).
export const isTile = (id) => typeof id === 'string' && Object.hasOwn(TILE, id)
// The order each one has by default: one that adds itself goes after the nearest one before it here
// that's on Home.
export const ORDER = TILES.map((x) => x.id)

// Home on a computer that's been used, and on a new install (Now says to connect a calendar, without
// asking for anything; Needs You says nothing waits on you). The dashed Make a Widget tile is always
// at the end, and isn't one of these.
export const USED = ['now', 'needs', 'ready', 'chief', 'todos', 'issues', 'usage', 'agents', 'meetings', 'tools', 'studio', 'dictation']
export const FRESH = ['now', 'needs', 'start', 'tools', 'studio', 'meetings']
// Simple by default (3.29): a new install's Home is three tiles, by what setup was told you'd use
// Bridge AI for (use, cfg.use): Needs You, your agents and your next meeting (Now), or for agents
// alone Start an Agent in place of the meeting, and for meetings alone Meetings in place of the
// agents. Each at its own size: Needs You and Now two cells by two, Agents and Meetings one, so with
// Add they fill two rows of a computer's grid. Nothing adds itself to a simple Home (ADDS): the rest
// is in Add, one tap away. A Home made simpler from its
// offer (Make Home simpler, server/home.js) is the same three, and keeps what it had to put back.
export const USES = ['agents', 'meetings', 'both', 'everything']
export const SIMPLE = { agents: ['needs', 'agents', 'start'], meetings: ['needs', 'now', 'meetings'], both: ['needs', 'agents', 'now'], everything: ['needs', 'agents', 'now'] }
export const simpleOf = (use) => SIMPLE[USES.includes(use) ? use : 'both']
// The tiles that add themselves once, the first time they have something (the first meeting, an
// issue assigned to you, a to-do): server/home.js says which have something.
export const ADDS = ['ready', 'coming', 'chief', 'todos', 'issues', 'agents', 'away', 'meetings', 'usage']
// The places a tile's menu can pin to the sidebar (Home, Chief of Staff, Meetings, Bots and your
// spaces are always there); Studio, Tools and Devices start pinned. (Bots was one of these until it
// was always there: one kept pinned is left out, as anything not here is.)
export const PINNABLE = ['studio', 'tools', 'away']
export const DEFAULT_SIDEBAR = ['studio', 'tools', 'away']

// The five sections Home had before tiles, and their order then (as kept before 3.26).
export const SECTIONS = ['waiting', 'ready', 'coming', 'chief', 'away']
export const FOR = ['computer', 'phone']
const FROM_SECTION = Object.fromEntries(TILES.filter((x) => x.was).map((x) => [x.was, x.id]))

// A widget's id on Home: w: and its own (shared/widgets.js ID).
export const isWidget = (id) => typeof id === 'string' && /^w:[a-z0-9][a-z0-9-]{0,39}$/.test(id)
const uniq = (xs) => [...new Set(xs)]
const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d }

// A tile's limits: a built-in's own, a widget's by its view (a list or text needs two columns).
export function limitsOf(id, widgets = {}) {
  if (isTile(id)) return TILE[id]
  const w = isWidget(id) && Object.hasOwn(widgets, id) ? widgets[id] : null
  const wide = w?.view === 'list' || w?.view === 'text' || w?.view === 'chart'
  return { size: Array.isArray(w?.size) ? w.size : [wide ? 2 : 1, w?.view === 'list' ? 2 : 1], min: [wide ? 2 : 1, 1], max: [4, 3] }
}
// A size within a tile's limits.
export function clampSize(id, [w, h] = [], widgets = {}) {
  const l = limitsOf(id, widgets)
  return [int(w, l.min[0], l.max[0], l.size[0]), int(h, l.min[1], l.max[1], l.size[1])]
}
export const sizeOf = (layout, id, widgets = {}) => clampSize(id, layout?.size?.[id] || limitsOf(id, widgets).size, widgets)

// The sections of a kept arrangement from before tiles, made whole: known sections only, each once,
// and one it doesn't name where it goes by default.
export function arrange(kept) {
  const known = (x) => SECTIONS.includes(x)
  const order = [...new Set((Array.isArray(kept?.order) ? kept.order : []).filter(known))]
  for (const id of SECTIONS) {
    if (order.includes(id)) continue
    const before = SECTIONS.slice(0, SECTIONS.indexOf(id)).reverse().find((x) => order.includes(x))
    order.splice(before ? order.indexOf(before) + 1 : 0, 0, id)
  }
  const hidden = Array.isArray(kept?.hidden) ? kept.hidden : []
  return { order, hidden: SECTIONS.filter((x) => hidden.includes(x)) }
}
const before326 = (k) => !!k && typeof k === 'object' && !Array.isArray(k.tiles) && (Array.isArray(k.order) || Array.isArray(k.hidden))

// One that adds itself, or is brought back from Add, goes after the nearest one before it in ORDER
// that's on Home (first if none is).
export function placed(tiles, id) {
  if (tiles.includes(id)) return tiles
  const at = ORDER.indexOf(id)
  const prev = at < 0 ? null : ORDER.slice(0, at).reverse().find((x) => tiles.includes(x))
  const out = [...tiles]
  if (at < 0) out.push(id)
  else out.splice(prev ? out.indexOf(prev) + 1 : 0, 0, id)
  return out
}

// A kept arrangement made whole: { tiles, size, hidden, sidebar, added }. fresh: a new install's Home
// when nothing's kept; simple: what a new install from 3.29 said it's for (USES), its Home three tiles
// that never add more by themselves (nor does one kept still: made simpler from its offer); has: the
// tiles that have something now (each adds itself once: added says which did, for the computer to
// keep); widgets: the ones you made, by their Home id ({ view, size }), so one deleted since is left out.
export function whole(kept, { fresh = false, simple = null, has = [], widgets = {} } = {}) {
  const known = (id) => isTile(id) || (isWidget(id) && Object.hasOwn(widgets, id))
  let tiles
  let hidden
  if (kept && Array.isArray(kept.tiles)) {
    tiles = uniq(kept.tiles.filter(known))
    hidden = uniq((Array.isArray(kept.hidden) ? kept.hidden : []).filter((id) => known(id) && !tiles.includes(id)))
  } else if (before326(kept)) {
    const a = arrange(kept)
    const five = a.order.filter((s) => !a.hidden.includes(s)).map((s) => FROM_SECTION[s])
    tiles = uniq(['now', ...five, ...USED.filter((id) => id !== 'now' && !Object.values(FROM_SECTION).includes(id))])
    hidden = a.hidden.map((s) => FROM_SECTION[s])
  } else {
    tiles = simple ? [...simpleOf(simple)] : [...(fresh ? FRESH : USED)]
    hidden = []
  }
  const added = []
  const still = !!simple || kept?.still === true
  for (const id of still ? [] : ADDS) {
    if (!has.includes(id) || tiles.includes(id) || hidden.includes(id)) continue
    tiles = placed(tiles, id)
    added.push(id)
  }
  const size = {}
  for (const [id, v] of Object.entries(kept?.size && typeof kept.size === 'object' ? kept.size : {})) {
    if (known(id) && Array.isArray(v)) size[id] = clampSize(id, v, widgets)
  }
  const sidebar = Array.isArray(kept?.sidebar) && (kept.sidebar.length > 0 || kept.sidebarChosen === true)
    ? uniq(kept.sidebar.filter((id) => PINNABLE.includes(id)))
    : [...DEFAULT_SIDEBAR]
  return { tiles, size, hidden, sidebar, added, ...(still ? { still: true } : {}) }
}
// Whether an arrangement is the default one (Reset has nothing to do).
export const isDefault = (a, fresh = false, simple = null) => a.tiles.join() === (simple ? simpleOf(simple) : fresh ? FRESH : USED).join() && !Object.keys(a.size || {}).length && !a.hidden.length

// Make Home simpler (its one offer, to a Home from before 3.29): the simple Home's three tiles at
// their own sizes, every other tile it had taken off (hidden), so none comes back by itself, and
// kept still, so nothing adds itself either; the sidebar as it was. What it had (was) is kept beside
// it by the computer, to put back (Undo).
export function simpler(was, use = 'both') {
  const tiles = simpleOf(use)
  return { tiles: [...tiles], size: {}, hidden: uniq([...(was?.tiles || []), ...(was?.hidden || [])].filter((id) => !tiles.includes(id))), sidebar: was?.sidebar || [...DEFAULT_SIDEBAR], still: true }
}

// A tile moved to place `to` (0 first) in the order shown (ids), the ones not shown (not offered
// here) staying after the one they followed.
export function moveTo(tiles, id, to, shown = tiles) {
  const ids = shown.filter((x) => x !== id)
  ids.splice(Math.max(0, Math.min(to, ids.length)), 0, id)
  return reorder(tiles, ids)
}
// Every tile in the order shown (ids), each one that isn't shown going with the one before it.
export function reorder(order, ids) {
  const lead = []
  const after = new Map(ids.map((id) => [id, []]))
  let last = null
  for (const id of order) {
    if (after.has(id)) last = id
    else if (last) after.get(last).push(id)
    else lead.push(id)
  }
  return [...lead, ...ids.flatMap((id) => [id, ...after.get(id)])]
}

// The grid at a width: as many columns as fit with each at least 190 px wide (140 in Compact), from
// 2 to 6, two on a phone; gaps of 18 px (12 in Compact and on a phone); rows 0.66 of a column's
// width, from 116 to 150 px (Compact: 0.74, from 92 to 116). A tile wider than the grid is drawn at
// the grid's width and keeps its size for a wider window.
export function gridOf(width, { compact = false, phone = false } = {}) {
  const gap = compact || phone ? 12 : 18
  const min = compact ? 140 : 190
  const cols = phone ? 2 : Math.max(2, Math.min(6, Math.floor((width + gap) / (min + gap))))
  const colW = Math.max(1, (width - gap * (cols - 1)) / cols)
  const rh = Math.round(compact ? Math.min(116, Math.max(92, colW * 0.74)) : Math.min(150, Math.max(116, colW * 0.66)))
  return { cols, gap, colW, rh, phone }
}
// What a tile shows goes by its real width: roomy at 370 px or more, wide at 560 or more, narrow
// under 170 (on a phone under 210: a column of a phone's two, so its name fits beside its menu).
export function looksOf([w, h], g) {
  const cw = Math.min(w, g.cols)
  const px = cw * g.colW + (cw - 1) * g.gap
  return { w: cw, h, px, roomy: px >= 370, wide: px >= 560, narrow: px < (g.phone ? 210 : 170) }
}

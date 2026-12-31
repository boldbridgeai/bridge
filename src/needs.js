// What needs you, counted once (shared/focus.js needsOf) from Home's list, or the inbox's with Home
// off, by App.jsx: the same count for every place in this window that says a number or marks an agent
// as needing you (the chip, the sidebar, Devices, the board, the Agent Map), so no two disagree.
import { useSyncExternalStore } from 'react'
import { needsOf, needing, HERE } from '../shared/focus.js'
import { standing } from '../shared/standing.js'
import { machineId } from './api.js'
import { t } from './i18n/index.js'

export { HERE }
// The computer this window shows, as an item's place: the lists come from the one this page is from.
export const SHOWN = machineId || HERE
// How each ask is keyed once it's answered here and off the list (Home's and the inbox's).
export const ASK_KEY = { outside: 'outside', slack: 'slack', letIn: 'letin', folders: 'folder', security: 'security' }
const paneAt = (machine, paneId) => `${machine || HERE}|${paneId}`

// Its count, and its agents by computer and pane: quiet, whose wait has gone quiet (not counted), and
// failed, whose last run needs you though it's stopped. ready: a list has come.
const NONE = { ready: false, items: [], asks: 0, by: {}, total: 0, off: 0, devices: [], quiet: new Set(), failed: new Set() }
export function countOf(data) {
  if (!data) return NONE
  const c = needsOf(data)
  const now = new Set(c.items)
  const panes = (list) => new Set(list.filter((i) => i.paneId).map((i) => paneAt(i.machine, i.paneId)))
  return { ...c, ready: true, devices: data.devices || [], quiet: panes((data.items || []).filter((i) => needing(i) && !now.has(i))), failed: panes(c.items.filter((i) => i.type === 'failed')) }
}
let count = NONE
const subs = new Set()
export function setNeeds(c) { if (c !== count) { count = c; subs.forEach((fn) => fn()) } }
export const useNeeds = () => useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn) }, () => count)

// One agent: whether it needs you now. Its own state says so first (quicker than the lists), less the
// quiet; a failed run only the lists know. machine: its computer (none: the one this window shows).
export function agentNeeds(a, c, machine = machineId) {
  const at = paneAt(machine, a?.paneId)
  return !!a && ((a.status === 'blocked' && !c.quiet.has(at)) || (a.status !== 'working' && c.failed.has(at)))
}
// Its state as a list groups and counts it: what needs you together, and a wait gone quiet as idle.
export const stateOf = (a, c, machine = machineId) => (agentNeeds(a, c, machine) ? 'blocked' : ['working', 'done'].includes(standing(a)) ? standing(a) : 'idle')
export const agentFailed = (a, c, machine = machineId) => agentNeeds(a, c, machine) && a.status !== 'blocked'

export const needWords = (n) => (n === 1 ? t('{n} needs you', { n }) : t('{n} need you', { n }))
// Home's heading and its Now tile: how many, and on which computer when only one's are shown (on).
export function thingsNeed(n, on = null) {
  if (on) return n === 0 ? t('Nothing needs you on {name}', { name: on }) : n === 1 ? t('1 thing needs you on {name}', { name: on }) : t('{n} things need you on {name}', { n, name: on })
  return n === 0 ? t('Nothing needs you') : n === 1 ? t('1 thing needs you') : t('{n} things need you', { n })
}
// Where, with some on another computer: "2 on Studio, 1 on Desk (offline)".
export function whereWords(c) {
  const at = c.devices.filter((d) => c.by[d.id || HERE])
  if (!at.some((d) => (d.id || HERE) !== SHOWN)) return ''
  return at.map((d) => (d.online ? t('{n} on {name}', { n: c.by[d.id || HERE], name: d.name }) : t('{n} on {name} (offline)', { n: c.by[d.id || HERE], name: d.name }))).join(', ')
}

// An answer to what isn't asked any more: it was answered somewhere else meanwhile (its terminal, a phone,
// another computer, a rule), or its agent asks the next thing. Nothing went wrong, so it's never said as if it
// had: what became of it, quietly (goneWhy), and over what that agent asks now, if anything, why it's
// there (asksNow). askAt: the look that asks that computer again at once, not what it last said (lookAgain).
export const movedOn = (r) => r?.why === 'changed' || r?.changed === true
const ASKS_ON = ['another question', 'another wait', 'no such answer'] // (server/notify.js typeIt)
export const goneWhy = (r) => (r?.what === 'gone' ? t('It has closed') : ASKS_ON.includes(r?.what) ? t('It has changed since') : t('Already answered'))
export const asksNow = () => t('It has changed since. This is what it asks now.')
export const askAt = (machine) => (machine ? `?fresh=${encodeURIComponent(machine)}` : '')
// ...until it has said (a computer far away can take longer than one look waits: fresh false), or a few times.
export async function lookAgain(refresh, machine) {
  for (let left = 4; ; left--) {
    const d = await refresh?.(askAt(machine))
    if ((d && d.fresh !== false) || left <= 1) return
    await new Promise((r) => setTimeout(r, 2000))
  }
}
// What hides one answered here until the list catches up: the question itself, so its agent's next one
// shows, asked in the same wait.
export const askedKey = (i) => `${i.uid || `${i.machine || 'here'}|${i.id}`}${i.qid ? `|${i.qid}` : ''}`

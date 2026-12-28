import { store } from '../layout.jsx'
import { api } from '../../api.js'

// Meetings at one of its tabs (Meetings.jsx MeetingsHome): Dictations, one of the meetings' own (its
// list, Memory, Insights, People), or 'meetings' for the meetings at whichever of those they were
// on. Taken at once if it's open, else as it opens. more: what else the tab is told (a person).
export function meetingsAt(tab, more = {}) {
  store.set('cc-meet-kind', tab === 'dictations' ? 'dictations' : 'meetings')
  if (tab !== 'dictations' && tab !== 'meetings') store.set('cc-meet-tab', tab)
  window.dispatchEvent(new CustomEvent('bridge-meetings-tab', { detail: { tab, ...more } }))
}

// Memory is a page in Meetings and in Dictations (memory/Memory.jsx), a tab of each: each shows
// what came up there (and what you added), until you pick All memory. That's kept while the app is
// open, so a meeting opened from it and Back finds it as it was; going to Memory again from its tab,
// or a reload, starts it at its own again.
const memAll = { meetings: false, dictations: false }
export const memoryAll = (from) => memAll[from] === true
export function setMemoryAll(from, all) {
  memAll[from] = !!all
  window.dispatchEvent(new CustomEvent('bridge-memory-all', { detail: { from, all: !!all } }))
}
// Meetings at its Memory tab: its own, or all of it. App.jsx opens it so for ⌘K's Memory, Settings ›
// Voice & Meetings and a tab kept from when Memory was a page of its own (view:memory), which showed all of it.
export function memoryTab({ all = false } = {}) {
  setMemoryAll('meetings', all)
  meetingsAt('memory')
}
// A meeting's menu: Meetings' Memory, what came up in your meetings.
export function openMemory({ all = false } = {}) {
  memoryTab({ all })
  window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))
}
// Someone's page in Meetings › People (Meeting Insights), from a meeting's guests: who you've met.
// Meetings takes it at once if it's open, else as it opens.
let pendingPerson = null
export function openPerson(id) {
  pendingPerson = id
  meetingsAt('people', { person: id })
  window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))
}
export const peekPerson = () => pendingPerson
export const takePerson = () => { const p = pendingPerson; pendingPerson = null; return p }
// Memory's To Keep (BR-299 shows it), from a meeting's line saying what it proposed: Memory, with
// To Keep open at that project (takeToKeep, as openPerson's person is taken).
let pendingKeep = null
// What Meetings' Memory shows in its place (BR-299): To Keep ({ kind: 'keep', scope }), a project's
// notes ({ kind: 'project', id }), or null, the page itself. Kept while the app is open, as memAll
// is, so Memory drawn again (a tab switched, a phone's Meetings opened) is still there.
let memFocus = null
export const memoryFocus = () => memFocus
export function setMemoryFocus(f) {
  memFocus = f || null
  window.dispatchEvent(new CustomEvent('bridge-memory-focus', { detail: memFocus }))
}
export function openToKeep(scope = null) {
  pendingKeep = { scope }
  setMemoryFocus({ kind: 'keep', scope: scope || null })
  memoryTab({ all: true })
  window.dispatchEvent(new CustomEvent('bridge-memory-to-keep', { detail: { scope } }))
  window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))
}
export const takeToKeep = () => { const p = pendingKeep; pendingKeep = null; return p }
// A project's memory (BR-299), from a space's ⋯ (Project Memory), a used note or Insights' Kept in
// Memory: Memory, at that project (takeProject, as To Keep is taken), and at one of its notes when
// given (note: its id), or with a new one of a kind begun (add: 'rule', Insights' Give It a Rule).
let pendingProject = null
// id null: a space (space: its name) whose agents are in no project, which the page says.
export function openProjectMemory(id, { note = null, space = null, add = null } = {}) {
  pendingProject = id
  setMemoryFocus({ kind: 'project', id, ...(note ? { note } : {}), ...(space ? { space } : {}), ...(add ? { add } : {}) })
  memoryTab({ all: true })
  window.dispatchEvent(new CustomEvent('bridge-memory-project', { detail: { id } }))
  window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { list: true } }))
}
// A space's ⋯ › Project Memory: the project its agents' folders are in, with notes or none yet.
export async function openSpaceMemory(name, paths) {
  const { project } = await api('/memory/projects/at', { method: 'POST', body: { paths } })
  openProjectMemory(project?.id || null, project ? {} : { space: name })
}
export const takeProject = () => { const p = pendingProject; pendingProject = null; return p }

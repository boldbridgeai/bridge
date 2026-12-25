import { usePoll, refetch, peek, cloudOnly } from '../../api.js'
import { useFeature } from '../../trials.js'
import { tx } from '../../i18n/index.js'

// Your bots (Bots: on unless turned off in Settings › Bots; a beta feature, slack-bot, before), as
// the sidebar, the phone's More › Bots and a bot's page show them: one look at /bots every few
// seconds, shared by all of them, and only while Bots is on (never in the phone apps' Cloud agents,
// with no computer to run one). With no bot yet, it looks less often while nothing changes, up to
// once a minute, so a phone through the relay isn't asking every few seconds for nothing; once
// there's one, every 8 seconds. refreshBots() after a change, so each shows it at once.
export function useBots() {
  const on = useFeature('bots') && !cloudOnly
  const none = !(peek('/bots')?.bots || []).length
  const r = usePoll('/bots', 8000, { enabled: on, quiet: none ? 60_000 : 0 })
  return { on, list: on ? r.data?.bots || null : null, deleted: on ? r.data?.deleted || [] : [], error: on ? r.error : null }
}
export const refreshBots = () => refetch('/bots')

// How a bot stands, at a glance, from the list: a draft (not made yet), answering, needing you (an
// answer waits for you, its connection was turned down, or nothing here can answer for it), paused,
// or not connected yet.
export function statusOf(b) {
  if (!b) return 'off'
  if (b.draft) return 'draft'
  if (b.waiting > 0 || b.state === 'error') return 'needs'
  if (b.paused) return 'paused'
  if (!(b.connected || b.state === 'connected')) return 'off'
  return b.cantAnswer ? 'needs' : 'on'
}
export const STATUS = { on: tx('Answering'), needs: tx('Needs you'), paused: tx('Paused'), off: tx('Not connected yet'), draft: tx('Draft') }
// What's wrong with a bot, in two or three words for its row in the sidebar (and the reason, for its
// tooltip), or null when it's answering: waiting on you, paused, disconnected, not connected yet, or
// nothing to answer with; a draft. Shown with t(h.text, h.vars).
export function healthOf(b) {
  if (!b) return null
  if (b.draft) return { text: tx('Draft'), tone: 'muted' }
  if (b.waiting > 0) return { text: b.waiting === 1 ? tx('1 waits for you') : tx('{n} wait for you'), vars: { n: b.waiting }, tone: 'needs' }
  if (b.paused) return { text: tx('Paused'), tone: 'muted' }
  if (b.state === 'error') return { text: tx('Disconnected'), tone: 'bad', why: b.why || null }
  if (!(b.connected || b.state === 'connected')) return ['reconnecting', 'connecting'].includes(b.state) ? { text: tx('Connecting…'), tone: 'muted' } : { text: tx('Not connected'), tone: 'muted', why: b.why || null }
  if (b.cantAnswer) return { text: tx('Can\'t answer'), tone: 'bad', why: b.cantAnswer }
  return null
}
// How many of your bots' answers, changes and questions wait for you, from the list.
export const needsCount = (list) => (list || []).reduce((n, b) => n + (b.draft ? 0 : (b.waiting || 0) + (b.state === 'error' ? 1 : 0)), 0)
// The tab Bots opens at (the sidebar's row, the phone's Bots tab): what waits for you, in
// Sessions; else a connection turned down, in Connections, where its card says why and what fixes
// it; else the bots.
export const firstTab = (list) => ((list || []).some((b) => !b.draft && b.waiting > 0) ? 'sessions' : (list || []).some((b) => !b.draft && b.state === 'error') ? 'connections' : 'bots')

// Where Bots shows in the main area (App.jsx), each a tab of its own there:
//   view:bots:<tab>      Bots (BotsHome.jsx), at Connections, Bots or Sessions (view:bots:new, from
//                        before New bot was a chat, is Bots at its Bots tab)
//   view:bot:<id>        a bot's page (BotPage.jsx); view:bot:new a new one's chat with AI Assist,
//                        where every new bot is made (the sidebar's +, Bots' New bot, ⌘K)
//   view:session:<sid>   a session (SessionView.jsx): its Thread and its Live pane
// Bots' own pages before Bots had its three tabs (view:bot:overview, view:bot:connections and a
// connection's view:bot:routing:<id>) go to the tab that has them now (botPlace).
export const BOT_VIEW = 'view:bot:'
export const BOTS_VIEW = 'view:bots:'
export const SESSION_VIEW = 'view:session:'
export const BOTS_TABS = ['connections', 'bots', 'sessions']
export const botView = (id) => `${BOT_VIEW}${id}`
export const botsView = (tab = 'bots') => `${BOTS_VIEW}${tab}`
export const sessionView = (sid) => `${SESSION_VIEW}${sid}`
export const isBotsPlace = (id) => typeof id === 'string' && (id.startsWith(BOT_VIEW) || id.startsWith(BOTS_VIEW) || id.startsWith(SESSION_VIEW))
export function botPlace(id) {
  if (typeof id !== 'string' || !id.startsWith(BOT_VIEW)) return id
  const rest = id.slice(BOT_VIEW.length)
  if (rest === 'overview') return botsView('bots')
  if (rest === 'connections' || rest.startsWith('routing:')) return botsView('connections')
  return id
}
// Opened from anywhere (App.jsx listens): a bot's page, Bots at a tab, a session.
export const openBot = (id) => window.dispatchEvent(new CustomEvent('bridge-open-bot', { detail: { id } }))
export const openBots = (tab = 'bots', o = {}) => window.dispatchEvent(new CustomEvent('bridge-open-bots', { detail: { tab, ...o } }))
export const openSession = (sid) => window.dispatchEvent(new CustomEvent('bridge-open-bots', { detail: { session: sid } }))
// Bots › Connections at one connection's card (a bot's page's Open in Connections): the card is
// scrolled to once the list has it, whether the list is there already or opens now.
let focusWanted = null
export const peekFocus = () => focusWanted
export const takeFocus = () => { const x = focusWanted; focusWanted = null; return x }
export function openConnection(id = null) {
  focusWanted = id
  openBots('connections')
  if (id) window.dispatchEvent(new CustomEvent('bridge-focus-connection', { detail: { id } }))
}

// The Sessions tab's filter, kept on this device: a bot's page's "All its sessions" sets it first.
export const FILTER_KEY = 'cc-bots-sessions-filter'
export function filterSessions(f) {
  try { localStorage.setItem(FILTER_KEY, JSON.stringify(f)) } catch { /* private window */ }
  window.dispatchEvent(new CustomEvent('bridge-bots-filter', { detail: f }))
}

// A connection's Chief, by its bot's id: the server gives { id, name } (or null), an older one an id.
export const chiefIdOf = (c) => (c?.chief && typeof c.chief === 'object' ? c.chief.id || null : c?.chief || null)

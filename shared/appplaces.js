// Open in Bridge AI: what only you can do, asked for in a browser tab beside the app, opened in the
// app's own window instead (server/index.js /api/app/show, which tells the app on its own feed; the
// line that offers it, src/components/OpenInApp.jsx). Only these places, by name: the app opens
// nothing else it's handed.
const BOT = /^bot:(b\d{1,4})$/
const EVENTS = {
  home: ['bridge-open-agent', { paneId: 'view:home' }],
  keep: ['bridge-open-agent', { paneId: 'view:to-keep' }],
  needs: ['bridge-needs-you', {}],
  bots: ['bridge-open-bots', { tab: 'bots' }],
  connections: ['bridge-open-bots', { tab: 'connections' }],
  backup: ['bridge-open-settings', { section: 'backup' }],
  machines: ['bridge-open-settings', { section: 'machines' }],
  phone: ['bridge-open-settings', { section: 'phone' }],
  account: ['bridge-open-settings', { section: 'account' }],
  settings: ['bridge-open-settings', {}],
}
export const isPlace = (place) => typeof place === 'string' && (Object.hasOwn(EVENTS, place) || BOT.test(place))
// What the app runs in its main window to show one (desktop/main.js), or null.
export function openJs(place) {
  if (!isPlace(place)) return null
  const bot = BOT.exec(place)?.[1]
  const [name, detail] = bot ? ['bridge-open-bot', { id: bot }] : EVENTS[place]
  return `window.dispatchEvent(new CustomEvent(${JSON.stringify(name)}, { detail: ${JSON.stringify(detail)} }))`
}
// Where a request that was turned down (or a save that waits) is done in the app; null where the
// page it's asked from says it all itself.
export function placeOf(url, { waits = false } = {}) {
  const p = String(url || '').replace(/^.*?\/api\//, '/').split('?')[0]
  if (waits || /^\/memory\//.test(p)) return 'keep'
  if (/^\/(bots\/(questions|sessions)|outside)\//.test(p)) return 'needs'
  const bot = /^\/bots\/(b\d{1,4})(\/|$)/.exec(p)?.[1]
  if (bot) return `bot:${bot}`
  if (/^\/bots(\/|$)/.test(p)) return 'bots'
  if (/^\/connections\//.test(p)) return 'connections'
  if (/^\/relay\/(deploy|forget)$/.test(p)) return 'phone'
  if (/^\/(relay\/devices\/[^/]+(?:\/keep)?|machines)(\/|$)/.test(p)) return 'machines'
  if (/^\/account(\/|$)/.test(p)) return 'account'
  if (/^\/backup\//.test(p)) return 'backup'
  if (/^\/routines(\/|$)/.test(p)) return 'home'
  if (/^\/settings(\/|$)/.test(p)) return 'settings'
  return null
}

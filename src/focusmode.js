import { useSyncExternalStore } from 'react'
import { api, refetch, usePoll, cloudOnly } from './api.js'
import { t } from './i18n/index.js'

// Focus (BR-215): one switch that quiets Home, the top bar and the counts to what needs you and a
// meeting that's on now, until it's turned off. For people who keep everything open because it's
// there: nothing is turned off or taken off Home, it's only quiet while Focus is on.
//
// Kept on the computer (/api/focus, its settings' focus), not in this browser, so it's the same in
// every window of the computer and on your phones (they show the computer's window), and in the menu
// bar's menu; a change anywhere reaches every open window at once (the live feed's config event).
// Switched from the top bar, ⌘K, the Status menu, Home's line, the one card (the menu bar's icon and a
// phone's) and the phone's More.
//
// While it's on:
//   - Home shows Needs You, and the Now tile only while a meeting is on now or recording, with a line
//     that says Focus is on and turns it off (NeedsHome.jsx);
//   - the top bar keeps what needs you, a recording and a meeting that's on now: the pinned extras
//     (usage, the weather, the clock, updates, setup) wait in Status, uncounted on its button, and the
//     next meeting shows only once it's on (App.jsx, Agenda.jsx NextMeetingChip nowOnly);
//   - counts other than what needs you go quiet: a space's and a tab's number of tabs in the sidebar,
//     Today's mail count, the phone's More count (Rail.jsx, Dock.jsx, App.jsx);
//   - the menu bar's menu leaves out later meetings and Pass to Your Devices (desktop/menubar.js).
// Notifications are as they were: what needs you still says so.

// What was just picked here, until /config answers after it was kept (so the switch moves at once,
// and then goes by what the computer says, even if another device changed it meanwhile).
let picked = null // { on, after: the /config answer it waits to be newer than, once it's kept }
let lastConf = null
const subs = new Set()
const tell = () => subs.forEach((fn) => fn())
const subscribe = (fn) => { subs.add(fn); return () => subs.delete(fn) }
const getPicked = () => picked

// { on, at, known, set(on, via) }. known: /config has answered and has Focus (a computer from before
// it hasn't, and the switch isn't offered). via: where it was switched ('top', 'status', 'palette',
// 'phone', 'home'), counted.
export function useFocus() {
  const conf = usePoll(cloudOnly ? null : '/config', 10 * 60 * 1000).data
  const mine = useSyncExternalStore(subscribe, getPicked)
  lastConf = conf
  const fresh = mine && mine.after !== undefined && conf !== mine.after
  const on = !cloudOnly && (mine && !fresh ? mine.on : conf?.focus?.on === true)
  return { on, at: on ? conf?.focus?.at || null : null, known: !cloudOnly && !!conf && 'focus' in conf, set: setFocus }
}

export async function setFocus(on, via = null) {
  const mine = { on: !!on }
  picked = mine
  tell()
  try {
    await api('/focus', { method: 'POST', body: { on: !!on, ...(via ? { via } : {}) } })
    if (picked === mine) picked = { ...mine, after: lastConf }
    refetch('/config')
  } catch (e) {
    if (picked === mine) { picked = null; tell() }
    throw e
  }
}

// The words each switch says, the same everywhere.
export const focusWords = (on) => ({
  label: on ? t('Turn Off Focus') : t('Turn On Focus'),
  title: on
    ? t('Focus is on: only what needs you and a meeting that\'s on now, on this computer and your phones. Click to turn it off.')
    : t('Focus: quiet everything except what needs you and a meeting that\'s on now, on this computer and your phones.'),
})

// A meeting that's on now, as Home's Now tile has it (server/home.js now): recording, or one from
// the calendar whose time has come.
export function meetingNow(now, at = Date.now()) {
  if (!now) return false
  if (now.show === 'recording') return true
  return now.show === 'soon' && (!!now.on || (!!now.event?.start && Date.parse(now.event.start) <= at))
}

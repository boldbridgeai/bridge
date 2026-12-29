// What the plain menu (desktop/menubar.js template) has that isn't on the card itself, for its ⋯ and its
// quick actions: the same on the computer (window.jsx) and on a phone (Phone.jsx). Each thing the menu can
// do has its place in the card, here or on it: test/suites/smart-card.mjs says where, and fails for one
// that has none.
import { t } from '../i18n/index.js'

// Start Recording, or while a meeting is recorded Stop Recording, in the same place: what the row at the
// top's Stop does. on: which recording it stops (Card.jsx Quick).
export const recordOf = (d, act) => (d.recording
  ? { id: 'record', on: d.recording.id, icon: 'stop', color: 'red', label: t('Stop Recording'), run: () => act.meeting('stop', d.recording) }
  : { id: 'record', icon: 'record', color: 'red', label: t('Start Recording'), run: () => act.record() })

// First in ⋯: what goes with what's on now (a call's other choice, the meetings whose buttons aren't on
// the card, Needs You when it couldn't be checked), then what's there all day. act: only what this card can do.
export function moreOf(d, act) {
  const r = d.recording
  const now = [
    // (Its row has Keep Recording and Stop once the call is over.)
    ...(r?.callEnded ? [r.status === 'paused' ? { icon: 'play', label: t('Resume Recording'), run: () => act.meeting('resume', r) } : { icon: 'pause', label: t('Pause Recording'), run: () => act.meeting('pause', r) }] : []),
    ...(d.call && !(d.call.go && !d.call.go.failed && !d.call.go.late) ? [{ icon: 'screen', label: t('Take Notes With the Screen'), run: () => act.takeNotesForCall(true) }] : []),
    ...d.later.flatMap((m) => [
      ...(m.join ? [{ icon: 'external', label: t('Join {name}', { name: m.title || t('Meeting') }), run: () => act.join(m) }] : []),
      ...(d.recording ? [] : [{ icon: 'edit', label: t('Take Notes for {name}', { name: m.title || t('Meeting') }), run: () => act.takeNotes(m) }]),
    ]),
    ...(d.recording && act.showCard ? [{ icon: 'popout', label: t('Show the Floating Card'), run: () => act.showCard() }] : []),
    ...(d.check && d.check !== 'first' ? [{ icon: 'bell', label: t('Open Needs You'), run: () => act.need(null) }] : []),
  ]
  return [
    ...now, ...(now.length ? ['-'] : []),
    ...(act.meetings ? [{ icon: 'meeting', label: t('All Meetings'), run: () => act.meetings() }] : []),
    ...(d.calendarOff ? [{ icon: 'calendar', label: t('Connect Your Calendar…'), run: () => act.calendar(null) }] : []),
  ]
}

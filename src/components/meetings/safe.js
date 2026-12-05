import { t, locale } from '../../i18n/index.js'

// What a recording says about keeping what it records (server/meetings.js: A meeting never lost):
// the disk filling up, the computer asleep and kept awake. The recording bar, the floating card and
// the meeting's page say the same words.

// "180 MB", "1.4 GB": room left on the disk.
export const room = (n) => (n == null ? '' : n >= 1024 ** 3 ? t('{n} GB', { n: (n / 1024 ** 3).toFixed(1) }) : t('{n} MB', { n: Math.max(0, Math.round(n / 1024 ** 2)) }))
const time = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: 'numeric', minute: '2-digit' })

// Under a gigabyte left while it records (meeting.disk).
export const diskLowWords = (d) => t('The disk is nearly full: {left} left. If it fills up, the recording stops by itself and keeps everything recorded until then.', { left: room(d.free) })
// Stopped by itself as the disk filled up (meeting.diskStop).
export const diskStopWords = (d) => (d.free != null
  ? t('Recording stopped at {time}: the disk was nearly full ({left} left). Everything recorded until then is kept.', { time: time(d.at), left: room(d.free) })
  : t('Recording stopped at {time}: the disk was full. Everything recorded until then is kept.', { time: time(d.at) }))

// The computer kept from sleeping by itself while it records (the desktop app: meeting.keptAwake).
export const awakeWords = () => t('This computer stays awake while it records. Closing its lid still puts it to sleep: the recording pauses, and carries on when it wakes.')

// A sleep while it recorded (meeting.slept: { from, to, resumed, by }).
export function sleptWords(n) {
  if (!n) return null
  if (!n.to) return t('Paused: the computer is asleep. Recording carries on when it wakes.')
  const at = { from: time(n.from), to: time(n.to) }
  if (n.by === 'gap') return t('The computer slept from {from} to {to}, so nothing was recorded then. Recording carried on when it woke.', at)
  return n.resumed ? t('Paused while the computer slept, from {from} to {to}. Recording carried on when it woke.', at)
    : t('Paused while the computer slept, from {from} to {to}. After a sleep that long it stays paused: Resume to carry on, or Stop.', at)
}
// Each sleep while it recorded, once it's over (meeting.sleeps).
export function napsWords(naps) {
  const list = naps.filter((n) => n.to).map((n) => t('{from} to {to}', { from: time(n.from), to: time(n.to) })).join(', ')
  return naps.length === 1 ? t('Paused while the computer slept: {when}.', { when: list }) : t('Paused while the computer slept {n} times: {when}.', { n: naps.length, when: list })
}

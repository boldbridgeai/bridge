import { t, tx } from '../../i18n/index.js'
import { meetingsAt } from '../memory/open.js'
import { openMeetings } from '../meetings/recording.jsx'
import { num } from './week.js'

// What You Can Do Better, in words (server/mycoach.js has the rules and their numbers): each
// suggestion's line, the one thing its button does, and how your focus is going.
const settings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
const send = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }))

// A number of one, with its unit: hours, or how many.
export const unit = (id, v) => (v == null ? '' : id === 'open' ? (v === 1 ? t('{n} action item', { n: v }) : t('{n} action items', { n: v }))
  : id === 'answers' ? (v === 1 ? t('{n} answer', { n: v }) : t('{n} answers', { n: v }))
    : id === 'dictated' ? t('{n} words', { n: num(v) }) : t('{n} h', { n: num(v) }))

export function said(s) {
  const n = unit(s.id, s.value)
  if (s.id === 'waiting') return { title: t('Agents waited {time} for you', { time: n }), why: s.project ? t('They asked {n} times, mostly in {project}.', { n: s.asks, project: s.project }) : t('They asked {n} times, and stopped until you answered.', { n: s.asks }) }
  if (s.id === 'open') return { title: t('{items} with no agent on them', { items: n }), why: t('They\'re yours, from your meetings\' notes. An agent can take one on from To-dos.') }
  if (s.id === 'away') return { title: t('Agents did {time} while you were away', { time: s.value ? n : t('nothing') }), why: t('They worked {hours} h, with you there for nearly all of it. A routine, or a longer task before you leave, uses the rest of the day.', { hours: num(s.hours) }) }
  if (s.id === 'together') return { title: t('One agent at a time, all week'), why: t('{hours} h of work, never two at once. A second one on its own branch can\'t clash with the first.', { hours: num(s.hours) }) }
  if (s.id === 'answers') return { title: t('You gave agents {answers}', { answers: n }), why: t('An agent started with "Edit freely" changes files without asking, and asks before commands.') }
  return { title: t('{n} long messages typed, none dictated', { n: s.long }), why: t('Speaking a long one is usually quicker than typing it.') }
}

const ACTS = {
  notifications: [tx('Turn On Notifications'), 'bell', () => settings('notifications')],
  access: [tx('Start One That Asks Less'), 'edit', () => send('bridge-open-agent', { paneId: 'view:new' })],
  todos: [tx('Show To-dos'), 'check', () => { meetingsAt('todos'); openMeetings() }],
  routine: [tx('New Routine'), 'repeat', () => send('bridge-new-routine', {})],
  agent: [tx('New Agent on Its Own Branch'), 'branch', () => send('bridge-new-agent', { own: true })],
  dictation: [tx('Set Up Dictation'), 'mic', () => settings('dictation')],
}
export const actOf = (a) => ACTS[a] || null

// What you're working on, by name.
export const FOCUS = {
  waiting: tx('Agents Waiting for You Less'), open: tx('Action Items Handed to Agents'), away: tx('Agents Working While You\'re Away'),
  together: tx('Agents Side by Side'), answers: tx('Being Asked Less'), dictated: tx('Dictating Instead of Typing'),
}
const MEASURE = { waiting: tx('Waiting on you'), open: tx('With no agent'), away: tx('While you were away'), together: tx('Two or more at once'), answers: tx('Answers you gave'), dictated: tx('Words dictated') }
export function going(f) {
  const m = t(MEASURE[f.id])
  const end = f.weeks.at(-1)
  const open = f.id === 'open' // (how many there are, not how many a week)
  // (Begun in a week that isn't a whole one: that's the first to go by.)
  if (f.base == null) return { line: f.now == null ? `${m}.` : open ? t('{what}: {now} now.', { what: m, now: unit(f.id, f.now) }) : t('{what}: {now} this week so far.', { what: m, now: unit(f.id, f.now) }), then: t('Your first whole week is the number to compare with. It shows here on the Monday after it.') }
  if (!end) return { line: open ? t('{what}: {began} when you began.', { what: m, began: unit(f.id, f.base) }) : t('{what}: {began} a week when you began.', { what: m, began: unit(f.id, f.base) }), then: f.now == null ? t('The first full week since shows here on Monday.') : open ? t('Now: {now}. The first full week since shows here on Monday.', { now: unit(f.id, f.now) }) : t('This week so far: {now}. The first full week since shows here on Monday.', { now: unit(f.id, f.now) }) }
  return {
    line: open ? t('{what}: {began} when you began, {last} last week.', { what: m, began: unit(f.id, f.base), last: unit(f.id, end.value) })
      : t('{what}: {began} a week when you began, {last} last week.', { what: m, began: unit(f.id, f.base), last: unit(f.id, end.value) }),
    then: f.better === true ? t('That\'s better than when you began.') : f.better === false ? t('That\'s worse than when you began.') : t('That\'s the same as when you began.'),
  }
}

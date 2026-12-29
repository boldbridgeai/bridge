import { t, tx } from '../../i18n/index.js'
import { meetingsAt, openProjectMemory } from '../memory/open.js'
import { openMeetings } from '../meetings/recording.jsx'
import { num } from './week.js'

// Worth Trying, in words (server/mycoach.js has the rules and their numbers): what each suggestion is,
// what it goes by, the one thing its button does, and how what you keep an eye on is going.
const settings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
const send = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }))

// A number of one, with its unit: hours, or how many.
export const unit = (id, v) => (v == null ? '' : id === 'open' ? (v === 1 ? t('{n} action item', { n: v }) : t('{n} action items', { n: v }))
  : id === 'stopped' ? (v === 1 ? t('{n} time', { n: v }) : t('{n} times', { n: v }))
    : id === 'answers' ? (v === 1 ? t('{n} answer', { n: v }) : t('{n} answers', { n: v }))
    : id === 'dictated' ? t('{n} words', { n: num(v) }) : t('{n} h', { n: num(v) }))

// What to try, and the numbers behind it in a few words.
export function said(s) {
  const n = unit(s.id, s.value)
  const when = s.last ? t('last week') : t('so far this week')
  if (s.id === 'waiting') {
    return { title: s.act === 'access' ? t('Start agents that ask less') : t('Hear about it when an agent needs you'),
      why: s.project ? t('Agents waited {time} for answers {when}, mostly in {project}.', { time: n, when, project: s.project }) : t('Agents waited {time} for answers {when}, asking {n} times.', { time: n, when, n: s.asks }) }
  }
  if (s.id === 'stopped') return { title: t('Give {project} a rule', { project: s.project }), why: t('Its agents were stopped or turned down {n} times {when}. A rule in its memory goes to every one of them.', { n: s.n, when }) }
  if (s.id === 'open') return { title: t('Hand your action items to an agent'), why: t('{items} from your meetings with no agent on them.', { items: n }) }
  if (s.id === 'away') return { title: t('Leave a longer task running when you step away'), why: t('Agents worked {hours} h {when}, nearly all of it with you there.', { hours: num(s.hours), when }) }
  if (s.id === 'together') return { title: t('Run a second agent beside the first'), why: t('{hours} h of work {when}, never two at once. On its own branch, a second one stays out of the first one\'s way.', { hours: num(s.hours), when }) }
  if (s.id === 'answers') return { title: t('Start agents that ask less'), why: t('You answered {n} questions from agents {when}.', { n: num(s.value), when }) }
  return { title: t('Say long messages instead of typing them'), why: t('You typed {n} long messages {when} and dictated none.', { n: s.long, when }) }
}

const ACTS = {
  notifications: [tx('Turn On Notifications'), 'bell', () => settings('notifications')],
  access: [tx('Start One That Asks Less'), 'edit', () => send('bridge-open-agent', { paneId: 'view:new' })],
  rule: [tx('Add a Rule'), 'book', (s) => openProjectMemory(s.memory, { add: 'rule' })],
  todos: [tx('Show To-dos'), 'check', () => { meetingsAt('todos'); openMeetings() }],
  routine: [tx('New Routine'), 'repeat', () => send('bridge-new-routine', {})],
  agent: [tx('New Agent on Its Own Branch'), 'branch', () => send('bridge-new-agent', { own: true })],
  dictation: [tx('Set Up Dictation'), 'mic', () => settings('dictation')],
}
export const actOf = (a) => ACTS[a] || null

// What you keep an eye on, by name.
export const FOCUS = {
  waiting: tx('Agents waiting for answers'), stopped: tx('Agents stopped or turned down'), open: tx('Action items with no agent'), away: tx('Agents working while you\'re away'),
  together: tx('Agents side by side'), answers: tx('Questions you answer'), dictated: tx('Words dictated'),
}
// Its number when you began, and where it is: never whether that's good.
export function going(f) {
  const end = f.weeks.at(-1)
  const open = f.id === 'open' // (how many there are, not how many a week)
  const now = f.now == null ? null : unit(f.id, f.now)
  // (Begun in a week that isn't a whole one: that's the first to go by.)
  if (f.base == null) return `${now == null ? '' : `${open ? t('{now} now.', { now }) : t('{now} so far this week.', { now })} `}${t('Your first whole week shows here on the Monday after it.')}`
  const began = unit(f.id, f.base)
  if (!end) return now == null ? t('{began} when you began.', { began }) : open ? t('{began} when you began, {now} now.', { began, now }) : t('{began} when you began, {now} so far this week.', { began, now })
  return t('{began} when you began, {last} last week.', { began, last: unit(f.id, end.value) })
}

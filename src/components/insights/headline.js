import { t, locale } from '../../i18n/index.js'
import { headline } from '../../../shared/headline.js'
import { time } from './charts.jsx'
import { num } from './week.js'

// Overview's headline in words (shared/headline.js picks it, by rules): what a period's most useful fact
// is, and at most two more under it.
const at = (iso) => new Date(iso).toLocaleString(locale(), { weekday: 'long', hour: 'numeric', minute: '2-digit' })
export const inWhen = (which) => (which === 'last' ? t('last week') : which === 'now' ? t('so far this week') : t('in the last 30 days'))

// The headline itself, whole: "Your agents opened 9 pull requests last week, mostly in acme-billing."
function big(x, which) {
  const when = inWhen(which)
  const p = { n: num(x.n || 0), when, project: x.where, time: x.ms ? time(x.ms) : '' }
  const one = x.n === 1
  if (x.id === 'held') return x.where ? t('Agents waited {time} for answers {when}, longer than they worked, mostly in {project}.', p) : t('Agents waited {time} for answers {when}, longer than they worked.', p)
  if (x.id === 'merged') return one ? t('Your agents merged 1 pull request {when}.', p) : x.where ? t('Your agents merged {n} pull requests {when}, mostly in {project}.', p) : t('Your agents merged {n} pull requests {when}.', p)
  if (x.id === 'opened') return one ? t('Your agents opened 1 pull request {when}.', p) : x.where ? t('Your agents opened {n} pull requests {when}, mostly in {project}.', p) : t('Your agents opened {n} pull requests {when}.', p)
  if (x.id === 'commits') return one ? t('Your agents made 1 commit {when}.', p) : x.where ? t('Your agents made {n} commits {when}, mostly in {project}.', p) : t('Your agents made {n} commits {when}.', p)
  if (x.id === 'alone') return t('Your agents worked {time} straight on their own {when}.', p)
  if (x.id === 'files') return one ? t('Your agents changed 1 file {when}.', p) : x.where ? t('Your agents changed {n} files {when}, mostly in {project}.', p) : t('Your agents changed {n} files {when}.', p)
  if (x.id === 'waited') return x.where ? t('Agents waited {time} for answers {when}, mostly in {project}.', p) : t('Agents waited {time} for answers {when}.', p)
  if (x.id === 'worked') return x.projects > 1 ? t('Your agents worked {time} across {projects} projects {when}.', { ...p, projects: x.projects }) : t('Your agents worked {time} {when}.', p)
  return x.n === 1 ? t('You had 1 meeting {when}, and no work from your agents.', p) : t('You had {n} meetings {when}, and no work from your agents.', p)
}
// A fact under it, a short sentence of its own.
function small(x) {
  const p = { n: num(x.n || 0), project: x.where, time: x.ms ? time(x.ms) : '' }
  const one = x.n === 1
  if (x.id === 'merged') return one ? t('They merged 1 pull request.') : t('They merged {n} pull requests.', p)
  if (x.id === 'opened') return one ? t('They opened 1 pull request.') : t('They opened {n} pull requests.', p)
  if (x.id === 'commits') return one ? t('They made 1 commit.') : t('They made {n} commits.', p)
  if (x.id === 'files') return one ? t('They changed 1 file.') : t('They changed {n} files.', p)
  if (x.id === 'alone') return t('Their longest stretch on their own was {time}, from {when}.', { ...p, when: at(x.at) })
  if (x.id === 'waited') return x.where ? t('They waited {time} for answers, mostly in {project}.', p) : t('They waited {time} for answers.', p)
  if (x.id === 'worked') return t('They worked {time} in all.', p)
  return one ? t('You had 1 meeting.') : t('You had {n} meetings.', p)
}
// Against the period before: this week, with last week by the same day and time.
export const against = (x, which) => {
  if (!x.was || x.n == null) return null
  const was = num(x.was)
  if (which === 'now') return x.n === x.was ? t('As many as by this point last week.') : x.n > x.was ? t('Up from {was} by this point last week.', { was }) : t('It was {was} by this point last week.', { was })
  return x.n === x.was ? t('As many as the week before.') : x.n > x.was ? t('Up from {was} the week before.', { was }) : t('It was {was} the week before.', { was })
}

// w: a period (server/insightsyou.js shown). shown: the numbers under it. -> { id, text, under } or null,
// with nothing to say.
export function say(w, which, shown) {
  const { top, more } = headline(w, shown)
  if (!top) return null
  const vs = against(top, which)
  const start = top.id === 'alone' ? t('From {when}.', { when: at(top.at) }) : null
  return { id: top.id, text: big(top, which), under: [vs || start, ...more.slice(0, vs || start ? 1 : 2).map(small)].filter(Boolean).join(' ') }
}

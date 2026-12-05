// When a reminder is, in words, in the app's language: shared/ask/when.js's sayWhen, its times and
// days written in the language picked (locale()) and its phrases put through t(). The phrases are
// listed here with tx() so scripts/i18n.js finds them for the packs (the ask suite checks this list
// is sayWhen's WHEN_PHRASES).
import { sayWhen } from '../../shared/ask/when.js'
import { t, tx, locale } from '../i18n/index.js'

export const PHRASES = [tx('in a minute'), tx('in {n} minutes'), tx('today at {time}'), tx('tomorrow at {time}'), tx('{day} at {time}'), tx('on {date} at {time}')]

export const whenSaid = (at, now = new Date()) => (at ? sayWhen(at, now, locale(), (s, v) => t(s, v)) : '')

// Numbers as people type them (1,234.5, 300k, 1.2M, 50 lakh, $1,200, ₹2 cr) and as they're shown,
// for Calculate and Convert (index.js). Nothing here runs what's typed as code.

// (English marked for the translations, translated where it shows.)
export const tx = (s) => s

// The line as the readers want it: lower case, one space, the signs people paste made plain.
export const norm = (s) => String(s ?? '')
  .replace(/[×✕✖]/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-').replace(/[“”″]/g, '"').replace(/[‘’′]/g, "'")
  .replace(/ | /g, ' ').replace(/\s+/g, ' ').trim().replace(/[?=]+$/, '').trim().toLowerCase()

// ---------- Money ----------
// A currency by its sign or its code, as people write it.
export const CURRENCY = {
  '$': 'USD', 'us$': 'USD', usd: 'USD', dollar: 'USD', dollars: 'USD', '€': 'EUR', eur: 'EUR', euro: 'EUR', euros: 'EUR',
  '£': 'GBP', gbp: 'GBP', pound: 'GBP', pounds: 'GBP', '₹': 'INR', rs: 'INR', 'rs.': 'INR', inr: 'INR', rupee: 'INR', rupees: 'INR',
  '¥': 'JPY', jpy: 'JPY', yen: 'JPY', a$: 'AUD', aud: 'AUD', c$: 'CAD', cad: 'CAD', chf: 'CHF', cny: 'CNY', yuan: 'CNY',
  sgd: 'SGD', hkd: 'HKD', nzd: 'NZD', sek: 'SEK', nok: 'NOK', dkk: 'DKK', krw: 'KRW', '₩': 'KRW', mxn: 'MXN', brl: 'BRL', zar: 'ZAR',
  aed: 'AED', try: 'TRY', pln: 'PLN', czk: 'CZK', huf: 'HUF', ils: 'ILS', '₪': 'ILS', thb: 'THB', idr: 'IDR', php: 'PHP', myr: 'MYR', isk: 'ISK', ron: 'RON', bgn: 'BGN',
}
// How much a word after a number makes it: 300k, 1.2 million, 50 lakh, 2 cr.
// (Lakh and crore are rupees: 50 lakh is ₹50,00,000.)
export const INDIAN = /^(?:lakhs?|lacs?|crores?|cr)$/
const TIMES = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, t: 1e12, trillion: 1e12, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 }
const SIGNS = '(?:us\\$|a\\$|c\\$|[$€£₹¥₩₪]|rs\\.?(?=\\s*\\d))'
const CODES = Object.keys(CURRENCY).filter((k) => /^[a-z.]+$/.test(k)).sort((a, b) => b.length - a.length).map((k) => k.replace('.', '\\.')).join('|')
const DIGITS = '\\d[\\d,]*(?:\\.\\d+)?|\\.\\d+'
const AMOUNT = new RegExp(`^(-)?\\s*(${SIGNS})?\\s*(-)?\\s*(${DIGITS})(e[+-]?\\d+)?\\s*(k|thousand|mn|m|million|bn|b|billion|t|trillion|lakhs?|lacs?|crores?|cr)?\\s*(${CODES}|${SIGNS})?$`)
// A whole number as typed, with its commas (1,234.5) or none: null when it isn't one.
export function plainNumber(s) {
  const m = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:e[+-]?\d+)?$/i.exec(String(s).trim())
  if (!m || !/\d/.test(s)) return null
  const n = Number(String(s).replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}
// An amount: { n, cur } (cur the currency's code, or null), or null when the words aren't one.
export function amount(s) {
  const m = AMOUNT.exec(String(s).trim().toLowerCase())
  if (!m) return null
  const [, neg1, sign, neg2, digits, exp, times, after] = m
  if (/,/.test(digits) && !/^\d{1,3}(,\d{2,3})*(\.\d+)?$/.test(digits)) return null
  let n = Number(digits.replace(/,/g, '') + (exp || ''))
  if (!Number.isFinite(n)) return null
  if (times) n *= TIMES[times]
  if (neg1 || neg2) n = -n
  const cur = CURRENCY[sign] || CURRENCY[after] || (INDIAN.test(times || '') ? 'INR' : null)
  return { n, cur }
}

// ---------- Words to numbers ----------
// The tokens of a line for the readers that take their numbers in any order (a loan's amount, rate
// and years): amounts (with a currency and 300k's k), percentages, lengths of time, and words.
//   { k: 'num', n, cur } · { k: 'pct', n } · { k: 'time', n, unit: 'y'|'mo'|'w'|'d'|'h' } · { k: 'word', w }
const TIME_UNITS = { y: 'y', yr: 'y', yrs: 'y', year: 'y', years: 'y', mo: 'mo', mos: 'mo', month: 'mo', months: 'mo', w: 'w', wk: 'w', wks: 'w', week: 'w', weeks: 'w', d: 'd', day: 'd', days: 'd', h: 'h', hr: 'h', hrs: 'h', hour: 'h', hours: 'h' }
const TOKEN = new RegExp(`(${SIGNS}\\s*)?(-?(?:${DIGITS}))(e[+-]?\\d+)?\\s*(%|percent\\b|pct\\b|per cent\\b|k\\b|thousand\\b|mn\\b|m\\b|million\\b|bn\\b|b\\b|billion\\b|lakhs?\\b|lacs?\\b|crores?\\b|cr\\b|(?:yrs?|years?|y|mos?|months?|wks?|weeks?|w|days?|d|hrs?|hours?|h)\\b)?(?:\\s*(${CODES})\\b)?|([a-z$€£₹¥]+[a-z'.]*)`, 'gi')
export function tokens(line) {
  const out = []
  const s = norm(line)
  let m
  TOKEN.lastIndex = 0
  while ((m = TOKEN.exec(s))) {
    const [, sign, digits, exp, after, code, word] = m
    if (word) { out.push({ k: 'word', w: word }); continue }
    if (/,/.test(digits) && !/^-?\d{1,3}(,\d{2,3})*(\.\d+)?$/.test(digits)) return null
    let n = Number(digits.replace(/,/g, '') + (exp || ''))
    if (!Number.isFinite(n)) return null
    const a = (after || '').toLowerCase()
    const cur = CURRENCY[(sign || '').trim()] || CURRENCY[code] || (INDIAN.test(a) ? 'INR' : null)
    if (/^(%|percent|pct|per cent)$/.test(a)) out.push({ k: 'pct', n })
    else if (TIME_UNITS[a]) out.push({ k: 'time', n, unit: TIME_UNITS[a] })
    else out.push({ k: 'num', n: TIMES[a] ? n * TIMES[a] : n, cur })
  }
  return out
}
// A length of time as months, or years.
export const monthsOf = (t) => (t.unit === 'y' ? t.n * 12 : t.unit === 'mo' ? t.n : t.unit === 'w' ? (t.n * 7 * 12) / 365.25 : t.unit === 'd' ? (t.n * 12) / 365.25 : NaN)
export const yearsOf = (t) => monthsOf(t) / 12
// The first token of a kind, taken out of the list (the readers take what's theirs as they go).
export function take(list, k, test = () => true) {
  const i = list.findIndex((x) => x.k === k && test(x))
  return i < 0 ? null : list.splice(i, 1)[0]
}
// The words of a line, for what it's asking.
export const words = (list) => list.filter((x) => x.k === 'word').map((x) => x.w)
// Whether the line has one of these words.
export const has = (list, ...ws) => list.some((x) => x.k === 'word' && ws.includes(x.w))
export const curOf = (list) => list.find((x) => x.cur)?.cur || null

// ---------- Shown ----------
// A number with at most `digits` figures that count, in the language's way; big or tiny ones as
// 1.2e+21. (0.1 + 0.2 shows as 0.3.)
export function shown(n, locale, digits = 10) {
  if (typeof n === 'bigint') return n.toLocaleString(locale || 'en-US')
  if (!Number.isFinite(n)) return Number.isNaN(n) ? '—' : n > 0 ? '∞' : '-∞'
  const a = Math.abs(n)
  if (a !== 0 && (a >= 1e15 || a < 1e-9)) return n.toExponential(Math.min(digits, 10) - 1).replace(/\.?0+e/, 'e')
  const x = Number(n.toPrecision(Math.min(Math.max(digits, 1), 15)))
  return new Intl.NumberFormat(locale || 'en-US', { maximumSignificantDigits: Math.min(Math.max(digits, 1), 21), maximumFractionDigits: 20 }).format(x === 0 ? 0 : x)
}
// To so many places after the point (always that many).
export const fixed = (n, places, locale) => (Number.isFinite(n) ? new Intl.NumberFormat(locale || 'en-US', { minimumFractionDigits: places, maximumFractionDigits: places }).format(n) : shown(n))
// Up to so many places, fewer when they're nought.
export const upTo = (n, places, locale) => (Number.isFinite(n) ? new Intl.NumberFormat(locale || 'en-US', { maximumFractionDigits: places }).format(roundTo(n, places) || 0) : shown(n))
export const pct = (n, locale, places = 2) => `${upTo(n, places, locale)}%`
// Rounded half away from nought to so many places, as a person would (1.005 to 1.01).
export function roundTo(n, places = 0) {
  if (!Number.isFinite(n)) return n
  const s = Math.sign(n) || 1
  const r = Number(`${Math.round(Number(`${Math.abs(n)}e${places}`))}e-${places}`)
  return Number.isFinite(r) ? s * r : n
}
// To the cent.
export const cents = (n) => roundTo(n, 2)
// Money: in its currency when it has one, else as a number to the cent. Rupees from a lakh up say
// lakh and crore too (₹57.97 lakh), as they're said.
export function money(n, cur, locale, { whole = false, words = false } = {}) {
  if (!Number.isFinite(n)) return shown(n)
  // (Rupees grouped in lakhs and crores, as they're written: ₹11,61,695.)
  const loc = cur === 'INR' && (!locale || /^en\b/i.test(locale)) ? 'en-IN' : locale || 'en-US'
  if (cur === 'INR' && words && Math.abs(n) >= 1e5) {
    const [v, w] = Math.abs(n) >= 1e7 ? [n / 1e7, 'cr'] : [n / 1e5, 'lakh']
    return `₹${upTo(v, 2, 'en-IN')} ${w}`
  }
  const places = whole ? 0 : undefined
  try {
    if (cur) return new Intl.NumberFormat(loc, { style: 'currency', currency: cur, minimumFractionDigits: places, maximumFractionDigits: places }).format(n)
  } catch { /* a code Intl doesn't know */ }
  return `${cur && !CURRENCY_SIGN[cur] ? `${cur} ` : ''}${fixed(n, whole ? 0 : 2, loc)}`
}
const CURRENCY_SIGN = { USD: '$', EUR: '€', GBP: '£', INR: '₹', JPY: '¥' }
// A count of things, in words: 1 month, 2 months.
export const plural = (n, one, many, locale) => `${shown(n, locale)} ${n === 1 ? one : many}`
// The result of a calculator: the answer, the line it makes in words, the working, what Copy takes.
// value: the answer as a number (NaN when it isn't one, a date or a list); copy: the answer as
// plain text.
export function result({ answer, value = NaN, unit = '', line = null, rows = [], note = null, copy = null, more = null }) {
  return { answer, value, unit, line: line || answer, rows: rows.filter(Boolean), note, copy: copy ?? answer, ...(more || {}) }
}
// Instead of an answer: why there's none ({ why: English with {placeholders}, ...what fills them }).
export const why = (w, at = {}) => ({ why: w, ...at })

// ---------- A calculator's form ----------
// Its fields: what each is called, its kind (number, money, percent, choice, text, lines, date,
// time, currency) and what it starts at. One form serves every calculator (Calculate.jsx).
export const F = {
  num: (id, label, def = '', more = {}) => ({ id, label, type: 'number', default: def, ...more }),
  money: (id, label, def = '', more = {}) => ({ id, label, type: 'money', default: def, ...more }),
  pct: (id, label, def = '', more = {}) => ({ id, label, type: 'percent', default: def, ...more }),
  choice: (id, label, choices, def, more = {}) => ({ id, label, type: 'choice', choices, default: def ?? choices[0][0], ...more }),
  text: (id, label, def = '', more = {}) => ({ id, label, type: 'text', default: def, ...more }),
  lines: (id, label, def = '', more = {}) => ({ id, label, type: 'lines', default: def, ...more }),
  date: (id, label, def = '', more = {}) => ({ id, label, type: 'date', default: def, ...more }),
  cur: (def = '') => ({ id: 'cur', label: tx('Currency'), type: 'currency', default: def }),
}
// What a form gave that's needed and isn't a number: said, and the form says which field.
export class Need extends Error { constructor(w, at = {}) { super(w); this.at = at } }
// A field's number: typed as an amount (300k, 1,200, 6.5%) or a number; missing, Need.
export function N(v, label, { min = -Infinity, max = Infinity, whole = false, optional = false } = {}) {
  if (typeof v === 'number') { if (Number.isFinite(v)) return check(v, label, min, max, whole); throw new Need(tx('{field} needs a number.'), { field: label }) }
  const s = String(v ?? '').trim().replace(/%$/, '').trim()
  if (!s) { if (optional) return null; throw new Need(tx('Fill in {field}.'), { field: label }) }
  const a = amount(s)
  if (!a) throw new Need(tx('{field} needs a number.'), { field: label })
  return check(a.n, label, min, max, whole)
}
function check(n, label, min, max, whole) {
  if (whole && !Number.isInteger(n)) throw new Need(tx('{field} needs a whole number.'), { field: label })
  if (n < min) throw new Need(min === 0 ? tx('{field} can\'t be below nought.') : tx('{field} needs to be at least {min}.'), { field: label, min })
  if (n > max) throw new Need(tx('{field} needs to be at most {max}.'), { field: label, max })
  return n
}

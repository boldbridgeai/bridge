// Calculate and convert: a line typed, worked out as you type, with no model and nothing sent
// anywhere. The phone's Calculate and Convert (src/phonetools) asks calculate(); the basics are here
// (sums, percentages, units), and the rest of the everyday calculators go in CALCULATORS, each:
//
//   { id, name, examples: ['15% of 80'], read(line, { locale }) -> result | null }
//
// tried in order, the first that reads the line answering. null: not one of its lines (the next is
// tried); a result: { value (a number), unit (what it's in, or ''), line (the whole answer in words,
// "5 km = 3.107 mi"), why (instead, when the line is one of its own but has no answer) }.
// English marked for the translations (tx), translated where it shows.
const tx = (s) => s
const said = (why, at = {}) => ({ why, ...at })

// ---------- Numbers ----------
// As people write them: 1,234.5 and 1 234,5 aside, a point for the decimals; 1e3; ½ isn't one.
const NUM = /^\d[\d,]*(?:\.\d+)?(?:e[+-]?\d+)?|^\.\d+(?:e[+-]?\d+)?/i
const toNumber = (s) => Number(String(s).replace(/,(?=\d{3}(?:\D|$))/g, ''))
// Shown with at most 10 figures that count (7 for a measurement), in the language's way, and big or
// tiny ones as 1.2e+21.
export function shown(n, locale, digits = 10) {
  if (!Number.isFinite(n)) return String(n)
  const a = Math.abs(n)
  if (a !== 0 && (a >= 1e15 || a < 1e-9)) return n.toExponential(6).replace(/\.?0+e/, 'e')
  return new Intl.NumberFormat(locale || undefined, { maximumSignificantDigits: digits }).format(n)
}

// ---------- Sums ----------
// + − × ÷ ^, brackets, a % after a number (a hundredth; 80 + 15% is 92), ! after one, and sqrt, cbrt,
// abs, round, floor, ceil, sin, cos, tan (in degrees, as a calculator has them), log (base 10), ln,
// exp, pi and e. Read by hand, never run as code.
const FUNCS = {
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: (x) => Math.sin((x * Math.PI) / 180), cos: (x) => Math.cos((x * Math.PI) / 180), tan: (x) => Math.tan((x * Math.PI) / 180),
  log: Math.log10, ln: Math.log, exp: Math.exp,
}
const CONSTS = { pi: Math.PI, 'π': Math.PI, e: Math.E }
function factorial(n) {
  if (n < 0 || !Number.isInteger(n)) return NaN
  if (n > 170) return Infinity
  let r = 1
  for (let i = 2; i <= n; i++) r *= i
  return r
}
class Unread extends Error {}
export function evaluate(line) {
  const s = String(line).replace(/[×✕]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\*\*/g, '^').trim()
  let i = 0
  const space = () => { while (s[i] === ' ') i++ }
  const peek = () => { space(); return s[i] }
  const eat = (c) => { if (peek() === c) { i++; return true } return false }
  // value, and whether it was a percentage (for 80 + 15%).
  function expr() {
    let a = term()
    for (;;) {
      const c = peek()
      if (c !== '+' && c !== '-') return a
      i++
      const b = term()
      const v = b.pct ? a.v * (1 + (c === '+' ? b.v : -b.v)) : c === '+' ? a.v + b.v : a.v - b.v
      a = { v }
    }
  }
  function term() {
    let a = power()
    for (;;) {
      const c = peek()
      if (c === '*' || c === '/') { i++; const b = power(); a = { v: c === '*' ? a.v * b.v : a.v / b.v, zero: c === '/' && b.v === 0 } ; if (a.zero) throw Object.assign(new Unread(), { zero: true }) }
      else if (c === '(' || /[a-zπ]/i.test(c || '')) { const b = power(); a = { v: a.v * b.v } } // 2(3), 2pi
      else return a
    }
  }
  function power() {
    const a = unary()
    if (eat('^')) { const b = unary(); return { v: a.v ** b.v } }
    return a
  }
  function unary() {
    if (eat('-')) { const a = unary(); return { v: -a.v, pct: a.pct } }
    if (eat('+')) return unary()
    return postfix()
  }
  function postfix() {
    let a = primary()
    for (;;) {
      if (eat('%')) a = { v: a.v / 100, pct: true }
      else if (eat('!')) a = { v: factorial(a.v) }
      else return a
    }
  }
  function primary() {
    space()
    if (eat('(')) { const a = expr(); if (!eat(')')) throw new Unread(); return { v: a.v } }
    const m = NUM.exec(s.slice(i))
    if (m) { i += m[0].length; return { v: toNumber(m[0]) } }
    const w = /^[a-zπ]+/i.exec(s.slice(i))
    if (w) {
      const name = w[0].toLowerCase()
      if (FUNCS[name]) { i += w[0].length; const a = peek() === '(' ? primary() : power(); return { v: FUNCS[name](a.v) } }
      if (name in CONSTS) { i += w[0].length; return { v: CONSTS[name] } }
    }
    throw new Unread()
  }
  try {
    const r = expr()
    space()
    if (i < s.length) return null
    return r.v
  } catch (e) {
    if (e?.zero) return said(tx('Dividing by zero has no answer.'))
    if (e instanceof Unread) return null
    throw e
  }
}
// A line that's only a number isn't a sum to answer.
const sums = {
  id: 'sum', name: tx('Sums'), examples: ['12 × 4.5', '(1200 - 150) / 3', '80 + 15%', '2^10'],
  read(line, { locale }) {
    if (!/[-+*/^%!×÷−()]|\b(sqrt|cbrt|abs|round|floor|ceil|sin|cos|tan|log|ln|exp)\b/i.test(line) || /^\s*[-+]?[\d.,]+\s*$/.test(line)) return null
    const v = evaluate(line)
    if (v == null) return null
    if (v.why) return v
    if (!Number.isFinite(v)) return said(Number.isNaN(v) ? tx('That has no answer as a number.') : tx('That\'s too big to work out.'))
    return { value: v, unit: '', line: `${line.trim()} = ${shown(v, locale)}` }
  },
}

// ---------- Percentages ----------
// 15% of 80; what is 15% of 80; 12 is what % of 80; 80 to 92 (what % it went up or down).
const percent = {
  id: 'percent', name: tx('Percentages'), examples: ['15% of 80', '12 is what % of 80', '80 to 92 as %'],
  read(line, { locale }) {
    const l = line.trim().toLowerCase().replace(/\?$/, '')
    let m = /^(?:what(?:'s| is)\s+)?([\d.,]+)\s*%\s*of\s+(.+)$/.exec(l)
    if (m) {
      const of = evaluate(m[2])
      if (of == null || of.why) return null
      const v = (toNumber(m[1]) / 100) * of
      return { value: v, unit: '', line: `${m[1]}% of ${shown(of, locale)} = ${shown(v, locale)}` }
    }
    m = /^([\d.,]+)\s+is\s+what\s*(?:%|percent)\s+of\s+([\d.,]+)$/.exec(l)
    if (m) {
      const whole = toNumber(m[2])
      if (!whole) return said(tx('Dividing by zero has no answer.'))
      const v = (toNumber(m[1]) / whole) * 100
      return { value: v, unit: '%', line: `${m[1]} is ${shown(v, locale)}% of ${m[2]}` }
    }
    m = /^(?:from\s+)?([\d.,]+)\s+to\s+([\d.,]+)\s+(?:as\s+)?(?:%|percent|a percentage)$/.exec(l)
    if (m) {
      const a = toNumber(m[1])
      if (!a) return said(tx('Dividing by zero has no answer.'))
      const v = ((toNumber(m[2]) - a) / a) * 100
      return { value: v, unit: '%', line: `${m[1]} to ${m[2]} is ${v >= 0 ? '+' : ''}${shown(v, locale)}%` }
    }
    return null
  },
}

// ---------- Units ----------
// Each kind's units in its own base (metres, kilograms, litres, square metres, metres a second,
// bytes, seconds), with the names people write; temperature apart, since it isn't a multiple.
const plural = (...names) => names.flatMap((n) => [n, `${n}s`])
const KINDS = {
  length: [['mm', 0.001, ...plural('millimeter', 'millimetre')], ['cm', 0.01, ...plural('centimeter', 'centimetre')], ['m', 1, 'meter', 'meters', 'metre', 'metres'], ['km', 1000, 'kms', ...plural('kilometer', 'kilometre')], ['in', 0.0254, 'inch', 'inches', '"'], ['ft', 0.3048, 'foot', 'feet', "'"], ['yd', 0.9144, 'yds', ...plural('yard')], ['mi', 1609.344, ...plural('mile')], ['nmi', 1852, ...plural('nautical mile')]],
  mass: [['mg', 1e-6, ...plural('milligram')], ['g', 0.001, 'gr', ...plural('gram')], ['kg', 1, 'kgs', 'kilo', 'kilos', ...plural('kilogram')], ['t', 1000, ...plural('tonne', 'metric ton')], ['oz', 0.028349523125, 'ounce', 'ounces'], ['lb', 0.45359237, 'lbs', ...plural('pound')], ['st', 6.35029318, 'stone', 'stones']],
  volume: [['ml', 0.001, ...plural('milliliter', 'millilitre')], ['cl', 0.01, ...plural('centiliter', 'centilitre')], ['l', 1, 'ltr', ...plural('liter', 'litre')], ['tsp', 0.00492892159375, ...plural('teaspoon')], ['tbsp', 0.01478676478125, ...plural('tablespoon')], ['fl oz', 0.0295735295625, 'floz', ...plural('fluid ounce')], ['cup', 0.2365882365, 'cups'], ['pt', 0.473176473, ...plural('pint')], ['qt', 0.946352946, ...plural('quart')], ['gal', 3.785411784, ...plural('gallon')], ['m³', 1000, 'm3', ...plural('cubic meter', 'cubic metre')]],
  area: [['cm²', 1e-4, 'cm2', ...plural('square centimeter', 'square centimetre')], ['m²', 1, 'm2', 'sqm', ...plural('square meter', 'square metre')], ['km²', 1e6, 'km2', ...plural('square kilometer', 'square kilometre')], ['ft²', 0.09290304, 'ft2', 'sqft', 'sq ft', 'square foot', 'square feet'], ['acre', 4046.8564224, 'acres'], ['ha', 10000, ...plural('hectare')], ['mi²', 2589988.110336, 'mi2', ...plural('square mile')]],
  speed: [['m/s', 1, 'mps', 'meters per second', 'metres per second'], ['km/h', 1000 / 3600, 'kmh', 'kph', 'kmph', 'kilometers per hour', 'kilometres per hour'], ['mph', 0.44704, 'miles per hour'], ['kn', 1852 / 3600, 'knot', 'knots'], ['ft/s', 0.3048, 'fps', 'feet per second']],
  data: [['bit', 1 / 8, 'bits'], ['B', 1, 'byte', 'bytes'], ['KB', 1e3, 'kilobyte', 'kilobytes'], ['MB', 1e6, 'megabyte', 'megabytes'], ['GB', 1e9, 'gigabyte', 'gigabytes'], ['TB', 1e12, 'terabyte', 'terabytes'], ['KiB', 1024, 'kibibyte', 'kibibytes'], ['MiB', 1024 ** 2, 'mebibyte', 'mebibytes'], ['GiB', 1024 ** 3, 'gibibyte', 'gibibytes'], ['TiB', 1024 ** 4, 'tebibyte', 'tebibytes']],
  time: [['ms', 0.001, ...plural('millisecond')], ['s', 1, 'sec', 'secs', ...plural('second')], ['min', 60, 'mins', ...plural('minute')], ['h', 3600, 'hr', 'hrs', ...plural('hour')], ['day', 86400, 'days', 'd'], ['week', 604800, 'weeks', 'wk'], ['year', 31557600, 'years', 'yr', 'yrs']],
  temperature: [['°C', 'c', 'c', 'celsius', 'degc', 'deg c', 'degrees c', 'degrees celsius', 'centigrade'], ['°F', 'f', 'f', 'fahrenheit', 'degf', 'deg f', 'degrees f', 'degrees fahrenheit'], ['K', 'k', 'k', 'kelvin', 'kelvins']],
}
// Name (as typed, lower case) -> { kind, unit, k }. Capitals matter only for data (Mb isn't MB):
// bytes are read either way, bits only as written.
const NAMES = new Map()
for (const [kind, units] of Object.entries(KINDS)) {
  for (const [unit, k, ...names] of units) for (const n of [unit, ...names]) { const key = n.toLowerCase(); if (!NAMES.has(key)) NAMES.set(key, { kind, unit, k }) }
}
const unitOf = (name) => {
  const n = String(name).trim().replace(/^degrees?\s+/i, 'degrees ').replace(/\s+/g, ' ')
  return NAMES.get(n.toLowerCase()) || NAMES.get(n.replace(/^°/, '').toLowerCase()) || null
}
const TEMP = { c: [(x) => x, (x) => x], f: [(x) => ((x - 32) * 5) / 9, (x) => (x * 9) / 5 + 32], k: [(x) => x - 273.15, (x) => x + 273.15] }
const units = {
  id: 'units', name: tx('Units'), examples: ['5 km in miles', '72 °F to °C', '3 cups in ml', '1.5 GB in MB'],
  read(line, { locale }) {
    const m = /^\s*(-?[\d.,]+(?:e[+-]?\d+)?)\s*(.+?)\s+(?:in|to|into|as|=|->|→)\s+(.+?)\s*\??\s*$/i.exec(line)
    if (!m) return null
    const from = unitOf(m[2])
    const to = unitOf(m[3])
    if (!from || !to) return null
    if (from.kind !== to.kind) return said(tx('{from} and {to} measure different things.'), { from: from.unit, to: to.unit })
    const x = toNumber(m[1])
    const v = from.kind === 'temperature' ? TEMP[to.k][1](TEMP[from.k][0](x)) : (x * from.k) / to.k
    return { value: v, unit: to.unit, line: `${shown(x, locale)} ${from.unit} = ${shown(v, locale, 7)} ${to.unit}` }
  },
}

// The calculators, in the order they're tried: the slot for the rest (⌘K's Calculate and Convert).
export const CALCULATORS = [percent, units, sums]

// The answer for a line: { id, value, unit, line }, { why } when it's a line one reads but has no
// answer, or null when none reads it (still being typed, or something else).
export function calculate(line, { locale } = {}) {
  const l = String(line ?? '').trim()
  if (!l) return null
  for (const c of CALCULATORS) {
    let r = null
    try { r = c.read(l, { locale }) } catch { r = null }
    if (r) return { id: c.id, ...r }
  }
  return null
}
export const EXAMPLES = CALCULATORS.flatMap((c) => c.examples.slice(0, 1))

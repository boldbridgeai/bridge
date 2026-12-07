// Units: length, weight, volume, area, speed, temperature, time, data, energy, pressure, power and
// angles, and the kitchen's (cups of flour in grams, oven temperatures and gas marks, a recipe for
// more people), and shoe sizes. "3 ft in cm", "5'11\" in cm", "100 f to c", "1 cup flour in grams".
import { tx, norm, shown, upTo, result, why, plainNumber } from './num.js'

// Each: [kind, how many of the kind's base unit one is, shown as, what people call it…]. The bases:
// metre, kilogram, litre, square metre, metre a second, second, byte, joule, pascal, watt, degree.
const U = [
  ['length', 1e-9, 'nm', 'nm', 'nanometer', 'nanometers', 'nanometre', 'nanometres'],
  ['length', 1e-6, 'µm', 'µm', 'um', 'micron', 'microns', 'micrometer', 'micrometers', 'micrometre', 'micrometres'],
  ['length', 1e-3, 'mm', 'mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres'],
  ['length', 1e-2, 'cm', 'cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'],
  ['length', 1, 'm', 'm', 'meter', 'meters', 'metre', 'metres'],
  ['length', 1e3, 'km', 'km', 'kilometer', 'kilometers', 'kilometre', 'kilometres', 'kms'],
  ['length', 0.0254, 'in', 'in', 'inch', 'inches', '"'],
  ['length', 0.3048, 'ft', 'ft', 'foot', 'feet', "'"],
  ['length', 0.9144, 'yd', 'yd', 'yard', 'yards', 'yds'],
  ['length', 1609.344, 'mi', 'mi', 'mile', 'miles'],
  ['length', 1852, 'nmi', 'nmi', 'nautical mile', 'nautical miles'],
  ['mass', 1e-9, 'µg', 'µg', 'mcg', 'microgram', 'micrograms'],
  ['mass', 1e-6, 'mg', 'mg', 'milligram', 'milligrams'],
  ['mass', 1e-3, 'g', 'g', 'gram', 'grams', 'gm', 'gms'],
  ['mass', 1, 'kg', 'kg', 'kilogram', 'kilograms', 'kilo', 'kilos', 'kgs'],
  ['mass', 1000, 't', 'tonne', 'tonnes', 'metric ton', 'metric tons'],
  ['mass', 0.45359237, 'lb', 'lb', 'lbs', 'pound', 'pounds'],
  ['mass', 0.028349523125, 'oz', 'oz', 'ounce', 'ounces'],
  ['mass', 6.35029318, 'st', 'st', 'stone', 'stones'],
  ['mass', 907.18474, 'short ton', 'ton', 'tons', 'short ton', 'short tons', 'us ton', 'us tons'],
  ['mass', 1016.0469088, 'long ton', 'long ton', 'long tons', 'uk ton', 'imperial ton'],
  ['mass', 0.0002, 'ct', 'carat', 'carats', 'ct'],
  ['volume', 1e-3, 'mL', 'ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres', 'cc', 'cm3', 'cm³', 'cubic centimeter', 'cubic centimeters'],
  ['volume', 1e-2, 'cL', 'cl', 'centiliter', 'centiliters', 'centilitre', 'centilitres'],
  ['volume', 0.1, 'dL', 'dl', 'deciliter', 'deciliters', 'decilitre', 'decilitres'],
  ['volume', 1, 'L', 'l', 'liter', 'liters', 'litre', 'litres', 'ltr'],
  ['volume', 1000, 'm³', 'm3', 'm³', 'cubic meter', 'cubic meters', 'cubic metre', 'cubic metres'],
  ['volume', 0.0295735295625, 'fl oz', 'fl oz', 'floz', 'fluid ounce', 'fluid ounces', 'fl. oz', 'fl.oz'],
  ['volume', 0.0284130625, 'UK fl oz', 'uk fl oz', 'imperial fl oz', 'imperial fluid ounce', 'imperial fluid ounces'],
  ['volume', 0.2365882365, 'cups', 'cup', 'cups'],
  ['volume', 0.25, 'metric cups', 'metric cup', 'metric cups'],
  ['volume', 0.01478676478125, 'tbsp', 'tbsp', 'tbs', 'tablespoon', 'tablespoons', 'tbl'],
  ['volume', 0.00492892159375, 'tsp', 'tsp', 'teaspoon', 'teaspoons'],
  ['volume', 0.473176473, 'pt', 'pint', 'pints', 'pt', 'us pint', 'us pints'],
  ['volume', 0.56826125, 'UK pt', 'uk pint', 'uk pints', 'imperial pint', 'imperial pints'],
  ['volume', 0.946352946, 'qt', 'quart', 'quarts', 'qt'],
  ['volume', 3.785411784, 'gal', 'gallon', 'gallons', 'gal', 'us gallon', 'us gallons'],
  ['volume', 4.54609, 'UK gal', 'uk gallon', 'uk gallons', 'imperial gallon', 'imperial gallons'],
  ['volume', 0.016387064, 'in³', 'in3', 'in³', 'cubic inch', 'cubic inches', 'cu in'],
  ['volume', 28.316846592, 'ft³', 'ft3', 'ft³', 'cubic foot', 'cubic feet', 'cu ft'],
  ['volume', 158.987294928, 'bbl', 'barrel', 'barrels', 'bbl'],
  ['area', 1e-6, 'mm²', 'mm2', 'mm²', 'sq mm', 'square millimeter', 'square millimeters', 'square millimetre', 'square millimetres'],
  ['area', 1e-4, 'cm²', 'cm2', 'cm²', 'sq cm', 'square centimeter', 'square centimeters', 'square centimetre', 'square centimetres'],
  ['area', 1, 'm²', 'm2', 'm²', 'sq m', 'sqm', 'sq meter', 'sq meters', 'square meter', 'square meters', 'square metre', 'square metres'],
  ['area', 1e6, 'km²', 'km2', 'km²', 'sq km', 'square kilometer', 'square kilometers', 'square kilometre', 'square kilometres'],
  ['area', 0.00064516, 'in²', 'in2', 'in²', 'sq in', 'square inch', 'square inches'],
  ['area', 0.09290304, 'ft²', 'ft2', 'ft²', 'sq ft', 'sqft', 'sq feet', 'square foot', 'square feet'],
  ['area', 0.83612736, 'yd²', 'yd2', 'yd²', 'sq yd', 'square yard', 'square yards'],
  ['area', 2589988.110336, 'mi²', 'mi2', 'mi²', 'sq mi', 'square mile', 'square miles'],
  ['area', 4046.8564224, 'acres', 'acre', 'acres', 'ac'],
  ['area', 1e4, 'ha', 'hectare', 'hectares', 'ha'],
  ['speed', 1, 'm/s', 'm/s', 'mps', 'meters per second', 'metres per second'],
  ['speed', 1 / 3.6, 'km/h', 'km/h', 'kmh', 'kph', 'kmph', 'km per hour', 'kilometers per hour', 'kilometres per hour'],
  ['speed', 0.44704, 'mph', 'mph', 'mi/h', 'miles per hour'],
  ['speed', 1852 / 3600, 'kn', 'knot', 'knots', 'kn', 'kt', 'kts'],
  ['speed', 0.3048, 'ft/s', 'ft/s', 'fps', 'feet per second'],
  ['time', 1e-3, 'ms', 'ms', 'millisecond', 'milliseconds'],
  ['time', 1, 's', 's', 'sec', 'secs', 'second', 'seconds'],
  ['time', 60, 'min', 'min', 'mins', 'minute', 'minutes'],
  ['time', 3600, 'h', 'h', 'hr', 'hrs', 'hour', 'hours'],
  ['time', 86400, 'days', 'day', 'days', 'd'],
  ['time', 604800, 'weeks', 'week', 'weeks', 'wk', 'wks'],
  ['time', 2629746, 'months', 'month', 'months'],
  ['time', 31556952, 'years', 'year', 'years', 'yr', 'yrs'],
  ['data', 0.125, 'bits', 'bit', 'bits'],
  ['data', 1, 'B', 'b', 'byte', 'bytes'],
  ['data', 1e3, 'KB', 'kb', 'kilobyte', 'kilobytes'],
  ['data', 1e6, 'MB', 'mb', 'megabyte', 'megabytes'],
  ['data', 1e9, 'GB', 'gb', 'gigabyte', 'gigabytes', 'gig', 'gigs'],
  ['data', 1e12, 'TB', 'tb', 'terabyte', 'terabytes'],
  ['data', 1e15, 'PB', 'pb', 'petabyte', 'petabytes'],
  ['data', 1024, 'KiB', 'kib', 'kibibyte', 'kibibytes'],
  ['data', 1024 ** 2, 'MiB', 'mib', 'mebibyte', 'mebibytes'],
  ['data', 1024 ** 3, 'GiB', 'gib', 'gibibyte', 'gibibytes'],
  ['data', 1024 ** 4, 'TiB', 'tib', 'tebibyte', 'tebibytes'],
  ['data', 1e6 / 8, 'Mbit', 'mbit', 'megabit', 'megabits'],
  ['data', 1e9 / 8, 'Gbit', 'gbit', 'gigabit', 'gigabits'],
  // Data rates, a byte a second the base: Mbps is megabits (an internet plan's), MB/s megabytes (a download's).
  ['rate', 0.125, 'bps', 'bps', 'bit/s', 'bits per second'],
  ['rate', 125, 'kbps', 'kbps', 'kbit/s', 'kilobits per second'],
  ['rate', 125e3, 'Mbps', 'mbps', 'mbit/s', 'megabits per second'],
  ['rate', 125e6, 'Gbps', 'gbps', 'gbit/s', 'gigabits per second'],
  ['rate', 1, 'B/s', 'b/s', 'bytes per second'],
  ['rate', 1e3, 'KB/s', 'kb/s', 'kilobytes per second'],
  ['rate', 1e6, 'MB/s', 'mb/s', 'megabytes per second'],
  ['rate', 1e9, 'GB/s', 'gb/s', 'gigabytes per second'],
  // A screen's: pixels and rem (16 px each, as browsers start).
  ['css', 1, 'px', 'px', 'pixel', 'pixels'],
  ['css', 16, 'rem', 'rem', 'rems'],
  ['css', 16, 'em', 'em', 'ems'],
  ['energy', 1, 'J', 'j', 'joule', 'joules'],
  ['energy', 1e3, 'kJ', 'kj', 'kilojoule', 'kilojoules'],
  ['energy', 4.184, 'cal', 'cal', 'calorie', 'calories'],
  ['energy', 4184, 'kcal', 'kcal', 'kilocalorie', 'kilocalories', 'food calories'],
  ['energy', 3600, 'Wh', 'wh', 'watt hour', 'watt hours'],
  ['energy', 3.6e6, 'kWh', 'kwh', 'kilowatt hour', 'kilowatt hours'],
  ['energy', 1055.05585262, 'BTU', 'btu', 'btus'],
  ['pressure', 1, 'Pa', 'pa', 'pascal', 'pascals'],
  ['pressure', 1e3, 'kPa', 'kpa', 'kilopascal', 'kilopascals'],
  ['pressure', 1e5, 'bar', 'bar', 'bars'],
  ['pressure', 6894.757293168, 'psi', 'psi'],
  ['pressure', 101325, 'atm', 'atm', 'atmosphere', 'atmospheres'],
  ['pressure', 133.322387415, 'mmHg', 'mmhg'],
  ['power', 1, 'W', 'w', 'watt', 'watts'],
  ['power', 1e3, 'kW', 'kw', 'kilowatt', 'kilowatts'],
  ['power', 745.69987158227, 'hp', 'hp', 'horsepower'],
  ['angle', 1, '°', 'deg', 'degree', 'degrees', '°'],
  ['angle', 180 / Math.PI, 'rad', 'rad', 'radian', 'radians'],
  ['angle', 0.9, 'gon', 'grad', 'gradian', 'gradians', 'gon'],
  ['temp', 0, '°C', 'c', '°c', 'celsius', 'centigrade', 'degrees c', 'degrees celsius', 'deg c'],
  ['temp', 0, '°F', 'f', '°f', 'fahrenheit', 'degrees f', 'degrees fahrenheit', 'deg f'],
  ['temp', 0, 'K', 'k', 'kelvin', 'kelvins'],
]
export const UNITS = U.map(([kind, f, sym, ...names]) => ({ kind, f, sym, names }))
const BY_NAME = new Map()
for (const u of UNITS) for (const n of u.names) if (!BY_NAME.has(n)) BY_NAME.set(n, u)
const NAMES = [...BY_NAME.keys()].sort((a, b) => b.length - a.length)
export const unitOf = (name) => BY_NAME.get(String(name).trim().toLowerCase()) || null
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const UNIT_RE = `(?:${NAMES.map(esc).join('|')})`

// Temperatures, to and from kelvin.
const toK = { '°C': (x) => x + 273.15, '°F': (x) => ((x - 32) * 5) / 9 + 273.15, K: (x) => x }
const fromK = { '°C': (x) => x - 273.15, '°F': (x) => ((x - 273.15) * 9) / 5 + 32, K: (x) => x }
export function convert(n, from, to) {
  if (from.kind !== to.kind) return NaN
  if (from.kind === 'temp') return fromK[to.sym](toK[from.sym](n))
  return (n * from.f) / to.f
}

// ---------- Reading a quantity ----------
// 5'11", ½, 1 1/2: as plain numbers and units first.
const FRACS = { '¼': ' 1/4', '½': ' 1/2', '¾': ' 3/4', '⅓': ' 1/3', '⅔': ' 2/3', '⅛': ' 1/8', '⅜': ' 3/8', '⅝': ' 5/8', '⅞': ' 7/8' }
export const plain = (s) => norm(s).replace(/[¼½¾⅓⅔⅛⅜⅝⅞]/g, (c) => FRACS[c]).trim()
  .replace(/(\d+(?:\.\d+)?)\s*'\s*(\d+(?:\.\d+)?)\s*(?:"|''|in\b)?/g, '$1 ft $2 in').replace(/(\d+(?:\.\d+)?)\s*(?:"|'')/g, '$1 in').replace(/(\d+(?:\.\d+)?)\s*'(?!\w)/g, '$1 ft')
// A number as typed for a quantity: 3, -40, 1.5, 1/2, 1 1/2, 1,200.
export function qty(s) {
  const t = String(s).trim()
  let m = /^(-?\d+) (\d+)\/(\d+)$/.exec(t)
  if (m) return Number(m[1]) + Math.sign(Number(m[1]) || 1) * (Number(m[2]) / Number(m[3]))
  m = /^(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(t)
  if (m) return Number(m[2]) ? Number(m[1]) / Number(m[2]) : NaN
  return plainNumber(t)
}
const NUM = '-?(?:\\d+ \\d+\\/\\d+|\\d+(?:\\.\\d+)?\\/\\d+(?:\\.\\d+)?|\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|\\.\\d+)(?:e[+-]?\\d+)?'
const PART = new RegExp(`^(${NUM})\\s*(${UNIT_RE})(?![a-z])\\s*`)
// "5 ft 11 in", "2 h 30 min", "3 kg": { n (in the first unit's), unit, parts } or null.
export function quantity(s) {
  let rest = s.trim()
  const parts = []
  while (rest) {
    const m = PART.exec(rest)
    if (!m) return null
    const u = unitOf(m[2])
    const n = qty(m[1])
    if (n == null || !Number.isFinite(n)) return null
    parts.push([n, u])
    rest = rest.slice(m[0].length).replace(/^(and|,|\+)\s*/, '')
  }
  if (!parts.length) return null
  const kind = parts[0][1].kind
  if (parts.some(([, u]) => u.kind !== kind) || (kind === 'temp' && parts.length > 1)) return null
  const unit = parts[0][1]
  const n = parts.reduce((s, [x, u]) => s + (kind === 'temp' ? x : convert(x, u, unit)), 0)
  return { n, unit, parts }
}

// ---------- Shown ----------
const FIG = 7
const val = (n, locale) => shown(n, locale, Math.abs(n) >= 1e6 ? 10 : FIG)
// The same length in feet and inches, weight in pounds and ounces, time in hours and minutes.
function split(n, unit, locale) {
  const two = (big, small, per, places) => {
    const sign = n < 0 ? '-' : ''
    let whole = Math.floor(Math.abs(n))
    let rest = Number(((Math.abs(n) - whole) * per).toFixed(places))
    if (rest >= per) { whole++; rest = 0 }
    return `${sign}${shown(whole, locale)} ${big} ${upTo(rest, places, locale)} ${small}`
  }
  if (unit.sym === 'ft') return two('ft', 'in', 12, 1)
  if (unit.sym === 'lb') return two('lb', 'oz', 16, 1)
  if (unit.sym === 'st') return two('st', 'lb', 14, 1)
  if (unit.sym === 'h') return two('h', 'min', 60, 0)
  return null
}
const name = (u, n) => (n === 1 && u.sym === 'cups' ? 'cup' : u.sym)
// Seconds as a person says them: 1 min 20 s, 2 h 5 min.
function span(sec, locale) {
  if (!Number.isFinite(sec) || sec <= 0) return '—'
  if (sec < 60) return `${upTo(sec, sec < 10 ? 1 : 0, locale)} s`
  const m = Math.round(sec / 60)
  if (m < 60) { const s = Math.round(sec - Math.floor(sec / 60) * 60); return `${Math.floor(sec / 60)} min${s && sec < 600 ? ` ${s} s` : ''}` }
  const h = Math.floor(m / 60)
  return `${shown(h, locale)} h${m % 60 ? ` ${m % 60} min` : ''}`
}

// ---------- The kitchen ----------
// Grams in a US cup, as the bakers' tables have them (King Arthur's, mostly).
export const INGREDIENTS = {
  water: 236.6, milk: 242, cream: 238, buttermilk: 242, yogurt: 245, 'yoghurt': 245, oil: 198, 'olive oil': 200, 'vegetable oil': 198, honey: 336, 'maple syrup': 312, syrup: 328,
  flour: 120, 'all-purpose flour': 120, 'plain flour': 120, 'bread flour': 120, 'whole wheat flour': 113, 'wholemeal flour': 113, 'cake flour': 113, 'self-raising flour': 113, 'self-rising flour': 113, 'almond flour': 96, cornstarch: 112, cornflour: 112,
  sugar: 198, 'white sugar': 198, 'granulated sugar': 198, 'caster sugar': 198, 'brown sugar': 213, 'powdered sugar': 113, 'icing sugar': 113, "confectioners' sugar": 113, 'confectioners sugar': 113,
  butter: 227, 'peanut butter': 270, cocoa: 84, 'cocoa powder': 84, 'chocolate chips': 170, oats: 89, 'rolled oats': 89, rice: 185, 'uncooked rice': 185, salt: 292, 'table salt': 292,
  'baking soda': 230, 'baking powder': 192, raisins: 149, 'chopped nuts': 113, walnuts: 113, almonds: 142, 'grated cheese': 113, cheese: 113,
}
const ING_RE = Object.keys(INGREDIENTS).sort((a, b) => b.length - a.length).map(esc).join('|')
const COOK = new RegExp(`^(${NUM})\\s*(${UNIT_RE})\\s+(?:of\\s+)?(${ING_RE})\\s+(?:in|to|as|into)\\s+(${UNIT_RE})$`)
const COOK2 = new RegExp(`^(${ING_RE})\\s+(${NUM})\\s*(${UNIT_RE})\\s+(?:in|to|as|into)\\s+(${UNIT_RE})$`)
function cooking(s, locale) {
  const m = COOK.exec(s) || COOK2.exec(s)
  if (!m) return null
  const [n, from, ing, to] = COOK.exec(s) ? [m[1], m[2], m[3], m[4]] : [m[2], m[3], m[1], m[4]]
  return kitchen(qty(n), unitOf(from), ing, unitOf(to), locale)
}
export function kitchen(n, from, ing, to, locale) {
  const perCup = INGREDIENTS[ing]
  if (!perCup || !from || !to || n == null) return null
  const cup = unitOf('cup')
  const g = unitOf('g')
  let out
  if (from.kind === 'volume' && to.kind === 'mass') out = convert((convert(n, from, cup) * perCup), g, to)
  else if (from.kind === 'mass' && to.kind === 'volume') out = convert(convert(n, from, g) / perCup, cup, to)
  else if (from.kind === to.kind) out = convert(n, from, to)
  else return why(tx('{from} and {to} don\'t measure the same thing.'), { from: from.sym, to: to.sym })
  const a = `${val(out, locale)} ${name(to)}`
  return result({ answer: a, value: out, unit: to.sym, line: `${shown(n, locale)} ${name(from, n)} ${ing} = ${a}`, rows: [[tx('Taken as'), `${shown(perCup, locale)} g ${ing} a cup`]], note: tx('Cups and spoons of a dry ingredient vary with how it\'s packed; weigh it to be exact.') })
}
// Oven: gas marks beside °C and °F (a fan oven about 20 °C lower).
const GAS = [[0.25, 110, 225], [0.5, 120, 250], [1, 140, 275], [2, 150, 300], [3, 170, 325], [4, 180, 350], [5, 190, 375], [6, 200, 400], [7, 220, 425], [8, 230, 450], [9, 240, 475], [10, 260, 500]]
export function oven(n, scale, locale) {
  let c, f, mark
  if (scale === 'gas') {
    const r = GAS.find(([g]) => g === n)
    if (!r) return why(tx('Gas marks go from ¼ to 10.'))
    ;[mark, c, f] = r
  } else {
    c = scale === 'f' ? ((n - 32) * 5) / 9 : n
    f = scale === 'f' ? n : (n * 9) / 5 + 32
    const near = GAS.reduce((b, r) => (Math.abs(r[1] - c) < Math.abs(b[1] - c) ? r : b))
    mark = Math.abs(near[1] - c) <= 12 ? near[0] : null
  }
  const g = mark == null ? null : mark === 0.25 ? '¼' : mark === 0.5 ? '½' : String(mark)
  const answer = scale === 'gas' ? `${Math.round(c)} °C · ${Math.round(f)} °F` : scale === 'f' ? `${Math.round(c)} °C` : `${Math.round(f)} °F`
  return result({ answer, value: scale === 'f' ? c : scale === 'gas' ? c : f, unit: scale === 'f' || scale === 'gas' ? '°C' : '°F',
    line: `${scale === 'gas' ? `Gas mark ${g}` : `${shown(n, locale)} °${scale.toUpperCase()}`} = ${answer}`,
    rows: [[tx('Celsius'), `${Math.round(c)} °C`], [tx('Fan oven'), `${Math.round(c - 20)} °C`], [tx('Fahrenheit'), `${Math.round(f)} °F`], [tx('Gas mark'), g ?? tx('none this close')]] })
}
// A recipe's amounts for more (or fewer) people, or times a number.
const QTY_AT_START = new RegExp(`^(${NUM}|[¼½¾⅓⅔⅛⅜⅝⅞])(\\s*)(.*)$`)
export function scaleRecipe(lines, by, locale) {
  const rows = []
  for (const raw of String(lines).split(/\n|,|;/).map((x) => x.trim()).filter(Boolean)) {
    const m = QTY_AT_START.exec(plain(raw))
    if (!m) { rows.push([raw, raw]); continue }
    const n = qty(m[1])
    if (n == null) { rows.push([raw, raw]); continue }
    rows.push([raw, `${kitchenNumber(n * by, locale)}${m[2] || ' '}${m[3]}`.trim()])
  }
  return rows
}
// 1.5 as 1½, 0.333 as ⅓: the fractions a recipe uses, when it's that close.
export function kitchenNumber(n, locale) {
  const whole = Math.floor(n + 1e-9)
  const f = n - whole
  const near = [[0, ''], [1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [5 / 8, '⅝'], [2 / 3, '⅔'], [3 / 4, '¾'], [7 / 8, '⅞'], [1, '']].find(([v]) => Math.abs(v - f) < 0.02)
  if (!near) return upTo(n, 2, locale)
  const w = near[0] === 1 ? whole + 1 : whole
  return near[1] ? `${w || ''}${near[1]}` : shown(w, locale)
}

// ---------- Shoe sizes ----------
// Men's: US, UK, EU. Women's: US, UK, EU. (Brands differ by half a size or so.)
const MEN = [[6, 5.5, 39], [6.5, 6, 39], [7, 6.5, 40], [7.5, 7, 40.5], [8, 7.5, 41], [8.5, 8, 42], [9, 8.5, 42.5], [9.5, 9, 43], [10, 9.5, 44], [10.5, 10, 44.5], [11, 10.5, 45], [11.5, 11, 45.5], [12, 11.5, 46], [13, 12.5, 47.5], [14, 13.5, 48.5], [15, 14.5, 49.5]]
const WOMEN = [[5, 3, 35.5], [5.5, 3.5, 36], [6, 4, 36.5], [6.5, 4.5, 37], [7, 5, 37.5], [7.5, 5.5, 38], [8, 6, 38.5], [8.5, 6.5, 39], [9, 7, 40], [9.5, 7.5, 40.5], [10, 8, 41], [10.5, 8.5, 42], [11, 9, 42.5], [12, 10, 44]]
const SYS = { us: 0, uk: 1, eu: 2 }
export function shoe(n, from, to, women = false, locale) {
  const t = women ? WOMEN : MEN
  const row = t.reduce((b, r) => (Math.abs(r[SYS[from]] - n) < Math.abs(b[SYS[from]] - n) ? r : b))
  if (Math.abs(row[SYS[from]] - n) > 0.5) return why(tx('That size is off the chart: {from} {n} isn\'t one it lists.'), { from: from.toUpperCase(), n })
  const answer = `${to.toUpperCase()} ${shown(row[SYS[to]], locale)}`
  return result({ answer, value: row[SYS[to]], line: `${women ? 'Women\'s' : 'Men\'s'} ${from.toUpperCase()} ${shown(n, locale)} = ${answer}`,
    rows: [[tx('US'), shown(row[0], locale)], [tx('UK'), shown(row[1], locale)], [tx('EU'), shown(row[2], locale)]], note: tx('Brands differ by half a size or so.') })
}

// ---------- Reading a conversion ----------
const SEP = /(?<=\s)(?:into|in|to|as|->|→|=)(?=\s+\S)/g
// "3 ft in cm", "5 ft 11 in to cm", "kg to lb", "100 f in c": a result, null when it isn't one.
export function readConversion(line, locale) {
  const s = plain(line)
  const cook = cooking(s, locale)
  if (cook) return cook
  const seps = [...s.matchAll(SEP)].reverse()
  for (const m of seps) {
    const left = s.slice(0, m.index).replace(/^(convert|what is|how many)\s+/, '').trim()
    let right = s.slice(m.index + m[0].length).trim()
    if (!left) continue
    // in feet and inches
    const pair = /^(.+?)\s+(?:and|&)\s+(.+)$/.exec(right)
    const to = unitOf(right) || (pair && unitOf(pair[1]))
    if (!to) continue
    let q = quantity(left)
    if (!q) {
      // "kg to lb": one of them.
      const u = unitOf(left.replace(/^1\s*/, ''))
      if (!u) continue
      q = { n: 1, unit: u, parts: [[1, u]] }
    }
    let from = q.unit
    // 8 oz in ml: fluid ounces.
    if (from.kind !== to.kind && from.sym === 'oz' && to.kind === 'volume') from = unitOf('fl oz')
    if (from.kind !== to.kind && to.sym === 'oz' && from.kind === 'volume') right = 'fl oz'
    const target = from.kind !== to.kind && to.sym === 'oz' ? unitOf('fl oz') : to
    if (from.kind !== target.kind) {
      if ((from.kind === 'volume' && target.kind === 'mass') || (from.kind === 'mass' && target.kind === 'volume')) return kitchen(q.n, from, 'water', target, locale)
      return why(tx('{from} and {to} don\'t measure the same thing.'), { from: from.sym, to: target.sym })
    }
    if (from.kind === 'temp' && from.sym === 'K' && q.n < 0) return why(tx('Nothing is colder than 0 K.'))
    const out = convert(q.n, from, target)
    if (from.kind === 'temp' && fromK.K(toK[from.sym](q.n)) < 0) return why(tx('Nothing is colder than absolute zero (−273.15 °C).'))
    const shownIn = q.parts.map(([n, u]) => `${shown(n, locale)} ${name(u, n)}`).join(' ')
    const main = `${val(out, locale)} ${name(target)}`
    const both = split(out, target, locale)
    const answer = pair && both ? both : main
    const rows = []
    if (both && !pair) rows.push([tx('Or'), both])
    if (both && pair) rows.push([tx('Or'), main])
    if (target.kind === 'data') {
      const bin = { KB: 'KiB', MB: 'MiB', GB: 'GiB', TB: 'TiB' }[target.sym]
      if (bin) rows.push([tx('In binary units'), `${val(convert(q.n, from, unitOf(bin)), locale)} ${bin}`])
    }
    if (target.kind === 'temp' && from.kind === 'temp') {
      for (const o of ['°C', '°F', 'K']) if (o !== target.sym && o !== from.sym) rows.push([o === 'K' ? tx('Kelvin') : o === '°C' ? tx('Celsius') : tx('Fahrenheit'), `${val(convert(q.n, from, UNITS.find((u) => u.sym === o)), locale)} ${o}`])
    }
    if (target.kind === 'rate') rows.push([tx('A 1 GB download takes'), span(1e9 / convert(q.n, from, unitOf('b/s')), locale)])
    const note = target.kind === 'css' ? tx('Taken as 16 px to 1 rem, the size browsers start at.') : null
    return result({ answer, value: out, unit: target.sym, line: `${shownIn} = ${answer}`, rows, note, copy: answer })
  }
  return null
}

// "oven 350 f", "gas mark 4", "180 c in gas mark"
export function readOven(line, locale) {
  const s = plain(line)
  let m = /^(?:oven\s+)?gas(?: mark)? (\d+(?:\.\d+)?|1\/4|1\/2)(?:\s+(?:in|to)\s+(?:c|f|celsius|fahrenheit))?$/.exec(s)
  if (m) return oven(qty(m[1]), 'gas', locale)
  m = /^(?:oven\s+)?(\d+(?:\.\d+)?)\s*°?\s*(c|f)\b(?:\s+oven)?(?:\s+(?:in|to|as)\s+gas(?: mark)?)?$/.exec(s)
  if (m && (/oven|gas/.test(s))) return oven(Number(m[1]), m[2], locale)
  return null
}
// "scale 2 cups flour, 3 eggs from 4 to 6", "double 200 g butter", "recipe x 1.5: …"
export function readRecipe(line, locale) {
  const s = norm(line)
  let m = /^(?:scale|recipe)(?: recipe)?\s+(?:from\s+)?(\d+(?:\.\d+)?)\s+(?:to|for)\s+(\d+(?:\.\d+)?)(?:\s+(?:servings|people|portions))?\s*:?\s*(.+)$/.exec(s)
  let by, what
  if (m) { by = Number(m[2]) / Number(m[1]); what = m[3] }
  else if ((m = /^(?:scale|recipe)\s+(.+?)\s+(?:from\s+)?(\d+(?:\.\d+)?)\s+(?:to|for)\s+(\d+(?:\.\d+)?)(?:\s+(?:servings|people|portions))?$/.exec(s))) { by = Number(m[3]) / Number(m[2]); what = m[1] }
  else if ((m = /^(?:scale|recipe)\s+(.+?)\s+(?:x|×|by|times)\s*(\d+(?:\.\d+)?)$/.exec(s))) { by = Number(m[2]); what = m[1] }
  else if ((m = /^(double|triple|halve|half)\s+(.+)$/.exec(s))) { by = { double: 2, triple: 3, halve: 0.5, half: 0.5 }[m[1]]; what = m[2] }
  else return null
  if (!Number.isFinite(by) || by <= 0) return why(tx('Say how many it\'s for now: from 4 to 6 people.'))
  const rows = scaleRecipe(what, by, locale)
  if (!rows.length) return null
  const answer = rows.map((r) => r[1]).join(', ')
  return result({ answer, value: by, line: `${what} × ${upTo(by, 3, locale)} = ${answer}`, rows: rows.map(([a, b]) => [a, b]), copy: rows.map((r) => r[1]).join('\n') })
}
// "us 10 in eu", "shoe size women's uk 5 to us"
export function readShoe(line, locale) {
  const s = norm(line).replace(/\bsizes?\b/g, '').replace(/\s+/g, ' ').trim()
  const m = /^(?:shoe\s+)?(?:(men'?s|women'?s|mens|womens|ladies)\s+)?(us|uk|eu)\s*(\d+(?:\.\d+)?)\s*(?:(men'?s|women'?s|mens|womens|ladies)\s+)?(?:shoes?\s+)?(?:in|to|as)\s+(us|uk|eu)(?:\s+(men'?s|women'?s|mens|womens|ladies))?(?:\s+shoes?)?$/.exec(s)
  if (!m || m[2] === m[5]) return null
  const women = /wom|lad/.test(`${m[1] || ''}${m[4] || ''}${m[6] || ''}`)
  return shoe(Number(m[3]), m[2], m[5], women, locale)
}

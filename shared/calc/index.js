// Calculate and Convert: one box for everyday sums, units, dates and time zones, percentages,
// loans, grades and business sums, worked out on this device with no model and nothing sent, as
// you type (⌘K, the Tools page, the phone). The same engine on the computer and the phone, the app
// and the phone's page both bundle it. Each calculator also has a small form for those who'd
// rather fill in fields (Calculate.jsx draws them all from `fields`).
//
//   calculate(line, { locale, now, zone, rates }) -> a result, { why, ...what fills it }, or null
//     (not a line it reads, or not yet: keep typing).
//   A result: { id (its calculator), mode, value (a number; NaN when the answer isn't one), unit,
//     answer (what's shown big), line (the whole answer in words: "3 ft = 91.44 cm"), rows ([label,
//     text]: the working), note, copy (what Copy takes), values (its form, filled from the line) }.
//   solve(id, values, ctx): a calculator's form worked out, the same shapes.
//
// Nothing here is run as code: sums are read by a small parser (expr.js). Time zones come from
// Intl, so their summer time is what this device knows. Currency is the one thing that needs the
// internet: rates are fetched only when asked (the app asks the computer: server/rates.js) and
// passed in as ctx.rates, with when they were fetched said beside every answer.
import { tx, norm, amount, CURRENCY, money, shown, result, why, Need, F } from './num.js'
import { sum, readPercent, CALCS as MATHS } from './maths.js'
import { CALCS as MONEY } from './money.js'
import { CALCS as GRADES } from './grades.js'
import { CALCS as BUSINESS } from './business.js'
import { UNITS, unitOf, readConversion, readOven, readRecipe, readShoe, kitchen, oven, scaleRecipe, shoe, INGREDIENTS } from './units.js'
import { readIsoDate, readZones, readDays, readAddDays, readAge, readWeekNumber, readWeekday, readLeap, readHoliday, readHours, readTimeSum, readTimeCard, readMilitary, timeCard, cardDays, readSpan } from './dates.js'

export { shown } from './num.js'
export { evaluate as evaluateTree, parse } from './expr.js'

// The kinds of calculator, as chips above them.
export const MODES = [
  { id: 'maths', label: tx('Maths'), icon: 'calculator' },
  { id: 'percent', label: tx('Percentages'), icon: 'percent' },
  { id: 'units', label: tx('Units'), icon: 'ruler' },
  { id: 'dates', label: tx('Dates and Time'), icon: 'calendar' },
  { id: 'money', label: tx('Money'), icon: 'coins' },
  { id: 'business', label: tx('Business'), icon: 'briefcase' },
  { id: 'saas', label: tx('SaaS'), icon: 'trend' },
  { id: 'grades', label: tx('Grades'), icon: 'grad' },
]
// A few lines to try, while the box is empty.
export const EXAMPLES = ['15% of 2400', '3 ft in cm', '9am PT in London', 'loan 300k 6.5% 30y', 'days until 15 Dec']

const KINDS = [['length', tx('Length')], ['mass', tx('Weight')], ['volume', tx('Volume')], ['area', tx('Area')], ['temp', tx('Temperature')], ['speed', tx('Speed')], ['time', tx('Time')], ['data', tx('Data')], ['rate', tx('Data Rate')], ['css', tx('Pixels and Rem')], ['energy', tx('Energy')], ['pressure', tx('Pressure')], ['power', tx('Power')], ['angle', tx('Angle')]]
const unitChoices = (kind) => UNITS.filter((u) => u.kind === kind).map((u) => [u.names[0], `${u.sym}${u.names.find((n) => n.length > 3) ? ` (${u.names.find((n) => n.length > 3)})` : ''}`])
const conv = (from, to, kind) => ({ kind, from, to })
// The European Central Bank's list, the source of the rates.
export const CURRENCIES = ['EUR', 'USD', 'GBP', 'INR', 'JPY', 'CNY', 'AUD', 'CAD', 'CHF', 'HKD', 'SGD', 'NZD', 'SEK', 'NOK', 'DKK', 'KRW', 'MXN', 'BRL', 'ZAR', 'TRY', 'PLN', 'CZK', 'HUF', 'ILS', 'THB', 'IDR', 'PHP', 'MYR', 'ISK', 'RON', 'BGN']

// ---------- Units and dates, as calculators with forms ----------
const UNIT_CALCS = [
  {
    id: 'convert', mode: 'units', name: tx('Unit Converter'), about: tx('Length, weight, volume, area, temperature, speed, time, data and more.'),
    covers: ['Unit Converter', 'Kg to Lbs Converter', 'Lbs to Kg Converter', 'Oz to Grams Converter', 'Grams to Oz Converter', 'Stone to Kg Converter', 'Kg to Stone Converter', 'Cm to Inches Converter', 'Inches to Cm Converter', 'Feet to Meters Converter', 'Meters to Feet Converter', 'Km to Miles Converter', 'Miles to Km Converter', 'Mm to Inches Converter', 'Inches to Mm Converter', 'Feet to Cm Converter', 'Cm to Feet Converter', 'Celsius to Fahrenheit', 'Fahrenheit to Celsius', 'Celsius to Kelvin', 'Ml to Oz Converter', 'Oz to Ml Converter', 'Liters to Gallons Converter', 'Gallons to Liters Converter', 'Cups to Ml Converter', 'Square Feet to Square Meters', 'Acres to Hectares Converter', 'Mph to Km/h Converter', 'Km/h to Mph Converter', 'MB to GB Converter', 'GB to TB Converter', 'Length Converter', 'Weight Converter', 'Temperature Converter', 'Volume Converter', 'Area Converter', 'Speed Converter'],
    presets: {
      'Kg to Lbs Converter': conv('kg', 'lb', 'mass'), 'Lbs to Kg Converter': conv('lb', 'kg', 'mass'), 'Oz to Grams Converter': conv('oz', 'g', 'mass'), 'Grams to Oz Converter': conv('g', 'oz', 'mass'), 'Stone to Kg Converter': conv('st', 'kg', 'mass'), 'Kg to Stone Converter': conv('kg', 'st', 'mass'),
      'Cm to Inches Converter': conv('cm', 'in', 'length'), 'Inches to Cm Converter': conv('in', 'cm', 'length'), 'Feet to Meters Converter': conv('ft', 'm', 'length'), 'Meters to Feet Converter': conv('m', 'ft', 'length'), 'Km to Miles Converter': conv('km', 'mi', 'length'), 'Miles to Km Converter': conv('mi', 'km', 'length'), 'Mm to Inches Converter': conv('mm', 'in', 'length'), 'Inches to Mm Converter': conv('in', 'mm', 'length'), 'Feet to Cm Converter': conv('ft', 'cm', 'length'), 'Cm to Feet Converter': conv('cm', 'ft', 'length'),
      'Celsius to Fahrenheit': conv('c', 'f', 'temp'), 'Fahrenheit to Celsius': conv('f', 'c', 'temp'), 'Celsius to Kelvin': conv('c', 'k', 'temp'), 'Ml to Oz Converter': conv('ml', 'fl oz', 'volume'), 'Oz to Ml Converter': conv('fl oz', 'ml', 'volume'), 'Liters to Gallons Converter': conv('l', 'gallon', 'volume'), 'Gallons to Liters Converter': conv('gallon', 'l', 'volume'), 'Cups to Ml Converter': conv('cup', 'ml', 'volume'),
      'Square Feet to Square Meters': conv('ft2', 'm2', 'area'), 'Acres to Hectares Converter': conv('acre', 'hectare', 'area'), 'Mph to Km/h Converter': conv('mph', 'km/h', 'speed'), 'Km/h to Mph Converter': conv('km/h', 'mph', 'speed'), 'MB to GB Converter': conv('mb', 'gb', 'data'), 'GB to TB Converter': conv('gb', 'tb', 'data'),
      'Length Converter': conv('m', 'ft', 'length'), 'Weight Converter': conv('kg', 'lb', 'mass'), 'Temperature Converter': conv('c', 'f', 'temp'), 'Volume Converter': conv('l', 'gallon', 'volume'), 'Area Converter': conv('m2', 'ft2', 'area'), 'Speed Converter': conv('km/h', 'mph', 'speed'),
    },
    fields: [F.choice('kind', tx('Unit type'), KINDS, 'length'), F.num('x', tx('Amount'), 1), { id: 'from', label: tx('Convert from'), type: 'unit', of: 'kind', default: 'ft' }, { id: 'to', label: tx('Convert to'), type: 'unit', of: 'kind', default: 'cm' }],
    examples: ['3 ft in cm', '5 kg in lb', '100 f to c', '5\'11" in cm', '1 GB in MB', '100 Mbps in MB/s', '24 px in rem'],
    units: unitChoices,
    solve(v, ctx) {
      const from = unitOf(v.from), to = unitOf(v.to)
      if (!from || !to) throw new Need(tx('Pick the units.'))
      const x = v.x === '' || v.x == null ? null : Number(String(v.x).replace(/,/g, ''))
      if (x == null || !Number.isFinite(x)) throw new Need(tx('Fill in {field}.'), { field: tx('Amount') })
      return readConversion(`${x} ${v.from} in ${v.to}`, ctx.locale) || why(tx('{from} and {to} don\'t measure the same thing.'), { from: from.sym, to: to.sym })
    },
  },
  {
    id: 'cooking', mode: 'units', name: tx('Cups and Grams'), about: tx('Cups and spoons of flour, sugar, butter and the rest as grams, and back.'),
    covers: ['Cups to Grams Converter', 'Grams to Cups Converter', 'Tablespoons to Grams Converter'],
    presets: { 'Cups to Grams Converter': { from: 'cup', to: 'g' }, 'Grams to Cups Converter': { from: 'g', to: 'cup', x: 100 }, 'Tablespoons to Grams Converter': { from: 'tbsp', to: 'g' } },
    fields: [F.num('x', tx('Amount'), 1), F.choice('from', tx('Measured in'), [['cup', tx('Cups')], ['tbsp', tx('Tablespoons')], ['tsp', tx('Teaspoons')], ['g', tx('Grams')], ['oz', tx('Ounces')], ['ml', tx('Millilitres')]]), F.choice('what', tx('Of'), Object.keys(INGREDIENTS).filter((k) => !/'|yoghurt|plain|white|caster|uncooked|table|cornflour|wholemeal|self-raising|icing|confectioners sugar/.test(k)).map((k) => [k, k[0].toUpperCase() + k.slice(1)]), 'flour'), F.choice('to', tx('As'), [['g', tx('Grams')], ['cup', tx('Cups')], ['tbsp', tx('Tablespoons')], ['tsp', tx('Teaspoons')], ['oz', tx('Ounces')], ['ml', tx('Millilitres')]])],
    examples: ['1 cup flour in grams', '200 g sugar in cups', '2 tbsp butter in grams'],
    solve(v, ctx) {
      const x = Number(v.x)
      if (!Number.isFinite(x)) throw new Need(tx('Fill in {field}.'), { field: tx('Amount') })
      return kitchen(x, unitOf(v.from), v.what, unitOf(v.to), ctx.locale) || why(tx('Pick what it is.'))
    },
  },
  {
    id: 'oven', mode: 'units', name: tx('Oven Temperatures'), about: tx('°C, °F, a fan oven and gas marks, side by side.'),
    covers: ['Oven Temperature Converter'],
    fields: [F.num('x', tx('Temperature or gas mark'), 180), F.choice('scale', tx('Measured in'), [['c', '°C'], ['f', '°F'], ['gas', tx('Gas mark')]])],
    examples: ['350 f oven', 'gas mark 4'],
    solve(v, ctx) { const x = Number(v.x); if (!Number.isFinite(x)) throw new Need(tx('Fill in {field}.'), { field: tx('Temperature or gas mark') }); return oven(x, v.scale || 'c', ctx.locale) },
  },
  {
    id: 'recipe', mode: 'units', name: tx('Recipe Scaler'), about: tx('A recipe\'s amounts for more or fewer people.'),
    covers: ['Recipe Scaler'],
    fields: [F.num('from', tx('Serves'), 4), F.num('to', tx('Make it for'), 6), F.lines('lines', tx('Ingredients'), '2 cups flour\n1 tsp salt\n3 eggs\n½ cup milk', { placeholder: tx('One a line, the amount first') })],
    examples: ['scale 4 to 6: 2 cups flour, 3 eggs', 'double 200 g butter'],
    solve(v, ctx) {
      const a = Number(v.from), b = Number(v.to)
      if (!(a > 0) || !(b > 0)) throw new Need(tx('Say how many it serves, and how many to make it for.'))
      const rows = scaleRecipe(v.lines || '', b / a, ctx.locale)
      if (!rows.length) throw new Need(tx('Add the ingredients, one a line.'))
      return result({ answer: rows.map((r) => r[1]).join(', '), value: b / a, line: `For ${b} instead of ${a}`, rows, copy: rows.map((r) => r[1]).join('\n') })
    },
  },
  {
    id: 'shoe', mode: 'units', name: tx('Shoe Sizes'), about: tx('US, UK and EU shoe sizes, men\'s and women\'s.'),
    covers: ['Shoe Size Converter'],
    fields: [F.num('x', tx('Size'), 10), F.choice('from', tx('Measured in'), [['us', 'US'], ['uk', 'UK'], ['eu', 'EU']]), F.choice('to', tx('Convert to'), [['eu', 'EU'], ['uk', 'UK'], ['us', 'US']]), F.choice('who', tx('Sizes for'), [['men', tx('Men')], ['women', tx('Women')]])],
    examples: ['us 10 in eu', 'women\'s uk 5 to us'],
    solve(v, ctx) { const x = Number(v.x); if (!Number.isFinite(x)) throw new Need(tx('Fill in {field}.'), { field: tx('Size') }); if (v.from === v.to) throw new Need(tx('Pick two different systems.')); return shoe(x, v.from, v.to, v.who === 'women', ctx.locale) },
  },
  {
    id: 'currency', mode: 'units', name: tx('Currency'), about: tx('Money in another currency, at the European Central Bank\'s rates, fetched when you ask.'),
    covers: [],
    online: true,
    fields: [F.money('x', tx('Amount'), 100), F.choice('from', tx('Convert from'), CURRENCIES.map((c) => [c, c]), 'USD'), F.choice('to', tx('Convert to'), CURRENCIES.map((c) => [c, c]), 'EUR')],
    examples: ['100 usd in eur', '$250 to inr'],
    solve(v, ctx) { const x = Number(String(v.x).replace(/,/g, '')); if (!Number.isFinite(x)) throw new Need(tx('Fill in {field}.'), { field: tx('Amount') }); return currency(x, v.from, v.to, ctx) },
  },
]
const DATE_CALCS = [
  { id: 'until', mode: 'dates', name: tx('Days Until'), about: tx('Days (and business days) until a date or a holiday.'), covers: ['Days Until Calculator', 'Days Until Christmas', 'Days Until New Year', 'Days Until Halloween', 'Days Until Thanksgiving', 'Days Until Easter', "Days Until Valentine's Day"],
    presets: { 'Days Until Christmas': { date: 'Christmas' }, 'Days Until New Year': { date: 'New Year' }, 'Days Until Halloween': { date: 'Halloween' }, 'Days Until Thanksgiving': { date: 'Thanksgiving' }, 'Days Until Easter': { date: 'Easter' }, "Days Until Valentine's Day": { date: "Valentine's Day" } },
    fields: [F.text('date', tx('Date or holiday'), '15 Dec', { placeholder: tx('15 Dec, 2027-01-31 or Christmas') }), F.choice('count', tx('Days to count'), [['days', tx('Every day')], ['business', tx('Business days')]])],
    examples: ['days until 15 Dec', 'days until Christmas', 'business days to 15 Jan'],
    solve: (v, ctx) => readDays(`${v.count === 'business' ? 'business days' : 'days'} until ${String(v.date || '').trim() || 'today'}`, ctx) || why(tx('That isn\'t a date it can read: try 15 Dec, or 2027-01-31.')) },
  { id: 'between', mode: 'dates', name: tx('Between Two Dates'), about: tx('The days, weeks, months and business days between two dates.'), covers: ['Date Difference Calculator', 'Business Days Calculator'],
    presets: { 'Business Days Calculator': { count: 'business' } },
    fields: [F.date('a', tx('Start date')), F.date('b', tx('End date')), F.choice('count', tx('Days to count'), [['days', tx('Every day')], ['business', tx('Business days')]])],
    examples: ['days between 1 Jan 2026 and 15 Dec 2026', 'business days from 1 Dec to 24 Dec'],
    solve(v, ctx) { if (!v.a || !v.b) throw new Need(tx('Pick both dates.')); return readDays(`${v.count === 'business' ? 'business ' : ''}days between ${v.a} and ${v.b}`, ctx) || why(tx('That isn\'t a date it can read: try 15 Dec, or 2027-01-31.')) } },
  { id: 'add-days', mode: 'dates', name: tx('Add to a Date'), about: tx('The date so many days, business days, weeks, months or years after (or before) another.'), covers: ['Days From Today', 'Add Days to Date Calculator'],
    presets: { 'Days From Today': { date: '' } },
    fields: [F.date('date', tx('From (empty for today)')), F.choice('way', tx('Which way'), [['after', tx('After the date')], ['before', tx('Before the date')]]), F.num('n', tx('How many'), 30), F.choice('unit', tx('Unit'), [['days', tx('Days')], ['business days', tx('Business days')], ['weeks', tx('Weeks')], ['months', tx('Months')], ['years', tx('Years')]])],
    examples: ['30 days from today', '15 Dec + 45 business days', '90 days before 1 Mar 2027'],
    solve(v, ctx) { const n = Number(v.n); if (!Number.isInteger(n) || n < 0) throw new Need(tx('{field} needs a whole number.'), { field: tx('How many') }); return readAddDays(`${n} ${v.unit || 'days'} ${v.way === 'before' ? 'before' : 'after'} ${v.date || 'today'}`, ctx) || why(tx('That isn\'t a date it can read: try 15 Dec, or 2027-01-31.')) } },
  { id: 'age', mode: 'dates', name: tx('Age'), about: tx('Age in years, months and days, and the next birthday.'), covers: ['Age Calculator'],
    fields: [F.date('born', tx('Born')), F.date('on', tx('On (empty for today)'))],
    examples: ['age 17 May 1990', 'age born 2000-02-29', 'age from 1995-04-12'],
    solve(v, ctx) { if (!v.born) throw new Need(tx('Pick the birthday.')); return readAge(`age ${v.born}${v.on ? ` on ${v.on}` : ''}`, ctx) || why(tx('That isn\'t a date it can read: try 15 Dec, or 2027-01-31.')) } },
  { id: 'week-number', mode: 'dates', name: tx('Week Number'), about: tx('The ISO week a date is in.'), covers: ['Week Number Calculator'],
    fields: [F.date('date', tx('Date (empty for today)'))], examples: ['week number', 'week number of 31 Dec 2026'],
    solve: (v, ctx) => readWeekNumber(v.date ? `week number of ${v.date}` : 'week number', ctx) || why(tx('That isn\'t a date it can read: try 15 Dec, or 2027-01-31.')) },
  { id: 'weekday', mode: 'dates', name: tx('Day of the Week'), about: tx('The day of the week any date falls on.'), covers: ['Day of the Week Calculator'],
    fields: [F.date('date', tx('Date'))], examples: ['what day is 4 Jul 2027', '2026-12-07'],
    solve(v, ctx) { if (!v.date) throw new Need(tx('Pick a date.')); return readWeekday(`what day is ${v.date}`, ctx) || why(tx('That isn\'t a date it can read: try 15 Dec, or 2027-01-31.')) } },
  { id: 'leap-year', mode: 'dates', name: tx('Leap Year'), about: tx('Whether a year is a leap year.'), covers: ['Leap Year Checker'],
    fields: [F.num('y', tx('Year'), 2028)], examples: ['is 2100 a leap year'],
    solve(v, ctx) { const y = Number(v.y); if (!Number.isInteger(y)) throw new Need(tx('{field} needs a whole number.'), { field: tx('Year') }); return readLeap(`leap year ${y}`, ctx) } },
  { id: 'time-zones', mode: 'dates', name: tx('Time Zones'), about: tx('A time in one place as it is in another, with summer time as this device knows it.'), covers: ['Time Zone Converter'],
    fields: [F.text('at', tx('Time of day'), '9am'), F.text('from', tx('Convert from'), 'PT', { placeholder: tx('A place or zone: London, PT, IST') }), F.text('to', tx('Convert to'), 'London'), F.date('on', tx('On (empty for today)'))],
    examples: ['9am PT in London', '3:30 pm IST in PT', 'time in Tokyo'],
    solve(v, ctx) { if (!v.at || !v.to) throw new Need(tx('Give a time and a place.')); return readZones(`${v.at} ${v.from || ''} in ${v.to}${v.on ? ` on ${v.on}` : ''}`.replace(/\s+/g, ' '), ctx) || why(tx('It doesn\'t know that time or place: try 9am, and a city or PT, ET, IST.')) } },
  { id: 'hours', mode: 'dates', name: tx('Hours Between'), about: tx('The hours and minutes between two times, less a break.'), covers: ['Hours Calculator', 'Time Duration Calculator'],
    fields: [F.text('a', tx('Start time'), '9:15 am'), F.text('b', tx('End time'), '5:45 pm'), F.num('break', tx('Break (minutes)'), '', { optional: true })],
    examples: ['9:15 to 17:45', '9am to 5pm minus 30 min'],
    solve(v, ctx) { if (!v.a || !v.b) throw new Need(tx('Give both times.')); return readHours(`${v.a} to ${v.b}${Number(v.break) ? ` minus ${Number(v.break)} min` : ''}`, ctx) || why(tx('Give times like 9:15 am or 17:45.')) } },
  { id: 'time-sum', mode: 'dates', name: tx('Add Up Times'), about: tx('Hours and minutes added or taken away, or a time plus a length of time.'), covers: ['Time Calculator'],
    fields: [F.text('expr', tx('Times'), '2:30 + 1:45', { mono: true, placeholder: '2:30 + 1:45 − 0:20' })],
    examples: ['2:30 + 1:45', '10:30pm + 3 hours', '3h 20m + 45m'],
    solve: (v, ctx) => readTimeSum(String(v.expr || ''), ctx) || why(tx('Write it as 2:30 + 1:45, or 10:30pm + 3 hours.')) },
  { id: 'time-card', mode: 'dates', name: tx('Time Card'), about: tx('Hours worked over the days, less breaks, and the pay at an hourly rate.'), covers: ['Time Card Calculator'],
    fields: [F.lines('days', tx('Each day: start and end'), '9am-5pm break 30m\n8:30am-5:15pm break 45m\n9am-1pm', { placeholder: tx('One a line: 9am-5pm break 30m') }), F.money('rate', tx('Pay an hour'), '', { optional: true }), F.cur()],
    examples: ['time card 9-5, 9-5:30, 8:30-17:00 break 30m at $25/hr'],
    solve(v, ctx) {
      const days = cardDays(String(v.days || '').split('\n').filter((x) => x.trim()).join(', '))
      if (days.why) return days
      const rate = Number(String(v.rate || '').replace(/[^\d.]/g, ''))
      return timeCard(days, { rate: rate > 0 ? rate : null, cur: v.cur || null, locale: ctx.locale })
    } },
  { id: 'military', mode: 'dates', name: tx('24-Hour Time'), about: tx('Military (24-hour) time and the 12-hour clock, either way.'), covers: ['Military Time Converter'],
    fields: [F.text('t', tx('Time'), '1730')], examples: ['1730 in 12 hour', '5:30 pm in 24 hour'],
    solve(v, ctx) { const t = String(v.t || '').trim(); return readMilitary(/^\d{3,4}$/.test(t) ? `${t.padStart(4, '0')} hours` : `${t} in 24 hour`, ctx) || why(tx('Give a time like 1730 or 5:30 pm.')) } },
]

// ---------- Every calculator ----------
export const CALCULATORS = [...MATHS, ...UNIT_CALCS, ...DATE_CALCS, ...MONEY, ...BUSINESS, ...GRADES]
const BY_ID = new Map(CALCULATORS.map((c) => [c.id, c]))
export const calculatorOf = (id) => BY_ID.get(id) || null
// Toffeekit's names for them, each the calculator (and the preset) that does it.
export const COVERS = CALCULATORS.flatMap((c) => c.covers.map((name) => ({ name, id: c.id, preset: c.presets?.[name] || null })))
// A form's values as it starts.
export const startValues = (c, preset = null) => ({ ...Object.fromEntries(c.fields.map((f) => [f.id, f.default ?? ''])), ...(preset || {}) })

// What's typed, read by the first reader that knows it: the ones with words of their own first
// (times in places, dates, loans), then units, then a sum.
const READERS = [
  ['weekday', readIsoDate], ['time-zones', readZones], ['until', readDays], ['add-days', readAddDays], ['age', readAge], ['week-number', readWeekNumber], ['weekday', readWeekday], ['leap-year', readLeap], ['until', readHoliday],
  ['military', readMilitary], ['time-card', readTimeCard], ['hours', readHours], ['time-sum', readTimeSum],
]
const AFTER = [['percent', readPercent], ['oven', readOven], ['recipe', readRecipe], ['shoe', readShoe], ['currency', readCurrency], ['convert', readConversion]]
const ORDER = ['system', 'equation', 'quadratic', 'derivative', 'matrix', 'probability', 'triangle', 'pythagoras', 'area', 'volume', 'circle', 'subnet', 'base', 'ratio', 'round', 'scientific', 'sig-figs', 'stats', 'gcf', 'lcm', 'prime', 'factors', 'simplify', 'decimal-fraction', 'fraction-decimal', 'log', 'aspect', 'bmi', 'random']
const NAMED = [...MONEY, ...BUSINESS, ...GRADES, ...ORDER.map((id) => BY_ID.get(id))].filter((c) => c && c.read)

function ctxOf(o = {}) {
  let zone = o.zone
  if (!zone) { try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { zone = 'UTC' } }
  // (No language given: this device's, so dates and the clock are as it writes them.)
  let locale = o.locale
  if (!locale) { try { locale = Intl.DateTimeFormat().resolvedOptions().locale || 'en-US' } catch { locale = 'en-US' } }
  return { locale, now: o.now ?? Date.now(), zone, rates: o.rates || null, random: o.random || null }
}
const finish = (r, id, values = null) => {
  if (!r) return null
  const c = BY_ID.get(r.id && BY_ID.has(r.id) ? r.id : id)
  return { ...r, id: r.id || id, mode: c?.mode || 'maths', ...(values ? { values } : {}) }
}
// A form's Need as a why, naming the field (need: what to fill in, not something wrong).
const asWhy = (e) => { if (e instanceof Need) return { why: e.message, ...e.at, need: true }; throw e }

export function calculate(line, opts = {}) {
  const s = String(line ?? '').trim()
  if (!s || s.length > 2000) return null
  const ctx = ctxOf(opts)
  try {
    for (const [id, read] of READERS) { const r = read(s, ctx); if (r) return finish(r, id) }
    for (const c of NAMED) {
      const v = c.read(s, ctx)
      if (!v) continue
      try { return finish(c.solve(v, ctx), c.id, v) } catch (e) { return finish(asWhy(e), c.id, v) }
    }
    // (The units' readers take the language alone.)
    for (const [id, read] of AFTER) { const r = read(s, ['convert', 'oven', 'recipe', 'shoe'].includes(id) ? ctx.locale : ctx); if (r) return finish(r, id) }
    const r = sum(s, ctx)
    if (r) return finish(r, 'sum')
  } catch (e) {
    if (e instanceof Need) return asWhy(e)
    // (A reader that trips on odd input isn't an answer: the line just isn't read.)
    return null
  }
  return null
}
// A calculator's form, worked out.
export function solve(id, values, opts = {}) {
  const c = BY_ID.get(id)
  if (!c) return null
  const ctx = ctxOf(opts)
  try { return finish(c.solve({ ...startValues(c), ...values }, ctx), c.id) } catch (e) { return finish(asWhy(e), c.id) }
}
// The calculators for what's typed ("mortgage", "kg to lbs", "gpa"): Toffeekit's names too, each
// with its preset. [{ id, name, about, preset, mode }]
export function find(q, { most = 8 } = {}) {
  const ql = norm(q)
  if (ql.length < 2) return []
  const words = ql.split(' ').filter(Boolean)
  const hit = (text) => { const t = text.toLowerCase(); return words.every((w) => t.includes(w)) }
  const out = []
  const seen = new Set()
  for (const c of CALCULATORS) {
    if (hit(`${c.name} ${c.about} ${c.covers.join(' ')} ${c.id}`)) {
      const preset = c.covers.find((n) => hit(n))
      const key = `${c.id}:${preset || ''}`
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ id: c.id, name: c.name, about: c.about, mode: c.mode, preset: preset ? c.presets?.[preset] || null : null, as: preset && preset !== c.name ? preset : null, starts: hit(c.name) || (preset && preset.toLowerCase().startsWith(words[0])) })
    }
  }
  return out.sort((a, b) => Number(b.starts) - Number(a.starts)).slice(0, most)
}

// ---------- Currency ----------
// ctx.rates: { base, rates: { USD: 1.08, … }, date (the day they're for), fetched (ms) }. None yet:
// a why that says they need the internet, which the box offers to fetch.
const CUR_WORDS = Object.keys(CURRENCY).sort((a, b) => b.length - a.length).map((k) => k.replace(/[.$]/g, '\\$&')).join('|')
const CUR_TO = new RegExp(`^(.+?)\\s+(?:in|to|into|as)\\s+(${CUR_WORDS}|[a-z]{3})$`)
export function readCurrency(line, ctx) {
  const s = norm(line)
  const m = CUR_TO.exec(s)
  if (!m) return null
  const to = CURRENCY[m[2]] || (CURRENCIES.includes(m[2].toUpperCase()) ? m[2].toUpperCase() : null)
  if (!to) return null
  let a = amount(m[1])
  if (!a) { const only = CURRENCY[m[1]] || (CURRENCIES.includes(m[1].toUpperCase()) ? m[1].toUpperCase() : null); a = only ? { n: 1, cur: only } : null }
  if (!a?.cur) return null
  return currency(a.n, a.cur, to, ctx)
}
export function currency(n, from, to, ctx) {
  const L = ctx.locale
  if (!ctx.rates) return { why: tx('Currency rates need the internet: get today\'s, and they\'re used from then on.'), needsRates: true, id: 'currency', values: { x: n, from, to } }
  const { rates, base = 'EUR' } = ctx.rates
  const r = (c) => (c === base ? 1 : rates[c])
  if (!r(from) || !r(to)) return why(tx('There\'s no rate for {code} in the European Central Bank\'s list.'), { code: !r(from) ? from : to, id: 'currency' })
  const v = (n / r(from)) * r(to)
  const answer = money(v, to, L)
  const when = new Date(ctx.rates.fetched || Date.now())
  return result({ answer, value: v, unit: to, line: `${money(n, from, L)} = ${answer}`, rows: [[tx('Rate'), `1 ${from} = ${shown(r(to) / r(from), L, 6)} ${to}`], [tx('Rates for'), ctx.rates.date || '—'], [tx('Fetched'), when.toLocaleString(L || 'en-US', { dateStyle: 'medium', timeStyle: 'short' })]], note: tx('The European Central Bank\'s reference rates; a bank or card charges its own.'), more: { online: true } })
}
export { kitchen, oven, scaleRecipe, shoe, timeCard, readSpan }

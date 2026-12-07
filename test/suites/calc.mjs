// Calculate and Convert's engine (shared/calc), with no browser: every calculator against answers
// worked out another way, at a fixed moment (Sunday 6 December 2026, 10 am in Los Angeles) so dates
// hold on any day. Toffeekit's 168 calculators and converters each landing on one; each one's
// examples answering, its form with what it starts at answering (or saying what it needs), Toffeekit's
// names opening it as a preset; maths' edge cases (0.1 + 0.2, dividing by nought, -2^2, big
// factorials, roots of negatives, exact fractions and 2^64); summer time starting and ending (a time
// that doesn't happen, one that comes round twice) and odd zones (+5:45, across the date line);
// leap years and 29 February birthdays; loans amortised to the cent; currency only from rates given,
// saying it needs the internet otherwise. Nothing reaches the network, no code is run from what's
// typed (no eval or Function in the engine), odd input never throws, and a line is quick to answer.
import fs from 'node:fs'
import path from 'node:path'
import { checks, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('calc')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
// Anything reaching for the network fails the suite.
const reached = []
globalThis.fetch = async (u) => { reached.push(String(u)); throw new Error('no network in this test') }
globalThis.XMLHttpRequest = class { open(m, u) { reached.push(String(u)) } send() { throw new Error('no network in this test') } }

const calc = await import('../../shared/calc/index.js')
const { calculate, solve, CALCULATORS, COVERS, EXAMPLES, MODES, find, startValues } = calc
const NOW = Date.UTC(2026, 11, 6, 18, 0) // Sun 6 Dec 2026, 10:00 in Los Angeles
const ctx = { locale: 'en-US', now: NOW, zone: 'America/Los_Angeles' }
const c = (line, o = {}) => calculate(line, { ...ctx, ...o })
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b))
const ans = (line, o) => c(line, o)?.answer
const plain = (s) => String(s ?? '').replace(/[  ]/g, ' ')

// Toffeekit's 168 calculators and converters (bridge-utils research, 5 December 2026).
const TOFFEEKIT = ['Number Base Converter', 'Subnet Calculator', 'Calculator', 'BMI Calculator', 'Tip Calculator', 'Aspect Ratio Calculator', 'Loan / EMI Calculator', 'Compound Interest Calculator', 'Simple Interest Calculator', 'Mortgage Calculator', 'Auto Loan Calculator', 'Student Loan Calculator', 'APR Calculator', 'Credit Card Payoff Calculator', 'Debt Payoff Calculator', 'Retirement Calculator', 'Savings Calculator', 'Investment Calculator', 'CD Calculator', 'CAGR Calculator', 'Stock Average Calculator', 'Inflation Calculator', 'SIP Calculator', 'Lumpsum Calculator', 'FD Calculator', 'Gratuity Calculator', 'Percentage Calculator', 'Fraction Calculator', 'Simplify Fractions Calculator', 'Decimal to Fraction', 'Fraction to Decimal', 'GCF Calculator', 'LCM Calculator', 'Prime Number Checker', 'Prime Factorization Calculator', 'Ratio Calculator', 'Rounding Calculator', 'Scientific Notation Converter', 'Square Root Calculator', 'Cube Root Calculator', 'Exponent Calculator', 'Log Calculator', 'Percentage Increase Calculator', 'Percentage Decrease Calculator', 'Percentage Difference Calculator', 'Percent Error Calculator', 'Average Calculator', 'Mean, Median, Mode Calculator', 'Standard Deviation Calculator', 'Variance Calculator', 'Probability Calculator', 'Sig Fig Calculator', 'Quadratic Equation Solver', 'Equation Solver', 'System of Equations Calculator', 'Matrix Calculator', 'Determinant Calculator', 'Triangle Calculator', 'Pythagorean Theorem Calculator', 'Area Calculator', 'Volume Calculator', 'Circle Calculator', 'Derivative Calculator', 'GPA Calculator', 'College GPA Calculator', 'High School GPA Calculator', 'Weighted GPA Calculator', 'Cumulative GPA Calculator', 'SGPA to CGPA Calculator', 'Grade Calculator', 'Weighted Grade Calculator', 'Final Grade Calculator', 'Test Grade Calculator', 'CGPA to Percentage', 'Percentage to CGPA', 'Percentage to GPA', 'GPA to Percentage', 'Age Calculator', 'Date Difference Calculator', 'Time Zone Converter', 'Business Days Calculator', 'Days Until Calculator', 'Days From Today', 'Add Days to Date Calculator', 'Week Number Calculator', 'Day of the Week Calculator', 'Leap Year Checker', 'Hours Calculator', 'Time Calculator', 'Time Duration Calculator', 'Time Card Calculator', 'Military Time Converter', 'Days Until Christmas', 'Days Until New Year', 'Days Until Halloween', 'Days Until Thanksgiving', 'Days Until Easter', "Days Until Valentine's Day", 'Unit Converter', 'Kg to Lbs Converter', 'Lbs to Kg Converter', 'Oz to Grams Converter', 'Grams to Oz Converter', 'Stone to Kg Converter', 'Kg to Stone Converter', 'Cm to Inches Converter', 'Inches to Cm Converter', 'Feet to Meters Converter', 'Meters to Feet Converter', 'Km to Miles Converter', 'Miles to Km Converter', 'Mm to Inches Converter', 'Inches to Mm Converter', 'Feet to Cm Converter', 'Cm to Feet Converter', 'Celsius to Fahrenheit', 'Fahrenheit to Celsius', 'Celsius to Kelvin', 'Ml to Oz Converter', 'Oz to Ml Converter', 'Liters to Gallons Converter', 'Gallons to Liters Converter', 'Cups to Ml Converter', 'Cups to Grams Converter', 'Grams to Cups Converter', 'Tablespoons to Grams Converter', 'Oven Temperature Converter', 'Recipe Scaler', 'Square Feet to Square Meters', 'Acres to Hectares Converter', 'Mph to Km/h Converter', 'Km/h to Mph Converter', 'MB to GB Converter', 'GB to TB Converter', 'Shoe Size Converter', 'Length Converter', 'Weight Converter', 'Temperature Converter', 'Volume Converter', 'Area Converter', 'Speed Converter', 'Random Number Generator 1-100', 'Payment Fee Calculator', 'MRR / ARR Calculator', 'LTV & CAC Calculator', 'Churn Rate Calculator', 'SaaS Revenue Projection', 'Runway & Burn Rate Calculator', 'A/B Test Calculator', 'RICE Prioritization', 'NPS Calculator', 'SaaS Pricing Calculator', 'Rule of 40 & Quick Ratio', 'SaaS Valuation Calculator', 'Break-even Customers Calculator', 'Profit Margin Calculator', 'Markup Calculator', 'Break-even Calculator', 'GST / VAT Calculator', 'Discount Calculator', 'Sales Tax Calculator', 'Salary to Hourly Calculator', 'Freelance Hourly Rate Calculator', 'Late Payment Fee Calculator', 'ROI Calculator', 'Commission Calculator', 'Gross Profit Calculator', 'Engagement Rate Calculator']

await part('the catalog', async () => {
  ok(TOFFEEKIT.length === 168 && new Set(TOFFEEKIT).size === 168, 'Toffeekit\'s 168, as the research lists them')
  const covered = new Map(COVERS.map((x) => [x.name, x]))
  const missing = TOFFEEKIT.filter((n) => !covered.has(n)), extra = COVERS.filter((x) => !TOFFEEKIT.includes(x.name)).map((x) => x.name)
  ok(!missing.length && !extra.length && COVERS.length === 168, 'each of Toffeekit\'s 168 lands on a calculator here, once', { missing, extra })
  ok(MODES.map((m) => m.id).join() === 'maths,percent,units,dates,money,business,saas,grades' && CALCULATORS.every((x) => MODES.some((m) => m.id === x.mode)), 'each calculator is in one of the chips: Maths, Percentages, Units, Dates and Time, Money, Business, SaaS, Grades')
  ok(new Set(CALCULATORS.map((x) => x.id)).size === CALCULATORS.length && CALCULATORS.every((x) => x.name && x.about && x.fields?.length && x.examples?.length && typeof x.solve === 'function'), 'each has an id of its own, a name, what it does, a form and examples', CALCULATORS.filter((x) => !(x.name && x.about && x.fields?.length && x.examples?.length)).map((x) => x.id))
  const silent = [], wrongForm = [], wrongPreset = []
  for (const k of CALCULATORS) {
    for (const e of k.examples) { const r = c(e); if (!r || (r.why && !r.needsRates)) silent.push([k.id, e, r?.why]) }
    // A form as it starts: an answer, or what it needs (a date to pick), never nothing.
    const f = solve(k.id, startValues(k), ctx)
    if (!f || (!f.answer && !f.why)) wrongForm.push(k.id)
    for (const [name, p] of Object.entries(k.presets || {})) { const r = solve(k.id, startValues(k, p), ctx); if (!r || (!r.answer && !r.why) || (r.why && !/date/i.test(r.why))) wrongPreset.push([k.id, name, r?.why]) }
  }
  ok(!silent.length, 'every example of every calculator answers as typed', silent)
  ok(!wrongForm.length, 'every form as it starts answers, or says what it needs', wrongForm)
  ok(!wrongPreset.length, 'Toffeekit\'s names open their calculator set up for them (Kg to Lbs: kilograms to pounds)', wrongPreset)
  ok(EXAMPLES.length >= 4 && EXAMPLES.every((e) => c(e)?.answer), 'the examples shown while the box is empty all answer', EXAMPLES.map((e) => [e, c(e)?.answer]))
  const f1 = find('mortgage'), f2 = find('kg to lbs'), f3 = find('gpa')
  ok(f1[0]?.id === 'mortgage' && f2[0]?.id === 'convert' && f2[0].preset?.from === 'kg' && f3.some((x) => x.id === 'gpa') && !find('x').length, 'found by name or by Toffeekit\'s (kg to lbs opens the converter at kilograms to pounds)', { f1, f2, f3 })
})

await part('maths', async () => {
  ok(ans('1 + 2 * 3') === '7' && ans('-2^2') === '-4' && ans('2^3^2') === '512' && ans('(1+2)(3+4)') === '21' && ans('2(3 + 4)') === '14', 'order of operations: × before +, powers right to left, minus after the power, brackets side by side multiply')
  ok(ans('0.1 + 0.2') === '3/10' || ans('0.1 + 0.2') === '0.3', '0.1 + 0.2 is 0.3', ans('0.1 + 0.2'))
  ok(ans('1/2 + 1/3') === '5/6' && c('1/2 + 1/3').rows.some((r) => r[1] === '0.833333333333') && ans('1 1/2 + 2 3/4') === '17/4' && c('1 1/2 + 2 3/4').rows.some((r) => r[1] === '4 1/4'), 'fractions exactly: 1/2 + 1/3 = 5/6; mixed numbers (1 1/2 + 2 3/4 = 17/4, 4 1/4)', c('1 1/2 + 2 3/4'))
  ok(ans('2^64') === '18,446,744,073,709,551,616' && c('2^64').copy === '18446744073709551616' && ans('30!') === '265,252,859,812,191,058,636,308,480,000,000', 'big whole numbers exactly (2^64, 30!), not rounded to 16 figures')
  ok(/divide by nought/.test(c('1/0').why) && /divide by nought/.test(c('0/0').why) && /divide by nought/.test(c('5 mod 0').why), 'dividing by nought: said, not ∞ or NaN', [c('1/0'), c('0/0')])
  ok(/square root/.test(c('sqrt(-4)').why) && /logarithm/.test(c('ln 0').why) && /Too big/.test(c('171!').why) && /Too big/.test(c('1e308 * 10').why) && /tan/.test(c('tan 90').why), 'no real answer, no logarithm of nought, a factorial or product too big, tan 90°: each said why', [c('sqrt(-4)'), c('171!'), c('tan 90')])
  ok(ans('cbrt(-8)') === '-2' && ans('sin 30') === '0.5' && ans('cos 90') === '0' && ans('sqrt 16') === '4' && ans('log 1000') === '3' && ans('ln e') === '1' && ans('log(8, 2)') === '3', 'roots, trigonometry in degrees (sin 30 is exactly 0.5), logs')
  ok(ans('80 + 15%') === '92' && ans('80 - 15%') === '68' && ans('15% of 80') === '12' && ans('3 x 4') === '12' && ans('1,234.5 * 2') === '2,469' && ans('300k * 2') === '600,000' && ans('10 mod 3') === '1' && ans('-7 mod 3') === '2', 'a percentage after a number, 3 x 4, commas, 300k, mod')
  ok(c('sqrt 50').rows.some((r) => r[1] === '5√2'), 'a square root simplified (√50 = 5√2)')
  ok(c('12 34') === null && c('hello') === null && c('pdf') === null && c('3.25.0') === null && c('ops 2') === null && c('merge these') === null && c('/src/app.js') === null, 'what isn\'t a sum isn\'t read as one (12 34, a word, a version, a path)', [c('12 34'), c('3.25.0')])
  ok(c('2024').trivial === true && c('2 + 2').trivial === false, 'a number alone is marked (⌘K leaves it as a search)')
  ok(ans('15% of 2400') === '360' && ans('20 is what % of 80') === '25%' && ans('what % of 80 is 20') === '25%' && ans('50 is 20% of what') === '250' && ans('increase 80 by 15%') === '92' && ans('decrease 80 by 15%') === '68', 'percentages: of, what percentage, of what, up and down by')
  ok(ans('% change 80 to 100') === '+25%' && ans('% change 100 to 80') === '-20%' && ans('% difference 80 and 100') === '22.2222%' && ans('percent error 9.8 9.81') === '0.1019%' && /nought/.test(c('% change 0 to 5').why), 'percentage change, difference (of the average), error; a change from nought said', [ans('% change 100 to 80'), ans('percent error 9.8 9.81')])
  ok(ans('simplify 12/18') === '2/3' && ans('0.375 as a fraction') === '3/8' && ans('0.3333... as a fraction') === '1/3' && ans('3/8 as a decimal') === '0.375' && c('1/7 as a decimal').rows.some((r) => r[1] === '0.(142857)'), 'fractions simplified, from decimals (a repeating one too), to decimals with the repeating part', c('1/7 as a decimal'))
  ok(ans('gcf 12 18 24') === '6' && ans('lcm 4 6 10') === '60' && ans('lcm 2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47') === '614,889,782,588,491,410', 'highest common factor; lowest common multiple, exactly however big')
  ok(/^Yes/.test(ans('is 97 prime')) && /^No/.test(ans('is 1 prime')) && /^Yes/.test(ans('is 2 prime')) && /^Yes/.test(ans('is 1000000007 prime')) && /^No/.test(ans('is 1000000016000000063 prime')), 'prime or not, up to big numbers (1,000,000,007; a product of two big primes)')
  ok(ans('prime factors of 360') === '2³ × 3² × 5' && ans('prime factors of 600851475143') === '71 × 839 × 1471 × 6857' && ans('prime factors of 1000000016000000063') === '1000000007 × 1000000009', 'prime factors, of a 12-digit and a 19-digit number', ans('prime factors of 1000000016000000063'))
  ok(ans('simplify 15:25') === '3:5' && ans('3:4 = x:20') === 'x = 15' && ans('split 1200 in 2:3') === '480 : 720', 'ratios: simplest form, the missing number, an amount split')
  ok(ans('round 1.005 to 2 places') === '1.01' && ans('round 2.5') === '3' && ans('round -2.5') === '-3' && ans('round 1234 to nearest 100') === '1,200' && ans('round 0.004567 to 2 sig figs') === '0.0046', 'rounding: 1.005 to 1.01 (not 1.00), halves away from nought, to the nearest 100, to significant figures')
  ok(ans('123000 in scientific notation') === '1.23 × 10⁵' && ans('6.02e23') === '6.02 × 10²³' && ans('0.00042 in scientific notation') === '4.2 × 10⁻⁴', 'scientific notation, both ways')
  const st = c('stats 2 4 4 4 5 5 7 9')
  ok(ans('mean 4, 8, 15, 16, 23, 42') === '18' && ans('median 4 8 15 16 23 42') === '15.5' && ans('mode 1 2 2 3 3') === '2, 3' && st.rows.find((r) => r[0] === 'Standard deviation (population)')[1] === '2' && st.rows.find((r) => r[0] === 'Standard deviation (sample)')[1] === '2.138089935', 'mean, median, both modes; standard deviation, population and sample', st.rows)
  ok(ans('10 choose 3') === '120' && ans('10P3') === '720' && ans('probability 3 heads in 5 flips') === '31.25%' && ans('P(A) 0.5 P(B) 0.4') === '0.2 both', 'combinations, permutations, a binomial chance, two events')
  ok(/^4 /.test(ans('sig figs 0.004560')) && /^2 /.test(ans('sig figs 1200')) && /^4 /.test(ans('sig figs 1200.')) && /^1 /.test(ans('sig figs 0.0005')), 'significant figures: leading zeros don\'t count, trailing ones after a point do')
  ok(ans('x^2 - 5x + 6 = 0') === 'x = 2, x = 3' && ans('x^2 - 4x + 4 = 0') === 'x = 2' && /−?-?1 ± 2i/.test(ans('x^2 + 2x + 5 = 0')) && ans('quadratic 2 3 -2') === 'x = -2 or 0.5', 'quadratics: two roots, one repeated, complex ones', ans('x^2 + 2x + 5 = 0'))
  ok(ans('2x + 3 = 11') === 'x = 4' && ans('solve x^3 - 2x = 5') === 'x = 2.094551482' && /No value/.test(c('x + 1 = x + 2').why) && /every value/.test(ans('2(x + 1) = 2x + 2')), 'equations: linear exactly, a cubic numerically (2.0945514815), none, and true for every x')
  ok(ans('2x + y = 5, x - y = 1') === 'x = 2, y = 1' && ans('x + y + z = 6, 2y + 5z = -4, 2x + 5y - z = 27') === 'x = 5, y = 3, z = -2' && /don't pin down/.test(c('x + y = 1, x + y = 2').why) && /linear/.test(c('x*y = 1, x + y = 2').why), 'equations together (two and three unknowns); none or endlessly many said; only linear ones', [c('x*y = 1, x + y = 2')])
  ok(ans('det [[1,2],[3,4]]') === '-2' && c('inverse [[4,7],[2,6]]').copy === '[[0.6, -0.7], [-0.2, 0.4]]' && c('[[1,2],[3,4]] * [[5,6],[7,8]]').copy === '[[19, 22], [43, 50]]' && /nought/.test(c('inverse [[1,2],[2,4]]').why) && ans('det [[2,0,1],[1,3,2],[1,1,2]]') === '6', 'matrices: determinant (2×2, 3×3), inverse, product; a singular one has no inverse')
  const tri = c('triangle 3 4 5'), sas = c('triangle a=7 b=9 C=40')
  ok(tri.answer === 'Area 6' && tri.rows.find((r) => r[0] === 'Kind')[1] === 'right-angled' && /can't make a triangle/.test(c('triangle 1 2 3').why) && near(Number(sas.rows[0][1].split(', ')[2]), Math.sqrt(49 + 81 - 126 * Math.cos(40 * Math.PI / 180)), 1e-6), 'triangles: 3-4-5 right-angled with area 6; side-angle-side by the cosine rule; impossible sides said', sas.rows)
  ok(ans('hypotenuse 3 4') === 'c = 5' && ans('pythagoras a 5 c 13') === 'b = 12' && /longest/.test(c('pythagoras a 13 c 5').why), 'Pythagoras either way; a leg longer than the hypotenuse said')
  ok(ans('area circle r 5') === '78.53981634' && ans('area rectangle 4 x 5') === '20' && ans('area trapezoid 3 5 4') === '16' && ans('volume sphere r 3') === '113.0973355' && ans('volume cylinder 2 10') === '125.6637061' && ans('circle r 5') === 'Area 78.539816', 'areas, volumes and circles', [ans('area circle r 5'), ans('circle r 5')])
  ok(ans('derivative of x^3 + 2x') === 'f′(x) = 3x^2 + 2' && ans('d/dx sin(x)^2') === 'f′(x) = 2sin(x) × cos(x)' && c('derivative of x^2 at 3').rows[0][1] === '6' && ans('derivative of (x+1)/(x-1)') === 'f′(x) = -2 / (x - 1)^2' && ans('derivative of e^(2x)') === 'f′(x) = 2e^(2x)', 'derivatives: polynomials, the chain, quotient and exponential rules, at a point', [ans('d/dx sin(x)^2'), ans('derivative of (x+1)/(x-1)')])
  ok(ans('255 in hex') === '0xFF' && ans('0b1010 in decimal') === '10' && ans('0xff to binary') === '0b11111111' && ans('777 octal in decimal') === '511' && ans('-255 in hex') === '-0xFF' && c('102 binary in decimal').why === '{x} isn\'t a whole number in base {b}.' && c('102 binary in decimal').b === 2 && c('18446744073709551615 in hex').copy === 'FFFFFFFFFFFFFFFF', 'number bases, negative and 64-bit numbers exactly; a digit the base hasn\'t said', c('102 binary in decimal'))
  const sn = c('192.168.1.10/24')
  ok(sn.answer === '192.168.1.0/24' && sn.rows.find((r) => r[0] === 'Broadcast')[1] === '192.168.1.255' && sn.rows.find((r) => r[0] === 'Usable hosts')[1] === '254' && c('subnet 10.0.0.0 255.255.0.0').answer === '10.0.0.0/16' && c('10.0.0.1/31').rows.find((r) => r[0] === 'Usable hosts')[1] === '2' && c('10.0.0.1/32').rows.find((r) => r[0] === 'Usable hosts')[1] === '1' && /mask/.test(c('subnet 10.0.0.0 255.0.255.0').why), 'subnets: /24, a mask, /31 and /32, a mask that isn\'t one')
  ok(ans('1920x1080 ratio') === '16:9' && ans('16:9 at 1280 wide') === '1280 × 720' && ans('bmi 70 kg 175 cm') === '22.9' && ans('bmi 160 lb 5\'9"') === '23.6', 'aspect ratios; BMI in metric and in pounds, feet and inches')
  // From Antigravity's build: money in a sum, avg and median, and the fixes to plain fractions,
  // radians and ISO dates.
  ok(plain(ans('$100 + 20%')) === '$120' && plain(ans('₹5,00,000 * 2')) === '₹10,00,000' && c('₹5,00,000 * 2').rows.some((r) => plain(r[1]) === '₹10 lakh') && plain(ans('50 lakh * 2')) === '₹1,00,00,000' && c('50 lakh * 2').rows.some((r) => r[1] === '₹1 cr') && plain(ans('1200 usd / 12')) === '$100' && plain(ans('€10 / 3')) === '€3.33', 'money in a sum keeps its currency ($100 + 20% = $120); rupees grouped in lakhs and said in lakh and crore; lakh alone is rupees', [ans('$100 + 20%'), ans('₹5,00,000 * 2'), c('50 lakh * 2')])
  ok(/two currencies/.test(c('$100 + €5').why) && c('$100').trivial === true, 'two currencies in one sum: said, not added; an amount alone stays a search', c('$100 + €5'))
  ok(ans('avg(14, 22, 19, 31, 27)') === '22.6' && ans('mean(1, 2, 3, 4)') === '2.5' && ans('median(1, 5, 9, 12)') === '7' && ans('median(3, 1, 2)') === '2' && ans('average(2, 4) * 10') === '30', 'avg, mean and median as functions, in a sum')
  ok(ans('24/7') === '3.42857142857' && c('24/7').rows.some((r) => r[0] === 'As a mixed number' && r[1] === '3 3/7') && ans('1/2') === '0.5' && c('1/2').copy === '0.5' && ans('6/8') === '0.75' && c('6/8').rows.some((r) => r[1] === '3/4') && ans('1/2 + 1/3') === '5/6', 'a fraction alone leads with its decimal (24/7 = 3.43, its mixed number under it); a sum of fractions stays exact')
  ok(ans('sin(π/6)') === '0.5' && ans('sin(pi/2)') === '1' && ans('cos(pi)') === '-1' && ans('sin(pi)') === '0' && c('sin(pi/2)').rows.some((r) => r[1] === 'radians') && ans('sin 30') === '0.5' && c('sin 30').line === 'sin(30°) = 0.5' && ans('asin(0.5)') === '30°' && /tan/.test(c('tan(pi/2)').why), 'trigonometry: radians when π is in the angle, else degrees, said with ° (sin(30°), asin 0.5 = 30°)', [c('sin(pi/2)'), c('sin 30').line])
  const iso = c('2026-12-07')
  ok(iso.id === 'weekday' && iso.answer === 'Monday, December 7, 2026' && iso.rows.some((r) => r[1] === 'in 1 day') && c('2026-12-06').rows.some((r) => r[1] === 'Today') && /doesn't exist/.test(c('2026-02-30').why) && ans('2026 - 12 - 7') === '2,007', 'an ISO date is a date (Monday, in a day), not 2026 − 12 − 7; one that doesn\'t exist said', iso)
  let i = 0
  const seq = [0, 0.999999, 0.5]
  ok(c('random 1-100', { random: () => seq[i++] }).value === 1 && c('random 1-100', { random: () => seq[i++] }).value === 100 && c('random 1-6', { random: () => seq[i++] }).value === 4, 'a random number in its range, from both ends')
  const rolls = Array.from({ length: 600 }, () => c('random 1-6').value)
  ok(rolls.every((x) => Number.isInteger(x) && x >= 1 && x <= 6) && new Set(rolls).size === 6, 'from this device\'s secure random numbers, each one possible')
})

await part('units', async () => {
  ok(ans('3 ft in cm') === '91.44 cm' && ans('5\'11" in cm') === '180.34 cm' && ans('5 ft 11 in to cm') === '180.34 cm' && ans('5 in in cm') === '12.7 cm' && ans('1 mi in km') === '1.609344 km' && c('180 cm in feet').rows[0][1] === '5 ft 10.9 in', 'lengths, feet and inches both ways, "in" as a unit and as a word')
  ok(ans('5 kg in lb') === '11.02311 lb' && ans('kg to lb') === '2.204623 lb' && ans('1 lb 4 oz in g') === '566.9905 g' && ans('14 st in kg') === '88.90410 kg' || ans('14 st in kg') === '88.9041 kg', 'weights, stones and pounds and ounces', ans('14 st in kg'))
  ok(ans('100 f to c') === '37.77778 °C' && ans('-40 c in f') === '-40 °F' && ans('0 k in c') === '-273.15 °C' && ans('300 k in c') === '26.85 °C' && /absolute zero/.test(c('-300 c in f').why) && /0 K/.test(c('-5 k in c').why), 'temperatures, -40 the same in both, nothing below absolute zero', c('-300 c in f'))
  ok(ans('1 gal in l') === '3.785412 L' && ans('8 oz in ml') === '236.5882 mL' && ans('1 cup in ml') === '236.5882 mL' && ans('1000 sq ft in m2') === '92.90304 m²' && ans('1 acre in hectares') === '0.4046856 ha' && ans('60 mph in km/h') === '96.56064 km/h', 'volume (ounces of a liquid as fluid ounces), area, speed')
  ok(ans('1 gb in mb') === '1,000 MB' && c('1 gb in mb').rows.some((r) => r[1] === '953.6743 MiB') && ans('1 tb in gb') === '1,000 GB' && ans('2 h 30 min in minutes') === '150 min' && ans('90 min in hours') === '1.5 h', 'data (decimal, with binary beside it), time')
  ok(ans('100 Mbps in MB/s') === '12.5 MB/s' && c('100 Mbps in MB/s').rows.some((r) => r[1] === '1 min 20 s') && ans('1 gbps in mbps') === '1,000 Mbps' && ans('50 MB/s in Mbps') === '400 Mbps' && /don't measure/.test(c('1 GB in Mbps').why), 'data rates: Mbps (bits) to MB/s (bytes), and how long a gigabyte takes; a size isn\'t a rate')
  ok(ans('16 px in rem') === '1 rem' && ans('24 px in rem') === '1.5 rem' && ans('2.5 rem in px') === '40 px' && /16 px/.test(c('24 px in rem').note), 'pixels and rem, at the 16 px browsers start at (said)')
  ok(/don't measure the same thing/.test(c('3 kg in cm').why), 'kilograms in centimetres: said they don\'t measure the same thing')
  ok(ans('1 cup flour in grams') === '120 g' && ans('200 g sugar in cups') === '1.010101 cups' && ans('2 tbsp butter in grams') === '28.375 g' && ans('1 cup in grams') === '236.6 g', 'cups of flour and sugar as grams and back; a cup in grams taken as water', [ans('200 g sugar in cups'), ans('2 tbsp butter in grams')])
  ok(ans('gas mark 4') === '180 °C · 350 °F' && ans('350 f oven') === '177 °C' && c('350 f oven').rows.some((r) => r[1] === '4') && /¼ to 10/.test(c('gas mark 11').why), 'oven: gas marks, °F to °C, the nearest gas mark')
  ok(ans('scale 4 to 6: 2 cups flour, 3 eggs') === '3 cups flour, 4½ eggs' && ans('double 1/3 cup sugar') === '⅔ cup sugar' && ans('scale 2 cups flour x 1.5') === '3 cups flour', 'a recipe for more people, in kitchen fractions')
  ok(ans('us 10 in eu') === 'EU 44' && ans('women\'s us 8 in eu') === 'EU 38.5' && ans('uk 9.5 to us') === 'US 10' && /off the chart/.test(c('us 30 in eu').why), 'shoe sizes, men\'s and women\'s')
})

await part('dates', async () => {
  ok(ans('days until 15 Dec') === '9 days' && ans('days until christmas') === '19 days' && ans('days until new year') === '26 days' && ans('days until halloween') === '329 days' && ans('days until valentine\'s day') === '70 days' && ans('days until thanksgiving') === '354 days' && ans('days until easter') === '112 days', 'days until a date and each holiday (Thanksgiving 2027 on 25 Nov, Easter 2027 on 28 Mar)')
  ok(ans('when is easter 2026') === 'Sun, Apr 5, 2026' && ans('when is easter 2024') === 'Sun, Mar 31, 2024' && ans('when is easter 2025') === 'Sun, Apr 20, 2025' && ans('when is easter 2038') === 'Sun, Apr 25, 2038' && ans('thanksgiving 2026') === 'Thu, Nov 26, 2026', 'Easter worked out (2024, 2025, 2026, and 2038\'s late one); Thanksgiving the fourth Thursday')
  ok(ans('business days to 15 Jan') === '30 business days' && ans('business days from 1 dec to 24 dec') === '17 business days' && ans('days between 1 jan 2026 and 15 dec 2026') === '348 days' && ans('days since 1 jan 2026') === '339 days', 'business days (weekends left out), between two dates, since one')
  ok(ans('30 days from today') === 'Tue, Jan 5, 2027' && ans('15 dec + 45 business days') === 'Tue, Feb 16, 2027' && ans('90 days before 1 mar 2027') === 'Tue, Dec 1, 2026' && ans('add 1 month to 31 jan 2027') === 'Sun, Feb 28, 2027' && ans('add 1 month to 31 jan 2028') === 'Tue, Feb 29, 2028' && ans('add 1 year to 29 feb 2028') === 'Wed, Feb 28, 2029', 'a date plus days, business days, months (31 Jan + 1 month is the end of February, 29 Feb in a leap year)')
  ok(ans('age 17 May 1990') === '36 years, 6 months, 19 days' && ans('age 2000-02-29 on 2027-02-28') === '26 years, 11 months, 30 days' && ans('age 2000-02-29 on 2027-03-01') === '27 years' && ans('age 2000-02-29 on 2028-02-29') === '28 years' && /hasn't happened/.test(c('age 2030-01-01').why), 'age; a 29 February birthday turning over on 1 March, or on the 29th in a leap year; one still to come said', [ans('age 2000-02-29 on 2027-03-01')])
  ok(ans('age from 1995-04-12') === '31 years, 7 months, 24 days' && ans('age since 17 May 1990') === ans('age 17 May 1990'), '"age from <date>" too')
  ok(/^Yes/.test(ans('is 2024 a leap year')) && /^No/.test(ans('is 2100 a leap year')) && /^Yes/.test(ans('is 2000 a leap year')) && /^No/.test(ans('is 1900 a leap year')) && /^No/.test(ans('leap year 2026')), 'leap years: every 4th, not a 100th, a 400th again')
  ok(ans('week number') === 'Week 49' && ans('week number of 31 Dec 2026') === 'Week 53' && ans('week number of 1 Jan 2027') === 'Week 53' && ans('week number of 3 Jan 2021') === 'Week 53' && ans('week number of 4 Jan 2021') === 'Week 1', 'ISO week numbers, a 53-week year and the days that belong to the year before')
  ok(ans('what day is 4 Jul 2027') === 'Sunday' && ans('what day is 1 Jan 2000') === 'Saturday' && ans('what day is 29 Feb 2028') === 'Tuesday', 'the day of the week')
  ok(ans('days until 12/25/2026') === '19 days' && ans('days until 25/12/2026', { locale: 'en-GB' }) === '19 days' && c('days until 31 Feb 2027') === null, 'dates as each language writes them; a date that doesn\'t exist isn\'t read')
})

await part('times and time zones', async () => {
  const z = c('9am PT in London')
  ok(z.answer === '5:00 pm London' && z.rows[2][1] === '+8 h', '9am PT in London: 5 pm (8 hours ahead in December)', z)
  ok(ans('9am pt on 15 mar 2027 in london') === '4:00 pm London' && ans('9am pt on 29 mar 2027 in london') === '5:00 pm London', 'between the US clocks going forward (14 Mar 2027) and the UK\'s (28 Mar), 7 hours; after both, 8 again')
  const gap = c('2:30am et on 8 mar 2026 in london'), twice = c('1:30am et on 1 nov 2026 in utc')
  ok(gap.rows.some((r) => /doesn't happen/.test(r[1])) && twice.answer === '5:30 am UTC' && twice.rows.some((r) => /twice/.test(r[1])), 'a time the clocks skip, said; one they pass twice, the first taken and said', [gap.rows, twice.rows])
  ok(ans('3:30 pm IST in PT') === '2:00 am PT' && ans('noon utc in kathmandu') === '5:45 pm Kathmandu' && ans('9am sydney in honolulu') === 'noon Honolulu (day before)' && ans('11pm london in tokyo') === '8:00 am Tokyo (next day)', 'half-hour and 45-minute zones, across the date line both ways')
  ok(/^\d{1,2}:\d{2} [ap]m$/.test(ans('time in tokyo')) && c('time in tokyo').rows[0][1] === 'Mon, Dec 7, 2026' && ans('9:30 utc+5:30 in utc') === '4:00 am UTC' && c('9am in atlantis') === null, 'the time now in a place; a fixed offset; a place it doesn\'t know isn\'t read')
  ok(ans('14:00 london in new york', { locale: 'en-GB' }) === '09:00 New York', 'the 24-hour clock where the language uses it')
  ok(ans('9:15 to 17:45') === '8 h 30 min' && ans('9am to 5pm minus 30 min') === '7 h 30 min' && ans('10pm to 6am') === '8 h' && ans('2:30 + 1:45') === '4 h 15 min' && ans('3h 20m + 45m') === '4 h 5 min' && ans('1:45:30 - 0:50:15') === '55 min' && ans('10:30pm + 3 hours') === '1:30 am (next day)', 'hours between times (a break off, past midnight), times added up', [ans('1:45:30 - 0:50:15')])
  const card = c('time card 9-5, 9-5:30, 8:30-17:00 break 30m at $25/hr')
  ok(card.answer === '24 h 30 min' && card.rows.find((r) => r[0] === 'Pay')[1] === '$612.50', 'a time card: 9 to 5 read as the afternoon, a break off, the pay', card.rows)
  ok(ans('1730 in 12 hour') === '5:30 pm' && ans('0000 hours') === 'midnight' && ans('1200 hours') === 'noon' && ans('5:30 pm in 24 hour') === '17:30' && ans('12:15 am in 24 hour') === '00:15' && /2359/.test(c('2561 hours').why), 'military time both ways, midnight and noon')
})

await part('money', async () => {
  const L = c('loan 300k 6.5% 30y')
  const s = L.schedule
  ok(L.value === 1896.2 && s.rows[0].interest === 1625 && s.rows[0].principal === 271.2 && s.rows.length === 360 && s.rows.at(-1).balance === 0, 'a $300k loan at 6.5% over 30 years: $1,896.20 a month; the first month $1,625.00 interest, $271.20 off; 360 payments; nothing left', [L.value, s.rows[0], s.rows.at(-1)])
  const princ = Math.round(s.rows.reduce((a, r) => a + r.principal * 100, 0)) / 100, paid = Math.round(s.rows.reduce((a, r) => a + r.pay * 100, 0)) / 100
  ok(princ === 300000 && paid === s.total && Math.round((s.total - 300000) * 100) / 100 === s.interest && s.rows.every((r) => ['pay', 'interest', 'principal', 'balance'].every((k) => Math.abs(r[k] * 100 - Math.round(r[k] * 100)) < 1e-6)), 'to the cent: what\'s paid off adds up to the loan exactly, interest is what\'s paid over it, every figure in whole cents', { princ, paid, total: s.total, interest: s.interest })
  // The payment by the formula, worked out here.
  const pmt = (p, y, n) => { const r = y / 1200; return Math.round(((p * r * (1 + r) ** n) / ((1 + r) ** n - 1)) * 100) / 100 }
  ok(c('EMI on 50 lakh at 9% for 20 years').value === pmt(5e6, 9, 240) && c('EMI on 50 lakh at 9% for 20 years').value === 44986.3 && c('loan 200000 6% 30 years').value === 1199.1 && c('car loan 25000 at 7% for 5 years').value === 495.03 && c('loan 12000 0% 1 year').value === 1000, 'EMIs: ₹50 lakh at 9% for 20 years ₹44,986.30; $200k at 6% $1,199.10; $25k car loan at 7% $495.03; at 0% the amount over the months')
  ok(plain(ans('EMI on ₹50 lakh at 9% for 20 years')) === '₹44,986 / month' && plain(ans('EMI on 50 lakh at 9% for 20 years')) === '₹44,986 / month' && plain(c('EMI on 50 lakh at 9% for 20 years').copy) === '₹44,986' && c('EMI on ₹50 lakh at 9% for 20 years').rows.some((r) => r[1] === '₹57.97 lakh') && c('EMI on ₹50 lakh at 9% for 20 years').rows.some((r) => r[1] === '₹1.08 cr'), 'rupees as people write them (lakh alone is rupees): ₹44,986 a month, to the rupee, ₹57.97 lakh of interest, ₹1.08 cr in all', c('EMI on ₹50 lakh at 9% for 20 years').rows)
  ok(c('loan 300k 6.5% 30y extra 200').schedule.months < 360 && c('mortgage 400k 20% down 6.5% 30 years').value === pmt(320000, 6.5, 360), 'extra each month pays it off sooner; a mortgage on the price less what\'s put down')
  ok(near(c('apr 200000 6% 30y fees 3000').value, 6.1415, 1e-4) && /more than the loan/.test(c('apr 1000 6% 1y fees 2000').why), 'APR with fees (6% with $3,000 of fees on $200k: about 6.14%)', c('apr 200000 6% 30y fees 3000').value)
  ok(c('credit card 5000 at 22% paying 200 a month').value === 34 && /doesn't cover the interest/.test(c('credit card 5000 at 22% paying 50 a month').why) && c('pay off card 5000 22% in 24 months').value === 24, 'a card paid off in 34 months at $200; a payment under the interest said; the payment to clear it in 24 months', c('credit card 5000 at 22% paying 50 a month'))
  ok(c('debts 5000 22% 150, 12000 7% 250 extra 200').value === 33 && c('debts 5000 22% 150, 12000 7% 250 extra 200 snowball').value >= 33, 'several debts, avalanche and snowball')
  ok(c('10000 at 5% for 10 years compounded monthly').value === 16470.09 && c('compound interest 10000 5% 10y yearly').value === 16288.95 && c('compound interest 10000 5% 10y continuously').value === 16487.21 && ans('simple interest 10000 at 5% for 3 years') === '1,500.00', 'compound interest monthly, yearly and continuous; simple interest')
  ok(/compounded monthly = /.test(c('compound 10000 at 5% for 10 years').line) && c('compound 10000 at 5% for 10 years').rows.some((r) => r[0] === 'Compounded' && r[1] === 'Monthly') && /compounded yearly/.test(c('compound interest 10000 5% 10y yearly').line), 'compound interest says how often it compounds (monthly when the line didn\'t say)', c('compound 10000 at 5% for 10 years').line)
  const fvA = (d, y, n) => { const r = y / 1200; return Math.round(d * (((1 + r) ** n - 1) / r) * 100) / 100 }
  ok(c('save 500 a month at 5% for 10 years').value === fvA(500, 5, 120) && c('save 500 a month at 5% for 10 years').value === 77641.14, 'saving each month (the annuity formula, worked out here: 77,641.14)')
  ok(c('sip 5000 12% 10 years').value === 1161695 && plain(ans('sip 5000 12% 10 years')) === '₹11,61,695' && c('lumpsum 100000 12% 10 years').value === 310584.82 && c('fd 100000 7% 5 years').value === Math.round(100000 * (1 + 0.07 / 4) ** 20 * 100) / 100 && c('cd 10000 4.5% 18 months').value === Math.round(10000 * 1.045 ** 1.5 * 100) / 100, 'SIP ₹11,61,695; lump sum; an FD compounded quarterly; a CD at its APY')
  ok(ans('CAGR 1.2M to 4.8M in 3 years') === '58.74%' && ans('stock average 100 @ 50, 50 @ 45') === '48.33' && c('1000 in 10 years at 3% inflation').value === 1343.92 && c('gratuity 50000 salary 10 years').value === 288461.54, 'CAGR; an average share price; inflation; gratuity (15/26 of a month\'s pay a year)', ans('stock average 100 @ 50, 50 @ 45'))
  ok(c('retirement age 30 retire 60 have 50000 save 1000 7%').value > 1_000_000 && /after your age/.test(solve('retirement', { age: 60, retire: 30, rate: 7, last: 25 }, ctx).why), 'retirement: the savings at 60; a retiring age before today\'s said')
  const tip = c('18% tip on $142 for 4')
  ok(tip.answer === '$41.89 each' && tip.rows[0][1] === '$25.56' && tip.rows[1][1] === '$167.56', '18% tip on $142 for 4: $25.56 tip, $167.56 in all, $41.89 each', tip.rows)
})

await part('business and SaaS', async () => {
  ok(ans('margin cost 60 price 100') === '40%' && ans('markup 40% on 60') === '84.00' && ans('markup cost 60 price 90') === '50%' && ans('break even fixed 10000 price 50 cost 30') === '500 units' && /never breaks even/.test(c('break even fixed 10000 price 30 cost 50').why), 'margin, markup both ways, break-even (and one that never does)')
  ok(ans('add 18% gst to 1000') === '1,180.00' && ans('remove 20% vat from 120') === '100.00' && ans('8.875% sales tax on 50') === '54.44' && ans('25% off 80') === '60.00' && ans('30% off then 10% off 200') === '126.00', 'GST added and taken out, sales tax at the rate given, discounts (one after another)')
  ok(c('income tax 50000') === null && c('capital gains tax 10000') === null, 'no tax rules of a country: income and capital gains tax aren\'t worked out')
  ok(ans('salary 85000 to hourly') === '40.87 an hour' && ans('$40/hr to yearly') === '$83,200.00 a year' && ans('freelance rate 100000 costs 15000 25 hours 6 weeks off') === '100.00 an hour', 'salary and hourly both ways; a freelance rate', ans('freelance rate 100000 costs 15000 25 hours 6 weeks off'))
  ok(ans('late fee 1.5% a month on 2000 for 45 days') === '44.38' && ans('roi 1000 to 1500') === '50%' && c('roi 1000 to 1500 over 3 years').rows[1][1] === '14.47%' && ans('5% commission on 50000') === '2,500.00' && ans('gross profit revenue 250000 cogs 140000') === '110,000.00', 'a late fee by the day, ROI (and its yearly rate), commission, gross profit')
  ok(ans('stripe fee 100') === '3.20 fee' && c('stripe fee 100').rows[1][1] === '103.30' && ans('mrr 120 customers at 49') === '5,880.00 MRR' && ans('ltv 49 a month 80% margin 3% churn cac 400') === '1,306.67 LTV' && ans('churn 15 of 500') === '3% a month' && c('churn 15 of 500').rows[0][1] === '30.62%', 'payment fees (and what to charge to receive the whole), MRR, LTV, churn (and its year)')
  ok(ans('runway 1.2M cash burn 80k a month') === '15 months' && /isn't going down|No end/.test(ans('runway 100000 cash burn 5000 revenue 6000')) && ans('rice 500 2 80% 2') === '400' && ans('nps 60 25 15') === 'NPS 45' && ans('nps scores 10 9 8 6 10 7') === 'NPS 33.3', 'runway (and none when revenue covers it), RICE, NPS from counts or scores')
  const rw = c('runway 500k burn 45k')
  ok(rw.answer === '11.1 months' && rw.rows.some((r) => r[0] === 'Cash runs out' && r[1] === 'Tue, Nov 9, 2027') && plain(ans('mrr 12k to arr')) === '144,000 ARR' && plain(ans('arr 2.4M to mrr')) === '200,000 MRR' && plain(ans('mrr $12,000')) === '$144,000 ARR' && ans('mrr 120 customers at 49') === '5,880.00 MRR', 'runway says the day the cash runs out; MRR to ARR and back (and MRR from customers still)', [rw.rows, ans('mrr $12,000')])
  const lc = c('ltv 2400 cac 600'), low = c('ltv:cac 1000 500'), under = c('ltv 400 cac 600')
  ok(lc.id === 'ltv-cac' && lc.answer === '4×' && /Healthy.*3× or more/.test(lc.note) && low.answer === '2×' && /healthy at 3× or more/.test(low.note) && /costs more to win/.test(under.note) && ans('ltv 49 a month 80% margin 3% churn cac 400') === '1,306.67 LTV', 'LTV:CAC: the ratio, and whether it\'s healthy (3× or more)', [lc, low.note])
  const ab = c('ab test 1000 100 vs 1000 130')
  ok(near(ab.value, 0.0355, 0.01) && /^Significant/.test(ab.answer) && /^Not significant/.test(ans('ab test 1000 100 vs 1000 105')), 'an A/B test\'s p-value (10% vs 13% on 1,000 each: p ≈ 0.036, significant; 10% vs 10.5%: not)', ab.value)
  ok(ans('25 seats at 12 a month 20% off yearly') === '300.00 a month' && /^45%/.test(ans('rule of 40 growth 30% margin 15%')) && ans('quick ratio 12000 new 4000 lost') === 'Quick ratio 3' && ans('valuation 2M ARR at 8x') === '16,000,000.00' && ans('break even customers costs 30000 at 49 80% margin') === '766 customers' && ans('engagement 450 likes 30 comments 20 shares 12000 followers') === '4.17%', 'seat pricing, the Rule of 40, quick ratio, a valuation, customers to break even, engagement')
})

await part('grades', async () => {
  ok(ans('gpa A 3, B+ 4, A- 3') === '3.63' && ans('weighted gpa A 1 AP, B+ 1 honors, A- 1') === '4.17' && ans('cumulative gpa 3.2 over 45 credits plus 3.8 over 15') === '3.35' && ans('cgpa 8.2, 8.6, 7.9') === '8.23', 'GPA, weighted (AP +1, honours +0.5), cumulative, CGPA from SGPAs', ans('weighted gpa A 1 AP, B+ 1 honors, A- 1'))
  ok(ans('grade homework 90 20%, exams 85 50%, project 92 30%') === '88.1% (B+)' && ans('final grade now 85 want 90 final 30%') === '101.67%' && ans('test 38/45') === '84.44% (B)' && ans('test grade 7 wrong of 40') === '82.5% (B-)', 'a weighted grade, what the final needs (over 100% said), a test\'s grade', c('final grade now 85 want 90 final 30%').rows)
  ok(ans('cgpa 8.4 to percentage') === '79.8%' && ans('80% to cgpa') === '8.42' && ans('88% to gpa') === '3.3 (B+)' && ans('gpa 3.3 to percentage') === '87–89%', 'CGPA and percentages (× 9.5), percentages and GPA')
  ok(/grade and its credits/.test(c('gpa banana').why), 'a GPA line it can\'t read says what it wants')
})

await part('currency', async () => {
  const none = c('100 usd in eur')
  ok(none.needsRates && /need the internet/.test(none.why) && none.values?.from === 'USD' && none.values?.to === 'EUR', 'with no rates: says they need the internet (it never fetches them itself)', none)
  const rates = { base: 'EUR', rates: { USD: 1.25, INR: 100, GBP: 0.8, JPY: 160 }, date: '2026-12-04', fetched: NOW - 60000 }
  const r = c('100 usd in eur', { rates }), r2 = c('$250 to inr', { rates }), r3 = c('£10 in yen', { rates })
  ok(r.value === 80 && plain(r.answer) === '€80.00' && r2.value === 20000 && near(r3.value, 2000) && r.rows.some((x) => x[0] === 'Rates for' && x[1] === '2026-12-04') && r.rows.some((x) => x[0] === 'Fetched'), 'with rates given: worked out from them (through the euro), and when they were fetched said', [r, r2.answer, r3.answer])
  ok(/no rate for \{code\}/.test(c('100 aed in usd', { rates }).why) && c('100 aed in usd', { rates }).code === 'AED', 'a currency not in the list: said', c('100 aed in usd', { rates }))
  ok(c('usd to inr', { rates }).value === 80, 'one of them: "usd to inr"')
})

await part('nothing sent, nothing run, never stuck', async () => {
  ok(!reached.length, 'nothing reached for the network while every calculator ran', reached)
  const src = fs.readdirSync(path.join(ROOT, 'shared', 'calc')).map((f) => fs.readFileSync(path.join(ROOT, 'shared', 'calc', f), 'utf8').replace(/\/\/.*$/gm, '')).join('\n')
  ok(!/\beval\s*\(|new\s+Function\s*\(|\bFunction\s*\(|setTimeout\s*\(\s*['"`]|import\s*\(/.test(src), 'no eval, Function or code from text anywhere in the engine')
  const odd = ['', ' ', '(((((', ')', '1e999999', '-', '+', '%', '!', '^', '1/', '((1)', 'x', '='.repeat(50), '1'.repeat(400), 'sqrt', 'sin(', 'loan', 'days until', '9am in', '[[1,2],[3]] * [[1]]', 'det [[1,2],[3]]', 'triangle 0 0 0', 'round 1 to 99 places', 'is 10000000000000000000000000000000000000001 prime', '\u0000‮', '🙂 + 1', 'NaN', 'Infinity', 'undefined', '__proto__', 'constructor', 'gpa ' + 'A 3, '.repeat(200), '9'.repeat(30) + '!', '2^9999', '0^0', '(-1)^0.5', 'log(1, 1)', 'a'.repeat(2001)]
  const threw = []
  for (const s of odd) { try { const r = calculate(s, ctx); if (r && !r.why && typeof r.answer !== 'string') threw.push([s, 'answer not text']) } catch (e) { threw.push([s, e.message]) } }
  for (let i = 0; i < 3000; i++) { const s = Array.from({ length: 1 + (i % 25) }, () => '0123456789 +-*/^()%!.,:x=abcdefghijklmnopqrstuvwyz$€£'[Math.floor(Math.random() * 52)]).join(''); try { calculate(s, ctx) } catch (e) { threw.push([s, e.message]) } }
  ok(!threw.length, 'odd and random input never throws, and an answer is always text', threw.slice(0, 5))
  const t0 = performance.now()
  let n = 0
  for (let k = 0; k < 10; k++) for (const x of CALCULATORS) for (const e of x.examples) { calculate(e, ctx); n++ }
  const per = (performance.now() - t0) / n
  ok(per < 5, 'quick enough to answer as you type: under 5 ms a line', `${per.toFixed(2)} ms`)
})

process.exit(done().fail ? 1 : 0)

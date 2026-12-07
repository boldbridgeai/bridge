// Maths: sums (expr.js), percentages, fractions, highest common factors and lowest common
// multiples, primes, ratios, rounding, scientific notation, roots, powers and logs, averages and
// spread, probability, significant figures, equations (one, two of them, or a quadratic),
// matrices, triangles, areas, volumes, circles, derivatives, number bases, subnets, aspect ratios,
// BMI and a random number.
import { tx, norm, shown, upTo, fixed, pct, roundTo, plainNumber, result, why, F, N, Need, plural, money, CURRENCY } from './num.js'
import { parse, evaluate, exact, uses, dividesByZero, derive, print, simplify, poly, gcd2, choose, perm, Unread } from './expr.js'

const nums = (s) => String(s).replace(/[,;]\s+|\s+and\s+|\s+/g, ' ').trim().split(' ').filter(Boolean).map((x) => plainNumber(x))
const listOf = (s) => { const l = String(s).split(/[\s,;]+/).filter(Boolean).map(plainNumber); return l.every((x) => x != null) ? l : null }
// A number as an exact fraction (BigInt [p, q]) when it's a sum of fractions.
const frac = ([p, q], locale) => (q === 1n ? p.toLocaleString(locale || 'en-US') : `${p}/${q}`)
const mixedText = ([p, q]) => { if (q === 1n) return String(p); const neg = p < 0n; const a = neg ? -p : p; const w = a / q; return w ? `${neg ? '-' : ''}${w} ${a % q}/${q}` : `${p}/${q}` }

// ---------- Sums ----------
// Money in a sum: its signs and codes taken out, and the one currency they share ($100 + 20%,
// ₹5,00,000 * 2, 1200 usd / 12; lakh and crore are rupees). { line, cur } (cur null: none, or
// 'mixed': two currencies, which a sum can't add without rates).
const SIGN = /(?:us\$|a\$|c\$|[$€£₹¥₩₪]|\brs\.?)\s*(?=[-+]?[\d.])/gi
const CODE_RE = new RegExp(`(?<=[\\d.]\\s*(?:k|lakhs?|lacs?|crores?|cr|million|thousand)?\\s*)\\b(${Object.keys(CURRENCY).filter((k) => /^[a-z]{3}$/.test(k)).join('|')})\\b`, 'gi')
const CODE_FIRST = new RegExp(`\\b(${Object.keys(CURRENCY).filter((k) => /^[a-z]{3}$/.test(k)).join('|')})\\s+(?=[\\d.])`, 'gi')
function moneyIn(line) {
  const curs = new Set()
  let s = String(line)
    .replace(SIGN, (m) => { curs.add(CURRENCY[m.trim().toLowerCase()]); return '' })
    .replace(CODE_FIRST, (m, c) => { curs.add(CURRENCY[c.toLowerCase()]); return '' })
    .replace(CODE_RE, (m, c) => { curs.add(CURRENCY[c.toLowerCase()]); return '' })
  if (/\b(?:lakhs?|lacs?|crores?|cr)\b/i.test(s)) { curs.add('INR'); s = s.replace(/\b(lacs?)\b/gi, 'lakh').replace(/\bcr\b/gi, 'crore') }
  // (Rupees as they're written, 5,00,000: the commas taken out.)
  if (curs.has('INR') || !/[(]/.test(s)) s = s.replace(/\b\d{1,2}(?:,\d{2})+,\d{3}(?:\.\d+)?\b/g, (m) => m.replace(/,/g, ''))
  return { line: s, cur: curs.size > 1 ? 'mixed' : [...curs][0] || null }
}
// Whether the trigonometry is in radians: an angle with π in it (sin(π/6)).
const TRIG = new Set(['sin', 'cos', 'tan'])
const INVERSE = new Set(['asin', 'acos', 'atan', 'arcsin', 'arccos', 'arctan'])
const kids = (n) => [n.a, n.b, ...(n.args || [])].filter(Boolean)
const hasPi = (n) => (n.t === 'num' && ['pi', 'π', 'tau'].includes(n.c)) || kids(n).some(hasPi)
const radians = (n) => (n.t === 'call' && TRIG.has(n.f) && n.args.some(hasPi)) || kids(n).some(radians)

export function sum(line, ctx) {
  const m = moneyIn(line)
  if (m.cur === 'mixed') return /\d/.test(line) ? why(tx('That adds two currencies: convert one first (100 eur in usd).')) : null
  let tree
  try { tree = parse(m.line) } catch (e) { if (e instanceof Unread) return null; throw e }
  const u = uses(tree)
  // A number alone isn't a sum ("2024" stays a search).
  const trivial = tree.t === 'num' && !tree.c || (tree.t === 'neg' && tree.a.t === 'num')
  const L = ctx.locale
  const angled = /sin|cos|tan/.test([...u.funcs].join())
  const rad = angled && radians(tree)
  if (dividesByZero(tree, {}, { rad })) return why(tx('Can\'t divide by nought.'))
  const v = evaluate(tree, {}, { rad })
  if (Number.isNaN(v)) return why(u.funcs.has('sqrt') || u.ops.has('^') ? tx('No real answer: it needs the square root (or an even root) of a number below nought.') : u.funcs.has('log') || u.funcs.has('ln') || u.funcs.has('log2') ? tx('No answer: a logarithm needs a number above nought.') : u.funcs.has('tan') ? tx('No answer: tan of 90° (and 270°…) has none.') : u.fact ? tx('Factorials are for whole numbers from nought up.') : tx('That has no answer as a number.'))
  if (!Number.isFinite(v)) return why(/log|ln/.test([...u.funcs].join()) ? tx('No answer: a logarithm needs a number above nought.') : tx('Too big to work out: over 1.8 × 10^308.'))
  // Money: in its currency, and rupees in lakh and crore too.
  if (m.cur) {
    const answer = money(v, m.cur, L, { whole: Math.abs(v - Math.round(v)) < 1e-9 })
    const words = m.cur === 'INR' && Math.abs(v) >= 1e5 ? money(v, 'INR', L, { words: true }) : null
    return result({ answer, value: v, unit: m.cur, line: `${String(line).trim().replace(/\s+/g, ' ')} = ${answer}`, rows: [words && [tx('In lakh and crore'), words]], copy: answer, more: { trivial } })
  }
  const q = exact(tree)
  const rows = []
  let answer = shown(v, L, 12)
  let copy = String(Number(v.toPrecision(12)))
  // A fraction alone (24/7, 1/2): the decimal first, then its lowest terms and mixed number.
  const fraction = tree.t === 'bin' && tree.op === '/' && [tree.a, tree.b].every((x) => x.t === 'num' && !x.c && Number.isInteger(x.v))
  if (q && fraction && q[1] !== 1n) {
    const [p, d] = q
    if (`${p}/${d}` !== `${tree.a.v}/${tree.b.v}`) rows.push([tx('In lowest terms'), frac(q, L)])
    if ((p < 0n ? -p : p) > d) rows.push([tx('As a mixed number'), mixedText(q)])
  } else if (q) {
    const [p, d] = q
    if (d === 1n) {
      // Exactly, however big: 2^64 = 18,446,744,073,709,551,616.
      answer = p.toLocaleString(L || 'en-US')
      copy = p.toString()
    } else if ((u.ops.has('/') || u.mixed) && d <= 1000000n && !u.decimals) {
      answer = `${frac(q, L)}`
      rows.push([tx('As a decimal'), shown(v, L, 12)])
      if ((p < 0n ? -p : p) > d) rows.push([tx('As a mixed number'), mixedText(q)])
      copy = `${p}/${d}`
    }
  }
  if (u.funcs.has('sqrt') && tree.t === 'call' && tree.f === 'sqrt') { const s = surd(evaluate(tree.args[0])); if (s) rows.push([tx('Simplified'), s]) }
  if (Math.abs(v) >= 1e6 && !q) rows.push([tx('Scientific'), sci(v, L)])
  // Degrees, unless π says radians: said beside the angles (sin(30°)), and on an angle worked out (asin 0.5 = 30°).
  if (angled) rows.push([tx('Angles in'), rad ? tx('radians') : tx('degrees')])
  if (!rad && tree.t === 'call' && INVERSE.has(tree.f)) answer = `${answer}°`
  return result({ answer, value: v, line: `${print(tree, undefined, { deg: angled && !rad })} = ${answer}`, rows, copy, more: { trivial } })
}
// √50 = 5√2
function surd(n) {
  if (!Number.isInteger(n) || n < 2 || n > 1e12) return null
  let out = 1, rest = n
  for (let k = 2; k * k <= rest; k++) while (rest % (k * k) === 0) { out *= k; rest /= k * k }
  return out > 1 && rest > 1 ? `${out}√${rest}` : null
}
// 1.23 × 10⁵
const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' }
export function sci(n, locale, digits = 6) {
  if (n === 0) return '0'
  const e = Math.floor(Math.log10(Math.abs(n)))
  let m = n / Math.pow(10, e)
  let ex = e
  if (Math.abs(Number(m.toPrecision(digits))) >= 10) { m /= 10; ex++ }
  return `${shown(Number(m.toPrecision(digits)), locale, digits)} × 10${String(ex).split('').map((c) => SUP[c]).join('')}`
}

// ---------- Percentages ----------
export function readPercent(line, ctx) {
  const s = norm(line).replace(/ percent\b| per cent\b| pct\b/g, '%')
  const L = ctx.locale
  const n = '([-+]?[$€£₹]?[\\d,]*\\.?\\d+(?:k|m)?)'
  const num = (x) => { const v = plainNumber(x.replace(/^[$€£₹+]/, '').replace(/k$/, '000')); return v }
  let m
  // 15% of 2400
  if ((m = new RegExp(`^(?:what is |what's )?${n}% of ${n}$`).exec(s))) {
    const p = num(m[1]), b = num(m[2])
    if (p == null || b == null) return null
    const v = (p * b) / 100
    return result({ answer: shown(v, L), value: v, line: `${upTo(p, 6, L)}% of ${shown(b, L)} = ${shown(v, L)}`, rows: [[tx('Remaining'), shown(b - v, L)], [tx('Added on'), shown(b + v, L)]], more: { id: 'percent' } })
  }
  // 20 is what % of 80; what % of 80 is 20; 20 of 80 as a %; 20/80 in %
  if ((m = new RegExp(`^${n} (?:is )?what % of ${n}$`).exec(s)) || (m = new RegExp(`^what % of ${n} is ${n}$`).exec(s)) || (m = new RegExp(`^${n} (?:of|out of|/) ${n} (?:as|in) (?:a )?%$`).exec(s))) {
    let [a, b] = [num(m[1]), num(m[2])]
    if (/^what % of/.test(s)) [a, b] = [b, a]
    if (a == null || b == null) return null
    if (b === 0) return why(tx('Can\'t take a percentage of nought.'))
    const v = (a / b) * 100
    return result({ answer: pct(v, L, 4), value: v, unit: '%', line: `${shown(a, L)} is ${pct(v, L, 4)} of ${shown(b, L)}`, more: { id: 'percent' } })
  }
  // 50 is 20% of what
  if ((m = new RegExp(`^${n} is ${n}% of what$`).exec(s)) || (m = new RegExp(`^${n}% of what is ${n}$`).exec(s))) {
    let [a, p] = [num(m[1]), num(m[2])]
    if (/^[^ ]+% of what/.test(s)) [a, p] = [p, a]
    if (!p) return why(tx('Nought percent of anything is nought.'))
    const v = (a * 100) / p
    return result({ answer: shown(v, L), value: v, line: `${shown(a, L)} is ${upTo(p, 6, L)}% of ${shown(v, L)}`, more: { id: 'percent' } })
  }
  // increase 80 by 15%; 80 increased by 15%; decrease…; 80 + 15% (expr.js does those)
  if ((m = new RegExp(`^(increase|decrease|raise|reduce|cut|add) ${n} by ${n}%$`).exec(s)) || (m = new RegExp(`^()${n} (increased|decreased|reduced|raised) by ${n}%$`).exec(s))) {
    const up = /increase|raise|add/.test(m[1] || m[3])
    const a = num(m[2]), p = num(m[m.length - 1])
    if (a == null || p == null) return null
    const v = a * (1 + (up ? p : -p) / 100)
    return result({ answer: shown(v, L), value: v, line: `${shown(a, L)} ${up ? '+' : '−'} ${upTo(p, 6, L)}% = ${shown(v, L)}`, rows: [[up ? tx('Amount added') : tx('Taken off'), shown(Math.abs(v - a), L)]], more: { id: 'percent' } })
  }
  // % change from 80 to 100; 80 to 100 %; percentage increase 80 100
  if ((m = new RegExp(`^(?:% |percentage |percent )?(?:change|increase|decrease|growth|difference)? ?(?:from )?${n} (?:to|->|→) ${n}(?: (?:in|as) )?%?$`).exec(s)) && /%|change|increase|decrease|growth/.test(s) && !/difference/.test(s)) {
    const a = num(m[1]), b = num(m[2])
    if (a == null || b == null) return null
    if (a === 0) return why(tx('A change from nought can\'t be a percentage.'))
    const v = ((b - a) / Math.abs(a)) * 100
    return result({ answer: `${v > 0 ? '+' : ''}${pct(v, L, 4)}`, value: v, unit: '%', line: `${shown(a, L)} to ${shown(b, L)} = ${v >= 0 ? 'up' : 'down'} ${pct(Math.abs(v), L, 4)}`, rows: [[tx('Difference'), shown(b - a, L)], [tx('As a multiple'), `${upTo(b / a, 4, L)}×`]], more: { id: 'percent' } })
  }
  // % difference between 80 and 100 (of their average)
  if ((m = new RegExp(`^(?:% |percentage |percent )difference (?:between |of )?${n} (?:and|,|to|vs) ${n}$`).exec(s))) {
    const a = num(m[1]), b = num(m[2])
    if (a == null || b == null) return null
    if (a + b === 0) return why(tx('Their average is nought, so there\'s no percentage difference.'))
    const v = (Math.abs(a - b) / ((a + b) / 2)) * 100
    return result({ answer: pct(v, L, 4), value: v, unit: '%', line: `% difference of ${shown(a, L)} and ${shown(b, L)} = ${pct(v, L, 4)}`, rows: [[tx('Of their average'), shown((a + b) / 2, L)]], more: { id: 'percent' } })
  }
  // percent error measured 9.8 actual 9.81
  if ((m = new RegExp(`^(?:% |percent |percentage )error (?:measured |observed |experimental )?${n},? (?:actual |true |accepted |expected |theoretical )?${n}$`).exec(s))) {
    const a = num(m[1]), b = num(m[2])
    if (a == null || b == null) return null
    if (b === 0) return why(tx('The true value can\'t be nought.'))
    const v = (Math.abs(a - b) / Math.abs(b)) * 100
    return result({ answer: pct(v, L, 4), value: v, unit: '%', line: `Error of ${shown(a, L)} against ${shown(b, L)} = ${pct(v, L, 4)}`, rows: [[tx('Off by'), shown(a - b, L)]], more: { id: 'percent' } })
  }
  return null
}

// ---------- Whole numbers ----------
const big = (s) => { const t = String(s).replace(/,/g, '').trim(); return /^-?\d+$/.test(t) ? BigInt(t) : null }
const bgcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a }
const modpow = (b, e, m) => { let r = 1n; b %= m; while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n } return r }
// Miller–Rabin, with the bases that make it certain below 3.3 × 10^24.
export function isPrime(n) {
  n = BigInt(n)
  if (n < 2n) return false
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n]) { if (n === p) return true; if (n % p === 0n) return false }
  let d = n - 1n, s = 0
  while (d % 2n === 0n) { d /= 2n; s++ }
  for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n, 41n]) {
    let x = modpow(a, d, n)
    if (x === 1n || x === n - 1n) continue
    let ok = false
    for (let r = 1; r < s; r++) { x = (x * x) % n; if (x === n - 1n) { ok = true; break } }
    if (!ok) return false
  }
  return true
}
// Pollard's rho, for what trial division leaves.
function rho(n) {
  if (n % 2n === 0n) return 2n
  for (let c = 1n; c < 50n; c++) {
    let x = 2n, y = 2n, d = 1n
    const f = (v) => (v * v + c) % n
    while (d === 1n) { x = f(x); y = f(f(y)); d = bgcd(x > y ? x - y : y - x, n) }
    if (d !== n) return d
  }
  return n
}
export function factorize(n) {
  n = BigInt(n)
  const out = new Map()
  const add = (p) => out.set(p, (out.get(p) || 0) + 1)
  for (const p of [2n, 3n, 5n]) while (n % p === 0n) { add(p); n /= p }
  for (let p = 7n; p * p <= n && p < 100000n; p += 2n) while (n % p === 0n) { add(p); n /= p }
  const split = (m) => { if (m === 1n) return; if (isPrime(m)) { add(m); return } const d = rho(m); split(d); split(m / d) }
  split(n)
  return [...out.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))
}
const powText = (list) => list.map(([p, k]) => (k > 1 ? `${p}${String(k).split('').map((c) => SUP[c]).join('')}` : String(p))).join(' × ')

// ---------- Statistics ----------
export function stats(list) {
  const n = list.length
  const sorted = [...list].sort((a, b) => a - b)
  const mean = list.reduce((s, x) => s + x, 0) / n
  const median = n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2
  const counts = new Map()
  for (const x of list) counts.set(x, (counts.get(x) || 0) + 1)
  const most = Math.max(...counts.values())
  const mode = most > 1 ? [...counts.entries()].filter(([, c]) => c === most).map(([x]) => x).sort((a, b) => a - b) : []
  const ss = list.reduce((s, x) => s + (x - mean) ** 2, 0)
  return { n, sum: list.reduce((s, x) => s + x, 0), mean, median, mode, min: sorted[0], max: sorted[n - 1], range: sorted[n - 1] - sorted[0], popVar: ss / n, sampleVar: n > 1 ? ss / (n - 1) : NaN, popSd: Math.sqrt(ss / n), sampleSd: n > 1 ? Math.sqrt(ss / (n - 1)) : NaN }
}

// ---------- Equations ----------
// The letters an equation uses as its unknowns (not e, not a function's name).
const unknowns = (s) => [...new Set((s.toLowerCase().replace(/\b(sqrt|cbrt|sin|cos|tan|asin|acos|atan|log|ln|exp|abs|pi|root)\b/g, ' ').match(/[a-z]/g) || []).filter((c) => c !== 'e'))]
// Solve one equation in one unknown: exactly when it's a polynomial up to the second power, else
// numerically (every real root found between -10^6 and 10^6).
export function solveOne(eq, x = null) {
  const sides = eq.split('=')
  if (sides.length !== 2) return null
  const vars = unknowns(eq)
  x = x || vars[0]
  if (!x || vars.length !== 1) return null
  let l, r
  try { l = parse(sides[0], { vars: [x] }); r = parse(sides[1], { vars: [x] }) } catch { return null }
  const f = { t: 'bin', op: '-', a: l, b: r }
  const p = poly(f)
  if (p && p.length <= 3) {
    const [c = 0, b = 0, a = 0] = p
    if (a === 0) {
      if (b === 0) return { x, kind: c === 0 ? 'always' : 'never', roots: [] }
      return { x, kind: 'linear', roots: [-c / b] }
    }
    return { x, kind: 'quadratic', ...quadratic(a, b, c) }
  }
  const g = (v) => { try { return evaluate(f, { [x]: v }) } catch { return NaN } }
  const roots = []
  const xs = []
  for (let k = -2000; k <= 2000; k++) xs.push(k / 2)
  for (const s of [1e3, 1e4, 1e5, 1e6]) for (let k = -20; k <= 20; k++) xs.push((k / 20) * s)
  xs.sort((a, b) => a - b)
  for (let i = 0; i < xs.length - 1; i++) {
    let a = xs[i], b = xs[i + 1], fa = g(a), fb = g(b)
    if (!Number.isFinite(fa) || !Number.isFinite(fb)) continue
    if (fa === 0) { roots.push(a); continue }
    if (fa * fb > 0) continue
    for (let k = 0; k < 200; k++) { const m = (a + b) / 2, fm = g(m); if (fa * fm <= 0) { b = m; fb = fm } else { a = m; fa = fm } }
    const root = (a + b) / 2
    // (A sign change at a jump, like 1/x at 0, isn't a root.)
    if (Math.abs(g(root)) < 1e-6 * Math.max(1, Math.abs(root))) roots.push(root)
  }
  const out = []
  for (const r of roots) if (!out.some((o) => Math.abs(o - r) < 1e-7 * Math.max(1, Math.abs(r)))) out.push(Number(r.toPrecision(12)))
  return { x, kind: 'numeric', roots: out }
}
export function quadratic(a, b, c) {
  const d = b * b - 4 * a * c
  if (d > 0) { const s = Math.sqrt(d); const r1 = (-b - s) / (2 * a), r2 = (-b + s) / (2 * a); return { disc: d, roots: [r1, r2].sort((p, q) => p - q) } }
  if (d === 0) return { disc: d, roots: [-b / (2 * a)] }
  return { disc: d, roots: [], complex: [-b / (2 * a), Math.sqrt(-d) / (2 * Math.abs(a))] }
}
// Linear equations in several unknowns, by Gaussian elimination: { vars, values } or { why }.
export function solveSystem(eqs) {
  const vars = [...new Set(eqs.flatMap(unknowns))].sort()
  if (!vars.length) return null
  if (eqs.length < vars.length) return { why: tx('{n} unknowns need {n} equations.'), n: vars.length }
  const rows = []
  for (const eq of eqs) {
    const sides = eq.split('=')
    if (sides.length !== 2) return null
    let f
    try { f = { t: 'bin', op: '-', a: parse(sides[0], { vars }), b: parse(sides[1], { vars }) } } catch { return null }
    const at = (env) => evaluate(f, env)
    const zero = Object.fromEntries(vars.map((v) => [v, 0]))
    const c = at(zero)
    const coef = vars.map((v) => at({ ...zero, [v]: 1 }) - c)
    // Linear: the same at another point.
    const probe = Object.fromEntries(vars.map((v, i) => [v, 1.7 + i * 0.37]))
    if (Math.abs(at(probe) - (c + coef.reduce((s, k, i) => s + k * probe[vars[i]], 0))) > 1e-6 * (1 + Math.abs(c))) return { why: tx('Only linear equations are solved together (no x², xy or sin x).') }
    rows.push([...coef, -c])
  }
  const n = vars.length
  const A = rows.map((r) => [...r])
  for (let col = 0, row = 0; col < n; col++) {
    let best = row
    for (let i = row; i < A.length; i++) if (Math.abs(A[i][col]) > Math.abs(A[best][col])) best = i
    if (Math.abs(A[best][col]) < 1e-12) return { why: tx('These equations don\'t pin down one answer: there are none, or endlessly many.') }
    ;[A[row], A[best]] = [A[best], A[row]]
    for (let i = 0; i < A.length; i++) if (i !== row) { const k = A[i][col] / A[row][col]; for (let j = col; j <= n; j++) A[i][j] -= k * A[row][j] }
    row++
  }
  for (let i = n; i < A.length; i++) if (Math.abs(A[i][n]) > 1e-9) return { why: tx('These equations contradict each other: there\'s no answer.') }
  return { vars, values: vars.map((_, i) => fuzz(A[i][n] / A[i][i])) }
}
const fuzz = (x) => (Math.abs(x - Math.round(x)) < 1e-9 ? Math.round(x) : Number(x.toPrecision(12)))

// ---------- Matrices ----------
// [[1,2],[3,4]] or 1 2; 3 4
export function readMatrix(s) {
  s = String(s).trim()
  let rows
  if (/^\[\s*\[/.test(s)) {
    const inner = s.replace(/^\[\s*/, '').replace(/\s*\]$/, '')
    rows = inner.split(/\]\s*,?\s*\[/).map((r) => r.replace(/[[\]]/g, ''))
  } else if (/[;\n]/.test(s)) rows = s.split(/\s*[;\n]\s*/)
  else return null
  const m = rows.map((r) => r.split(/[\s,]+/).filter(Boolean).map(plainNumber))
  if (!m.length || m.some((r) => r.length !== m[0].length || r.some((x) => x == null))) return null
  return m
}
export function det(m) {
  const n = m.length
  const A = m.map((r) => [...r])
  let d = 1
  for (let c = 0; c < n; c++) {
    let p = c
    for (let i = c + 1; i < n; i++) if (Math.abs(A[i][c]) > Math.abs(A[p][c])) p = i
    if (Math.abs(A[p][c]) < 1e-14) return 0
    if (p !== c) { [A[p], A[c]] = [A[c], A[p]]; d = -d }
    d *= A[c][c]
    for (let i = c + 1; i < n; i++) { const k = A[i][c] / A[c][c]; for (let j = c; j < n; j++) A[i][j] -= k * A[c][j] }
  }
  return fuzz(d)
}
export function inverse(m) {
  const n = m.length
  const A = m.map((r, i) => [...r, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))])
  for (let c = 0; c < n; c++) {
    let p = c
    for (let i = c + 1; i < n; i++) if (Math.abs(A[i][c]) > Math.abs(A[p][c])) p = i
    if (Math.abs(A[p][c]) < 1e-14) return null
    ;[A[p], A[c]] = [A[c], A[p]]
    const k = A[c][c]
    for (let j = 0; j < 2 * n; j++) A[c][j] /= k
    for (let i = 0; i < n; i++) if (i !== c) { const f = A[i][c]; for (let j = 0; j < 2 * n; j++) A[i][j] -= f * A[c][j] }
  }
  return A.map((r) => r.slice(n).map(fuzz))
}
export const multiply = (a, b) => a.map((r) => b[0].map((_, j) => fuzz(r.reduce((s, x, k) => s + x * b[k][j], 0))))
const mText = (m, L) => m.map((r) => r.map((x) => shown(x, L, 8)).join('  ')).join('\n')
const mCopy = (m) => `[${m.map((r) => `[${r.join(', ')}]`).join(', ')}]`

// ---------- Geometry ----------
const R = Math.PI / 180
export function triangle(g) {
  let { a, b, c, A, B, C } = g
  const sides = [a, b, c].filter((x) => x != null).length, angles = [A, B, C].filter((x) => x != null).length
  if (sides + angles < 3 || !sides) return { why: tx('Give three of its sides and angles, at least one of them a side.') }
  const fill3 = () => { if (A == null) A = 180 - B - C; else if (B == null) B = 180 - A - C; else if (C == null) C = 180 - A - B }
  if (angles >= 2) fill3()
  if (sides === 3) {
    if (a + b <= c || a + c <= b || b + c <= a) return { why: tx('Those sides can\'t make a triangle: any two must add up to more than the third.') }
    A = Math.acos((b * b + c * c - a * a) / (2 * b * c)) / R; B = Math.acos((a * a + c * c - b * b) / (2 * a * c)) / R; C = 180 - A - B
  } else if (sides === 2 && angles >= 1) {
    if (a != null && b != null && C != null) { c = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(C * R)) }
    else if (a != null && c != null && B != null) { b = Math.sqrt(a * a + c * c - 2 * a * c * Math.cos(B * R)) }
    else if (b != null && c != null && A != null) { a = Math.sqrt(b * b + c * c - 2 * b * c * Math.cos(A * R)) }
    else {
      // Two sides and an angle not between them: the sine rule (it can have two answers).
      const pairs = [['a', 'A'], ['b', 'B'], ['c', 'C']]
      const known = pairs.find(([s, an]) => g[s] != null && g[an] != null)
      if (!known) return { why: tx('Give an angle with the side across from it, or between the two sides.') }
      const k = g[known[0]] / Math.sin(g[known[1]] * R)
      const other = pairs.find(([s, an]) => s !== known[0] && g[s] != null)
      const sinX = g[other[0]] / k
      if (sinX > 1 + 1e-12) return { why: tx('No triangle has those sides and that angle.') }
      const X = Math.asin(Math.min(1, sinX)) / R
      const vals = { a, b, c, A, B, C }
      vals[other[1]] = X
      const third = pairs.find(([s]) => s !== known[0] && s !== other[0])
      vals[third[1]] = 180 - vals[known[1]] - X
      if (vals[third[1]] <= 0) return { why: tx('No triangle has those sides and that angle.') }
      vals[third[0]] = k * Math.sin(vals[third[1]] * R)
      ;({ a, b, c, A, B, C } = vals)
      const alt = 180 - X
      const ambiguous = alt + vals[known[1]] < 180 && Math.abs(alt - X) > 1e-9
      if (ambiguous) g.ambiguous = alt
    }
    if (A == null || B == null || C == null) { A = Math.acos((b * b + c * c - a * a) / (2 * b * c)) / R; B = Math.acos((a * a + c * c - b * b) / (2 * a * c)) / R; C = 180 - A - B }
  } else {
    // One side, two angles: the sine rule.
    if (A + B + C > 180 + 1e-9 || A <= 0 || B <= 0 || C <= 0) return { why: tx('The angles of a triangle add up to 180°.') }
    const [s, an] = a != null ? [a, A] : b != null ? [b, B] : [c, C]
    const k = s / Math.sin(an * R)
    a = k * Math.sin(A * R); b = k * Math.sin(B * R); c = k * Math.sin(C * R)
  }
  if ([A, B, C].some((x) => !(x > 0))) return { why: tx('The angles of a triangle add up to 180°.') }
  const s = (a + b + c) / 2
  const area = Math.sqrt(Math.max(0, s * (s - a) * (s - b) * (s - c)))
  return { a, b, c, A, B, C, area, perimeter: a + b + c, ambiguous: g.ambiguous }
}
const SHAPES = {
  circle: [['r', tx('Radius')], (v) => Math.PI * v.r ** 2],
  square: [['s', tx('Side length')], (v) => v.s ** 2],
  rectangle: [['l', tx('Length'), 'w', tx('Width')], (v) => v.l * v.w],
  triangle: [['b', tx('Base'), 'h', tx('Height')], (v) => (v.b * v.h) / 2],
  trapezoid: [['a', tx('Top side'), 'b', tx('Bottom side'), 'h', tx('Height')], (v) => ((v.a + v.b) * v.h) / 2],
  parallelogram: [['b', tx('Base'), 'h', tx('Height')], (v) => v.b * v.h],
  ellipse: [['a', tx('Half the long axis'), 'b', tx('Half the short axis')], (v) => Math.PI * v.a * v.b],
  sector: [['r', tx('Radius'), 'deg', tx('Angle (degrees)')], (v) => (Math.PI * v.r ** 2 * v.deg) / 360],
}
const SOLIDS = {
  cube: [['s', tx('Side length')], (v) => v.s ** 3, (v) => 6 * v.s ** 2],
  box: [['l', tx('Length'), 'w', tx('Width'), 'h', tx('Height')], (v) => v.l * v.w * v.h, (v) => 2 * (v.l * v.w + v.l * v.h + v.w * v.h)],
  sphere: [['r', tx('Radius')], (v) => (4 / 3) * Math.PI * v.r ** 3, (v) => 4 * Math.PI * v.r ** 2],
  cylinder: [['r', tx('Radius'), 'h', tx('Height')], (v) => Math.PI * v.r ** 2 * v.h, (v) => 2 * Math.PI * v.r * (v.r + v.h)],
  cone: [['r', tx('Radius'), 'h', tx('Height')], (v) => (Math.PI * v.r ** 2 * v.h) / 3, (v) => Math.PI * v.r * (v.r + Math.hypot(v.r, v.h))],
  pyramid: [['l', tx('Base length'), 'w', tx('Base width'), 'h', tx('Height')], (v) => (v.l * v.w * v.h) / 3, null],
}
SHAPES.rect = SHAPES.rectangle; SOLIDS.cuboid = SOLIDS.box; SOLIDS['rectangular prism'] = SOLIDS.box
const shapeVals = (keys, list) => Object.fromEntries(keys.filter((_, i) => i % 2 === 0).map((k, i) => [k, list[i]]))

// ---------- Number bases ----------
const BASES = { binary: 2, bin: 2, octal: 8, oct: 8, decimal: 10, dec: 10, hex: 16, hexadecimal: 16 }
export function toBase(n, b) { const neg = n < 0n; const s = (neg ? -n : n).toString(b); return (neg ? '-' : '') + (b === 16 ? s.toUpperCase() : s) }
const prefix = { 2: '0b', 8: '0o', 16: '0x', 10: '' }
function readInBase(s, from = null) {
  s = s.trim().replace(/_/g, '')
  let b = from, digits = s
  const m = /^(-)?0([xbo])([0-9a-f]+)$/i.exec(s)
  if (m && !from) { b = { x: 16, b: 2, o: 8 }[m[2].toLowerCase()]; digits = (m[1] || '') + m[3] }
  b = b || 10
  const neg = digits.startsWith('-')
  const body = neg ? digits.slice(1) : digits
  const valid = '0123456789abcdefghijklmnopqrstuvwxyz'.slice(0, b)
  if (!body || [...body.toLowerCase()].some((c) => !valid.includes(c))) return null
  let n = 0n
  for (const c of body.toLowerCase()) n = n * BigInt(b) + BigInt(valid.indexOf(c))
  return { n: neg ? -n : n, b }
}

// ---------- Subnets ----------
const ip4 = (s) => { const p = s.split('.').map(Number); return p.length === 4 && p.every((x, i) => Number.isInteger(x) && x >= 0 && x <= 255 && /^\d+$/.test(s.split('.')[i])) ? ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3] : null }
const ipText = (n) => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')
export function subnet(addr, bits) {
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0
  const net = (addr & mask) >>> 0, bcast = (net | (~mask >>> 0)) >>> 0
  const hosts = bits >= 31 ? (bits === 32 ? 1 : 2) : 2 ** (32 - bits) - 2
  return { net: ipText(net), bcast: ipText(bcast), mask: ipText(mask), wildcard: ipText(~mask >>> 0), first: ipText(bits >= 31 ? net : net + 1), last: ipText(bits >= 31 ? bcast : bcast - 1), hosts, bits }
}

// ---------- The calculators ----------
const sq = (s) => norm(s)
export const CALCS = [
  {
    id: 'percent', mode: 'percent', name: tx('Percentages'), about: tx('A percentage of a number, what percentage one is of another, and a number up or down by a percentage.'),
    covers: ['Percentage Calculator'],
    fields: [F.choice('ask', tx('Work out'), [['of', tx('X% of Y')], ['what', tx('X is what % of Y')], ['whole', tx('X is Y% of what')], ['up', tx('Y up by X%')], ['down', tx('Y down by X%')]]), F.num('x', tx('X'), 15), F.num('y', tx('Y'), 2400)],
    examples: ['15% of 2400', '20 is what % of 80', '80 + 15%'],
    read: (line) => null,
    solve(v, ctx) {
      const x = N(v.x, tx('X')), y = N(v.y, tx('Y'))
      const line = { of: `${x}% of ${y}`, what: `${x} is what % of ${y}`, whole: `${x} is ${y}% of what`, up: `increase ${y} by ${x}%`, down: `decrease ${y} by ${x}%` }[v.ask || 'of']
      return readPercent(line, ctx)
    },
  },
  {
    id: 'percent-change', mode: 'percent', name: tx('Percentage Change'), about: tx('How much a number went up or down, as a percentage.'),
    covers: ['Percentage Increase Calculator', 'Percentage Decrease Calculator'],
    fields: [F.num('from', tx('Old value'), 80), F.num('to', tx('New value'), 100)],
    examples: ['% change 80 to 100', 'increase 80 by 15%'],
    read: (line) => null,
    solve: (v, ctx) => readPercent(`% change ${N(v.from, tx('Old value'))} to ${N(v.to, tx('New value'))}`, ctx),
  },
  {
    id: 'percent-difference', mode: 'percent', name: tx('Percentage Difference'), about: tx('How far apart two numbers are, as a percentage of their average.'),
    covers: ['Percentage Difference Calculator'],
    fields: [F.num('a', tx('First value'), 80), F.num('b', tx('Second value'), 100)],
    examples: ['% difference 80 and 100'],
    read: (line) => null,
    solve: (v, ctx) => readPercent(`% difference ${N(v.a, tx('First value'))} and ${N(v.b, tx('Second value'))}`, ctx),
  },
  {
    id: 'percent-error', mode: 'percent', name: tx('Percent Error'), about: tx('How far a measured value is from the true one, as a percentage of the true one.'),
    covers: ['Percent Error Calculator'],
    fields: [F.num('measured', tx('Measured'), 9.8), F.num('actual', tx('True value'), 9.81)],
    examples: ['percent error 9.8 9.81'],
    read: (line) => null,
    solve: (v, ctx) => readPercent(`percent error ${N(v.measured, tx('Measured'))} ${N(v.actual, tx('True value'))}`, ctx),
  },
  {
    id: 'sum', mode: 'maths', name: tx('Calculator'), about: tx('Any sum: + − × ÷, powers, brackets, percentages, roots, logs and trigonometry (in degrees).'),
    covers: ['Calculator'],
    fields: [F.text('expr', tx('Calculation'), '(12 + 8) × 3^2', { mono: true })],
    examples: ['(12 + 8) × 3^2', '2^64', 'sqrt 50'],
    read: (line) => null,
    solve: (v, ctx) => sum(String(v.expr || ''), ctx) || why(tx('That isn\'t a sum it can read.')),
  },
  {
    id: 'power', mode: 'maths', name: tx('Powers and Roots'), about: tx('A number to a power, its square root, cube root or any root.'),
    covers: ['Exponent Calculator', 'Square Root Calculator', 'Cube Root Calculator'],
    fields: [F.num('x', tx('Number'), 2), F.choice('op', tx('Work out'), [['pow', tx('To the power of')], ['root', tx('The root')]]), F.num('n', tx('Power or root'), 10)],
    examples: ['2^10', 'sqrt 144', 'cbrt 27', 'root(32, 5)'],
    read: (line) => null,
    solve(v, ctx) {
      const x = N(v.x, tx('Number')), n = N(v.n, tx('Power or root'))
      return sum(v.op === 'root' ? (n === 2 ? `sqrt(${x})` : n === 3 ? `cbrt(${x})` : `root(${x}, ${n})`) : `(${x})^(${n})`, ctx)
    },
  },
  {
    id: 'log', mode: 'maths', name: tx('Logarithms'), about: tx('The logarithm of a number to any base: 10, e (ln), 2 or another.'),
    covers: ['Log Calculator'],
    fields: [F.num('x', tx('Number'), 1000), F.num('base', tx('Base'), 10)],
    examples: ['log 1000', 'ln 20', 'log base 2 of 1024'],
    read(line) {
      const m = /^log(?:arithm)?(?: base| to base| to the base)? ?([\d.]+|e) (?:of )?([\d.,]+)$/.exec(sq(line))
      return m ? { base: m[1] === 'e' ? Math.E : m[1], x: m[2] } : null
    },
    solve(v, ctx) {
      const x = N(v.x, tx('Number')), b = N(v.base, tx('Base'), { min: 0 })
      if (b === 1 || b <= 0) throw new Need(tx('A logarithm\'s base is above nought and not 1.'))
      if (x <= 0) return why(tx('No answer: a logarithm needs a number above nought.'))
      const r = Math.log(x) / Math.log(b)
      const name = b === Math.E ? 'ln' : `log${b === 10 ? '' : `_${shown(b, ctx.locale)}`}`
      return result({ answer: shown(fuzz(r), ctx.locale, 12), value: r, line: `${name}(${shown(x, ctx.locale)}) = ${shown(fuzz(r), ctx.locale, 12)}`, rows: [[tx('Checked'), `${shown(b === Math.E ? 'e' : b, ctx.locale)}^${shown(fuzz(r), ctx.locale, 8)} = ${shown(x, ctx.locale)}`]] })
    },
  },
  {
    id: 'fraction', mode: 'maths', name: tx('Fractions'), about: tx('Fractions added, taken away, multiplied and divided, the answer in its lowest terms.'),
    covers: ['Fraction Calculator'],
    fields: [F.text('a', tx('First fraction'), '1/2'), F.choice('op', tx('And'), [['+', '+'], ['-', '−'], ['*', '×'], ['/', '÷']]), F.text('b', tx('Second fraction'), '1/3')],
    examples: ['1/2 + 1/3', '2 3/4 × 1 1/2'],
    read: (line) => null,
    solve(v, ctx) {
      const a = String(v.a || '').trim(), b = String(v.b || '').trim()
      if (!a || !b) throw new Need(tx('Fill in both fractions.'))
      return sum(`(${a}) ${v.op || '+'} (${b})`, ctx) || why(tx('Write each as a fraction: 3/4, or 1 1/2.'))
    },
  },
  {
    id: 'simplify', mode: 'maths', name: tx('Simplify a Fraction'), about: tx('A fraction in its lowest terms.'),
    covers: ['Simplify Fractions Calculator'],
    fields: [F.num('p', tx('Top number'), 12), F.num('q', tx('Bottom number'), 18)],
    examples: ['simplify 12/18'],
    read(line) { const m = /^(?:simplify|reduce|lowest terms(?: of)?) (-?\d+)\s*\/\s*(-?\d+)$/.exec(sq(line)); return m ? { p: m[1], q: m[2] } : null },
    solve(v, { locale: L }) {
      const p = N(v.p, tx('Top number'), { whole: true }), q = N(v.q, tx('Bottom number'), { whole: true })
      if (q === 0) return why(tx('Can\'t divide by nought.'))
      const g = gcd2(p, q) * Math.sign(q)
      const answer = q / g === 1 ? String(p / g) : `${p / g}/${q / g}`
      return result({ answer, value: p / q, line: `${p}/${q} = ${answer}`, rows: [[tx('Divided by'), String(Math.abs(g))], [tx('As a decimal'), shown(p / q, L, 12)]] })
    },
  },
  {
    id: 'decimal-fraction', mode: 'maths', name: tx('Decimal to Fraction'), about: tx('A decimal as a fraction (0.375 is 3/8; 0.333… is 1/3).'),
    covers: ['Decimal to Fraction'],
    fields: [F.text('x', tx('Decimal number'), '0.375')],
    examples: ['0.375 as a fraction', '0.3333 to fraction'],
    read(line) { const m = /^(-?\d*\.\d+)(?:\.\.\.|…)? (?:as|to|in) (?:a )?fraction$/.exec(sq(line)) || /^(?:decimal to fraction|fraction of) (-?\d*\.\d+)(?:\.\.\.|…)?$/.exec(sq(line)); return m ? { x: m[1] + (/\.\.\.|…/.test(line) ? '…' : '') } : null },
    solve(v, { locale: L }) {
      const raw = String(v.x || '').trim()
      const repeating = /…|\.\.\.$/.test(raw)
      const x = N(raw.replace(/…|\.\.\./g, ''), tx('Decimal number'))
      const places = (raw.replace(/…|\.\.\./g, '').split('.')[1] || '').length
      let p, q
      // Exactly as written, unless it's a repeating one (or close to a small fraction once written to 4+ places).
      const near = bestFraction(x, repeating ? 1000 : 10000)
      if (repeating || (places >= 4 && Math.abs(near[0] / near[1] - x) < Math.pow(10, -places) && near[1] < 1000)) [p, q] = near
      else { q = 10 ** places; p = Math.round(x * q); const g = gcd2(p, q); p /= g; q /= g }
      const answer = q === 1 ? String(p) : `${p}/${q}`
      return result({ answer, value: p / q, line: `${raw} = ${answer}`, rows: [Math.abs(p) > q && q !== 1 && [tx('As a mixed number'), mixedText([BigInt(p), BigInt(q)])], repeating && [tx('Taken as'), tx('repeating')]] })
    },
  },
  {
    id: 'fraction-decimal', mode: 'maths', name: tx('Fraction to Decimal'), about: tx('A fraction as a decimal, with its repeating part shown.'),
    covers: ['Fraction to Decimal'],
    fields: [F.text('f', tx('Fraction'), '3/8')],
    examples: ['3/8 as a decimal', '1/7 to decimal'],
    read(line) { const m = /^(-?\d+(?: \d+)?\s*\/\s*\d+) (?:as|to|in) (?:a )?decimal$/.exec(sq(line)); return m ? { f: m[1] } : null },
    solve(v, ctx) {
      const s = String(v.f || '').trim()
      const m = /^(-?)(?:(\d+) )?(\d+)\s*\/\s*(\d+)$/.exec(s)
      if (!m) throw new Need(tx('Write it as a fraction: 3/8, or 1 1/2.'))
      const q = Number(m[4])
      if (!q) return why(tx('Can\'t divide by nought.'))
      const p = (Number(m[2] || 0) * q + Number(m[3])) * (m[1] ? -1 : 1)
      const rep = repeating(Math.abs(p), q)
      return result({ answer: shown(p / q, ctx.locale, 12), value: p / q, line: `${s} = ${shown(p / q, ctx.locale, 12)}`, rows: [rep && [tx('Repeating'), `${p < 0 ? '-' : ''}${rep}`]] })
    },
  },
  {
    id: 'gcf', mode: 'maths', name: tx('Highest Common Factor'), about: tx('The biggest number that divides them all (GCF, GCD, HCF).'),
    covers: ['GCF Calculator'],
    fields: [F.text('list', tx('The numbers'), '12, 18, 24')],
    examples: ['gcf 12 18 24', 'gcd(48, 180)'],
    read(line) { const m = /^(?:gcf|gcd|hcf|greatest common (?:factor|divisor)|highest common factor)(?: of)? (.+)$/.exec(sq(line)); return m && listOf(m[1]) ? { list: m[1] } : null },
    solve(v, { locale: L }) {
      const l = listOf(v.list || '')
      if (!l || l.length < 2 || l.some((x) => !Number.isInteger(x))) throw new Need(tx('Give two or more whole numbers.'))
      const g = l.reduce(gcd2)
      return result({ answer: shown(g, L), value: g, line: `GCF of ${l.join(', ')} = ${g}` })
    },
  },
  {
    id: 'lcm', mode: 'maths', name: tx('Lowest Common Multiple'), about: tx('The smallest number they all divide into (LCM).'),
    covers: ['LCM Calculator'],
    fields: [F.text('list', tx('The numbers'), '4, 6, 10')],
    examples: ['lcm 4 6 10'],
    read(line) { const m = /^(?:lcm|least common multiple|lowest common multiple)(?: of)? (.+)$/.exec(sq(line)); return m && listOf(m[1]) ? { list: m[1] } : null },
    solve(v, { locale: L }) {
      const l = listOf(v.list || '')
      if (!l || l.length < 2 || l.some((x) => !Number.isInteger(x) || x === 0)) throw new Need(tx('Give two or more whole numbers, none of them nought.'))
      const r = l.map((x) => BigInt(Math.abs(x))).reduce((a, b) => (a * b) / bgcd(a, b))
      return result({ answer: r.toLocaleString(L || 'en-US'), value: Number(r), line: `LCM of ${l.join(', ')} = ${r}`, copy: r.toString() })
    },
  },
  {
    id: 'prime', mode: 'maths', name: tx('Is It Prime?'), about: tx('Whether a whole number is prime, and if not, what divides it.'),
    covers: ['Prime Number Checker'],
    fields: [F.text('n', tx('Number'), '97')],
    examples: ['is 97 prime', 'is 1000003 prime'],
    read(line) { const m = /^(?:is )?([\d,]+) (?:a )?prime(?: number)?$/.exec(sq(line)) || /^prime(?: check| checker)? ([\d,]+)$/.exec(sq(line)); return m ? { n: m[1] } : null },
    solve(v, { locale: L }) {
      const n = big(v.n)
      if (n == null || n < 0n) throw new Need(tx('Give a whole number from nought up.'))
      if (n > 10n ** 30n) throw new Need(tx('Up to 30 digits.'))
      const yes = isPrime(n)
      const f = !yes && n > 1n ? factorize(n) : []
      return result({ answer: yes ? `Yes, ${n.toLocaleString(L || 'en-US')} is prime` : `No, ${n.toLocaleString(L || 'en-US')} isn't prime`, value: yes ? 1 : 0, line: `${n} is ${yes ? '' : 'not '}prime`,
        rows: [f.length && [tx('Smallest factor'), String(f[0][0])], f.length && [tx('Prime factors'), powText(f)], n < 2n && [tx('Note'), tx('0 and 1 aren\'t prime.')]], copy: yes ? 'Yes' : 'No' })
    },
  },
  {
    id: 'factors', mode: 'maths', name: tx('Prime Factors'), about: tx('A whole number as prime numbers multiplied together.'),
    covers: ['Prime Factorization Calculator'],
    fields: [F.text('n', tx('Number'), '360')],
    examples: ['prime factors of 360', 'factorize 9991'],
    read(line) { const m = /^(?:prime )?(?:factors|factorization|factorisation|factorize|factorise|factor)(?: of)? ([\d,]+)$/.exec(sq(line)); return m ? { n: m[1] } : null },
    solve(v) {
      const n = big(v.n)
      if (n == null || n < 2n) throw new Need(tx('Give a whole number from 2 up.'))
      if (n > 10n ** 30n) throw new Need(tx('Up to 30 digits.'))
      const f = factorize(n)
      const answer = powText(f)
      return result({ answer, value: Number(n), line: `${n} = ${answer}`, rows: [[tx('Factors'), String(f.reduce((s, [, k]) => s * (k + 1), 1)) + ' divisors']], copy: f.flatMap(([p, k]) => Array(k).fill(String(p))).join(' × ') })
    },
  },
  {
    id: 'ratio', mode: 'maths', name: tx('Ratios'), about: tx('A ratio in its simplest form, the missing number in two equal ratios, or an amount split in a ratio.'),
    covers: ['Ratio Calculator'],
    fields: [F.text('r', tx('Ratio'), '15:25'), F.text('more', tx('Equal to, or split'), '', { placeholder: tx('x:20, or split 1200') })],
    examples: ['simplify 15:25', '3:4 = x:20', 'split 1200 in 2:3'],
    read(line) {
      const s = sq(line)
      let m = /^(?:simplify |ratio )?(\d+(?:\.\d+)?(?:\s*:\s*\d+(?:\.\d+)?)+)$/.exec(s)
      if (m && /:/.test(s)) return { r: m[1], more: '' }
      m = /^([\dx.]+\s*:\s*[\dx.]+)\s*(?:=|::|is|as)\s*([\dx.]+\s*:\s*[\dx.]+)$/.exec(s)
      if (m) return { r: m[1], more: m[2] }
      m = /^(?:split|divide|share) ([\d,.]+k?) (?:in(?:to)?|by|in the ratio|as) ([\d.]+(?:\s*:\s*[\d.]+)+)$/.exec(s)
      if (m) return { r: m[2], more: `split ${m[1]}` }
      return null
    },
    solve(v, { locale: L }) {
      const r = String(v.r || '').replace(/\s/g, ''), more = String(v.more || '').trim().replace(/\s/g, '')
      if (/^split/.test(more)) {
        const total = N(more.slice(5), tx('Amount')), parts = r.split(':').map(Number)
        const t = parts.reduce((s, x) => s + x, 0)
        if (!t) throw new Need(tx('The ratio needs a part above nought.'))
        const each = parts.map((p) => (total * p) / t)
        return result({ answer: each.map((x) => shown(x, L)).join(' : '), value: each[0], line: `${shown(total, L)} split ${r} = ${each.map((x) => shown(x, L)).join(' : ')}` })
      }
      if (more) {
        const [a, b] = r.split(':'), [c, d] = more.split(':')
        const vals = [a, b, c, d]
        const xi = vals.findIndex((x) => x === 'x')
        if (xi < 0 || vals.filter((x) => x === 'x').length > 1) throw new Need(tx('Put one x where the missing number goes: 3:4 = x:20.'))
        const n = vals.map(Number)
        const x = [(n[1] * n[2]) / n[3], (n[0] * n[3]) / n[2], (n[0] * n[3]) / n[1], (n[1] * n[2]) / n[0]][xi]
        if (!Number.isFinite(x)) return why(tx('Can\'t divide by nought.'))
        return result({ answer: `x = ${shown(x, L)}`, value: x, line: `${r} = ${more.replace('x', shown(x, L))}` , copy: shown(x, 'en-US').replace(/,/g, '') })
      }
      const parts = r.split(':').map(Number)
      if (parts.length < 2 || parts.some((x) => !Number.isFinite(x))) throw new Need(tx('Write a ratio as 15:25.'))
      const scale = 10 ** Math.max(...parts.map((x) => (String(x).split('.')[1] || '').length))
      const ints = parts.map((x) => Math.round(x * scale))
      const g = ints.reduce(gcd2)
      const out = ints.map((x) => x / g)
      return result({ answer: out.join(':'), value: out[0] / out[1], line: `${r} = ${out.join(':')}`, rows: [[tx('As a decimal'), shown(parts[0] / parts[1], L)], [tx('As parts of the whole'), parts.map((x) => pct((x / parts.reduce((s, y) => s + y, 0)) * 100, L)).join(' : ')]] })
    },
  },
  {
    id: 'round', mode: 'maths', name: tx('Rounding'), about: tx('A number rounded to some places, significant figures, or the nearest 10, 100 or anything.'),
    covers: ['Rounding Calculator'],
    fields: [F.num('x', tx('Number'), 3.14159), F.choice('to', tx('Round to'), [['places', tx('Decimal places')], ['sig', tx('Significant figures')], ['nearest', tx('The nearest')]]), F.num('n', tx('How many, or the nearest what'), 2)],
    examples: ['round 3.14159 to 2 places', 'round 1234 to nearest 100', 'round 0.004567 to 2 sig figs'],
    read(line) {
      const s = sq(line)
      let m = /^round ([-\d.,e]+) to (\d+) (?:decimal )?(?:places?|dp|decimals?|digits)$/.exec(s)
      if (m) return { x: m[1], to: 'places', n: m[2] }
      m = /^round ([-\d.,e]+) to (\d+) (?:sig(?:nificant)? ?(?:figs?|figures?|digits?)|sf)$/.exec(s)
      if (m) return { x: m[1], to: 'sig', n: m[2] }
      m = /^round ([-\d.,e]+) to (?:the )?nearest ([\d.,]+|whole(?: number)?|ten|hundred|thousand|tenth|hundredth|thousandth)$/.exec(s)
      if (m) return { x: m[1], to: 'nearest', n: { whole: 1, 'whole number': 1, ten: 10, hundred: 100, thousand: 1000, tenth: 0.1, hundredth: 0.01, thousandth: 0.001 }[m[2]] ?? m[2] }
      m = /^round ([-\d.,e]+)$/.exec(s)
      if (m) return { x: m[1], to: 'nearest', n: 1 }
      return null
    },
    solve(v, { locale: L }) {
      const x = N(v.x, tx('Number')), n = N(v.n, tx('How many, or the nearest what'), { min: 0 })
      let r
      if (v.to === 'sig') { if (!Number.isInteger(n) || n < 1) throw new Need(tx('Significant figures: a whole number from 1.')); r = x === 0 ? 0 : roundTo(x, n - 1 - Math.floor(Math.log10(Math.abs(x)))) }
      else if (v.to === 'nearest') { if (n <= 0) throw new Need(tx('Round to the nearest number above nought.')); const k = roundTo(x / n, 0); r = Number((k * n).toPrecision(15)) }
      else { if (!Number.isInteger(n) || n > 15) throw new Need(tx('Decimal places: a whole number up to 15.')); r = roundTo(x, n) }
      const answer = v.to === 'places' ? fixed(r, n, L) : shown(r, L, 15)
      return result({ answer, value: r, line: `${shown(x, L, 15)} rounded = ${answer}`, rows: [[tx('How'), tx('Halves away from nought (2.5 to 3, −2.5 to −3).')]], copy: answer.replace(/,/g, '') })
    },
  },
  {
    id: 'scientific', mode: 'maths', name: tx('Scientific Notation'), about: tx('A number as a × 10ⁿ, in e notation and in engineering notation, and back.'),
    covers: ['Scientific Notation Converter'],
    fields: [F.text('x', tx('Number'), '123000')],
    examples: ['123000 in scientific notation', '6.02e23'],
    read(line) { const s = sq(line); const m = /^([-\d.,]+(?:e[+-]?\d+)?|[-\d.]+ ?(?:\*|x|×) ?10 ?\^ ?-?\d+) (?:in|to|as) (?:scientific|sci|standard|e|engineering)(?: notation| form)?$/.exec(s) || /^(?:scientific notation|sci notation)(?: of)? ([-\d.,]+(?:e[+-]?\d+)?)$/.exec(s) || /^(-?\d*\.?\d+e[+-]?\d+)$/.exec(s); return m ? { x: m[1] } : null },
    solve(v, { locale: L }) {
      const s = String(v.x || '').trim().replace(/\s/g, '')
      const m = /^(-?[\d.]+)(?:\*|x|×)10\^(-?\d+)$/i.exec(s)
      const x = m ? Number(m[1]) * Math.pow(10, Number(m[2])) : N(s, tx('Number'))
      if (x === 0) return result({ answer: '0', value: 0 })
      const e = Math.floor(Math.log10(Math.abs(x)))
      const e3 = Math.floor(e / 3) * 3
      return result({ answer: sci(x, L, 10), value: x, line: `${shown(x, L, 15)} = ${sci(x, L, 10)}`, rows: [[tx('E notation'), Number(x.toPrecision(10)).toExponential().replace('e+', 'e')], [tx('Engineering'), `${shown(x / Math.pow(10, e3), L, 10)} × 10${String(e3).split('').map((c) => SUP[c]).join('')}`], [tx('Written out'), new Intl.NumberFormat(L || 'en-US', { maximumFractionDigits: 20 }).format(x)]], copy: Number(x.toPrecision(10)).toExponential() })
    },
  },
  {
    id: 'stats', mode: 'maths', name: tx('Average and Spread'), about: tx('The mean, median and mode of a list, its range, standard deviation and variance.'),
    covers: ['Average Calculator', 'Mean, Median, Mode Calculator', 'Standard Deviation Calculator', 'Variance Calculator'],
    fields: [F.lines('list', tx('The numbers'), '4, 8, 15, 16, 23, 42', { placeholder: tx('Separated by commas, spaces or lines') })],
    examples: ['mean 4, 8, 15, 16, 23, 42', 'standard deviation 2 4 4 4 5 5 7 9'],
    read(line) { const m = /^(average|avg|mean|median|mode|stats|statistics|standard deviation|std dev|stdev|stddev|sd|variance|var)(?: of)?:? ([-\d.,\s]+)$/.exec(sq(line)); return m && listOf(m[2]) ? { list: m[2], ask: m[1] } : null },
    solve(v, { locale: L }) {
      const l = listOf(String(v.list || '').replace(/\n/g, ' '))
      if (!l || !l.length) throw new Need(tx('Give some numbers, separated by commas or spaces.'))
      const s = stats(l)
      const ask = v.ask || 'mean'
      const main = /median/.test(ask) ? ['Median', s.median] : /mode/.test(ask) ? ['Mode', s.mode] : /dev|sd/.test(ask) ? ['Standard deviation (sample)', s.sampleSd] : /var/.test(ask) ? ['Variance (sample)', s.sampleVar] : ['Mean', s.mean]
      const show = (x) => (Array.isArray(x) ? (x.length ? x.map((y) => shown(y, L)).join(', ') : tx('none (no number comes up more than once)')) : shown(x, L))
      const answer = show(main[1])
      return result({ answer, value: Array.isArray(main[1]) ? main[1][0] ?? NaN : main[1], line: `${main[0]} of ${l.length} numbers = ${answer}`,
        rows: [[tx('Mean'), shown(s.mean, L)], [tx('Median'), shown(s.median, L)], [tx('Most common'), show(s.mode)], [tx('Count'), shown(s.n, L)], [tx('Sum'), shown(s.sum, L)], [tx('Range of values'), `${shown(s.range, L)} (${shown(s.min, L)} to ${shown(s.max, L)})`],
          [tx('Standard deviation (sample)'), shown(s.sampleSd, L)], [tx('Standard deviation (population)'), shown(s.popSd, L)], [tx('Variance (sample)'), shown(s.sampleVar, L)], [tx('Variance (population)'), shown(s.popVar, L)]] })
    },
  },
  {
    id: 'probability', mode: 'maths', name: tx('Probability'), about: tx('Combinations and permutations, two events together, and so many successes in so many tries.'),
    covers: ['Probability Calculator'],
    fields: [F.choice('ask', tx('Work out'), [['events', tx('Two events, A and B')], ['choose', tx('Combinations (n choose k)')], ['perm', tx('Permutations')], ['binomial', tx('k successes in n tries')]]), F.num('a', tx('P(A), or n'), 0.5), F.num('b', tx('P(B), or k'), 0.4), F.num('p', tx('Chance each try (binomial)'), 0.5, { optional: true })],
    examples: ['10 choose 3', '10P3', 'probability 3 heads in 5 flips', 'P(A) 0.5 P(B) 0.4'],
    read(line) {
      const s = sq(line)
      let m = /^(\d+) ?(?:choose|c|ncr) ?(\d+)$/.exec(s) || /^(?:ncr|combinations?)\(? ?(\d+)[ ,]+(\d+)\)?$/.exec(s)
      if (m) return { ask: 'choose', a: m[1], b: m[2] }
      m = /^(\d+) ?(?:p|npr|permute) ?(\d+)$/.exec(s) || /^(?:npr|permutations?)\(? ?(\d+)[ ,]+(\d+)\)?$/.exec(s)
      if (m) return { ask: 'perm', a: m[1], b: m[2] }
      m = /^(?:probability (?:of )?)?(\d+) (?:heads|tails|sixes|successes|wins) (?:in|out of|from) (\d+) (flips|tosses|rolls|tries|trials)(?: at ([\d.]+%?))?$/.exec(s)
      if (m) return { ask: 'binomial', a: m[2], b: m[1], p: m[4] ? (/%$/.test(m[4]) ? parseFloat(m[4]) / 100 : m[4]) : m[3] === 'rolls' ? 1 / 6 : 0.5 }
      m = /^(?:probability )?p\(a\) ?=? ?([\d.]+%?),? p\(b\) ?=? ?([\d.]+%?)$/.exec(s)
      if (m) return { ask: 'events', a: /%/.test(m[1]) ? parseFloat(m[1]) / 100 : m[1], b: /%/.test(m[2]) ? parseFloat(m[2]) / 100 : m[2] }
      return null
    },
    solve(v, { locale: L }) {
      if (v.ask === 'choose' || v.ask === 'perm') {
        const n = N(v.a, tx('P(A), or n'), { min: 0, whole: true }), k = N(v.b, tx('P(B), or k'), { min: 0, whole: true })
        const r = v.ask === 'choose' ? choose(n, k) : perm(n, k)
        return result({ answer: shown(r, L, 15), value: r, line: `${n} ${v.ask === 'choose' ? 'choose' : 'P'} ${k} = ${shown(r, L, 15)}`, rows: [[tx('Order'), v.ask === 'choose' ? tx('doesn\'t matter') : tx('matters')]] })
      }
      if (v.ask === 'binomial') {
        const n = N(v.a, tx('P(A), or n'), { min: 0, whole: true }), k = N(v.b, tx('P(B), or k'), { min: 0, whole: true }), p = N(v.p, tx('Chance each try (binomial)'), { min: 0, max: 1 })
        if (k > n) return why(tx('More successes than tries.'))
        const exactly = choose(n, k) * p ** k * (1 - p) ** (n - k)
        let atLeast = 0
        for (let i = k; i <= n; i++) atLeast += choose(n, i) * p ** i * (1 - p) ** (n - i)
        return result({ answer: pct(exactly * 100, L, 4), value: exactly, line: `Exactly ${k} in ${n} at ${shown(p, L)} each = ${pct(exactly * 100, L, 4)}`, rows: [[tx('At least that many'), pct(atLeast * 100, L, 4)], [tx('At most that many'), pct((1 - atLeast + exactly) * 100, L, 4)]] })
      }
      const a = N(v.a, tx('P(A), or n'), { min: 0, max: 1 }), b = N(v.b, tx('P(B), or k'), { min: 0, max: 1 })
      return result({ answer: `${shown(a * b, L)} both`, value: a * b, line: `P(A and B) = ${shown(a * b, L)}`, rows: [[tx('Both (A and B)'), shown(a * b, L)], [tx('Either (A or B)'), shown(a + b - a * b, L)], [tx('Just one'), shown(a + b - 2 * a * b, L)], [tx('Neither'), shown((1 - a) * (1 - b), L)], [tx('Not A'), shown(1 - a, L)]], note: tx('Taken as independent of each other.') })
    },
  },
  {
    id: 'sig-figs', mode: 'maths', name: tx('Significant Figures'), about: tx('How many significant figures a number has, and which they are.'),
    covers: ['Sig Fig Calculator'],
    fields: [F.text('x', tx('Number, as written'), '0.004560')],
    examples: ['sig figs 0.004560', 'how many sig figs in 1200.0'],
    read(line) { const m = /^(?:how many )?(?:sig(?:nificant)? ?(?:figs?|figures?|digits?))(?: in| of)? ([-\d.,e]+)$/.exec(sq(line)); return m ? { x: m[1] } : null },
    solve(v) {
      const s = String(v.x || '').trim().replace(/,/g, '').replace(/^-/, '')
      if (!/^\d*\.?\d+(e[+-]?\d+)?$|^\d+\.$/i.test(s)) throw new Need(tx('Write the number as it was measured: 0.004560.'))
      const mant = s.split(/e/i)[0]
      let digits
      let note = null
      if (mant.includes('.')) digits = mant.replace('.', '').replace(/^0+/, '')
      else { digits = mant.replace(/^0+/, ''); const trail = digits.match(/0+$/); if (trail) { note = tx('Its zeros at the end may or may not count: write 1200. or 1.200e3 to say they do.'); digits = digits.replace(/0+$/, '') } }
      const n = digits.length || 1
      return result({ answer: plural(n, 'significant figure', 'significant figures'), value: n, line: `${v.x} has ${n} significant figure${n === 1 ? '' : 's'}`, rows: [[tx('They are'), digits || '0']], note })
    },
  },
  {
    id: 'quadratic', mode: 'maths', name: tx('Quadratic Equations'), about: tx('ax² + bx + c = 0 solved, with complex roots when there are no real ones.'),
    covers: ['Quadratic Equation Solver'],
    fields: [F.num('a', tx('a'), 1), F.num('b', tx('b'), -5), F.num('c', tx('c'), 6)],
    examples: ['x^2 - 5x + 6 = 0', 'quadratic 2 3 -2'],
    read(line) { const m = /^quadratic ([-\d.]+)[ ,]+([-\d.]+)[ ,]+([-\d.]+)$/.exec(sq(line)); return m ? { a: m[1], b: m[2], c: m[3] } : null },
    solve(v, { locale: L }) {
      const a = N(v.a, 'a'), b = N(v.b, 'b'), c = N(v.c, 'c')
      if (a === 0) throw new Need(tx('a can\'t be nought in a quadratic.'))
      const q = quadratic(a, b, c)
      const r = (x) => shown(fuzz(x), L, 10)
      const answer = q.roots.length === 2 ? `x = ${r(q.roots[0])} or ${r(q.roots[1])}` : q.roots.length ? `x = ${r(q.roots[0])}` : `x = ${r(q.complex[0])} ± ${r(q.complex[1])}i`
      return result({ answer, value: q.roots[0] ?? NaN, line: `${shown(a, L)}x² ${b < 0 ? '−' : '+'} ${shown(Math.abs(b), L)}x ${c < 0 ? '−' : '+'} ${shown(Math.abs(c), L)} = 0: ${answer}`, rows: [[tx('Discriminant'), shown(q.disc, L)], [tx('Roots'), q.roots.length === 2 ? tx('two real') : q.roots.length ? tx('one (repeated)') : tx('two complex')], [tx('Vertex'), `(${r(-b / (2 * a))}, ${r(c - (b * b) / (4 * a))})`]] })
    },
  },
  {
    id: 'equation', mode: 'maths', name: tx('Solve an Equation'), about: tx('An equation in one unknown solved: exactly when it\'s linear or quadratic, else every real root found.'),
    covers: ['Equation Solver'],
    fields: [F.text('eq', tx('Equation'), '2x + 3 = 11', { mono: true })],
    examples: ['2x + 3 = 11', 'solve x^3 - 2x = 5'],
    read(line) {
      const s = String(line).trim().replace(/^solve\s*(?:for \w\s*:?\s*)?/i, '')
      if (!/=/.test(s) || /[,;:]/.test(s) || (s.match(/=/g) || []).length !== 1) return null
      const vars = unknowns(s)
      return vars.length === 1 ? { eq: s } : null
    },
    solve(v, { locale: L }) {
      const eq = String(v.eq || '').trim()
      if (!eq.includes('=')) throw new Need(tx('Write it with an = sign: 2x + 3 = 11.'))
      const r = solveOne(eq)
      if (!r) return why(tx('That isn\'t an equation in one unknown it can read.'))
      const x = r.x
      if (r.kind === 'always') return result({ answer: tx('True for every value'), value: NaN, line: `${eq}: true for every ${x}` })
      if (r.kind === 'never') return why(tx('No value makes that true.'))
      if (r.complex) return result({ answer: `${x} = ${shown(r.complex[0], L)} ± ${shown(r.complex[1], L)}i`, value: NaN, line: `${eq}: no real roots`, rows: [[tx('Real roots'), tx('none')]] })
      if (!r.roots.length) return why(tx('No real root found between −1,000,000 and 1,000,000.'))
      const answer = r.roots.map((y) => `${x} = ${shown(fuzz(y), L, 10)}`).join(', ')
      return result({ answer, value: r.roots[0], line: `${eq}: ${answer}`, rows: [[tx('How'), r.kind === 'numeric' ? tx('found numerically, to 10 figures') : r.kind === 'linear' ? tx('linear: worked out exactly') : tx('quadratic formula')]], copy: r.roots.map((y) => String(fuzz(y))).join(', ') })
    },
  },
  {
    id: 'system', mode: 'maths', name: tx('Equations Together'), about: tx('Two, three or more linear equations solved together.'),
    covers: ['System of Equations Calculator'],
    fields: [F.lines('eqs', tx('Equations'), '2x + y = 5\nx - y = 1', { mono: true, placeholder: tx('One a line') })],
    examples: ['2x + y = 5, x - y = 1', 'x + y + z = 6, 2y + 5z = -4, 2x + 5y - z = 27'],
    read(line) {
      const parts = String(line).split(/\s*[,;\n]\s*|\s+and\s+/).filter(Boolean)
      if (parts.length < 2 || !parts.every((p) => (p.match(/=/g) || []).length === 1)) return null
      return { eqs: parts.join('\n') }
    },
    solve(v, { locale: L }) {
      const eqs = String(v.eqs || '').split(/\n|;|,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean)
      if (eqs.length < 2) throw new Need(tx('Give two or more equations, one a line.'))
      const r = solveSystem(eqs)
      if (!r) return why(tx('Those aren\'t equations it can read.'))
      if (r.why) return r
      const answer = r.vars.map((x, i) => `${x} = ${shown(r.values[i], L, 10)}`).join(', ')
      return result({ answer, value: r.values[0], line: `${eqs.join(', ')}: ${answer}`, copy: answer })
    },
  },
  {
    id: 'matrix', mode: 'maths', name: tx('Matrices'), about: tx('A matrix\'s determinant, inverse and transpose, and two multiplied or added.'),
    covers: ['Matrix Calculator', 'Determinant Calculator'],
    fields: [F.lines('a', tx('Matrix A'), '1 2\n3 4', { mono: true, placeholder: tx('A row a line: 1 2') }), F.choice('op', tx('Work out'), [['det', tx('Determinant of A')], ['inv', tx('Inverse of A')], ['t', tx('Transpose of A')], ['mul', tx('A × B')], ['add', tx('A + B')], ['sub', tx('A − B')]]), F.lines('b', tx('Matrix B'), '5 6\n7 8', { mono: true })],
    examples: ['det [[1,2],[3,4]]', 'inverse [[4,7],[2,6]]', '[[1,2],[3,4]] * [[5,6],[7,8]]'],
    read(line) {
      const s = sq(line)
      const M = '(\\[\\s*\\[.*?\\]\\s*\\])'
      let m = new RegExp(`^(det|determinant|inverse|inv|transpose)(?: of)? ${M}$`).exec(s)
      if (m) return { op: { det: 'det', determinant: 'det', inverse: 'inv', inv: 'inv', transpose: 't' }[m[1]], a: m[2], b: '' }
      m = new RegExp(`^${M}\\s*([*+-])\\s*${M}$`).exec(s)
      if (m) return { op: { '*': 'mul', '+': 'add', '-': 'sub' }[m[2]], a: m[1], b: m[3] }
      return null
    },
    solve(v, { locale: L }) {
      const a = readMatrix(String(v.a || '').includes('[') ? v.a : String(v.a || '').replace(/\n/g, ';'))
      if (!a) throw new Need(tx('Write matrix A a row a line: 1 2, then 3 4.'))
      const op = v.op || 'det'
      if (op === 'det' || op === 'inv') {
        if (a.length !== a[0].length) return why(tx('Only a square matrix has a determinant or an inverse.'))
        const d = det(a)
        if (op === 'det') return result({ answer: shown(d, L, 12), value: d, line: `det A = ${shown(d, L, 12)}`, rows: [[tx('Size'), `${a.length} × ${a.length}`]] })
        const inv = inverse(a)
        if (!inv) return why(tx('Its determinant is nought, so it has no inverse.'))
        return result({ answer: mText(inv, L), value: d, line: `A⁻¹ = ${mCopy(inv)}`, rows: [[tx('Determinant'), shown(d, L)]], copy: mCopy(inv) })
      }
      if (op === 't') { const t = a[0].map((_, j) => a.map((r) => r[j])); return result({ answer: mText(t, L), value: NaN, line: `Aᵀ = ${mCopy(t)}`, copy: mCopy(t) }) }
      const b = readMatrix(String(v.b || '').includes('[') ? v.b : String(v.b || '').replace(/\n/g, ';'))
      if (!b) throw new Need(tx('Write matrix B a row a line.'))
      if (op === 'mul') {
        if (a[0].length !== b.length) return why(tx('A × B needs A\'s columns to match B\'s rows ({c} and {r}).'), { c: a[0].length, r: b.length })
        const r = multiply(a, b)
        return result({ answer: mText(r, L), value: NaN, line: `A × B = ${mCopy(r)}`, copy: mCopy(r) })
      }
      if (a.length !== b.length || a[0].length !== b[0].length) return why(tx('They need to be the same size to add or take away.'))
      const r = a.map((row, i) => row.map((x, j) => fuzz(op === 'add' ? x + b[i][j] : x - b[i][j])))
      return result({ answer: mText(r, L), value: NaN, line: `A ${op === 'add' ? '+' : '−'} B = ${mCopy(r)}`, copy: mCopy(r) })
    },
  },
  {
    id: 'triangle', mode: 'maths', name: tx('Triangles'), about: tx('A triangle\'s missing sides and angles, its area and perimeter, from any three (a side among them).'),
    covers: ['Triangle Calculator'],
    fields: [F.num('a', tx('Side a'), 3, { optional: true }), F.num('b', tx('Side b'), 4, { optional: true }), F.num('c', tx('Side c'), 5, { optional: true }), F.num('A', tx('Angle A (°)'), '', { optional: true }), F.num('B', tx('Angle B (°)'), '', { optional: true }), F.num('C', tx('Angle C (°)'), '', { optional: true })],
    examples: ['triangle 3 4 5', 'triangle a=7 b=9 C=40'],
    read(line) {
      const s = String(line).trim()
      if (!/^triangle\b/i.test(s)) return null
      const named = [...s.matchAll(/\b([abcABC])\s*=\s*([\d.]+)/g)]
      if (named.length) return Object.fromEntries(named.map((m) => [m[1], m[2]]))
      const l = nums(s.replace(/^triangle\s*(?:sides?)?/i, ''))
      return l.length === 3 && l.every((x) => x != null) ? { a: l[0], b: l[1], c: l[2] } : null
    },
    solve(v, { locale: L }) {
      const g = {}
      for (const k of ['a', 'b', 'c', 'A', 'B', 'C']) { const x = N(v[k], k, { min: 0, optional: true }); g[k] = x == null || x === 0 ? null : x }
      const t = triangle(g)
      if (t.why) return t
      const a = (x) => `${upTo(x, 4, L)}°`
      const kind = [t.A, t.B, t.C].some((x) => Math.abs(x - 90) < 1e-9) ? tx('right-angled') : [t.A, t.B, t.C].some((x) => x > 90) ? tx('obtuse') : tx('acute')
      return result({ answer: `Area ${shown(t.area, L, 8)}`, value: t.area, line: `Triangle ${shown(t.a, L, 6)}, ${shown(t.b, L, 6)}, ${shown(t.c, L, 6)}: angles ${a(t.A)}, ${a(t.B)}, ${a(t.C)}`,
        rows: [[tx('Sides'), [t.a, t.b, t.c].map((x) => shown(x, L, 8)).join(', ')], [tx('Angles'), [t.A, t.B, t.C].map(a).join(', ')], [tx('Perimeter'), shown(t.perimeter, L, 8)], [tx('Kind'), kind], t.ambiguous && [tx('Or'), `another triangle has the angle ${a(t.ambiguous)}`]] })
    },
  },
  {
    id: 'pythagoras', mode: 'maths', name: tx('Pythagoras'), about: tx('A right-angled triangle\'s third side from the other two.'),
    covers: ['Pythagorean Theorem Calculator'],
    fields: [F.num('a', tx('Side a'), 3, { optional: true }), F.num('b', tx('Side b'), 4, { optional: true }), F.num('c', tx('Hypotenuse c'), '', { optional: true })],
    examples: ['hypotenuse 3 4', 'pythagoras a 5 c 13'],
    read(line) {
      const s = sq(line)
      let m = /^hypotenuse(?: of)? ([\d.]+)[ ,and]+([\d.]+)$/.exec(s)
      if (m) return { a: m[1], b: m[2], c: '' }
      m = /^pythagoras?(?: theorem)?((?: [abc][ =]*[\d.]+){2})$/.exec(s)
      if (m) return Object.fromEntries(['a', 'b', 'c'].map((k) => [k, (new RegExp(`${k}[ =]*([\\d.]+)`).exec(m[1]) || [])[1] || '']))
      return null
    },
    solve(v, { locale: L }) {
      const a = N(v.a, 'a', { min: 0, optional: true }), b = N(v.b, 'b', { min: 0, optional: true }), c = N(v.c, 'c', { min: 0, optional: true })
      const have = [a, b, c].filter((x) => x != null && x > 0).length
      if (have !== 2) throw new Need(tx('Give two of the three sides.'))
      if (c == null || !c) { const h = Math.hypot(a, b); return result({ answer: `c = ${shown(h, L, 10)}`, value: h, line: `√(${shown(a, L)}² + ${shown(b, L)}²) = ${shown(h, L, 10)}` }) }
      const leg = a ? b : a
      const known = a || b
      if (known >= c) return why(tx('The hypotenuse is the longest side.'))
      const x = Math.sqrt(c * c - known * known)
      return result({ answer: `${a ? 'b' : 'a'} = ${shown(x, L, 10)}`, value: x, line: `√(${shown(c, L)}² − ${shown(known, L)}²) = ${shown(x, L, 10)}`, more: { leg } })
    },
  },
  {
    id: 'area', mode: 'maths', name: tx('Area'), about: tx('The area of a circle, square, rectangle, triangle, trapezoid, parallelogram, ellipse or sector.'),
    covers: ['Area Calculator'],
    fields: [F.choice('shape', tx('Shape'), Object.keys(SHAPES).filter((k) => k !== 'rect').map((k) => [k, k[0].toUpperCase() + k.slice(1)])), F.text('dims', tx('Sizes, in the order asked'), '5', { placeholder: tx('Circle: radius. Rectangle: length width.') })],
    examples: ['area circle r 5', 'area rectangle 4 x 5', 'area trapezoid 3 5 4'],
    read(line) { const m = /^area(?: of)?(?: an?)? (circle|square|rectangle|rect|triangle|trapezoid|parallelogram|ellipse|sector)\s*(?:r|radius|side|with)?\s*=?\s*(.+)$/.exec(sq(line)); return m ? { shape: m[1], dims: m[2] } : null },
    solve(v, { locale: L }) {
      const sh = SHAPES[v.shape] || SHAPES.circle
      const keys = sh[0]
      const l = nums(String(v.dims || '').replace(/\b[a-z]+\s*=?/gi, ' ').replace(/\s*[x×*]\s*/g, ' '))
      const need = keys.length / 2
      if (l.length < need || l.slice(0, need).some((x) => x == null || x < 0)) throw new Need(tx('{shape} needs {what}.'), { shape: v.shape, what: keys.filter((_, i) => i % 2).join(', ').toLowerCase() })
      const a = sh[1](shapeVals(keys, l))
      return result({ answer: shown(a, L, 10), value: a, line: `Area of the ${v.shape} = ${shown(a, L, 10)}`, rows: keys.filter((_, i) => i % 2).map((k, i) => [k, shown(l[i], L)]), note: tx('In the square of the unit you gave the sizes in.') })
    },
  },
  {
    id: 'volume', mode: 'maths', name: tx('Volume'), about: tx('The volume and surface of a cube, box, sphere, cylinder, cone or pyramid.'),
    covers: ['Volume Calculator'],
    fields: [F.choice('shape', tx('Shape'), Object.keys(SOLIDS).filter((k) => !['cuboid', 'rectangular prism'].includes(k)).map((k) => [k, k[0].toUpperCase() + k.slice(1)])), F.text('dims', tx('Sizes, in the order asked'), '3', { placeholder: tx('Sphere: radius. Cylinder: radius height.') })],
    examples: ['volume sphere r 3', 'volume cylinder 2 10', 'volume box 2 3 4'],
    read(line) { const m = /^volume(?: of)?(?: an?)? (cube|box|cuboid|rectangular prism|sphere|cylinder|cone|pyramid)\s*(?:r|radius|side|with)?\s*=?\s*(.+)$/.exec(sq(line)); return m ? { shape: m[1], dims: m[2] } : null },
    solve(v, { locale: L }) {
      const sh = SOLIDS[v.shape] || SOLIDS.cube
      const keys = sh[0]
      const l = nums(String(v.dims || '').replace(/\b[a-z]+\s*=?/gi, ' ').replace(/\s*[x×*]\s*/g, ' '))
      const need = keys.length / 2
      if (l.length < need || l.slice(0, need).some((x) => x == null || x < 0)) throw new Need(tx('{shape} needs {what}.'), { shape: v.shape, what: keys.filter((_, i) => i % 2).join(', ').toLowerCase() })
      const vals = shapeVals(keys, l)
      const vol = sh[1](vals)
      return result({ answer: shown(vol, L, 10), value: vol, line: `Volume of the ${v.shape} = ${shown(vol, L, 10)}`, rows: [sh[2] && [tx('Surface area'), shown(sh[2](vals), L, 10)]], note: tx('In the cube of the unit you gave the sizes in.') })
    },
  },
  {
    id: 'circle', mode: 'maths', name: tx('Circles'), about: tx('A circle\'s radius, diameter, circumference and area, from any one of them.'),
    covers: ['Circle Calculator'],
    fields: [F.choice('from', tx('I know its'), [['r', tx('Radius')], ['d', tx('Diameter')], ['c', tx('Circumference')], ['a', tx('Area')]]), F.num('x', tx('Which is'), 5)],
    examples: ['circle r 5', 'circle area 50', 'circumference 31.4'],
    read(line) {
      const s = sq(line)
      const m = /^(?:circle )?(r|radius|d|diameter|c|circumference|a|area)(?: of a circle)? ?=? ?([\d.]+)$/.exec(s)
      return m && (/^circle/.test(s) || /^(circumference|diameter|radius)/.test(s)) ? { from: m[1][0], x: m[2] } : null
    },
    solve(v, { locale: L }) {
      const x = N(v.x, tx('Which is'), { min: 0 })
      const r = { r: x, d: x / 2, c: x / (2 * Math.PI), a: Math.sqrt(x / Math.PI) }[v.from || 'r']
      const S = (n) => shown(n, L, 8)
      return result({ answer: `Area ${S(Math.PI * r * r)}`, value: Math.PI * r * r, line: `Circle of radius ${S(r)}: area ${S(Math.PI * r * r)}, circumference ${S(2 * Math.PI * r)}`, rows: [[tx('Radius'), S(r)], [tx('Diameter'), S(2 * r)], [tx('Circumference'), S(2 * Math.PI * r)], [tx('Area'), S(Math.PI * r * r)]] })
    },
  },
  {
    id: 'derivative', mode: 'maths', name: tx('Derivatives'), about: tx('The derivative of an expression in x, and its value at a point.'),
    covers: ['Derivative Calculator'],
    fields: [F.text('f', tx('f(x)'), 'x^3 + 2x', { mono: true }), F.num('at', tx('At x ='), '', { optional: true })],
    examples: ['derivative of x^3 + 2x', 'd/dx sin(x)^2', 'derivative of x^2 at 3'],
    read(line) { const m = /^(?:derivative|differentiate|d\/dx|diff)(?: of)? (.+?)(?: (?:at|where) x ?= ?([-\d.]+)| at ([-\d.]+))?$/i.exec(String(line).trim()); return m ? { f: m[1], at: m[2] ?? m[3] ?? '' } : null },
    solve(v, { locale: L }) {
      let tree
      try { tree = parse(String(v.f || ''), { vars: ['x'] }) } catch { return why(tx('That isn\'t an expression in x it can read.')) }
      let d
      try { d = simplify(derive(tree, 'x')) } catch { return why(tx('Its derivative isn\'t one it can work out.')) }
      const text = print(d)
      const at = N(v.at, tx('At x ='), { optional: true })
      const val = at != null ? evaluate(d, { x: at }, { rad: true }) : null
      return result({ answer: `f′(x) = ${text}`, value: val ?? NaN, line: `d/dx ${print(tree)} = ${text}`, rows: [at != null && [`f′(${shown(at, L)})`, shown(val, L, 10)], /sin|cos|tan/.test(text + print(tree)) && [tx('Angles in'), tx('radians')]], copy: text })
    },
  },
  {
    id: 'base', mode: 'maths', name: tx('Number Bases'), about: tx('A whole number in binary, octal, decimal and hexadecimal, or any base from 2 to 36.'),
    covers: ['Number Base Converter'],
    fields: [F.text('x', tx('Number'), '255', { mono: true }), F.choice('from', tx('Written in'), [['10', tx('Decimal')], ['2', tx('Binary')], ['8', tx('Octal')], ['16', tx('Hex')]]), F.num('to', tx('To base'), 16)],
    examples: ['255 in hex', '0b1010 in decimal', '0xff to binary', '777 octal in decimal'],
    read(line) {
      const s = sq(line)
      const m = /^(-?(?:0[xbo])?[0-9a-z_]+)(?: (binary|bin|octal|oct|decimal|dec|hex|hexadecimal|base (\d+)))? (?:in|to|as) (binary|bin|octal|oct|decimal|dec|hex|hexadecimal|base (\d+))$/.exec(s)
      if (!m) return null
      const from = m[3] ? +m[3] : m[2] ? BASES[m[2]] : /^-?0[xbo]/.test(m[1]) ? '' : 10
      const to = m[5] ? +m[5] : BASES[m[4]]
      if (!/^-?0[xbo]/.test(m[1]) && !m[2] && /[a-z]/.test(m[1])) return null
      return { x: m[1], from, to }
    },
    solve(v) {
      const to = N(v.to, tx('To base'), { min: 2, max: 36, whole: true })
      const from = v.from ? Number(v.from) : null
      const r = readInBase(String(v.x || ''), from)
      if (!r) return why(tx('{x} isn\'t a whole number in base {b}.'), { x: v.x, b: from || 10 })
      const out = toBase(r.n, to)
      const answer = `${r.n < 0n ? '-' : ''}${prefix[to] ?? ''}${out.replace(/^-/, '')}`
      return result({ answer, value: Number(r.n), line: `${v.x} = ${answer}${to !== 10 && !prefix[to] ? ` (base ${to})` : ''}`, rows: [[tx('Binary'), toBase(r.n, 2)], [tx('Octal'), toBase(r.n, 8)], [tx('Decimal'), r.n.toString()], [tx('Hex'), toBase(r.n, 16)]], copy: out })
    },
  },
  {
    id: 'subnet', mode: 'maths', name: tx('Subnets'), about: tx('An IPv4 network\'s address, mask, broadcast and usable hosts, from an address and its prefix.'),
    covers: ['Subnet Calculator'],
    fields: [F.text('ip', tx('Address'), '192.168.1.10', { mono: true }), F.text('prefix', tx('Prefix (/24) or mask'), '24', { mono: true })],
    examples: ['192.168.1.10/24', 'subnet 10.0.0.0 255.255.0.0'],
    read(line) {
      const s = sq(line).replace(/^(?:subnet|cidr|network)(?: of)?\s*/, '')
      const m = /^(\d{1,3}(?:\.\d{1,3}){3})\s*(?:\/\s*(\d{1,2})|\s+(\d{1,3}(?:\.\d{1,3}){3}))$/.exec(s)
      return m ? { ip: m[1], prefix: m[2] || m[3] } : null
    },
    solve(v, { locale: L }) {
      const addr = ip4(String(v.ip || '').trim())
      if (addr == null) throw new Need(tx('Give an IPv4 address: 192.168.1.10.'))
      const p = String(v.prefix || '').trim().replace(/^\//, '')
      let bits
      if (/^\d{1,2}$/.test(p)) bits = +p
      else {
        const mask = ip4(p)
        if (mask == null) throw new Need(tx('Give the prefix (24) or the mask (255.255.255.0).'))
        bits = mask.toString(2).padStart(32, '0').indexOf('0')
        if (bits < 0) bits = 32
        if (!/^1*0*$/.test(mask.toString(2).padStart(32, '0'))) return why(tx('That mask isn\'t one: its ones need to come first.'))
      }
      if (bits > 32) throw new Need(tx('A prefix goes from 0 to 32.'))
      const r = subnet(addr, bits)
      return result({ answer: `${r.net}/${bits}`, value: r.hosts, line: `${v.ip}/${bits}: network ${r.net}, ${shown(r.hosts, L)} usable hosts`, rows: [[tx('Network'), r.net], [tx('Mask'), r.mask], [tx('Broadcast'), r.bcast], [tx('Usable hosts'), shown(r.hosts, L)], [tx('First host'), r.first], [tx('Last host'), r.last], [tx('Wildcard'), r.wildcard]] })
    },
  },
  {
    id: 'aspect', mode: 'units', name: tx('Aspect Ratio'), about: tx('A width and height as a ratio, or the height for a width at a ratio.'),
    covers: ['Aspect Ratio Calculator'],
    fields: [F.num('w', tx('Width'), 1920), F.num('h', tx('Height'), 1080, { optional: true }), F.text('ratio', tx('Or a ratio, for a size at it'), '', { placeholder: '16:9' })],
    examples: ['1920x1080 ratio', '16:9 at 1280 wide', '4:3 at 600 high'],
    read(line) {
      const s = sq(line)
      let m = /^(?:aspect ratio(?: of)? )?(\d+)\s*[x×*]\s*(\d+)(?: (?:aspect )?ratio)?$/.exec(s)
      if (m && /ratio/.test(s)) return { w: m[1], h: m[2], ratio: '' }
      m = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?) (?:at|for|with) (\d+)(?:px)? ?(wide|width|w|high|height|h|tall)$/.exec(s)
      if (m) return /^(wide|width|w)$/.test(m[4]) ? { ratio: `${m[1]}:${m[2]}`, w: m[3], h: '' } : { ratio: `${m[1]}:${m[2]}`, w: '', h: m[3] }
      return null
    },
    solve(v, { locale: L }) {
      const ratio = String(v.ratio || '').trim()
      if (ratio) {
        const [a, b] = ratio.split(':').map(Number)
        if (!(a > 0 && b > 0)) throw new Need(tx('Write the ratio as 16:9.'))
        const w = N(v.w, tx('Width'), { optional: true }), h = N(v.h, tx('Height'), { optional: true })
        // (Pixels, so no thousands separator: 1280 × 720.)
        const px = (n) => String(roundTo(n, 2))
        if (w) { const x = (w * b) / a; return result({ answer: `${px(w)} × ${px(x)}`, value: x, line: `${ratio} at ${px(w)} wide = ${px(w)} × ${px(x)}` }) }
        if (h) { const x = (h * a) / b; return result({ answer: `${px(x)} × ${px(h)}`, value: x, line: `${ratio} at ${px(h)} high = ${px(x)} × ${px(h)}` }) }
        throw new Need(tx('Give the width or the height.'))
      }
      const w = N(v.w, tx('Width'), { min: 1, whole: true }), h = N(v.h, tx('Height'), { min: 1, whole: true })
      const g = gcd2(w, h)
      const answer = `${w / g}:${h / g}`
      return result({ answer, value: w / h, line: `${w} × ${h} = ${answer}`, rows: [[tx('As a decimal'), `${upTo(w / h, 4, L)}:1`], [tx('Pixels'), shown(w * h, L)]] })
    },
  },
  {
    id: 'bmi', mode: 'units', name: tx('BMI'), about: tx('Body mass index from weight and height, with the WHO\'s ranges for adults.'),
    covers: ['BMI Calculator'],
    fields: [F.text('weight', tx('Weight'), '70 kg'), F.text('height', tx('Height'), '175 cm')],
    examples: ['bmi 70 kg 175 cm', 'bmi 160 lb 5\'9"'],
    read(line) {
      const s = String(line).trim()
      const m = /^bmi\s+([\d.]+\s*(?:kg|kgs|kilos?|lbs?|pounds?|st|stone))\s*,?\s*(.+)$/i.exec(s)
      return m ? { weight: m[1], height: m[2] } : null
    },
    solve(v, { locale: L }) {
      const w = /^([\d.]+)\s*(kg|kgs|kilos?|lbs?|pounds?|st|stone)?$/i.exec(String(v.weight || '').trim())
      if (!w) throw new Need(tx('Give the weight with its unit: 70 kg or 154 lb.'))
      const kg = Number(w[1]) * (/^lb|^pound/i.test(w[2] || '') ? 0.45359237 : /^st/i.test(w[2] || '') ? 6.35029318 : 1)
      const hs = String(v.height || '').trim().toLowerCase().replace(/[″”]/g, '"').replace(/[′’]/g, "'")
      let m = /^([\d.]+)\s*(cm|m)?$/.exec(hs)
      let metres
      if (m) metres = Number(m[1]) / (m[2] === 'm' || (!m[2] && Number(m[1]) < 3) ? 1 : 100)
      else if ((m = /^(\d+)\s*(?:'|ft|feet|foot)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in|inches)?)?$/.exec(hs))) metres = (Number(m[1]) * 12 + Number(m[2] || 0)) * 0.0254
      else if ((m = /^([\d.]+)\s*(?:in|inches|")$/.exec(hs))) metres = Number(m[1]) * 0.0254
      if (!metres || !(kg > 0)) throw new Need(tx('Give the height with its unit: 175 cm or 5\'9".'))
      const bmi = kg / (metres * metres)
      const band = bmi < 18.5 ? tx('underweight') : bmi < 25 ? tx('a healthy weight') : bmi < 30 ? tx('overweight') : tx('obese')
      return result({ answer: upTo(bmi, 1, L), value: roundTo(bmi, 1), line: `BMI ${upTo(bmi, 1, L)}: ${band}`, rows: [[tx('Category'), band], [tx('Healthy weight at this height'), `${upTo(18.5 * metres * metres, 1, L)}–${upTo(24.9 * metres * metres, 1, L)} kg`]], note: tx('For adults; it doesn\'t tell muscle from fat.') })
    },
  },
  {
    id: 'random', mode: 'maths', name: tx('Random Number'), about: tx('A random whole number between two you give, from this device\'s secure random numbers.'),
    covers: ['Random Number Generator 1-100'],
    fields: [F.num('lo', tx('Lowest'), 1), F.num('hi', tx('Highest'), 100)],
    examples: ['random 1-100', 'random number between 1 and 6'],
    read(line) { const m = /^(?:random|rand|pick a)(?: number| integer)?(?: (?:between|from))? (-?\d+) ?(?:-|to|and) ?(-?\d+)$/.exec(sq(line)); return m ? { lo: m[1], hi: m[2] } : /^random(?: number)?$/.test(sq(line)) ? { lo: 1, hi: 100 } : null },
    solve(v, ctx) {
      const lo = N(v.lo, tx('Lowest'), { whole: true }), hi = N(v.hi, tx('Highest'), { whole: true })
      if (hi < lo) throw new Need(tx('Highest needs to be at least Lowest.'))
      const span = hi - lo + 1
      const n = lo + secureBelow(span, ctx.random)
      return result({ answer: shown(n, ctx.locale), value: n, line: `Random from ${lo} to ${hi}: ${n}`, more: { random: true } })
    },
  },
]
// A fair random whole number below n (no modulo bias).
function secureBelow(n, src = null) {
  if (src) return Math.floor(src() * n)
  const c = globalThis.crypto
  const max = Math.floor(0xffffffff / n) * n
  const a = new Uint32Array(1)
  do { c.getRandomValues(a) } while (a[0] >= max)
  return a[0] % n
}
// The fraction nearest x with a bottom up to maxQ (continued fractions).
export function bestFraction(x, maxQ = 10000) {
  const sign = Math.sign(x) || 1
  x = Math.abs(x)
  let [h0, h1, k0, k1] = [0, 1, 1, 0]
  let y = x
  for (let i = 0; i < 40; i++) {
    const a = Math.floor(y)
    const [h2, k2] = [a * h1 + h0, a * k1 + k0]
    if (k2 > maxQ) break
    ;[h0, h1, k0, k1] = [h1, h2, k1, k2]
    if (Math.abs(y - a) < 1e-12 || Math.abs(h1 / k1 - x) < 1e-12) break
    y = 1 / (y - a)
  }
  return [sign * h1, k1]
}
// 1/7 = 0.(142857)
function repeating(p, q) {
  const whole = Math.floor(p / q)
  let r = p % q
  const seen = new Map()
  let digits = ''
  while (r && !seen.has(r) && digits.length < 60) { seen.set(r, digits.length); r *= 10; digits += Math.floor(r / q); r %= q }
  if (!r) return null
  if (!seen.has(r)) return null
  const at = seen.get(r)
  return `${whole}.${digits.slice(0, at)}(${digits.slice(at)})`
}

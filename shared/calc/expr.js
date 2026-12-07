// Sums as typed, read by hand into a tree and worked out from it: never run as code. + - * / ^ (or
// ** and the superscripts ² ³), brackets, % after a number (a hundredth: 80 + 15% is 92, 15% of 80
// is 12), ! after one, mod, √, π, numbers as people write them (1,234.5, 1.5e3, 300k, 2 million),
// mixed numbers (1 1/2), and functions: sqrt, cbrt, root(x, n), abs, round, floor, ceil, sin, cos,
// tan and their inverses (in degrees, as a calculator has them), log (base 10), log2, ln,
// log(x, base), exp, min, max, avg (mean), median, gcd, lcm, ncr, npr. A letter is a variable where one is asked for
// (an equation's x), and an error anywhere else.
//   A sum of whole numbers and fractions is also worked out exactly (1/2 + 1/3 = 5/6), and an
//   expression in x can be differentiated (d/dx x^3 = 3x^2).

export class Unread extends Error {}
const DEG = Math.PI / 180
const FUNCS = {
  sqrt: [1, Math.sqrt], cbrt: [1, Math.cbrt], abs: [1, Math.abs], round: [1, (x) => Math.sign(x) * Math.round(Math.abs(x))], floor: [1, Math.floor], ceil: [1, Math.ceil],
  sin: [1, (x) => fuzz(Math.sin(x * DEG))], cos: [1, (x) => fuzz(Math.cos(x * DEG))], tan: [1, (x) => (Math.abs(((x % 180) + 180) % 180 - 90) < 1e-12 ? NaN : fuzz(Math.tan(x * DEG)))],
  asin: [1, (x) => Math.asin(x) / DEG], acos: [1, (x) => Math.acos(x) / DEG], atan: [1, (x) => Math.atan(x) / DEG],
  sinh: [1, Math.sinh], cosh: [1, Math.cosh], tanh: [1, Math.tanh],
  log: [[1, 2], (x, b) => (b === undefined ? Math.log10(x) : Math.log(x) / Math.log(b))], log10: [1, Math.log10], log2: [1, Math.log2], ln: [1, Math.log], exp: [1, Math.exp],
  root: [2, (x, n) => (x < 0 && n % 2 === 1 ? -Math.pow(-x, 1 / n) : Math.pow(x, 1 / n))],
  min: [[1, 99], Math.min], max: [[1, 99], Math.max], gcd: [[2, 99], (...a) => a.reduce(gcd2)], lcm: [[2, 99], (...a) => a.reduce((x, y) => (x && y ? Math.abs(x * y) / gcd2(x, y) : 0))],
  ncr: [2, (n, k) => choose(n, k)], npr: [2, (n, k) => perm(n, k)],
  avg: [[1, 99], (...a) => a.reduce((x, y) => x + y, 0) / a.length], median: [[1, 99], (...a) => median(a)],
}
FUNCS.mean = FUNCS.avg; FUNCS.average = FUNCS.avg
FUNCS.arcsin = FUNCS.asin; FUNCS.arccos = FUNCS.acos; FUNCS.arctan = FUNCS.atan; FUNCS.sq = [1, (x) => x * x]
const CONSTS = { pi: Math.PI, 'π': Math.PI, e: Math.E, tau: 2 * Math.PI, phi: (1 + Math.sqrt(5)) / 2 }
const WORDS = { thousand: 1e3, k: 1e3, million: 1e6, mn: 1e6, billion: 1e9, bn: 1e9, trillion: 1e12, lakh: 1e5, lakhs: 1e5, crore: 1e7, crores: 1e7 }
// sin 30 as 0.5, not 0.49999999999999994.
const fuzz = (x) => (Math.abs(x - Math.round(x)) < 1e-12 ? Math.round(x) : Math.abs(x * 2 - Math.round(x * 2)) < 1e-12 ? Math.round(x * 2) / 2 : x)
const median = (a) => { const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2 }
export function gcd2(a, b) { a = Math.abs(a); b = Math.abs(b); if (!Number.isInteger(a) || !Number.isInteger(b)) return NaN; while (b) [a, b] = [b, a % b]; return a }
export function choose(n, k) {
  if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || n < 0 || k > n) return k > n && Number.isInteger(n) && Number.isInteger(k) && k >= 0 ? 0 : NaN
  k = Math.min(k, n - k)
  let r = 1
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i
  return Math.round(r)
}
export function perm(n, k) {
  if (!Number.isInteger(n) || !Number.isInteger(k) || k < 0 || n < 0) return NaN
  if (k > n) return 0
  let r = 1
  for (let i = 0; i < k; i++) r *= n - i
  return r
}
export function factorial(n) {
  if (n < 0 || !Number.isInteger(n)) return NaN
  if (n > 170) return Infinity
  let r = 1
  for (let i = 2; i <= n; i++) r *= i
  return r
}

// ---------- Reading ----------
const SUPER = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' }
function lex(src) {
  const s = String(src).replace(/[×✕✖·]/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-').replace(/\*\*/g, '^')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => `^${[...m].map((c) => SUPER[c]).join('')}`).toLowerCase()
  const out = []
  let i = 0
  const depth = [] // for each open bracket: whether it's a function's (its commas part what's in it)
  while (i < s.length) {
    const c = s[i]
    if (c === ' ' || c === '\t') { i++; continue }
    // A mixed number, 1 1/2 (only with a space between, and only right after an operator or the start).
    const mixed = /^(\d+) (\d+)\/(\d+)(?![\d.])/.exec(s.slice(i))
    if (mixed && (!out.length || out.at(-1).k === 'op' && out.at(-1).v !== ')')) {
      out.push({ k: 'mixed', w: BigInt(mixed[1]), p: BigInt(mixed[2]), q: BigInt(mixed[3]) })
      i += mixed[0].length
      continue
    }
    const inFn = depth.length && depth.at(-1)
    const num = (inFn ? /^(\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?/ : /^(\d{1,3}(?:,\d{3})+(?:\.\d*)?|\d+(?:\.\d*)?|\.\d+)(e[+-]?\d+)?/).exec(s.slice(i))
    if (num) {
      const text = num[1].replace(/,/g, '').replace(/\.$/, '') + (num[2] || '')
      out.push({ k: 'num', v: Number(text), text })
      i += num[0].length
      continue
    }
    const id = /^(π|√|∛|[a-z_][a-z0-9_]*)/.exec(s.slice(i))
    if (id) {
      out.push({ k: 'id', v: id[1] })
      i += id[1].length
      continue
    }
    if ('+-*/^()!%,°'.includes(c)) {
      if (c === '(') depth.push(out.length && out.at(-1).k === 'id' && FUNCS[out.at(-1).v])
      if (c === ')') depth.pop()
      out.push({ k: 'op', v: c })
      i++
      continue
    }
    throw new Unread(c)
  }
  return out
}

// The tree: { t: 'num', v, text } · { t: 'var', v } · { t: 'neg', a } · { t: 'bin', op, a, b } ·
// { t: 'call', f, args } · { t: 'fact', a } · { t: 'pct', a } · { t: 'mixed', w, p, q }
export function parse(src, { vars = null } = {}) {
  // 3 x 4 and 3x4 are times, where x isn't a variable.
  const tk = lex(vars?.includes('x') ? src : String(src).replace(/(\d|\))\s*x\s*(?=[\d.(])/gi, '$1*'))
  let i = 0
  const peek = () => tk[i]
  const isOp = (v) => tk[i]?.k === 'op' && tk[i].v === v
  const isWord = (v) => tk[i]?.k === 'id' && tk[i].v === v
  const eat = (v) => { if (isOp(v)) { i++; return true } return false }
  // (Never two numbers side by side: 12 34 isn't 408.)
  const startsTerm = () => { const x = tk[i]; return x && ((x.k === 'id' && !['mod', 'of'].includes(x.v) && !WORDS[x.v]) || (x.k === 'op' && x.v === '(')) }
  function expr() {
    let a = term()
    for (;;) {
      if (eat('+')) a = { t: 'bin', op: '+', a, b: term() }
      else if (eat('-')) a = { t: 'bin', op: '-', a, b: term() }
      else return a
    }
  }
  function term() {
    let a = unary()
    for (;;) {
      if (eat('*')) a = { t: 'bin', op: '*', a, b: unary() }
      else if (eat('/')) a = { t: 'bin', op: '/', a, b: unary() }
      else if (isWord('mod')) { i++; a = { t: 'bin', op: 'mod', a, b: unary() } }
      else if (isWord('of') && a.t === 'pct') { i++; a = { t: 'bin', op: '*', a, b: unary() } }
      // 2x, 3(4 + 5), 2pi, (1 + 2)(3 + 4): a product without its sign.
      else if (startsTerm()) a = { t: 'bin', op: '*', a, b: power() }
      else return a
    }
  }
  function unary() {
    if (eat('-')) return { t: 'neg', a: unary() }
    if (eat('+')) return unary()
    return power()
  }
  function power() {
    const a = postfix()
    if (eat('^')) return { t: 'bin', op: '^', a, b: unary() }
    return a
  }
  function postfix() {
    let a = primary()
    for (;;) {
      if (eat('!')) a = { t: 'fact', a }
      else if (eat('%')) a = { t: 'pct', a }
      else if (eat('°')) { /* degrees are what the functions take already */ }
      else return a
    }
  }
  function primary() {
    const x = peek()
    if (!x) throw new Unread('end')
    if (x.k === 'num') {
      i++
      // 300k, 2 million, 50 lakh
      if (tk[i]?.k === 'id' && WORDS[tk[i].v] && !(vars && vars.includes(tk[i].v))) { const w = WORDS[tk[i++].v]; return { t: 'num', v: x.v * w, text: String(x.v * w) } }
      return { t: 'num', v: x.v, text: x.text }
    }
    if (x.k === 'mixed') { i++; return { t: 'mixed', w: x.w, p: x.p, q: x.q } }
    if (eat('(')) {
      const a = expr()
      if (!eat(')')) throw new Unread(')')
      return a
    }
    if (x.k === 'id') {
      i++
      const name = x.v === '√' ? 'sqrt' : x.v === '∛' ? 'cbrt' : x.v
      if (FUNCS[name]) {
        if (eat('(')) {
          const args = [expr()]
          while (eat(',')) args.push(expr())
          if (!eat(')')) throw new Unread(')')
          const [n] = FUNCS[name]
          const [lo, hi] = Array.isArray(n) ? n : [n, n]
          if (args.length < lo || args.length > hi) throw new Unread(name)
          return { t: 'call', f: name, args }
        }
        // sqrt 16, sin 30, √2, ln 2x: the function of what follows (a power at most).
        if (FUNCS[name][0] === 1 || Array.isArray(FUNCS[name][0])) return { t: 'call', f: name, args: [power()] }
        throw new Unread(name)
      }
      if (vars && vars.includes(name)) return { t: 'var', v: name }
      if (CONSTS[name] !== undefined) return { t: 'num', v: CONSTS[name], text: name, c: name }
      throw new Unread(name)
    }
    throw new Unread(x.v)
  }
  const tree = expr()
  if (i < tk.length) throw new Unread(tk[i].v)
  return tree
}

// ---------- Working it out ----------
// rad: the trigonometry in radians (calculus has it so), not degrees.
// (sin π as 0, not 1.2e-16; tan π/2 has no answer.)
const RADS = { sin: (x) => fuzz(Math.sin(x)), cos: (x) => fuzz(Math.cos(x)), tan: (x) => (Math.abs(Math.cos(x)) < 1e-12 ? NaN : fuzz(Math.tan(x))), asin: Math.asin, acos: Math.acos, atan: Math.atan, arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan }
export function evaluate(tree, env = {}, { rad = false } = {}) {
  const ev = (n) => {
    switch (n.t) {
      case 'num': return n.v
      case 'mixed': return Number(n.w) + Number(n.p) / Number(n.q)
      case 'var': if (env[n.v] === undefined) throw new Unread(n.v); return env[n.v]
      case 'neg': return -ev(n.a)
      case 'pct': return ev(n.a) / 100
      case 'fact': return factorial(ev(n.a))
      case 'call': return (rad && RADS[n.f] ? RADS[n.f] : FUNCS[n.f][1])(...n.args.map(ev))
      case 'bin': {
        // 80 + 15%: 15% of 80 more. 80 - 15%: 15% less.
        if ((n.op === '+' || n.op === '-') && n.b.t === 'pct') { const a = ev(n.a); const p = ev(n.b.a) / 100; return n.op === '+' ? a * (1 + p) : a * (1 - p) }
        const a = ev(n.a), b = ev(n.b)
        switch (n.op) {
          case '+': return a + b
          case '-': return a - b
          case '*': return a * b
          case '/': return b === 0 ? (a === 0 ? NaN : a > 0 ? Infinity : -Infinity) : a / b
          case 'mod': return b === 0 ? NaN : ((a % b) + b) % b
          case '^': return Math.pow(a, b)
        }
      }
    }
    throw new Unread('?')
  }
  return ev(tree)
}
// Whether the tree divides by nought anywhere (said, rather than ∞).
export function dividesByZero(tree, env = {}, opts = {}) {
  let found = false
  const walk = (n) => {
    if (!n || found) return
    if (n.t === 'bin' && (n.op === '/' || n.op === 'mod')) { try { if (evaluate(n.b, env, opts) === 0) found = true } catch { /* not a number */ } }
    for (const k of ['a', 'b']) walk(n[k])
    for (const x of n.args || []) walk(x)
  }
  walk(tree)
  return found
}
// What it uses: { vars: Set, funcs: Set, ops: Set, pct, fact, decimals }
export function uses(tree) {
  const u = { vars: new Set(), funcs: new Set(), ops: new Set(), pct: false, fact: false, decimals: false, consts: false, mixed: false }
  const walk = (n) => {
    if (!n) return
    if (n.t === 'var') u.vars.add(n.v)
    if (n.t === 'call') u.funcs.add(n.f)
    if (n.t === 'bin') u.ops.add(n.op)
    if (n.t === 'pct') u.pct = true
    if (n.t === 'fact') u.fact = true
    if (n.t === 'mixed') u.mixed = true
    if (n.t === 'num' && n.c) u.consts = true
    if (n.t === 'num' && !n.c && !Number.isInteger(n.v)) u.decimals = true
    for (const k of ['a', 'b']) walk(n[k])
    for (const x of n.args || []) walk(x)
  }
  walk(tree)
  return u
}

// ---------- Exactly ----------
// The sum as a fraction of whole numbers ([p, q], BigInt, q > 0, in lowest terms), when it's made
// of whole numbers, decimals, fractions, + - * / and whole powers only; else null.
const bgcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a }
const q = (p, d) => { if (d === 0n) return null; if (d < 0n) { p = -p; d = -d } const g = bgcd(p, d) || 1n; return [p / g, d / g] }
export function exact(tree) {
  const ev = (n) => {
    switch (n.t) {
      case 'num': {
        if (n.c || !/^\d*(\.\d+)?$/.test(n.text || '') || !n.text) return null
        const [w = '', f = ''] = n.text.split('.')
        return q(BigInt(w + f), 10n ** BigInt(f.length))
      }
      case 'mixed': return q(n.w * n.q + n.p, n.q)
      case 'neg': { const a = ev(n.a); return a && [-a[0], a[1]] }
      case 'pct': { const a = ev(n.a); return a && q(a[0], a[1] * 100n) }
      case 'fact': {
        const a = ev(n.a)
        if (!a || a[1] !== 1n || a[0] < 0n || a[0] > 500n) return null
        let r = 1n
        for (let k = 2n; k <= a[0]; k++) r *= k
        return [r, 1n]
      }
      case 'bin': {
        if ((n.op === '+' || n.op === '-') && n.b.t === 'pct') {
          const a = ev(n.a), p = ev(n.b.a)
          if (!a || !p) return null
          const f = n.op === '+' ? q(p[1] * 100n + p[0], p[1] * 100n) : q(p[1] * 100n - p[0], p[1] * 100n)
          return q(a[0] * f[0], a[1] * f[1])
        }
        const a = ev(n.a), b = ev(n.b)
        if (!a || !b) return null
        switch (n.op) {
          case '+': return q(a[0] * b[1] + b[0] * a[1], a[1] * b[1])
          case '-': return q(a[0] * b[1] - b[0] * a[1], a[1] * b[1])
          case '*': return q(a[0] * b[0], a[1] * b[1])
          case '/': return b[0] === 0n ? null : q(a[0] * b[1], a[1] * b[0])
          case '^': {
            if (b[1] !== 1n || b[0] > 64n || b[0] < -64n) return null
            const e = b[0] < 0n ? -b[0] : b[0]
            if (a[0] === 0n && b[0] < 0n) return null
            const r = [a[0] ** e, a[1] ** e]
            return b[0] < 0n ? q(r[1], r[0]) : r
          }
        }
        return null
      }
    }
    return null
  }
  try { return ev(tree) } catch { return null }
}

// ---------- Derivatives ----------
const N = (v) => ({ t: 'num', v, text: String(v) })
const isN = (n, v) => n.t === 'num' && !n.c && (v === undefined || n.v === v)
const B = (op, a, b) => simplify({ t: 'bin', op, a, b })
const C = (f, a) => ({ t: 'call', f, args: [a] })
// d/dx of the tree, made as simple as it can be (constants folded, 0 and 1 taken out).
export function derive(n, x = 'x') {
  const d = (n) => derive(n, x)
  const free = (n) => !uses(n).vars.has(x)
  switch (n.t) {
    case 'num': case 'mixed': return N(0)
    case 'var': return N(n.v === x ? 1 : 0)
    case 'neg': return simplify({ t: 'neg', a: d(n.a) })
    case 'pct': return B('/', d(n.a), N(100))
    case 'bin': {
      const { a, b } = n
      switch (n.op) {
        case '+': case '-': return B(n.op, d(a), d(b))
        case '*': return B('+', B('*', d(a), b), B('*', a, d(b)))
        case '/': return B('/', B('-', B('*', d(a), b), B('*', a, d(b))), B('^', b, N(2)))
        case '^':
          if (free(b)) return B('*', B('*', b, B('^', a, B('-', b, N(1)))), d(a))
          if (free(a)) return B('*', B('*', n, C('ln', a)), d(b))
          // a^b = e^(b ln a)
          return B('*', n, B('+', B('*', d(b), C('ln', a)), B('/', B('*', b, d(a)), a)))
      }
      break
    }
    case 'call': {
      const u = n.args[0], du = d(u)
      switch (n.f) {
        case 'sqrt': return B('/', du, B('*', N(2), C('sqrt', u)))
        case 'cbrt': return B('/', du, B('*', N(3), B('^', C('cbrt', u), N(2))))
        case 'ln': return B('/', du, u)
        case 'log': if (n.args.length === 1) return B('/', du, B('*', u, C('ln', N(10)))); break
        case 'log10': return B('/', du, B('*', u, C('ln', N(10))))
        case 'log2': return B('/', du, B('*', u, C('ln', N(2))))
        case 'exp': return B('*', n, du)
        // (In radians, as calculus has them.)
        case 'sin': return B('*', C('cos', u), du)
        case 'cos': return B('*', { t: 'neg', a: C('sin', u) }, du)
        case 'tan': return B('/', du, B('^', C('cos', u), N(2)))
        case 'sinh': return B('*', C('cosh', u), du)
        case 'cosh': return B('*', C('sinh', u), du)
        case 'abs': return B('*', B('/', u, C('abs', u)), du)
      }
      break
    }
  }
  throw new Unread(n.f || n.t)
}
export function simplify(n) {
  // A polynomial in its usual form, when that's no longer than it was ((x - 1)^2 stays).
  const p = poly(n)
  if (p) { const f = fromPoly(p); if (print(f).length <= print(n).length || n.t !== 'bin' || n.op !== '^') return f }
  if (n.t === 'call') {
    const args = n.args.map(simplify)
    // ln(e) = 1, sqrt(4) = 2: a function of numbers that comes out whole.
    if (!args.some((a) => uses(a).vars.size)) { try { const v = evaluate({ ...n, args }, {}, { rad: true }); if (Number.isInteger(v)) return N(v) } catch { /* left as it is */ } }
    return { ...n, args }
  }
  if (n.t === 'bin' && n.op === '/') {
    // c·x^m / d·x^n
    const a = poly(simplify(n.a)), b = poly(simplify(n.b))
    if (a && b && b.filter((c) => c).length === 1) {
      const k = b.findIndex((c) => c), d = b[k]
      if (a.every((c, i) => !c || i >= k)) return fromPoly(a.map((c, i) => (i >= k ? c / d : 0)).slice(k))
      if (a.filter((c) => c).length === 1) { const m = a.findIndex((c) => c); return { t: 'bin', op: '/', a: N(a[m] / d), b: fromPoly([...Array(k - m).fill(0), 1]) } }
    }
  }
  if (n.t === 'neg') {
    const a = simplify(n.a)
    if (isN(a)) return N(-a.v)
    if (a.t === 'neg') return a.a
    return { t: 'neg', a }
  }
  if (n.t !== 'bin') return n
  const a = simplify(n.a), b = simplify(n.b)
  if (isN(a) && isN(b)) {
    const v = evaluate({ t: 'bin', op: n.op, a, b })
    if (Number.isFinite(v) && (Number.isInteger(v) || n.op !== '/' || !Number.isInteger(a.v) || !Number.isInteger(b.v))) return N(v)
  }
  switch (n.op) {
    case '+':
      if (isN(a, 0)) return b
      if (isN(b, 0)) return a
      if (b.t === 'neg') return simplify({ t: 'bin', op: '-', a, b: b.a })
      if (isN(b) && b.v < 0) return { t: 'bin', op: '-', a, b: N(-b.v) }
      break
    case '-':
      if (isN(b, 0)) return a
      if (isN(a, 0)) return simplify({ t: 'neg', a: b })
      if (same(a, b)) return N(0)
      break
    case '*':
      if (isN(a, 0) || isN(b, 0)) return N(0)
      if (isN(a, 1)) return b
      if (isN(b, 1)) return a
      if (isN(a, -1)) return simplify({ t: 'neg', a: b })
      if (isN(b) && !isN(a)) return simplify({ t: 'bin', op: '*', a: b, b: a })
      // 2 * (3 * x) = 6x; 2 * (x / 3)
      if (isN(a) && b.t === 'bin' && b.op === '*' && isN(b.a)) return simplify({ t: 'bin', op: '*', a: N(a.v * b.a.v), b: b.b })
      if (a.t === 'neg') return simplify({ t: 'neg', a: { t: 'bin', op: '*', a: a.a, b } })
      if (same(a, b)) return simplify({ t: 'bin', op: '^', a, b: N(2) })
      // x * x^2 = x^3
      if (b.t === 'bin' && b.op === '^' && same(a, b.a) && isN(b.b)) return simplify({ t: 'bin', op: '^', a, b: N(b.b.v + 1) })
      break
    case '/':
      if (isN(a, 0)) return N(0)
      if (isN(b, 1)) return a
      if (same(a, b)) return N(1)
      break
    case '^':
      if (isN(b, 0)) return N(1)
      if (isN(b, 1)) return a
      if (a.t === 'bin' && a.op === '^' && isN(a.b) && isN(b)) return simplify({ t: 'bin', op: '^', a: a.a, b: N(a.b.v * b.v) })
      break
  }
  return { t: 'bin', op: n.op, a, b }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
// A polynomial in one variable as its coefficients ([c0, c1, c2…]: c0 + c1·x + c2·x²), when the tree
// is one (numbers, the one variable, + - ×, whole powers up to 20); else null.
function poly(n, x = null) {
  const vs = uses(n).vars
  if (vs.size > 1) return null
  x = x || [...vs][0] || 'x'
  const add = (a, b, s = 1) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] || 0) + s * (b[i] || 0))
  const mul = (a, b) => { const r = Array(a.length + b.length - 1).fill(0); a.forEach((p, i) => b.forEach((q, j) => { r[i + j] += p * q })); return r }
  const go = (n) => {
    switch (n.t) {
      case 'num': return n.c ? null : [n.v]
      case 'var': return n.v === x ? [0, 1] : null
      case 'neg': { const a = go(n.a); return a && a.map((c) => -c) }
      case 'bin': {
        const a = go(n.a)
        if (!a) return null
        if (n.op === '^') {
          const e = n.b.t === 'num' && !n.b.c ? n.b.v : null
          if (e === null || !Number.isInteger(e) || e < 0 || e > 20) return null
          let r = [1]
          for (let i = 0; i < e; i++) r = mul(r, a)
          return r
        }
        const b = go(n.b)
        if (!b) return null
        if (n.op === '+') return add(a, b)
        if (n.op === '-') return add(a, b, -1)
        if (n.op === '*') return mul(a, b)
        if (n.op === '/' && b.length === 1 && b[0] !== 0) return a.map((c) => c / b[0])
        return null
      }
    }
    return null
  }
  const r = go(n)
  if (!r) return null
  while (r.length > 1 && Math.abs(r.at(-1)) < 1e-12) r.pop()
  r.x = x
  return r
}
export { poly }
function fromPoly(c) {
  const x = c.x || 'x'
  let out = null
  for (let i = c.length - 1; i >= 0; i--) {
    const k = Number(c[i].toPrecision(12))
    if (!k) continue
    const pw = i === 0 ? null : i === 1 ? { t: 'var', v: x } : { t: 'bin', op: '^', a: { t: 'var', v: x }, b: N(i) }
    const mag = Math.abs(k)
    const term = !pw ? N(mag) : mag === 1 ? pw : { t: 'bin', op: '*', a: N(mag), b: pw }
    out = !out ? (k < 0 ? { t: 'neg', a: term } : term) : { t: 'bin', op: k < 0 ? '-' : '+', a: out, b: term }
  }
  return out || N(0)
}

// The tree as a person writes it: 3x^2 + 2, 2sin(x), (x + 1)/(x - 1). deg: a number an angle is
// taken in degrees marked so (sin(30°)).
const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, mod: 2, '^': 4 }
const ANGLED = new Set(['sin', 'cos', 'tan'])
export function print(n, fmt = (v) => String(Number(v.toPrecision(10))), { deg = false } = {}) {
  const p = (n, outer = 0, right = false) => {
    let s, me
    switch (n.t) {
      case 'num': s = n.c ? (n.c === 'pi' ? 'π' : n.c) : fmt(n.v); me = n.v < 0 ? 2 : 9; break
      case 'mixed': s = `${n.w} ${n.p}/${n.q}`; me = 1; break
      case 'var': s = n.v; me = 9; break
      case 'neg': s = `-${p(n.a, 3)}`; me = 2; break
      case 'pct': s = `${p(n.a, 9)}%`; me = 5; break
      case 'fact': s = `${p(n.a, 9)}!`; me = 5; break
      case 'call': s = `${n.f}(${n.args.map((x) => `${p(x)}${deg && ANGLED.has(n.f) && x.t === 'num' && !x.c ? '°' : ''}`).join(', ')})`; me = 9; break
      case 'bin': {
        me = PREC[n.op]
        const l = p(n.a, me, false), r = p(n.b, me + (n.op === '-' || n.op === '/' || n.op === '^' ? 0.5 : 0), true)
        // 3x, 2sin(x), 3(x + 1): no sign between a number and what follows it.
        if (n.op === '*' && n.a.t === 'num' && !n.a.c && (n.b.t === 'var' || n.b.t === 'call' || (n.b.t === 'bin' && n.b.op === '^' && (n.b.a.t === 'var' || n.b.a.c)))) s = `${l}${r}`
        else s = n.op === '^' ? `${l}^${r}` : `${l} ${n.op === '*' ? '×' : n.op === '/' ? '/' : n.op} ${r}`
        if (n.op === '^' && n.a.t === 'num' && n.a.v < 0) s = `(${l})^${r}`
        break
      }
    }
    return me < outer || (right && me === outer && n.t === 'bin' && n.op !== '*' && n.op !== '+') ? `(${s})` : s
  }
  return p(n)
}

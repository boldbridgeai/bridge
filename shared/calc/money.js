// Money: loans and EMIs (a schedule to the cent), mortgages, APR, paying off a card or several
// debts, compound and simple interest, savings and investments, CDs and FDs, SIPs and lump sums,
// CAGR, an average share price, inflation, gratuity, retirement, and a tip. Tax isn't here: its
// rules change by country and by year.
//   "loan 300k 6.5% 30y", "EMI on 50 lakh at 9% for 20 years", "18% tip on $142 for 4".
import { tx, tokens, take, has, curOf, monthsOf, yearsOf, money, cents, shown, upTo, pct, plural, result, why, F, N, Need, roundTo } from './num.js'

// ---------- The sums ----------
// The payment that pays off p over n months at r a month, to the cent.
export function payment(p, r, n) {
  if (n <= 0) return NaN
  if (r === 0) return cents(p / n)
  const f = Math.pow(1 + r, n)
  return cents((p * r * f) / (f - 1))
}
// Month by month: each month's interest to the cent, the last payment what's left.
// { pay, months, interest, total, rows: [{ month, pay, interest, principal, balance }] }
export function amortize(p, yearly, months, { extra = 0 } = {}) {
  const r = yearly / 100 / 12
  const pay = payment(p, r, months)
  let bal = cents(p), interest = 0, total = 0
  const rows = []
  for (let k = 1; bal > 0 && k <= months * 2; k++) {
    const i = cents(bal * r)
    let pr = cents(pay + extra - i)
    if (pr >= bal || k >= months) pr = bal
    const paid = cents(pr + i)
    bal = cents(bal - pr)
    interest = cents(interest + i)
    total = cents(total + paid)
    rows.push({ month: k, pay: paid, interest: i, principal: pr, balance: bal })
  }
  return { pay, months: rows.length, interest, total, rows }
}
// The schedule a year at a time, for the form.
const byYear = (rows) => {
  const out = []
  for (const r of rows) {
    const y = Math.ceil(r.month / 12)
    if (!out[y - 1]) out[y - 1] = { year: y, interest: 0, principal: 0, balance: 0 }
    out[y - 1].interest = cents(out[y - 1].interest + r.interest)
    out[y - 1].principal = cents(out[y - 1].principal + r.principal)
    out[y - 1].balance = r.balance
  }
  return out
}
const scheduleTable = (rows, cur, L) => ({ head: [tx('Year'), tx('Interest'), tx('Principal'), tx('Left to pay')], rows: byYear(rows).map((y) => [String(y.year), money(y.interest, cur, L), money(y.principal, cur, L), money(y.balance, cur, L)]) })
// What a sum grows to: p now, `each` added at the end of every month, `yearly`% compounded `n` times a year.
export function grow(p, yearly, months, { each = 0, n = 12, start = false } = {}) {
  const r = n === Infinity ? Math.exp(yearly / 100 / 12) - 1 : Math.pow(1 + yearly / 100 / n, n / 12) - 1
  let v = p, put = p
  for (let k = 0; k < months; k++) { if (start) { v += each; put += each } v *= 1 + r; if (!start) { v += each; put += each } }
  // (Whole months at a time; a part month at the end compounds for its part.)
  return { value: v, put, gain: v - put }
}
// The monthly rate at which payments of `pay` for n months are worth `pv` now (bisection).
function rateFor(pv, pay, n) {
  if (pay * n <= pv) return 0
  let lo = 0, hi = 1
  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2
    const v = (pay * (1 - Math.pow(1 + mid, -n))) / mid
    if (v > pv) lo = mid; else hi = mid
  }
  return (lo + hi) / 2
}

// ---------- Reading ----------
// The amount, rate and length of time in a line, in any order: "300k 6.5% 30y", "50 lakh at 9% for 20 years".
const said = (line, words) => {
  const tk = tokens(line)
  if (!tk || !has(tk, ...words)) return null
  return tk
}
const yrs = (t) => (t ? yearsOf(t) : null)
// An amount as it was given: 300,000 rather than 300,000.00.
const given = (n, cur, L) => money(n, cur, L, { whole: Number.isInteger(n) })
const CUR_FIELD = F.cur()

// How often interest is compounded: [as a row says it, as a line does].
const COMPOUNDED = { 12: [tx('Monthly'), 'monthly'], 1: [tx('Yearly'), 'yearly'], 2: [tx('Every six months'), 'every six months'], 4: [tx('Every quarter'), 'every quarter'], 365: [tx('Daily'), 'daily'], inf: [tx('Continuously'), 'continuously'] }

// ---------- The calculators ----------
export const CALCS = [
  {
    id: 'loan', mode: 'money', name: tx('Loan or EMI'), about: tx('The monthly payment (EMI) on a loan, the interest over its life, and a schedule.'),
    covers: ['Loan / EMI Calculator', 'Auto Loan Calculator', 'Student Loan Calculator'],
    fields: [F.money('amount', tx('Amount borrowed'), 300000), F.pct('rate', tx('Interest a year'), 6.5), F.num('years', tx('Years'), 30), F.money('extra', tx('Extra each month'), '', { optional: true }), CUR_FIELD],
    examples: ['loan 300k 6.5% 30y', 'EMI on 50 lakh at 9% for 20 years', 'car loan 25000 at 7% for 5 years'],
    read(line) {
      const tk = said(line, ['loan', 'emi', 'emis', 'borrow', 'borrowing', 'repayment', 'repayments'])
      if (!tk) return null
      const amount = take(tk, 'num', (x) => x.n > 0), rate = take(tk, 'pct'), time = take(tk, 'time') || (has(tk, 'years', 'year') ? null : null)
      if (!amount || !rate) return null
      const extra = has(tk, 'extra', 'plus') ? take(tk, 'num') : null
      return { amount: amount.n, rate: rate.n, years: time ? yrs(time) : (take(tk, 'num')?.n ?? ''), extra: extra?.n || '', cur: curOf([amount]) || '' }
    },
    solve(v, { locale: L }) {
      const p = N(v.amount, tx('Amount borrowed'), { min: 0.01 }), y = N(v.years, tx('Years'), { min: 1 / 12, max: 100 }), r = N(v.rate, tx('Interest a year'), { min: 0, max: 100 })
      const extra = N(v.extra, tx('Extra each month'), { min: 0, optional: true }) || 0
      const cur = v.cur || null
      const months = Math.round(y * 12)
      const a = amortize(p, r, months, { extra })
      // (An EMI in rupees to the rupee, as banks quote it: ₹44,986 / month.)
      const each = money(a.pay, cur, L, { whole: cur === 'INR' })
      const answer = `${each} / month`
      return result({ answer, value: a.pay, unit: cur || '', line: `${given(p, cur, L)} at ${pct(r, L)} for ${plural(roundTo(y, 2), 'year', 'years', L)} = ${answer}`,
        rows: [[tx('Payments'), shown(a.months, L)], [tx('Interest'), money(a.interest, cur, L, { words: true })], [tx('Total paid'), money(a.total, cur, L, { words: true })], a.rows.at(-1).pay !== a.pay && [tx('The last payment'), money(a.rows.at(-1).pay, cur, L)], extra && [tx('Paid off in'), plural(a.months, 'month', 'months', L)]],
        copy: each, more: { table: scheduleTable(a.rows, cur, L), schedule: a } })
    },
  },
  {
    id: 'mortgage', mode: 'money', name: tx('Mortgage'), about: tx('A home loan\'s monthly payment, from the price and what you put down.'),
    covers: ['Mortgage Calculator'],
    fields: [F.money('price', tx('Home price'), 400000), F.pct('down', tx('Down payment'), 20), F.pct('rate', tx('Interest a year'), 6.5), F.num('years', tx('Years'), 30), CUR_FIELD],
    examples: ['mortgage 400k 20% down 6.5% 30 years'],
    read(line) {
      const tk = said(line, ['mortgage', 'home', 'house'])
      if (!tk) return null
      const price = take(tk, 'num', (x) => x.n > 0)
      const pcts = tk.filter((x) => x.k === 'pct')
      const iDown = tk.findIndex((x, i) => x.k === 'pct' && tk[i + 1]?.k === 'word' && /^down|deposit$/.test(tk[i + 1].w))
      const down = iDown >= 0 ? tk.splice(iDown, 1)[0] : pcts.length > 1 ? null : { n: 0 }
      const rate = take(tk, 'pct')
      const time = take(tk, 'time')
      if (!price || !rate) return null
      return { price: price.n, down: down ? down.n : 0, rate: rate.n, years: time ? yrs(time) : 30, cur: price.cur || '' }
    },
    solve(v, ctx) {
      const price = N(v.price, tx('Home price'), { min: 1 }), down = N(v.down, tx('Down payment'), { min: 0, max: 100 })
      const loan = price * (1 - down / 100)
      const r = CALCS[0].solve({ amount: loan, rate: v.rate, years: v.years, cur: v.cur }, ctx)
      return { ...r, line: `${given(price, v.cur || null, ctx.locale)} home, ${pct(down, ctx.locale)} down: ${r.answer}`, rows: [[tx('Borrowed'), money(loan, v.cur || null, ctx.locale)], [tx('Down payment'), money(price - loan, v.cur || null, ctx.locale)], ...r.rows], note: tx('Property tax, insurance and fees aren\'t in it.') }
    },
  },
  {
    id: 'apr', mode: 'money', name: tx('APR'), about: tx('What a loan really costs a year once its fees are counted.'),
    covers: ['APR Calculator'],
    fields: [F.money('amount', tx('Amount borrowed'), 200000), F.pct('rate', tx('Interest a year'), 6), F.num('years', tx('Years'), 30), F.money('fees', tx('Fees'), 3000), CUR_FIELD],
    examples: ['apr 200000 6% 30y fees 3000'],
    read(line) {
      const tk = said(line, ['apr'])
      if (!tk) return null
      const iFee = tk.findIndex((x, i) => x.k === 'num' && (tk[i - 1]?.w === 'fees' || tk[i - 1]?.w === 'fee' || tk[i + 1]?.w === 'fees' || tk[i + 1]?.w === 'fee'))
      const fees = iFee >= 0 ? tk.splice(iFee, 1)[0] : null
      const amount = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!amount || !rate || !time) return null
      return { amount: amount.n, rate: rate.n, years: yrs(time), fees: fees?.n ?? take(tk, 'num')?.n ?? 0, cur: amount.cur || '' }
    },
    solve(v, { locale: L }) {
      const p = N(v.amount, tx('Amount borrowed'), { min: 1 }), r = N(v.rate, tx('Interest a year'), { min: 0 }), y = N(v.years, tx('Years'), { min: 1 / 12 }), fees = N(v.fees, tx('Fees'), { min: 0 })
      if (fees >= p) throw new Need(tx('The fees are more than the loan.'))
      const n = Math.round(y * 12)
      const pay = payment(p, r / 1200, n)
      const apr = rateFor(p - fees, pay, n) * 1200
      return result({ answer: pct(apr, L, 3), value: apr, unit: '%', line: `${given(p, v.cur || null, L)} at ${pct(r, L)} with ${given(fees, v.cur || null, L)} of fees = ${pct(apr, L, 3)} APR`, rows: [[tx('Monthly payment'), money(pay, v.cur || null, L)], [tx('You get'), money(p - fees, v.cur || null, L)]] })
    },
  },
  {
    id: 'card', mode: 'money', name: tx('Paying Off a Card'), about: tx('How long a credit card takes to pay off at a monthly payment, or the payment to clear it in time.'),
    covers: ['Credit Card Payoff Calculator'],
    fields: [F.money('balance', tx('Balance'), 5000), F.pct('rate', tx('APR'), 22), F.money('pay', tx('Paying each month'), 200, { optional: true }), F.num('months', tx('Or clear it in (months)'), '', { optional: true }), CUR_FIELD],
    examples: ['credit card 5000 at 22% paying 200 a month', 'pay off card 5000 22% in 24 months'],
    read(line) {
      const tk = said(line, ['card', 'credit', 'payoff'])
      if (!tk) return null
      const balance = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time'), pay = take(tk, 'num')
      if (!balance || !rate || (!pay && !time)) return null
      return { balance: balance.n, rate: rate.n, pay: pay?.n ?? '', months: time && !pay ? monthsOf(time) : '', cur: balance.cur || '' }
    },
    solve(v, { locale: L }) {
      const b = N(v.balance, tx('Balance'), { min: 0.01 }), r = N(v.rate, tx('APR'), { min: 0 }) / 1200
      const cur = v.cur || null
      const months = N(v.months, tx('Or clear it in (months)'), { min: 1, optional: true })
      let pay = N(v.pay, tx('Paying each month'), { min: 0.01, optional: true })
      if (pay == null && months == null) throw new Need(tx('Say what you pay each month, or in how many months to clear it.'))
      // (Rounded up to the cent, so it's cleared in time.)
      if (pay == null) { const n = Math.round(months), f = Math.pow(1 + r, n); pay = r ? Math.ceil(((b * r * f) / (f - 1)) * 100 - 1e-6) / 100 : Math.ceil((b / n) * 100) / 100 }
      if (pay <= cents(b * r)) return why(tx('{pay} a month doesn\'t cover the interest ({interest} a month), so the balance never goes down.'), { pay: money(pay, cur, L), interest: money(cents(b * r), cur, L) })
      let bal = b, k = 0, interest = 0
      while (bal > 0 && k < 1200) { const i = cents(bal * r); interest = cents(interest + i); bal = cents(bal + i - pay); k++; if (bal < 0) bal = 0 }
      const answer = plural(k, 'month', 'months', L)
      return result({ answer, value: k, unit: 'months', line: `${given(b, cur, L)} at ${pct(r * 1200, L)}, paying ${money(pay, cur, L)} a month = ${answer}`, rows: [[tx('Monthly payment'), money(pay, cur, L)], [tx('Interest'), money(interest, cur, L)], [tx('Total paid'), money(cents(b + interest), cur, L)], k >= 12 && [tx('Or'), `${upTo(k / 12, 1, L)} years`]] })
    },
  },
  {
    id: 'debt', mode: 'money', name: tx('Debt Payoff Plan'), about: tx('Several debts paid off together: highest interest first (avalanche) or smallest first (snowball).'),
    covers: ['Debt Payoff Calculator'],
    fields: [F.lines('debts', tx('Debts: balance, rate, minimum'), '5000, 22%, 150\n12000, 7%, 250', { placeholder: tx('One a line: 5000, 22%, 150') }), F.money('extra', tx('Extra each month'), 200), F.choice('how', tx('Pay off'), [['avalanche', tx('Highest interest first')], ['snowball', tx('Smallest balance first')]]), CUR_FIELD],
    examples: ['debts 5000 22% 150, 12000 7% 250 extra 200'],
    read(line) {
      const m = /^debts?(?: payoff| plan)?:?\s+(.+?)(?:\s+extra\s+([$€£₹]?[\d,.]+k?))?(?:\s+(avalanche|snowball))?$/i.exec(String(line).trim())
      if (!m) return null
      return { debts: m[1].split(/\s*[,;]\s*(?=[$€£₹]?\d[\d.,]*k?\s+\d)/).join('\n'), extra: m[2] || 0, how: (m[3] || 'avalanche').toLowerCase(), cur: '' }
    },
    solve(v, { locale: L }) {
      const debts = String(v.debts || '').split(/\n|;/).map((x) => x.trim()).filter(Boolean).map((x, i) => {
        const nums = x.split(/[\s,]+/).filter(Boolean)
        if (nums.length < 3) throw new Need(tx('Debt {n}: give its balance, rate and minimum payment.'), { n: i + 1 })
        return { n: i + 1, bal: N(nums[0], tx('Balance')), r: N(nums[1], tx('Rate')) / 1200, min: N(nums[2], tx('Minimum')) }
      })
      if (!debts.length) throw new Need(tx('Add a debt: its balance, rate and minimum payment.'))
      const extra = N(v.extra, tx('Extra each month'), { min: 0, optional: true }) || 0
      const cur = v.cur || null
      const budget = debts.reduce((s, d) => s + d.min, 0) + extra
      let month = 0, interest = 0
      const done = {}
      while (debts.some((d) => d.bal > 0) && month < 1200) {
        month++
        for (const d of debts) if (d.bal > 0) { const i = cents(d.bal * d.r); d.bal = cents(d.bal + i); interest = cents(interest + i) }
        let left = budget
        for (const d of debts) if (d.bal > 0) { const p = Math.min(d.min, d.bal); d.bal = cents(d.bal - p); left = cents(left - p) }
        const order = debts.filter((d) => d.bal > 0).sort((a, b) => (v.how === 'snowball' ? a.bal - b.bal : b.r - a.r))
        for (const d of order) { if (left <= 0) break; const p = Math.min(left, d.bal); d.bal = cents(d.bal - p); left = cents(left - p) }
        for (const d of debts) if (d.bal <= 0 && !done[d.n]) done[d.n] = month
        if (month === 1 && debts.every((d) => d.bal > 0) && interest >= budget) return why(tx('The payments don\'t cover the interest, so the debts never go down.'))
      }
      if (month >= 1200) return why(tx('At these payments the debts aren\'t paid off within 100 years.'))
      return result({ answer: plural(month, 'month', 'months', L), value: month, unit: 'months', line: `Debt free in ${plural(month, 'month', 'months', L)} (${v.how === 'snowball' ? 'snowball' : 'avalanche'})`,
        rows: [[tx('Each month'), money(budget, cur, L)], [tx('Interest'), money(interest, cur, L)], ...Object.entries(done).map(([n, m]) => [`Debt ${n}`, `paid off in month ${m}`])] })
    },
  },
  {
    id: 'compound', mode: 'money', name: tx('Compound Interest'), about: tx('What money grows to with interest on its interest, and with something added each month.'),
    covers: ['Compound Interest Calculator'],
    fields: [F.money('amount', tx('Starting amount'), 10000), F.pct('rate', tx('Interest a year'), 5), F.num('years', tx('Years'), 10), F.choice('n', tx('Compounded'), [['12', tx('Monthly')], ['1', tx('Yearly')], ['2', tx('Every six months')], ['4', tx('Every quarter')], ['365', tx('Daily')], ['inf', tx('Continuously')]]), F.money('each', tx('Added each month'), '', { optional: true }), CUR_FIELD],
    examples: ['10000 at 5% for 10 years compounded monthly', 'compound interest 5000 7% 20y'],
    read(line) {
      const s = String(line).toLowerCase()
      const tk = tokens(line)
      if (!tk || !(has(tk, 'compound', 'compounded', 'compounding') || /\bat\b.*%.*\bfor\b/.test(s) && !/loan|emi|mortgage/.test(s))) return null
      // (Saving or investing each month is Savings and Investments'.)
      if (/\bsav(e|ing|ings)\b|\binvest|\bsip\b|\bdeposit|\bsimple\b|\binflation\b|\bcagr\b|\b(a|per|each|every) month\b|\/mo\b/.test(s)) return null
      const amount = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!amount || !rate || !time) return null
      const n = /daily/.test(s) ? '365' : /quarter/.test(s) ? '4' : /semi|half|six months/.test(s) ? '2' : /annual|yearly/.test(s) ? '1' : /continu/.test(s) ? 'inf' : '12'
      const each = take(tk, 'num')
      return { amount: amount.n, rate: rate.n, years: yrs(time), n, each: each?.n || '', cur: amount.cur || '' }
    },
    solve(v, { locale: L }) {
      const p = N(v.amount, tx('Starting amount'), { min: 0 }), r = N(v.rate, tx('Interest a year'), { min: -100 }), y = N(v.years, tx('Years'), { min: 0, max: 200 })
      const each = N(v.each, tx('Added each month'), { min: 0, optional: true }) || 0
      const n = v.n === 'inf' ? Infinity : Number(v.n || 12)
      const cur = v.cur || null
      const months = y * 12
      // Whole years with no monthly additions: the formula itself (P(1 + r/n)^(nt)).
      const value = each ? grow(p, r, Math.round(months), { each, n }).value : n === Infinity ? p * Math.exp((r / 100) * y) : p * Math.pow(1 + r / 100 / n, n * y)
      const put = p + each * Math.round(months)
      // (How often it's compounded, said: monthly when the line didn't say.)
      const how = COMPOUNDED[v.n || '12'] || COMPOUNDED['12']
      return result({ answer: money(value, cur, L), value: cents(value), unit: cur || '', line: `${given(p, cur, L)} at ${pct(r, L)} for ${plural(y, 'year', 'years', L)}, compounded ${how[1]} = ${money(value, cur, L)}`,
        rows: [[tx('Interest earned'), money(value - put, cur, L)], each && [tx('Paid in'), money(put, cur, L)], [tx('Grew by'), `${upTo(put ? ((value - put) / put) * 100 : 0, 2, L)}%`], [tx('Compounded'), how[0]]] })
    },
  },
  {
    id: 'simple', mode: 'money', name: tx('Simple Interest'), about: tx('Interest on the amount alone: amount × rate × years.'),
    covers: ['Simple Interest Calculator'],
    fields: [F.money('amount', tx('Amount'), 10000), F.pct('rate', tx('Interest a year'), 5), F.num('years', tx('Years'), 3), CUR_FIELD],
    examples: ['simple interest 10000 at 5% for 3 years'],
    read(line) {
      const tk = said(line, ['simple'])
      if (!tk) return null
      const amount = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!amount || !rate || !time) return null
      return { amount: amount.n, rate: rate.n, years: yrs(time), cur: amount.cur || '' }
    },
    solve(v, { locale: L }) {
      const p = N(v.amount, tx('Amount'), { min: 0 }), r = N(v.rate, tx('Interest a year')), y = N(v.years, tx('Years'), { min: 0 })
      const i = (p * r * y) / 100
      const cur = v.cur || null
      return result({ answer: money(i, cur, L), value: cents(i), line: `Simple interest on ${given(p, cur, L)} at ${pct(r, L)} for ${plural(y, 'year', 'years', L)} = ${money(i, cur, L)}`, rows: [[tx('Total'), money(p + i, cur, L)]] })
    },
  },
  {
    id: 'savings', mode: 'money', name: tx('Savings and Investments'), about: tx('What saving or investing each month grows to, with what you start with.'),
    covers: ['Savings Calculator', 'Investment Calculator'],
    fields: [F.money('each', tx('Each month'), 500), F.pct('rate', tx('Return a year'), 5), F.num('years', tx('Years'), 10), F.money('start', tx('Starting amount'), '', { optional: true }), CUR_FIELD],
    examples: ['save 500 a month at 5% for 10 years', 'invest 10000 plus 300 a month at 7% for 20 years'],
    read(line) {
      const tk = said(line, ['save', 'saving', 'savings', 'invest', 'investing', 'investment'])
      if (!tk) return null
      const nums = tk.filter((x) => x.k === 'num')
      const rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!nums.length || !rate || !time) return null
      const monthly = nums.find((x, i) => { const j = tk.indexOf(x); return /^(a|per|each|every|\/)$/.test(tk[j + 1]?.w || '') || /month/.test(tk[j + 2]?.w || tk[j + 1]?.w || '') })
      const each = monthly || (nums.length === 1 ? nums[0] : nums[1])
      const start = nums.find((x) => x !== each)
      return { each: each.n, rate: rate.n, years: yrs(time), start: start?.n || '', cur: curOf(nums) || '' }
    },
    solve(v, { locale: L }) {
      const each = N(v.each, tx('Each month'), { min: 0 }), r = N(v.rate, tx('Return a year')), y = N(v.years, tx('Years'), { min: 0, max: 200 })
      const start = N(v.start, tx('Starting amount'), { min: 0, optional: true }) || 0
      const g = grow(start, r, Math.round(y * 12), { each, n: 12 })
      const cur = v.cur || null
      return result({ answer: money(g.value, cur, L), value: cents(g.value), line: `${given(each, cur, L)} a month${start ? ` plus ${money(start, cur, L)}` : ''} at ${pct(r, L)} for ${plural(y, 'year', 'years', L)} = ${money(g.value, cur, L)}`,
        rows: [[tx('Paid in'), money(g.put, cur, L)], [tx('Earned'), money(g.gain, cur, L)]], note: tx('Added at the end of each month, compounded monthly.') })
    },
  },
  {
    id: 'cd', mode: 'money', name: tx('CD'), about: tx('What a certificate of deposit is worth at the end of its term.'),
    covers: ['CD Calculator'],
    fields: [F.money('amount', tx('Deposit'), 10000), F.pct('rate', tx('APY'), 4.5), F.num('months', tx('Term (months)'), 12), CUR_FIELD],
    examples: ['cd 10000 4.5% 18 months'],
    read(line) {
      const tk = said(line, ['cd', 'certificate'])
      if (!tk) return null
      const amount = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!amount || !rate || !time) return null
      return { amount: amount.n, rate: rate.n, months: monthsOf(time), cur: amount.cur || '' }
    },
    solve(v, { locale: L }) {
      const p = N(v.amount, tx('Deposit'), { min: 0 }), apy = N(v.rate, tx('APY')), m = N(v.months, tx('Term (months)'), { min: 1 })
      const value = p * Math.pow(1 + apy / 100, m / 12)
      const cur = v.cur || null
      return result({ answer: money(value, cur, L), value: cents(value), line: `${given(p, cur, L)} at ${pct(apy, L)} APY for ${plural(m, 'month', 'months', L)} = ${money(value, cur, L)}`, rows: [[tx('Interest'), money(value - p, cur, L)]], note: tx('The APY counts compounding already.') })
    },
  },
  {
    id: 'cagr', mode: 'money', name: tx('CAGR'), about: tx('The steady yearly growth that takes a starting value to an ending one.'),
    covers: ['CAGR Calculator'],
    fields: [F.money('from', tx('Starting value'), 1200000), F.money('to', tx('Ending value'), 4800000), F.num('years', tx('Years'), 3)],
    examples: ['CAGR 1.2M to 4.8M in 3 years'],
    read(line) {
      const tk = said(line, ['cagr', 'growth'])
      if (!tk) return null
      const a = take(tk, 'num'), b = take(tk, 'num'), t = take(tk, 'time') || take(tk, 'num')
      if (!a || !b || !t) return null
      return { from: a.n, to: b.n, years: t.k === 'time' ? yrs(t) : t.n }
    },
    solve(v, { locale: L }) {
      const a = N(v.from, tx('Starting value'), { min: 1e-12 }), b = N(v.to, tx('Ending value'), { min: 0 }), y = N(v.years, tx('Years'), { min: 1e-9 })
      const g = (Math.pow(b / a, 1 / y) - 1) * 100
      return result({ answer: pct(g, L), value: g, unit: '%', line: `${shown(a, L)} to ${shown(b, L)} in ${plural(y, 'year', 'years', L)} = ${pct(g, L)} a year`, rows: [[tx('Grew'), `${upTo(b / a, 3, L)}×`], [tx('In all'), pct(((b - a) / a) * 100, L)]] })
    },
  },
  {
    id: 'stock-average', mode: 'money', name: tx('Average Share Price'), about: tx('The average price of shares bought at different prices.'),
    covers: ['Stock Average Calculator'],
    fields: [F.lines('lots', tx('Bought: how many, at what price'), '100 @ 50\n50 @ 45', { placeholder: tx('One a line: 100 @ 50') }), CUR_FIELD],
    examples: ['stock average 100 @ 50, 50 @ 45'],
    read(line) {
      const m = /^(?:stock |share )?(?:average|avg)(?: price| cost)?:?\s+(.+@.+)$/i.exec(String(line).trim())
      return m ? { lots: m[1].split(/\s*[,;]\s*|\s+and\s+/).join('\n'), cur: '' } : null
    },
    solve(v, { locale: L }) {
      let n = 0, cost = 0
      for (const [i, x] of String(v.lots || '').split(/\n/).map((s) => s.trim()).filter(Boolean).entries()) {
        const m = /^([\d.,]+k?)\s*(?:@|at|x|×|shares at)\s*[$€£₹]?\s*([\d.,]+)$/i.exec(x)
        if (!m) throw new Need(tx('Line {n}: how many, then the price (100 @ 50).'), { n: i + 1 })
        const q = N(m[1], tx('Shares')), p = N(m[2], tx('Price'))
        n += q; cost += q * p
      }
      if (!n) throw new Need(tx('Add what you bought: 100 @ 50.'))
      const avg = cost / n
      const cur = v.cur || null
      return result({ answer: money(avg, cur, L), value: roundTo(avg, 4), line: `${shown(n, L)} shares for ${money(cost, cur, L)} = ${money(avg, cur, L)} each`, rows: [[tx('Shares'), shown(n, L)], [tx('Cost'), money(cost, cur, L)]] })
    },
  },
  {
    id: 'inflation', mode: 'money', name: tx('Inflation'), about: tx('What prices become, and what money is worth, after years of inflation at a rate you give.'),
    covers: ['Inflation Calculator'],
    fields: [F.money('amount', tx('Amount'), 1000), F.pct('rate', tx('Inflation a year'), 3), F.num('years', tx('Years'), 10), CUR_FIELD],
    examples: ['1000 in 10 years at 3% inflation'],
    read(line) {
      const tk = said(line, ['inflation'])
      if (!tk) return null
      const amount = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!amount || !rate || !time) return null
      return { amount: amount.n, rate: rate.n, years: yrs(time), cur: amount.cur || '' }
    },
    solve(v, { locale: L }) {
      const p = N(v.amount, tx('Amount'), { min: 0 }), r = N(v.rate, tx('Inflation a year')), y = N(v.years, tx('Years'), { min: 0 })
      const later = p * Math.pow(1 + r / 100, y), worth = p / Math.pow(1 + r / 100, y)
      const cur = v.cur || null
      return result({ answer: money(later, cur, L), value: cents(later), line: `${given(p, cur, L)} today costs ${money(later, cur, L)} in ${plural(y, 'year', 'years', L)} at ${pct(r, L)}`,
        rows: [[tx('What it buys then, in today\'s money'), money(worth, cur, L)], [tx('Prices up by'), pct(((later - p) / p) * 100, L)]], note: tx('At the rate you give: past years\' real rates aren\'t kept here.') })
    },
  },
  {
    id: 'sip', mode: 'money', name: tx('SIP'), about: tx('What a monthly SIP grows to, paid at the start of each month.'),
    covers: ['SIP Calculator'],
    fields: [F.money('each', tx('Each month'), 5000), F.pct('rate', tx('Expected return a year'), 12), F.num('years', tx('Years'), 10), F.cur('INR')],
    examples: ['SIP 5000 12% 10 years'],
    read(line) {
      const tk = said(line, ['sip'])
      if (!tk) return null
      const each = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!each || !rate || !time) return null
      return { each: each.n, rate: rate.n, years: yrs(time), cur: each.cur || 'INR' }
    },
    solve(v, { locale: L }) {
      const p = N(v.each, tx('Each month'), { min: 0 }), r = N(v.rate, tx('Expected return a year')) / 1200, y = N(v.years, tx('Years'), { min: 0 })
      const n = Math.round(y * 12)
      const fv = r ? p * ((Math.pow(1 + r, n) - 1) / r) * (1 + r) : p * n
      const cur = v.cur || null
      return result({ answer: money(fv, cur, L, { whole: true }), value: Math.round(fv), line: `${money(p, cur, L, { whole: true })} a month at ${pct(r * 1200, L)} for ${plural(y, 'year', 'years', L)} = ${money(fv, cur, L, { whole: true })}`,
        rows: [[tx('Invested'), money(p * n, cur, L, { whole: true })], [tx('Returns'), money(fv - p * n, cur, L, { whole: true })]], note: tx('Returns aren\'t guaranteed: this is at the rate you give.') })
    },
  },
  {
    id: 'lumpsum', mode: 'money', name: tx('Lump Sum'), about: tx('What one sum invested now grows to at a yearly return.'),
    covers: ['Lumpsum Calculator'],
    fields: [F.money('amount', tx('Invested'), 100000), F.pct('rate', tx('Expected return a year'), 12), F.num('years', tx('Years'), 10), CUR_FIELD],
    examples: ['lumpsum 100000 12% 10 years'],
    read(line) {
      const tk = said(line, ['lumpsum', 'lump'])
      if (!tk) return null
      const amount = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!amount || !rate || !time) return null
      return { amount: amount.n, rate: rate.n, years: yrs(time), cur: amount.cur || '' }
    },
    solve(v, { locale: L }) {
      const p = N(v.amount, tx('Invested'), { min: 0 }), r = N(v.rate, tx('Expected return a year')), y = N(v.years, tx('Years'), { min: 0 })
      const fv = p * Math.pow(1 + r / 100, y)
      const cur = v.cur || null
      return result({ answer: money(fv, cur, L), value: cents(fv), line: `${given(p, cur, L)} at ${pct(r, L)} for ${plural(y, 'year', 'years', L)} = ${money(fv, cur, L)}`, rows: [[tx('Gain'), money(fv - p, cur, L)]] })
    },
  },
  {
    id: 'fd', mode: 'money', name: tx('Fixed Deposit'), about: tx('What a fixed deposit is worth at maturity, compounded every quarter as banks usually do.'),
    covers: ['FD Calculator'],
    fields: [F.money('amount', tx('Deposit'), 100000), F.pct('rate', tx('Interest a year'), 7), F.num('years', tx('Years'), 5), F.choice('n', tx('Compounded'), [['4', tx('Every quarter')], ['12', tx('Monthly')], ['2', tx('Every six months')], ['1', tx('Yearly')]]), F.cur('INR')],
    examples: ['FD 100000 7% 5 years'],
    read(line) {
      const tk = said(line, ['fd', 'deposit'])
      if (!tk) return null
      const amount = take(tk, 'num'), rate = take(tk, 'pct'), time = take(tk, 'time')
      if (!amount || !rate || !time) return null
      return { amount: amount.n, rate: rate.n, years: yrs(time), n: '4', cur: amount.cur || 'INR' }
    },
    solve(v, { locale: L }) {
      const p = N(v.amount, tx('Deposit'), { min: 0 }), r = N(v.rate, tx('Interest a year')), y = N(v.years, tx('Years'), { min: 0 }), n = Number(v.n || 4)
      const fv = p * Math.pow(1 + r / 100 / n, n * y)
      const cur = v.cur || null
      return result({ answer: money(fv, cur, L), value: cents(fv), line: `${given(p, cur, L)} at ${pct(r, L)} for ${plural(y, 'year', 'years', L)} = ${money(fv, cur, L)}`, rows: [[tx('Interest'), money(fv - p, cur, L)]] })
    },
  },
  {
    id: 'gratuity', mode: 'money', name: tx('Gratuity'), about: tx('India\'s gratuity under the Payment of Gratuity Act: 15 days\' pay for each year of service.'),
    covers: ['Gratuity Calculator'],
    fields: [F.money('salary', tx('Last monthly pay (basic and DA)'), 50000), F.num('years', tx('Years of service'), 10), F.cur('INR')],
    examples: ['gratuity 50000 salary 10 years'],
    read(line) {
      const tk = said(line, ['gratuity'])
      if (!tk) return null
      const salary = take(tk, 'num'), time = take(tk, 'time') || take(tk, 'num')
      if (!salary || !time) return null
      return { salary: salary.n, years: time.k === 'time' ? yrs(time) : time.n, cur: salary.cur || 'INR' }
    },
    solve(v, { locale: L }) {
      const s = N(v.salary, tx('Last monthly pay (basic and DA)'), { min: 0 }), y = N(v.years, tx('Years of service'), { min: 0 })
      // A part year over six months counts as a whole one.
      const counted = Math.floor(y) + (y - Math.floor(y) > 0.5 ? 1 : 0)
      const g = (s * 15 * counted) / 26
      const cur = v.cur || null
      return result({ answer: money(g, cur, L), value: cents(g), line: `${given(s, cur, L)} × 15/26 × ${counted} years = ${money(g, cur, L)}`, rows: [[tx('Years counted'), shown(counted, L)], y < 5 && [tx('Note'), tx('It\'s due after 5 years of service.')]], note: tx('The Act caps what\'s tax-free; check the current limit.') })
    },
  },
  {
    id: 'retirement', mode: 'money', name: tx('Retirement'), about: tx('What your savings come to when you retire, and the monthly income they could pay.'),
    covers: ['Retirement Calculator'],
    fields: [F.num('age', tx('Age now'), 30), F.num('retire', tx('Retiring at'), 60), F.money('have', tx('Saved so far'), 50000), F.money('each', tx('Saving each month'), 1000), F.pct('rate', tx('Return a year'), 7), F.num('last', tx('Years it should last'), 25), CUR_FIELD],
    examples: ['retirement age 30 retire 60 have 50000 save 1000 7%'],
    read(line) {
      const s = String(line).toLowerCase()
      if (!/^retire/.test(s)) return null
      const grab = (re) => { const m = re.exec(s); return m ? m[1].replace(/,/g, '') : '' }
      const v = { age: grab(/age (\d+)/), retire: grab(/retire(?:ment)?(?: at)? (\d+)/), have: grab(/(?:have|saved) [$€£₹]?([\d,.]+k?)/), each: grab(/(?:save|saving) [$€£₹]?([\d,.]+k?)/), rate: grab(/([\d.]+)%/), last: grab(/last (\d+)/) || 25, cur: '' }
      return v.age && v.retire && v.rate ? v : null
    },
    solve(v, { locale: L }) {
      const age = N(v.age, tx('Age now'), { min: 0 }), at = N(v.retire, tx('Retiring at'), { min: 0 }), have = N(v.have, tx('Saved so far'), { min: 0, optional: true }) || 0
      const each = N(v.each, tx('Saving each month'), { min: 0, optional: true }) || 0, r = N(v.rate, tx('Return a year')), last = N(v.last, tx('Years it should last'), { min: 1 })
      if (at <= age) throw new Need(tx('Retiring at needs to be after your age now.'))
      const g = grow(have, r, Math.round((at - age) * 12), { each, n: 12 })
      const income = payment(g.value, r / 1200, Math.round(last * 12))
      const cur = v.cur || null
      return result({ answer: money(g.value, cur, L), value: cents(g.value), line: `At ${at}: ${money(g.value, cur, L)}, about ${money(income, cur, L)} a month for ${last} years`,
        rows: [[tx('Monthly income'), money(income, cur, L)], [tx('Paid in'), money(g.put, cur, L)], [tx('Growth'), money(g.gain, cur, L)]], note: tx('In money of the day, at the return you give; inflation isn\'t taken off.') })
    },
  },
  {
    id: 'tip', mode: 'money', name: tx('Tip and Split'), about: tx('The tip on a bill, the total, and each person\'s share.'),
    covers: ['Tip Calculator'],
    fields: [F.money('bill', tx('Bill'), 142), F.pct('tip', tx('Tip'), 18), F.num('people', tx('People'), 1, { min: 1 }), CUR_FIELD],
    examples: ['18% tip on $142 for 4', 'tip 20% 85.50 split 3'],
    read(line) {
      const tk = said(line, ['tip', 'tips', 'gratuity'])
      if (!tk) return null
      const tip = take(tk, 'pct'), bill = take(tk, 'num'), people = take(tk, 'num')
      if (!tip || !bill || /gratuity/.test(String(line).toLowerCase()) && !/tip/.test(String(line).toLowerCase())) return null
      return { bill: bill.n, tip: tip.n, people: people?.n || 1, cur: bill.cur || '' }
    },
    solve(v, { locale: L }) {
      const b = N(v.bill, tx('Bill'), { min: 0 }), t = N(v.tip, tx('Tip'), { min: 0 }), n = N(v.people, tx('People'), { min: 1, whole: true })
      const tip = cents((b * t) / 100), total = cents(b + tip), each = total / n
      const cur = v.cur || null
      const answer = n > 1 ? `${money(each, cur, L)} each` : money(total, cur, L)
      return result({ answer, value: cents(n > 1 ? each : total), line: `${pct(t, L)} tip on ${given(b, cur, L)}${n > 1 ? ` for ${n}` : ''} = ${answer}`, rows: [[tx('Tip'), money(tip, cur, L)], [tx('Total'), money(total, cur, L)], n > 1 && Math.ceil(roundTo(each * 100, 6)) / 100 !== cents(each) && [tx('Each, rounded up'), money(Math.ceil(roundTo(each * 100, 6)) / 100, cur, L)]] })
    },
  },
]

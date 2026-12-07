// Business and SaaS sums: margin, markup, break-even, GST and VAT, discounts, sales tax at a rate
// you give, salary to hourly, a freelance rate, late fees, ROI, commission, gross profit, payment
// fees, MRR and ARR, LTV and CAC, churn, revenue ahead, runway, an A/B test, RICE, NPS, seat
// pricing, the Rule of 40 and quick ratio, a valuation, the customers to break even, and a social
// post's engagement rate.
import { tx, norm, tokens, take, has, curOf, monthsOf, money, shown, upTo, pct, plural, result, why, F, N, Need, roundTo, cents } from './num.js'
import { today, dayNo, fromNo, dateText } from './dates.js'

const said = (line, words) => { const tk = tokens(line); return tk && has(tk, ...words) ? tk : null }
const CUR = F.cur()
const M = (n, v, L, o) => money(n, v.cur || null, L, o)
// An amount as it was given: 100 rather than 100.00.
const G = (n, v, L) => money(n, v.cur || null, L, { whole: Number.isInteger(n) })
// The normal distribution's tail (for an A/B test), from erf (Abramowitz and Stegun 7.1.26, to 1.5e-7).
const erf = (x) => { const s = Math.sign(x); x = Math.abs(x); const t = 1 / (1 + 0.3275911 * x); const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return s * y }
export const normalCdf = (z) => 0.5 * (1 + erf(z / Math.SQRT2))

export const CALCS = [
  {
    id: 'margin', mode: 'business', name: tx('Profit Margin'), about: tx('Profit and margin from what something costs and what it sells for.'),
    covers: ['Profit Margin Calculator'],
    fields: [F.money('cost', tx('Cost'), 60), F.money('price', tx('Price'), 100), CUR],
    examples: ['margin cost 60 price 100'],
    read(line) {
      const tk = said(line, ['margin'])
      if (!tk || has(tk, 'gross') || !/^(?:profit )?margin\b/.test(norm(line))) return null
      const a = take(tk, 'num'), b = take(tk, 'num')
      if (!a || !b) return null
      const costFirst = tokens(line).findIndex((x) => x.w === 'cost') < tokens(line).findIndex((x) => x.w === 'price') || !has(tokens(line), 'cost', 'price')
      return costFirst ? { cost: a.n, price: b.n, cur: curOf([a, b]) || '' } : { cost: b.n, price: a.n, cur: curOf([a, b]) || '' }
    },
    solve(v, { locale: L }) {
      const c = N(v.cost, tx('Cost'), { min: 0 }), p = N(v.price, tx('Price'), { min: 0.0001 })
      const m = ((p - c) / p) * 100
      return result({ answer: pct(m, L), value: roundTo(m, 4), unit: '%', line: `Selling at ${G(p, v, L)} for ${G(c, v, L)} = ${pct(m, L)} margin`, rows: [[tx('Profit'), M(p - c, v, L)], [tx('Markup'), pct(c ? ((p - c) / c) * 100 : NaN, L)]] })
    },
  },
  {
    id: 'markup', mode: 'business', name: tx('Markup'), about: tx('The price from a cost and a markup, or the markup from a cost and price.'),
    covers: ['Markup Calculator'],
    fields: [F.money('cost', tx('Cost'), 60), F.pct('markup', tx('Markup'), 40, { optional: true }), F.money('price', tx('Or the price'), '', { optional: true }), CUR],
    examples: ['markup 40% on 60', 'markup cost 60 price 90'],
    read(line) {
      const tk = said(line, ['markup', 'mark'])
      if (!tk) return null
      const p = take(tk, 'pct'), a = take(tk, 'num'), b = take(tk, 'num')
      if (!a || (!p && !b)) return null
      return { cost: a.n, markup: p?.n ?? '', price: b?.n ?? '', cur: curOf([a, b].filter(Boolean)) || '' }
    },
    solve(v, { locale: L }) {
      const c = N(v.cost, tx('Cost'), { min: 0 })
      const mu = N(v.markup, tx('Markup'), { optional: true }), price = N(v.price, tx('Or the price'), { optional: true })
      if (mu == null && price == null) throw new Need(tx('Give the markup or the price.'))
      if (mu != null) { const p = c * (1 + mu / 100); return result({ answer: M(p, v, L), value: cents(p), line: `${G(c, v, L)} + ${pct(mu, L)} markup = ${G(p, v, L)}`, rows: [[tx('Profit'), M(p - c, v, L)], [tx('Margin'), pct(((p - c) / p) * 100, L)]] }) }
      if (!c) throw new Need(tx('Cost needs to be above nought for a markup.'))
      const m = ((price - c) / c) * 100
      return result({ answer: pct(m, L), value: roundTo(m, 4), line: `${G(c, v, L)} to ${G(price, v, L)} = ${pct(m, L)} markup`, rows: [[tx('Margin'), pct(((price - c) / price) * 100, L)]] })
    },
  },
  {
    id: 'break-even', mode: 'business', name: tx('Break-Even'), about: tx('How many you need to sell to cover your fixed costs.'),
    covers: ['Break-even Calculator'],
    fields: [F.money('fixed', tx('Fixed costs'), 10000), F.money('price', tx('Price each'), 50), F.money('variable', tx('Cost each'), 30), CUR],
    examples: ['break even fixed 10000 price 50 cost 30'],
    read(line) {
      const s = norm(line)
      if (!/^break[- ]?even/.test(s) || /customers?/.test(s)) return null
      const n = tokens(line).filter((x) => x.k === 'num')
      return n.length === 3 ? { fixed: n[0].n, price: n[1].n, variable: n[2].n, cur: curOf(n) || '' } : null
    },
    solve(v, { locale: L }) {
      const f = N(v.fixed, tx('Fixed costs'), { min: 0 }), p = N(v.price, tx('Price each'), { min: 0 }), c = N(v.variable, tx('Cost each'), { min: 0 })
      if (p <= c) return why(tx('Each one sells for no more than it costs, so it never breaks even.'))
      const units = f / (p - c)
      return result({ answer: plural(Math.ceil(units), 'unit', 'units', L), value: Math.ceil(units), line: `Break-even: ${shown(Math.ceil(units), L)} units (${M(Math.ceil(units) * p, v, L)} of sales)`, rows: [[tx('Exactly'), shown(units, L)], [tx('Each one adds'), M(p - c, v, L)], [tx('Sales needed'), M(units * p, v, L)]] })
    },
  },
  {
    id: 'gst', mode: 'business', name: tx('GST and VAT'), about: tx('Tax added to a price, or taken out of a price that includes it, at the rate you give.'),
    covers: ['GST / VAT Calculator', 'Sales Tax Calculator'],
    fields: [F.money('amount', tx('Amount'), 1000), F.pct('rate', tx('Rate'), 18), F.choice('way', tx('The amount'), [['add', tx('Before tax: add it')], ['remove', tx('Includes tax: take it out')]]), CUR],
    examples: ['add 18% gst to 1000', 'remove 20% vat from 120', '8.875% sales tax on 50'],
    read(line) {
      const s = norm(line)
      const tk = said(line, ['gst', 'vat', 'tax', 'hst', 'pst'])
      if (!tk || /income|capital|paycheck|salary|payroll/.test(s)) return null
      const rate = take(tk, 'pct'), amount = take(tk, 'num')
      if (!rate || !amount) return null
      const way = /remove|exclusive of|ex(?:cl)?\.?\b|take out|minus|less|from|incl|including|inclusive/.test(s) && !/^add|plus/.test(s) && !/ on /.test(s) ? 'remove' : 'add'
      return { amount: amount.n, rate: rate.n, way, cur: amount.cur || '' }
    },
    solve(v, { locale: L }) {
      const a = N(v.amount, tx('Amount'), { min: 0 }), r = N(v.rate, tx('Rate'), { min: 0 })
      if (v.way === 'remove') { const net = a / (1 + r / 100); return result({ answer: M(net, v, L), value: cents(net), line: `${G(a, v, L)} with ${pct(r, L)} tax in it: ${M(net, v, L)} before tax`, rows: [[tx('Tax in it'), M(a - net, v, L)]] }) }
      const tax = (a * r) / 100
      return result({ answer: M(a + tax, v, L), value: cents(a + tax), line: `${G(a, v, L)} + ${pct(r, L)} tax = ${M(a + tax, v, L)}`, rows: [[tx('Tax'), M(tax, v, L)], r === 18 || r === 28 || r === 12 || r === 5 ? [tx('Split as CGST and SGST'), `${M(tax / 2, v, L)} each`] : null] })
    },
  },
  {
    id: 'discount', mode: 'business', name: tx('Discount'), about: tx('A price with a percentage off, and what you save; or the percentage off from two prices.'),
    covers: ['Discount Calculator'],
    fields: [F.money('price', tx('Price'), 80), F.pct('off', tx('Percent off'), 25, { optional: true }), F.money('now', tx('Or the price now'), '', { optional: true }), CUR],
    examples: ['25% off 80', '80 less 25%', '30% off then 10% off 200'],
    read(line) {
      const s = norm(line)
      let m = /^([\d.]+)% off(?: then| and| plus)? ([\d.]+)% off (?:of )?[$€£₹]?([\d,.]+)$/.exec(s)
      if (m) return { price: m[3], off: 100 - (100 - Number(m[1])) * (1 - Number(m[2]) / 100), now: '', cur: '', stacked: `${m[1]}% then ${m[2]}%` }
      const tk = said(line, ['off', 'discount', 'sale', 'less'])
      if (!tk || /tax|gst|vat|freelance|weeks? off|days? off|seats?|users|licen[cs]es|yearly|annual/.test(s)) return null
      const p = take(tk, 'pct'), price = take(tk, 'num'), now = take(tk, 'num')
      if (!price || (!p && !now)) return null
      return { price: price.n, off: p?.n ?? '', now: now?.n ?? '', cur: curOf([price, now].filter(Boolean)) || '' }
    },
    solve(v, { locale: L }) {
      const p = N(v.price, tx('Price'), { min: 0 })
      const off = N(v.off, tx('Percent off'), { optional: true, max: 100 }), now = N(v.now, tx('Or the price now'), { optional: true })
      if (off == null && now == null) throw new Need(tx('Give the percentage off, or the price now.'))
      if (off != null) { const n = p * (1 - off / 100); return result({ answer: M(n, v, L), value: cents(n), line: `${v.stacked || pct(off, L)} off ${G(p, v, L)} = ${M(n, v, L)}`, rows: [[tx('You save'), M(p - n, v, L)], v.stacked && [tx('In all'), `${pct(off, L)} off`]] }) }
      if (!p) throw new Need(tx('Price needs to be above nought.'))
      const o = ((p - now) / p) * 100
      return result({ answer: `${pct(o, L)} off`, value: roundTo(o, 4), line: `${G(p, v, L)} to ${M(now, v, L)} = ${pct(o, L)} off`, rows: [[tx('You save'), M(p - now, v, L)]] })
    },
  },
  {
    id: 'salary', mode: 'business', name: tx('Salary and Hourly'), about: tx('A yearly salary as an hourly rate, or an hourly rate as a salary (before tax).'),
    covers: ['Salary to Hourly Calculator'],
    fields: [F.money('amount', tx('Pay'), 85000), F.choice('per', tx('Given'), [['year', tx('A year')], ['hour', tx('An hour')], ['month', tx('A month')]]), F.num('hours', tx('Hours a week'), 40), F.num('weeks', tx('Weeks worked a year'), 52), CUR],
    examples: ['salary 85000 to hourly', '$40/hr to yearly', '6000 a month to hourly'],
    read(line) {
      const s = norm(line)
      const tk = tokens(line)
      if (!tk) return null
      const a = tk.find((x) => x.k === 'num')
      if (!a) return null
      if (/(?:\/|per |an |a )(?:hr|hour)|hourly rate/.test(s) && /year|annual|salary|month/.test(s)) return { amount: a.n, per: 'hour', hours: 40, weeks: 52, cur: a.cur || '' }
      if (/(?:\/|per |a )month|monthly/.test(s) && /hour|hourly/.test(s)) return { amount: a.n, per: 'month', hours: 40, weeks: 52, cur: a.cur || '' }
      if (/salary|annual|a year|per year|\/yr|\/year/.test(s) && /hour|hourly/.test(s)) return { amount: a.n, per: 'year', hours: 40, weeks: 52, cur: a.cur || '' }
      return null
    },
    solve(v, { locale: L }) {
      const a = N(v.amount, tx('Pay'), { min: 0 }), h = N(v.hours, tx('Hours a week'), { min: 0.1, max: 168 }), w = N(v.weeks, tx('Weeks worked a year'), { min: 0.1, max: 52.18 })
      const year = v.per === 'hour' ? a * h * w : v.per === 'month' ? a * 12 : a
      const hour = year / (h * w)
      const answer = v.per === 'hour' ? `${M(year, v, L)} a year` : `${M(hour, v, L)} an hour`
      return result({ answer, value: cents(v.per === 'hour' ? year : hour), line: `${G(a, v, L)} ${v.per === 'hour' ? 'an hour' : v.per === 'month' ? 'a month' : 'a year'} = ${answer}`, rows: [[tx('A year'), M(year, v, L)], [tx('A month'), M(year / 12, v, L)], [tx('A week'), M(year / w, v, L)], [tx('A day'), M(year / w / 5, v, L)], [tx('An hour'), M(hour, v, L)]], note: tx('Before tax, at the hours and weeks given.') })
    },
  },
  {
    id: 'freelance', mode: 'business', name: tx('Freelance Rate'), about: tx('The hourly rate that earns what you want after costs, for the hours you can bill.'),
    covers: ['Freelance Hourly Rate Calculator'],
    fields: [F.money('income', tx('Income you want a year'), 100000), F.money('costs', tx('Costs a year'), 15000), F.num('hours', tx('Billable hours a week'), 25), F.num('weeks', tx('Weeks off a year'), 6), CUR],
    examples: ['freelance rate 100000 costs 15000 25 hours 6 weeks off'],
    read(line) {
      const s = norm(line)
      if (!/^freelance/.test(s)) return null
      const grab = (re) => (re.exec(s) || [])[1]
      const tk = tokens(line).filter((x) => x.k === 'num')
      return tk.length ? { income: tk[0].n, costs: grab(/costs?\s*[$€£₹]?([\d,.]+k?)/) || 0, hours: grab(/([\d.]+)\s*(?:billable )?hours/) || 25, weeks: grab(/([\d.]+)\s*weeks? off/) || 6, cur: tk[0].cur || '' } : null
    },
    solve(v, { locale: L }) {
      const inc = N(v.income, tx('Income you want a year'), { min: 0 }), costs = N(v.costs, tx('Costs a year'), { min: 0, optional: true }) || 0
      const h = N(v.hours, tx('Billable hours a week'), { min: 1 }), off = N(v.weeks, tx('Weeks off a year'), { min: 0, max: 51 })
      const hours = h * (52 - off)
      const rate = (inc + costs) / hours
      return result({ answer: `${M(rate, v, L)} an hour`, value: cents(rate), line: `${M(inc + costs, v, L)} over ${shown(hours, L)} billable hours = ${M(rate, v, L)} an hour`, rows: [[tx('Billable hours a year'), shown(hours, L)], [tx('A day (8 hours)'), M(rate * 8, v, L)]], note: tx('Before tax: add what you set aside for it to the income.') })
    },
  },
  {
    id: 'late-fee', mode: 'business', name: tx('Late Payment Fee'), about: tx('Interest on an overdue invoice at a monthly or yearly rate, by the day.'),
    covers: ['Late Payment Fee Calculator'],
    fields: [F.money('amount', tx('Invoice'), 2000), F.pct('rate', tx('Rate'), 1.5), F.choice('per', tx('The rate is'), [['month', tx('A month')], ['year', tx('A year')]]), F.num('days', tx('Days late'), 45), F.money('flat', tx('Flat fee'), '', { optional: true }), CUR],
    examples: ['late fee 1.5% a month on 2000 for 45 days'],
    read(line) {
      const s = norm(line)
      if (!/late/.test(s)) return null
      const tk = tokens(line)
      const rate = take(tk, 'pct'), time = take(tk, 'time'), amount = take(tk, 'num')
      if (!rate || !amount || !time) return null
      return { amount: amount.n, rate: rate.n, per: /year|annual|p\.?a/.test(s) ? 'year' : 'month', days: time.unit === 'd' ? time.n : monthsOf(time) * 30.4375, flat: '', cur: amount.cur || '' }
    },
    solve(v, { locale: L }) {
      const a = N(v.amount, tx('Invoice'), { min: 0 }), r = N(v.rate, tx('Rate'), { min: 0 }), d = N(v.days, tx('Days late'), { min: 0 })
      const flat = N(v.flat, tx('Flat fee'), { min: 0, optional: true }) || 0
      const yearly = v.per === 'year' ? r : r * 12
      const fee = cents((a * yearly * d) / 36500) + flat
      return result({ answer: M(fee, v, L), value: cents(fee), line: `${G(a, v, L)}, ${shown(d, L)} days late at ${pct(r, L)} a ${v.per || 'month'} = ${M(fee, v, L)}`, rows: [[tx('Now due'), M(a + fee, v, L)], [tx('A day'), M((a * yearly) / 36500, v, L)]] })
    },
  },
  {
    id: 'roi', mode: 'business', name: tx('ROI'), about: tx('Return on investment, and the yearly rate when you say how long.'),
    covers: ['ROI Calculator'],
    fields: [F.money('cost', tx('Invested'), 1000), F.money('back', tx('Got back'), 1500), F.num('years', tx('Over (years)'), '', { optional: true }), CUR],
    examples: ['roi 1000 to 1500', 'roi 1000 to 1500 over 3 years'],
    read(line) {
      const tk = said(line, ['roi', 'return'])
      if (!tk) return null
      const a = take(tk, 'num'), b = take(tk, 'num'), t = take(tk, 'time')
      if (!a || !b) return null
      return { cost: a.n, back: b.n, years: t ? monthsOf(t) / 12 : '', cur: curOf([a, b]) || '' }
    },
    solve(v, { locale: L }) {
      const c = N(v.cost, tx('Invested'), { min: 0.0001 }), b = N(v.back, tx('Got back'), { min: 0 }), y = N(v.years, tx('Over (years)'), { min: 0.0001, optional: true })
      const r = ((b - c) / c) * 100
      return result({ answer: pct(r, L), value: roundTo(r, 4), line: `${G(c, v, L)} to ${G(b, v, L)} = ${pct(r, L)} ROI`, rows: [[tx('Gain'), M(b - c, v, L)], y && [tx('A year'), pct((Math.pow(b / c, 1 / y) - 1) * 100, L)]] })
    },
  },
  {
    id: 'commission', mode: 'business', name: tx('Commission'), about: tx('Commission on sales at a rate, with a base salary if there is one.'),
    covers: ['Commission Calculator'],
    fields: [F.money('sales', tx('Sales'), 50000), F.pct('rate', tx('Commission'), 5), F.money('base', tx('Base pay'), '', { optional: true }), CUR],
    examples: ['5% commission on 50000'],
    read(line) {
      const tk = said(line, ['commission'])
      if (!tk) return null
      const r = take(tk, 'pct'), s = take(tk, 'num'), b = take(tk, 'num')
      if (!r || !s) return null
      return { sales: s.n, rate: r.n, base: b?.n || '', cur: s.cur || '' }
    },
    solve(v, { locale: L }) {
      const s = N(v.sales, tx('Sales'), { min: 0 }), r = N(v.rate, tx('Commission'), { min: 0 }), base = N(v.base, tx('Base pay'), { min: 0, optional: true }) || 0
      const c = (s * r) / 100
      return result({ answer: M(c, v, L), value: cents(c), line: `${pct(r, L)} of ${G(s, v, L)} = ${G(c, v, L)}`, rows: [base && [tx('With base pay'), M(base + c, v, L)]] })
    },
  },
  {
    id: 'gross-profit', mode: 'business', name: tx('Gross Profit'), about: tx('Revenue less the cost of what was sold, and the gross margin.'),
    covers: ['Gross Profit Calculator'],
    fields: [F.money('revenue', tx('Revenue'), 250000), F.money('cogs', tx('Cost of goods sold'), 140000), CUR],
    examples: ['gross profit revenue 250000 cogs 140000'],
    read(line) {
      const tk = said(line, ['gross'])
      if (!tk) return null
      const a = take(tk, 'num'), b = take(tk, 'num')
      return a && b ? { revenue: a.n, cogs: b.n, cur: curOf([a, b]) || '' } : null
    },
    solve(v, { locale: L }) {
      const r = N(v.revenue, tx('Revenue'), { min: 0 }), c = N(v.cogs, tx('Cost of goods sold'), { min: 0 })
      return result({ answer: M(r - c, v, L), value: cents(r - c), line: `${G(r, v, L)} − ${G(c, v, L)} = ${M(r - c, v, L)} gross profit`, rows: [[tx('Gross margin'), r ? pct(((r - c) / r) * 100, L) : '—']] })
    },
  },
  {
    id: 'payment-fee', mode: 'saas', name: tx('Payment Fees'), about: tx('What a card processor keeps (a percentage and a fixed fee), and what to charge to receive an amount.'),
    covers: ['Payment Fee Calculator'],
    fields: [F.money('amount', tx('Amount'), 100), F.pct('rate', tx('Percentage fee'), 2.9), F.money('fixed', tx('Fixed fee'), 0.3), CUR],
    examples: ['fee on 100 at 2.9% + 0.30', 'stripe fee 100'],
    read(line) {
      const s = norm(line)
      if (!/\bfees?\b|\bstripe\b|\bpaypal\b/.test(s) || /late/.test(s)) return null
      const tk = tokens(line)
      const r = take(tk, 'pct'), a = take(tk, 'num'), f = take(tk, 'num')
      if (!a) return null
      return { amount: a.n, rate: r?.n ?? 2.9, fixed: f?.n ?? 0.3, cur: a.cur || '' }
    },
    solve(v, { locale: L }) {
      const a = N(v.amount, tx('Amount'), { min: 0 }), r = N(v.rate, tx('Percentage fee'), { min: 0, max: 99 }), f = N(v.fixed, tx('Fixed fee'), { min: 0 })
      const fee = cents((a * r) / 100 + f)
      const charge = cents((a + f) / (1 - r / 100))
      return result({ answer: `${M(fee, v, L)} fee`, value: fee, line: `${pct(r, L)} + ${G(f, v, L)} on ${G(a, v, L)} = ${M(fee, v, L)}; you get ${M(a - fee, v, L)}`, rows: [[tx('You get'), M(a - fee, v, L)], [tx('To get the whole amount, charge'), M(charge, v, L)]], note: tx('2.9% + 30¢ is a common card rate; put in your own.') })
    },
  },
  {
    id: 'mrr', mode: 'saas', name: tx('MRR and ARR'), about: tx('Monthly and yearly recurring revenue from customers and what each pays.'),
    covers: ['MRR / ARR Calculator'],
    fields: [F.num('customers', tx('Customers'), 120), F.money('arpu', tx('Each pays a month'), 49), CUR],
    examples: ['mrr 120 customers at 49'],
    read(line) {
      const tk = said(line, ['mrr', 'arr'])
      if (!tk || has(tk, 'churn', 'quick') || !/^(?:mrr|arr)\b/.test(norm(line))) return null
      const a = take(tk, 'num'), b = take(tk, 'num')
      return a && b ? { customers: a.n, arpu: b.n, cur: curOf([a, b]) || '' } : null
    },
    solve(v, { locale: L }) {
      const n = N(v.customers, tx('Customers'), { min: 0 }), p = N(v.arpu, tx('Each pays a month'), { min: 0 })
      return result({ answer: `${M(n * p, v, L)} MRR`, value: cents(n * p), line: `${shown(n, L)} × ${G(p, v, L)} = ${M(n * p, v, L)} MRR, ${M(n * p * 12, v, L)} ARR`, rows: [[tx('ARR'), M(n * p * 12, v, L)]] })
    },
  },
  {
    id: 'ltv', mode: 'saas', name: tx('LTV and CAC'), about: tx('What a customer is worth over their life, what one costs to win, and the ratio.'),
    covers: ['LTV & CAC Calculator'],
    fields: [F.money('arpu', tx('Revenue a customer a month'), 49), F.pct('margin', tx('Gross margin'), 80), F.pct('churn', tx('Churn a month'), 3), F.money('spend', tx('Sales and marketing spend'), 20000, { optional: true }), F.num('won', tx('Customers won with it'), 50, { optional: true }), CUR],
    examples: ['ltv 49 a month 80% margin 3% churn cac 400'],
    read(line) {
      const s = norm(line)
      if (!/^ltv|lifetime value/.test(s)) return null
      const grab = (re) => (re.exec(s) || [])[1]
      const arpu = grab(/(?:ltv|value)\s*[$€£₹]?([\d,.]+)/), margin = grab(/([\d.]+)%\s*(?:gross )?margin/), churn = grab(/([\d.]+)%\s*churn/), cac = grab(/cac\s*[$€£₹]?([\d,.]+)/)
      return arpu && churn ? { arpu, margin: margin || 100, churn, spend: cac || '', won: cac ? 1 : '', cur: '' } : null
    },
    solve(v, { locale: L }) {
      const a = N(v.arpu, tx('Revenue a customer a month'), { min: 0 }), m = N(v.margin, tx('Gross margin'), { min: 0, max: 100 }), c = N(v.churn, tx('Churn a month'), { min: 0.0001, max: 100 })
      const spend = N(v.spend, tx('Sales and marketing spend'), { min: 0, optional: true }), won = N(v.won, tx('Customers won with it'), { min: 1, optional: true })
      const ltv = (a * (m / 100)) / (c / 100)
      const cac = spend != null && won ? spend / won : null
      return result({ answer: `${M(ltv, v, L)} LTV`, value: cents(ltv), line: `LTV ${M(ltv, v, L)}${cac ? `, CAC ${M(cac, v, L)}, ${upTo(ltv / cac, 1, L)}:1` : ''}`, rows: [[tx('Average life'), `${upTo(100 / c, 1, L)} months`], cac && [tx('CAC'), M(cac, v, L)], cac && [tx('LTV:CAC'), `${upTo(ltv / cac, 1, L)}:1 (3:1 is the usual aim)`], cac && [tx('Months to earn back CAC'), upTo(cac / (a * (m / 100)), 1, L)]] })
    },
  },
  {
    id: 'mrr-arr', mode: 'saas', name: tx('MRR to ARR'), about: tx('Monthly recurring revenue as yearly, or yearly as monthly.'),
    covers: [],
    fields: [F.money('x', tx('Amount'), 12000), F.choice('from', tx('It\'s'), [['mrr', tx('MRR')], ['arr', tx('ARR')]]), CUR],
    examples: ['mrr 12k to arr', 'arr 2.4M to mrr', 'mrr $12,000'],
    // "mrr 12k to arr", "arr 2.4M in mrr", "mrr $12,000": one amount (customers and a price are MRR and ARR's).
    read(line) {
      const m = /^(mrr|arr)\b(.*?)(?:\s+(?:to|in|into|as)\s+(mrr|arr))?$/.exec(norm(line))
      if (!m || m[1] === m[3]) return null
      const tk = tokens(m[2])
      if (!tk || tk.length !== 1 || tk[0].k !== 'num') return null
      return { x: tk[0].n, from: m[1], cur: tk[0].cur || '' }
    },
    solve(v, { locale: L }) {
      const x = N(v.x, tx('Amount'), { min: 0 })
      const yearly = v.from === 'arr' ? x : x * 12
      const [a, b] = v.from === 'arr' ? ['ARR', 'MRR'] : ['MRR', 'ARR']
      const out = v.from === 'arr' ? x / 12 : x * 12
      const o = G(cents(out), v, L)
      return result({ answer: `${o} ${b}`, value: cents(out), line: `${G(x, v, L)} ${a} = ${o} ${b}`, rows: [[tx('A week'), M(yearly / 52, v, L)], [tx('A day'), M(yearly / 365, v, L)]], copy: o })
    },
  },
  {
    id: 'ltv-cac', mode: 'saas', name: tx('LTV:CAC Ratio'), about: tx('What a customer is worth against what one costs to win; 3× or more is healthy.'),
    covers: [],
    fields: [F.money('ltv', tx('Lifetime value (LTV)'), 2400), F.money('cac', tx('Cost to win one (CAC)'), 600), CUR],
    examples: ['ltv 2400 cac 600', 'ltv:cac 3600 900'],
    // "ltv 2400 cac 600", "ltv:cac 3600 900", "ltv to cac 2400 600": two amounts.
    read(line) {
      const s = norm(line)
      if (!/^ltv\b/.test(s) || !/\bcac\b/.test(s)) return null
      const tk = tokens(s.replace(/\b(?:ltv|cac|ratio|to)\b|[:/]/g, ' '))
      if (!tk || tk.length !== 2 || tk.some((x) => x.k !== 'num')) return null
      return { ltv: tk[0].n, cac: tk[1].n, cur: curOf(tk) || '' }
    },
    solve(v, { locale: L }) {
      const ltv = N(v.ltv, tx('Lifetime value (LTV)'), { min: 0 }), cac = N(v.cac, tx('Cost to win one (CAC)'), { min: 0.01 })
      const r = ltv / cac
      const note = r >= 3 ? tx('Healthy: an LTV:CAC of 3× or more is the usual aim.') : r >= 1 ? tx('Under the usual aim: an LTV:CAC is healthy at 3× or more.') : tx('Each customer costs more to win than they bring in: healthy is 3× or more.')
      return result({ answer: `${upTo(r, 2, L)}×`, value: roundTo(r, 4), line: `LTV ${G(ltv, v, L)} ÷ CAC ${G(cac, v, L)} = ${upTo(r, 2, L)}×`, rows: [[tx('CAC as a share of LTV'), pct((cac / ltv) * 100, L, 1)], [tx('Left after CAC'), M(ltv - cac, v, L)]], note, copy: `${upTo(r, 2, 'en-US')}x` })
    },
  },
  {
    id: 'churn', mode: 'saas', name: tx('Churn Rate'), about: tx('The share of customers lost in a period, and what a monthly rate comes to in a year.'),
    covers: ['Churn Rate Calculator'],
    fields: [F.num('start', tx('Customers at the start'), 500), F.num('lost', tx('Lost in the month'), 15)],
    examples: ['churn 15 of 500'],
    read(line) {
      const tk = said(line, ['churn'])
      if (!tk || has(tk, 'ltv')) return null
      const p = take(tk, 'pct')
      if (p) return { start: 100, lost: p.n }
      const a = take(tk, 'num'), b = take(tk, 'num')
      if (!a || !b) return null
      return a.n <= b.n ? { start: b.n, lost: a.n } : { start: a.n, lost: b.n }
    },
    solve(v, { locale: L }) {
      const s = N(v.start, tx('Customers at the start'), { min: 1 }), l = N(v.lost, tx('Lost in the month'), { min: 0 })
      if (l > s) throw new Need(tx('More lost than there were.'))
      const m = (l / s) * 100
      const y = (1 - Math.pow(1 - m / 100, 12)) * 100
      return result({ answer: `${pct(m, L)} a month`, value: roundTo(m, 4), line: `${shown(l, L)} of ${shown(s, L)} lost = ${pct(m, L)} a month, ${pct(y, L)} a year`, rows: [[tx('A year, compounded'), pct(y, L)], [tx('Customers kept'), pct(100 - m, L)]] })
    },
  },
  {
    id: 'projection', mode: 'saas', name: tx('Revenue Ahead'), about: tx('MRR months from now, growing and churning at monthly rates.'),
    covers: ['SaaS Revenue Projection'],
    fields: [F.money('mrr', tx('MRR now'), 10000), F.pct('growth', tx('New growth a month'), 8), F.pct('churn', tx('Churn a month'), 2), F.num('months', tx('Months ahead'), 12), CUR],
    examples: ['project mrr 10000 growth 8% churn 2% 12 months'],
    read(line) {
      const s = norm(line)
      if (!/^(?:project|projection|forecast)/.test(s)) return null
      const grab = (re) => (re.exec(s) || [])[1]
      const mrr = grab(/mrr\s*[$€£₹]?([\d,.]+k?)/), g = grab(/growth\s*([\d.]+)%/) || grab(/([\d.]+)%\s*growth/), c = grab(/churn\s*([\d.]+)%/) || grab(/([\d.]+)%\s*churn/) || 0, m = grab(/([\d]+)\s*months?/)
      return mrr && g && m ? { mrr, growth: g, churn: c, months: m, cur: '' } : null
    },
    solve(v, { locale: L }) {
      const m0 = N(v.mrr, tx('MRR now'), { min: 0 }), g = N(v.growth, tx('New growth a month')), c = N(v.churn, tx('Churn a month'), { min: 0 }), n = N(v.months, tx('Months ahead'), { min: 1, max: 600, whole: true })
      let mrr = m0, total = 0
      const rows = []
      for (let k = 1; k <= n; k++) { mrr *= 1 + (g - c) / 100; total += mrr; if (k % Math.max(1, Math.ceil(n / 6)) === 0 || k === n) rows.push([`Month ${k}`, M(mrr, v, L)]) }
      return result({ answer: `${M(mrr, v, L)} MRR`, value: cents(mrr), line: `In ${n} months: ${M(mrr, v, L)} MRR (${M(mrr * 12, v, L)} ARR)`, rows: [[tx('Revenue over the months'), M(total, v, L)], [tx('Net growth a month'), pct(g - c, L)], ...rows] })
    },
  },
  {
    id: 'runway', mode: 'saas', name: tx('Runway and Burn'), about: tx('How many months the money lasts at the rate it\'s going.'),
    covers: ['Runway & Burn Rate Calculator'],
    fields: [F.money('cash', tx('Cash'), 1200000), F.money('burn', tx('Spending a month'), 120000), F.money('revenue', tx('Revenue a month'), 40000, { optional: true }), CUR],
    examples: ['runway 1.2M cash burn 80k a month'],
    read(line) {
      const tk = said(line, ['runway', 'burn'])
      if (!tk) return null
      const n = tk.filter((x) => x.k === 'num')
      if (n.length < 2) return null
      return { cash: n[0].n, burn: n[1].n, revenue: n[2]?.n || '', cur: curOf(n) || '' }
    },
    solve(v, ctx) {
      const L = ctx.locale
      const cash = N(v.cash, tx('Cash'), { min: 0 }), burn = N(v.burn, tx('Spending a month'), { min: 0 }), rev = N(v.revenue, tx('Revenue a month'), { min: 0, optional: true }) || 0
      const net = burn - rev
      if (net <= 0) return result({ answer: tx('No end: revenue covers spending'), value: Infinity, line: `${M(rev, v, L)} in, ${M(burn, v, L)} out: the cash isn't going down` })
      const months = cash / net
      // The day the cash runs out, at this rate from today (a month the average month, 30.44 days).
      const end = fromNo(dayNo(today(ctx.now, ctx.zone)) + Math.round(months * 30.436875))
      return result({ answer: `${upTo(months, 1, L)} months`, value: roundTo(months, 2), line: `${G(cash, v, L)} at ${M(net, v, L)} a month = ${upTo(months, 1, L)} months`, rows: [[tx('Cash runs out'), dateText(end, L)], [tx('Net burn'), M(net, v, L)], [tx('Or'), `${upTo(months / 12, 1, L)} years`]] })
    },
  },
  {
    id: 'ab-test', mode: 'saas', name: tx('A/B Test'), about: tx('Whether B\'s conversion rate really beats A\'s: the lift, z-score and p-value (two-sided).'),
    covers: ['A/B Test Calculator'],
    fields: [F.num('na', tx('A: visitors'), 1000), F.num('ca', tx('A: conversions'), 100), F.num('nb', tx('B: visitors'), 1000), F.num('cb', tx('B: conversions'), 130)],
    examples: ['ab test 1000 100 vs 1000 130'],
    read(line) {
      const m = /^(?:a\/?b|ab)(?: test)?:? ([\d,]+)[ ,/]+([\d,]+) (?:vs\.?|and|,) ([\d,]+)[ ,/]+([\d,]+)$/i.exec(String(line).trim())
      return m ? { na: m[1], ca: m[2], nb: m[3], cb: m[4] } : null
    },
    solve(v, { locale: L }) {
      const na = N(v.na, tx('A: visitors'), { min: 1 }), ca = N(v.ca, tx('A: conversions'), { min: 0 }), nb = N(v.nb, tx('B: visitors'), { min: 1 }), cb = N(v.cb, tx('B: conversions'), { min: 0 })
      if (ca > na || cb > nb) throw new Need(tx('More conversions than visitors.'))
      const pa = ca / na, pb = cb / nb, p = (ca + cb) / (na + nb)
      const se = Math.sqrt(p * (1 - p) * (1 / na + 1 / nb))
      const z = se ? (pb - pa) / se : 0
      const pv = 2 * (1 - normalCdf(Math.abs(z)))
      const sig = pv < 0.05
      return result({ answer: sig ? `Significant (p = ${upTo(pv, 4, L)})` : `Not significant (p = ${upTo(pv, 4, L)})`, value: pv, line: `A ${pct(pa * 100, L)} vs B ${pct(pb * 100, L)}: lift ${pct(pa ? ((pb - pa) / pa) * 100 : NaN, L)}, p = ${upTo(pv, 4, L)}`,
        rows: [[tx('A converts'), pct(pa * 100, L)], [tx('B converts'), pct(pb * 100, L)], [tx('Lift'), pct(pa ? ((pb - pa) / pa) * 100 : NaN, L)], [tx('z'), upTo(z, 3, L)], [tx('Confidence'), pct((1 - pv) * 100, L)]], note: tx('Two-sided z-test on the two proportions; significant below p = 0.05.') })
    },
  },
  {
    id: 'rice', mode: 'saas', name: tx('RICE Score'), about: tx('Reach × impact × confidence ÷ effort, to rank what to build.'),
    covers: ['RICE Prioritization'],
    fields: [F.num('reach', tx('Reach (people a quarter)'), 500), F.num('impact', tx('Impact (0.25 to 3)'), 2), F.pct('confidence', tx('Confidence'), 80), F.num('effort', tx('Effort (person-months)'), 2)],
    examples: ['rice 500 2 80% 2'],
    read(line) {
      const tk = said(line, ['rice'])
      if (!tk) return null
      const c = take(tk, 'pct'), n = tk.filter((x) => x.k === 'num')
      return n.length >= 3 ? { reach: n[0].n, impact: n[1].n, confidence: c ? c.n : n[2].n <= 1 ? n[2].n * 100 : n[2].n, effort: c ? n[2].n : n[3]?.n } : null
    },
    solve(v, { locale: L }) {
      const r = N(v.reach, tx('Reach (people a quarter)'), { min: 0 }), i = N(v.impact, tx('Impact (0.25 to 3)'), { min: 0 }), c = N(v.confidence, tx('Confidence'), { min: 0, max: 100 }), e = N(v.effort, tx('Effort (person-months)'), { min: 0.0001 })
      const s = (r * i * (c / 100)) / e
      return result({ answer: shown(roundTo(s, 1), L), value: roundTo(s, 2), line: `RICE = ${shown(r, L)} × ${shown(i, L)} × ${pct(c, L)} ÷ ${shown(e, L)} = ${shown(roundTo(s, 1), L)}` })
    },
  },
  {
    id: 'nps', mode: 'saas', name: tx('NPS'), about: tx('Net Promoter Score from promoters, passives and detractors, or from the 0 to 10 scores.'),
    covers: ['NPS Calculator'],
    fields: [F.num('promoters', tx('Promoters (9–10)'), 60), F.num('passives', tx('Passives (7–8)'), 25), F.num('detractors', tx('Detractors (0–6)'), 15), F.lines('scores', tx('Or the scores'), '', { optional: true, placeholder: '10 9 8 6 10' })],
    examples: ['nps 60 25 15', 'nps scores 10 9 8 6 10 7'],
    read(line) {
      const s = norm(line)
      let m = /^nps scores?:? ([\d\s,]+)$/.exec(s)
      if (m) return { scores: m[1] }
      m = /^nps:? (\d+)[ ,]+(\d+)[ ,]+(\d+)$/.exec(s)
      return m ? { promoters: m[1], passives: m[2], detractors: m[3] } : null
    },
    solve(v, { locale: L }) {
      let p, pa, d
      const sc = String(v.scores || '').trim()
      if (sc) {
        const l = sc.split(/[\s,]+/).map(Number)
        if (l.some((x) => !Number.isInteger(x) || x < 0 || x > 10)) throw new Need(tx('Scores go from 0 to 10.'))
        p = l.filter((x) => x >= 9).length; pa = l.filter((x) => x === 7 || x === 8).length; d = l.filter((x) => x <= 6).length
      } else { p = N(v.promoters, tx('Promoters (9–10)'), { min: 0 }); pa = N(v.passives, tx('Passives (7–8)'), { min: 0 }); d = N(v.detractors, tx('Detractors (0–6)'), { min: 0 }) }
      const t = p + pa + d
      if (!t) throw new Need(tx('Give some answers.'))
      const nps = ((p - d) / t) * 100
      return result({ answer: `NPS ${upTo(nps, 1, L)}`, value: roundTo(nps, 1), line: `${shown(p, L)} promoters, ${shown(pa, L)} passives, ${shown(d, L)} detractors = NPS ${upTo(nps, 1, L)}`, rows: [[tx('Promoters'), pct((p / t) * 100, L)], [tx('Detractors'), pct((d / t) * 100, L)], [tx('Answers'), shown(t, L)]] })
    },
  },
  {
    id: 'seat-pricing', mode: 'saas', name: tx('Seat Pricing'), about: tx('A plan\'s price for so many seats, monthly and yearly, with a yearly discount.'),
    covers: ['SaaS Pricing Calculator'],
    fields: [F.num('seats', tx('Seats'), 25), F.money('price', tx('Price a seat a month'), 12), F.pct('yearly', tx('Discount for paying yearly'), 20), CUR],
    examples: ['25 seats at 12 a month 20% off yearly'],
    read(line) {
      const s = norm(line)
      const m = /^([\d,]+) (?:seats|users|licenses|licences) (?:at|x|×|@) [$€£₹]?([\d,.]+)(?: (?:a|per|\/) ?(?:seat|user|month|mo)\w*)*(?: ([\d.]+)% off (?:yearly|annual))?/.exec(s)
      return m ? { seats: m[1], price: m[2], yearly: m[3] || 0, cur: '' } : null
    },
    solve(v, { locale: L }) {
      const n = N(v.seats, tx('Seats'), { min: 0 }), p = N(v.price, tx('Price a seat a month'), { min: 0 }), d = N(v.yearly, tx('Discount for paying yearly'), { min: 0, max: 100, optional: true }) || 0
      const month = n * p, year = month * 12 * (1 - d / 100)
      return result({ answer: `${M(month, v, L)} a month`, value: cents(month), line: `${shown(n, L)} seats × ${G(p, v, L)} = ${M(month, v, L)} a month`, rows: [[tx('Paid monthly, a year'), M(month * 12, v, L)], d && [tx('Paid yearly'), M(year, v, L)], d && [tx('Saved by paying yearly'), M(month * 12 - year, v, L)]] })
    },
  },
  {
    id: 'rule-of-40', mode: 'saas', name: tx('Rule of 40 and Quick Ratio'), about: tx('Growth plus profit margin against 40%, and new revenue against revenue lost.'),
    covers: ['Rule of 40 & Quick Ratio'],
    fields: [F.pct('growth', tx('Revenue growth a year'), 30), F.pct('margin', tx('Profit (or EBITDA) margin'), 15), F.money('newMrr', tx('New and expansion MRR'), '', { optional: true }), F.money('lostMrr', tx('Churned and contraction MRR'), '', { optional: true })],
    examples: ['rule of 40 growth 30% margin 15%', 'quick ratio 12000 new 4000 lost'],
    read(line) {
      const s = norm(line)
      let m = /^rule of 40:? (?:growth )?(-?[\d.]+)%(?: growth)?,? (?:margin |profit )?(-?[\d.]+)%/.exec(s)
      if (m) return { growth: m[1], margin: m[2] }
      m = /^quick ratio:? [$€£₹]?([\d,.]+k?)(?: new)?,? [$€£₹]?([\d,.]+k?)/.exec(s)
      return m ? { growth: '', margin: '', newMrr: m[1], lostMrr: m[2] } : null
    },
    solve(v, { locale: L }) {
      const g = N(v.growth, tx('Revenue growth a year'), { optional: true }), m = N(v.margin, tx('Profit (or EBITDA) margin'), { optional: true })
      const nm = N(v.newMrr, tx('New and expansion MRR'), { min: 0, optional: true }), lm = N(v.lostMrr, tx('Churned and contraction MRR'), { min: 0, optional: true })
      if (g == null && nm == null) throw new Need(tx('Give the growth and margin, or the new and lost MRR.'))
      const rows = []
      let answer, value
      if (g != null && m != null) { const s = g + m; answer = `${pct(s, L)} ${s >= 40 ? '(passes)' : '(under 40)'}`; value = s; rows.push([tx('Rule of 40'), `${pct(g, L)} + ${pct(m, L)} = ${pct(s, L)}`]) }
      if (nm != null && lm != null) { const q = lm ? nm / lm : Infinity; rows.push([tx('Quick ratio'), `${upTo(q, 2, L)} (4 or more is strong)`]); if (!answer) { answer = `Quick ratio ${upTo(q, 2, L)}`; value = q } }
      return result({ answer, value, line: rows.map((r) => `${r[0]}: ${r[1]}`).join('; '), rows })
    },
  },
  {
    id: 'valuation', mode: 'saas', name: tx('Valuation'), about: tx('A company\'s value as a multiple of its ARR.'),
    covers: ['SaaS Valuation Calculator'],
    fields: [F.money('arr', tx('ARR'), 2000000), F.num('multiple', tx('Multiple'), 8), CUR],
    examples: ['valuation 2M ARR at 8x'],
    read(line) {
      const s = norm(line)
      const m = /^valu(?:e|ation)(?: of)? [$€£₹]?([\d,.]+\s*(?:k|m|mn|million|bn|b|billion)?)(?: arr)? (?:at|x|×) ([\d.]+) ?x?$/.exec(s)
      return m ? { arr: m[1], multiple: m[2], cur: /[$]/.test(line) ? 'USD' : '' } : null
    },
    solve(v, { locale: L }) {
      const a = N(v.arr, tx('ARR'), { min: 0 }), m = N(v.multiple, tx('Multiple'), { min: 0 })
      return result({ answer: M(a * m, v, L), value: a * m, line: `${G(a, v, L)} ARR × ${shown(m, L)} = ${M(a * m, v, L)}`, note: tx('A multiple is a market\'s mood, not a fact: compare with deals like yours.') })
    },
  },
  {
    id: 'breakeven-customers', mode: 'saas', name: tx('Customers to Break Even'), about: tx('How many paying customers cover your monthly costs.'),
    covers: ['Break-even Customers Calculator'],
    fields: [F.money('costs', tx('Costs a month'), 30000), F.money('arpu', tx('Each customer pays a month'), 49), F.pct('margin', tx('Gross margin'), 80), CUR],
    examples: ['break even customers costs 30000 at 49 80% margin'],
    read(line) {
      const s = norm(line)
      if (!/break[- ]?even customers?|customers to break[- ]?even/.test(s)) return null
      const tk = tokens(line)
      const m = take(tk, 'pct'), n = tk.filter((x) => x.k === 'num')
      return n.length >= 2 ? { costs: n[0].n, arpu: n[1].n, margin: m?.n ?? 100, cur: curOf(n) || '' } : null
    },
    solve(v, { locale: L }) {
      const c = N(v.costs, tx('Costs a month'), { min: 0 }), a = N(v.arpu, tx('Each customer pays a month'), { min: 0.0001 }), m = N(v.margin, tx('Gross margin'), { min: 0.0001, max: 100 })
      const n = c / (a * (m / 100))
      return result({ answer: plural(Math.ceil(n), 'customer', 'customers', L), value: Math.ceil(n), line: `${G(c, v, L)} a month ÷ ${M(a * (m / 100), v, L)} each = ${shown(Math.ceil(n), L)} customers`, rows: [[tx('Exactly'), upTo(n, 2, L)]] })
    },
  },
  {
    id: 'engagement', mode: 'business', name: tx('Engagement Rate'), about: tx('Likes, comments and shares as a share of followers (or of reach).'),
    covers: ['Engagement Rate Calculator'],
    fields: [F.num('likes', tx('Likes'), 450), F.num('comments', tx('Comments'), 30), F.num('shares', tx('Shares and saves'), 20), F.num('followers', tx('Followers or reach'), 12000)],
    examples: ['engagement 450 likes 30 comments 20 shares 12000 followers'],
    read(line) {
      const s = norm(line)
      if (!/^engagement/.test(s)) return null
      const grab = (re) => (re.exec(s) || [])[1] || 0
      const f = grab(/([\d,.]+k?)\s*(?:followers|reach|impressions)/)
      return f ? { likes: grab(/([\d,.]+k?)\s*likes/), comments: grab(/([\d,.]+k?)\s*comments/), shares: grab(/([\d,.]+k?)\s*(?:shares|saves)/), followers: f } : null
    },
    solve(v, { locale: L }) {
      const l = N(v.likes, tx('Likes'), { min: 0, optional: true }) || 0, c = N(v.comments, tx('Comments'), { min: 0, optional: true }) || 0, s = N(v.shares, tx('Shares and saves'), { min: 0, optional: true }) || 0, f = N(v.followers, tx('Followers or reach'), { min: 1 })
      const r = ((l + c + s) / f) * 100
      return result({ answer: pct(r, L), value: roundTo(r, 4), line: `${shown(l + c + s, L)} interactions ÷ ${shown(f, L)} = ${pct(r, L)}` })
    },
  },
]

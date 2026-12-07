import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api } from '../../api.js'
import { t, locale } from '../../i18n/index.js'
import { add as countUse } from '../../counts.js'
import { copyText } from '../../copy.js'
import { openTool } from './toolsapi.js'
import { calculate, solve, find as findCalcs, CALCULATORS, MODES, EXAMPLES, calculatorOf, startValues, CURRENCIES } from '../../../shared/calc/index.js'
import './calc.css'

// Calculate and Convert (src/tools.js calc): one box for sums, units, dates and time zones,
// percentages, loans, grades and business sums, worked out on this device as you type, with no
// model and nothing sent (shared/calc, the same engine on the computer and the phone). Chips for each
// kind of calculator, and each one's small form for those who'd rather fill in fields. Opened from
// the Tools page, the phone's Tools, and ⌘K, which also shows the answer as you type there
// (PaletteAnswer) and opens a calculator it finds at its form (openCalc).
//   Currency is the one thing that needs the internet: Get Today's Rates asks the computer, which
//   fetches the European Central Bank's (server/rates.js); every answer says when they were fetched.

// ---------- Shared with ⌘K ----------
let rates = null // what the computer fetched, once asked
const heard = new Set()
export async function getRates(fresh = false) {
  const d = await api(`/calc/rates${fresh ? '?fresh=1' : ''}`)
  rates = d.rates || null
  for (const f of heard) f(rates)
  return rates
}
function useRates() {
  const [r, setR] = useState(rates)
  useEffect(() => { heard.add(setR); return () => heard.delete(setR) }, [])
  return r
}
// What's typed, worked out here (with the rates got so far).
export const answer = (line) => calculate(line, { locale: locale(), rates })
export const find = (q) => findCalcs(q)
// The box opened at a calculator's form, or with a line in it (⌘K).
let pending = null
export function openCalc(start, door = 'palette') { pending = start; openTool('calc', [], door) }
// An answer with its working, for Copy With Working (⌘↩ in ⌘K).
export const working = (r) => [r.line, ...(r.rows || []).map(([k, v]) => `${t(k)}: ${v}`), r.note ? t(r.note) : null].filter(Boolean).join('\n')
const whyOf = (r) => t(r.why, r.field ? { ...r, field: t(r.field) } : r)

function Copy({ text, label, primary = false }) {
  const [said, setSaid] = useState(null)
  const tm = useRef(null)
  useEffect(() => () => clearTimeout(tm.current), [])
  return (
    <button type="button" className={`btn small${primary ? ' primary' : ''}`} onClick={async () => { const ok = await copyText(text); setSaid(ok ? t('Copied') : t('Couldn\'t copy it here.')); clearTimeout(tm.current); tm.current = setTimeout(() => setSaid(null), 2000) }}>
      <Icon name={said === t('Copied') ? 'check' : 'copy'} size={12} /> {said || label}
    </button>
  )
}

// Today's rates: fetched when asked, said when they can't be.
function RatesAsk({ again = false }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const go = async () => { setBusy(true); setErr(null); try { await getRates(again) } catch (e) { setErr(e.message) } finally { setBusy(false) } }
  return (
    <>
      <button type="button" className={`btn small${again ? '' : ' primary'}`} disabled={busy} onClick={go}><Icon name={again ? 'refresh' : 'download'} size={12} /> {busy ? t('Getting rates…') : again ? t('Refresh rates') : t('Get today\'s rates')}</button>
      {err && <p className="cc-err small" role="alert">{err}</p>}
    </>
  )
}

// An answer: big, then the whole line in words, the working, and Copy.
function Answer({ r, onForm = null }) {
  if (!r) return null
  if (r.why) {
    return (
      <div className={r.needsRates || r.need ? 'cc-need' : 'tl-error'} role={r.needsRates || r.need ? 'status' : 'alert'}>
        <b>{whyOf(r)}</b>
        {r.needsRates && <span className="muted small">{t('From the European Central Bank, through your computer. Nothing else is fetched, and what you convert isn\'t sent.')}</span>}
        {r.needsRates && <div className="tl-acts"><RatesAsk /></div>}
      </div>
    )
  }
  const rows = r.rows || []
  return (
    <div className="cc-ans" role="status" aria-live="polite">
      <output className={`cc-big${/\n/.test(r.answer) ? ' grid' : ''}`}>{r.answer}</output>
      {r.line && r.line !== r.answer && <span className="cc-line">{r.line}</span>}
      {rows.length > 0 && <dl className="cc-rows">{rows.map(([k, v], i) => <div key={i}><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl>}
      {r.table && (
        <details className="cc-table">
          <summary>{t('Schedule, a year at a time')}</summary>
          <div className="cc-table-scroll"><table><thead><tr>{r.table.head.map((h) => <th key={h}>{t(h)}</th>)}</tr></thead><tbody>{r.table.rows.map((row) => <tr key={row[0]}>{row.map((x, i) => <td key={i}>{x}</td>)}</tr>)}</tbody></table></div>
        </details>
      )}
      {r.note && <p className="muted small cc-note">{t(r.note)}</p>}
      <div className="tl-acts">
        <Copy text={r.copy} label={t('Copy')} primary />
        {(rows.length > 0 || r.line !== r.answer) && <Copy text={working(r)} label={t('Copy with working')} />}
        {onForm && <button type="button" className="btn small" onClick={onForm}><Icon name="edit" size={12} /> {t('Open as a form')}</button>}
        {r.online && <RatesAsk again />}
      </div>
    </div>
  )
}

// ---------- A calculator's form ----------
function CalcField({ f, v, set, values }) {
  const id = `cc-${f.id}`
  let input
  if (f.type === 'choice' || f.type === 'unit' || f.type === 'currency') {
    const choices = f.type === 'unit' ? calculatorOf('convert').units(values[f.of]) : f.type === 'currency' ? [['', t('None')], ...CURRENCIES.map((c) => [c, c])] : f.choices
    if (f.type === 'choice' && choices.length <= 3 && choices.every(([, l]) => String(l).length <= 22)) {
      return (
        <div className="na-field tl-field">
          <span className="na-label" id={`${id}-l`}>{t(f.label)}</span>
          <div className="seg tl-seg" role="radiogroup" aria-labelledby={`${id}-l`}>{choices.map(([c, l]) => <button key={c} type="button" role="radio" aria-checked={v === c} className={v === c ? 'on' : ''} onClick={() => set(c)}>{t(l)}</button>)}</div>
        </div>
      )
    }
    input = <select id={id} value={v} onChange={(e) => set(e.target.value)}>{choices.map(([c, l]) => <option key={c} value={c}>{t(l)}</option>)}</select>
  } else if (f.type === 'lines') input = <textarea id={id} rows={4} value={v} placeholder={f.placeholder ? t(f.placeholder) : ''} onChange={(e) => set(e.target.value)} spellCheck="false" autoCapitalize="off" autoCorrect="off" className={f.mono ? 'mono' : undefined} />
  else if (f.type === 'date') input = <input id={id} type="date" value={v} onChange={(e) => set(e.target.value)} />
  else {
    const numeric = f.type === 'number' || f.type === 'money' || f.type === 'percent'
    input = (
      <span className={`cc-input${f.type === 'percent' ? ' pct' : ''}`}>
        <input id={id} type="text" inputMode={numeric ? 'decimal' : undefined} value={v} placeholder={f.placeholder ? t(f.placeholder) : ''} autoComplete="off" spellCheck="false" autoCapitalize="off" autoCorrect="off" className={f.mono ? 'mono' : undefined} onChange={(e) => set(e.target.value)} />
        {f.type === 'percent' && <span className="cc-suffix" aria-hidden="true">%</span>}
      </span>
    )
  }
  return (
    <div className="na-field tl-field">
      <label className="na-label" htmlFor={id}>{t(f.label)}{f.optional && <i>{t('optional')}</i>}</label>
      {input}
    </div>
  )
}
function Form({ id, start, onBack }) {
  const c = calculatorOf(id)
  const [values, setValues] = useState(() => startValues(c, start))
  const got = useRates()
  const r = useMemo(() => solve(id, values, { locale: locale(), rates: got }), [id, values, got])
  // A measure changed: its first two units.
  const set = (k, x) => setValues((s) => {
    const n = { ...s, [k]: x }
    for (const f of c.fields) if (f.type === 'unit' && f.of === k) { const u = calculatorOf('convert').units(x); n[f.id] = u[f.id === 'to' ? Math.min(1, u.length - 1) : 0][0] }
    return n
  })
  return (
    <div className="cc-form" data-calc={id}>
      <div className="cc-form-head">
        <button type="button" className="btn small cc-back" onClick={onBack}><Icon name="back" size={12} /> {t('All calculators')}</button>
        <b className="cc-name">{t(c.name)}</b>
        <span className="muted small">{t(c.about)}</span>
      </div>
      <div className="cc-fields">{c.fields.map((f) => <CalcField key={f.id} f={f} v={values[f.id] ?? ''} set={(x) => set(f.id, x)} values={values} />)}</div>
      <Answer r={r} />
    </div>
  )
}

// ---------- The box ----------
export default function Calculate({ onClose }) {
  const [start] = useState(() => { const p = pending; pending = null; return p })
  const [text, setText] = useState(start?.line || '')
  const [mode, setMode] = useState('all')
  const [form, setForm] = useState(start?.calc ? { id: start.calc, start: start.preset || null } : null)
  const got = useRates()
  const counted = useRef(false)
  const r = useMemo(() => (text.trim() ? calculate(text, { locale: locale(), rates: got }) : null), [text, got])
  const matches = useMemo(() => (text.trim() && (!r || r.trivial) ? findCalcs(text) : []), [text, r])
  // (Counted once it's worked something out: never what was typed.)
  useEffect(() => { if (!counted.current && (r?.answer || form)) { counted.current = true; countUse('tools.run.calc') } }, [r, form])
  const list = mode === 'all' ? [] : CALCULATORS.filter((c) => c.mode === mode)
  const counts = useMemo(() => Object.fromEntries(MODES.map((m) => [m.id, CALCULATORS.filter((c) => c.mode === m.id).length])), [])
  const box = useRef(null)
  const back = () => { setForm(null); requestAnimationFrame(() => box.current?.focus()) }

  return (
    <>
      {form ? <Form key={`${form.id}:${JSON.stringify(form.start)}`} id={form.id} start={form.start} onBack={back} /> : (
        <div className="cc">
          <div className="na-field tl-field cc-box">
            <label className="na-label" htmlFor="cc-line">{t('Type a sum or a conversion')}</label>
            <input ref={box} id="cc-line" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('15% of 2400, 3 ft in cm, 9am PT in London…')} autoComplete="off" spellCheck="false" autoCapitalize="off" autoCorrect="off" enterKeyHint="done" />
          </div>
          {r && !r.trivial ? <Answer r={r} onForm={r.values && calculatorOf(r.id) ? () => setForm({ id: r.id, start: r.values }) : null} />
            : text.trim() ? (
              matches.length ? (
                <div className="cc-found">
                  <p className="muted small">{t('Calculators for “{q}”:', { q: text.trim() })}</p>
                  <ul className="cc-list">{matches.map((m) => <li key={`${m.id}:${m.as || ''}`}><button type="button" className="cc-calc" onClick={() => setForm({ id: m.id, start: m.preset })}><b>{t(m.as || m.name)}</b><span>{t(m.about)}</span></button></li>)}</ul>
                </div>
              ) : <p className="muted small cc-hint">{t('Keep typing: a sum (12 × 4.5), a unit (3 ft in cm), a date (days until 15 Dec), a time somewhere else (9am PT in London) or a loan (loan 300k 6.5% 30y).')}</p>
            ) : (
              <div className="cc-try">
                <span className="muted small">{t('Try one:')}</span>
                {EXAMPLES.map((x) => <button key={x} type="button" className="btn small" onClick={() => { setText(x); box.current?.focus() }}>{x}</button>)}
              </div>
            )}
          <div className="cc-browse">
            <div className="tl-cats cc-modes" role="tablist" aria-label={t('Kinds of calculator')}>
              <button type="button" role="tab" aria-selected={mode === 'all'} className={`tl-cat${mode === 'all' ? ' on' : ''}`} onClick={() => setMode('all')}><span className="tl-cat-label">{t('All')}</span><span className="tl-cat-n num">{CALCULATORS.length}</span></button>
              {MODES.map((m) => <button key={m.id} type="button" role="tab" aria-selected={mode === m.id} data-mode={m.id} className={`tl-cat${mode === m.id ? ' on' : ''}`} onClick={() => setMode(m.id)}><span className="tl-cat-label">{t(m.label)}</span><span className="tl-cat-n num">{counts[m.id]}</span></button>)}
            </div>
            {mode === 'all'
              ? <p className="muted small cc-hint">{t('{n} calculators and converters, each with a form. Pick a kind to see them, or just type.', { n: CALCULATORS.length })}</p>
              : <ul className="cc-list">{list.map((c) => <li key={c.id}><button type="button" className="cc-calc" data-calc={c.id} onClick={() => setForm({ id: c.id, start: null })}><b>{t(c.name)}</b><span>{t(c.about)}</span></button></li>)}</ul>}
          </div>
        </div>
      )}
      <footer className="modal-foot">
        <span className="muted small tl-where">{t('Worked out here, as you type: nothing is sent anywhere.')}</span>
        <button type="button" className="btn small primary" onClick={onClose}>{t('Done')}</button>
      </footer>
    </>
  )
}

// ---------- ⌘K ----------
// The answer as ⌘K shows it, first: big, with the working under it and what Return does.
export function PaletteAnswer({ r }) {
  if (r.why) {
    return (
      <span className="pal-text pal-calc">
        <b>{whyOf(r)}</b>
        <span>{r.needsRates ? t('Return gets today\'s rates from the European Central Bank, through your computer.') : t('Calculate and Convert')}</span>
      </span>
    )
  }
  const sub = [r.line !== r.answer ? r.line : null, ...(r.rows || []).slice(0, 2).map(([k, v]) => `${t(k)} ${v}`)].filter(Boolean).join(' · ')
  return (
    <span className="pal-text pal-calc">
      <b className="pal-calc-big">{r.answer}</b>
      {sub && <span>{sub}</span>}
      <span className="pal-calc-keys">{t('Worked out here, nothing sent')}<span><kbd>↩</kbd> {t('Copy')}</span><span><kbd>⌘↩</kbd> {t('Copy with working')}</span></span>
    </span>
  )
}

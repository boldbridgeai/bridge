import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { api, cloudOnly } from '../../api.js'
import { t, tx, locale } from '../../i18n/index.js'
import { add as countUse } from '../../counts.js'
import { copyText } from '../../copy.js'
import { openTool } from './toolsapi.js'
import { TOOLS, GROUPS } from '../../tools.js'
import { calculate, solve, find as findCalcs, CALCULATORS, MODES, EXAMPLES, calculatorOf, startValues, CURRENCIES } from '../../../shared/calc/index.js'
import './tools.css'
import './calc.css'

// Calculate and Convert (src/tools.js calc): one box for sums, units, dates and time zones,
// percentages, loans, grades and business sums, worked out on this device as you type, with no
// model and nothing sent (shared/calc, the same engine on the computer and the phone). Chips for each
// kind of calculator, and each one's small form for those who'd rather fill in fields. Opened from
// the Tools page, the phone's Tools, and ⌘K, which also shows the answer as you type there
// (PaletteAnswer) and opens a calculator it finds at its form (openCalc). Its own dialog (CalcDialog,
// opened by CalcHost.jsx), so it needs nothing of the computer's: it works with Tools switched off,
// before the computer's tools are in, and on a phone with no computer.
//   Currency is the one thing that needs the internet: Get Today's Rates asks the computer, which
//   fetches the European Central Bank's (server/rates.js); every answer says when they were fetched,
//   and with no computer to ask, it says so.

// ---------- Shared with ⌘K ----------
let rates = null // what the computer fetched, once asked
const heard = new Set()
// The rates come through the computer: none here (the phone's own app with no computer), or one
// that doesn't answer, is said as that, not as a failed request.
const NO_COMPUTER = tx('Today\'s rates come through your computer, and there isn\'t one connected here. Open Bridge AI on your computer, then try again.')
// (None in the cloud's page, or in the phone's own tools with no computer: src/phonetools.)
export const canGetRates = !cloudOnly && import.meta.env.MODE !== 'tools'
export async function getRates(fresh = false) {
  if (!canGetRates) throw new Error(t(NO_COMPUTER))
  let d
  try { d = await api(`/calc/rates${fresh ? '?fresh=1' : ''}`) } catch (e) {
    // (No answer at all, or the relay's for a computer that's away: not the bank's error.)
    if (!e.status || (!e.data?.error && e.status >= 502)) throw new Error(t(NO_COMPUTER))
    throw e
  }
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
// The box opened at a calculator's form, or with a line in it (⌘K). What to open it at goes with the
// word that opens it (CalcHost.jsx hands it to the dialog), not kept aside for the box to take as
// it's drawn: React can draw it more than once before it shows, and the second found nothing.
export function openCalc(start, door = 'palette') { openTool('calc', [], door, { start }) }
// A row's value: translated when it's words the engine marked (Monthly, degrees), else as it is.
const tv = (v) => (typeof v === 'string' && !/[{}]/.test(v) ? t(v) : v)
// An answer with its working, for Copy With Working (⌘↩ in ⌘K).
export const working = (r) => [r.line, ...(r.rows || []).map(([k, v]) => `${t(k)}: ${tv(v)}`), r.note ? t(r.note) : null].filter(Boolean).join('\n')
const whyOf = (r) => t(r.why, r.field ? { ...r, field: t(r.field) } : r)
// The lines worked out and copied in this window, newest first (kept in this tab only, and never
// sent: the box offers them again while it's empty).
const KEPT = 'cc-calc-recent'
export function recent() { try { const l = JSON.parse(sessionStorage.getItem(KEPT) || '[]'); return Array.isArray(l) ? l.filter((x) => typeof x === 'string').slice(0, 6) : [] } catch { return [] } }
export function keep(line) {
  const s = String(line || '').trim()
  if (!s || s.length > 200) return
  try { sessionStorage.setItem(KEPT, JSON.stringify([s, ...recent().filter((x) => x !== s)].slice(0, 6))) } catch { /* no storage here */ }
}

function Copy({ text, label, primary = false, onCopied = null }) {
  const [said, setSaid] = useState(null)
  const tm = useRef(null)
  useEffect(() => () => clearTimeout(tm.current), [])
  return (
    <button type="button" className={`btn small${primary ? ' primary' : ''}`} onClick={async () => { const ok = await copyText(text); if (ok) onCopied?.(); setSaid(ok ? t('Copied') : t('Couldn\'t copy it here.')); clearTimeout(tm.current); tm.current = setTimeout(() => setSaid(null), 2000) }}>
      <Icon name={said === t('Copied') ? 'check' : 'copy'} size={12} /> {said || label}
    </button>
  )
}

// Today's rates: fetched when asked, said when they can't be.
function RatesAsk({ again = false }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const go = async () => { setBusy(true); setErr(null); try { await getRates(again) } catch (e) { setErr(e.message) } finally { setBusy(false) } }
  // (No computer to ask: said, with no button that can't work.)
  if (!canGetRates) return again ? null : <p className="cc-err small" role="status">{t(NO_COMPUTER)}</p>
  return (
    <>
      <button type="button" className={`btn small${again ? '' : ' primary'}`} disabled={busy} onClick={go}><Icon name={again ? 'refresh' : 'download'} size={12} /> {busy ? t('Getting rates…') : again ? t('Refresh rates') : t('Get today\'s rates')}</button>
      {err && <p className="cc-err small" role="alert">{err}</p>}
    </>
  )
}

// An answer: big, then the whole line in words, the working, and Copy.
function Answer({ r, onForm = null, onCopied = null }) {
  if (!r) return null
  if (r.why) {
    return (
      <div className={r.needsRates || r.need ? 'cc-need' : 'tl-error'} role={r.needsRates || r.need ? 'status' : 'alert'}>
        <b>{whyOf(r)}</b>
        {r.needsRates && canGetRates && <span className="muted small">{t('From the European Central Bank, through your computer. Nothing else is fetched, and what you convert isn\'t sent.')}</span>}
        {r.needsRates && <div className="tl-acts"><RatesAsk /></div>}
      </div>
    )
  }
  const rows = r.rows || []
  return (
    <div className="cc-ans" role="status" aria-live="polite">
      <output className={`cc-big${/\n/.test(r.answer) ? ' grid' : ''}`}>{r.answer}</output>
      {r.line && r.line !== r.answer && <span className="cc-line">{r.line}</span>}
      {rows.length > 0 && <dl className="cc-rows">{rows.map(([k, v], i) => <div key={i}><dt>{t(k)}</dt><dd>{tv(v)}</dd></div>)}</dl>}
      {r.table && (
        <details className="cc-table">
          <summary>{t('Schedule, a year at a time')}</summary>
          <div className="cc-table-scroll"><table><thead><tr>{r.table.head.map((h) => <th key={h}>{t(h)}</th>)}</tr></thead><tbody>{r.table.rows.map((row) => <tr key={row[0]}>{row.map((x, i) => <td key={i}>{x}</td>)}</tr>)}</tbody></table></div>
        </details>
      )}
      {r.note && <p className="muted small cc-note">{t(r.note)}</p>}
      <div className="tl-acts">
        <Copy text={r.copy} label={t('Copy')} primary onCopied={onCopied} />
        {(rows.length > 0 || r.line !== r.answer) && <Copy text={working(r)} label={t('Copy with working')} onCopied={onCopied} />}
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
// where: what the foot says about where it's worked out (the phone's own tools name the device);
// start: a calculator to open at ({ calc, preset }), or a line to put in the box ({ line }).
export default function Calculate({ onClose, where = null, start = null }) {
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
  const [earlier, setEarlier] = useState(recent)
  const kept = () => { keep(text); setEarlier(recent()) }

  return (
    <>
      {form ? <Form key={`${form.id}:${JSON.stringify(form.start)}`} id={form.id} start={form.start} onBack={back} /> : (
        <div className="cc">
          <div className="na-field tl-field cc-box">
            <label className="na-label" htmlFor="cc-line">{t('Type a sum or a conversion')}</label>
            <input ref={box} id="cc-line" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('15% of 2400, 3 ft in cm, 9am PT in London…')} autoComplete="off" spellCheck="false" autoCapitalize="off" autoCorrect="off" enterKeyHint="done" />
          </div>
          {r && !r.trivial ? <Answer r={r} onCopied={kept} onForm={r.values && calculatorOf(r.id) ? () => setForm({ id: r.id, start: r.values }) : null} />
            : text.trim() ? (
              matches.length ? (
                <div className="cc-found">
                  <p className="muted small">{t('Calculators for “{q}”:', { q: text.trim() })}</p>
                  <ul className="cc-list">{matches.map((m) => <li key={`${m.id}:${m.as || ''}`}><button type="button" className="cc-calc" onClick={() => setForm({ id: m.id, start: m.preset })}><b>{t(m.as || m.name)}</b><span>{t(m.about)}</span></button></li>)}</ul>
                </div>
              ) : <p className="muted small cc-hint">{t('Keep typing: a sum (12 × 4.5), a unit (3 ft in cm), a date (days until 15 Dec), a time somewhere else (9am PT in London) or a loan (loan 300k 6.5% 30y).')}</p>
            ) : (
              <>
                {earlier.length > 0 && (
                  <div className="cc-try cc-earlier">
                    <span className="muted small">{t('Earlier:')}</span>
                    {earlier.map((x) => <button key={x} type="button" className="btn small" onClick={() => { setText(x); box.current?.focus() }}>{x}</button>)}
                  </div>
                )}
                <div className="cc-try">
                  <span className="muted small">{t('Try one:')}</span>
                  {EXAMPLES.map((x) => <button key={x} type="button" className="btn small" onClick={() => { setText(x); box.current?.focus() }}>{x}</button>)}
                </div>
              </>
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
        <span className="muted small tl-where">{where || t('Worked out here, as you type: nothing is sent anywhere.')}</span>
        <button type="button" className="btn small primary" onClick={onClose}>{t('Done')}</button>
      </footer>
    </>
  )
}

// ---------- ⌘K ----------
// The answer as ⌘K shows it, first, as a card: what was worked out and its kind, the answer large,
// the working under it, and what Return and ⌘Return do; Open Calculator for the whole box.
export function PaletteAnswer({ r, onOpen = null }) {
  const mode = MODES.find((m) => m.id === r.mode)
  // (The line without its answer on the end, which is shown large below it.)
  const tail = ` = ${r.answer}`
  const head = r.why ? t('Calculate and Convert') : r.line && r.line !== r.answer ? (r.line.endsWith(tail) ? r.line.slice(0, -tail.length) : r.line) : null
  const rows = r.why ? [] : (r.rows || []).slice(0, 4)
  const more = !r.why && (rows.length > 0 || r.line !== r.answer)
  return (
    <span className="pal-calc">
      <span className="pal-calc-card">
        <span className="pal-calc-top">
          <span className="pal-calc-expr">{head}</span>
          <span className="pal-calc-tag">{mode ? t(mode.label) : t('Calculate')}</span>
        </span>
        <b className={`pal-calc-big${r.why ? ' why' : ''}`}>{r.why ? whyOf(r) : r.answer}</b>
        {rows.length > 0 && <span className="pal-calc-bd">{rows.map(([k, v], i) => <span key={i} className="pal-calc-bd-item"><span>{t(k)}</span> <b>{tv(v)}</b></span>)}</span>}
        {(r.note && !r.why) || (r.needsRates && !canGetRates) ? <span className="pal-calc-note">{r.why ? t(NO_COMPUTER) : t(r.note)}</span> : null}
      </span>
      <span className="pal-calc-foot">
        <span>{r.needsRates ? (canGetRates ? t('Rates from the European Central Bank, through your computer') : t('No computer to fetch rates')) : t('No model · works offline')}</span>
        <span className="pal-calc-keys">
          {!r.why && <span><kbd>↩</kbd> {t('Copy')}</span>}
          {more && <span><kbd>⌘↩</kbd> {t('Copy with working')}</span>}
          {r.needsRates && canGetRates && <span><kbd>↩</kbd> {t('Get today\'s rates')}</span>}
        </span>
        {onOpen && <button type="button" className="pal-calc-open" onClick={(e) => { e.stopPropagation(); onOpen() }}>{t('Open calculator')}</button>}
      </span>
    </span>
  )
}

// ---------- Its dialog ----------
// Calculate and Convert in a dialog of its own (CalcHost.jsx): the Tools dialog's look, with nothing
// of the computer's in it.
const TOOL = TOOLS.find((x) => x.id === 'calc')
const GROUP = GROUPS.find((g) => g.id === 'calc')
export function CalcDialog({ onClose, start = null }) {
  const ref = useRef(null)
  const shut = useRef(onClose)
  shut.current = onClose
  // Esc closes it, wherever the focus is; its box is ready to type in (not on a touch screen, where
  // the keyboard would come up over it).
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut.current() } }
    window.addEventListener('keydown', k, true)
    if (!window.matchMedia?.('(pointer: coarse)').matches) ref.current?.querySelector('#cc-line, .cc-fields input, .cc-fields textarea')?.focus()
    return () => window.removeEventListener('keydown', k, true)
  }, [])
  return createPortal(
    <div className="modal-backdrop tl-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div ref={ref} className="modal tl-dialog" role="dialog" aria-label={t(TOOL.name)} data-tool="calc">
        <header className="modal-head">
          <span className="tl-head-ico" data-c={GROUP.color}><Icon name={TOOL.icon} size={16} /></span>
          <h3>{t(TOOL.name)}</h3>
          <span className="tl-head-group muted small">{t(GROUP.label)}</span>
          <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <p className="tl-about muted">{t(TOOL.about)}</p>
        <Calculate onClose={onClose} start={start} />
      </div>
    </div>,
    document.body,
  )
}

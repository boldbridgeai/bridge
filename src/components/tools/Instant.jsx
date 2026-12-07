import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { t, locale } from '../../i18n/index.js'
import { add as countUse } from '../../counts.js'
import { download as saveHere, canDownload, iosApp } from '../../download.js'
import { shows } from '../../tools.js'
import * as kit from '../../textkit.js'
import Calculate from './Calculate.jsx'
import { caps as appCaps, copySecret } from '../../phonetools/native.js'
import { Field } from './fields.jsx'
import { askChief } from './toolsapi.js'
import { api, onThisComputer } from '../../api.js'
import QrVaultTool from './QrVaultTool.jsx'
import { saveQrItem } from './qrVaultStore.js'

// A local tool's form with no file (src/tools.js local): what you type or paste, its options, and
// what comes of it, worked out here as you type (src/textkit.js): no model, nothing sent anywhere,
// so it's the same on the phone. A file instead runs on the computer, as any tool does
// (ToolDialog.jsx), and what it found shows here the same way (Found).

const SHOWN = 100_000 // a long result's characters shown (Copy takes all of it)
// (English marked for the translations, translated where it shows.)
const tx = (s) => s
const num = (x) => Number(x || 0).toLocaleString(locale())
const INDENT = { 2: 2, 4: 4, tab: '\t', 0: 0 }

// Copied to the clipboard; on a page with no clipboard to write to (not on https or this computer),
// the old way.
export async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true } catch { /* the old way */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = s
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0'
    document.body.append(ta)
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch { return false }
}
// A word said for a moment (Copied).
function useSaid() {
  const [said, setSaid] = useState(null)
  const say = (x) => { setSaid(x); setTimeout(() => setSaid((y) => (y === x ? null : y)), 2200) }
  return [said, say]
}
function CopyBtn({ text, label = null, small = false }) {
  const [said, say] = useSaid()
  return (
    <button type="button" className={small ? 'win-btn tl-copy' : 'btn small'} onClick={async () => say((await copyText(text)) ? t('Copied') : t('Couldn\'t copy it here.'))} aria-label={label || t('Copy')} title={label || t('Copy')}>
      <Icon name={said === t('Copied') ? 'check' : 'copy'} size={12} />{!small && ` ${said || label || t('Copy')}`}
    </button>
  )
}
// A result to read and copy: the start of a long one shown.
function Out({ text, label = null, mono = false, children = null }) {
  const cut = text.length > SHOWN
  return (
    <div className="tl-text">
      <pre className={`tl-out-pre${mono ? ' mono' : ''}`}>{cut ? text.slice(0, SHOWN) : text}</pre>
      {cut && <p className="muted small">{t('The first {n} characters are shown; Copy takes all {all}.', { n: num(SHOWN), all: num(text.length) })}</p>}
      <div className="tl-acts"><CopyBtn text={text} label={label} />{children}</div>
    </div>
  )
}
const Bad = ({ why, at = null, children = null }) => <div className="tl-error" role="alert"><b>{why}</b>{at && <span className="muted small">{at}</span>}{children}</div>
const Line = ({ children, warn = false }) => <p className={`small tl-line${warn ? ' warn' : ' muted'}`}>{children}</p>

// ---------- What each one shows ----------
const minutes = (m) => (m <= 0 ? '0' : m < 1 ? t('under 1 min') : t('{n} min', { n: num(Math.round(m)) }))
function Words({ counts }) {
  return counts.map((c, i) => (
    <div key={i} className="tl-found">
      {c.name && <b className="small">{c.name}</b>}
      <dl className="tl-stats">
        {[[t('Words'), num(c.words)], [t('Characters'), num(c.characters)], [t('Without spaces'), num(c.noSpaces)], [t('Sentences'), num(c.sentences)], [t('Paragraphs'), num(c.paragraphs)], [t('Lines'), num(c.lines)], [t('Reading'), minutes(c.reading)], [t('Saying aloud'), minutes(c.speaking)]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <div className="tl-acts"><CopyBtn text={t('{w} words, {c} characters, {s} sentences, {p} paragraphs', { w: c.words, c: c.characters, s: c.sentences, p: c.paragraphs })} /></div>
    </div>
  ))
}
function Links({ r }) {
  if (!r.links.length) return <Line>{t('There are no links in it.')}</Line>
  return (
    <>
      <Line>{r.cleaned ? (r.cleaned === 1 ? t('1 link cleaned.') : t('{n} links cleaned.', { n: num(r.cleaned) })) : t('No tracking parts in these links: they\'re clean already.')}</Line>
      {r.cleaned > 0 && (
        <ul className="tl-list small">
          {r.links.filter((l) => l.removed.length).slice(0, 20).map((l, i) => <li key={i}><span className="mono">{l.to}</span><span className="muted">{t('without {what}', { what: l.removed.map((x) => t(x)).join(', ') })}</span></li>)}
        </ul>
      )}
      <Out text={r.text} />
    </>
  )
}
function Qr({ text }) {
  const [st, setSt] = useState(null)
  const [said, say] = useSaid()
  useEffect(() => {
    let live = true
    if (!text) { setSt(null); return undefined }
    import('qrcode').then((QR) => QR.toDataURL(text, { margin: 2, width: 560, errorCorrectionLevel: 'M' }))
      .then((url) => { if (live) setSt({ url }) }, (e) => { if (live) setSt({ why: /too big|amount of data/i.test(String(e?.message)) ? t('That\'s too long for a QR code: at most about 2,000 characters.') : t('The QR code couldn\'t be made: {why}', { why: String(e?.message || e) }) }) })
    return () => { live = false }
  }, [text])
  if (!st) return null
  if (st.why) return <Bad why={st.why} />
  const bytes = () => Uint8Array.from(atob(st.url.split(',')[1]), (c) => c.charCodeAt(0))
  const copyImage = async () => {
    try { await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': new Blob([bytes()], { type: 'image/png' }) })]); say(t('Copied')) } catch { say(t('Couldn\'t copy it here.')) }
  }
  return (
    <div className="tl-found tl-qr-wrap">
      <img className="tl-qr" src={st.url} alt={t('QR code for {text}', { text: text.slice(0, 80) })} />
      <div className="tl-acts">
        {canDownload && !iosApp && <button type="button" className="btn small" onClick={() => saveHere(bytes(), 'QR code.png', 'image/png')}><Icon name="download" size={12} /> {t('Save')}</button>}
        <button type="button" className="btn small" onClick={() => { saveQrItem({ text, source: 'make' }); say(t('Kept in Vault')) }}><Icon name="pin" size={12} /> {said === t('Kept in Vault') ? said : t('Keep in Vault')}</button>
        {typeof window.ClipboardItem === 'function' && navigator.clipboard?.write && <button type="button" className="btn small" onClick={copyImage}><Icon name="copy" size={12} /> {said === t('Copied') || said === t('Couldn\'t copy it here.') ? said : t('Copy')}</button>}
      </div>
      {iosApp && <Line>{t('Touch and hold the code to save or share it.')}</Line>}
    </div>
  )
}
// Where JSON goes wrong: the line, with a mark under the place.
function Where({ src, line, col }) {
  const l = String(src).split('\n')[line - 1] ?? ''
  const from = Math.max(0, col - 40)
  return <pre className="tl-where-pre mono">{`${from ? '…' : ''}${l.slice(from, from + 80)}\n${' '.repeat(col - 1 - from + (from ? 1 : 0))}^`}</pre>
}
function JsonView({ r, src }) {
  if (r.why) return <Bad why={t('It isn\'t valid JSON, at line {line}, column {col}.', r)} at={t(r.why, r)}><Where src={src} line={r.line} col={r.col} /></Bad>
  const top = r.top.kind === 'object' ? (r.top.n === 1 ? t('an object with 1 name') : t('an object with {n} names', { n: num(r.top.n) })) : r.top.kind === 'list' ? (r.top.n === 1 ? t('a list of 1 item') : t('a list of {n} items', { n: num(r.top.n) })) : t('a single value')
  return (
    <>
      <Line><Icon name="check" size={12} className="tl-ok" /> {t('Valid JSON: {what}, {depth} levels deep.', { what: top, depth: r.depth })}</Line>
      {r.dups.length > 0 && <Line warn>{t('Some names are in one object twice ({names}): most readers keep the last.', { names: r.dups.slice(0, 5).map((x) => `"${x}"`).join(', ') })}</Line>}
      <Out text={r.text} mono />
    </>
  )
}
const SEPS = { ',': null, ';': tx('semicolons'), '\t': tx('tabs'), '|': tx('bars') }
function CsvJson({ r }) {
  if (r.why) return <Bad why={t(r.why, r)} at={r.line ? t('Line {line}', r) : null} />
  return (
    <>
      <Line>{r.to === 'csv' ? t('JSON to CSV: {rows} rows, {columns} columns.', { rows: num(r.rows), columns: num(r.columns) }) : t('CSV to JSON: {rows} rows, {columns} columns.', { rows: num(r.rows), columns: num(r.columns) })}{r.to === 'json' && SEPS[r.sep] ? ` ${t('Its columns are split by {what}.', { what: t(SEPS[r.sep]) })}` : ''}</Line>
      {(r.notes || []).map((x, i) => <Line key={i} warn>{t(x)}</Line>)}
      {r.text != null && <Out text={r.text} mono />}
    </>
  )
}
function Base64({ text, v, setV }) {
  if (v.way === 'encode') {
    return (
      <>
        {kit.looksBase64(text) && <Line>{t('This looks like Base64 already.')} <button type="button" className="link-btn" onClick={() => setV((s) => ({ ...s, way: 'decode' }))}>{t('Make it text again')}</button></Line>}
        <Out text={kit.toBase64(kit.utf8(text), { url: !!v.url })} mono />
      </>
    )
  }
  const r = kit.fromBase64(text)
  if (r.why) return <Bad why={t(r.why, r)} />
  const s = kit.asText(r.bytes)
  if (s != null) return <Out text={s} />
  const kind = kit.kindOf(r.bytes)
  return (
    <div className="tl-found">
      <Line>{t('It\'s {n} bytes of a file ({kind}), not text.', { n: num(r.bytes.length), kind: kind === 'bin' ? t('of a kind it can\'t tell') : kind.toUpperCase() })}</Line>
      {canDownload && !iosApp ? <div className="tl-acts"><button type="button" className="btn small" onClick={() => saveHere(r.bytes, `Decoded.${kind}`, 'application/octet-stream')}><Icon name="download" size={12} /> {t('Save the file')}</button></div> : <Line>{t('Save it from Bridge AI on your computer.')}</Line>}
    </div>
  )
}
function Hashes({ hashes }) {
  const [check, setCheck] = useState('')
  const all = hashes.map((h) => ({ h, m: kit.matchHash(h, check) }))
  return (
    <div className="tl-found">
      {hashes.map((h, i) => (
        <div key={i} className="tl-rows-wrap">
          {h.name && <b className="small">{h.name} <span className="muted">· {t('{n} bytes', { n: num(h.bytes) })}</span></b>}
          <dl className="tl-rows">
            {kit.HASHES.map(([k, label]) => <div key={k}><dt>{label}</dt><dd className="mono">{h[k]}</dd><CopyBtn text={h[k]} small label={t('Copy {what}', { what: label })} /></div>)}
          </dl>
        </div>
      ))}
      <div className="na-field tl-field">
        <label className="na-label" htmlFor="tl-check">{t('Check against')}</label>
        <input id="tl-check" className="mono" value={check} onChange={(e) => setCheck(e.target.value)} placeholder={t('The checksum you were given')} spellCheck="false" autoCapitalize="off" autoCorrect="off" autoComplete="off" />
      </div>
      {check.trim() && (all.some((x) => x.m?.ok)
        ? <Line><Icon name="check" size={12} className="tl-ok" /> {hashes.length > 1 ? t('It matches {name}\'s {which}.', { name: all.find((x) => x.m?.ok).h.name, which: all.find((x) => x.m?.ok).m.which }) : t('It matches: it\'s the {which}.', { which: all.find((x) => x.m?.ok).m.which })}</Line>
        : <Line warn><Icon name="alert" size={12} /> {t('It doesn\'t match any of them: the file isn\'t the one the checksum is for, or it changed on the way.')}</Line>)}
    </div>
  )
}
function Time({ r }) {
  if (r.why) return <Bad why={t(r.why, r)} />
  return (
    <div className="tl-found">
      <Line>{t('Read as {what}.', { what: t(r.read, { unit: r.unit ? t(r.unit) : '' }) })}</Line>
      <dl className="tl-rows">
        {r.rows.filter(([, , v]) => v).map(([k, label, v, sub]) => <div key={k}><dt>{t(label)}</dt><dd>{v}{sub && <span className="muted small"> · {sub}</span>}</dd><CopyBtn text={v} small label={t('Copy {what}', { what: t(label) })} /></div>)}
      </dl>
    </div>
  )
}
// A comparison: what was taken out and put in, line by line, the words that changed marked.
export function Diff({ d, copy, names = null }) {
  if (d.same) return <Line><Icon name="check" size={12} className="tl-ok" /> {t('They\'re the same.')}</Line>
  return (
    <div className="tl-found">
      <Line>{t('{removed} taken out and {added} put in.', { removed: d.removed === 1 ? t('1 line') : t('{n} lines', { n: num(d.removed) }), added: d.added === 1 ? t('1 line') : t('{n} lines', { n: num(d.added) }) })}{names ? ` ${t('− is {a}\'s, + is {b}\'s.', { a: names[0], b: names[1] })}` : ''}</Line>
      {d.rough && <Line warn>{t('They\'re too different to line up closely, so some parts are shown as all taken out and all put in.')}</Line>}
      <div className="tl-diff mono" role="table" aria-label={t('What\'s different')}>
        {d.rows.map((x, i) => (x.t === 'gap'
          ? <div key={i} className="tl-dl gap" role="row"><span className="muted small">{x.n === 1 ? t('1 line the same') : t('{n} lines the same', { n: num(x.n) })}</span></div>
          : (
            <div key={i} className={`tl-dl ${x.t === '-' ? 'del' : x.t === '+' ? 'ins' : ''}`} role="row">
              <span className="tl-dn" aria-hidden="true">{x.a ?? ''}</span><span className="tl-dn" aria-hidden="true">{x.b ?? ''}</span>
              <span className="tl-dm" aria-label={x.t === '-' ? t('Taken out') : x.t === '+' ? t('Put in') : undefined}>{x.t === '=' ? ' ' : x.t === '-' ? '−' : '+'}</span>
              <code>{x.words ? x.words.map(([k, s], j) => <span key={j} className={k === '-' ? 'del' : k === '+' ? 'ins' : undefined}>{s}</span>) : x.text}</code>
            </div>
          )))}
      </div>
      {d.cut && <Line>{t('The first changes are shown; Copy takes them all.')}</Line>}
      {copy && <div className="tl-acts"><CopyBtn text={copy} label={t('Copy the changes')} /></div>}
    </div>
  )
}

// ---------- Test a Regex: away from the page ----------
// The pattern runs in a worker of its own, stopped after a second and a half: one that would take
// for ever on this text (it backtracks a lot) can't freeze the window. (textkit.js regexMatches is
// the same, where a page can't have a worker.)
const WORKER = `self.onmessage = (e) => {
  const { pattern, flags, text, most } = e.data
  let re
  try { re = new RegExp(pattern, flags.includes('g') ? flags : flags + 'g') } catch (err) { self.postMessage({ bad: String(err.message) }); return }
  const out = []
  let m
  while ((m = re.exec(text)) && out.length < most) {
    out.push({ at: m.index, end: m.index + m[0].length, text: m[0].slice(0, 500), groups: m.slice(1).map((x) => (x === undefined ? null : x.slice(0, 200))), named: m.groups ? Object.fromEntries(Object.entries(m.groups).map(([k, v]) => [k, v === undefined ? null : v.slice(0, 200)])) : null })
    if (m[0] === '') re.lastIndex += text.codePointAt(re.lastIndex) > 0xffff ? 2 : 1
    if (!flags.includes('g')) break
  }
  self.postMessage({ matches: out, more: !!m && out.length >= most })
}`
function runRegex(pattern, flags, text) {
  return new Promise((resolve) => {
    let w
    try { w = new Worker(URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }))) } catch {
      // (No worker here: on a short text, in the page.)
      if (text.length > 20000) return resolve({ why: t('This page can\'t test a pattern on text this long. Try a shorter part of it.') })
      const r = kit.regexMatches(pattern, flags, text)
      return resolve(r.why ? { why: t(r.why, r) } : r)
    }
    const flagsOk = String(flags || '').replace(/[^dgimsuyv]/g, '')
    const timer = setTimeout(() => { w.terminate(); resolve({ why: t('It took too long on this text and was stopped: the pattern goes back and tries again too many times (like (a+)+).'), slow: true }) }, 1500)
    w.onmessage = (e) => { clearTimeout(timer); w.terminate(); resolve(e.data.bad ? { why: t('That pattern isn\'t one JavaScript can read: {error}', { error: e.data.bad.replace(/^Invalid regular expression: /, '') }) } : e.data) }
    w.onerror = (e) => { clearTimeout(timer); w.terminate(); resolve({ why: String(e.message || e) }) }
    w.postMessage({ pattern, flags: flagsOk, text, most: kit.MATCHES })
  })
}
function Regex({ f, onClose }) {
  const [r, setR] = useState(null)
  const [asked, setAsked] = useState(null)
  useEffect(() => {
    let live = true
    if (!f.pattern) { setR(null); return undefined }
    if (/[^dgimsuyv]/.test(f.flags || '')) { setR({ why: t('Flags are letters from d, g, i, m, s, u, v and y.') }); return undefined }
    runRegex(f.pattern, f.flags || '', f.text || '').then((x) => { if (live) setR(x) })
    return () => { live = false }
  }, [f.pattern, f.flags, f.text])
  const explain = async () => {
    setAsked(null)
    try { await askChief({ id: 'regex', prompt: t('Explain what the regular expression `{pattern}` (flags: {flags}) matches, part by part, with an example or two.'), fields: [{ id: 'pattern', type: 'text' }, { id: 'flags', type: 'text' }] }, { pattern: f.pattern, flags: f.flags || t('none') }); onClose?.() } catch (e) { setAsked(e.message) }
  }
  const explainBtn = f.pattern && <button type="button" className="btn small" onClick={explain} title={t('Chief of Staff explains it, with your model')}><Icon name="helm" size={12} /> {t('Explain it')}</button>
  if (!r) return null
  if (r.why) return <><Bad why={r.why} />{asked && <Bad why={asked} />}</>
  const text = f.text || ''
  const shown = text.slice(0, 20000)
  const parts = []
  let at = 0
  for (const m of r.matches) {
    if (m.at >= shown.length) break
    if (m.at > at) parts.push(shown.slice(at, m.at))
    parts.push(<mark key={m.at} className="tl-mark">{shown.slice(m.at, Math.max(m.end, m.at)) || '​'}</mark>)
    at = Math.max(at, m.end)
  }
  parts.push(shown.slice(at))
  return (
    <div className="tl-found">
      <Line>{!text ? t('Paste some text to try it on.') : r.matches.length ? (r.matches.length === 1 ? t('1 match.') : r.more ? t('More than {n} matches.', { n: num(r.matches.length) }) : t('{n} matches.', { n: num(r.matches.length) })) : t('No match.')}</Line>
      {text && <pre className="tl-out-pre tl-hl">{parts}</pre>}
      {r.matches.length > 0 && (
        <ol className="tl-list small">
          {r.matches.slice(0, 30).map((m, i) => <li key={i}><span className="mono">“{m.text}”</span><span className="muted">{t('at {at}', { at: num(m.at + 1) })}{m.groups.length ? ` · ${m.groups.map((g, k) => `${k + 1}: ${g ?? '—'}`).join(', ')}` : ''}{m.named ? ` · ${Object.entries(m.named).map(([k, v]) => `${k}: ${v ?? '—'}`).join(', ')}` : ''}</span></li>)}
        </ol>
      )}
      <div className="tl-acts">{explainBtn}</div>
      {asked && <Bad why={asked} />}
    </div>
  )
}

// ---------- Inspect Characters ----------
const KINDS = { letter: tx('Letter of another alphabet'), mark: tx('Accent or mark'), digit: tx('Digit'), number: tx('Number character'), punctuation: tx('Punctuation'), symbol: tx('Symbol'), emoji: tx('Emoji'), space: tx('Space character'), control: tx('Control character'), format: tx('Invisible character'), private: tx('Private-use character'), unassigned: tx('Not a character Unicode has given a meaning'), broken: tx('Half of a character') }
const what = (p) => p.name ? t(p.name) : p.kind === 'letter' && p.script ? t('{script} letter', { script: p.script }) : p.kind === 'mark' && p.script ? t('{script} mark', { script: p.script }) : t(KINDS[p.kind])
const ROWS = 400
function Chars({ r, cut }) {
  const [all, setAll] = useState(false)
  const shown = all ? r.list : r.list.slice(0, ROWS)
  return (
    <div className="tl-found">
      <Line>{t('{c} characters, {p} code points, {b} bytes in UTF-8.', { c: num(r.characters), p: num(r.points), b: num(r.bytes) })}{r.scripts.length ? ` ${t('Alphabets: {list}.', { list: r.scripts.join(', ') })}` : ''}</Line>
      {cut && <Line>{t('Only the first {n} characters were looked at.', { n: num(100000) })}</Line>}
      {r.hidden.length > 0 && <Line warn><Icon name="alert" size={12} /> {t('{n} invisible: {list}.', { n: num(r.hidden.length), list: r.hidden.slice(0, 6).map((h) => t('{name} at {at}', { name: t(h.name || KINDS[h.kind]), at: num(h.at) })).join('; ') + (r.hidden.length > 6 ? '…' : '') })}</Line>}
      {r.spaces.length > 0 && <Line warn>{r.spaces.length === 1 ? t('1 space that isn\'t a plain one: {list}.', { list: t(r.spaces[0].name || KINDS.space) }) : t('{n} spaces that aren\'t plain ones: {list}.', { n: num(r.spaces.length), list: [...new Set(r.spaces.map((h) => t(h.name || KINDS.space)))].slice(0, 4).join(', ') })}</Line>}
      {r.mixed.length > 0 && <Line warn>{t('Words with letters from two alphabets that look alike: {list}.', { list: r.mixed.slice(0, 5).join(', ') })}</Line>}
      {!r.hidden.length && !r.spaces.length && !r.mixed.length && r.characters > 0 && <Line><Icon name="check" size={12} className="tl-ok" /> {t('Nothing invisible or look-alike in it.')}</Line>}
      {r.hidden.length > 0 && <div className="tl-acts"><CopyBtn text={r.clean} label={t('Copy without the invisible ones')} /></div>}
      <div className="tl-chars" role="table" aria-label={t('Characters')}>
        {shown.map((x) => x.parts.map((p, k) => (
          <div key={`${x.at}-${k}`} className={`tl-ch${p.hidden || p.oddSpace ? ' odd' : ''}`} role="row">
            <span className="tl-glyph" aria-hidden="true">{k === 0 ? (/^\s+$/u.test(x.g) || p.kind === 'format' || p.kind === 'control' ? '·' : x.g) : ''}</span>
            <span className="mono">{p.hex}</span>
            <span>{what(p)}</span>
            <span className="mono muted">{p.utf8}</span>
          </div>
        )))}
      </div>
      {!all && r.list.length > ROWS && <button type="button" className="link-btn small" onClick={() => setAll(true)}>{t('Show all {n}', { n: num(r.list.length) })}</button>}
      {r.more > 0 && all && <Line>{t('and {n} more', { n: num(r.more) })}</Line>}
    </div>
  )
}

// ---------- Password Generator ----------
// Made here with the device's secure random numbers (textkit.js password), kept nowhere: not saved,
// not counted by what it is, never sent. Copied on a phone, the app puts it on this phone's clipboard
// alone (never another device's) for 90 seconds; in this computer's own window, the computer puts it
// on its clipboard marked as a password (out of clipboard history and Pass It, not to your other
// devices) for 90 seconds (server/clipboard.js writeSecret); elsewhere in the desktop app, it's taken
// off the clipboard after 90 seconds if it's still what's there. New makes another. How strong: in
// words and on a bar (a full one is 128 bits).
const CLEARS = 90
async function copyPassword(text) {
  const app = await appCaps()
  if (app.copy) {
    const r = await copySecret(text).catch(() => null)
    if (r?.done) return t('Copied. It comes off the clipboard in {n} seconds and goes to none of your other devices.', { n: r.clears || CLEARS })
  }
  if (onThisComputer()) {
    const r = await api('/tools/password/copy', { method: 'POST', body: { text } }).catch(() => null)
    if (r?.clears) return t('Copied. It comes off the clipboard in {n} seconds, stays out of clipboard history and goes to none of your other devices.', { n: r.clears })
  }
  if (!(await copyText(text))) return t('Couldn\'t copy it here.')
  // (Only where the clipboard can be read back, so something copied since is never cleared.)
  if (window.bridgeApp?.desktop && navigator.clipboard?.readText) {
    setTimeout(async () => { try { if ((await navigator.clipboard.readText()) === text) await navigator.clipboard.writeText('') } catch { /* can't look: left as it is */ } }, CLEARS * 1000)
    return t('Copied. It comes off the clipboard in {n} seconds, unless you copy something else first.', { n: CLEARS })
  }
  return t('Copied. Once it\'s pasted, copy something else over it.')
}
function Password({ v, count }) {
  const [list, setList] = useState(null)
  const [seed, setSeed] = useState(0)
  const [said, setSaid] = useState(null)
  const counted = useRef(false)
  const words = v.mode === 'words'
  useEffect(() => { if (words && !list) import('../../effwords.js').then((m) => setList(m.default), () => setList([])) }, [words, list])
  const r = useMemo(() => (words && !list ? null : kit.password({ ...v, list })), [v.mode, v.length, v.numbers, v.symbols, v.plain, v.words, v.separator, list, seed]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setSaid(null) }, [r])
  useEffect(() => { if (r?.text && count && !counted.current) { counted.current = true; countUse('tools.run.password') } }, [r, count])
  if (!r) return <Line>{t('Getting the word list…')}</Line>
  if (r.why) return <Bad why={t(r.why)} />
  const bits = Math.round(r.bits)
  return (
    <div className="tl-found tl-pw">
      <output className="tl-pw-text mono" aria-label={t('Password')} aria-live="polite">{r.text}</output>
      <span className={`tl-pw-bar${r.bits < 75 ? ' warn' : ''}`} aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(8, (r.bits / 128) * 100))}%` }} /></span>
      <Line>{r.words ? t('{strength}: {n} words, about {bits} bits', { strength: t(kit.strength(r.bits)), n: r.words, bits }) : t('{strength}: {n} characters, about {bits} bits', { strength: t(kit.strength(r.bits)), n: r.length, bits })}</Line>
      <div className="tl-acts">
        <button type="button" className="btn small primary" onClick={async () => setSaid(await copyPassword(r.text))}><Icon name="copy" size={12} /> {t('Copy')}</button>
        <button type="button" className="btn small" onClick={() => setSeed((x) => x + 1)}><Icon name="refresh" size={12} /> {t('New')}</button>
      </div>
      {said && <Line>{said}</Line>}
    </div>
  )
}

// ---------- A file's, from the computer ----------
// What a local tool found in a file (its job's data), as the form shows it.
export function Found({ job }) {
  const d = job.data
  if (!d) return null
  if (job.tool === 'words') return <Words counts={d.counts} />
  if (job.tool === 'hash') return <Hashes hashes={d.hashes} />
  if (job.tool === 'diff') return <Diff d={d.diff} names={d.names} copy={job.cut ? null : job.text} />
  if (job.tool === 'json' || job.tool === 'csv-json') {
    return (
      <>
        {d.files.map((f, i) => (f.why
          ? <Bad key={i} why={t('{name} isn\'t valid JSON, at line {line}, column {col}.', { ...f, name: f.name })} at={t(f.why, f)} />
          : job.tool === 'json' ? <JsonFile key={i} f={f} /> : <CsvJson key={i} r={{ ...f, text: null }} />))}
        {job.text && (job.cut ? <><pre className="tl-out-pre mono">{job.text}</pre><Line>{t('The start of it is shown: all of it is in the new file.')}</Line></> : <Out text={job.text} mono />)}
      </>
    )
  }
  return null
}
const JsonFile = ({ f }) => <Line><Icon name="check" size={12} className="tl-ok" /> {t('{name} is valid JSON.', { name: f.name })}{f.dups?.length ? ` ${t('Some names are in one object twice ({names}): most readers keep the last.', { names: f.dups.slice(0, 5).map((x) => `"${x}"`).join(', ') })}` : ''}</Line>

// ---------- The form, with no file ----------
// f: what's typed in its fields; v: its options. onChoose: a file instead (for one that takes them).
export default function Instant({ tool, f, setF, v, setV, onChoose = null, onClose, count = true, where = null }) {
  const [calm, setCalm] = useState(f) // what's typed, once typing pauses (a long text is worked out less often)
  const [seed, setSeed] = useState(1)
  const counted = useRef(false)
  const size = Object.values(f).reduce((n, x) => n + String(x || '').length, 0)
  useEffect(() => { const tm = setTimeout(() => setCalm(f), size > 200_000 ? 350 : 90); return () => clearTimeout(tm) }, [f]) // eslint-disable-line react-hooks/exhaustive-deps
  const id = tool.id
  const r = useMemo(() => {
    const x = calm
    const text = x.text ?? ''
    switch (id) {
      case 'words': return text ? { counts: [kit.count(text)] } : null
      case 'case': return text ? { text: kit.changeCase(text, v.to) } : null
      case 'links': return text.trim() ? kit.cleanLinks(text) : null
      case 'json': return text.trim() ? kit.formatJson(text, { indent: INDENT[v.indent] ?? 2, sort: !!v.sort }) : null
      case 'csv-json': {
        if (!text.trim()) return null
        const to = kit.looksJson(text) ? 'csv' : 'json'
        return { to, ...(to === 'csv' ? kit.jsonToCsv(text) : kit.csvToJson(text, { header: v.header !== false })) }
      }
      case 'hash': return text ? { hashes: [kit.hashText(text)] } : null
      case 'uuid': return { text: kit.uuids(v.n, { version: Number(v.version), upper: !!v.upper }).join('\n') }
      case 'timestamp': {
        const now = Date.now()
        const p = kit.readTime(x.when, now)
        return p.why ? p : { ...p, rows: kit.timeRows(p.ms, { locale: locale(), now }) }
      }
      case 'diff': {
        if (!x.a && !x.b) return null
        const c = kit.compare(x.a || '', x.b || '', { space: !!v.space, letterCase: !!v.letters })
        return { d: kit.changesOnly(c, { most: 2000 }), copy: c.same ? '' : kit.unified(c) }
      }
      case 'unicode': return text ? { r: kit.inspect(text.slice(0, 100_000)), cut: text.length > 100_000 } : null
      case 'lorem': return { text: kit.lorem(v.n, { classic: v.classic !== false, seed }) }
      default: return null
    }
  }, [id, calm, v, seed])
  // (Counted once a form has made something.)
  useEffect(() => { if (count && id !== 'password' && id !== 'calc' && !counted.current && (r || (id === 'qr' && calm.text) || (id === 'base64' && calm.text) || (id === 'regex' && calm.pattern))) { counted.current = true; countUse(`tools.run.${id}`) } }, [r, calm]) // eslint-disable-line react-hooks/exhaustive-deps

  const result = (() => {
    const text = calm.text ?? ''
    if (id === 'qr') return <Qr text={text.trim()} />
    if (id === 'base64') return text ? <Base64 text={text} v={v} setV={setV} /> : null
    if (id === 'regex') return <Regex f={calm} onClose={onClose} />
    if (id === 'password') return <Password v={v} count={count} />
    if (!r) return null
    if (r.why && id !== 'json' && id !== 'csv-json') return <Bad why={t(r.why, r)} />
    switch (id) {
      case 'words': return <Words counts={r.counts} />
      case 'case': return <Out text={r.text} />
      case 'links': return <Links r={r} />
      case 'json': return <JsonView r={r} src={text} />
      case 'csv-json': return <CsvJson r={r} />
      case 'hash': return <Hashes hashes={r.hashes} />
      case 'uuid': return <Out text={r.text} mono><button type="button" className="btn small" onClick={() => setSeed((s) => s + 1)}><Icon name="refresh" size={12} /> {t('New ones')}</button></Out>
      case 'timestamp': return <Time r={r} />
      case 'diff': return <Diff d={r.d} copy={r.copy} />
      case 'unicode': return <Chars r={r.r} cut={r.cut} />
      case 'lorem': return <Out text={r.text}><button type="button" className="btn small" onClick={() => setSeed((s) => s + 1)}><Icon name="refresh" size={12} /> {t('Other words')}</button></Out>
      default: return null
    }
  })()

  // (Calculate and Convert, on the phone's own: the one box the computer has, shared/calc.)
  if (id === 'calc') return <Calculate onClose={onClose} where={where} />
  // (Scan and Save QR: its own scanner, maker and vault, kept on this device.)
  if (id === 'qr-vault') return <QrVaultTool onClose={onClose} />
  // (A password shows first, its choices under it.)
  const first = id === 'password'
  const shown = result && <div className="tl-result" role="status" aria-live="polite">{result}</div>
  return (
    <>
      {(tool.fields || []).map((o) => <Field key={o.id} o={o} v={f[o.id] ?? ''} set={(x) => setF((s) => ({ ...s, [o.id]: x }))} langs={[]} />)}
      {first && shown}
      {(tool.opts || []).filter((o) => shows(o, v)).map((o) => <Field key={o.id} o={o} v={v[o.id]} set={(x) => setV((s) => ({ ...s, [o.id]: x }))} langs={[]} />)}
      {!first && shown}
      <footer className="modal-foot">
        <span className="muted small tl-where">{where || (id === 'password' ? t('Made here, and kept nowhere: never saved, never sent.') : t('Worked out here, as you type: nothing is sent anywhere.'))}</span>
        {onChoose && <button type="button" className="btn small" onClick={onChoose}><Icon name="file" size={12} /> {tool.files === 'join' ? t('Choose files…') : t('Choose a file…')}</button>}
        <button type="button" className="btn small primary" onClick={onClose}>{t('Done')}</button>
      </footer>
    </>
  )
}

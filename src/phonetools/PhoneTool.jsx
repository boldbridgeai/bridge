import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../components/Icon.jsx'
import { t } from '../i18n/index.js'
import { defaults, shows, starts, fits, extOf, PICTURES, TEXTS, groupColor } from '../tools.js'
import { Field } from '../components/tools/fields.jsx'
import Instant, { Found } from '../components/tools/Instant.jsx'
import { download } from '../download.js'
import * as kit from '../textkit.js'
import { hand, inApp } from './native.js'
import { PHONE_GROUPS, deviceName } from './catalog.js'
import { putWork, dropWork, keepsGoing } from '../components/tools/toolsapi.js'
import { MinimizeButton, MinimizeAct } from '../components/tools/JobTray.jsx'
import '../components/tools/tools.css'
import './phonetools.css'

// A tool the phone runs itself, in the same form as the computer's (ToolDialog.jsx): its files, picked
// on the phone (Photos, Files, the camera), its options, then its button; how far it's got, with
// Stop; and what it made, each to save to Files or hand to another app, never anywhere else. A local
// tool (Format JSON, Password Generator, Calculate and Convert…) is worked out as you type
// (Instant.jsx), and a file for it is read here too. Nothing is sent anywhere, and nothing it made is
// kept once the form closes.
// While it runs, Minimize (beside Close, and beside Stop; Close does it too, said the first time):
// the form goes and the rest of Bridge AI is yours while it keeps going in this page, its card in the
// tray (mini: PhoneHost.jsx keeps it, out of sight) until it's opened again or, once it's done,
// closed. It's this page's work: on an iPhone it waits while Bridge AI is in the background (iOS
// stops a page's work there), and carries on as you come back.

const pretty = (n) => (n == null ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`)
const keyOf = (f) => `${f.name}:${f.size}:${f.lastModified || 0}`
const groupLabel = (id) => t(PHONE_GROUPS.find((g) => g.id === id)?.label || '')
// What a local tool reads from a file on the phone: text files, read as text (a Word file or a PDF
// needs the computer), or, for Hash a File, any file's bytes.
const READS_TEXT = { words: ['txt', 'text', 'md', 'markdown', 'html', 'htm'], json: ['json'], 'csv-json': ['csv', 'tsv', 'json'], diff: TEXTS }

function useEscape(onClose) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') { e.stopPropagation(); ref.current() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  }, [])
}

// What's wrong before it can run, or null.
function problem(tool, files, v) {
  if (tool.files === 'none') return null
  if (!files.length) return tool.files === 'join' ? t('Add the files to use.') : t('Add a file to use.')
  if (tool.files === 'join' && files.length < (tool.min || 1)) return t('Add at least {n} files.', { n: tool.min })
  if (tool.files === 'one' && files.length > 1) return t('{name} takes one file at a time.', { name: t(tool.name) })
  const odd = files.find((f) => !fits(tool, [f.name], tool))
  if (odd) return t('{name} can\'t take {file}.', { name: t(tool.name), file: odd.name })
  for (const o of tool.opts || []) {
    if (shows(o, v) && o.required && String(v[o.id] ?? '').trim() === '') return t('{field} is needed.', { field: t(o.label) })
  }
  return null
}

export default function PhoneTool({ tool, caps = {}, files: given = [], mini = false, onMinimize = null, onOpen = null, onState = null, onClose }) {
  const [files, setFiles] = useState(() => given.map((f) => ({ f, key: keyOf(f) })))
  const [v, setV] = useState(() => defaults(tool))
  const [typed, setTyped] = useState(() => starts(tool))
  const [state, setState] = useState('form') // form, running, done
  const [step, setStep] = useState(null)
  const [res, setRes] = useState(null) // { outputs, notes, text }
  const [err, setErr] = useState(null)
  const [read, setRead] = useState(null) // a local tool's file, read here: { job } for Found
  const stop = useRef(null)
  const halted = useRef(false) // its last run was stopped
  const pickRef = useRef(null)
  const live = useRef(true)
  useEffect(() => () => { live.current = false; stop.current?.abort() }, [])
  const running = state === 'running'
  // Closed while it runs: minimized, said the first time.
  const close = () => { if (running && onMinimize) { onMinimize(); keepsGoing(t(tool.name)); return } onClose() }
  useEscape(() => { if (!mini) close() })
  useEffect(() => { onState?.(state) }, [state]) // eslint-disable-line react-hooks/exhaustive-deps
  const list = files.map((x) => x.f)
  const wrong = problem(tool, list, v)
  const local = !!tool.local
  const device = deviceName()

  const add = (picked) => setFiles((fs) => { const have = new Set(fs.map((x) => x.key)); return [...fs, ...picked.map((f) => ({ f, key: keyOf(f) })).filter((x) => !have.has(x.key))] })
  const move = (i, d) => setFiles((fs) => { const n = [...fs]; const j = i + d; if (j < 0 || j >= n.length) return fs; [n[i], n[j]] = [n[j], n[i]]; return n })
  const takes = local ? (tool.id === 'hash' ? null : READS_TEXT[tool.id]) : tool.takes
  // (Pictures from Photos as well as Files, when it takes any.)
  const accept = !takes ? undefined : [takes.some((x) => PICTURES.includes(x)) && 'image/*', ...takes.map((x) => `.${x}`)].filter(Boolean).join(',')

  const run = async () => {
    if (wrong || state === 'running') return
    setErr(null); setRes(null); setStep(null); setState('running')
    const ctl = new AbortController()
    stop.current = ctl
    try {
      // (pdf-lib and the rest come once a tool runs.)
      const { runOnPhone } = await import('./run.js')
      const r = await runOnPhone(tool.id, { files: list, opts: v, step: (done, total) => live.current && setStep({ done, total }), stop: ctl.signal })
      if (!live.current) return
      if (r.cancelled) { setState('form'); return }
      halted.current = ctl.signal.aborted
      if (ctl.signal.aborted) { setErr({ why: t('Stopped. What was done so far is below.') }) }
      setRes(r); setState('done')
    } catch (e) {
      if (!live.current) return
      setErr({ why: e.said ? e.message : t('{name} couldn\'t finish: {why}', { name: t(tool.name), why: String(e.message || e) }), fix: e.fix || null })
      setState('form')
    } finally { stop.current = null }
  }

  // A local tool's file, read here.
  const chooseForLocal = async (picked) => {
    if (!picked.length) return
    setErr(null)
    try {
      if (tool.id === 'hash') {
        const hashes = []
        for (const f of picked) { const b = new Uint8Array(await f.arrayBuffer()); hashes.push({ name: f.name, bytes: b.length, sha256: kit.sha256(b), sha1: kit.sha1(b), md5: kit.md5(b) }) }
        setRead({ tool: 'hash', data: { hashes } })
        return
      }
      const ok = READS_TEXT[tool.id] || []
      const odd = picked.find((f) => !ok.includes(extOf(f.name)))
      if (odd) { setErr({ why: t('{name} reads text files here; {file} needs your computer.', { name: t(tool.name), file: odd.name }) }); return }
      if (tool.id === 'diff') {
        const [a, b] = await Promise.all(picked.slice(0, 2).map((f) => f.text()))
        setTyped((s) => ({ ...s, a: a ?? s.a, ...(b != null ? { b } : {}) }))
      } else {
        const text = await picked[0].text()
        setTyped((s) => ({ ...s, text }))
      }
    } catch (e) { setErr({ why: t('{file} couldn\'t be read: {why}', { file: picked[0].name, why: String(e.message || e) }) }) }
  }

  const header = (
    <header className="modal-head">
      <span className="tl-head-ico" data-c={tool.color || PHONE_GROUPS.find((g) => g.id === tool.group)?.color || groupColor(tool.group)}><Icon name={tool.icon} size={16} /></span>
      <h3>{t(tool.name)}</h3>
      <span className="tl-head-group muted small">{groupLabel(tool.group)}</span>
      {running && onMinimize && <MinimizeButton onClick={onMinimize} />}
      <button type="button" className="win-btn" onClick={close} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={14} /></button>
    </header>
  )

  // Minimized: its card in the tray, as it goes, then what it made or why not. (Nothing to show, a
  // scan put away: gone.)
  const color = tool.color || PHONE_GROUPS.find((g) => g.id === tool.group)?.color || groupColor(tool.group)
  const key = useRef(`phone-${tool.id}-${Math.random().toString(36).slice(2, 8)}`)
  useEffect(() => {
    if (!mini) { dropWork(key.current); return }
    if (state === 'form' && !err) { onClose(); return }
    const outs = res?.outputs?.map((o) => ({ name: o.name, size: o.blob.size })) || []
    putWork(key.current, {
      name: t(tool.name), icon: tool.icon, color, phone: true,
      state: running ? 'running' : state === 'done' ? (halted.current && !outs.length ? 'stopped' : 'done') : 'failed',
      line: running ? (step?.total > 1 ? t('{done} of {n}…', { done: step.done, n: step.total }) : null) : state === 'done' ? (err?.why || (outs.length ? null : res?.notes?.[0] || String(res?.text || '').split('\n')[0] || t('Done.'))) : null,
      frac: running && step?.total > 1 ? step.done / step.total : null,
      why: state === 'form' ? err?.why : null, fix: state === 'form' ? err?.fix : null, outs,
      open: onOpen, stop: tool.files !== 'none' ? () => stop.current?.abort() : null, close: onClose,
    })
  }) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => dropWork(key.current), [])
  if (mini) return null

  return createPortal(
    <div className="modal-backdrop tl-backdrop pt-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="modal tl-dialog pt-dialog" role="dialog" aria-label={t(tool.name)} data-tool={tool.id} data-where="phone" data-state={state}>
        {header}
        <p className="tl-about muted">{t(tool.about)}</p>
        {local && (read
          ? (
            <>
              <div className="tl-result" role="status"><Found job={read} /></div>
              <footer className="modal-foot"><span className="muted small tl-where">{t('Worked out on {device}: nothing is sent anywhere.', { device })}</span><button type="button" className="btn small" onClick={() => setRead(null)}>{t('Another')}</button><button type="button" className="btn small primary" onClick={onClose}>{t('Done')}</button></footer>
            </>
          )
          : (
            <>
              {err && <div className="tl-error" role="alert"><b>{err.why}</b></div>}
              <Instant tool={tool} f={typed} setF={setTyped} v={v} setV={setV} onClose={onClose} count={false} where={tool.id === 'password' ? (caps.copy ? t('Made on {device}, with no computer. Cleared from the clipboard after 90 seconds; never saved, never sent.', { device }) : t('Made on {device} and kept nowhere: never saved, never sent.', { device })) : t('Worked out on {device} as you type: nothing is sent anywhere.', { device })}
                onChoose={tool.files !== 'none' && (tool.id === 'hash' || READS_TEXT[tool.id]) ? () => pickRef.current?.click() : null} />
              <input ref={pickRef} type="file" hidden multiple={tool.id === 'diff' || tool.id === 'hash'} accept={accept} onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; chooseForLocal(l) }} />
            </>
          ))}
        {!local && state !== 'done' && (
          <>
            {tool.files !== 'none' && (
              <div className="tl-files" aria-label={t('Files')}>
                <span className="na-label">{tool.files === 'join' ? t('Files, in order') : t('Files')}</span>
                {files.length > 0 && (
                  <ul className="tl-file-list">
                    {files.map(({ f, key }, i) => (
                      <li key={key} className="tl-file">
                        <Icon name={PICTURES.includes(extOf(f.name)) ? 'image' : 'file'} size={13} />
                        <span className="tl-file-name" title={f.name}>{f.name}</span>
                        <span className="muted small">{pretty(f.size)}</span>
                        {tool.files === 'join' && files.length > 1 && (
                          <span className="tl-file-order">
                            <button type="button" className="win-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('Move {name} up', { name: f.name })} title={t('Move up')}><Icon name="up" size={12} /></button>
                            <button type="button" className="win-btn" disabled={i === files.length - 1} onClick={() => move(i, 1)} aria-label={t('Move {name} down', { name: f.name })} title={t('Move down')}><Icon name="down" size={12} /></button>
                          </span>
                        )}
                        <button type="button" className="win-btn" onClick={() => setFiles((fs) => fs.filter((x) => x.key !== key))} aria-label={t('Remove {name}', { name: f.name })} title={t('Remove')}><Icon name="x" size={12} /></button>
                      </li>
                    ))}
                  </ul>
                )}
                {(tool.files !== 'one' || !files.length) && (
                  <div className="tl-add">
                    <button type="button" className="btn small" onClick={() => pickRef.current?.click()} disabled={state === 'running'}><Icon name="plus" size={12} /> {files.length ? t('Add files…') : tool.files === 'one' ? t('Choose a file…') : t('Choose files…')}</button>
                  </div>
                )}
                <input ref={pickRef} type="file" hidden multiple={tool.files !== 'one'} accept={accept} onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ''; add(l) }} />
              </div>
            )}
            {(tool.opts || []).filter((o) => shows(o, v)).map((o) => <Field key={o.id} o={o} v={v[o.id]} set={(x) => setV((s) => ({ ...s, [o.id]: x }))} langs={[]} />)}
            {err && <div className="tl-error" role="alert"><b>{err.why}</b>{err.fix && <span className="muted small">{err.fix}</span>}</div>}
            {state === 'running' && (
              <div className="tl-job running" role="status">
                <span className={`tl-bar${step?.total > 1 ? '' : ' busy'}`}><i style={step?.total > 1 ? { width: `${Math.round((step.done / step.total) * 100)}%` } : undefined} /></span>
                <div className="tl-job-line">
                  <span className="muted small">{step?.total > 1 ? t('{done} of {n}…', { done: step.done, n: step.total }) : tool.id === 'scan' ? t('Scanning…') : t('Working on it…')}</span>
                  <span className="tl-job-acts">
                    {onMinimize && <MinimizeAct onClick={onMinimize} />}
                    {tool.files !== 'none' && <button type="button" className="btn small" onClick={() => stop.current?.abort()}>{t('Stop')}</button>}
                  </span>
                </div>
              </div>
            )}
            <footer className="modal-foot">
              <span className="muted small tl-where">{t('On {device}: nothing is sent anywhere.', { device })}</span>
              {/* (Not while it runs: Stop stops it, Minimize puts it aside; Cancel would stop it unsaid.) */}
              {!running && <button type="button" className="btn small" onClick={onClose}>{t('Cancel')}</button>}
              <button type="button" className="btn small primary" disabled={!!wrong || state === 'running'} title={wrong || undefined} onClick={run}>{state === 'running' ? t('Working…') : t(tool.name)}</button>
            </footer>
          </>
        )}
        {!local && state === 'done' && res && <Made tool={tool} res={res} err={err} caps={caps} onBack={() => { setState('form'); setRes(null); setErr(null) }} onClose={onClose} />}
      </div>
    </div>,
    document.body,
  )
}

// A picture made, shown small (a cut-out on a checkerboard, so what's see-through shows); one this
// page can't show (HEIC, where the browser doesn't draw it) as a tick, like any other file.
function Preview({ blob }) {
  const url = useMemo(() => URL.createObjectURL(blob), [blob])
  const [bad, setBad] = useState(false)
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  if (bad) return <Icon name="check" size={13} className="tl-ok" />
  return <img className="pt-preview" src={url} alt="" onError={() => setBad(true)} />
}

// What it made: each file, to save or share, and what it says about them.
function Made({ tool, res, err, caps, onBack, onClose }) {
  const [said, setSaid] = useState(null)
  const [busy, setBusy] = useState(false)
  const say = (x) => { setSaid(x); setTimeout(() => setSaid((y) => (y === x ? null : y)), 4000) }
  const app = inApp() && caps.save
  // In the app: to Files (iPhone's share sheet has Save to Files; Android asks where), or another app.
  // In a browser: downloaded.
  const give = async (outputs, op = 'save') => {
    if (busy) return
    setBusy(true)
    try {
      if (app) {
        const r = await hand(op, outputs)
        if (r?.cancelled) say(op === 'share' ? t('Not shared: nothing was picked.') : t('Not saved.'))
        else say(op === 'share' ? t('Shared.') : outputs.length === 1 ? t('Saved {name}.', { name: outputs[0].name }) : t('Saved {n} files.', { n: outputs.length }))
      } else {
        for (const o of outputs) download(await o.blob.arrayBuffer(), o.name, o.blob.type || 'application/octet-stream')
        say(outputs.length === 1 ? t('Downloading {name} to this device.', { name: outputs[0].name }) : t('Downloading {n} files to this device.', { n: outputs.length }))
      }
    } catch (e) { say(t('It couldn\'t be saved: {why}', { why: String(e.message || e) })) } finally { setBusy(false) }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(res.text); say(t('Copied')) } catch { say(t('Couldn\'t copy it here.')) } }
  const saveLabel = !app ? t('Save') : caps.share ? t('Save to Files') : t('Save or Share')
  // A phone's browser with a share sheet for files (the Web Share API): Share, as in the apps (and as
  // Share does for what comes from a computer: src/share/out.js). The tap shares them straight away.
  const files = () => res.outputs.map((o) => new File([o.blob], o.name, { type: o.blob.type || 'application/octet-stream' }))
  const webShare = !app && res.outputs.length > 0 && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && (() => { try { return navigator.canShare({ files: files() }) } catch { return false } })()
  const shareHere = async () => {
    try { await navigator.share({ files: files() }); say(t('Shared.')) } catch (e) { say(e?.name === 'AbortError' ? t('Not shared: nothing was picked.') : t('It couldn\'t be shared: {why}', { why: String(e?.message || e) })) }
  }
  return (
    <div className="tl-job done" role="status">
      {err && <div className="tl-error" role="alert"><b>{err.why}</b></div>}
      {res.text && (
        <div className="tl-text">
          <pre className="tl-out-pre">{res.text}</pre>
          <button type="button" className="btn small" onClick={copy}><Icon name="copy" size={12} /> {t('Copy')}</button>
        </div>
      )}
      {res.outputs.length > 0 && (
        <ul className="tl-out-list" aria-label={t('Made')}>
          {res.outputs.map((o) => (
            <li key={o.name} className="tl-out">
              {o.blob.type.startsWith('image/') ? <Preview blob={o.blob} /> : <Icon name="check" size={13} className="tl-ok" />}
              <span className="tl-out-text"><b title={o.name}>{o.name}</b><span className="muted small">{pretty(o.blob.size)}</span></span>
              <span className="tl-out-acts">
                <button type="button" className="btn small" disabled={busy} onClick={() => give([o])}><Icon name="download" size={12} /> {saveLabel}</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {res.notes.map((n, i) => <p key={i} className="muted small tl-done-note">{n}</p>)}
      {!res.outputs.length && !res.notes.length && !res.text && <p className="muted small">{t('Done.')}</p>}
      {said && <p className="small tl-said" role="status">{said}</p>}
      <footer className="modal-foot">
        {res.outputs.length > 1 && <button type="button" className="btn small" disabled={busy} onClick={() => give(res.outputs)}><Icon name="download" size={12} /> {t('Save All')}</button>}
        {app && caps.share && res.outputs.length > 0 && <button type="button" className="btn small" disabled={busy} onClick={() => give(res.outputs, 'share')}><Icon name="export" size={12} /> {t('Share')}</button>}
        {webShare && <button type="button" className="btn small" disabled={busy} onClick={shareHere}><Icon name="export" size={12} /> {t('Share')}</button>}
        <button type="button" className="btn small" onClick={onBack}>{tool.id === 'scan' ? t('Scan Again') : t('Run again')}</button>
        <button type="button" className="btn small primary" onClick={onClose}>{t('Done')}</button>
      </footer>
    </div>
  )
}

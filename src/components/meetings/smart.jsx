import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, apiUrl, refetch, viaRelay, onThisComputer } from '../../api.js'
import { iosApp, androidApp, download, toIphone } from '../../download.js'
import { copyText } from '../../copy.js'
import { t, locale } from '../../i18n/index.js'
import { where } from '../settings/search.js'
import { smartNodes, plainText } from '../../../shared/meetdoc.js'
import { makeSmartExport, makeSmartManyExport, keepExport, leftOut, tilde, revealLabel, exportAndSay } from './exporting.js'
import { Dialog, useChatModels } from './tools.jsx'
import { inOrder, MANY } from './several.jsx'
import './smart.css'
import { plainError } from '../../../shared/failures.js'

// A meeting's Smart Summary (server/meetsmart.js): a document to send as it is, written by AI Assist
// once with the model for your meeting notes and kept with the meeting. Its view on the meeting's
// page (the Summary view's other half: Meetings.jsx SummaryHalves) shows it as its Word file has it (the same nodes, shared/meetdoc.js: its title and headings,
// the action items' table, the pictures where they belong with their captions), with Write again,
// Edit, Copy and Save as Word or PDF. Before it's written: what it is, which model writes it, and
// Write; while it's written: by which model, and Cancel; when it can't be: why, what to do, and the
// summary as it is as a Word file meanwhile. Written on the computer, so Write works from a phone.
// SmartPreview is the document alone, for another dialog to show (a zip's export); SmartMany is the
// Smart Summary across several meetings or a folder's.

// ---------- The document, as Word has it ----------
const linkable = (href) => /^(https?:|mailto:)/i.test(String(href || ''))
function Runs({ content = [] }) {
  return content.map((r, i) => {
    if (r.type === 'hardBreak') return <br key={i} />
    let el = r.text
    for (const m of r.marks || []) {
      if (m.type === 'bold') el = <strong>{el}</strong>
      else if (m.type === 'italic') el = <em>{el}</em>
      else if (m.type === 'strike') el = <s>{el}</s>
      else if (m.type === 'code') el = <code>{el}</code>
      else if (m.type === 'muted') el = <span className="sm-muted">{el}</span>
      else if (m.type === 'link' && linkable(m.attrs?.href)) el = <a href={m.attrs.href} target="_blank" rel="noreferrer noopener">{el}</a>
    }
    return <span key={i}>{el}</span>
  })
}
function Blocks({ nodes = [], picture }) {
  return nodes.map((n, i) => {
    switch (n.type) {
      case 'heading': { const H = ['h1', 'h2', 'h3', 'h4'][Math.min(3, n.attrs?.level ?? 1)]; return <H key={i} className={n.attrs?.level === 0 ? 'sm-title' : undefined}><Runs content={n.content} /></H> }
      case 'paragraph': return <p key={i} className={n.attrs?.facts ? 'sm-facts' : n.attrs?.lead ? 'sm-lead' : undefined}><Runs content={n.content} /></p>
      case 'bulletList': return <ul key={i}>{(n.content || []).map((x, k) => <li key={k}><Blocks nodes={x.content} picture={picture} /></li>)}</ul>
      case 'orderedList': return <ol key={i} start={n.attrs?.start || 1}>{(n.content || []).map((x, k) => <li key={k}><Blocks nodes={x.content} picture={picture} /></li>)}</ol>
      case 'taskList': return <ul key={i} className="sm-tasks">{(n.content || []).map((x, k) => <li key={k}><span aria-hidden="true" className="sm-box">{x.attrs?.checked ? '☑' : '☐'}</span><Blocks nodes={x.content} picture={picture} /></li>)}</ul>
      case 'blockquote': return <blockquote key={i}><Blocks nodes={n.content} picture={picture} /></blockquote>
      case 'codeBlock': return <pre key={i}>{(n.content || []).map((x) => x.text).join('')}</pre>
      case 'horizontalRule': return <hr key={i} />
      case 'table': {
        const [head, ...rows] = n.content || []
        const cells = (r, H) => (r?.content || []).map((c, k) => <H key={k}>{(c.content || []).map((p, j) => <Runs key={j} content={p.content} />)}</H>)
        return <div key={i} className="sm-table"><table>{head?.content?.some((c) => c.type === 'tableHeader') ? <thead><tr>{cells(head, 'th')}</tr></thead> : null}<tbody>{(head?.content?.some((c) => c.type === 'tableHeader') ? rows : [head, ...rows]).filter(Boolean).map((r, k) => <tr key={k}>{cells(r, 'td')}</tr>)}</tbody></table></div>
      }
      case 'image': {
        const src = picture?.(n.attrs?.ref)
        const caption = n.attrs?.caption?.length ? <figcaption><Runs content={n.attrs.caption} /></figcaption> : null
        return <figure key={i}>{src ? <img src={src} alt={n.attrs?.alt || ''} loading="lazy" /> : <span className="sm-nopic">{t("This picture isn't here any more.")}</span>}{caption}</figure>
      }
      default: return n.content ? <Blocks key={i} nodes={n.content} picture={picture} /> : null
    }
  })
}
// Reusable: a Smart Summary's Markdown as its document. pics: its pictures ([{ id, cid, file, v }])
// and meeting: whose they are (none for one across meetings, which has none).
export function SmartPreview({ markdown, pics = [], meeting = null, className = '' }) {
  const nodes = useMemo(() => smartNodes({ markdown, pics }), [markdown, pics])
  const byFile = useMemo(() => Object.fromEntries(pics.map((p) => [p.file, p])), [pics])
  const picture = useCallback((ref) => { const p = byFile[ref]; return p && meeting ? apiUrl(`/meetings/${encodeURIComponent(meeting)}/captures/${encodeURIComponent(p.cid)}${p.v ? `?v=${p.v}` : ''}`) : null }, [byFile, meeting])
  return <article className={`sm-doc ${className}`} aria-label={t('Smart Summary')}><Blocks nodes={nodes} picture={picture} /></article>
}

// ---------- Edit ----------
// Its pictures, while you change it, by their number in it ("![the caption](2)": no ids or files),
// put back as they were with the caption you gave; one whose line you took out is out. (Each
// pattern takes at most a line's worth at each place: quick on anything pasted in.)
const PIC = /!\[([^[\]\n]{0,300})\]\(pic:(p\d{1,3})\)/g
// And as you typed it: what cleanSmart (shared/meetdoc.js) kept as words, "<" as &lt; (and, when
// it couldn't read a part, "![" as &#33;[ and a "[x]:" line as &#91;x]:), back as those characters.
// Saved, it's made words again the same way: so opened and saved again it's the same, never &amp;lt;.
// (The box shows text, never HTML: nothing in it is drawn.)
const typed = (md) => md.replace(/&lt;/g, '<').replace(/&#33;\[/g, '![').replace(/^( {0,3})&#91;/gm, '$1[')
function editable(md, pics) {
  const n = new Map(pics.map((p, i) => [p.id, i + 1]))
  return typed(String(md || '')).replace(PIC, (all, cap, id) => (n.has(id) ? `![${cap}](${n.get(id)})` : ''))
}
const fromEditable = (text, pics) => text.replace(/!\[([^[\]\n]{0,300})\]\((\d{1,3})\)/g, (all, cap, k) => { const p = pics[Number(k) - 1]; return p ? `![${cap}](pic:${p.id})` : '' })
function Editor({ markdown, pics, onSave, onCancel, busy }) {
  const [text, setText] = useState(() => editable(markdown, pics))
  const box = useRef(null)
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [])
  return (
    <div className="sm-edit">
      <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} aria-label={t('The Smart Summary, to change')} spellCheck />
      <p className="muted small">{t('Markdown: ## starts a heading, - a bullet, | a table\'s row. A picture is a line like ![its caption](2): move it, change its caption, or take the line out.')}</p>
      <div className="sm-acts">
        <button type="button" className="btn small primary" onClick={() => onSave(fromEditable(text, pics))} disabled={busy || !text.trim()}>{t('Save changes')}</button>
        <button type="button" className="ghost-btn" onClick={onCancel} disabled={busy}>{t('Cancel')}</button>
      </div>
    </div>
  )
}

// ---------- Copy ----------
// As a document (headings, lists and the table, for an email or a document of yours) and as plain
// words, for where only words go. Its pictures stay in the Word file and the PDF.
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
function htmlOf(nodes) {
  const runs = (c = []) => c.map((r) => {
    if (r.type === 'hardBreak') return '<br>'
    let h = esc(r.text || '')
    for (const m of r.marks || []) {
      if (m.type === 'bold') h = `<b>${h}</b>`
      else if (m.type === 'italic') h = `<i>${h}</i>`
      else if (m.type === 'muted') h = `<span style="color:#6e6e73">${h}</span>`
      else if (m.type === 'link' && linkable(m.attrs?.href)) h = `<a href="${esc(m.attrs.href)}">${h}</a>`
    }
    return h
  }).join('')
  const block = (n) => {
    switch (n.type) {
      case 'heading': { const k = Math.min(4, (n.attrs?.level ?? 1) + 1); return `<h${k}>${runs(n.content)}</h${k}>` }
      case 'paragraph': return `<p>${runs(n.content)}</p>`
      case 'bulletList': case 'taskList': return `<ul>${(n.content || []).map((x) => `<li>${(x.content || []).map(block).join('')}</li>`).join('')}</ul>`
      case 'orderedList': return `<ol>${(n.content || []).map((x) => `<li>${(x.content || []).map(block).join('')}</li>`).join('')}</ol>`
      case 'blockquote': return `<blockquote>${(n.content || []).map(block).join('')}</blockquote>`
      case 'table': return `<table border="1" cellpadding="6" style="border-collapse:collapse">${(n.content || []).map((r) => `<tr>${(r.content || []).map((c) => { const k = c.type === 'tableHeader' ? 'th' : 'td'; return `<${k}>${(c.content || []).map((p) => runs(p.content)).join('<br>')}</${k}>` }).join('')}</tr>`).join('')}</table>`
      case 'image': return ''
      default: return (n.content || []).map(block).join('')
    }
  }
  return nodes.map(block).join('\n')
}
async function copyDoc(markdown) {
  const nodes = smartNodes({ markdown: String(markdown || '').replace(PIC, ''), pics: [] })
  const words = plainText(nodes)
  try {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('plain')
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([htmlOf(nodes)], { type: 'text/html' }), 'text/plain': new Blob([words], { type: 'text/plain' }) })])
    return true
  } catch { return copyText(words) }
}

// ---------- Save as Word or PDF ----------
// Made here, then kept on the computer beside the meeting's note ("<its name> Smart Summary.docx",
// never over one you may have changed), with Show in Finder; on a phone, to the phone (the iPhone
// app's share sheet), as Save as Word is. say({ text, error, act, busy }).
async function saveSmart(m, s, format, say) {
  const pdf = format === 'pdf'
  say({ busy: true, text: pdf ? t('Making a PDF of the Smart Summary…') : t('Making a Word file of the Smart Summary…') })
  let r
  try { r = await makeSmartExport(m.id, s, format, { title: m.title, date: new Date(m.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) }) } catch (e) {
    say({ error: true, text: pdf ? t("Couldn't make the PDF: {error}", { error: e.message }) : t("Couldn't make the Word file: {error}", { error: e.message }) }); return
  }
  try {
    if (viaRelay && !iosApp && !androidApp) { download(r.data, r.name, r.type); say({ text: [leftOut(r), t('Downloading {name} to this device.', { name: r.name })].filter(Boolean).join(' '), error: !!r.lost }); return }
    const k = await keepExport(m.id, `smart-${format}`, r.data)
    if (viaRelay && iosApp) { await toIphone(k.url, r.name); say({ text: [leftOut(r), t('{name} is ready to save or share.', { name: r.name })].filter(Boolean).join(' ') }); return }
    const here = onThisComputer() && !(androidApp && viaRelay)
    const beside = k.kept ? t("{name} may have changed since it was made, so it's kept as it was.", { name: k.kept.replace(/^.*[\\/]/, '') }) : ''
    say({ text: [leftOut(r), beside, here ? t('Saved to {path}', { path: tilde(k.file) }) : t('Saved on your computer to {path}', { path: tilde(k.file) })].filter(Boolean).join(' '), error: !!r.lost, act: here ? { label: revealLabel(), run: () => api(`/meetings/${encodeURIComponent(m.id)}/reveal`, { method: 'POST', body: { format: `smart-${format}` } }).catch(() => {}) } : null })
  } catch (e) { say({ error: true, text: pdf ? t("Couldn't save the PDF: {error}", { error: e.message }) : t("Couldn't save the Word file: {error}", { error: e.message }) }) }
}

// Why it couldn't be written, and what to do: the model's limit, no model, another model to pick.
const openSettings = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
function Failed({ failed, modelName, onAgain, fallback }) {
  const code = failed.code
  const model = failed.model ? modelName(failed.model) : null
  const head = code === 'no_model' ? t('There\'s no model to write it with.') : code === 'limit' ? (model ? t('{model}, the model for Meeting notes, is at its usage limit.', { model }) : t('The model for Meeting notes is at its usage limit.')) : model ? t("The Smart Summary couldn't be written with {model}.", { model }) : t("The Smart Summary couldn't be written.")
  // (Its own words, the model's id in them by its name; at the limit, only what the provider said.)
  const why = String(failed.message || '').replace(code === 'limit' ? /^.*? is at its usage limit:\s*/ : /$^/, '').replace(/\b[a-z]+:[\w./-]+[\w-]/gi, (x) => (/^https?:/i.test(x) ? x : modelName(x)))
  const next = code === 'no_model' ? t('Sign in to an agent, or add an API key or a model on this computer in {place}.', { place: where('providers') })
    : code === 'limit' ? t('Try again once it resets, or pick another model for Meeting notes in {place}.', { place: where('models') })
      : code === 'nothing' || code === 'recording' || code === 'combined' ? '' : t('Try again, or pick another model for Meeting notes in {place}.', { place: where('models') })
  return (
    <div className="mt-sumerr sm-failed" role="alert">
      <p className="small"><b>{head}</b> {why}</p>
      {next && <p className="muted small">{next}</p>}
      <div className="sm-acts">
        {code === 'no_model' ? <button type="button" className="btn small" onClick={() => openSettings('providers')}><Icon name="layers" size={12} /> {t('Model Providers')}</button>
          : code !== 'nothing' && code !== 'recording' && code !== 'combined' && <button type="button" className="btn small" onClick={onAgain}><Icon name="refresh" size={12} /> {t('Try again')}</button>}
        {(code === 'limit' || code === 'too_small' || code === 'unreadable') && <button type="button" className="ghost-btn" onClick={() => openSettings('models')}>{t('Which Model Does What')}</button>}
        {fallback}
      </div>
    </div>
  )
}

// ---------- A meeting's view ----------
// data: the meeting as its page has it (data.smart: what the computer says of its Smart Summary).
// head: what goes over it (the Summary view's two halves).
export function SmartView({ data, modelName = (x) => x, onMsg, head = null }) {
  const id = data.id
  const brief = data.smart || null
  const [kept, setKept] = useState(null) // the Smart Summary, as the computer has it
  const [none, setNone] = useState(null) // { model, working, failed } when there's none
  const [job, setJob] = useState(null) // { model }: being written, as far as this page knows
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(null)
  const [said, setSaid] = useState(null)
  const [asked, setAsked] = useState(false) // Write again over your changes: asked first
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  const e = encodeURIComponent(id)
  const load = useCallback(async () => {
    try { const v = await api(`/meetings/${e}/smart`); if (!alive.current) return; setKept(v); setNone(null) } catch (err) {
      if (!alive.current) return
      if (err.status === 404 && err.data?.code === 'none') { setKept(null); setNone({ model: err.data.model || null, working: err.data.working || null, failed: err.data.failed || null }) } else setSaid({ error: true, text: err.message })
    }
  }, [e])
  // Read again as what the computer says of it changes: written, changed, stale, why not.
  const mark = `${brief?.at || ''}|${brief?.edited?.at || ''}|${brief?.stale}|${brief?.error?.at || ''}|${!!brief?.working}`
  useEffect(() => { load() }, [load, mark])
  const working = brief?.working || none?.working || job
  // While it's written: asked every second and a half, for the page to show it once it's done.
  useEffect(() => {
    if (!working) return undefined
    const tm = setInterval(async () => {
      const m = await api(`/meetings/${e}`).catch(() => null)
      if (!alive.current || !m) return
      if (!m.smart?.working) { setJob(null); refetch(`/meetings/${e}`); load() }
    }, 1500)
    return () => clearInterval(tm)
  }, [!!working, e, load]) // eslint-disable-line react-hooks/exhaustive-deps

  const write = async ({ again = false, replace = false } = {}) => {
    setBusy('write'); setSaid(null); setAsked(false)
    try {
      const r = await api(`/meetings/${e}/smart`, { method: 'POST', body: { again, replace } })
      if (r.working) setJob(r.working)
      else if (r.markdown) { setKept(r); setNone(null) } else load()
      refetch(`/meetings/${e}`)
    } catch (err) {
      if (err.data?.code === 'edited') setAsked(true)
      else setSaid({ error: true, text: err.message })
    } finally { setBusy(null) }
  }
  const cancel = async () => { await api(`/meetings/${e}/smart/stop`, { method: 'POST' }).catch(() => {}); setJob(null); setSaid({ text: kept ? t('Stopped. The one you had stays as it was.') : t('Stopped. Nothing was kept.') }); setTimeout(load, 300) }
  const save = async (markdown) => {
    setBusy('edit')
    try { const v = await api(`/meetings/${e}/smart`, { method: 'PUT', body: { markdown } }); setKept(v); setEditing(false); setSaid({ text: t('Your changes are kept. Write again asks before replacing them.') }); refetch(`/meetings/${e}`) } catch (err) { setSaid({ error: true, text: err.message }) } finally { setBusy(null) }
  }
  const copy = async () => setSaid(await copyDoc(kept?.markdown) ? { text: t('Copied the Smart Summary.') } : { error: true, text: t("Couldn't copy") })
  const saveAs = (format) => busy !== 'save' && (setBusy('save'), saveSmart(data, kept, format, (x) => { if (alive.current) setSaid(x) }).finally(() => alive.current && setBusy(null)))
  // The summary as it is, as a Word file: when the Smart Summary can't be written.
  const plainWord = data.summary && <button type="button" className="ghost-btn" onClick={() => exportAndSay(data, 'docx', (x) => alive.current && setSaid(x))}><Icon name="doc" size={12} /> {t('Save the summary as Word instead')}</button>
  const failed = !working && (none?.failed || brief?.error) ? { ...(none?.failed || brief.error), model: none?.model } : null
  const done = data.status === 'done'
  const whoWrites = (m) => (m ? modelName(m) : null)

  return (
    <section className="mt-notes sm-view" aria-label={t('Smart Summary')}>
      {head}
      {kept && !editing && (
        <div className="mt-phead mt-toolbar">
          <div className="mt-tools" role="group" aria-label={t('Smart Summary')}>
            <button type="button" className="mt-tool lead" onClick={() => (kept.edited ? setAsked(true) : write({ again: true }))} disabled={!!working || busy === 'write'}><Icon name="wand" size={13} /> {t('Write again')}</button>
            <button type="button" className="mt-tool" onClick={() => { setEditing(true); setSaid(null) }} disabled={!!working}><Icon name="edit" size={13} /> {t('Edit')}</button>
            <button type="button" className="mt-tool" onClick={copy}><Icon name="copy" size={13} /> {t('Copy')}</button>
          </div>
          <span className="mt-grow" />
          <div className="mt-tools" role="group" aria-label={t('Save as')}>
            <button type="button" className="mt-tool" data-format="docx" onClick={() => saveAs('docx')} disabled={busy === 'save'}><Icon name="doc" size={13} /> {t('Save as Word')}</button>
            <button type="button" className="mt-tool" data-format="pdf" onClick={() => saveAs('pdf')} disabled={busy === 'save'}><Icon name="file" size={13} /> PDF</button>
          </div>
        </div>
      )}
      {asked && (
        <div className="mt-stale sm-ask" role="alertdialog" aria-label={t('Write again?')}>
          <span>{t('You changed this Smart Summary. Writing it again replaces your changes with a new one.')}</span>
          <span className="sm-acts">
            <button type="button" className="btn small primary" onClick={() => write({ again: true, replace: true })}>{t('Write again')}</button>
            <button type="button" className="ghost-btn" onClick={() => setAsked(false)}>{t('Keep my changes')}</button>
          </span>
        </div>
      )}
      {working && (
        <div className="sm-working" role="status">
          <span className="aa-spin" />
          <span className="muted small">{working.model ? t('Writing the Smart Summary with {model}…', { model: modelName(working.model) }) : t('Writing the Smart Summary…')}</span>
          <button type="button" className="btn small" onClick={cancel}>{t('Cancel')}</button>
        </div>
      )}
      {kept?.stale && !working && !editing && (
        <p className="mt-stale small" role="status"><Icon name="alert" size={12} /> <span>{staleWords(kept.staleWhy)}</span> <button type="button" className="link-btn" onClick={() => (kept.edited ? setAsked(true) : write({ again: true }))}>{t('Write again')}</button></p>
      )}
      {said && <p className={`small sm-said ${said.error ? 'error-text' : 'muted'}`} role={said.error ? 'alert' : 'status'}>{said.busy && <span className="aa-spin" />} {said.text}{said.act && <> <button type="button" className="link-btn" onClick={said.act.run}>{said.act.label}</button></>}</p>}
      {failed && <Failed failed={failed} modelName={modelName} onAgain={() => write({ again: !!kept, replace: true })} fallback={plainWord} />}
      {kept && (editing
        ? <Editor markdown={kept.markdown} pics={kept.pics} busy={busy === 'edit'} onSave={save} onCancel={() => setEditing(false)} />
        : <SmartPreview markdown={kept.markdown} pics={kept.pics} meeting={id} />)}
      {kept && !editing && (
        <p className="muted small sm-foot">
          {kept.edited ? t('Written by {model} on {date}, then changed by you on {when}.', { model: modelName(kept.model), date: dayOf(kept.at), when: dayOf(kept.edited.at) }) : t('Written by {model} on {date}, from the transcript, the summary, your notes and the pictures.', { model: modelName(kept.model), date: dayOf(kept.at) })}
          {kept.cut ? ` ${t('The meeting was too long for the model to read whole, so the start of the transcript and the summary went in.')}` : ''}
        </p>
      )}
      {!kept && none && !working && !failed && (
        <div className="sm-empty">
          <p><b>{t('A summary ready to send as it is')}</b></p>
          <p className="muted small">{t('What the meeting was for, a short summary, a section for each topic, the decisions, the action items as a table and the screenshots where they belong. Written once by AI Assist and kept with the meeting, for you to read, change and save as Word or PDF.')}</p>
          {!done ? <p className="muted small">{t('It can be written once the meeting ends.')}</p>
            : none.model ? (
              <>
                <div className="sm-acts">
                  <button type="button" className="btn small primary" onClick={() => write()} disabled={busy === 'write'}><Icon name="wand" size={12} /> {t('Write the Smart Summary')}</button>
                </div>
                <p className="muted small">{t('Written by {model}, the model for Meeting notes in {place}.', { model: whoWrites(none.model), place: where('models') })}</p>
              </>
            ) : <Failed failed={{ code: 'no_model', message: '' }} modelName={modelName} fallback={plainWord} />}
        </div>
      )}
      {!kept && !none && !said && !working && !failed && <p className="muted small mt-loading">{t('Loading…')}</p>}
    </section>
  )
}
const dayOf = (iso) => new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short', year: 'numeric' })
function staleWords(why = []) {
  const what = why.map((x) => ({ transcript: t('what was said'), summary: t('the summary'), notes: t('your notes'), pictures: t('the pictures'), about: t("the meeting's name, time or people") }[x])).filter(Boolean)
  return what.length ? t('The meeting changed since this was written: {what}.', { what: what.join(', ') }) : t('The meeting changed since this was written.')
}

// ---------- Several meetings ----------
// The Smart Summary across the meetings picked (items) or a folder's (folder): each one's own first
// (written where there's none, a meeting at a time, saying which), then one across them, kept for
// them. Its document, with Write again, Edit, Copy and Save as Word or PDF, as a meeting's has.
export function SmartMany({ items = null, folder = null, onClose }) {
  const models = useChatModels()
  const modelName = (x) => models?.find((m) => m.id === x)?.label || String(x || '').replace(/^\w+:/, '')
  const list = items ? inOrder(items) : null
  const q = folder ? `folder=${encodeURIComponent(folder)}` : `ids=${list.map((x) => encodeURIComponent(x.id)).join(',')}`
  const body = folder ? { folder } : { ids: list.map((x) => x.id) }
  const [v, setV] = useState(null)
  const [said, setSaid] = useState(null)
  const [editing, setEditing] = useState(false)
  const [asked, setAsked] = useState(false)
  const [busy, setBusy] = useState(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  const load = useCallback(async () => {
    try { const x = await api(`/meetings/many/smart?${q}`); if (alive.current) setV(x) } catch (err) {
      if (!alive.current) return
      if (err.status === 404 && err.data?.code === 'none') setV({ ...err.data, markdown: null })
      else setV({ error: { message: err.message }, markdown: null, missing: [] })
    }
  }, [q])
  useEffect(() => { load() }, [load])
  const working = v?.working
  useEffect(() => {
    if (!working) return undefined
    const tm = setInterval(load, 1200)
    return () => clearInterval(tm)
  }, [!!working, load]) // eslint-disable-line react-hooks/exhaustive-deps
  const n = folder ? v?.ids?.length || 0 : list.length
  const over = n > MANY
  const write = async ({ again = false, replace = false } = {}) => {
    setBusy('write'); setSaid(null); setAsked(false)
    try { setV(await api('/meetings/many/smart', { method: 'POST', body: { ...body, again, replace } })) } catch (err) { if (err.data?.code === 'edited') setAsked(true); else setSaid({ error: true, text: err.message }) } finally { setBusy(null) }
  }
  const cancel = async () => { await api('/meetings/many/smart/stop', { method: 'POST', body }).catch(() => {}); setSaid({ text: t('Stopped. What was written for each meeting is kept.') }); setTimeout(load, 300) }
  const save = async (markdown) => {
    setBusy('edit')
    try { setV(await api('/meetings/many/smart', { method: 'PUT', body: { ...body, markdown } })); setEditing(false); setSaid({ text: t('Your changes are kept. Write again asks before replacing them.') }) } catch (err) { setSaid({ error: true, text: err.message }) } finally { setBusy(null) }
  }
  const saveAs = async (format) => {
    const pdf = format === 'pdf'
    setBusy('save'); setSaid({ busy: true, text: pdf ? t('Making a PDF of the Smart Summary…') : t('Making a Word file of the Smart Summary…') })
    try {
      const r = await makeSmartManyExport(v, format)
      if (viaRelay && !iosApp && !androidApp) { download(r.data, r.name, r.type); setSaid({ text: t('Downloading {name} to this device.', { name: r.name }) }); return }
      const res = await fetch(apiUrl(`/meetings/many/keep?format=${format}&smart=1&ids=${v.ids.map(encodeURIComponent).join(',')}`), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: r.data })
      const out = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(plainError(out.error || '', { status: res.status }))
      if (viaRelay && iosApp) { await toIphone(apiUrl(`/meetings/many/kept/${format}`), r.name); setSaid({ text: t('{name} is ready to save or share.', { name: r.name }) }); return }
      const here = onThisComputer()
      setSaid({ text: here ? t('Saved to {path}', { path: tilde(out.file) }) : t('Saved on your computer to {path}', { path: tilde(out.file) }), act: here ? { label: revealLabel(), run: () => api('/meetings/many/reveal', { method: 'POST', body: { format } }).catch(() => {}) } : null })
    } catch (err) { setSaid({ error: true, text: pdf ? t("Couldn't make the PDF: {error}", { error: err.message }) : t("Couldn't make the Word file: {error}", { error: err.message }) }) } finally { setBusy(null) }
  }
  const title = folder ? t('Combined summary of {folder}', { folder }) : t('Combined summary of {n} meetings', { n })
  const missing = v?.missing?.length || 0
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="mt-fix sm-many">
        {over ? <p className="error-text small" role="alert">{t('Up to {max} meetings go in one Smart Summary, and {n} are selected. Clear a few first.', { max: MANY, n })}</p>
          : !v ? <p className="muted small">{t('Loading…')}</p>
            : working ? (
              <div className="sm-working" role="status">
                <span className="aa-spin" />
                <span className="muted small">{working.step === 'meetings' ? t('Meeting {i} of {n}: its own Smart Summary, {title}…', { i: working.done + 1, n: working.of, title: working.title || '' }) : working.model ? t('Writing the Smart Summary across them with {model}…', { model: modelName(working.model) }) : t('Writing the Smart Summary across them…')}</span>
                <button type="button" className="btn small" onClick={cancel}>{t('Cancel')}</button>
              </div>
            ) : v.markdown ? (
              <>
                <div className="mt-phead mt-toolbar">
                  <div className="mt-tools" role="group" aria-label={t('Smart Summary')}>
                    <button type="button" className="mt-tool lead" onClick={() => (v.edited ? setAsked(true) : write({ again: true }))} disabled={!!busy}><Icon name="wand" size={13} /> {t('Write again')}</button>
                    <button type="button" className="mt-tool" onClick={() => setEditing(true)} disabled={!!busy || editing}><Icon name="edit" size={13} /> {t('Edit')}</button>
                    <button type="button" className="mt-tool" onClick={async () => setSaid(await copyDoc(v.markdown) ? { text: t('Copied the Smart Summary.') } : { error: true, text: t("Couldn't copy") })}><Icon name="copy" size={13} /> {t('Copy')}</button>
                  </div>
                  <span className="mt-grow" />
                  <div className="mt-tools" role="group" aria-label={t('Save as')}>
                    <button type="button" className="mt-tool" data-format="docx" onClick={() => saveAs('docx')} disabled={!!busy}><Icon name="doc" size={13} /> {t('Save as Word')}</button>
                    <button type="button" className="mt-tool" data-format="pdf" onClick={() => saveAs('pdf')} disabled={!!busy}><Icon name="file" size={13} /> PDF</button>
                  </div>
                </div>
                {v.stale && <p className="mt-stale small" role="status"><Icon name="alert" size={12} /> <span>{t('A meeting in it changed since this was written, or one was added or taken out.')}</span> <button type="button" className="link-btn" onClick={() => (v.edited ? setAsked(true) : write({ again: true }))}>{t('Write again')}</button></p>}
                {editing ? <Editor markdown={v.markdown} pics={[]} busy={busy === 'edit'} onSave={save} onCancel={() => setEditing(false)} /> : <div className="sm-many-doc"><SmartPreview markdown={v.markdown} /></div>}
                <p className="muted small sm-foot">{v.edited ? t('Written by {model} on {date}, then changed by you on {when}.', { model: modelName(v.model), date: dayOf(v.at), when: dayOf(v.edited.at) }) : t("Written by {model} on {date}, from each meeting's own Smart Summary.", { model: modelName(v.model), date: dayOf(v.at) })}</p>
              </>
            ) : (
              <div className="sm-empty">
                <p className="muted small">{t('One document across them: the themes that run through them, the decisions and action items with the meeting and day each came from, and a contents list. Written from each meeting\'s own Smart Summary, so it costs little, and kept for these meetings.')}</p>
                {missing > 0 && <p className="muted small">{missing === 1 ? t("One of them has no Smart Summary of its own yet, so it's written first.") : t('{n} of them have no Smart Summary of their own yet, so those are written first.', { n: missing })}</p>}
                <div className="sm-acts"><button type="button" className="btn small primary" onClick={() => write()} disabled={!!busy}><Icon name="wand" size={12} /> {t('Write the Smart Summary')}</button></div>
              </div>
            )}
        {asked && (
          <div className="mt-stale sm-ask" role="alertdialog" aria-label={t('Write again?')}>
            <span>{t('You changed this Smart Summary. Writing it again replaces your changes with a new one.')}</span>
            <span className="sm-acts"><button type="button" className="btn small primary" onClick={() => write({ again: true, replace: true })}>{t('Write again')}</button><button type="button" className="ghost-btn" onClick={() => setAsked(false)}>{t('Keep my changes')}</button></span>
          </div>
        )}
        {v?.error && !working && <Failed failed={v.error} modelName={modelName} onAgain={() => write({ again: !!v.markdown, replace: true })} />}
        {said && <p className={`small sm-said ${said.error ? 'error-text' : 'muted'}`} role={said.error ? 'alert' : 'status'}>{said.busy && <span className="aa-spin" />} {said.text}{said.act && <> <button type="button" className="link-btn" onClick={said.act.run}>{said.act.label}</button></>}</p>}
        <div className="mt-dialog-acts"><button type="button" className="ghost-btn" onClick={onClose}>{t('Close')}</button></div>
      </div>
    </Dialog>
  )
}

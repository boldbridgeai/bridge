// What you shared to Bridge AI from another app on the phone, and where it goes (shared.js): one
// sheet over Bridge AI, as it opens with them. To: the computer showing, another of your computers
// (switched to, and the sheet comes back there), or this phone's own tools (phone.js). On a
// computer: its Bridge AI Inbox (the first choice: nothing there asks first), a folder there (its
// Downloads, an agent's folder, a place), one of its tools that takes them, or what you want in your
// words, for Chief of Staff or an agent there. Files go first, each in its turn, a part at a time,
// checked where they land (Transfers.jsx sendFiles, server/transfers.js), then the tool's form opens
// on them there, or Chief of Staff gets them with your words; what a tool makes lands beside them,
// and Save brings it back to the phone. Once they're there the phone lets go of its copies; Cancel
// lets go too. Scan Paper (when the phone has a scanner) puts the pages, as one PDF, in their place,
// with Make Searchable picked where the computer has it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../components/Icon.jsx'
import { api, usePoll, phoneComputers, refetch } from '../api.js'
import { t } from '../i18n/index.js'
import { useTools, toolsFor, openTool, askChief, atOnce, filesLabel, groupColor, OTHER } from '../components/tools/toolsapi.js'
import { askText, toolSaid } from '../tools.js'
import { sendFiles, stopSending, intoOptions, intoBody, HostedNote, fmtSize } from '../components/Transfers.jsx'
import { useShared, letGo, filesOf, whatOf, EACH } from './shared.js'
import { phoneSide, openOnPhone, scanPaper, thisPhone } from './phone.js'
import './share.css'

export default function SharedHost() {
  const batch = useShared()
  // The one showing: kept after the phone lets go of it, to say where it went.
  const [shown, setShown] = useState(null)
  useEffect(() => { if (batch && batch.id !== shown?.id) setShown(batch) }, [batch, shown?.id])
  if (!shown) return null
  return <SharedSheet key={shown.id} batch={shown} onClose={() => setShown(null)} />
}

// Your computers, as the phone page has them (none in a browser with only one).
function useComputers() {
  const api_ = phoneComputers()
  const [list, setList] = useState(() => api_?.list() || [])
  useEffect(() => api_?.subscribe(() => setList(api_.list())), [api_])
  return { list, open: (r) => api_?.open(r) }
}

const IMAGE = /^image\/(jpeg|png|gif|webp|heic|heif|avif|bmp)$/
const PICTURE_MAX = 15 * 1024 * 1024 // a thumbnail is read whole: not of a bigger one

function SharedSheet({ batch, onClose }) {
  const [things, setThings] = useState(() => filesOf(batch))
  const [scanned, setScanned] = useState(false)
  const cat = useTools()
  // (Where it can go there, asked again every few seconds while the sheet is up: it says at once
  // when the computer stops answering, and when it's back.)
  const { data: plan, error: planError } = usePoll('/transfers/plan', 5000)
  const { data: fleet } = usePoll('/fleet', 30000)
  const computers = useComputers()
  const here = computers.list.find((c) => c.current) || null
  const device = plan?.device || here?.name || t('your computer')
  const away = here?.online === false || !!planError
  const [side, setSide] = useState({ tools: [], scan: false })
  useEffect(() => { let live = true; phoneSide(things).then((s) => live && setSide(s), () => {}); return () => { live = false } }, [things])
  const phone = thisPhone() || t('Phone')
  const [to, setTo] = useState('computer') // or 'phone'
  const [menu, setMenu] = useState(false)
  const [pick, setPick] = useState({ kind: 'inbox' }) // { kind: 'inbox' | 'folder' (v) | 'tool' (id) | 'ask' | 'phone' (id) }
  const [folders, setFolders] = useState(false)
  const [all, setAll] = useState(false)
  const [say, setSay] = useState('')
  const [who, setWho] = useState('chief')
  const [run, setRun] = useState(null) // { ups } while sending; { landed, where } once in; { error }
  const [switching, setSwitching] = useState(null)
  const sayRef = useRef(null)
  const [, tick] = useState(0)

  const total = things.reduce((n, f) => n + (f.size || 0), 0)
  const big = things.filter((f) => f.size > EACH)
  const tools = cat ? toolsFor(cat, things) : []
  const shownTools = all ? tools : tools.slice(0, 4)
  const folderOpts = intoOptions(plan?.destinations, plan?.here).filter((o) => o.v !== 'inbox' && !o.off)
  const agents = (fleet?.agents || []).filter((a) => !a.chief && !a.plainChat && a.paneId).slice(0, 20)
  const going = !!run?.ups
  const tool = pick.kind === 'tool' ? tools.find((x) => x.id === pick.id) : pick.kind === 'phone' ? side.tools.find((x) => x.id === pick.id) : null

  // A scan in their place: Make Searchable, where the computer has it.
  useEffect(() => { if (scanned && tools.some((x) => x.id === 'pdf-searchable')) setPick({ kind: 'tool', id: 'pdf-searchable' }) }, [scanned, cat]) // eslint-disable-line react-hooks/exhaustive-deps
  // How far it's got, while it goes.
  useEffect(() => { if (!going) return undefined; const i = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(i) }, [going])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape' && !going) { e.stopPropagation(); cancel() } }
    window.addEventListener('keydown', k, true)
    return () => window.removeEventListener('keydown', k, true)
  })

  const cancel = () => { letGo(batch); onClose() }
  const pickTo = (where) => {
    setMenu(false)
    if (where === 'phone') { setTo('phone'); setPick(side.tools[0] ? { kind: 'phone', id: side.tools[0].id } : { kind: 'inbox' }); return }
    if (where === 'computer') { setTo('computer'); setPick({ kind: 'inbox' }); return }
    // Another computer: Bridge AI opens there, and this comes back there (the phone still holds them).
    setSwitching(where.name)
    computers.open(where.relay)
  }
  const scan = async () => {
    try {
      const pdf = await scanPaper()
      if (!pdf) return
      setThings([pdf])
      setScanned(true)
      setTo('computer')
      setPick({ kind: 'inbox' })
    } catch (e) { setRun({ error: e.message }) }
  }

  // Sent, each in its turn; what didn't go is said, and Try Again sends what's left.
  const send = async () => {
    if (big.length) return
    if (to === 'phone') {
      try {
        const files = await Promise.all(things.map((f) => (f.blob ? f.blob() : f)))
        letGo(batch)
        onClose()
        openOnPhone(pick.id, files)
      } catch (e) { setRun({ error: e.message }) }
      return
    }
    const asked = pick.kind === 'ask' && say.trim()
    if (pick.kind === 'ask' && !asked) { sayRef.current?.focus(); return }
    const into = pick.kind === 'folder' ? intoBody(pick.v) : { where: 'inbox' }
    const was = run?.landed || []
    const left = things.filter((f, i) => !was[i])
    const ups = sendFiles(left, into, device)
    setRun({ ups, landed: was })
    const out = await Promise.all(ups.map((u) => u.done))
    const landed = [...was]
    let k = 0
    things.forEach((f, i) => { if (!landed[i]) { const u = out[k++]; if (u.state === 'done') landed[i] = u.result } })
    const failed = out.find((u) => u.state !== 'done')
    if (failed) { setRun({ landed, error: failed.state === 'stopped' ? t('Stopped. What came so far was let go there.') : failed.error || t('It didn\'t go.') }); return }
    // All there: the phone lets go of its copies (and of what was shared, when a scan went instead).
    letGo(batch)
    const files = landed.map((r) => ({ file: r.path, name: r.name }))
    if (pick.kind === 'tool' && tool) { onClose(); openTool(tool.id, files, 'share', { now: atOnce(tool) }); return }
    if (asked) {
      setRun({ landed, ups: [], handing: true })
      // A tool's name alone runs it, with no model; anything else goes to Chief of Staff (or the agent picked).
      const said = cat && toolSaid(asked, files.map((f) => f.name), toolsFor(cat, files))
      try {
        if (said) { onClose(); openTool(said.id, files, 'share', { now: atOnce(said) }); return }
        const values = { files: { list: files.map((f) => f.file) }, what: asked }
        if (who === 'chief') await askChief(OTHER, values)
        else {
          const { text } = askText({ ...OTHER, prompt: t(OTHER.prompt) }, { files: values.files.list, what: asked })
          await api(`/agents/${encodeURIComponent(who)}/prompt`, { method: 'POST', body: { text, typed: true } })
          window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: who, view: 'chat' } }))
          refetch('/fleet')
        }
        onClose()
      } catch (e) { setRun({ landed, error: t('They\'re in {where} on {device}, but {who} didn\'t get them: {error}', { where: landed[0]?.where || t('Bridge AI Inbox'), device, who: who === 'chief' ? t('Chief of Staff') : agents.find((a) => a.paneId === who)?.title || t('the agent'), error: e.message }), sent: true }) }
      return
    }
    setRun({ landed, done: true })
  }
  const stop = () => { for (const u of run?.ups || []) if (u.state !== 'done') stopSending(u) }

  // ---------- what's shown ----------
  const head = scanned ? t('Send the scan') : t('Send {what}', { what: things.length === 1 ? things[0].name : whatOf(batch) })
  const row = (key, on, onPick, icon, color, label, sub, more = null) => (
    <button key={key} type="button" role="radio" aria-checked={on} className={`sh-row${on ? ' on' : ''}`} onClick={onPick} disabled={going} data-pick={key}>
      <span className="tl-head-ico sh-ico" data-c={color}><Icon name={icon} size={14} /></span>
      <span className="sh-text"><b>{label}</b>{sub && <span className="muted small">{sub}</span>}</span>
      {more}
      <span className="sh-check" aria-hidden="true">{on && <Icon name="check" size={14} />}</span>
    </button>
  )

  // Handing them to Chief of Staff or an agent: the sheet steps aside, so the line asking about its AI
  // provider (when this phone hasn't allowed it yet: AiConsent.jsx) can be seen and answered.
  if (run?.handing) return null
  if (run?.done || run?.sent) {
    const where = run.landed[0]?.where || t('Bridge AI Inbox')
    const renamed = run.landed.filter((r) => r?.renamed)
    return createPortal(
      <div className="modal-backdrop sh-backdrop">
        <div className="modal sh-sheet" role="dialog" aria-label={t('Sent')}>
          <header className="modal-head"><span className="tl-head-ico" data-c="green"><Icon name="check" size={16} /></span><h3>{t('Sent to {device}', { device })}</h3></header>
          <p className="sh-said">{run.landed.length === 1 ? t('{name} is in {where} on {device}.', { name: run.landed[0].name, where, device }) : t('{n} files are in {where} on {device}.', { n: run.landed.length, where, device })}</p>
          {run.landed[0]?.folder && <p className="muted small sh-where">{run.landed[0].folder}</p>}
          {renamed.map((r) => <p key={r.path} className="muted small">{t('Saved as {name}: there was one with its name already.', { name: r.name })}</p>)}
          {run.error && <p className="error-text small" role="alert">{run.error}</p>}
          <footer className="modal-foot"><button type="button" className="btn small primary" onClick={onClose} autoFocus>{t('Done')}</button></footer>
        </div>
      </div>,
      document.body,
    )
  }

  const got = (run?.ups || []).reduce((n, u) => n + (u.state === 'done' ? u.size : u.got || 0), 0) + things.reduce((n, f, i) => n + (run?.ups && run.landed?.[i] ? f.size : 0), 0)
  const sending = run?.ups && run.ups.find((u) => u.state !== 'done')
  return createPortal(
    <div className="modal-backdrop sh-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !going) cancel() }}>
      <div className="modal sh-sheet" role="dialog" aria-label={head} data-shared={batch.id}>
        <header className="modal-head">
          <span className="tl-head-ico" data-c="indigo"><Icon name={scanned ? 'scan' : 'upload'} size={16} /></span>
          <h3>{head}</h3>
          <button type="button" className="win-btn" onClick={cancel} disabled={going} aria-label={t('Cancel')} title={t('Cancel')}><Icon name="x" size={14} /></button>
        </header>
        <Thumbs things={things} />
        <p className="muted small sh-size">{t('From another app')} · {fmtSize(total)}</p>
        {batch.left?.length > 0 && !scanned && <p className="small sh-left" role="note"><Icon name="info" size={12} /> {batch.left.length === 1 ? t('{name} was too big to take from the phone (2 GB at most), so it was left out.', { name: batch.left[0].name }) : t('{n} files were too big to take from the phone (2 GB at most), so they were left out.', { n: batch.left.length })}</p>}
        {big.length > 0 && <p className="error-text small" role="alert">{t('{name} is too big to send from the phone: 2 GB at most.', { name: big[0].name })}</p>}

        {/* To: this computer, another of yours, or this phone. */}
        <div className="sh-to">
          <span className="muted small">{t('To')}</span>
          <button type="button" className="sh-to-btn" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((x) => !x)} disabled={going}>
            <Icon name={to === 'phone' ? 'phone' : 'laptop'} size={14} />
            <b>{to === 'phone' ? t('This {phone}', { phone }) : device}</b>
            <Icon name="down" size={12} />
          </button>
        </div>
        {menu && (
          <div className="sh-menu" role="menu">
            {(computers.list.length ? computers.list : [{ relay: null, name: device, current: true, online: !away }]).map((c) => (
              <button key={c.relay || 'here'} type="button" role="menuitemradio" aria-checked={c.current && to === 'computer'} onClick={() => pickTo(c.current ? 'computer' : c)}>
                <Icon name="laptop" size={14} /><span>{c.name}</span>
                <span className="muted small">{c.online === false ? t('Offline') : c.current ? t('Showing') : ''}</span>
              </button>
            ))}
            {side.tools.length > 0 && <button type="button" role="menuitemradio" aria-checked={to === 'phone'} onClick={() => pickTo('phone')}><Icon name="phone" size={14} /><span>{t('This {phone}', { phone })}</span><span className="muted small">{t('Its own tools, offline')}</span></button>}
          </div>
        )}
        {switching && <p className="muted small" role="status">{t('Opening {name}… What you shared comes with you.', { name: switching })}</p>}

        {to === 'computer' && (
          <div className="sh-list" role="radiogroup" aria-label={t('Where it goes')}>
            {away && <p className="small sh-away" role="alert">{t('{name} isn\'t answering right now. What you shared waits on the phone: send it once it\'s back, or pick another computer.', { name: device })}</p>}
            {row('inbox', pick.kind === 'inbox', () => setPick({ kind: 'inbox' }), 'archive', 'blue', t('Bridge AI Inbox'), plan?.destinations?.inbox ? t('{path} on {device}', { path: plan.destinations.inbox.path, device }) : t('On {device}', { device }))}
            {folderOpts.length > 0 && row('folder', pick.kind === 'folder', () => { setFolders(true); setPick({ kind: 'folder', v: pick.v || folderOpts[0].v }) }, 'folder', 'blue', t('A folder on {device}', { device }), pick.kind === 'folder' ? null : t('Downloads, an agent\'s folder or a place'))}
            {pick.kind === 'folder' && folders && (
              <label className="na-field sh-folder">
                <span className="tl-sr">{t('Folder')}</span>
                <select value={pick.v} onChange={(e) => setPick({ kind: 'folder', v: e.target.value })} disabled={going}>
                  {folderOpts.filter((o) => !o.group).map((o) => <option key={o.v} value={o.v}>{`${o.label} (${o.sub})`}</option>)}
                  {folderOpts.some((o) => o.group === 'agents') && <optgroup label={t('Agents\' folders')}>{folderOpts.filter((o) => o.group === 'agents').map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</optgroup>}
                  {folderOpts.some((o) => o.group === 'places') && <optgroup label={t('Places')}>{folderOpts.filter((o) => o.group === 'places').map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}</optgroup>}
                </select>
              </label>
            )}
            {tools.length > 0 && <div className="sh-head">{t('Tools for {what}', { what: filesLabel(things) })}</div>}
            {shownTools.map((x) => row(x.id, pick.kind === 'tool' && pick.id === x.id, () => setPick({ kind: 'tool', id: x.id }), x.icon, x.color || groupColor(x.group), t(x.name), t(x.about)))}
            {tools.length > shownTools.length && <button type="button" className="link-btn small sh-more" onClick={() => setAll(true)}>{t('All {n} tools for them', { n: tools.length })}</button>}
            <div className="sh-head">{t('Or say what you want')}</div>
            <div className={`sh-say${pick.kind === 'ask' ? ' on' : ''}`}>
              <Icon name="helm" size={14} />
              <input ref={sayRef} value={say} onChange={(e) => { setSay(e.target.value); setPick({ kind: 'ask' }) }} onFocus={() => setPick({ kind: 'ask' })} placeholder={t('One PDF, then sign it')} aria-label={t('What you want done with them')} disabled={going} enterKeyHint="send" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send() } }} />
              {agents.length > 0 && (
                <select className="sh-who" value={who} onChange={(e) => setWho(e.target.value)} aria-label={t('Who does it')} disabled={going}>
                  <option value="chief">{t('Chief of Staff')}</option>
                  {agents.map((a) => <option key={a.paneId} value={a.paneId}>{a.title || a.label || a.kind}</option>)}
                </select>
              )}
            </div>
            {side.scan && !scanned && <button type="button" className="sh-scan" onClick={scan} disabled={going}><Icon name="camera" size={14} /> {t('Scan Paper instead')}</button>}
          </div>
        )}
        {to === 'phone' && (
          <div className="sh-list" role="radiogroup" aria-label={t('Tools on this {phone}', { phone })}>
            <p className="muted small">{t('Worked on this {phone}, offline: nothing is sent anywhere.', { phone })}</p>
            {side.tools.map((x) => row(`phone-${x.id}`, pick.kind === 'phone' && pick.id === x.id, () => setPick({ kind: 'phone', id: x.id }), x.icon, x.color || groupColor(x.group), t(x.name), t(x.about)))}
          </div>
        )}

        {to === 'computer' && plan && <HostedNote hosted={plan.hosted} total={total} device={device} />}
        {sending && (
          <div className="sh-going" role="status">
            <span className="small">{t('Sending {name} to {device}… {got} of {total}', { name: sending.name, device, got: fmtSize(got), total: fmtSize(total) })}</span>
            <div className="save-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={total ? Math.round((got / total) * 100) : 0}><span style={{ width: `${total ? Math.min(100, (got / total) * 100) : 0}%` }} /></div>
            {sending.state === 'waiting' && <span className="muted small">{t('Waiting for {device}… It carries on by itself.', { device })}</span>}
          </div>
        )}
        {run?.error && <p className="error-text small" role="alert">{run.error}</p>}
        <footer className="modal-foot">
          <span className="muted small sh-what">{to === 'phone' ? t('Opens on this {phone}', { phone }) : pick.kind === 'tool' && tool ? t('Sent to the Inbox, then {tool} there', { tool: t(tool.name) }) : pick.kind === 'ask' ? t('Sent to the Inbox, then to {who}', { who: who === 'chief' ? t('Chief of Staff') : agents.find((a) => a.paneId === who)?.title || t('the agent') }) : null}</span>
          {going
            ? <button type="button" className="btn small" onClick={stop}>{t('Stop')}</button>
            : <button type="button" className="btn small" onClick={cancel}>{t('Cancel')}</button>}
          <button type="button" className="btn small primary" onClick={send} disabled={going || big.length > 0 || !things.length || (to === 'computer' && away) || (to === 'phone' && !tool) || !!switching} data-go>
            {run?.error && !run.sent ? t('Try again') : to === 'phone' ? t('Open') : t('Send')}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  )
}

// The pictures shared, small, and an icon for anything else (a few at most).
function Thumbs({ things }) {
  const [urls, setUrls] = useState({})
  const few = things.slice(0, 4)
  useEffect(() => {
    let live = true
    const made = []
    for (const f of few) {
      if (!IMAGE.test(f.type || '') || f.size > PICTURE_MAX) continue
      ;(f.blob ? f.blob() : Promise.resolve(f)).then((b) => { if (!live) return; const u = URL.createObjectURL(b); made.push(u); setUrls((x) => ({ ...x, [f.name]: u })) }, () => {})
    }
    return () => { live = false; for (const u of made) URL.revokeObjectURL(u) }
  }, [things]) // eslint-disable-line react-hooks/exhaustive-deps
  const more = things.length - few.length
  return (
    <div className="sh-thumbs" aria-hidden="true">
      {few.map((f, i) => (urls[f.name]
        ? <img key={i} src={urls[f.name]} alt="" onError={() => setUrls((x) => ({ ...x, [f.name]: null }))} />
        : <span key={i} className="sh-thumb"><Icon name={/^image\//.test(f.type || '') ? 'image' : /pdf$/.test(f.type || '') ? 'file' : f.words ? (f.words.some((w) => w.kind === 'link') ? 'link' : 'type') : 'doc'} size={18} /></span>))}
      {more > 0 && <span className="sh-thumb sh-more-n">+{more}</span>}
    </div>
  )
}

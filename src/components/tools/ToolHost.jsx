import { useCallback, useEffect, useState, Suspense } from 'react'
import { lazyRetry } from '../../lazyRetry.js'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { t } from '../../i18n/index.js'
import { ToolDialog, ToolPicker, JobTray, AskForm, MachineTool, SecurityCheck, ScreenshotStudio } from '../../lazy.jsx'
import { useTools, useJobs, toolsFor, runTool, atOnce, askChief, sendUp, extOf, OTHER } from './toolsapi.js'
import { api, refetch, viaRelay, phoneApp } from '../../api.js'
import { fmtSize } from '../files/fsapi.js'
import { MEDIA, asksFirst, TOOLS } from '../../tools.js'
import { pick as pickToTranscribe } from '../meetings/transcribefiles.js'
import { whiteboards as studioHere } from '../whiteboard/links.js'
import './tools.css'

// The phone's own tools (src/phonetools), through the relay: their forms, run on the phone. Their
// code comes as Bridge AI opens there, and is asked for again until it comes (lazyRetry.js): a link
// that dropped as it came took all of Bridge AI down ("Bridge AI hit an error").
const PhoneHost = viaRelay ? lazyRetry(() => import('../../phonetools/PhoneHost.jsx')) : null

// Mounted once (App.jsx), in every window with this computer's tools: a tool's form or the tools for
// some files, from wherever they're asked for (toolsapi.js openTool, offerTools: a right-click,
// ⌘K, the Tools page, Studio's Tools button, the desktop app's Dock); PDFs, pictures and documents
// dropped anywhere in the window that nothing there takes (a message box, Studio's folders and a
// meeting take their own; audio and video are Transcribe's: transcribehost.jsx), with a sign while
// they're over it; a job for Chief of Staff (openAsk): its form, or Chief of Staff started on one
// that asks nothing; a tool with a screen of its own (Network Speed, What's Using Space, Battery
// Health, Disk Speed: MachineTool.jsx; tab: the part of it to open at, What's Using Space's
// Recommendations or Overview), also when it's asked for by its old name as a job for Chief of
// Staff, and Post-Quantum Check (SecurityCheck.jsx); Screenshot Studio, with the picture it was
// opened for (ScreenshotStudio.jsx); and the tray of jobs run from this window.
// A PDF opened from Finder (Open With, or as the app that opens PDFs) or dropped on the Dock icon
// alone (the desktop app's opened) opens in Studio, its pages to read, find in and sign, with the
// tools a click away there; one Studio can't reach (on no disk Bridge AI reads), and several at
// once, get the tools for them as before.

// A file of this device's, as a tool takes it: its path when the desktop app has one (so what's made
// goes beside it), else the file itself, sent when it runs.
// (src: the file itself all the same, for what works in the window: Screenshot Studio.)
const asFile = (blob) => { const p = window.bridgeApp?.pathOf?.(blob); return p ? { file: p, name: blob.name, size: blob.size, src: blob } : { blob, name: blob.name, size: blob.size } }
const isMedia = (type, name) => /^(audio|video)\//.test(type || '') || MEDIA.includes(extOf(name))
// What's dragged is for the tools: files of a kind that says it isn't audio or video (a folder, or a
// file with no kind given, is Transcribe's to look at).
const forTools = (dt) => [...(dt?.types || [])].includes('Files') && [...(dt?.items || [])].some((i) => i.kind === 'file' && i.type && !/^(audio|video)\//.test(i.type))

export default function ToolHost() {
  const cat = useTools()
  const jobs = useJobs()
  const [open, setOpen] = useState(null) // { tool, files, door }, { ask, files, door }, { screen, door }, { studio, files, door } or { pick: files, door }
  const [over, setOver] = useState(false)
  const [inForm, setInForm] = useState(() => new Set()) // jobs a form is showing (not the tray)
  const [note, setNote] = useState(null)
  const say = (x) => { setNote(x); setTimeout(() => setNote((y) => (y === x ? null : y)), 4000) }

  const start = useCallback(async (tool, files, door) => {
    if (tool.link === 'screenshot') { setOpen({ studio: tool, files, door }); return }
    // Nothing to ask: it runs now (its job in the tray); else its form.
    if (atOnce(tool) && (tool.files === 'none' || files.length) && toolsFor(cat, files).some((x) => x.id === tool.id || tool.files === 'none')) {
      try { await runTool({ id: tool.id, files, door, machine: files.find((f) => f.machine)?.machine || null }) } catch (e) { say(`${e.message}${e.data?.fix ? ` ${e.data.fix}` : ''}`) }
      return
    }
    setOpen({ tool, files, door })
  }, [cat])

  useEffect(() => {
    const on = (e) => {
      const d = e.detail || {}
      if (d.opened && studioHere && d.files?.length === 1 && extOf(d.files[0].name) === 'pdf' && d.files[0].file) {
        api('/mac/opened', { method: 'POST', body: { file: d.files[0].file } }).then((r) => {
          if (r?.at) window.dispatchEvent(new CustomEvent('bridge-open-studio', { detail: { root: r.at.root, path: r.at.path } }))
          else if (cat) setOpen({ pick: d.files, door: 'drop' })
          else say(t('Bridge AI can\'t open {name}: it isn\'t on a disk Bridge AI reads.', { name: d.files[0].name }))
        }, (x) => say(x.message))
        return
      }
      // (Calculate and Convert is CalcHost.jsx's, which needs none of this computer's tools.)
      if (d.id === 'calc' || !cat) return
      // (The phone's own, run on the phone: PhoneHost.)
      if (d.where === 'phone' || d.where === 'away') return
      const files = d.files || []
      // (A job that's a tool with a screen now opens its screen.)
      const screen = cat.tools.find((x) => x.screen && x.id === (d.id || d.ask))
      if (screen) { setOpen({ screen, door: d.door || 'page', tab: d.tab || null }); return }
      if (d.ask) {
        const ask = d.ask === 'other' ? OTHER : cat.asks.find((x) => x.id === d.ask)
        if (!ask) { say(TOOLS.some((x) => x.id === d.ask) ? t('That tool can\'t run on this computer.') : t('Chief of Staff can\'t do that on this computer.')); return }
        if (asksFirst(ask)) setOpen({ ask, files, door: d.door || 'page' })
        else askChief(ask, {}).catch((x) => say(x.message))
      } else if (d.id) {
        const tool = cat.tools.find((x) => x.id === d.id)
        if (!tool) { say(t('That tool can\'t run on this computer.')); return }
        if (tool.link === 'transcribe') { pickToTranscribe(); return }
        if (tool.link === 'screenshot') { setOpen({ studio: tool, files, door: d.door || 'page' }); return }
        if (d.now) start(tool, files, d.door || 'page')
        else setOpen({ tool, files, door: d.door || 'page' })
      } else if (files.length) setOpen({ pick: files, door: d.door || 'menu' })
    }
    window.addEventListener('bridge-tool', on)
    return () => window.removeEventListener('bridge-tool', on)
  }, [cat, start])

  // Something moved to this computer's Trash from a phone (What's Using Space's Recommendations):
  // every window here says so, naming the phone, as a screen session's card does.
  useEffect(() => {
    const on = async (e) => {
      if (e.detail !== 'space-moved') return
      refetch('/tools')
      const last = (await api('/tools').catch(() => null))?.freed?.last
      if (last?.by) { const x = t('{size} moved to the Trash on this computer from {name}, in What\'s Using Space.', { size: fmtSize(last.bytes), name: last.by.name }); setNote(x); setTimeout(() => setNote((y) => (y === x ? null : y)), 12000) }
    }
    window.addEventListener('bridge-changed', on)
    return () => window.removeEventListener('bridge-changed', on)
  }, [])

  // Dropped on the window: the tools for them.
  useEffect(() => {
    if (!cat) return undefined
    let hide = null
    const dragover = (e) => {
      if (e.defaultPrevented || !forTools(e.dataTransfer)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setOver(true)
      clearTimeout(hide)
      hide = setTimeout(() => setOver(false), 250)
    }
    const drop = (e) => {
      if (e.defaultPrevented || !forTools(e.dataTransfer)) return
      e.preventDefault()
      setOver(false)
      const files = [...(e.dataTransfer.files || [])].filter((f) => !isMedia(f.type, f.name)).map(asFile)
      if (files.length) setOpen({ pick: files, door: 'drop' })
    }
    window.addEventListener('dragover', dragover)
    window.addEventListener('drop', drop)
    return () => { window.removeEventListener('dragover', dragover); window.removeEventListener('drop', drop); clearTimeout(hide) }
  }, [cat])

  const phoneHost = PhoneHost && <Suspense fallback={null}><PhoneHost pair={phoneApp?.start || null} /></Suspense>
  if (!cat) return phoneHost
  const picked = async (row) => {
    const files = open.pick
    const door = open.door
    setOpen(null)
    if (row.kind === 'tool') return start(row.x, files, door)
    // For Chief of Staff, this device's files are sent to the computer first, so it can read them;
    // then the job's form, with them in it.
    try {
      const sent = await Promise.all(files.map(async (f) => (f.blob ? { ...f, ...(await sendUp(f.blob, f.machine || null)), full: null } : f)))
      setOpen({ ask: row.kind === 'ask' ? row.x : OTHER, files: sent.map((f) => ({ ...f, full: f.full || f.file || f.upload })), door })
    } catch (e) { say(e.message) }
  }
  return (
    <>
      {over && createPortal(<div className="tf-over tl-over" aria-hidden="true"><div><Icon name="toolbox" size={22} /><b>{t('Drop for tools')}</b><span className="small">{t('PDFs, pictures and documents')}</span></div></div>, document.body)}
      {open?.tool && <ToolDialog cat={cat} tool={open.tool} files={open.files} door={open.door} onClose={() => setOpen(null)} onJob={(id) => setInForm((s) => new Set([...s, id]))} />}
      {open?.ask && <AskForm cat={cat} ask={open.ask} files={open.files} onClose={() => setOpen(null)} />}
      {open?.screen && (open.screen.id === 'pq-check'
        ? <SecurityCheck key={`${open.screen.id}:${open.tab || ''}`} tool={open.screen} door={open.door} tab={open.tab} onClose={() => setOpen(null)} />
        : <MachineTool key={`${open.screen.id}:${open.tab || ''}`} cat={cat} tool={open.screen} door={open.door} tab={open.tab} onClose={() => setOpen(null)} />)}
      {open?.studio && <ScreenshotStudio tool={open.studio} files={open.files} onClose={() => setOpen(null)} />}
      {open?.pick && <ToolPicker cat={cat} files={open.pick} door={open.door} onPick={picked} onClose={() => setOpen(null)} />}
      {jobs.length > 0 && <JobTray hidden={open?.tool ? inForm : new Set()} />}
      {note && createPortal(<div className="tl-toast" role="alert">{note}</div>, document.body)}
      {phoneHost}
    </>
  )
}

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon.jsx'
import { tildePath } from './Rail.jsx'
import { api, onThisComputer } from '../api.js'
import PermissionFix, { protectedFolder } from './PermissionFix.jsx'
import { carryDraft } from './Composer.jsx'
import { t } from '../i18n/index.js'

// Move to another folder… (an agent's ⋯, in its header and its row in the sidebar): the same agent
// started again in another folder (its files were moved there, say), in this tab, with its name,
// model and how much it may do. Its conversation comes along where its agent can take it there
// (agent.move: 'copy', Claude Code, whose log is copied there; 'any', Codex and Any model); the rest
// ('fresh') can only start a new one there, which it says, and offers. The folder is typed with the
// computer's own folders suggested as you type, as New agent's is (so from a phone, or another of
// your computers, it's that computer's), or picked with the system's picker in the desktop app on
// that computer. What the computer won't do (it's working, a folder that isn't there) it says why.
export default function MoveFolder({ agent, onClose, onMoved }) {
  // The folder it's in as this page writes it, until the computer says how it does (here): ~ is
  // the computer's home folder, which this page can only guess from the path.
  const guess = tildePath(agent.cwd).replace(/\/$/, '')
  const [here, setHere] = useState(null) // the folder it's in, as the computer writes it (~/…)
  const from = here || guess
  const [cwd, setCwd] = useState(`${guess}/`)
  const changed = useRef(false) // the folder typed or picked: what the computer says doesn't replace it
  const edit = (v) => { changed.current = true; setCwd(v) }
  // What the computer said of the folder typed (q: what it was asked; null until it answers).
  const [dirs, setDirs] = useState({ dirs: [], exists: true, q: null })
  const [ver, setVer] = useState(0) // look at the folder again (after Allow access)
  const [showDirs, setShowDirs] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  // Its conversation can't come along: known from the start, or said by the computer (code 'fresh').
  const [fresh, setFresh] = useState(agent.move === 'fresh')
  const pickFolder = onThisComputer() ? window.bridgeApp?.pickFolder : null
  const input = useRef(null)
  // Still on screen: the view it was opened from goes once the agent stops for its move, and what
  // went wrong after that (it couldn't start again there) is said all the same.
  const shown = useRef(true)
  useEffect(() => { shown.current = true; return () => { shown.current = false } }, [])
  // (An answer about what was typed before, coming after a later one, is let go: typed quickly on a
  // slow link, the folders suggested and whether it exists are for what's in the field now.)
  useEffect(() => {
    let live = true
    const later = setTimeout(() => api(`/dirs?q=${encodeURIComponent(cwd)}`).then((r) => { if (live) setDirs({ ...r, q: cwd }) }).catch(() => {}), 120)
    return () => { live = false; clearTimeout(later) }
  }, [cwd, ver])
  // The folder it's in, as the computer writes it: what the field starts from, unless changed.
  useEffect(() => {
    let live = true
    api(`/dirs?q=${encodeURIComponent(`${agent.cwd}/`)}`).then((r) => {
      const p = (r.path || '').replace(/\/$/, '')
      if (!live || !p) return
      setHere(p)
      if (!changed.current) setCwd(`${p}/`)
    }).catch(() => {})
    return () => { live = false }
  }, [agent.cwd])
  useEffect(() => {
    const k = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const looked = dirs.q === cwd
  const to = ((looked && dirs.path) || cwd).replace(/\/$/, '')
  const same = to === guess || to === here
  const name = agent.kindLabel || agent.kind
  // Not while it works or waits on you (the computer says so too).
  const notNow = agent.status === 'working' ? t("It's working: move it when it's done, or stop it first")
    : agent.status === 'blocked' ? t("It's waiting on you: answer it first, then move it") : null

  const move = async (e) => {
    e?.preventDefault()
    if (busy || same || notNow || !dirs.exists) return
    setBusy(true)
    setError(null)
    try {
      const r = await api(`/agents/${encodeURIComponent(agent.paneId)}/folder`, { method: 'POST', body: { cwd: to, ...(fresh ? { fresh: true } : {}) } })
      // What's in its message box goes with it, to the pane that takes its place.
      carryDraft(agent.paneId, r.paneId)
      onMoved(r, to)
    } catch (x) {
      if (!shown.current) { window.alert(t("{name} couldn't start again in {folder}: {error}\n\nIts conversation is in History's Closed agents.", { name: agent.title || name, folder: to, error: x.message })); return }
      if (x.code === 'fresh') setFresh(true)
      setError(x.message)
    } finally { if (shown.current) setBusy(false) }
  }

  return createPortal(
    <div className="modal-backdrop" data-esc onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <form className="modal move-folder" onSubmit={move} role="dialog" aria-label={t('Move to another folder')}>
        <header className="modal-head">
          <Icon name="folder-open" size={16} />
          <h3>{t('Move to another folder')}</h3>
          <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')}><Icon name="x" size={14} /></button>
        </header>
        <p className="muted small">{t('Now in {folder}', { folder: from })}</p>
        <div className="na-field">
          <span className="na-label">{t('New folder')}</span>
          <div className={`na-dir ${dirs.exists ? '' : 'bad'}`}>
            <Icon name="folder" size={13} />
            <input ref={input} className="mono" value={cwd} autoFocus onChange={(e) => { edit(e.target.value); setShowDirs(true) }}
              onFocus={() => setShowDirs(true)} onBlur={() => setTimeout(() => setShowDirs(false), 150)}
              onKeyDown={(e) => { if (e.key === 'Tab' && dirs.dirs[0] && showDirs) { e.preventDefault(); edit(dirs.dirs[0]) } }}
              spellCheck="false" autoCapitalize="off" autoCorrect="off" placeholder="~/code/…" aria-label={t('New folder')} />
            {pickFolder && <button type="button" className="btn small na-pick" onClick={async () => { const p = await pickFolder(dirs.path || undefined).catch(() => null); if (p) { edit(tildePath(p)); setShowDirs(false) } }}>{t('Choose…')}</button>}
            {showDirs && dirs.dirs.length > 0 && (
              <ul className="na-dirs" role="listbox">
                {dirs.dirs.map((d) => <li key={d}><button type="button" onMouseDown={(e) => { e.preventDefault(); edit(d); input.current?.focus() }}>{d}</button></li>)}
              </ul>
            )}
          </div>
          {!dirs.exists && (dirs.denied && protectedFolder(cwd)
            ? <PermissionFix pane="files" folder={protectedFolder(cwd)} onCheck={() => setVer((v) => v + 1)}><p>{t("This folder is in your {folder} folder, and macOS hasn't let Bridge AI in yet.", { folder: protectedFolder(cwd) })}</p></PermissionFix>
            : <span className="na-warn">{t("That folder doesn't exist yet")}</span>)}
          {looked && dirs.exists && same && cwd.trim() && <span className="muted small">{t("It's in this folder now. Pick the one it should work in.")}</span>}
        </div>
        {fresh
          ? <p className="muted small"><Icon name="info" size={12} /> <span>{t("{agent} keeps each folder's conversations apart, so this conversation can't come along. It can start fresh in that folder, in this tab; this conversation stays in History's Closed agents.", { agent: name })}</span></p>
          : <p className="muted small">{agent.move === 'copy'
            ? t('It stops and starts again there, in this tab, with the same conversation. {agent} keeps conversations by folder, so this one is copied there; the original stays where it is.', { agent: name })
            : t('It stops and starts again there, in this tab, with the same conversation.')}</p>}
        {notNow && <p className="small na-warn" role="status">{notNow}</p>}
        {error && <p className="error-text small" role="alert">{error}</p>}
        <footer className="modal-foot">
          <button type="button" className="btn" onClick={onClose}>{t('Cancel')}</button>
          <button type="submit" className="btn primary" disabled={busy || same || !!notNow || !dirs.exists || !cwd.trim()}>
            {busy ? t('Moving…') : fresh ? t('Start fresh in that folder') : t('Move')}
          </button>
        </footer>
      </form>
    </div>,
    document.body,
  )
}

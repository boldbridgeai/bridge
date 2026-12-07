import { useCallback, useEffect, useRef, useState } from 'react'
import Icon, { Gi, areaColor } from './Icon.jsx'
import { whoGets } from './AiConsent.jsx'
import { api, onThisComputer } from '../api.js'
import { t, locale } from '../i18n/index.js'
import './filemap.css'

// AI File Map folder manager: opt-in folder configuration for local async indexing across
// OneDrive, Dropbox, iCloud Drive, Google Drive, Desktop, Documents, and user-picked folders.
// The index stays on this computer; removing a folder scrubs its entries from it at once. Chief of
// Staff can search it, so file names and short passages can reach the model it runs on (status's
// chief: { name, via, setUp }), and the panel says so.

const extBadge = (name, ext) => {
  const e = String(ext || (name || '').split('.').pop() || '').replace(/^\./, '').toUpperCase()
  return e ? e.slice(0, 4) : 'FILE'
}

const formatTime = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const mins = Math.round((Date.now() - d.getTime()) / 60_000)
  if (mins < 1) return t('just now')
  if (mins < 60) return t('{n} min ago', { n: mins })
  if (mins < 48 * 60) return t('{n} h ago', { n: Math.round(mins / 60) })
  return d.toLocaleDateString(locale(), { month: 'short', day: 'numeric' })
}

export const notifyFileMapChanged = () => {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('bridge-filemap-changed'))
}

export default function FileMapPanel({ onClose = null, inline = false }) {
  const [st, setSt] = useState(null)
  const [customPath, setCustomPath] = useState('')
  const [busy, setBusy] = useState(null) // 'add' | 'reindex' | folder path
  const [err, setErr] = useState(null)
  const [msg, setMsg] = useState(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState(null)
  const pollRef = useRef(null)
  const here = onThisComputer()
  const hasPicker = typeof window !== 'undefined' && typeof window.bridgeApp?.pickFolder === 'function'

  const load = useCallback(async () => {
    try {
      const data = await api('/filemap/status')
      setSt(data)
      return data
    } catch (e) {
      setErr(e.message)
      return null
    }
  }, [])

  useEffect(() => { load() }, [load])

  // Poll while indexing is active so live file count updates smoothly.
  useEffect(() => {
    if (!st?.indexing) { clearInterval(pollRef.current); return undefined }
    pollRef.current = setInterval(() => {
      load().then((next) => { if (next && !next.indexing) notifyFileMapChanged() })
    }, 600)
    return () => clearInterval(pollRef.current)
  }, [st?.indexing, load])

  // Close on Escape when shown as a modal.
  useEffect(() => {
    if (inline || !onClose) return undefined
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inline, onClose])

  // Quick search inside the panel when files are indexed.
  useEffect(() => {
    const trimmed = q.trim()
    if (!trimmed || trimmed.length < 2 || !st?.fileCount) { setHits(null); return undefined }
    const id = setTimeout(() => {
      api(`/filemap/search?q=${encodeURIComponent(trimmed)}&limit=8`)
        .then(setHits)
        .catch(() => setHits({ results: [] }))
    }, 140)
    return () => clearTimeout(id)
  }, [q, st?.fileCount])

  const addFolder = async (folderPath) => {
    const target = String(folderPath || '').trim()
    if (!target) return
    setBusy(target); setErr(null); setMsg(null)
    try {
      const next = await api('/filemap/folders', { method: 'POST', body: { add: target, wait: true } })
      setSt(next)
      setCustomPath('')
      notifyFileMapChanged()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(null)
    }
  }

  const pickFolder = async () => {
    if (!hasPicker) return
    setErr(null)
    try {
      const picked = await window.bridgeApp.pickFolder(undefined, { place: true })
      if (picked) await addFolder(picked)
    } catch (e) {
      setErr(e.message)
    }
  }

  const removeFolder = async (folderPath) => {
    setBusy(folderPath); setErr(null); setMsg(null)
    try {
      const next = await api('/filemap/folders', { method: 'POST', body: { remove: folderPath } })
      setSt(next)
      setMsg(t('Removed folder and cleared its entries from the local index.'))
      notifyFileMapChanged()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(null)
    }
  }

  const refreshNow = async () => {
    setBusy('reindex'); setErr(null); setMsg(null)
    try {
      const next = await api('/filemap/reindex', { method: 'POST', body: { wait: true } })
      setSt(next)
      setMsg(t('File Map is up to date.'))
      notifyFileMapChanged()
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(null)
    }
  }

  const openResult = async (filePath, reveal = false) => {
    setErr(null)
    try {
      await api('/filemap/open', { method: 'POST', body: { path: filePath, reveal } })
    } catch (e) {
      setErr(e.message)
    }
  }

  const folders = st?.folders || []
  const suggested = (st?.suggested || []).filter((s) => !s.added)
  const fileCount = st?.fileCount || 0

  const content = (
    <div className="fm-body" aria-busy={!st && !err ? 'true' : undefined}>
      <div className="fm-privacy" data-fm-privacy>
        <Icon name="info" size={14} />
        <span>{st?.chief
          ? t('The index stays on this computer. Chief of Staff can search it, so file names and short passages can reach the model Chief uses ({who}).', { who: whoGets(st.chief) })
          : t('The index stays on this computer. Chief of Staff can search it, so file names and short passages can reach the model Chief uses.')}</span>
      </div>

      {!st && !err && <p className="muted small" role="status">{t('Loading AI File Map…')}</p>}

      {st && <div className="fm-summary">
        <div className="fm-stats" data-fm-stats>
          <b>{fileCount === 1 ? t('{n} file indexed', { n: fileCount }) : t('{n} files indexed', { n: fileCount })}</b>
          {st?.indexing && <span className="muted small">{t('Indexing…')}</span>}
          {!st?.indexing && st?.lastIndexedAt && <span className="muted small">· {t('Updated {when}', { when: formatTime(st.lastIndexedAt) })}</span>}
        </div>
        {here && folders.length > 0 && (
          <button type="button" className="btn small" onClick={refreshNow} disabled={!!busy || !!st?.indexing}>
            <Icon name="refresh" size={12} /> {busy === 'reindex' || st?.indexing ? t('Refreshing…') : t('Refresh now')}
          </button>
        )}
      </div>}

      {err && <p className="error-text small" role="alert">{err}</p>}
      {msg && <p className="muted small" role="status">{msg}</p>}

      {st && <section className="fm-sec" aria-label={t('Indexed folders')}>
        <h4 className="fm-sec-title">{t('Indexed folders')}</h4>
        {folders.length === 0 ? (
          <p className="muted small">{t('No folders indexed yet. Add a cloud drive or work folder below to search files by name, words inside, people and meetings.')}</p>
        ) : (
          <div className="fm-list" data-fm-folders>
            {folders.map((f) => (
              <div key={f.path} className="fm-folder-row" data-folder={f.path}>
                <span className="fm-folder-ico"><Icon name={f.sourceKind === 'cloud' ? 'cloud' : 'folder'} size={14} /></span>
                <div className="fm-folder-main">
                  <div className="fm-folder-top">
                    <span className="fm-folder-name">{f.name}</span>
                    <span className="fm-source" data-kind={f.sourceKind}>{f.source}</span>
                  </div>
                  <span className="fm-folder-path" title={f.path}>{f.displayPath}</span>
                  {f.error && <span className="fm-folder-err">{f.error.message}</span>}
                  {f.skipped?.length > 0 && <span className="fm-folder-note">{t('Not read from here: {list}. Add one on its own to include it.', { list: f.skipped.join(', ') })}</span>}
                </div>
                <span className="fm-folder-meta">{f.fileCount === 1 ? t('{n} file', { n: f.fileCount }) : t('{n} files', { n: f.fileCount })}</span>
                {here && (
                  <button type="button" className="ghost-btn small" disabled={!!busy} onClick={() => removeFolder(f.path)} aria-label={t('Remove {name}', { name: f.name })}>
                    {t('Remove')}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>}

      {here && suggested.length > 0 && (
        <section className="fm-sec" aria-label={t('Suggested folders')}>
          <h4 className="fm-sec-title">{t('Detected cloud and work folders')}</h4>
          <div className="fm-sugg-grid" data-fm-suggested>
            {suggested.map((s) => (
              <div key={s.path} className="fm-folder-row">
                <span className="fm-folder-ico"><Icon name={s.kind === 'cloud' ? 'cloud' : 'folder'} size={14} /></span>
                <div className="fm-folder-main">
                  <div className="fm-folder-top">
                    <span className="fm-folder-name">{s.label}</span>
                    <span className="fm-source" data-kind={s.kind}>{s.source}</span>
                  </div>
                  <span className="fm-folder-path" title={s.path}>{s.displayPath}</span>
                </div>
                <button type="button" className="btn small" disabled={!!busy} onClick={() => addFolder(s.path)}>
                  <Icon name="plus" size={11} /> {busy === s.path ? t('Adding…') : t('Add')}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {here && (
        <section className="fm-sec" aria-label={t('Add another folder')}>
          <h4 className="fm-sec-title">{t('Add a folder')}</h4>
          <form className="fm-add-form" onSubmit={(e) => { e.preventDefault(); addFolder(customPath) }}>
            {hasPicker && (
              <button type="button" className="btn small" disabled={!!busy} onClick={pickFolder}>
                <Icon name="folder-open" size={12} /> {t('Choose folder…')}
              </button>
            )}
            <input
              value={customPath}
              onChange={(e) => setCustomPath(e.target.value)}
              placeholder={t('~/Documents/Clients')}
              aria-label={t('Folder path to index')}
              spellCheck="false"
              autoCapitalize="off"
              autoCorrect="off"
            />
            <button type="submit" className="btn small primary" disabled={!!busy || !customPath.trim()}>
              <Icon name="plus" size={11} /> {t('Add folder')}
            </button>
          </form>
        </section>
      )}

      {fileCount > 0 && (
        <section className="fm-sec" aria-label={t('Search indexed files')}>
          <h4 className="fm-sec-title">{t('Search File Map')}</h4>
          <div className="fm-search-box">
            <Icon name="search" size={14} />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('Search by filename, document words, person or meeting…')}
              aria-label={t('Search indexed files')}
              spellCheck="false"
            />
            {q && <button type="button" className="win-btn" onClick={() => { setQ(''); setHits(null) }} aria-label={t('Clear search')}><Icon name="x" size={12} /></button>}
          </div>
          {hits && (
            <div className="fm-results" data-fm-results>
              {hits.results.length === 0 ? (
                <p className="muted small">{t('No indexed files match “{q}”.', { q: q.trim() })}</p>
              ) : hits.results.map((r) => (
                <div key={r.path} className="fm-result-row">
                  <span className="fm-ext" data-kind={r.kind}>{extBadge(r.name, r.ext)}</span>
                  <button type="button" className="fm-result-main" onClick={() => here && openResult(r.path, false)} title={r.path}>
                    <span className="fm-result-top">
                      <span className="fm-result-name">{r.name}</span>
                      <span className="fm-source" data-kind={r.sourceKind}>{r.source}</span>
                    </span>
                    <span className="fm-result-where">{r.sourceLabel || r.displayPath}</span>
                    {r.why && <span className="fm-result-why">{r.why}</span>}
                    {r.snippet && <span className="fm-result-snip">{r.snippet}</span>}
                    {r.entities?.length > 0 && (
                      <span className="fm-pills">
                        {r.entities.slice(0, 4).map((ent) => <span key={ent} className="fm-pill">{ent}</span>)}
                      </span>
                    )}
                  </button>
                  {here && (
                    <div className="fm-result-acts">
                      <button type="button" className="win-btn" onClick={() => openResult(r.path, true)} aria-label={t('Reveal {name} in Finder', { name: r.name })} title={t('Show in Finder')}>
                        <Icon name="folder-open" size={13} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  )

  if (inline) return <div className="fm-inline">{content}</div>

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div className="fm-modal" role="dialog" aria-modal="true" aria-label={t('AI File Map')}>
        <header className="fm-head">
          <div className="fm-title-wrap">
            <Gi icon="map" color={areaColor('map')} size={16} className="gi-m" />
            <h3>{t('AI File Map')}</h3>
          </div>
          <div className="fm-head-actions">
            {onClose && <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close')}><Icon name="x" size={15} /></button>}
          </div>
        </header>
        {content}
      </div>
    </div>
  )
}

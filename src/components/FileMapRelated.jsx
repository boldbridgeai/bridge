import { useCallback, useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { api, onThisComputer } from '../api.js'
import { usePersisted } from './layout.jsx'
import { t } from '../i18n/index.js'
import './filemap.css'

// Related files from AI File Map, mounted inside a meeting's view: matches indexed work files
// against this meeting's title, attendees, tags and Memory people/customers. Offers 1-click open,
// reveal in Finder, and link to meeting. While File Map isn't set up, one line offers it, once: under
// the first meeting you open, not under every one, until you close it there or set it up.

const extBadge = (name, ext) => {
  const e = String(ext || (name || '').split('.').pop() || '').replace(/^\./, '').toUpperCase()
  return e ? e.slice(0, 4) : 'FILE'
}

export default function FileMapRelated({ meetingId, links = [], onLinked = null, onMsg = null }) {
  const [data, setData] = useState(null)
  const [linking, setLinking] = useState(null)
  const here = onThisComputer()
  const [offered, setOffered] = usePersisted('cc-filemap-offered', null) // the meeting it's under, or 'no'
  const offer = !!data && !data.configured && here
  useEffect(() => { if (offer && !offered) setOffered(meetingId) }, [offer, offered, meetingId]) // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(() => {
    if (!meetingId) return
    api(`/filemap/search?meetingId=${encodeURIComponent(meetingId)}&limit=5`)
      .then(setData)
      .catch(() => setData(null))
  }, [meetingId])

  useEffect(() => {
    load()
    const onChanged = () => load()
    window.addEventListener('bridge-filemap-changed', onChanged)
    return () => window.removeEventListener('bridge-filemap-changed', onChanged)
  }, [load])

  const openSetup = () => window.dispatchEvent(new CustomEvent('bridge-open-filemap'))

  const openFile = async (filePath, reveal = false) => {
    try {
      await api('/filemap/open', { method: 'POST', body: { path: filePath, reveal } })
    } catch (e) {
      onMsg?.({ error: true, text: e.message })
    }
  }

  const linkToMeeting = async (item) => {
    setLinking(item.path)
    try {
      await api(`/meetings/${encodeURIComponent(meetingId)}/links`, { method: 'POST', body: { path: item.path } })
      onMsg?.({ text: t('Linked {name} to this meeting.', { name: item.name }) })
      onLinked?.()
    } catch (e) {
      onMsg?.({ error: true, text: e.message })
    } finally {
      setLinking(null)
    }
  }

  if (!data) return null

  if (!data.configured) {
    if (!here || (offered && offered !== meetingId)) return null
    return (
      <div className="fm-rel-setup" data-fm-meeting-setup>
        <span className="fm-rel-setup-text">
          <Icon name="folder" size={13} />
          <span>{t('See related decks, docs and sheets from OneDrive, Dropbox, iCloud or your folders.')}</span>
        </span>
        <button type="button" className="link-btn small" onClick={openSetup}>{t('Set up AI File Map')}</button>
        <button type="button" className="ghost-btn" onClick={() => setOffered('no')} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button>
      </div>
    )
  }

  const results = data.results || []
  if (!results.length) return null

  const linkedPaths = new Set((links || []).filter((l) => l.kind === 'file' && l.path).map((l) => l.path))

  return (
    <section className="fm-rel" aria-label={t('Related files')} data-fm-related>
      <div className="fm-rel-head">
        <span className="fm-rel-title">
          <Icon name="map" size={13} />
          <span>{t('Related files')}</span>
          <span className="muted small">({results.length})</span>
        </span>
        {here && (
          <button type="button" className="link-btn small" onClick={openSetup}>{t('Manage File Map')}</button>
        )}
      </div>
      <div className="fm-results">
        {results.map((r) => {
          const isLinked = linkedPaths.has(r.path)
          return (
            <div key={r.path} className="fm-result-row">
              <span className="fm-ext" data-kind={r.kind}>{extBadge(r.name, r.ext)}</span>
              <button type="button" className="fm-result-main" onClick={() => here && openFile(r.path, false)} title={r.path}>
                <span className="fm-result-top">
                  <span className="fm-result-name">{r.name}</span>
                  <span className="fm-source" data-kind={r.sourceKind}>{r.source}</span>
                </span>
                <span className="fm-result-where">{r.sourceLabel || r.displayPath}</span>
                {r.why && <span className="fm-result-why">{r.why}</span>}
                {r.entities?.length > 0 && (
                  <span className="fm-pills">
                    {r.entities.slice(0, 4).map((ent) => <span key={ent} className="fm-pill">{ent}</span>)}
                  </span>
                )}
              </button>
              {here && (
                <div className="fm-result-acts">
                  {!isLinked && (
                    <button type="button" className="btn small" disabled={linking === r.path} onClick={() => linkToMeeting(r)} title={t('Link this file to the meeting')}>
                      {linking === r.path ? t('Linking…') : t('Link')}
                    </button>
                  )}
                  <button type="button" className="win-btn" onClick={() => openFile(r.path, true)} aria-label={t('Reveal {name} in Finder', { name: r.name })} title={t('Show in Finder')}>
                    <Icon name="folder-open" size={13} />
                  </button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

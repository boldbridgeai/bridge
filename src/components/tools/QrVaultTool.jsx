import { useEffect, useMemo, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { t } from '../../i18n/index.js'
import { add as countUse } from '../../counts.js'
import { download as saveHere, canDownload, iosApp } from '../../download.js'
import { copyText } from './Instant.jsx'
import {
  buildWifiPayload,
  deleteQrItem,
  loadQrVault,
  parseQrPayload,
  renameQrItem,
  saveQrItem,
  sortQrVault,
  togglePinQrItem,
} from './qrVaultStore.js'
import './qr-vault.css'

const KIND_LABEL = {
  url: 'Link',
  wifi: 'Wi-Fi',
  contact: 'Contact',
  email: 'Email',
  phone: 'Phone',
  text: 'Text',
}

async function decodeImageFile(file) {
  const [{ default: jsQR }] = await Promise.all([import('jsqr')])
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not read that image.'))
      el.src = url
    })
    const maxDim = 1600
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1))
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale))
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(img, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h)
    const hit = jsQR(data.data, data.width, data.height, { inversionAttempts: 'attemptBoth' })
    return hit?.data || null
  } finally {
    URL.revokeObjectURL(url)
  }
}

function useQrDataUrl(text) {
  const [st, setSt] = useState({ url: '', err: '' })
  useEffect(() => {
    let live = true
    const clean = String(text || '').trim()
    if (!clean) { setSt({ url: '', err: '' }); return undefined }
    import('qrcode')
      .then((QR) => QR.toDataURL(clean, { margin: 2, width: 560, errorCorrectionLevel: 'M' }))
      .then(
        (url) => { if (live) setSt({ url, err: '' }) },
        (e) => { if (live) setSt({ url: '', err: String(e?.message || e) }) },
      )
    return () => { live = false }
  }, [text])
  return st
}

function QrPreviewCard({ text, title = '', onClose = null }) {
  const qr = useQrDataUrl(text)
  const [said, setSaid] = useState('')
  const flash = (msg) => { setSaid(msg); setTimeout(() => setSaid((x) => (x === msg ? '' : x)), 2000) }
  if (!text) return null
  if (qr.err) return <div className="tl-error" role="alert"><b>{qr.err}</b></div>
  if (!qr.url) return null
  const bytes = () => Uint8Array.from(atob(qr.url.split(',')[1]), (c) => c.charCodeAt(0))
  const safeName = `${(title || 'QR code').replace(/[^a-z0-9._ -]+/gi, '_').slice(0, 48)}.png`
  const copyImg = async () => {
    try {
      await navigator.clipboard.write([new window.ClipboardItem({ 'image/png': new Blob([bytes()], { type: 'image/png' }) })])
      flash(t('Copied'))
    } catch {
      flash(t("Couldn't copy image"))
    }
  }
  return (
    <div className="qrv-card">
      <div className="qrv-qr-stage">
        {title && <div className="qrv-qr-stage-title">{title}</div>}
        <img className="tl-qr" src={qr.url} alt={t('QR code for {text}', { text: (title || text).slice(0, 80) })} />
      </div>
      <div className="tl-acts">
        <button type="button" className="btn small" onClick={async () => flash((await copyText(text)) ? t('Copied text') : t("Couldn't copy"))}>
          <Icon name="copy" size={12} /> {said || t('Copy text')}
        </button>
        {canDownload && !iosApp && (
          <button type="button" className="btn small" onClick={() => saveHere(bytes(), safeName, 'image/png')}>
            <Icon name="download" size={12} /> {t('Save PNG')}
          </button>
        )}
        {typeof window.ClipboardItem === 'function' && navigator.clipboard?.write && (
          <button type="button" className="btn small" onClick={copyImg}>
            <Icon name="image" size={12} /> {t('Copy image')}
          </button>
        )}
        {onClose && <button type="button" className="btn small" onClick={onClose}>{t('Close')}</button>}
      </div>
    </div>
  )
}

export default function QrVaultTool({ onClose }) {
  const [tab, setTab] = useState('scan') // 'scan' | 'make' | 'saved'
  const [vault, setVault] = useState(() => loadQrVault())
  const [search, setSearch] = useState('')
  const [viewing, setViewing] = useState(null)
  const [editingId, setEditingId] = useState(null)
  const [editLabel, setEditLabel] = useState('')
  const [toast, setToast] = useState('')

  // Scan state
  const [scanning, setScanning] = useState(false)
  const [scanErr, setScanErr] = useState('')
  const [scanned, setScanned] = useState(null) // { text, parsed }
  const [scanLabel, setScanLabel] = useState('')
  const [revealSecret, setRevealSecret] = useState(false)
  const videoRef = useRef(null)
  const streamRef = useRef(null)
  const rafRef = useRef(0)
  const fileInputRef = useRef(null)

  // Make & Save state
  const [makeKind, setMakeKind] = useState('text') // 'text' | 'wifi'
  const [makeText, setMakeText] = useState('')
  const [makeLabel, setMakeLabel] = useState('')
  const [wifiSsid, setWifiSsid] = useState('')
  const [wifiPass, setWifiPass] = useState('')
  const [wifiAuth, setWifiAuth] = useState('WPA')
  const [wifiHidden, setWifiHidden] = useState(false)

  const notify = (msg) => {
    setToast(msg)
    setTimeout(() => setToast((x) => (x === msg ? '' : x)), 2500)
  }

  const stopCamera = () => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = 0 }
    if (streamRef.current) {
      for (const tr of streamRef.current.getTracks()) tr.stop()
      streamRef.current = null
    }
    setScanning(false)
  }

  useEffect(() => () => stopCamera(), [])
  useEffect(() => { if (tab !== 'scan' && scanning) stopCamera() }, [tab, scanning])

  const onDecoded = (text) => {
    const parsed = parseQrPayload(text)
    setScanned({ text, parsed })
    setScanLabel(parsed.label)
    setRevealSecret(false)
    setScanErr('')
    countUse('tools.run.qr-vault')
  }

  const startCamera = async () => {
    setScanErr('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setScanErr(t('Camera scanning is unavailable in this browser. Use Scan from Photo instead.'))
      return
    }
    try {
      const [{ default: jsQR }] = await Promise.all([import('jsqr')])
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      streamRef.current = stream
      setScanning(true)
      requestAnimationFrame(() => {
        const video = videoRef.current
        if (!video) return
        video.srcObject = stream
        video.setAttribute('playsinline', 'true')
        video.play().catch(() => {})
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        const tick = () => {
          if (!streamRef.current || !videoRef.current) return
          if (video.readyState >= 2 && video.videoWidth > 0) {
            canvas.width = video.videoWidth
            canvas.height = video.videoHeight
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
            const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
            const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
            if (hit?.data) {
              stopCamera()
              onDecoded(hit.data)
              return
            }
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        rafRef.current = requestAnimationFrame(tick)
      })
    } catch (err) {
      stopCamera()
      setScanErr(err?.name === 'NotAllowedError'
        ? t('Camera permission was denied. You can still scan from a photo or screenshot.')
        : t("Couldn't open the camera ({why}). Try Scan from Photo.", { why: err?.message || 'unavailable' }))
    }
  }

  const onPhotoPicked = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setScanErr('')
    try {
      const decoded = await decodeImageFile(file)
      if (!decoded) {
        setScanErr(t('No QR code found in that image. Try cropping closer to the code.'))
        return
      }
      onDecoded(decoded)
    } catch (err) {
      setScanErr(err?.message || t("Couldn't read that image."))
    }
  }

  const saveScanned = () => {
    if (!scanned?.text) return
    const { items, duplicate } = saveQrItem({ text: scanned.text, label: scanLabel, source: 'scan' })
    setVault(items)
    notify(duplicate ? t('Updated in Saved QR Vault') : t('Saved to QR Vault on this device'))
  }

  const madePayload = useMemo(() => {
    if (makeKind === 'wifi') return buildWifiPayload({ ssid: wifiSsid, password: wifiPass, auth: wifiAuth, hidden: wifiHidden })
    return makeText.trim()
  }, [makeKind, makeText, wifiSsid, wifiPass, wifiAuth, wifiHidden])

  const saveMade = () => {
    if (!madePayload) return
    const fallbackLabel = makeKind === 'wifi' && wifiSsid.trim() ? `${wifiSsid.trim()} Wi-Fi` : ''
    const { items, duplicate } = saveQrItem({ text: madePayload, label: makeLabel || fallbackLabel, source: 'make' })
    setVault(items)
    countUse('tools.run.qr-vault')
    notify(duplicate ? t('Updated in Saved QR Vault') : t('Saved to QR Vault on this device'))
  }

  const sortedVault = useMemo(() => sortQrVault(vault, search), [vault, search])

  return (
    <div className="qrv">
      <div className="qrv-tabs" role="tablist" aria-label={t('QR vault sections')}>
        <button type="button" role="tab" aria-selected={tab === 'scan'} className={`qrv-tab${tab === 'scan' ? ' on' : ''}`} onClick={() => setTab('scan')}>
          <Icon name="scan" size={14} /><span>{t('Scan')}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'make'} className={`qrv-tab${tab === 'make' ? ' on' : ''}`} onClick={() => setTab('make')}>
          <Icon name="qr" size={14} /><span>{t('Make')}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'saved'} className={`qrv-tab${tab === 'saved' ? ' on' : ''}`} onClick={() => setTab('saved')}>
          <Icon name="pin" size={14} /><span>{t('Saved')}</span>
          {vault.length > 0 && <span className="qrv-badge">{vault.length}</span>}
        </button>
      </div>

      {toast && <div className="tl-line" role="status" aria-live="polite"><Icon name="check" size={12} className="tl-ok" /> {toast}</div>}

      {tab === 'scan' && (
        <>
          <div className="qrv-scan-box">
            <div className="qrv-scan-acts">
              {scanning ? (
                <button type="button" className="btn small" onClick={stopCamera}>
                  <Icon name="x" size={13} /> {t('Stop camera')}
                </button>
              ) : (
                <button type="button" className="btn small primary" onClick={startCamera}>
                  <Icon name="camera" size={13} /> {t('Scan with Camera')}
                </button>
              )}
              <button type="button" className="btn small" onClick={() => fileInputRef.current?.click()}>
                <Icon name="image" size={13} /> {t('Scan from Photo')}
              </button>
              <input ref={fileInputRef} type="file" accept="image/*" onChange={onPhotoPicked} style={{ display: 'none' }} aria-label={t('Choose an image with a QR code')} />
            </div>
            {scanning && (
              <div className="qrv-video-wrap">
                <video ref={videoRef} muted playsInline />
                <div className="qrv-reticle" aria-hidden="true" />
              </div>
            )}
            {scanErr && <div className="tl-error" role="alert"><b>{scanErr}</b></div>}
          </div>

          {scanned && (
            <div className="qrv-card" data-qr-decoded>
              <div className="qrv-card-head">
                <span className="qrv-kind">{t(KIND_LABEL[scanned.parsed.kind] || 'Text')}</span>
                <strong style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{scanned.parsed.label}</strong>
              </div>
              {scanned.parsed.fields.length > 0 && (
                <dl className="qrv-fields">
                  {scanned.parsed.fields.map((f) => (
                    <div key={f.k} className="qrv-field-row">
                      <dt>{t(f.k)}</dt>
                      <dd>
                        {f.secret && !revealSecret ? '••••••••' : f.v}
                        {f.secret && (
                          <button type="button" className="ghost-btn" style={{ marginLeft: 8 }} onClick={() => setRevealSecret((x) => !x)}>
                            {revealSecret ? t('Hide') : t('Reveal')}
                          </button>
                        )}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              <pre className="qrv-payload">
                {scanned.parsed.kind === 'wifi' && !revealSecret
                  ? scanned.text.replace(/(;P:)((?:\\.|[^;])*)/i, '$1••••••••')
                  : scanned.text}
              </pre>
              <div className="tl-acts">
                <button type="button" className="btn small" onClick={async () => notify((await copyText(scanned.text)) ? t('Copied') : t("Couldn't copy"))}>
                  <Icon name="copy" size={12} /> {t('Copy')}
                </button>
                {scanned.parsed.safeUrl && (
                  <a className="btn small" href={scanned.parsed.safeUrl} target="_blank" rel="noopener noreferrer">
                    <Icon name="external" size={12} /> {t('Open link')}
                  </a>
                )}
              </div>
              <div className="qrv-save-row">
                <input type="text" className="qrv-input" value={scanLabel} onChange={(e) => setScanLabel(e.target.value)} placeholder={t('Name for this QR (e.g. Office Wi-Fi)')} aria-label={t('Name for saved QR')} maxLength={80} />
                <button type="button" className="btn small primary" onClick={saveScanned}>
                  <Icon name="pin" size={12} /> {t('Save to Vault')}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'make' && (
        <>
          <div className="seg tl-seg qrv-make-modes" role="group" aria-label={t('Make')}>
            <button type="button" className={makeKind === 'text' ? 'on' : ''} aria-pressed={makeKind === 'text'} onClick={() => setMakeKind('text')}>
              <Icon name="link" size={12} /> {t('Link or Text')}
            </button>
            <button type="button" className={makeKind === 'wifi' ? 'on' : ''} aria-pressed={makeKind === 'wifi'} onClick={() => setMakeKind('wifi')}>
              <Icon name="wifi" size={12} /> {t('Wi-Fi Network')}
            </button>
          </div>
          {makeKind === 'text' ? (
            <textarea className="qrv-input" value={makeText} onChange={(e) => setMakeText(e.target.value)} placeholder={t('Paste a link, ticket code, or note…')} aria-label={t('QR content')} />
          ) : (
            <div className="qrv-card">
              <input type="text" className="qrv-input" value={wifiSsid} onChange={(e) => setWifiSsid(e.target.value)} placeholder={t('Wi-Fi network name (SSID)')} aria-label={t('Wi-Fi network name')} />
              <select className="qrv-input" value={wifiAuth} onChange={(e) => setWifiAuth(e.target.value)} aria-label={t('Wi-Fi security')}>
                <option value="WPA">{t('WPA / WPA2 / WPA3')}</option>
                <option value="WEP">WEP</option>
                <option value="nopass">{t('Open (no password)')}</option>
              </select>
              {wifiAuth !== 'nopass' && (
                <input type="password" className="qrv-input" value={wifiPass} onChange={(e) => setWifiPass(e.target.value)} placeholder={t('Wi-Fi password')} aria-label={t('Wi-Fi password')} />
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={wifiHidden} onChange={(e) => setWifiHidden(e.target.checked)} />
                <span>{t('Hidden network')}</span>
              </label>
            </div>
          )}
          {madePayload && (
            <>
              <QrPreviewCard text={madePayload} title={makeLabel || (makeKind === 'wifi' ? wifiSsid : '')} />
              <div className="qrv-save-row">
                <input type="text" className="qrv-input" value={makeLabel} onChange={(e) => setMakeLabel(e.target.value)} placeholder={t('Label to save in Vault…')} aria-label={t('Label for saved QR')} maxLength={80} />
                <button type="button" className="btn small primary" onClick={saveMade}>
                  <Icon name="pin" size={12} /> {t('Save to Vault')}
                </button>
              </div>
            </>
          )}
        </>
      )}

      {tab === 'saved' && (
        <>
          {vault.length > 0 && (
            <input type="search" className="qrv-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('Search saved QR codes…')} aria-label={t('Search saved QR codes')} />
          )}
          {viewing && (
            <QrPreviewCard text={viewing.text} title={viewing.label} onClose={() => setViewing(null)} />
          )}
          {sortedVault.length > 0 ? (
            <div className="qrv-vault-list" role="list" aria-label={t('Saved QR codes')}>
              {sortedVault.map((item) => (
                <div key={item.id} className={`qrv-item${item.pinned ? ' pinned' : ''}`} role="listitem" data-qr-item={item.id}>
                  {editingId === item.id ? (
                    <form className="qrv-save-row" style={{ flex: 1 }} onSubmit={(e) => { e.preventDefault(); setVault(renameQrItem(item.id, editLabel)); setEditingId(null) }}>
                      <input type="text" className="qrv-input" value={editLabel} onChange={(e) => setEditLabel(e.target.value)} aria-label={t('Rename QR code')} autoFocus />
                      <button type="submit" className="btn small primary">{t('Save')}</button>
                      <button type="button" className="btn small" onClick={() => setEditingId(null)}>{t('Cancel')}</button>
                    </form>
                  ) : (
                    <>
                      <button type="button" className="qrv-item-main" onClick={() => setViewing(viewing?.id === item.id ? null : item)}>
                        <span className="qrv-item-title">
                          {item.pinned && <Icon name="pin" size={11} style={{ marginRight: 5, color: 'var(--accent)' }} />}
                          {item.label}
                        </span>
                        <span className="qrv-item-sub">
                          {t(KIND_LABEL[item.kind] || 'Text')} · {item.kind === 'wifi' ? item.text.replace(/(;P:)((?:\\.|[^;])*)/i, '$1••••••••') : item.text}
                        </span>
                      </button>
                      <div className="qrv-item-acts">
                        <button type="button" className="win-btn" onClick={() => setViewing(viewing?.id === item.id ? null : item)} aria-label={t('Show QR code')} title={t('Show QR code')}>
                          <Icon name="qr" size={14} />
                        </button>
                        <button type="button" className="win-btn" onClick={() => setVault(togglePinQrItem(item.id))} aria-label={item.pinned ? t('Unpin') : t('Pin')} title={item.pinned ? t('Unpin') : t('Pin to top')}>
                          <Icon name="pin" size={14} />
                        </button>
                        <button type="button" className="win-btn" onClick={() => { setEditingId(item.id); setEditLabel(item.label) }} aria-label={t('Rename')} title={t('Rename')}>
                          <Icon name="edit" size={13} />
                        </button>
                        <button type="button" className="win-btn" onClick={() => { setVault(deleteQrItem(item.id)); if (viewing?.id === item.id) setViewing(null) }} aria-label={t('Delete')} title={t('Delete')}>
                          <Icon name="trash" size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="qrv-empty">
              <Icon name="qr" size={24} />
              <strong>{vault.length ? t('No matching QR codes.') : t('Your QR Vault is empty.')}</strong>
              <p className="muted small" style={{ margin: 0 }}>
                {t('Scan Wi-Fi codes, passes, or links with your camera or a photo, and keep them offline on this device.')}
              </p>
              {!vault.length && (
                <div className="tl-acts">
                  <button type="button" className="btn small primary" onClick={() => setTab('scan')}>{t('Scan a QR code')}</button>
                  <button type="button" className="btn small" onClick={() => setTab('make')}>{t('Make a QR code')}</button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <footer className="modal-foot">
        <span className="muted small tl-where">{t('Works offline on this device: scanned and saved QR codes never leave it.')}</span>
        <button type="button" className="btn small primary" onClick={onClose}>{t('Done')}</button>
      </footer>
    </div>
  )
}

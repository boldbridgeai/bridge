// What you shared from another app, in the page of the phone's own tools that the apps bundle
// (src/phonetools: the app opens it with them when no computer is paired, or Open in Tools on the
// phone page or the app's Tools shortcut does). One sheet over the tools: what was shared, small, and
// the tools on this phone that take those files, the first picked. Open opens its form on them
// (PhoneHost.jsx, as Bridge AI's sheet does for This iPhone: phone.js openOnPhone), and the app lets go
// of its copies, since the form has them now. With none that takes them (words and links alone, a kind
// of file none of them takes, one too big to work on in the phone's memory), it says why, with Pair a
// Computer, or, with one paired, Open and its name: its page asks where they go. Let Them Go lets go of
// them. Nothing is sent anywhere. Mounted by that page (src/phonetools/main.jsx); nothing shows in a
// phone's browser, or with nothing shared.
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../components/Icon.jsx'
import { t } from '../i18n/index.js'
import { groupColor } from '../tools.js'
import { filesLabel } from '../components/tools/toolsapi.js'
import { useShared, letGo, filesOf, whatOf, sharedOnPhone } from './shared.js'
import { phoneSide, openOnPhone, thisPhone, toComputer } from './phone.js'
import Thumbs from './Thumbs.jsx'
import './share.css'

export default function SharedOnPhone({ pair = null, paired = null }) {
  const batch = useShared()
  if (!sharedOnPhone || !batch) return null
  return <Pick key={batch.id} batch={batch} pair={pair} paired={paired} />
}

function Pick({ batch, pair, paired }) {
  // The files alone: the phone's tools take files (the words shared with them are said).
  const files = useMemo(() => filesOf({ ...batch, items: batch.items.filter((x) => x.kind === 'file') }), [batch])
  const words = batch.items.length - files.length
  const [side, setSide] = useState(null) // { tools, big } once known
  const [pick, setPick] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  useEffect(() => {
    let live = true
    phoneSide(files).then((s) => { if (!live) return; setSide(s); setPick(s.tools[0]?.id || null) }, () => live && setSide({ tools: [], big: null }))
    return () => { live = false }
  }, [files])
  const device = thisPhone() ? t('this {phone}', { phone: thisPhone() }) : t('this phone')
  const tools = side?.tools || []
  const tool = tools.find((x) => x.id === pick) || null

  const open = async () => {
    if (!tool || busy) return
    setBusy(true)
    setErr(null)
    try {
      // (Read from the app first: the form works on them in the phone's memory.)
      const got = await Promise.all(files.map((f) => f.blob()))
      letGo(batch)
      openOnPhone(tool.id, got)
    } catch (e) {
      setErr(e.message)
      setBusy(false)
    }
  }

  // Why there's nothing to open them in, when there isn't.
  const computer = paired && (paired.name || t('your computer'))
  const why = !side || tools.length ? null
    : paired ? (!files.length ? t('Words and links shared from another app go to a computer. Open {computer} to say where they go.', { computer })
      : side.big ? t('{name} is too big for the tools on {device}: 200 MB at most. Open {computer} to send it there.', { name: side.big.name, device, computer })
        : t('None of the tools on {device} take {what}. Open {computer} to send them to it, where more tools can.', { device, what: whatOf(batch), computer }))
    : !files.length ? t('Words and links shared from another app go to a computer. Pair one to send them to it.')
      : side.big ? t('{name} is too big for the tools on {device}: 200 MB at most. Pair a computer to send it there.', { name: side.big.name, device })
        : t('None of the tools on {device} take {what}. Pair a computer to send them to it, where more tools can.', { device, what: whatOf(batch) })
  const head = t('{what} from another app', { what: whatOf(batch) })

  return createPortal(
    <div className="modal-backdrop sh-backdrop">
      <div className="modal sh-sheet" role="dialog" aria-label={head} data-shared={batch.id} data-on-phone>
        <header className="modal-head">
          <span className="tl-head-ico" data-c="indigo"><Icon name="phone" size={16} /></span>
          <h3>{head}</h3>
        </header>
        {files.length > 0 && <Thumbs things={files} />}
        {!why && <p className="muted small sh-size">{t('Opened in a tool on {device}: nothing is sent anywhere.', { device })}</p>}
        {batch.left?.length > 0 && <p className="small sh-left" role="note"><Icon name="info" size={12} /> {batch.left.length === 1 ? t('{name} was too big to take from the phone (2 GB at most), so it was left out.', { name: batch.left[0].name }) : t('{n} files were too big to take from the phone (2 GB at most), so they were left out.', { n: batch.left.length })}</p>}
        {files.length > 0 && words > 0 && <p className="small sh-left" role="note"><Icon name="info" size={12} /> {t('The words shared with them aren\'t used here: the tools on {device} take files.', { device })}</p>}

        {!side && <p className="muted small" role="status">{t('Looking for the tools that take them…')}</p>}
        {tools.length > 0 && (
          <div className="sh-list" role="radiogroup" aria-label={t('Tools for {what}', { what: filesLabel(files) })}>
            <div className="sh-head">{t('Tools for {what}', { what: filesLabel(files) })}</div>
            {tools.map((x) => (
              <button key={x.id} type="button" role="radio" aria-checked={pick === x.id} className={`sh-row${pick === x.id ? ' on' : ''}`} onClick={() => setPick(x.id)} disabled={busy} data-pick={x.id}>
                <span className="tl-head-ico sh-ico" data-c={x.color || groupColor(x.group)}><Icon name={x.icon} size={14} /></span>
                <span className="sh-text"><b>{t(x.name)}</b>{x.about && <span className="muted small">{t(x.about)}</span>}</span>
                <span className="sh-check" aria-hidden="true">{pick === x.id && <Icon name="check" size={14} />}</span>
              </button>
            ))}
          </div>
        )}
        {why && <p className="small sh-away" role="alert">{why}</p>}
        {err && <p className="error-text small" role="alert">{err}</p>}

        <footer className="modal-foot">
          <span className="sh-what" />
          <button type="button" className="btn small" onClick={() => letGo(batch)} disabled={busy}>{t('Let them go')}</button>
          {tools.length > 0
            ? <button type="button" className="btn small primary" onClick={open} disabled={!tool || busy} data-go>{busy ? t('Opening…') : t('Open')}</button>
            : why && pair && <button type="button" className="btn small primary pt-go" onClick={pair}><span>{toComputer(paired)}</span></button>}
        </footer>
      </div>
    </div>,
    document.body,
  )
}

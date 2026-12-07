// Settings › Devices & Access › Pass It (server/passit.js): copy on one of your devices, paste on
// another. Pick one of your devices, then pass what you copied here, a file, or what you type or paste
// in the box; what was passed today, each with where it went and how it's doing; and its settings:
// Copy Here, Paste There (what you copy goes to the computers you tick, by itself, and whether your
// phones may take it on a tap) and, under Advanced, what arrives. On a phone: the same, with Paste
// From the computer (what's copied there, on a tap) and what was passed to this phone, to copy or
// save. A phone reads its own clipboard only when you tap (the apps; a browser has the box), and never
// what a password manager copied. The settings change in the computer's own app window or on a phone
// paired with it (canSet); a browser tab on the computer shows them as they are, saying where.
import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, apiUrl, fmtTime, viaRelay, machineId } from '../../api.js'
import { copyText } from '../../copy.js'
import { iosApp, canDownload, toIphone } from '../../download.js'
import { passFile, phoneCanRead, readPhoneClip } from '../../passit.js'
import { sizeWords, tooBig } from '../../../shared/passit.js'
import { Advanced, More } from './Advanced.jsx'
import { NextStep } from '../layout.jsx'
import { t, tx } from '../../i18n/index.js'
import './passit.css'

const KIND_ICON = { text: 'text-select', link: 'link', image: 'image', file: 'file' }
// Where the settings change, said wherever they can't be (index.js passPerson).
const SET_WHERE = tx('Pass It\'s settings are changed in the Bridge AI app on {computer}, or on a phone paired with it.')
const STATE = { waiting: 'Waiting', sending: 'Sending', delivered: 'Delivered', failed: 'Not passed', expired: 'Not passed' }
// Phone or Computers, here in Devices & Access: where a device to pass to is paired or linked.
const openAt = (section) => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section } }))
const PairLink = () => (
  <>
    <button type="button" className="btn small primary" onClick={() => openAt('phone')}><Icon name="phone" size={12} /> {t('Pair Your Phone')}</button>
    <button type="button" className="btn small" onClick={() => openAt('machines')}><Icon name="laptop" size={12} /> {t('Link a Device')}</button>
  </>
)

export default function PassIt() {
  const [st, setSt] = useState(null)
  const [err, setErr] = useState(null)
  const load = useCallback(() => api('/passit').then((s) => { setSt(s); setErr(null) }, (e) => setErr(e.message)), [])
  useEffect(() => {
    load()
    const on = (e) => { if (e.detail === 'passit') load() }
    window.addEventListener('bridge-changed', on)
    // (And now and then, for what waits and a phone's own list, which no feed tells it of.)
    const tm = setInterval(() => { if (document.visibilityState === 'visible') load() }, 10000)
    return () => { window.removeEventListener('bridge-changed', on); clearInterval(tm) }
  }, [load])
  if (err && !st) return <div className="st-sections"><section className="st-sec"><p className="st-note bad" role="alert"><Icon name="alert" size={13} /> {err}</p></section></div>
  if (!st) return <div className="st-sections"><section className="st-sec"><div className="skeleton-rows"><div /><div /></div></section></div>
  const here = !viaRelay && !machineId
  return (
    <div className="st-sections pi">
      {viaRelay && st.settings.phonesTake && <PasteFrom computer={st.here} reload={load} />}
      <Send st={st} reload={load} here={here} />
      <Passed st={st} reload={load} here={here} />
      {st.settings.auto ? <Choices st={st} reload={load} here={here} /> : (
        <section className="st-sec">
          <p className="muted small"><Icon name="info" size={12} /> {t(SET_WHERE, { computer: st.here })}</p>
        </section>
      )}
    </div>
  )
}

// ---------- pass something ----------
function Send({ st, reload, here }) {
  const devices = st.targets
  const firstOn = devices.find((d) => d.online) || devices[0] || null
  const [to, setTo] = useState(firstOn?.id || null)
  const target = devices.find((d) => d.id === to) || firstOn
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(null)
  const [said, setSaid] = useState(null) // { ok, text }
  const fileRef = useRef(null)
  useEffect(() => { if (!devices.some((d) => d.id === to)) setTo(firstOn?.id || null) }, [devices.map((d) => d.id).join('|')])
  const phone = viaRelay
  const done = (it) => setSaid({ ok: true, text: it.state === 'delivered' ? (it.onClipboard ? t('Passed to {device}: on its clipboard.', { device: it.to.name }) : t('Passed to {device}.', { device: it.to.name })) : it.state === 'waiting' ? (it.to.kind === 'phone' ? t('Waiting for {device}: it\'s there when you open Pass It on it.', { device: it.to.name }) : (it.why || t('Waiting for {device}.', { device: it.to.name }))) : (it.why || t('It wasn\'t passed.')) })
  const go = async (what, fn) => {
    if (!target) return
    setBusy(what); setSaid(null)
    try { done(await fn()) } catch (e) { setSaid({ ok: false, text: e.message }) }
    setBusy(null)
    reload()
  }
  const sendText = (s) => {
    const big = tooBig('text', new TextEncoder().encode(s).length)
    if (big) return setSaid({ ok: false, text: big })
    return go('text', async () => { const it = await api('/passit/send', { method: 'POST', body: { to: target.id, kind: 'text', text: s } }); setText(''); return it })
  }
  // What you copied: on the computer, read there (server/clipboard.js); in a phone's app, read here on
  // this tap.
  const copied = async () => {
    if (!phone) return go('copied', async () => (await api('/passit/copied', { method: 'POST', body: { to: target.id } })).item)
    setBusy('copied'); setSaid(null)
    const got = await readPhoneClip()
    setBusy(null)
    if (got.said) return setSaid({ ok: false, text: got.said })
    if (got.kind === 'image') return go('copied', () => passFile(target.id, Object.assign(got.blob, { name: 'Picture.png' }), { kind: 'image' }))
    return go('copied', () => api('/passit/send', { method: 'POST', body: { to: target.id, kind: got.kind, text: got.text } }))
  }
  const pickFile = (f) => {
    if (!f) return
    const big = tooBig('file', f.size)
    if (big) return setSaid({ ok: false, text: big })
    return go('file', () => passFile(target.id, f))
  }
  const canCopied = phone ? phoneCanRead() : st.clipboard.read
  return (
    <section className="st-sec" data-setting="passit-send">
      <h4>{t('Pass to a Device')}</h4>
      <p className="muted small">{t('Copy on one of your devices, paste on another. It goes through your relay, encrypted end to end, and only to your own devices.')} <More>{t('Words, links, pictures and files go between your computers and phones paired or linked with {computer}, through your relay, encrypted end to end: the relay sees how big each is, never what it is, and keeps none of it. What\'s passed to a device that\'s off waits on the device it came from, for up to {hours} hours, and goes once it\'s back. What came in is kept on the device it came to for {hours} hours, then it goes. What a password manager copies is never passed.', { computer: st.here, hours: st.keepHours })}</More></p>
      {!devices.length ? (
        <NextStep inline icon="phone" actions={<PairLink />}>{t('Nothing to pass to yet. Pair your phone or link another computer in Phone or Computers, here in Devices & Access.')}</NextStep>
      ) : (
        <>
          <div className="pi-to" role="radiogroup" aria-label={t('Pass to')}>
            {devices.map((d) => (
              <button key={d.id} type="button" role="radio" aria-checked={target?.id === d.id} className={`pi-dev${target?.id === d.id ? ' on' : ''}`} onClick={() => { setTo(d.id); setSaid(null) }}>
                <Icon name={d.kind === 'phone' ? 'phone' : 'laptop'} size={14} />
                <span className="pi-dev-name">{d.name}</span>
                {d.kind !== 'phone' && !d.online && <span className="pi-dev-off">{t('Offline')}</span>}
              </button>
            ))}
          </div>
          {target && !target.online && target.kind === 'computer' && <p className="muted small">{t('{device} is offline: what you pass waits here and goes once it\'s back, within {hours} hours.', { device: target.name, hours: st.keepHours })}</p>}
          <div className="pi-acts">
            {canCopied && <button type="button" className="btn primary" disabled={!!busy || !target} onClick={copied}><Icon name="clipboard" size={14} /> {busy === 'copied' ? t('Passing…') : t('Pass What I Copied')}</button>}
            <button type="button" className={canCopied ? 'ghost-btn' : 'btn primary'} disabled={!!busy || !target} onClick={() => fileRef.current?.click()}><Icon name="upload" size={14} /> {busy === 'file' ? t('Passing…') : t('Choose a File')}</button>
            <input ref={fileRef} type="file" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = '' }} />
          </div>
          {!phone && !st.clipboard.read && here && st.clipboard.why && <p className="muted small"><Icon name="info" size={12} /> {st.clipboard.why} {t('Paste into the box below instead.')}</p>}
          <div className="pi-box">
            <textarea className="st-input" rows={2} value={text} placeholder={t('Or type or paste here')} aria-label={t('Words or a link to pass')} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) { e.preventDefault(); sendText(text) } }} />
            <button type="button" className="btn" disabled={!!busy || !text.trim() || !target} onClick={() => sendText(text)}><Icon name="send" size={14} /> {busy === 'text' ? t('Passing…') : t('Pass It')}</button>
          </div>
        </>
      )}
      {said && <p className={`st-note ${said.ok ? 'ok' : 'bad'}`} role={said.ok ? 'status' : 'alert'}><Icon name={said.ok ? 'check' : 'alert'} size={13} /> {said.text}</p>}
      <p className="muted small pi-limits">{t('Up to {kb} KB of words, or a picture or file up to {mb} MB. Bigger files go with Send to, in Files.', { kb: st.limits.textKB, mb: st.limits.fileMB })}</p>
    </section>
  )
}

// A phone: what's copied on the computer, on this phone's clipboard (or a picture to save), on a tap.
function PasteFrom({ computer, reload }) {
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState(null)
  const take = async () => {
    setBusy(true); setSaid(null)
    try {
      const r = await api('/passit/copied', { method: 'POST', body: {} })
      if (r.text != null) setSaid((await copyText(r.text)) ? { ok: true, text: t('On this phone\'s clipboard: paste it anywhere.') } : { ok: false, text: t('This phone didn\'t let Bridge AI copy it. It\'s in the list below: tap Copy there.') })
      else setSaid({ ok: true, text: t('It\'s in the list below: tap Save.') })
    } catch (e) { setSaid({ ok: false, text: e.message }) }
    setBusy(false)
    reload()
  }
  return (
    <section className="st-sec pi-from" data-setting="passit-from">
      <h4>{t('From {computer}', { computer })}</h4>
      <p className="muted small">{t('What\'s copied on {computer} now, on this phone\'s clipboard.', { computer })}</p>
      <div><button type="button" className="btn" disabled={busy} onClick={take}><Icon name="download" size={14} /> {busy ? t('Getting it…') : t('Paste From {computer}', { computer })}</button></div>
      {said && <p className={`st-note ${said.ok ? 'ok' : 'bad'}`} role={said.ok ? 'status' : 'alert'}><Icon name={said.ok ? 'check' : 'alert'} size={13} /> {said.text}</p>}
    </section>
  )
}

// ---------- what was passed today ----------
function Passed({ st, reload, here }) {
  const [said, setSaid] = useState(null)
  const act = async (fn) => { setSaid(null); try { await fn() } catch (e) { setSaid(e.message) } reload() }
  return (
    <section className="st-sec" data-setting="passit-list">
      <h4>{t('Passed Today')}</h4>
      {!st.items.length ? <p className="muted small">{t('Nothing passed yet. Pick a device above, then pass what you copied, a file, or words you type.')}</p> : (
        <ul className="pi-list">
          {st.items.map((it) => <Item key={it.id} it={it} here={here} act={act} setSaid={setSaid} />)}
        </ul>
      )}
      {said && <p className="st-note bad" role="alert"><Icon name="alert" size={13} /> {said}</p>}
      {st.items.length > 0 && <div><button type="button" className="link-btn pi-clear" onClick={() => act(() => api('/passit/clear', { method: 'POST' }))}>{t('Clear the List')}</button></div>}
    </section>
  )
}

function Item({ it, here, act, setSaid }) {
  const [copied, setCopied] = useState(false)
  const out = it.way === 'out'
  // From where you are: what you passed says where it went, what came to you where it came from.
  const from = it.from.through ? t('{device}, through {computer}', { device: it.from.name, computer: it.from.through }) : it.from.name
  const line = it.fromYou ? t('To {device}', { device: it.to.name }) : it.toYou ? t('From {device}', { device: from }) : t('From {device} to {other}', { device: from, other: it.to.name })
  const bad = it.state === 'failed' || it.state === 'expired'
  const fileUrl = apiUrl(`/passit/${it.id}/file`)
  const copy = async () => {
    const r = it.text != null ? it : await api(`/passit/${it.id}/take`, { method: 'POST' })
    if (await copyText(r.text)) { setCopied(true); setTimeout(() => setCopied(false), 1600) } else setSaid(t('This device didn\'t let Bridge AI copy it.'))
    if (out && it.to.kind === 'phone' && it.state === 'waiting') await api(`/passit/${it.id}/take`, { method: 'POST' }).catch(() => {})
  }
  const save = async () => {
    if (iosApp) await toIphone(`${fileUrl}?save=1`, it.name || 'File')
    else { const a = document.createElement('a'); a.href = `${fileUrl}?save=1`; a.download = it.name || 'File'; document.body.append(a); a.click(); a.remove() }
  }
  return (
    <li className={`pi-item${bad ? ' bad' : ''}`}>
      <span className="pi-kind" aria-hidden="true"><Icon name={KIND_ICON[it.kind] || 'file'} size={15} /></span>
      <div className="pi-main">
        {it.kind === 'image' && it.hasFile && <img className="pi-thumb" src={fileUrl} alt={it.name || t('A picture')} loading="lazy" />}
        <span className="pi-what" title={it.kind === 'file' || it.kind === 'image' ? `${it.name} · ${sizeWords(it.size)}` : undefined}>{it.kind === 'file' || it.kind === 'image' ? `${it.name} · ${sizeWords(it.size)}` : it.preview}</span>
        <span className="pi-sub muted small">
          {line} · {fmtTime(new Date(it.at).toISOString())}
          {it.auto && <> · {t('Copy Here, Paste There')}</>}
          {it.pulled && <> · {t('Taken on the phone')}</>}
          {it.state !== 'delivered' && <> · <span className={`pi-state${bad ? ' bad' : ''}`}>{t(STATE[it.state] || it.state)}</span></>}
          {it.onClipboard && <> · {it.toYou ? t('Put on the clipboard') : t('On {device}\'s clipboard', { device: it.to.name })}</>}
        </span>
        {it.why && it.state !== 'delivered' && <span className={`small ${bad ? 'pi-bad' : 'muted'}`}>{it.why}</span>}
      </div>
      <div className="pi-item-acts">
        {it.text != null && <button type="button" className="ghost-btn" onClick={() => act(copy)}><Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? t('Copied') : t('Copy')}</button>}
        {it.kind === 'link' && it.text != null && <a className="ghost-btn" href={it.text} target="_blank" rel="noreferrer noopener"><Icon name="external" size={13} /> {t('Open')}</a>}
        {it.hasFile && (iosApp || canDownload) && <button type="button" className="ghost-btn" onClick={() => act(save)}><Icon name="download" size={13} /> {t('Save')}</button>}
        {here && !out && (it.hasFile || it.text != null) && <button type="button" className="ghost-btn" onClick={() => act(() => api(`/passit/${it.id}/clipboard`, { method: 'POST' }))}><Icon name="clipboard" size={13} /> {t('Put on the Clipboard')}</button>}
        <button type="button" className="icon-btn" aria-label={t('Remove')} title={t('Remove')} onClick={() => act(() => api(`/passit/${it.id}`, { method: 'DELETE' }))}><Icon name="trash" size={13} /></button>
      </div>
    </li>
  )
}

// ---------- the settings: in the computer's own window, or on a phone paired with it ----------
// Anywhere else they can be seen (a browser tab on the computer), each is as it is, not to be ticked,
// and it says where they change.
function Choices({ st, reload, here }) {
  const [err, setErr] = useState(null)
  const s = st.settings
  const can = !!st.canSet
  const computers = st.targets.filter((d) => d.kind === 'computer')
  const save = async (patch) => { setErr(null); try { await api('/passit/settings', { method: 'PUT', body: patch }) } catch (e) { setErr(e.message) } reload() }
  const auto = st.auto
  return (
    <>
      <section className="st-sec" data-setting="passit-auto">
        <h4>{t('Copy Here, Paste There')}</h4>
        <p className="muted small">{t('What you copy on {computer} goes to the computers you tick, by itself, as you copy it. Each one is listed in Passed Today.', { computer: st.here })} <More>{t('Words, links and pictures you copy on {computer} go to the computers you tick here, by itself, through your relay, encrypted end to end, and each one is listed in Passed Today with where it went. Never what a password manager copies, and never what arrived from another of your devices. A file copied in Finder or Explorer goes with Pass What I Copied. Your phones take what\'s copied here with a tap, since a phone doesn\'t let an app read in the background.', { computer: st.here })}</More></p>
        {!can && <p className="muted small" data-why="person"><Icon name="info" size={12} /> {t(SET_WHERE, { computer: st.here })}</p>}
        {!auto.can && <p className="st-note"><Icon name="info" size={13} /> {auto.why}</p>}
        {!computers.length ? <div className="pi-none"><p className="muted small">{t('Link another computer in Computers, here in Devices & Access, to pass to it by itself.')}</p><button type="button" className="btn small" onClick={() => openAt('machines')}><Icon name="laptop" size={12} /> {t('Link a Device')}</button></div> : computers.map((c) => (
          <label key={c.id} className="st-check"><input type="checkbox" disabled={!auto.can || !can} checked={s.auto.includes(c.id)} onChange={(e) => save({ auto: e.target.checked ? [...s.auto, c.id] : s.auto.filter((x) => x !== c.id) })} />
            <span>{t('To {device}', { device: c.name })}{!c.online && <span className="muted"> · {t('Offline')}</span>}</span>
          </label>
        ))}
        {/* Off unless you turn it on: a phone of yours takes what's copied on the computer only then. */}
        <label className="st-check" data-setting="passit-phones"><input type="checkbox" checked={s.phonesTake} disabled={!can || !st.clipboard.read} onChange={(e) => save({ phonesTake: e.target.checked })} />
          <span>{t('Your phones can take what\'s copied on {computer}', { computer: st.here })}<span className="muted small"> · {t('On your phone, Paste From {computer} takes it with a tap. Each time is listed.', { computer: st.here })}</span></span>
        </label>
        {auto.on && auto.last && <p className={`small ${auto.last.ok ? 'muted' : 'pi-bad pi-state bad'}`}>{auto.last.ok ? t('Last sent to {devices} at {time}.', { devices: auto.last.to.join(', '), time: fmtTime(new Date(auto.last.at).toISOString()) }) : t('Last copy at {time} wasn\'t sent: {why}', { time: fmtTime(new Date(auto.last.at).toISOString()), why: auto.last.why })}</p>}
        {auto.on && !auto.last && <p className="muted small">{t('On. Nothing copied since it was turned on.')}</p>}
        {err && <p className="st-note bad" role="alert"><Icon name="alert" size={13} /> {err}</p>}
      </section>
      <Advanced>
        <section className="st-sec" data-setting="passit-options">
          <h4>{here ? t('What Arrives Here') : t('What Arrives on {computer}', { computer: st.here })}</h4>
          <label className="st-check"><input type="checkbox" checked={s.toClipboard} disabled={!can || !st.clipboard.write} onChange={(e) => save({ toClipboard: e.target.checked })} />
            <span>{t('Put what arrives on the clipboard')}<span className="muted small"> · {t('Paste it anywhere at once. Off, it waits in Passed Today.')}</span></span>
          </label>
        </section>
      </Advanced>
    </>
  )
}

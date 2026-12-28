import { Fragment, useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { hostApi, machineId, phoneComputers, viaRelay } from '../api.js'
import { t, tx, locale, tn } from '../i18n/index.js'
import { where } from './settings/search.js'
import { useFeature } from '../trials.js'
import { viewScreen, canReach } from './remote/remote.js'
import { canScan, scan } from '../scan.js'
import { whyNot } from './machineWhy.js'
import { useNeeds } from '../needs.js'
import { OpenInAppButton } from './OpenInApp.jsx'
import { OS_LABEL, ago, codeElsewhere, codeSays, counts, goMachine, keepWhere, machinesChanged, onFor, useMachines } from './Machines.jsx'

// Your devices in Settings (the rest of them, shown from the first screen on, is Machines.jsx).
// ---------- a device's details ----------
const RUNTIME = { herdr: 'herdr', builtin: tx("Bridge AI's own terminals") }
// What's known about a device (its system, chip, memory, versions, relay, security code), and its
// name to change. The name is changed on that device itself, so it's the same everywhere: in its
// own Bridge AI, on your other devices and on your phones. here: this device. readOnly: a window
// showing another device at its port only reads the links of the computer it runs on (that page
// can't change them: server/machinepages.js), so it doesn't offer to.
function DeviceDetails({ m, here = false, readOnly = false, onChanged }) {
  const [name, setName] = useState(m.name)
  const [st, setSt] = useState(null) // 'saving' | 'saved' | { error }
  useEffect(() => { if (st !== 'saving') setName(m.name) }, [m.name]) // eslint-disable-line react-hooks/exhaustive-deps
  const a = m.about || {}
  const canRename = here || (m.state === 'linked' && m.online)
  const save = async (e) => {
    e.preventDefault()
    setSt('saving')
    try {
      await hostApi(here ? '/machines/name' : `/machines/${encodeURIComponent(m.id)}/name`, { method: 'POST', body: { name: name.trim() } })
      setSt('saved')
      onChanged?.()
    } catch (x) { setSt({ error: x.message }) }
  }
  const date = (iso) => new Date(iso).toLocaleDateString(locale(), { year: 'numeric', month: 'short', day: 'numeric' })
  const rows = [
    [t('System'), [a.system, a.arch].filter(Boolean).join(' · ')],
    [t('Chip'), a.chip && (a.cores ? `${a.chip} · ${t('{n} cores', { n: a.cores })}` : a.chip)],
    [t('Memory'), a.memory && `${Math.round(a.memory / 2 ** 30)} GB`],
    [t('On for'), a.uptime && onFor(a.uptime)],
    ['Bridge AI', m.version],
    [t('Agents run in'), a.runtime && t(RUNTIME[a.runtime] || a.runtime)],
    [t('Host name'), a.host],
    [t('Relay'), m.relay && <code>{m.relay}</code>],
    [t('Linked'), !here && m.addedAt && date(m.addedAt)],
    [t('Last seen'), !here && !m.online && m.lastSeen && ago(m.lastSeen)],
    [t('Security code'), m.safety && <code>{m.safety}</code>],
  ].filter(([, v]) => v)
  return (
    <div className="mch-about">
      {!readOnly && <>
        <form className="mch-name" onSubmit={save}>
          <label htmlFor={`mch-name-${m.id || 'here'}`}>{t('Name')}</label>
          <input id={`mch-name-${m.id || 'here'}`} className="st-input" value={name} maxLength={60} disabled={!canRename || st === 'saving'} placeholder={m.systemName || ''}
            onChange={(e) => { setName(e.target.value); setSt(null) }} />
          <button type="submit" className="btn small" disabled={!canRename || st === 'saving' || name.trim() === m.name}>{st === 'saving' ? t('Saving…') : t('Rename')}</button>
        </form>
        <p className="muted small">
          {!canRename ? t('{name} is offline. Rename it once it\'s back, or in Bridge AI on {name}.', { name: m.name })
            : st === 'saved' ? t('Renamed. Your other devices show the new name within a few seconds.')
              : here ? t('How your other devices and phones show this one. Leave it empty for the computer\'s own name.') : t('Changed on {name} itself, so it\'s the same everywhere. Leave it empty for the computer\'s own name.', { name: m.name })}
        </p>
        {st?.error && <p className="error-text small">{st.error}</p>}
      </>}
      {rows.length > 0 && <dl className="mch-facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      {m.safety && <p className="muted small">{here ? t('Your other devices show this security code for this one. If one shows a different code, it isn\'t linked to this device.') : t('On {name}, {place} › Details shows the same code. If it doesn\'t, link again.', { place: where('machines'), name: m.name })}</p>}
    </div>
  )
}

// ---------- Settings › Devices › Computers: your devices ----------
// embedded: its sections go straight into the Computers tab. focus: scrolled to on opening
// (from the devices menu's Link a device…).
export function MachinesSettings({ embedded = false, focus = false }) {
  const screens = useFeature('remote-screen')
  const { data, refresh } = useMachines(4000)
  const need = useNeeds()
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(null)
  const [fixes, setFixes] = useState({}) // device id -> what Fix found ({ steps, online }), or 'checking'
  const [shown, setShown] = useState(null) // the device whose details are open ('here': this one)
  // Opened at your devices: in view at the top, and kept there while what's above it (the relay,
  // Tailscale) loads and grows, until you scroll yourself.
  const [top, setTop] = useState(null)
  useEffect(() => {
    if (!focus || !top) return
    const box = top.closest('.st-scroll')
    const go = () => top.scrollIntoView({ block: 'start' })
    go()
    const ro = new ResizeObserver(go)
    ro.observe(top.parentElement)
    const stop = () => ro.disconnect()
    const t = setTimeout(stop, 3000)
    box?.addEventListener('wheel', stop, { once: true })
    box?.addEventListener('touchstart', stop, { once: true })
    return () => { clearTimeout(t); ro.disconnect(); box?.removeEventListener('wheel', stop); box?.removeEventListener('touchstart', stop) }
  }, [focus, top])
  const run = async (what, fn) => {
    setBusy(what); setMsg(null)
    try { const r = await fn(); refresh(); machinesChanged(); return r } catch (e) {
      // Its relay not reached: in plain words, with what to check; the system's own words small under it.
      setMsg(e.code === 'relayUnreachable' && e.data?.host
        ? { error: true, text: t("Can't reach {host}. Check the address, this computer's network, or that the relay is up.", { host: e.data.host }), detail: e.data.detail || null }
        : { error: true, text: e.message })
    } finally { setBusy(null) }
  }
  if (!data) return <div className="skeleton-rows pad"><div /><div /></div>
  const Wrap = embedded ? Fragment : 'div'
  const list = data.machines || []
  const linkWith = (v) => {
    if (!v) return
    run('add', async () => {
      const r = await hostApi('/machines', { method: 'POST', body: { link: v } })
      setLink('')
      setMsg({ text: r.machine?.state !== 'asking' ? t('Linked with {name}.', { name: r.machine?.name }) : r.machine.code ? t('Asked. Allow it on {name} if it shows {code}.', { name: r.machine.name, code: r.machine.code }) : t('Asked. It shows on {name} as soon as it\'s online; allow it there.', { name: r.machine.name }) })
    })
  }
  const add = (e) => { e.preventDefault(); linkWith(link.trim()) }
  // Scan QR code (a phone): the other device's code, linked with as its link pasted here would be.
  const scanned = async () => {
    setMsg(null)
    let v = null
    try { v = await scan('link') } catch (e) { return setMsg({ error: true, text: e.message }) }
    if (!v) return
    setLink(v)
    linkWith(v)
  }
  // The phone's other computers (the iPhone and Android apps): link them in one tap.
  const pc = phoneComputers()
  const phoneOthers = (pc?.list?.() || []).filter((c) => !c.current && c.relay !== data.here.relay && !list.some((m) => m.relay === c.relay && m.state === 'linked'))
  const askAgain = (m) => run('ask', () => hostApi('/machines/ask', { method: 'POST', body: { relay: m.relay, name: m.name } }))
  // Fix: where the connection stops, starting it over on the way.
  const fix = async (m) => {
    setFixes((f) => ({ ...f, [m.id]: 'checking' }))
    try { const r = await hostApi(`/machines/${encodeURIComponent(m.id)}/check`, { method: 'POST' }); setFixes((f) => ({ ...f, [m.id]: r })) } catch (e) { setFixes((f) => ({ ...f, [m.id]: { steps: [{ ok: false, text: e.message }] } })) }
    refresh()
    machinesChanged()
  }
  const strays = data.strays || []
  // One that linked with this device's code and isn't kept yet (the app's notice says so too).
  const newOf = (m) => (data.newDevices || []).find((d) => d.machine === m.id) || null
  const keep = (m, first) => newOf(m) && data.mayKeep && <button type="button" className={`btn small ${first ? 'primary' : ''}`} disabled={!!busy} onClick={() => run('keep', () => hostApi(`/relay/devices/${encodeURIComponent(newOf(m).id)}/keep`, { method: 'POST' }))}>{t('Keep')}</button>
  // A window showing another device at its port: these are the links of the computer it runs on, to read.
  const readOnly = !!data.machinePage
  return (
    <Wrap {...(embedded ? {} : { className: 'st-sections' })}>
      <section className="st-sec" id="st-machines" data-setting="machines" ref={setTop}>
        <h4>{t('Your Devices')}</h4>
        {machineId && (readOnly
          ? <p className="small">{t("These are the links of {name}, the device this window runs on. A window showing another device can't change them: link, rename and unlink in a window showing {name}.", { name: data.here.name })} <button type="button" className="ghost-btn small" onClick={() => goMachine(null)}>{t('Go to {name}', { name: data.here.name })}</button></p>
          : <p className="small">{t('These are the links of {name}, the device this window runs on.', { name: data.here.name })}</p>)}
        <p className="muted small" title={t("Link your other computers running Bridge AI (Mac, Windows or Linux) and switch between them from the top bar, with each one's agents in the sidebar. A phone paired with any of them reaches them all. Each device is reached through its own relay, end-to-end encrypted.")}>{t('Your other computers running Bridge AI, each reached through its own relay, end-to-end encrypted.')}</p>
        <div className="mch-list">
          <div className="mch-row here">
            <span className="mc-dot on" />
            <div className="mch-main"><b>{data.here.name}</b><small className="muted">{OS_LABEL[data.here.os]} · Bridge AI {data.here.version} · {t('this device')}</small></div>
            <span className="mch-btns">
              {/* A phone sees the screen of the computer it's connected to as well as the others'. */}
              {screens && viaRelay && !machineId && <button type="button" className="btn small" onClick={() => viewScreen(null, data.here.name)} title={t("See {name}'s screen, and control it once {name} allows that", { name: data.here.name })}><Icon name="screen" size={12} /> {t('View screen')}</button>}
              <button type="button" className="ghost-btn small" aria-expanded={shown === 'here'} onClick={() => setShown(shown === 'here' ? null : 'here')}>{t('Details')}</button>
            </span>
            {shown === 'here' && <DeviceDetails m={data.here} here readOnly={readOnly} onChanged={() => { refresh(); machinesChanged() }} />}
          </div>
          {list.map((m) => (
            <div key={m.id} className="mch-row">
              <span className={`mc-dot ${m.online ? 'on' : ''}`} />
              <div className="mch-main">
                <b>{m.name}</b>
                <small className="muted">
                  {[OS_LABEL[m.os], m.version && `Bridge AI ${m.version}`,
                    m.state === 'linked' ? (m.online ? counts(m.counts, need, m.id) || t('Online') : whyNot(m) || (m.lastSeen ? t('Offline, seen {when}', { when: ago(m.lastSeen) }) : t('Offline')))
                      : m.state === 'asking' ? t('Waiting for you to allow it there')
                        : m.state === 'denied' ? t('Turned down there')
                          : m.state === 'removed' ? t('It unlinked this device') : m.state === 'changed' ? t('Its key changed') : m.state === 'expired' ? t('The ask expired') : t('Linking…')].filter(Boolean).join(' · ')}
                </small>
                {m.state === 'asking' && m.code && <small>{tn('On {name}, allow it if it shows {code}.', { name: m.name, code: <b className="ask-code">{m.code}</b> })}</small>}
                {m.error && m.state === 'linked' && !m.online && !fixes[m.id] && <small className="muted" title={m.unreachable?.detail || undefined}>{m.unreachable ? t("Can't reach {host}, the relay {name} uses. Check its address, this computer's network, or that the relay is up.", { host: m.unreachable.host, name: m.name }) : m.error}</small>}
                {m.notLetIn && m.state === 'linked' && m.online && <small className="muted"><Icon name="lock" size={11} /> {t('{name} hasn\'t let {here} in. On {name}: {place}.', { place: where('remote-devices'), name: m.name, here: data.here.name })}</small>}
                {m.reach && m.state === 'linked' && m.online && <small className="muted mch-reach"><Icon name="alert" size={11} /> {t("{name} can't reach {here}, though {here} reaches it. {name} says: {why} On {name}, Fix next to {here} tries each step again.", { name: m.name, here: data.here.name, why: m.reach.error })}</small>}
                {/* Phones removed or unticked here that it hasn't heard of yet (it's away): until it does, each can still use it directly. */}
                {m.untold?.removed?.length > 0 && m.state === 'linked' && <small className="muted mch-reach"><Icon name="alert" size={11} /> {m.untold.removed.length === 1
                  ? t("{name} hasn't heard yet that you removed {phones} here, so until it does, that phone can still use {name} directly. Remove it on {name} too.", { name: m.name, phones: m.untold.removed[0] })
                  : t("{name} hasn't heard yet that you removed {phones} here, so until it does, those phones can still use {name} directly. Remove them on {name} too.", { name: m.name, phones: m.untold.removed.join(', ') })}</small>}
                {m.untold?.keptOut?.length > 0 && m.state === 'linked' && <small className="muted mch-reach"><Icon name="alert" size={11} /> {m.untold.keptOut.length === 1
                  ? t("{name} hasn't heard yet that you kept {phones} out here, so until it does, that phone can still use {name} directly. Keep it out on {name} too.", { name: m.name, phones: m.untold.keptOut[0] })
                  : t("{name} hasn't heard yet that you kept {phones} out here, so until it does, those phones can still use {name} directly. Keep them out on {name} too.", { name: m.name, phones: m.untold.keptOut.join(', ') })}</small>}
                {m.untold?.more > 0 && m.state === 'linked' && <small className="muted mch-reach"><Icon name="alert" size={11} /> {t("{name} won't hear of {n} more phones you removed or kept out here while it was away. Remove them on {name} too.", { name: m.name, n: m.untold.more })}</small>}
                {m.state === 'changed' && <small className="muted">{t('{name} doesn\'t have the key it was linked with: it was set up again, or something is in between. On {name}, choose Pair a device and paste its link in Link a device below, to check it\'s really {name}.', { name: m.name })}</small>}
                {m.state === 'removed' && <small className="muted">{t('{name} forgot this device. Link again asks it; allow it there after checking both show the same six digits.', { name: m.name })}</small>}
                {newOf(m) && <small className="muted">{data.mayKeep && codeElsewhere(newOf(m)) ? codeSays() : t('Linked with this device\'s code. Keep it if it\'s yours, and it meets your other computers too.')}{!data.mayKeep && <> {keepWhere(data.here.name)} <OpenInAppButton place="machines" /></>}</small>}
                {fixes[m.id] === 'checking' && <small className="muted"><Icon name="refresh" size={11} className="spin" /> {t('Checking each step to {name}…', { name: m.name })}</small>}
                {fixes[m.id] && fixes[m.id] !== 'checking' && (
                  <ul className="mch-fix" aria-label={t('What Fix found')}>
                    {fixes[m.id].steps.map((x, i) => <li key={i} className={x.ok ? 'ok' : 'no'}><Icon name={x.ok ? 'check' : 'alert'} size={11} /> <span>{x.text}</span></li>)}
                    {fixes[m.id].online && <li className="ok"><b>{t('Back online.')}</b></li>}
                  </ul>
                )}
              </div>
              <span className="mch-btns">
                {m.state === 'linked' && <button type="button" className="btn small" disabled={!m.online} onClick={() => goMachine(m.id)}>{t('Open')}</button>}
                {m.state === 'linked' && <button type="button" className="btn small" disabled={!m.online} onClick={() => goMachine(m.id, { own: true })} title={t('Open {name} in a window of its own, beside this one', { name: m.name })}><Icon name="popout" size={12} /> {t('New window')}</button>}
                {screens && m.state === 'linked' && canReach(m.id) && <button type="button" className="btn small" disabled={!m.online} onClick={() => viewScreen(m.id, m.name)} title={m.online ? t("See {name}'s screen, and control it once {name} allows that", { name: m.name }) : t('{name} is offline', { name: m.name })}><Icon name="screen" size={12} /> {t('View screen')}</button>}
                {m.state === 'linked' && <button type="button" className="ghost-btn small" aria-expanded={shown === m.id} onClick={() => setShown(shown === m.id ? null : m.id)}>{t('Details')}</button>}
                {m.state === 'asking' && pc?.list?.().some((c) => c.relay === m.relay) && <button type="button" className="btn small" onClick={() => pc.open(m.relay)}>{t('Go to {name}', { name: m.name })}</button>}
                {!readOnly && <>
                  {!codeElsewhere(newOf(m)) && keep(m, true)}
                  {m.state === 'linked' && !m.online && <button type="button" className="btn small" disabled={fixes[m.id] === 'checking'} onClick={() => fix(m)}>{t('Fix')}</button>}
                  {['denied', 'expired'].includes(m.state) && <button type="button" className="btn small" disabled={!!busy} onClick={() => askAgain(m)}>{t('Ask again')}</button>}
                  {m.state === 'removed' && <button type="button" className="btn small primary" disabled={!!busy} onClick={() => askAgain(m)}>{t('Link again')}</button>}
                  <button type="button" className="ghost-btn small" disabled={!!busy} onClick={() => run('remove', () => hostApi(`/machines/${encodeURIComponent(m.id)}`, { method: 'DELETE' }))}>{m.state === 'linked' ? t('Unlink') : t('Remove')}</button>
                  {codeElsewhere(newOf(m)) && keep(m, false)}
                </>}
              </span>
              {shown === m.id && <DeviceDetails m={m} readOnly={readOnly} onChanged={() => { refresh(); machinesChanged() }} />}
            </div>
          ))}
          {!readOnly && strays.map((d) => (
            <div key={d.id} className="mch-row">
              <span className={`mc-dot ${d.connected ? 'on' : ''}`} />
              <div className="mch-main">
                <b>{d.name}</b>
                <small className="muted">{t('Reaches this device, but this one isn\'t linked back')}</small>
              </div>
              <span className="mch-btns">
                <button type="button" className="btn small" disabled={!!busy} onClick={() => askAgain(d)}>{t('Link back')}</button>
                <button type="button" className="ghost-btn small" disabled={!!busy} onClick={() => run('remove', () => hostApi(`/relay/devices/${encodeURIComponent(d.id)}`, { method: 'DELETE' }))}>{t('Remove')}</button>
              </span>
            </div>
          ))}
        </div>
      </section>

      {!readOnly && phoneOthers.length > 0 && (
        <section className="st-sec">
          <h4>{t('Also on this phone')}</h4>
          <p className="muted small">{t('This phone is paired with these computers too. Link one and it asks there; allow it on that computer (open it from here) after checking both show the same six digits.')}</p>
          {phoneOthers.map((c) => (
            <div key={c.relay} className="mch-row">
              <span className="mc-dot" />
              <div className="mch-main"><b>{c.name}</b></div>
              <button type="button" className="btn small primary" disabled={!!busy} onClick={() => run('ask', () => hostApi('/machines/ask', { method: 'POST', body: { relay: c.relay, name: c.name } }))}>{t('Link')}</button>
            </div>
          ))}
        </section>
      )}

      {!readOnly && <section className="st-sec" data-setting="link-device">
        <h4>{t('Link a device')}</h4>
        <p className="muted small" title={t('On the other device, open {place} and choose Pair a device. Paste its link here, or type its address and code. Its address alone asks instead, and waits for you to allow it there.', { place: where('phone') })}>{canScan('link') ? t('On the other device, choose Pair a device in {place}, then scan its QR code or paste its link here.', { place: where('phone') }) : t('On the other device, choose Pair a device in {place}, then paste its link here.', { place: where('phone') })}</p>
        <form className="mch-add" onSubmit={add}>
          <input className="st-input" value={link} onChange={(e) => setLink(e.target.value)} placeholder={t('Link, or address and code')} aria-label={t("The other device's link")} />
          <button type="submit" className="btn primary" disabled={!link.trim() || !!busy}>{busy === 'add' ? t('Linking…') : t('Link')}</button>
        </form>
        {canScan('link') && <div className="mch-scan"><button type="button" className="btn" disabled={!!busy} onClick={scanned} title={t("Scan the other device's QR code from Pair a device, and link with it")}><Icon name="scan" size={14} /> {t('Scan QR code')}</button></div>}
        {data.canBeLinked && !machineId
          ? <p className="muted small">{t('To link this device from another one, choose Pair a device in the Phone tab and use its link or code there.')}</p>
          : !data.canBeLinked && <p className="muted small">{data.hostedAvailable
            ? t("Other devices reach this one through its relay, which isn't set up yet: sign in to Cloudflare (or use Bridge AI's relay) in the Phone tab. It can still link to them.")
            : t("Other devices reach this one through its relay, which isn't set up yet: sign in to Cloudflare in the Phone tab. It can still link to them.")}</p>}
        {msg && <p className={`small ${msg.error ? 'error-text' : 'muted'}`}>{msg.text}{msg.detail && <small className="muted mch-detail">{msg.detail}</small>}</p>}
      </section>}
    </Wrap>
  )
}

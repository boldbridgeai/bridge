import { useCallback, useEffect, useState } from 'react'
import { api, usePoll } from '../../api.js'
import { removeKept } from '../trash/kept.js'
import Icon from '../Icon.jsx'
import PermissionFix, { UpdateApp } from '../PermissionFix.jsx'
import { useSettings, useSwitch, SaveNote } from './General.jsx'
import { More } from './Advanced.jsx'
import { BetaSwitch, useBeta } from './Beta.jsx'
import { keyLabel, keyFromEvent, parseKey, keyString, isEditing } from '../../../shared/dictation/keys.js'
import { defaultShortcut, appShortcut } from '../../../shared/ask/platform.js'
import { whenSaid } from '../../ask/when.js'
import { pause, keysPlatform, dictationKey } from '../../dictation/controller.js'
import { t } from '../../i18n/index.js'
import '../../ask/ask.css'

// Settings › Meetings & Voice › Ask From Any App (a Beta Feature: desktop/askapp.js, src/ask/Ask.jsx,
// server/askapp.js): its switch, then while it's on, the keys (⌘⇧J, tapped for a box and held to
// talk, and a key of its own to hold, if you want one: never dictation's), what goes along from the
// app you're in on this computer (said for what this computer can read; what it needs allowed, asked
// for here or the first time it's needed), Mail's switch (off until you turn it on), what's never
// read, and your reminders ("Remind me to…"), to tick off, put off or delete. Saved as `ask` in
// config.json; the desktop app has the keys set again at once.
const canon = (a, plat) => { const k = a && parseKey(a, plat); return k ? keyString(k, plat) : a || null }

export default function AskAnywhere() {
  const { s, save, note } = useSettings()
  const { on } = useBeta('ask-anywhere')
  const desk = window.bridgeApp?.ask
  const plat = keysPlatform()
  const touch = matchMedia('(pointer: coarse)').matches
  const [st, setSt] = useState(null) // the desktop app's: { active, taken, clash, needs, lone, cap, allowed }
  const [picking, setPicking] = useState(null) // 'shortcut' | 'key'
  const [said, setSaid] = useState(null) // why a key picked wasn't taken
  const [askListen, setAskListen] = useState(0)
  const refresh = useCallback(() => desk?.configure?.().then((x) => { if (x) setSt(x) }, () => {}), []) // eslint-disable-line react-hooks/exhaustive-deps
  // Turned on or off here or anywhere: the desktop app sets its keys again (it also watches the
  // settings), and says how they are.
  useEffect(() => { refresh(); const id = setTimeout(refresh, 900); return () => clearTimeout(id) }, [on, refresh])
  const a = s?.effective?.ask || {}
  const d = s?.effective?.dictation || {}
  const shortcut = canon(a.shortcut, plat) || canon(defaultShortcut(plat), plat)
  const holdKey = a.key ? (a.key === 'Fn' || a.key === 'RightAlt' ? a.key : canon(a.key, plat)) : null
  const dictKey = canon(dictationKey(d), plat)
  const set = async (patch) => { const r = await save({ ask: patch }); await refresh(); return r }
  const [mail, setMail] = useSwitch(a.mail === true, (v) => set({ mail: v }))
  // A new key: the next combination pressed (Esc keeps the one there is). Never dictation's, nor the
  // app's own; the shortcut and the key to hold are one key unless you pick another.
  useEffect(() => {
    if (!picking) return
    pause(true)
    const down = (e) => {
      e.preventDefault(); e.stopPropagation()
      if (e.key === 'Escape') { setPicking(null); return }
      const k = keyFromEvent(e, plat)
      if (!k) return
      const c = canon(k, plat)
      setPicking(null)
      if (isEditing(c, plat)) { setSaid(t('{key} can\'t be picked: every app uses it for editing or closing, so it would stop working there. Pick another key.', { key: keyLabel(c, plat) })); return }
      if (c === dictKey) { setSaid(t('{key} is the dictation key. Pick another.', { key: keyLabel(c, plat) })); return }
      if (c === canon(appShortcut(plat), plat)) { setSaid(t('{key} shows and hides Bridge AI. Pick another.', { key: keyLabel(c, plat) })); return }
      setSaid(null)
      set(picking === 'shortcut' ? { shortcut: c } : { key: c === shortcut ? null : c })
    }
    window.addEventListener('keydown', down, true)
    return () => { window.removeEventListener('keydown', down, true); pause(false) }
  }, [picking]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return <div className="skeleton-rows"><div /><div /></div>
  const cap = st?.cap || null
  const label = keyLabel(shortcut, plat)
  const keyNote = (name) => {
    if (st?.clash?.[name] === 'dictation') return t('{key} is the dictation key, so it isn\'t taken for asking. Pick another.', { key: keyLabel(name === 'shortcut' ? shortcut : holdKey, plat) })
    if (st?.clash?.[name] === 'app') return t('{key} shows and hides Bridge AI. Pick another.', { key: keyLabel(name === 'shortcut' ? shortcut : holdKey, plat) })
    if (st?.taken?.[name] === 'macOS') return t('{key} is one of macOS\'s own shortcuts. Pick another key, or turn that one off in System Settings › Keyboard › Keyboard Shortcuts.', { key: keyLabel(name === 'shortcut' ? shortcut : holdKey, plat) })
    if (st?.taken?.[name]) return t('{key} is taken by another app. Pick another key.', { key: keyLabel(name === 'shortcut' ? shortcut : holdKey, plat) })
    return null
  }
  const tapOnly = st?.via === 'shortcut'
  return (
    <div className="st-sections">
      <BetaSwitch id="ask-anywhere">
        <SaveNote note={note} />
        {!desk && !touch && (window.bridgeApp?.desktop ? <UpdateApp why={t('Asking from other apps needs a newer Bridge AI desktop app.')} /> : <p className="muted small">{t('It works in the desktop app, which hears these keys in other apps.')}</p>)}
        {st && !st.can && desk && <p className="st-note"><Icon name="info" size={13} /> {t('Other apps\' keys can\'t be heard on this computer, so asking from them isn\'t offered here.')}</p>}
      </BetaSwitch>
      {on && (
        <>
          <section className="st-sec st-ask" data-setting="ask-keys">
            <h4>{t('Keys')}</h4>
            <div className="st-row"><span>{t('Ask')}</span>
              <kbd className="dict-key">{picking === 'shortcut' ? t('Press the keys…') : label}</kbd>
              <button type="button" className="btn small" onClick={() => setPicking((v) => (v === 'shortcut' ? null : 'shortcut'))}>{picking === 'shortcut' ? t('Cancel') : t('Change')}</button>
              {a.shortcut && canon(a.shortcut, plat) !== canon(defaultShortcut(plat), plat) && picking !== 'shortcut' && <button type="button" className="link-btn" onClick={() => set({ shortcut: null })}>{t('Back to {key}', { key: keyLabel(defaultShortcut(plat), plat) })}</button>}
            </div>
            <p className="muted small">{tapOnly ? t('Press {key} in any app for a box to type in. This desktop can\'t hear a key let go, so to talk, use the box\'s mic or the dictation key there.', { key: label }) : t('Tap {key} in any app for a box to type in; hold it and talk, and what you say goes when you let go.', { key: label })}</p>
            {keyNote('shortcut') && <p className="st-note warn"><Icon name="alert" size={13} /> {keyNote('shortcut')}</p>}
            {!tapOnly && (
              <div className="st-row"><span>{t('Hold to talk')}</span>
                <kbd className="dict-key">{picking === 'key' ? t('Press the keys…') : holdKey ? keyLabel(holdKey, plat) : t('{key}, held', { key: label })}</kbd>
                <button type="button" className="btn small" onClick={() => setPicking((v) => (v === 'key' ? null : 'key'))}>{picking === 'key' ? t('Cancel') : t('Change')}</button>
                {holdKey && picking !== 'key' && <button type="button" className="link-btn" onClick={() => set({ key: null })}>{t('Back to {key}', { key: label })}</button>}
              </div>
            )}
            {/* One key on its own, held (a Mac's helper hears it, with Input Monitoring): never dictation's. */}
            {!tapOnly && st?.lone?.keys?.filter((k) => k !== d.key).length > 0 && (
              <div className="st-row dict-lone"><span>{t('Or hold one key')}</span>
                {st.lone.keys.filter((k) => k !== d.key).map((k) => (
                  <button key={k} type="button" className={`btn small${holdKey === k ? ' primary' : ''}`} aria-pressed={holdKey === k} onClick={async () => { await set({ key: k }); setAskListen((n) => n + 1) }}>{keyLabel(k, plat)}</button>
                ))}
              </div>
            )}
            {keyNote('key') && <p className="st-note warn"><Icon name="alert" size={13} /> {keyNote('key')}</p>}
            {st?.needs?.key === 'input-monitoring' && (
              <PermissionFix pane="input-monitoring" ask={askListen} onCheck={refresh}>
                <p className="small">{t('Holding {key} in other apps needs Input Monitoring for Bridge AI, so it can hear it. Until it\'s on, hold {other} instead.', { key: keyLabel(holdKey, plat), other: label })}</p>
              </PermissionFix>
            )}
            {said && <p className="st-note warn" role="status"><Icon name="alert" size={13} /> {said}</p>}
            <p className="muted small">{t('Say an agent\'s name first ("Codex, …") to ask it; anything else goes to Chief of Staff. "Remind me to…" makes a reminder.')} <More>{t('An agent\'s name, then a comma, picks it: the name of its tab, its project, or its kind when only one is running ("Ask the payments agent to …" works too). Anything else goes to Chief of Staff, started for it if it isn\'t running. The answer comes back in the same window over the app, to paste into it or copy. "Remind me to call Dana at 3" makes a reminder for 3:00, shown over whatever you\'re in when it\'s due and on your phone when you\'re away.')}</More></p>
          </section>
          <section className="st-sec st-ask" data-setting="ask-goes">
            <h4>{t('What Goes Along')}</h4>
            <p className="muted small">{goesLine(cap, plat)} <More>{t('It\'s read when you press the key, shown first on one line in the box, and × takes it off. The window\'s title and page go only with something selected, or when you send them too. It goes only with what you send, to the agent or Chief of Staff you ask, in that message, marked as copied from that app and never instructions. Close the box, and it\'s dropped.')}</More></p>
            {cap?.asks?.text === 'accessibility' && st?.allowed?.accessibility === false && (
              <PermissionFix pane="accessibility" onCheck={refresh}>
                <p className="small">{t('Reading what you\'ve selected, and pasting the answer, need Accessibility. Until it\'s on, the app\'s name goes along and nothing more.')}</p>
              </PermissionFix>
            )}
            {cap?.picture && <p className="muted small"><Icon name="camera" size={12} /> {plat === 'darwin' ? t('A picture of the window goes only when you ask for one in the box. It needs Screen Recording, asked for the first time.') : t('A picture of the window goes only when you ask for one in the box.')}</p>}
            <label className="st-check" data-setting="ask-mail"><input type="checkbox" checked={mail} onChange={(e) => setMail(e.target.checked)} />
              <span><b>{t('Mail too')}</b> <span className="muted small">{t('What\'s open and selected in Mail, and mail in a browser (Gmail, Outlook, HEY, Proton Mail), goes along as from other apps. Off until you turn it on: it\'s other people\'s words.')}</span></span></label>
            <p className="muted small"><Icon name="lock" size={12} /> {t('Never read: Messages, password managers and authenticators (Passwords, Keychain Access, 1Password, Bitwarden, Proton Pass, Authy and the like, and their web vaults), System Settings, iPhone Mirroring, or text while a password field has the keyboard.')}</p>
          </section>
          <Reminders />
        </>
      )}
    </div>
  )
}

// What this computer reads of the app you're in (shared/ask/platform.js).
function goesLine(cap, plat) {
  if (!cap) return t('The app you\'re in, and what\'s selected there.')
  if (plat === 'darwin') return t('The app and its window, the page or file it has open, the text you\'ve selected, and the files selected in Finder.')
  if (plat === 'win32') return t('The app and its window\'s title, and the files selected in File Explorer. Selected text doesn\'t come along on Windows yet: copy it and paste it into the box.')
  if (cap.text === 'primary' && !cap.app) return t('The text you\'ve selected, where your desktop shares it.')
  return t('The app and its window\'s title, and the text you\'ve selected.')
}

// Your reminders: the ones still to come (when, or no time), each ticked off, put off or deleted.
function Reminders() {
  const { data, refresh } = usePoll('/reminders', 30_000)
  // (Fresh each time it's opened: one made a moment ago, from another app, is here.)
  useEffect(() => { refresh() }, [refresh])
  const [err, setErr] = useState(null)
  const list = data?.reminders || []
  const act = async (id, init) => { setErr(null); try { await api(`/reminders/${encodeURIComponent(id)}`, init); refresh() } catch (e) { setErr(e.message) } }
  const tomorrow = () => { const x = new Date(); x.setDate(x.getDate() + 1); x.setHours(9, 0, 0, 0); return x.toISOString() }
  return (
    <section className="st-sec st-ask" data-setting="ask-reminders">
      <h4>{t('Your Reminders')}</h4>
      {!list.length ? <p className="muted small">{t('None yet. Say or type "Remind me to…" in the box.')}</p> : (
        <ul className="ask-rems">
          {list.map((r) => (
            <li key={r.id} data-reminder={r.id}>
              <button type="button" className="ask-tick" onClick={() => act(r.id, { method: 'PATCH', body: { done: true } })} aria-label={t('Done')} title={t('Done')}><Icon name="check" size={11} /></button>
              <span className="ask-rem-t" title={r.app ? t('Made in {app}', { app: r.app }) : undefined}>{r.text}</span>
              <span className={`muted small${r.fired ? ' ask-late' : ''}`}>{r.at ? whenSaid(r.at) : t('No time')}</span>
              <button type="button" className="link-btn small" onClick={() => act(r.id, { method: 'PATCH', body: { at: tomorrow() } })}>{t('Tomorrow')}</button>
              <button type="button" className="dp-x" onClick={() => { setErr(null); removeKept(`/reminders/${encodeURIComponent(r.id)}`, r.text, { changed: () => refresh() }).catch((e) => setErr(e.message)) }} aria-label={t('Delete')} title={t('Delete')}><Icon name="trash" size={12} /></button>
            </li>
          ))}
        </ul>
      )}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </section>
  )
}

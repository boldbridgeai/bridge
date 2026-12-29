import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { UpdateApp, OpenSettings, useRecheck } from '../PermissionFix.jsx'
import { askPermissions } from '../../permissions.js'
import { keyLabel, keyFromEvent, keyUse, isEditing } from '../../../shared/dictation/keys.js'
import { pause, keysPlatform } from '../../dictation/controller.js'
import { t, tx } from '../../i18n/index.js'
import '../../dictation/dictation.css'

// A key of Bridge AI's, picked by pressing it: dictation's (Dictation.jsx) and the Talk key (Voice.jsx),
// the same here for both. Any combination, or one key on its own where the desktop app can hear it
// (Fn, the right ⌥), back to the usual one, off where there's no switch for it, and whether it works
// from other apps. What stands in the way is said beside it, with what to do: another of your keys, one
// macOS or most apps use, another app holding it, Input Monitoring, a listener that ended.
//
//   value, usual   the key set (null: off) and the one it is unless another is picked
//   status         how the desktop app hears it (desktop/keyhear.js), or null where none does
//   clash          another of your keys it is too, in words (null: none); not used from here then
//   background     whether it works from other apps; canOff: Turn Off beside it
//   words          { hold, tap, altgr }: what it does from other apps held, or tapped, and what a
//                  character typed with the right Alt does
//   feature        whose permissions (src/permissions.js) Input Monitoring is asked under
//   onChange({ key } | { background }), refresh(): its status again; retry(): the key tried again
// (macOS pressing 🌐 does something of its own unless it's set to Do Nothing: dictation.js readFnUsage.)
const FN_DOES = { input: tx('changes the input source'), emoji: tx('shows emoji'), dictation: tx('starts its own dictation') }

export default function KeyPicker({ value, usual, status, clash = null, background, canOff = false, words, feature, appKeys, onChange, refresh, retry }) {
  const [picking, setPicking] = useState(false)
  const [no, setNo] = useState(null) // the one just pressed, when it can't be picked
  const plat = keysPlatform()
  const app = window.bridgeApp
  const name = (k) => keyLabel(k, plat)
  const mode = status?.mode || null
  const heard = status?.active ? status.fallback || value : null
  const setUp = (now) => askPermissions(feature, { needs: ['microphone', 'input-monitoring'], ask: now ? 'input-monitoring' : null, then: retry })
  useEffect(() => setNo(null), [value])
  // A new key: the next combination pressed (Esc keeps the one there is). None of Bridge AI's own keys
  // is heard meanwhile (desktop/main.js restKeys), so one that's another of them can be pressed and said.
  useEffect(() => {
    if (!picking) return
    setNo(null)
    pause(true)
    app?.restKeys?.(true)
    const down = (e) => {
      e.preventDefault(); e.stopImmediatePropagation()
      if (e.key === 'Escape') { setPicking(false); return }
      const k = keyFromEvent(e, plat)
      if (!k) return
      setPicking(false)
      if (isEditing(k, plat)) setNo(k)
      else onChange({ key: k })
    }
    const stop = () => setPicking(false)
    window.addEventListener('keydown', down, true)
    window.addEventListener('blur', stop)
    return () => { window.removeEventListener('keydown', down, true); window.removeEventListener('blur', stop); pause(false); app?.restKeys?.(false) }
  }, [picking]) // eslint-disable-line react-hooks/exhaustive-deps
  // (Waiting for Input Monitoring, or being heard again: looked at now and then, so the note goes by itself.)
  useRecheck(refresh, 4000, status?.needs === 'input-monitoring' || !!status?.lost)
  // (One of macOS's that the app got all the same is turned off there: nothing to say.)
  const used = value && !clash && !status?.taken ? keyUse(value, plat) : null
  const use = used === 'system' && heard === value ? null : used
  const warn = (text, act) => <p className="st-note warn key-note"><Icon name="alert" size={13} /> <span>{text}{act && <> {act}</>}</span></p>
  const info = (text, act) => <p className="st-note key-note"><Icon name="info" size={13} /> <span>{text}{act && <> {act}</>}</span></p>
  const again = <button type="button" className="link-btn" onClick={() => retry?.()}>{t('Try again')}</button>
  return (
    <>
      <div className="st-row key-row"><span>{t('Key')}</span>
        <kbd className={`dict-key${value || picking ? '' : ' off'}`} aria-live="polite">{picking ? t('Press the keys…') : value ? name(value) : t('Off')}</kbd>
        <button type="button" className="btn small key-change" onClick={() => setPicking((v) => !v)}>{picking ? t('Cancel') : t('Change')}</button>
        {!picking && value !== usual && <button type="button" className="link-btn key-usual" onClick={() => onChange({ key: null })}>{t('Back to {key}', { key: name(usual) })}</button>}
        {!picking && canOff && value && <button type="button" className="link-btn key-off" onClick={() => onChange({ key: 'off' })}>{t('Turn off')}</button>}
      </div>
      {no && warn(t('{key} can\'t be picked: every app uses it for editing or closing, so it would stop working there. Pick another key.', { key: name(no) }))}
      {value && clash && warn(clash)}
      {status?.taken && value && warn(status.taken === 'macOS' ? t('{key} is one of macOS\'s own shortcuts. Pick another key, or turn that one off in System Settings › Keyboard › Keyboard Shortcuts.', { key: name(value) }) : t('{key} is taken by another app. Pick another key.', { key: name(value) }))}
      {use === 'system' && warn(plat === 'darwin' ? t('{key} is one of macOS\'s own shortcuts. Pick another key, or turn that one off in System Settings › Keyboard › Keyboard Shortcuts.', { key: name(value) }) : t('{key} is one of this system\'s own shortcuts. Pick another key.', { key: name(value) }))}
      {use === 'apps' && warn(t('Most apps use {key} themselves, so it would stop working there. Pick another key.', { key: name(value) }))}
      {status?.lost === 'stopped' && warn(t('{key} stopped being heard from other apps, and starting it again didn\'t work. It still works inside Bridge AI.', { key: name(value) }), again)}
      {status?.error && value && warn(t('{key} couldn\'t be set for other apps, so it works inside Bridge AI only. Try again, or pick another key.', { key: name(value) }), again)}
      {status?.fallback && !status.needs && info(t('This Mac didn\'t take {key} from other apps, so {other} works there instead.', { key: name(value), other: name(status.fallback) }))}
      {mode && value && (
        <label className="st-check key-background"><input type="checkbox" checked={background} onChange={(e) => onChange({ background: e.target.checked })} />
          <span><b>{t('Works while Bridge AI is in the background')}</b> <span className="muted small">{mode === 'hold' ? words.hold : words.tap}{status?.asks ? ` ${t('Your desktop asks once to allow the key.')}` : ''}</span></span></label>
      )}
      {/* One key on its own, from other apps (shared/dictation/platform.js loneKeys): Fn or the
          right ⌥ on a Mac (Input Monitoring, asked when picked), Right Alt on Windows and X11. */}
      {mode && background && value && status?.lone?.keys?.length > 0 && (
        <div className="st-row dict-lone"><span>{t('Or hold one key')}</span>
          {status.lone.keys.map((k) => (
            <button key={k} type="button" className={`btn small${value === k ? ' primary' : ''}`} aria-pressed={value === k} onClick={async () => { await onChange({ key: k }); if (status.lone.asks) setUp(true) }}>{name(k)}</button>
          ))}
        </div>
      )}
      {status?.needs === 'input-monitoring' && value && (
        <div className="perm-needs dict-listen-access" data-pane="input-monitoring">
          <p className="small">{t('Holding {key} in other apps needs Input Monitoring for Bridge AI, so it can hear it. Until it\'s on, {other} works there.', { key: name(value), other: name(status.fallback || usual) })}</p>
          <button type="button" className="btn small" onClick={() => setUp(false)}>{t('Set Up')}</button>
        </div>
      )}
      {value === 'Fn' && FN_DOES[status?.fnUsage] && info(t('macOS also {does} when 🌐 is pressed. In System Settings › Keyboard, set "Press 🌐 key to" to Do Nothing.', { does: t(FN_DOES[status.fnUsage]) }), <OpenSettings pane="keyboard" className="link-btn">{t('Open Keyboard settings')}</OpenSettings>)}
      {value === 'RightAlt' && plat !== 'darwin' && status?.lone && <p className="muted small">{words.altgr}</p>}
      {status?.loneFallback && value && info(t('{key} can\'t be heard from other apps on this computer, so {other} works there instead.', { key: name(status.loneFallback), other: name(usual) }))}
      {/* A setting from another computer that can't work on this one: said once here. */}
      {status && !mode && value && background && info(t('From other apps, the key can\'t be heard on this computer, so it works inside Bridge AI only.'))}
      {!app?.desktop && value && <p className="muted small">{t('In the desktop app, the key works from other apps too.')}</p>}
      {app?.desktop && !appKeys && <UpdateApp why={t('The key from other apps needs a newer Bridge AI desktop app.')} />}
    </>
  )
}

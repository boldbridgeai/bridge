// Bridge AI Screen's hand-over on a Mac (the desktop app's desktop/owngrants.js, main.js handoverNow),
// as Settings › Permissions' card (settings/Permissions.jsx) and Computer Use's setup
// (ComputerUseSetup.jsx) both show it: one source, one set of words and buttons, so the two never
// say different things.
//   useScreenHandover  what the app says now, and as it changes (null until it has said)
//   handoverOf         what that means: which are waiting (pending), on for Bridge AI instead,
//                      lost, keep turning off (taken), kept on Bridge AI as you chose (tied), asked
//                      of you (ask), Bridge AI Screen not answering (down), a choice not yet saved
//                      with Bridge AI Screen (behind), something stopping it (trouble), the step
//                      being allowed now (guide), and Bridge AI Screen's place
//   HandoverStates     what needs you, each with its button: not answering (Try Again); Keep It on
//                      Bridge AI? (Keep It on Bridge AI, which asks Touch ID or your password, or Try
//                      Again: desktop/main.js bridge:screen-tied, only someone at this computer);
//                      stopped; keeps turning off; may come back; kept on Bridge AI (Clear Bridge AI's
//                      Entry Again)
//   HelperPlace        Bridge AI Screen not in System Settings' list: the small window beside System
//                      Settings to drag it in from (desktop/main.js showTile, shown as System Settings
//                      opens), and its place as text, both only once the app has checked it's the one
//                      built with it (its signature); else why it isn't offered. Or + under the list
//                      and ⌘⇧G (Go to Folder) to its place, typed. No clipboard: nothing for another
//                      program to swap.
import { useEffect, useState } from 'react'
import { t } from '../i18n/index.js'
import { desktopApp } from '../permissions.js'

export const HANDED = { screen: 'Screen Recording', accessibility: 'Accessibility', listen: 'Input Monitoring' }
export const kindsIn = (v) => (Array.isArray(v) ? v.filter((k) => HANDED[k]) : [])
export const named = (ks) => ks.map((k) => t(HANDED[k])).join(', ')

// on: only where the app's own window can ask (this computer's, a Mac).
export function useScreenHandover(on = true) {
  const app = desktopApp()
  const [h, setH] = useState(null)
  useEffect(() => {
    if (!on || typeof app?.screenHandover !== 'function') return undefined
    let live = true
    Promise.resolve(app.screenHandover()).then((v) => { if (live && v && typeof v === 'object') setH(v) }, () => {})
    const off = app.onScreenHandover?.((v) => { if (live && v && typeof v === 'object') setH((x) => ({ ...(x || {}), ...v })) })
    return () => { live = false; if (typeof off === 'function') off() }
  }, [on]) // eslint-disable-line react-hooks/exhaustive-deps
  return h
}

export function handoverOf(h) {
  const pending = kindsIn(h?.pending)
  const instead = kindsIn(h?.instead).filter((k) => !pending.includes(k))
  const lost = kindsIn(h?.lost).filter((k) => !pending.includes(k) && !instead.includes(k))
  // (Something keeps taking it from Bridge AI Screen: said in place of instead or lost for those.)
  const taken = kindsIn(h?.taken).filter((k) => instead.includes(k) || lost.includes(k))
  const tied = kindsIn(h?.tied)
  const trouble = h?.trouble && typeof h.trouble.said === 'string' ? h.trouble : null
  return {
    pending, instead, lost, taken, tied, trouble,
    insteadOnly: instead.filter((k) => !taken.includes(k)),
    lostOnly: lost.filter((k) => !taken.includes(k)),
    managed: kindsIn(h?.managed),
    ask: kindsIn(h?.ask).filter((k) => !tied.includes(k)),
    down: !!h?.down,
    behind: !!h?.behind,
    place: typeof h?.helperPath === 'string' && h.helperPath ? h.helperPath : null,
    bad: !!h?.helperBad,
    guide: h?.guide && HANDED[h.guide.at] ? h.guide : null,
    asking: pending.length > 0 || instead.length > 0 || lost.length > 0,
  }
}

// Whether any of what HandoverStates says is there to say.
export const statesToSay = (v) => v.down || v.ask.length > 0 || !!v.trouble || v.taken.length > 0 || v.behind || v.tied.length > 0

// h: useScreenHandover's. compact: in Computer Use's box (smaller type, the same words).
export function HandoverStates({ h, compact = false }) {
  const app = desktopApp()
  const [retrying, setRetrying] = useState(false)
  const [choice, setChoice] = useState(null) // null, { busy } or { why }: Keep It on Bridge AI and the rest
  const v = handoverOf(h)
  if (!statesToSay(v)) return null
  const retry = () => { setRetrying(true); Promise.resolve(app?.screenRestart?.()).catch(() => {}).finally(() => setRetrying(false)) }
  // (One choice for all of them at once: one Touch ID or password for the whole of it.)
  const choose = (kinds, c) => { setChoice({ busy: true }); Promise.resolve(app?.screenTied?.(kinds, c)).catch(() => null).then((r) => setChoice(r?.ok ? null : { why: r?.why || t('That didn\'t go through. Try again in a moment.') })) }
  return (
    <div className={`perm-states${compact ? ' compact' : ''}`} data-down={v.down ? '1' : ''} data-ask={v.ask.join(',')} data-tied={v.tied.join(',')} data-behind={v.behind ? '1' : ''} data-taken={v.taken.join(',')} data-trouble={v.trouble ? v.trouble.why : ''}>
      {v.down && <div className="perm-state" data-state="down">
        <b>{t("Bridge AI Screen isn't answering")}</b>
        <p>{t("Meeting capture, dictation paste and Remote Screen need it. Until it answers, Bridge AI takes Screen Recording, Accessibility and Input Monitoring off itself too, so agents can't use them. Click Try Again; if it keeps happening, install Bridge AI again.")}</p>
        <div className="perm-handover-acts"><button type="button" className="btn small" disabled={retrying} onClick={retry}>{t('Try Again')}</button></div>
      </div>}
      {v.ask.length > 0 && <div className="perm-state perm-handover-ask" data-state="ask">
        <b>{t('Keep {what} on Bridge AI?', { what: named(v.ask) })}</b>
        <p>{t("Twice, as Bridge AI turned {what} off for itself, Bridge AI Screen lost it too. Either this Mac ties the two, or another program on this Mac reset Bridge AI Screen's at that same moment. Bridge AI can keep it on for itself, so meeting capture, dictation and Remote Screen keep working, but agents you run could use it too; you confirm with Touch ID or your password. Or it can try again.", { what: named(v.ask) })}</p>
        <div className="perm-handover-acts">
          <button type="button" className="btn small" disabled={!!choice?.busy} onClick={() => choose(v.ask, 'keep')}>{t('Keep It on Bridge AI (agents could use it)')}</button>
          <button type="button" className="btn small" disabled={!!choice?.busy} onClick={() => choose(v.ask, 'again')}>{t('Try Again')}</button>
        </div>
        {choice?.why && <p className="muted small" role="alert">{choice.why}</p>}
      </div>}
      {v.trouble && <div className="perm-state" data-state="trouble">
        <b>{v.trouble.n > 1 ? t('Bridge AI Screen keeps stopping') : t('Bridge AI Screen stopped')}</b>
        <p>{v.trouble.said} {t('Meeting capture, dictation paste and Remote Screen need it.')}</p>
        {!v.down && <div className="perm-handover-acts"><button type="button" className="btn small" disabled={retrying} onClick={retry}>{t('Try Again')}</button></div>}
      </div>}
      {v.taken.length > 0 && <div className="perm-state" data-state="taken">
        <b>{t('{what} keeps turning off for Bridge AI Screen', { what: named(v.taken) })}</b>
        <p>{t("Bridge AI Screen lost {what} more than once in the last hour. Check what's resetting permissions on this Mac, then turn Bridge AI Screen back on.", { what: named(v.taken) })}</p>
      </div>}
      {v.behind && <p className="muted small perm-handover-behind" data-state="behind">{t('What you cleared isn\'t saved with Bridge AI Screen yet, so it may come back. Bridge AI keeps trying.')}</p>}
      {v.tied.length > 0 && <div className="perm-state perm-handover-ask" data-state="tied">
        <b>{t('{what} stays on for Bridge AI, as you chose', { what: named(v.tied) })}</b>
        <p>{t('Agents you run could use it too. Clear Bridge AI\'s Entry Again to have Bridge AI take it off itself once Bridge AI Screen has it.')}</p>
        <div className="perm-handover-acts"><button type="button" className="btn small" disabled={!!choice?.busy} onClick={() => choose(v.tied, 'clear')}>{t('Clear Bridge AI\'s Entry Again')}</button></div>
        {choice?.why && !v.ask.length && <p className="muted small" role="alert">{choice.why}</p>}
      </div>}
    </div>
  )
}

// h: useScreenHandover's. Shown only where the caller is asking for one: the small window comes up
// beside System Settings as it opens (desktop/main.js askFor), and again with Open System Settings.
export function HelperPlace({ h }) {
  const v = handoverOf(h)
  if (v.bad) return <p className="muted small perm-handover-add" data-place="bad">{t("The Bridge AI Screen in this app isn't the one built with it (its signature doesn't match), so it isn't offered. Install Bridge AI again.")}</p>
  if (!v.place) return null
  return (
    <p className="muted small perm-handover-add" data-place="tile">
      {t('Bridge AI Screen not in the list? Drag it from the small window beside System Settings into the list. Or click + under the list, press ⌘⇧G and go to {place}.', { place: v.place })}
    </p>
  )
}

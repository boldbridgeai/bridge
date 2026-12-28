import { useEffect, useState } from 'react'
import LocationPicker from './LocationPicker.jsx'
import Appearance from '../Appearance.jsx'
import Permissions from './Permissions.jsx'
import { useSettings, useSwitch, SaveNote } from './General.jsx'
import { Advanced, Line, More } from './Advanced.jsx'
import { t, tx } from '../../i18n/index.js'
import { enterKeyOf, modEnter } from '../../enter.js'
import { BetaSwitch, useFeatureSwitch } from './Beta.jsx'
import { useKept, clearKept } from '../tools/toolsapi.js'
import { api, settingsChanged } from '../../api.js'
import { Failure } from '../ReportThis.jsx'
import { USES } from '../../../shared/homelayout.js'
import Icon from '../Icon.jsx'
import { ago } from '../Machines.jsx'
import { where } from './search.js'
import ModelSelect from '../picker/ModelSelect.jsx'
import { cuModelName, cuModelRows } from '../picker/cuModels.jsx'

// Settings › You: who you are and where (your name, your place, for the weather and the morning
// brief), the layout, what you use Bridge AI for and Home (home.on: on unless you turn it off; Bridge AI opens where you were
// either way, and at Home when there's nowhere to go back to), Bridge AI in the menu bar all day
// (the desktop app's, desktop/menubar.js; desktop.menuBar: on unless you turn it off), the Enter Key
// (what Enter does in a message box, src/enter.js, for every device that shows this computer, a phone
// with a keyboard too), and how Bridge AI looks (Appearance: color mode, theme, text size, language;
// under Advanced, density, the font, sharing a theme, the top bar). Under Advanced too: what Bridge AI
// is allowed on this computer (Permissions). Beside Home: Tools (on unless you turn it off; its tile's
// menu on Home has the same switch) and Widgets You Make, Home's beta. After the menu bar: On This
// Mac, Bridge AI beyond its own windows (OnThisMac below).
export default function You() {
  const { s, save, note, reload } = useSettings()
  const [name, setName] = useState('')
  useEffect(() => { if (s) setName(s.effective.name || '') }, [s])
  const [homeOn, setHome] = useSwitch(s?.effective?.home?.on !== false, (on) => save({ home: { on } }))
  if (!s) return <div className="skeleton-rows"><div /><div /><div /></div>
  const eff = s.effective
  const seg = (label, value, options, onPick) => (
    <div className="seg ap-seg" role="radiogroup" aria-label={t(label)}>
      {options.map(([v, l]) => <button key={l} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onPick(v)}>{t(l)}</button>)}
    </div>
  )
  return (
    <div className="st-sections st-you">
      <SaveNote note={note} />

      <section className="st-sec" data-setting="name">
        <Line label={t('Your name')} hint={t('What the Chief of Staff and the morning brief call you.')}>
          <input className="st-input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== (eff.name || '') && save({ name: name.trim() })}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} placeholder={t('First name')} aria-label={t('Your name')} maxLength={60} />
        </Line>
      </section>

      <section className="st-sec" data-setting="location">
        <Line label={t('Location')} hint={t('For the weather and the morning brief. Only the place you pick is saved.')} />
        <LocationPicker value={eff.location} onChange={(loc) => save({ location: loc })} />
      </section>

      <section className="st-sec" data-setting="layout">
        <Line label={t('Layout')} hint={t('Simple: your Chief of Staff and your agents. Everything: every panel.')}
          title={t('Simple keeps the screen to your chief of staff and your agents: the Today panel waits behind one button, and the Agents board shows up once you have agents. Everything shows every panel.')}>
          {seg('Layout', !!eff.simple, [[true, tx('Simple')], [false, tx('Everything')]], (on) => save({ simple: on }))}
        </Line>
      </section>

      <UseFor use={USES.includes(eff.use) ? eff.use : null} onDone={reload} />

      <section className="st-sec" data-setting="home">
        <label className="st-check"><input type="checkbox" checked={homeOn} onChange={(e) => setHome(e.target.checked)} />
          <span><b>{t('Home')}</b> <span className="muted small">{t("What needs you, and what's coming up, a click away in the sidebar and the phone's first tab.")} <More>{t("What needs you on every computer, answered right there, then what's ready to look at and what's coming up, with Everything a click away. Bridge AI opens where you were, and at Home when there's nowhere to go back to: a new install, or a phone's first open.")}</More></span></span></label>
      </section>

      <ToolsSwitch keep={eff.tools?.keepWork !== false} save={save} />
      <BetaSwitch id="home-widgets" disabled={!homeOn ? t('Turn on Home first: widgets are tiles on it.') : null} />

      <MenuBar on={eff.desktop?.menuBar !== false} save={(on) => save({ desktop: { menuBar: on } })} />
      <OnThisMac />
      <CuModel pick={eff.computerUse?.model || 'auto'} save={save} />

      <section className="st-sec" data-setting="enter-key">
        <Line label={t('Enter Key')} hint={t('Smart: Enter sends from the end, and makes a new line mid-message.')}
          title={t('In every message box: Smart sends with the caret at the end of what you wrote, and makes a new line where you went back to change something, so nothing goes half done. {keys} always sends, and Shift+Enter is always a new line. On a phone, with a keyboard connected to it.', { keys: modEnter() })}>
          <div className="seg ap-seg" role="radiogroup" aria-label={t('Enter Key')}>
            {[['smart', t('Smart')], ['always', t('Always Sends')], ['mod', t('{keys} Sends', { keys: modEnter() })]].map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={enterKeyOf(eff.enterKey) === v} className={enterKeyOf(eff.enterKey) === v ? 'on' : ''} onClick={() => save({ enterKey: v === 'smart' ? null : v })}>{l}</button>
            ))}
          </div>
        </Line>
      </section>

      <Appearance />
      <Advanced order={40}><Permissions /></Advanced>
    </div>
  )
}

// What you use Bridge AI for (server: USE_PATCH): Agents and meetings from the first run (3.31;
// setup's first question until then). Changing it turns on what it's for and off what it isn't, but
// for what you've turned on or off yourself; a simple Home starts from it too.
const USE_NAMES = { agents: tx('Agents'), meetings: tx('Meetings'), both: tx('Both'), everything: tx('Everything') }
const USE_WHAT = {
  agents: tx('Claude Code, Codex and other agents at work in your projects. Nothing offers to take notes when a call starts.'),
  meetings: tx('Notes and a transcript of your calls, made on this computer.'),
  both: tx('Agents at work in your projects, and notes of your calls.'),
  everything: tx('Both, with Tools, Bots and Scheduled Routines turned on too.'),
}
function UseFor({ use, onDone }) {
  const [now, setNow] = useState(use)
  const [err, setErr] = useState(null)
  useEffect(() => setNow(use), [use])
  const pick = async (v) => {
    const was = now
    setNow(v); setErr(null)
    try { await api('/setup/use', { method: 'POST', body: { use: v } }); settingsChanged(); onDone() } catch (e) { setNow(was); setErr(e) }
  }
  return (
    <section className="st-sec" data-setting="use">
      <Line label={t('What you use Bridge AI for')} hint={now ? t(USE_WHAT[now]) : t('Turns on what it\'s for, and off what it isn\'t.')}
        title={t('What you\'ve turned on or off yourself stays as it is. Everything else is one switch away.')}>
        <div className="seg ap-seg" role="radiogroup" aria-label={t('What you use Bridge AI for')}>
          {USES.map((v) => <button key={v} type="button" role="radio" aria-checked={now === v} className={now === v ? 'on' : ''} onClick={() => pick(v)}>{t(USE_NAMES[v])}</button>)}
        </div>
      </Line>
      {err && <p className="error-text small" role="alert"><Failure error={err} /></p>}
    </section>
  )
}

// Tools (server/tools/): PDFs, pictures and text, on this computer, a new file each time, nothing
// sent. On unless you turn it off, here or in its tile's menu on Home. With it, Keep Your Work
// (tools.keepWork: on unless you turn it off): the tools you used last keep their files, options and
// typed text for 7 days on this computer (server/tools/kept.js); off lets go of what was kept, and
// Clear does at once.
function ToolsSwitch({ keep, save }) {
  const { on, set, err, known } = useFeatureSwitch('tools', (v) => ({ tools: { on: v } }))
  const [keepOn, setKeep] = useSwitch(keep, (v) => save({ tools: { keepWork: v } }))
  const kept = useKept()
  const n = kept?.items?.length || 0
  const [cleared, setCleared] = useState(null)
  const clear = async () => { try { await clearKept(); setCleared(t('Cleared.')) } catch (e) { setCleared(e.message) } }
  return (
    <>
      <section className="st-sec" data-setting="tools">
        <label className="st-check"><input type="checkbox" checked={on} disabled={!known} onChange={(e) => set(e.target.checked)} />
          <span><b>{t('Tools')}</b> <span className="muted small">{t('PDFs, pictures and text, on this computer: a new file each time, nothing sent.')}</span></span></label>
        {err && <p className="error-text small" role="alert">{err}</p>}
      </section>
      {on && (
        <section className="st-sec st-tools-keep" data-setting="tools-keep">
          <label className="st-check"><input type="checkbox" checked={keepOn} onChange={(e) => { setCleared(null); setKeep(e.target.checked) }} />
            <span><b>{t('Keep Your Work')}</b> <span className="muted small">{t('The tools you used last keep their files, options and typed text for 7 days, on this computer only. Never a password.')}</span></span></label>
          {keepOn && (n > 0 || cleared) && (
            <p className="muted small st-tools-kept">
              {cleared || (n === 1 ? t('1 tool has work kept.') : t('{n} tools have work kept.', { n }))}
              {n > 0 && <button type="button" className="link-btn" onClick={clear}>{t('Clear')}</button>}
            </p>
          )}
        </section>
      )}
    </>
  )
}

// Bridge AI in the menu bar all day (desktop/menubar.js; the system tray on Windows and Linux): only
// in the desktop app, where one can show (on Linux, where the desktop has a tray), as the app says.
// Turned on or off, the app goes by it at once.
function MenuBar({ on, save }) {
  const [here, setHere] = useState(null)
  useEffect(() => { Promise.resolve(window.bridgeApp?.menuBar?.()).then((v) => setHere(v || null), () => setHere(null)) }, [])
  const [v, set] = useSwitch(on, async (x) => { const r = await save(x); if (r) window.bridgeApp?.menuBar?.({ look: true })?.catch?.(() => {}); return r })
  if (!here?.can) return null
  const mac = window.bridgeApp?.platform === 'darwin'
  return (
    <section className="st-sec" data-setting="menu-bar">
      <label className="st-check"><input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} />
        <span><b>{mac ? t('Menu Bar') : t('System Tray')}</b> <span className="muted small">{mac ? t('Your next meeting with Join and Take notes, what needs you, and Ask, from the menu bar all day.') : window.bridgeApp?.platform === 'win32' ? t('Your next meeting, what needs you, and Ask, from the system tray all day. Windows may keep it under ^ by the clock until you drag it out.') : t('Your next meeting, what needs you, and Ask, from the system tray all day.')} <More>{t("Bridge AI's sphere stays there while Bridge AI runs. Its menu has the meeting on now and the next one from your calendar (on a Mac), each with Join and Take notes; what needs you, each opening where it waits; Ask Chief of Staff; Start or Stop recording; and Open Bridge AI. On a Mac, a number beside it says how many need you. It goes by what Bridge AI already knows, and asks for nothing more while you're away. Off: it's gone, but for a meeting's time while it records there (on a Mac, as Settings › Meetings & Voice › The floating card says).")}</More></span></span></label>
    </section>
  )
}

// On This Mac (server/macapp.js, server/quickactions.js): Bridge AI beyond its own windows, each only
// once you turn it on (here, or on your phone, where it's this computer's setting), and taken back as
// you turn it off. Open PDFs in Bridge AI: Bridge AI as the app that opens every PDF you
// double-click, with the app before it back as you turn it off; whether it's on is macOS's own answer
// each time, so a change made in Finder's Get Info shows here too. Quick Actions in Finder: the tools
// in Finder's right-click menu, which ones, any taken out since (Add Them Again), and the last one
// used. The Tools Key (off, or one of a few that macOS and its own apps leave free) and the Menu Bar
// Only (no Dock icon, only while the menu bar has Bridge AI), which the app takes at once, with
// what came of them (a key another app holds, said). After the Computer Use Key, its App Limits. What can't be turned on here says why. A
// computer that isn't a Mac has one line saying they're a Mac's.
function OnThisMac() {
  const [st, setSt] = useState(null)
  useEffect(() => { api('/mac').then(setSt, () => setSt(null)) }, [])
  if (!st) return null
  if (!st.mac) {
    return (
      <section className="st-sec st-mac">
        <p className="muted small">{t("Opening your PDFs in Bridge AI, its tools in Finder's right-click menu, the Tools key and the menu bar only are for a Mac. Not on Windows or Linux yet.")}</p>
      </section>
    )
  }
  return (
    <>
      <OpenPdfs pdf={st.pdf} onSaid={setSt} />
      {st.quick && <QuickActions quick={st.quick} onSaid={setSt} />}
      {st.app && <ToolsKey app={st.app} onSaid={setSt} />}
      {st.app?.pilotKeys && <PilotKey app={st.app} onSaid={setSt} />}
      <AppLimits />
      {st.app && <MenuBarOnly app={st.app} onSaid={setSt} />}
    </>
  )
}

// What a switch here asks the server, and how it went: [busy, error, ask].
function useAsk(onSaid) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const ask = async (p, body) => {
    setBusy(true)
    setErr(null)
    try { onSaid(await api(p, { method: 'POST', body })) } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return [busy, err, ask]
}

function OpenPdfs({ pdf, onSaid }) {
  const [busy, err, ask] = useAsk(onSaid)
  const said = err || pdf.error
  return (
    <section className="st-sec st-mac" data-setting="open-pdfs">
      <p className="st-mac-head small"><b>{t('On This Mac')}</b></p>
      <label className="st-check"><input type="checkbox" checked={!!pdf.on} disabled={!pdf.can || busy} onChange={(e) => ask('/mac/pdf', { on: e.target.checked })} />
        <span><b>{t('Open PDFs in Bridge AI')}</b> <span className="muted small">{t('Double-click a PDF to read it here, find in it and sign it, with the PDF tools a click away.')} <More>{t("Bridge AI becomes the app that opens PDFs on this Mac, as if you'd picked it in Finder's Get Info. Turned off, the app that opened them before opens them again. Finder's Open With › Bridge AI, and a PDF dropped on Bridge AI in the Dock, open in Studio either way.")}</More></span></span></label>
      {!pdf.can && pdf.why && <p className="st-mac-line muted small">{pdf.why}</p>}
      {pdf.can && <p className="st-mac-line muted small">{pdf.on ? (pdf.was ? t('Bridge AI opens your PDFs. Turned off, {app} opens them again.', { app: pdf.was.name }) : t('Bridge AI opens your PDFs.')) : pdf.now ? t('{app} opens your PDFs now.', { app: pdf.now.name }) : t('No app opens your PDFs now.')}</p>}
      {said && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {said}</p>}
    </section>
  )
}

function QuickActions({ quick, onSaid }) {
  const [busy, err, ask] = useAsk(onSaid)
  const said = err || quick.error
  const names = quick.list.map((x) => t(x.name))
  const last = quick.last
  return (
    <section className="st-sec st-mac" data-setting="quick-actions">
      <label className="st-check"><input type="checkbox" checked={!!quick.on} disabled={busy || (!quick.on && !quick.tools)} onChange={(e) => ask('/mac/quick', { on: e.target.checked })} />
        <span><b>{t('Quick Actions in Finder')}</b> <span className="muted small">{t("Right-click files in Finder: Bridge AI's tools for them are under Quick Actions, what they make saved beside them.")} <More>{t("Each one shows for the files it takes, and runs on the files you picked, with a notification when it's done; one with … opens its form here first. Turned off, they're taken out of Finder. In Shortcuts, Run Shell Script with bridge-ai tool run and a tool's name runs it as a step, as in Terminal (Settings › Agents & Models › MCP Servers › Bridge AI as an MCP Server: Add the Command, and Tools They Can Run).")}</More></span></span></label>
      {!quick.tools && <p className="st-mac-line muted small">{t('Turn on Tools first, above: these are its tools.')}</p>}
      {quick.on && quick.list.length > 0 && <p className="st-mac-line muted small st-mac-names">{t('In Finder: {names}.', { names: names.join(', ') })}</p>}
      {quick.on && !quick.app && <p className="st-mac-line muted small">{t('Run from Bridge AI\'s code, they work while Bridge AI is running.')}</p>}
      {quick.on && quick.missing > 0 && (
        <p className="st-mac-line muted small">
          {quick.missing === 1 ? t("1 of them isn't in Finder any more.") : t("{n} of them aren't in Finder any more.", { n: quick.missing })}
          {' '}<button type="button" className="link-btn" disabled={busy} onClick={() => ask('/mac/quick', { on: true, again: true })}>{t('Add Them Again')}</button>
        </p>
      )}
      {quick.on && last && <p className="st-mac-line muted small" data-last="">{last.error ? t("Last: {name} couldn't start, {when}. {why}", { name: t(last.name), when: ago(last.at), why: last.error }) : last.form ? t('Last: {name}, its form opened here, {when}.', { name: t(last.name), when: ago(last.at) }) : last.files === 1 ? t('Last: {name} on 1 file, {when}.', { name: t(last.name), when: ago(last.at) }) : t('Last: {name} on {n} files, {when}.', { name: t(last.name), n: last.files, when: ago(last.at) })}</p>}
      {said && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {said}</p>}
    </section>
  )
}

// A key as macOS writes it: ⌃⌥T.
const KEY_MARKS = { Control: '⌃', Alt: '⌥', Shift: '⇧', Command: '⌘' }
// (Its modifiers in macOS's own order, ⌃⌥⇧⌘, whichever order the key names them in.)
const KEY_ORDER = ['Control', 'Alt', 'Shift', 'Command']
const keyLabel = (k) => { const p = String(k || '').split('+'); return [...p.slice(0, -1).sort((a, b) => KEY_ORDER.indexOf(a) - KEY_ORDER.indexOf(b)), p[p.length - 1]].map((x) => KEY_MARKS[x] || x).join('') }

function ToolsKey({ app, onSaid }) {
  const [busy, err, ask] = useAsk(onSaid)
  const said = app.said
  const clash = app.toolsKey && CLASH[app.toolsClash] ? app.toolsClash : null
  const held = !clash && said && said.toolsKey === app.toolsKey && app.toolsKey && said.toolsKeyOk === false
  return (
    <section className="st-sec st-mac" data-setting="tools-key">
      <Line label={t('Tools Key')} hint={t("Bridge AI's Tools from any app.")}>
        <div className="seg ap-seg" role="radiogroup" aria-label={t('Tools Key')}>
          {[null, ...app.keys].map((k) => (
            <button key={k || 'off'} type="button" role="radio" aria-checked={app.toolsKey === k} className={app.toolsKey === k ? 'on' : ''} disabled={busy} onClick={() => ask('/mac/keys', { toolsKey: k })}>{k ? keyLabel(k) : t('Off')}</button>
          ))}
        </div>
      </Line>
      {clash && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {t(CLASH[clash], { key: keyLabel(app.toolsKey) })}</p>}
      {app.toolsKey && !held && !clash && <p className="st-mac-line muted small">{said?.toolsKey === app.toolsKey && said.toolsKeyOk ? t('Press {key} in any app: Bridge AI comes forward at Tools.', { key: keyLabel(app.toolsKey) }) : t("Bridge AI's app takes {key} as it opens.", { key: keyLabel(app.toolsKey) })}</p>}
      {held && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {t('Another app has {key} already: pick another.', { key: keyLabel(app.toolsKey) })}</p>}
      {err && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {err}</p>}
    </section>
  )
}

// The Computer Use Key (desktop/macmode.js, ⌥⇧Space unless another is picked, or Off): from any app,
// held, you say the task and it starts as you let go; tapped, the Computer Use box. Held by another
// app, or the same as your dictation key or Ask From Any App's, said, to pick another.
const CLASH = { dictation: tx('Your dictation key is {key} too: pick another for one of them.'), ask: tx("Ask From Any App's key is {key} too: pick another for one of them.") }
function PilotKey({ app, onSaid }) {
  const [busy, err, ask] = useAsk(onSaid)
  const said = app.said
  const clash = app.pilotKey && CLASH[app.pilotClash] ? app.pilotClash : null
  const held = !clash && said && said.pilotKey === app.pilotKey && app.pilotKey && said.pilotKeyOk === false
  // (The first as it comes, which macOS or another app wouldn't give it here: the next one that works.)
  const moved = !clash && !held && said && said.pilotKey === app.pilotKey && said.pilotKeyUsed && said.pilotKeyUsed !== app.pilotKey ? said.pilotKeyUsed : null
  return (
    <section className="st-sec st-mac" data-setting="pilot-key">
      <Line label={t('Computer Use Key')} hint={t('Hold it in any app and say what to do on the screen; tap it for the Computer Use box.')}>
        <div className="seg ap-seg" role="radiogroup" aria-label={t('Computer Use Key')}>
          {[null, ...app.pilotKeys].map((k) => (
            <button key={k || 'off'} type="button" role="radio" aria-checked={app.pilotKey === k} className={app.pilotKey === k ? 'on' : ''} disabled={busy} onClick={() => ask('/mac/keys', { pilotKey: k })}>{k ? keyLabel(k) : t('Off')}</button>
          ))}
        </div>
      </Line>
      {moved && <p className="st-note st-mac-line" role="status" data-used={moved}><Icon name="info" size={13} /> {t('{key} couldn\'t be had on this Mac, so it\'s {used}: hold that one instead.', { key: keyLabel(app.pilotKey), used: keyLabel(moved) })}</p>}
      {app.pilotKey && !held && !clash && <p className="st-mac-line muted small">{app.stopKeyOk === false ? t('Like dictation: held, it listens until you let go, then starts. While it works, Esc twice stops it from any app (another app has ⌃⌥⌘.).') : t('Like dictation: held, it listens until you let go, then starts. While it works, Esc twice or ⌃⌥⌘. stops it from any app.')}</p>}
      {clash && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {t(CLASH[clash], { key: keyLabel(app.pilotKey) })}</p>}
      {held && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {t('Another app has {key} already: pick another.', { key: keyLabel(app.pilotKey) })}</p>}
      {err && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {err}</p>}
    </section>
  )
}

// Computer Use's model (computerUse.model, server/screenpilot.js): Automatic unless you pick another, a
// model of yours that can see pictures (an API key) or one of your agents signed in (Claude Code,
// Codex, ...: the task runs through it, server/cuagent.js), each as the box lists it. Automatic says
// what it takes now. With nothing to see your screen with, it says how to have something.
function CuModel({ pick, save }) {
  const [d, setD] = useState(null)
  useEffect(() => { api('/screen-pilot/models').then(setD, () => setD(null)) }, [])
  if (!d) return null
  const models = (d.models || []).filter((m) => m.id !== 'demo')
  const c = d.choice || {}
  const value = pick !== 'auto' && models.some((m) => m.id === pick) ? pick : 'auto'
  return (
    <section className="st-sec" data-setting="computer-use-model">
      <Line label={t('Model for Computer Use')} hint={t('What sees your screen and acts on it. Automatic: a model of yours that can see pictures, else your own agent, signed in.')}>
        <ModelSelect className="st-input" label={t('Model for Computer Use')} value={value} onChange={(id) => save({ computerUse: { model: id === 'auto' ? null : id } })}
          tops={[{ id: 'auto', name: t('Automatic'), now: c.auto ? cuModelName(c.auto) : null }]} rows={cuModelRows(models)} />
      </Line>
      {!c.auto && <p className="muted small">{t('Nothing can see your screen yet: sign in to {agent}, or add a model that can see pictures in {place}.', { agent: c.signIn?.label || 'Claude Code', place: where('providers') })}</p>}
    </section>
  )
}

// Computer Use's limits by app (server/applimits.js, shared/screenpilot.js): each app with one, by
// default or by you, from the apps installed here or that Computer Use came across, with its limit:
// Allowed, View Only (it looks and points, never clicks or types) or Never (nothing there at all), and
// its default (banks and password managers View Only, terminals Click Only, Finder and System Settings
// Asks First), with Add App for the rest. Loosening one (anything looser than its limit now) is only
// here, in Bridge AI's own window, while no agent uses the screen: those choices are greyed otherwise,
// saying why. On your phone or another computer, read only, saying they're changed at the computer.
const LEVEL = { allow: tx('Allowed|App Limits level'), warn: tx('Asks First'), click: tx('Click Only'), view: tx('View Only'), never: tx('Never') }
const RANKS = ['allow', 'warn', 'click', 'view', 'never']
const BY_DEFAULT = { view: tx('Passwords or money: it may look, not click or type.'), click: tx('A terminal: it clicks and scrolls only, as what\'s typed there runs.'), warn: tx('It can change files and settings: you see its first step there.') }
const PICKS = ['allow', 'view', 'never']
function AppLimits() {
  const [st, setSt] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const [adding, setAdding] = useState(null) // null, or { id, level }
  useEffect(() => { api('/screen-pilot/apps').then(setSt, (e) => setSt({ error: e.message })) }, [])
  if (!st || (!st.error && !st.mac)) return null
  const set = async (id, level, name = null) => {
    setBusy(id)
    setErr(null)
    try { const r = await api('/screen-pilot/apps', { method: 'POST', body: { app: id, level, ...(name ? { name } : {}) } }); setSt((x) => ({ ...x, apps: r.apps, more: r.more, opened: r.opened })); return true } catch (e) { setErr(e.message); return false } finally { setBusy(null) }
  }
  const rank = (l) => RANKS.indexOf(l)
  const change = !!st.can?.change
  const loosen = !!st.can?.loosen
  const apps = st.apps || []
  const again = async () => { setBusy('again'); setErr(null); try { const r = await api('/screen-pilot/apps/again', { method: 'POST', body: {} }); setSt((x) => ({ ...x, ...r })) } catch (e) { setErr(e.message) } finally { setBusy(null) } }
  const add = async () => { const a = (st.more || []).find((x) => x.id === adding?.id); if (a && await set(a.id, adding.level, a.name)) setAdding(null) }
  return (
    <section className="st-sec st-mac st-limits" data-setting="app-limits">
      <Line label={t('App Limits')} hint={t('What Computer Use may do in each app.')} />
      {st.error && <p className="st-mac-line muted small">{st.error}</p>}
      {st.lost && (
        <div className="st-note bad st-mac-line st-limits-lost" role="alert">
          <Icon name="alert" size={13} />
          <span>{change ? t('Your App Limits were taken away outside Bridge AI, so none is loosened, and Computer Use waits until you set them again here.') : t('Your App Limits were taken away outside Bridge AI. They\'re set again at {computer}, in Bridge AI\'s own window.', { computer: st.computer || t('that computer') })}</span>
          {change && <button type="button" className="btn small" disabled={!!busy} onClick={again}>{t('Set Them Again')}</button>}
        </div>
      )}
      {!st.error && (apps.length ? (
        <ul className="st-limit-list">
          {apps.map((a) => (
            <li key={a.id} className="st-limit" data-app={a.id} data-level={a.level}>
              <div className="st-limit-text">
                <b>{a.name}</b>
                <span className="muted small">{a.mine ? t('Set by you. By default: {level}.', { level: t(LEVEL[a.default]) }) : t(BY_DEFAULT[a.default] || LEVEL[a.default])}</span>
              </div>
              {change ? (
                <select className="st-input st-limit-pick" value={a.mine || 'default'} disabled={busy === a.id} aria-label={t('{app}: what Computer Use may do there', { app: a.name })}
                  onChange={(e) => set(a.id, e.target.value === 'default' ? null : e.target.value)}>
                  <option value="default" disabled={!loosen && rank(a.default) < rank(a.level)}>{t('{level} (Default)', { level: t(LEVEL[a.default]) })}</option>
                  {PICKS.filter((l) => l !== a.default).map((l) => <option key={l} value={l} disabled={!loosen && rank(l) < rank(a.level)}>{t(LEVEL[l])}</option>)}
                </select>
              ) : <span className="st-limit-level">{t(LEVEL[a.level])}</span>}
            </li>
          ))}
        </ul>
      ) : <p className="st-mac-line muted small">{t('No app here has a limit yet.')}</p>)}
      {!st.error && change && (st.more || []).length > 0 && (adding ? (
        <div className="st-limit-add">
          <select className="st-input" value={adding.id} onChange={(e) => setAdding({ ...adding, id: e.target.value })} aria-label={t('App')}>
            <option value="">{t('Pick an app…')}</option>
            {st.more.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          <select className="st-input st-limit-pick" value={adding.level} onChange={(e) => setAdding({ ...adding, level: e.target.value })} aria-label={t('What Computer Use may do there')}>
            <option value="view">{t('View Only')}</option>
            <option value="never">{t('Never')}</option>
          </select>
          <button type="button" className="btn small primary" disabled={!adding.id || !!busy} onClick={add}>{t('Add')}</button>
          <button type="button" className="btn small" onClick={() => setAdding(null)}>{t('Cancel')}</button>
        </div>
      ) : <div className="st-limit-acts"><button type="button" className="btn small" onClick={() => setAdding({ id: '', level: 'view' })}><Icon name="plus" size={12} /> {t('Add App')}</button></div>)}
      {!st.error && (change
        ? <p className="st-mac-line muted small">{loosen ? t('Loosening a limit works only here, in Bridge AI\'s own window. Tightening one works from anywhere.') : st.can?.why}</p>
        : <p className="st-mac-line muted small">{t('Changed at {computer}, in Bridge AI\'s own window.', { computer: st.computer || t('that computer') })}</p>)}
      {err && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {err}</p>}
    </section>
  )
}

function MenuBarOnly({ app, onSaid }) {
  const [busy, err, ask] = useAsk(onSaid)
  return (
    <section className="st-sec st-mac" data-setting="menu-bar-only">
      <label className="st-check"><input type="checkbox" checked={app.dockHidden && app.menuBar} disabled={busy || !app.menuBar} onChange={(e) => ask('/mac/dock', { hidden: e.target.checked })} />
        <span><b>{t('Menu Bar Only')}</b> <span className="muted small">{t('No Dock icon: Bridge AI is in the menu bar alone.')} <More>{t("Its windows open from the menu bar's Open Bridge AI, with the key that shows or hides Bridge AI, or by opening Bridge AI again. It isn't in ⌘Tab then. Turned off, the Dock icon is back.")}</More></span></span></label>
      {!app.menuBar && <p className="st-mac-line muted small">{t('Turn on Menu Bar first, above: without the Dock icon, the menu bar is the way back to Bridge AI.')}</p>}
      {app.dockHidden && app.menuBar && app.said && !app.said.dockHidden && <p className="st-mac-line muted small">{t("Bridge AI's app hides its Dock icon as it opens.")}</p>}
      {err && <p className="st-note bad st-mac-line" role="alert"><Icon name="alert" size={13} /> {err}</p>}
    </section>
  )
}

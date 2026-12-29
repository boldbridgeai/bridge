import { useEffect, useRef, useState } from 'react'
import Icon, { Gi } from './Icon.jsx'
import { useMedia } from './layout.jsx'
import Appearance from './Appearance.jsx'
import You from './settings/You.jsx'
import Agents from './settings/Agents.jsx'
import Providers, { WhichModel } from './settings/Providers.jsx'
import Mcp from './settings/Mcp.jsx'
import Bots from './settings/Bots.jsx'
import Phone from './settings/Phone.jsx'
import Notifications from './settings/Notifications.jsx'
import Sharing from './settings/Sharing.jsx'
import PassIt from './settings/PassIt.jsx'
import About from './settings/About.jsx'
import Account from './settings/Account.jsx'
import Meetings from './settings/Meetings.jsx'
import Mail from './settings/Mail.jsx'
import StudioSettings from './settings/Studio.jsx'
import Voice, { Spoken } from './settings/Voice.jsx'
import Dictation from './settings/Dictation.jsx'
import AskAnywhere from './settings/AskAnywhere.jsx'
import CloudKeys from './settings/CloudKeys.jsx'
import AiProviders from './settings/AiProviders.jsx'
import BackUp from './settings/BackUp.jsx'
import RecentlyDeleted from './trash/RecentlyDeleted.jsx'
import { RemoteAccess } from './remote/Settings.jsx'
import ErrorBoundary from './ErrorBoundary.jsx'
import { SettingsAt } from './settings/where.js'
import { AdvancedFrame, reveal } from './settings/Advanced.jsx'
import Find from './settings/Find.jsx'
import { SETTINGS } from './settings/search.js'
import { cloudOnly, usePoll } from '../api.js'
import { sayPlace } from '../backForward.js'
import { t, tx } from '../i18n/index.js'

// One Settings window, Slack style: sections down the left, one scrolling panel on the right. It
// opens on You, the first. The sections are by what you're doing, each in a few tabs where it has
// more than one part (their names and the way to each are shared/places.js, which messages that send
// you here read too): You; Agents & Models; Meetings & Voice; Mail & Calendar, where Bridge AI reads
// Apple Mail (mac); Bots; Devices & Access; Notifications; Account & Backup (Back Up & Move until
// Bold Bridge accounts exist, its Account tab theirs: accounts); About & Updates. A beta feature's
// section (beta) is always there, marked, with its switch at the top: nothing hides until it's on.
// (Your Features went with Home's tiles in 3.26: each feature's line is on its tile and its switch
// in the tile's menu, as it is in its own place here; a link to it opens Settings at its first.)
// On a phone it's a phone's settings: the list of sections, each opening full width under a bar
// with ‹ Settings (back to the list) and its name; tabs across the top, two rows of two where there
// are four. It's the phone's Settings tab (inline), or a sheet with the one close over the phone
// apps' Cloud agents. Each section shows what most people change first, one line each, the
// rest under Advanced at its end (settings/Advanced.jsx) and the longer words under More.
// A section with tabs has no line under its name there (it would say the tabs again); the phone's
// list of sections keeps it.
// Over the list, a search in everyday words (settings/Find.jsx): one picked opens at that setting,
// marked, with what was found still there, to try the next (on a phone, under ‹ Settings).
export const SECTIONS = [
  { id: 'you', label: tx('You'), icon: 'user', hint: tx('Your name and place, and how Bridge AI looks') },
  { id: 'agents-models', label: tx('Agents & Models'), icon: 'bot', hint: tx('Your agents, model providers, which model does what, and MCP servers'),
    tabs: [{ id: 'agents', label: tx('Agents') }, { id: 'providers', label: tx('Model Providers') }, { id: 'models', label: tx('Which Model Does What') }, { id: 'mcp', label: tx('MCP Servers') }] },
  { id: 'meetings-voice', label: tx('Meetings & Voice'), icon: 'meeting', hint: tx('Meetings, dictation, the speech models that listen and the voice that answers'),
    tabs: [{ id: 'meetings', label: tx('Meetings') }, { id: 'dictation', label: tx('Dictation') }, { id: 'ask', label: tx('Ask From Any App'), desktop: true }, { id: 'voice', label: tx('Speech Models') }, { id: 'spoken', label: tx('Spoken Answers') }] },
  { id: 'mail', label: tx('Mail & Calendar'), icon: 'mail', hint: tx('How You Write, and the hours AI Assist offers times in'), mac: true },
  { id: 'studio', label: tx('Studio'), icon: 'signature', hint: tx('Your signatures and initials, and Ask Before Signing') },
  { id: 'bots', label: tx('Bots'), icon: 'chat', hint: tx('Your bots in Slack, Discord and Teams: made and run in Bots, in the sidebar') },
  { id: 'devices', label: tx('Devices & Access'), icon: 'laptop', hint: tx('Your phone, your other computers, who may see this screen, Share Links, and passing things between them'),
    tabs: [{ id: 'phone', label: tx('Phone') }, { id: 'machines', label: tx('Computers') }, { id: 'remote', label: tx('Remote Access') }, { id: 'sharing', label: tx('Share Links') }, { id: 'passit', label: tx('Pass It') }] },
  { id: 'notifications', label: tx('Notifications'), icon: 'bell', hint: tx('What you\'re told about, on which devices, and with what sound') },
  { id: 'account-backup', label: tx('Account & Backup'), icon: 'archive', hint: tx('Your Bold Bridge account, your meetings and dictations to a folder, and your setup to a file or another computer'),
    tabs: [{ id: 'account', label: tx('Account'), accounts: true }, { id: 'backup', label: tx('Back Up & Move') }, { id: 'deleted', label: tx('Recently Deleted') }] },
  { id: 'about', label: tx('About & Updates'), icon: 'info', hint: tx('Version, updates, beta features, privacy, and reporting a problem') },
]
// Each section's app-icon colour, as Apple's System Settings has them: in the list, on the phone's
// list and beside its name.
const COLOR = { you: 'indigo', 'agents-models': 'blue', 'meetings-voice': 'red', mail: 'blue', studio: 'orange', bots: 'purple', devices: 'green', notifications: 'pink', 'account-backup': 'gray', about: 'gray', cloud: 'indigo' }
// Account & Backup before Bold Bridge accounts exist: Back Up & Move (and Recently Deleted), by that name.
const NO_ACCOUNTS = { 'account-backup': { label: tx('Back Up & Move'), hint: tx('Your meetings and dictations to a folder, and your setup to a file or straight to another computer') } }

// The phone's Cloud agents (cloudOnly): only what there is on the phone alone.
const PHONE = [
  { id: 'cloud', label: tx('Cloud Agents'), icon: 'cloud', hint: tx('Your keys for Cursor, GitHub Copilot, Jules and Claude') },
  { id: 'you', label: tx('You'), icon: 'user', hint: tx('Theme, text size, density') },
]

// What opened a section before it moved, and where that is now: General and Appearance are You,
// Voice & Meetings is Meetings & Voice, the Bots beta's own id is Bots (and its switch, Bots' own
// now), the config file is About & Updates' (under Advanced), and the Beta Features switches of the
// features out of beta (3.22.0, 3.23.1) are their own settings.
const ALIAS = {
  general: 'you', appearance: 'you', features: 'you', 'voice-meetings': 'meetings-voice', 'slack-bot': 'bots', config: 'config-file',
  'beta-home': 'home', 'beta-routines': 'scheduled-routines', 'beta-meeting-insights': 'meeting-insights', 'beta-dictation-cleanup': 'tidy',
  'beta-usage-everywhere': 'usage-everywhere', 'beta-assist-answers': 'assist-answers', 'beta-call-video': 'call-video', 'beta-remote-screen': 'remote-screen-on', 'beta-share-links': 'share-links-on', 'bots-beta': 'bots-on',
}

// section: where Settings opens. "all" is Settings itself: the list on a phone, You (the first) on a
// wider screen. A section's id opens it (on a phone with ‹ Settings back to the list), and so does
// one setting's (search.js: "accounts", "cloud", "permissions", "commands", "topbar" and the rest),
// which opens its section at it, with Advanced opened when it's in there (reveal). A tab's id opens
// its section at it (and is no setting's, though Dictation and Computers, "machines", are both), and
// a section with tabs opens at its first.
const holds = (s, id) => s.id === id || !!s.tabs?.some((x) => x.id === id)
const isPlace = (id) => SECTIONS.some((s) => holds(s, id))
const settingOf = (section) => {
  const id = ALIAS[section] || section
  return cloudOnly || isPlace(id) ? null : SETTINGS.find((x) => x.id === id) || null
}
const sectionFor = (section, sections) => {
  const id = ALIAS[section] || section
  const to = cloudOnly ? (section === 'all' ? null : ['you', 'appearance', 'general'].includes(section) ? 'you' : 'cloud') : settingOf(section)?.section || id
  const s = sections.find((x) => holds(x, to))
  return !s ? null : s.tabs && s.id === to ? s.tabs[0].id : to
}

// What shows here: Mail where it's read, a section's accounts tab (with its name for it) once
// Bold Bridge accounts exist, and the desktop app's own (Ask From Any App) where it can run (not in
// Docker). (A section left one tab shows no tabs.)
const shownOf = (conf) => SECTIONS.filter((s) => !s.mac || conf?.mail)
  .map((s) => (!s.tabs?.some((x) => x.accounts) || conf?.accounts ? s : { ...s, ...NO_ACCOUNTS[s.id], tabs: s.tabs.filter((x) => !x.accounts) }))
  .map((s) => (!s.tabs?.some((x) => x.desktop) || !conf?.docker ? s : { ...s, tabs: s.tabs.filter((x) => !x.desktop) }))
const tabsOf = (s) => (s?.tabs?.length > 1 ? s.tabs : null)

// inline: the body of a phone's Settings tab (App.jsx), rather than a sheet over the page: the
// phone's Settings with no close (it's a place, as the other tabs are). onAt(id, section): where it
// is, a section or its tab, and that section's id (null at the list), so it opens there again.
export default function Settings({ section = 'all', onClose, onOpenAgent, inline = false, onAt }) {
  const conf = usePoll(cloudOnly ? null : '/config', 10 * 60 * 1000).data
  const sections = cloudOnly ? PHONE : shownOf(conf)
  const phone = useMedia('(max-width: 760px)') || inline
  const to = sectionFor(section, sections)
  const [at, setAt] = useState(to || sections[0].id) // the section showing, or its tab
  const [list, setList] = useState(!to) // on a phone: the list of sections, rather than one of them
  const [q, setQ] = useState('') // what's looked for, and the one marked in what's found
  const [mark, setMark] = useState(null)
  const go = (id) => { setAt(id); setList(false) }
  const show = (id) => { const s = settingOf(id); return s ? reveal(ALIAS[id] || id, s.near) : Promise.resolve(false) }
  useEffect(() => { if (to) go(to) }, [to]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (to) show(section) }, [section]) // eslint-disable-line react-hooks/exhaustive-deps
  // A link to a section from inside Settings (Meetings' Model Providers, a tile's Settings), even
  // to the one it opened at.
  const shown = useRef(sections)
  shown.current = sections
  useEffect(() => {
    const on = (e) => {
      const s = sectionFor(e.detail?.section, shown.current)
      if (!s) return
      setQ('')
      go(s)
      show(e.detail.section)
    }
    window.addEventListener('bridge-open-settings', on)
    return () => window.removeEventListener('bridge-open-settings', on)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (inline) return undefined
    const onKey = (e) => { if (e.key === 'Escape' && !e.target.closest?.('textarea, input')) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, inline])
  const cur = sections.find((s) => holds(s, at)) || sections[0]
  const tabs = tabsOf(cur)
  const tab = tabs?.find((x) => x.id === at)
  // Which section, and which tab of it, for Back and Forward (src/backForward.js): each is a place.
  useEffect(() => { sayPlace('settings', at, `${t('Settings')} › ${t(cur?.label || '')}${tab ? ` › ${t(tab.label)}` : ''}`) }, [at, cur?.label, tab?.label])
  useEffect(() => () => sayPlace('settings', null), [])
  const showList = phone && list
  const onAtRef = useRef(onAt)
  onAtRef.current = onAt
  useEffect(() => { onAtRef.current?.(showList ? null : at, showList ? null : cur.id) }, [showList, at, cur.id])
  // A section picked from the list: one with tabs at its first, or where it is when it's showing already.
  const open = (s) => go(!s.tabs ? s.id : s === cur && !showList ? at : s.tabs[0].id)
  // From the list to a section and back, the focus goes along: to ‹ Settings, then to the row left.
  const sheet = useRef(null)
  const was = useRef(showList)
  useEffect(() => {
    if (was.current === showList) return
    was.current = showList
    sheet.current?.querySelector(showList ? (q.trim() ? '.st-hit.on' : `.st-list-row[data-id="${cur.id}"]`) : '.st-back')?.focus()
  }, [showList]) // eslint-disable-line react-hooks/exhaustive-deps
  const agent = (id) => { onOpenAgent?.(id); onClose() }
  // One found, opened: its section, at it. By Enter, the focus goes to it too, so Tab is its control.
  const pick = (x, { keys } = {}) => {
    // (Marked too when it's a tab's own name, Dictation: a link to that is to the tab.)
    go(sectionFor(x.section, sections))
    reveal(x.id, x.near).then((ok) => {
      const el = ok && keys && document.querySelector('.modal.settings .st-found')
      if (el) { el.tabIndex = -1; el.focus({ preventScroll: true }) }
    })
  }
  // (Not in the phone's Cloud agents: two sections, and none of a computer's settings.)
  const find = (list) => (cloudOnly ? list : <Find q={q} setQ={setQ} conf={conf} sections={sections} color={COLOR} mark={mark} setMark={setMark} onPick={pick} onEscape={inline ? undefined : onClose} phone={phone}>{list}</Find>)

  const body = (
    <SettingsAt.Provider value={at}>
    <ErrorBoundary key={at} name={t(cur.label)} resetKey={at}>
    <AdvancedFrame section={at}>
    {at === 'you' && (cloudOnly ? <Appearance /> : <You />)}
    {at === 'agents' && <Agents onOpenAgent={agent} />}
    {at === 'providers' && <Providers onOpenAgent={agent} />}
    {at === 'models' && <WhichModel />}
    {at === 'mcp' && <Mcp />}
    {at === 'meetings' && <Meetings onOpenAgent={agent} />}
    {at === 'dictation' && <Dictation />}
    {at === 'ask' && <AskAnywhere />}
    {at === 'voice' && <Voice />}
    {at === 'spoken' && <Spoken />}
    {at === 'mail' && <Mail />}
    {at === 'studio' && <StudioSettings />}
    {at === 'bots' && <Bots onClose={onClose} />}
    {(at === 'phone' || at === 'machines') && <Phone tab={at} focus={section === 'machines' ? 'machines' : null} />}
    {at === 'remote' && <RemoteAccess />}
    {at === 'sharing' && <Sharing />}
    {at === 'passit' && <PassIt />}
    {at === 'notifications' && <Notifications />}
    {at === 'account' && <Account />}
    {at === 'backup' && <BackUp />}
    {at === 'deleted' && <RecentlyDeleted />}
    {at === 'about' && <About />}
    {at === 'cloud' && <CloudKeys focus="cloud" bare />}
    {at === 'cloud' && cloudOnly && <AiProviders local />}
    </AdvancedFrame>
    </ErrorBoundary>
    </SettingsAt.Provider>
  )

  const strip = tabs && (
    <div className={`seg st-tabs${tabs.length > 3 ? ' four' : ''}`} role="tablist" aria-label={t(cur.label)}>
      {tabs.map((x) => <button key={x.id} type="button" role="tab" data-tab={x.id} aria-selected={at === x.id} className={at === x.id ? 'on' : ''} onClick={() => go(x.id)}>{t(x.label)}</button>)}
    </div>
  )
  const beta = (s) => s.beta && <span className="st-chip beta">{t('Beta')}</span>

  if (phone) {
    const sheetEl = (
      <div className={`modal settings phone${inline ? ' in-tab' : ''}`} role={inline ? undefined : 'dialog'} aria-label={inline ? undefined : t('Settings')} ref={sheet}>
        <header className="st-bar">
          {showList ? <span /> : <button type="button" className="st-back" onClick={() => setList(true)} aria-label={t('Back to Settings')}><Icon name="back" size={18} /><span>{t('Settings')}</span></button>}
          <h3>{showList ? t('Settings') : t(cur.label)}</h3>
          {inline ? <span /> : <button type="button" className="win-btn st-close" onClick={onClose} aria-label={t('Close settings')}><Icon name="x" size={18} /></button>}
        </header>
        {showList ? (
          <nav className="st-scroll st-list" aria-label={t('Settings sections')}>
            {find(
              <ul className="m-more-list">
                {sections.map((s) => (
                  <li key={s.id}>
                    <button type="button" className="m-more-row st-list-row" data-id={s.id} onClick={() => open(s)}>
                      <Gi icon={s.icon} color={COLOR[s.id]} size={16} className="gi-m" />
                      <span className="m-more-text"><b>{t(s.label)}{beta(s)}</b>{s.hint && <span>{t(s.hint)}</span>}</span>
                      <Icon name="chevron" size={13} className="muted" />
                    </button>
                  </li>
                ))}
              </ul>,
            )}
          </nav>
        ) : (
          <div className="st-scroll" key={at}>
            {cur.hint && !strip && <p className="muted small st-lede">{t(cur.hint)}</p>}
            {strip}
            {body}
          </div>
        )}
      </div>
    )
    return inline ? sheetEl : <div className="modal-backdrop settings-backdrop phone">{sheetEl}</div>
  }

  return (
    <div className="modal-backdrop settings-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal settings" data-area="settings" role="dialog" aria-label={t('Settings')}>
        <nav className="st-nav" aria-label={t('Settings sections')}>
          <div className="st-nav-title">{t('Settings')}</div>
          {find(sections.map((s) => (
            <button key={s.id} type="button" className={`st-nav-item ${cur === s ? 'on' : ''}`} aria-current={cur === s ? 'page' : undefined} onClick={() => open(s)}>
              <Gi icon={s.icon} color={COLOR[s.id]} size={12} className="gi-s" /><span>{t(s.label)}</span>{beta(s)}
            </button>
          )))}
        </nav>
        <section className="st-body">
          {/* Its icon, name and close on a row; its tabs under them, from the edge its page starts at. */}
          <header className="st-head">
            <Gi icon={cur.icon} color={COLOR[cur.id]} size={17} className="gi-m st-head-ico" />
            <div>
              <div className="st-title"><h3>{t(cur.label)}</h3>{beta(cur)}</div>
              {!strip && <p className="muted small">{t(cur.hint)}</p>}
            </div>
            <button type="button" className="win-btn" onClick={onClose} aria-label={t('Close settings')}><Icon name="x" size={14} /></button>
            {strip}
          </header>
          <div className="st-scroll">
            {body}
          </div>
        </section>
      </div>
    </div>
  )
}

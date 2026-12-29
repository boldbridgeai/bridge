import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import { PaneHeader, store, useShared } from './layout.jsx'
import { Brief, Quota, Weather } from './Trackers.jsx'
import { Routines, Ideas } from './Routines.jsx'
import { Agenda, useCalendarHere } from './Agenda.jsx'
import { Inbox } from './Inbox.jsx'
import { CalendarView } from '../lazy.jsx'
import { useMail } from './mail/parts.jsx'
import { MailView } from '../lazy.jsx'
import MarketsView from './MarketsView.jsx'
import ErrorBoundary from './ErrorBoundary.jsx'
import { openToday, takeToday } from './today.js'
import { usePoll } from '../api.js'
import { useFocus } from '../focusmode.js'
import { t, tx } from '../i18n/index.js'

// Today has four tabs: an overview of cards, a full calendar, mail triage, and markets & news.
// (Insights, a card here until 3.29, is a place of its own: the sidebar's, More's on a phone. Usage's
// history, a tab here until 3.30, is its Usage tab; what's left of your plans is the overview's Usage.)
export const TABS = [
  ['overview', 'today', tx('Today')],
  ['calendar', 'calendar', tx('Calendar')],
  ['mail', 'mail', tx('Mail')],
  ['markets', 'trend', tx('Markets')],
]

export { openToday }
// The tab it was on, or the overview for one that's gone (Usage, until 3.30).
export const todayTabOf = (id) => (TABS.some(([x]) => x === id) ? id : 'overview')

// Mail reads Apple Mail: where the computer shown can't (Windows, Linux, a server), there's no Mail
// tab or Inbox card at all, rather than a tab that says it can't work.
export const useMailHere = () => usePoll('/config', 10 * 60 * 1000).data?.mail !== false
// The same for the calendar (useCalendarHere). here: mail; cal: the calendar.
const shownTabs = (here, cal) => TABS.filter(([id]) => (here || id !== 'mail') && (cal || id !== 'calendar'))

export function showCard(id) {
  store.set(`cc-card-${id}`, true)
  openToday('overview')
  setTimeout(() => document.getElementById(`card-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 80)
}

export function TodayTabs({ tab, setTab, compact }) {
  const here = useMailHere()
  const cal = useCalendarHere()
  const mail = useMail()
  const focused = useFocus().on // Focus (src/focusmode.js): mail's count waits
  // Unread, a reminder that's come back, or mail you sent that nobody answered by when you said.
  const needs = mail.data?.available ? mail.data.messages.filter((m) => m.bucket === 'needs' && (!m.read || m.reminded)).length + (mail.data.nudges || []).filter((n) => n.due).length : 0
  return (
    <nav className={`today-tabs ${compact ? 'compact' : ''}`} role="tablist" aria-label={t('Today sections')}>
      {shownTabs(here, cal).map(([id, icon, label]) => (
        <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>
          <Icon name={icon} size={13} /> <span>{id === 'markets' && !compact ? t('Markets & News') : t(label)}</span>
          {id === 'mail' && needs > 0 && !focused && <span className="tab-badge">{needs}</span>}
        </button>
      ))}
    </nav>
  )
}

// The tab bodies, shared by the desktop panel and the phone's Today tab.
export function TodayBody({ wide, onOpenAgent, tab, setTab, stackClass = 'dock-scroll' }) {
  const [mailId, setMailId] = useState(null)
  const [focus, setFocus] = useState(null) // { date, event, at }: a day in the calendar, and an event on it to open
  const here = useMailHere()
  const cal = useCalendarHere()
  // Where openToday() sent it: at once while it's open, and as it opens for one said before then.
  useEffect(() => {
    const on = () => {
      const d = takeToday()
      if (!d) return
      if (d.tab) setTab(d.tab)
      if (d.mailId) setMailId(d.mailId)
      if (d.date) setFocus({ date: d.date, event: d.event || null, at: Date.now() })
    }
    on()
    window.addEventListener('cc-today', on)
    return () => window.removeEventListener('cc-today', on)
  }, [setTab])
  if (tab === 'calendar' && cal) return <CalendarView onOpenAgent={onOpenAgent} focus={focus} />
  if (tab === 'mail' && here) return <MailView onOpenAgent={onOpenAgent} openId={mailId} />
  if (tab === 'markets') return <MarketsView />
  return (
    <div className={`${stackClass} ${wide ? 'wide' : ''}`}>
      <Agenda onOpenAgent={onOpenAgent} />
      {here && <Inbox />}
      <Brief onOpenAgent={onOpenAgent} onShowCard={showCard} />
      <Routines onOpenAgent={onOpenAgent} />
      <Ideas />
      <Quota />
      <Weather />
    </div>
  )
}

// Each tab's part of Bridge AI, for usage stats' time in each (activeTime.js); the rest is Today.
const AREA = { mail: 'mail', calendar: 'calendar' }

// On a computer: beside the page, or full size (App.jsx), from its button in the top bar (Agenda.jsx
// TodayButton), which puts it away again, as its Close does.
export default function Dock({ maximized, onClose, onMaximize, onOpenAgent }) {
  const [at, setTab] = useShared('cc-today-tab', 'overview')
  const tab = todayTabOf(at)
  return (
    <aside id="today" className={`pane dock tab-${tab}`} data-area={AREA[tab] || 'today'} aria-label={t('Today')}>
      <PaneHeader icon="today" title={t('Today')} maximized={maximized} onMaximize={onMaximize} onClose={onClose}>
        {maximized && <TodayTabs tab={tab} setTab={setTab} />}
      </PaneHeader>
      {!maximized && <TodayTabs tab={tab} setTab={setTab} compact />}
      <div className="dock-body">
        <ErrorBoundary name="Today" resetKey={tab}><TodayBody wide={maximized} onOpenAgent={onOpenAgent} tab={tab} setTab={setTab} /></ErrorBoundary>
      </div>
    </aside>
  )
}

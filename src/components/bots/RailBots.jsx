import Icon, { NavIcon } from '../Icon.jsx'
import { usePersisted } from '../layout.jsx'
import { useBots, STATUS, needsCount, botsView, botView, firstTab, statusOf, healthOf, BOTS_VIEW, SESSION_VIEW } from './bots.js'
import { t } from '../../i18n/index.js'
import './bots-page.css'

// Bots in the sidebar, as Spaces and Meetings are there: its row (how many of its answers, changes
// and questions wait for you), + New bot (a chat that asks what it's for, BotChat.jsx), and your
// bots listed under it, folding as Meetings' list does (kept on this computer). Each bot's row opens
// its page and, when something's wrong, says so in a word or two, the reason on hover: waiting on
// you, disconnected, not connected yet, nothing to answer with, paused. With none yet, a row to make
// the first. Bots' own page (Connections, Bots, Sessions) is the row itself.
export function BotDot({ status, size = 8 }) {
  return <span className={`bt-dot bt-${status}`} style={{ '--d': `${size}px` }} role="img" aria-label={t(STATUS[status])} title={t(STATUS[status])} />
}

export default function RailBots({ selected, onOpen }) {
  const { on, list } = useBots()
  const [open, setOpen] = usePersisted('cc-rail-bots', true)
  if (!on) return null
  const needs = needsCount(list)
  const sel = String(selected || '')
  const home = sel.startsWith(BOTS_VIEW) || sel.startsWith(SESSION_VIEW)
  const bots = list || []
  return (
    <div className="rail-nav rail-bots" data-setting="rail-bots">
      <div className="rail-nav-row">
        <button type="button" className={`rail-nav-btn ${home ? 'on' : ''}`} onClick={() => onOpen(botsView(firstTab(list)))} title={t('Your bots, their connections and every conversation they\'re having')}>
          <NavIcon icon="bot" color="purple" /> {t('Bots')}
          {needs > 0 && <span className="mc-needs" aria-label={needs === 1 ? t('{n} needs you', { n: needs }) : t('{n} need you', { n: needs })}>{needs}</span>}
        </button>
        <button type="button" className="rail-nav-fold rail-bots-new" onClick={() => onOpen(botView('new'))} aria-label={t('New bot')} title={t('New bot: say what it\'s for')}><Icon name="plus" size={13} /></button>
        {bots.length > 0 && <button type="button" className="rail-nav-fold" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? t('Hide the bots list') : t('Show the bots list')} title={open ? t('Hide the list') : t('Show the list')}><Icon name="down" size={12} className={open ? '' : 'rot-up'} /></button>}
      </div>
      {open && bots.length > 0 && (
        <div className="rail-bot-list" aria-label={t('Your bots')}>
          {bots.map((b) => {
            const h = healthOf(b)
            const said = h ? t(h.text, h.vars) : null
            return (
              <button key={b.id} type="button" className={`rm-row rb-row${sel === botView(b.id) ? ' on' : ''}`} data-bot={b.id} data-health={h?.tone || 'ok'} onClick={() => onOpen(botView(b.id))}
                title={h?.why ? `${b.name}: ${said}. ${h.why}` : said ? `${b.name}: ${said}` : b.name}>
                <BotDot status={statusOf(b)} size={7} />
                <span className="rm-title">{b.name}</span>
                {said && <span className={`rb-why ${h.tone}`}>{said}</span>}
              </button>
            )
          })}
        </div>
      )}
      {list && !bots.length && (
        <button type="button" className="rm-row rb-row rb-first" onClick={() => onOpen(botView('new'))} data-setting="rail-bots-first">
          <Icon name="plus" size={11} /><span className="rm-title">{t('Make your first bot')}</span>
        </button>
      )}
    </div>
  )
}

// The closed sidebar: Bots as one button, with a dot when something waits for you; it opens Bots.
export function MiniBots({ selected, onOpen }) {
  const { on, list } = useBots()
  if (!on) return null
  const needs = needsCount(list) > 0
  const sel = String(selected || '')
  return (
    <button type="button" className={`mini-nav ${sel.startsWith(BOTS_VIEW) || sel.startsWith(SESSION_VIEW) || sel.startsWith('view:bot:') ? 'on' : ''}`} onClick={() => onOpen(botsView(firstTab(list)))} aria-label={needs ? t('Bots (one needs you)') : t('Bots')} title={t('Bots')}>
      <NavIcon icon="bot" color="purple" />{needs && <span className="mini-needs" />}
    </button>
  )
}

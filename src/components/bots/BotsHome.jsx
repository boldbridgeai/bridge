import Icon from '../Icon.jsx'
import { usePoll } from '../../api.js'
import { DeletedBot } from '../settings/Bots.jsx'
import { ConnectionsList } from './ConnectionCard.jsx'
import SessionList from './SessionList.jsx'
import { BotDot } from './RailBots.jsx'
import { accessSaid } from './access.js'
import { usePolled, stateOf } from './sessions.js'
import { useBots, statusOf, STATUS, needsCount, openBot, refreshBots, chiefIdOf, BOTS_TABS } from './bots.js'
import { t } from '../../i18n/index.js'
import './bots-page.css'
import './bots-home.css'

// Bots (view:bots:<tab>; the sidebar's Bots, the phone's Bots tab): three tabs.
//   Connections: the apps your bots are reached through, each a card (ConnectionCard.jsx).
//   Bots: the Chiefs first, then the specialists, each a card opening its page; New bot opens the
//     chat that asks what it's for (BotChat.jsx), as the sidebar's + does.
//   Sessions: every conversation they're having (SessionList.jsx).
// What waits for you is counted on the tabs. tab: which; onTab(tab) shows another (in this tab of
// the app). ('new', from before New bot was a chat, is Bots.)

export default function BotsHome({ tab = 'bots', phone = false, onTab }) {
  const { list, deleted, error } = useBots()
  const sessions = usePolled('/bots/sessions', 8000)
  const waiting = (sessions.data?.sessions || []).filter((s) => stateOf(s) === 'waiting').length
  const conns = usePoll('/connections', 10000).data?.connections || null
  const at = tab === 'new' ? 'bots' : BOTS_TABS.includes(tab) ? tab : 'bots'
  const needs = needsCount(list)
  const LABEL = { connections: t('Connections'), bots: t('Bots'), sessions: t('Sessions') }
  const ICON = { connections: 'link', bots: 'bot', sessions: 'chat' }
  const count = { connections: (conns || []).filter((c) => c.state === 'error' || (c.shared && !c.owner && c.state === 'connected')).length, bots: needs, sessions: waiting }
  return (
    <div className={`bh${phone ? ' phone' : ''}`} data-setting={phone ? 'phone-bots' : 'bots-home'} data-tab={at}>
      <header className="bh-head">
        <Icon name="bot" size={16} />
        <h2 className="bp-name">{t('Bots')}</h2>
        <span className="sb-grow" />
      </header>
      <div className="seg bh-tabs" role="tablist" aria-label={t('Bots')}>
        {BOTS_TABS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={at === k} className={at === k ? 'on' : ''} onClick={() => onTab(k)} data-tab={k}>
            <Icon name={ICON[k]} size={13} /><span>{LABEL[k]}</span>
            {count[k] > 0 && <span className="bt-count" aria-label={count[k] === 1 ? t('{n} needs you', { n: count[k] }) : t('{n} need you', { n: count[k] })}>{count[k]}</span>}
          </button>
        ))}
      </div>
      <div className="bh-body sb">
        {at === 'connections' && <ConnectionsList phone={phone} />}
        {at === 'bots' && <BotsTab list={list} deleted={deleted} error={error} conns={conns} />}
        {at === 'sessions' && <SessionList bots={list || []} phone={phone} />}
      </div>
    </div>
  )
}

// ---------- Bots ----------
function BotsTab({ list, deleted, error, conns }) {
  if (error && !list) return <p className="st-note bad" role="alert"><Icon name="alert" size={13} /> {error}</p>
  if (!list) return <div className="skeleton-rows"><div /><div /><div /></div>
  const live = list.filter((b) => !b.draft)
  const drafts = list.filter((b) => b.draft)
  // (The Chiefs first, each with the connections it's Chief of; then the specialists.)
  const chiefOf = (id) => (conns || []).filter((c) => chiefIdOf(c) === id)
  const chiefs = live.filter((b) => chiefOf(b.id).length)
  const rest = live.filter((b) => !chiefOf(b.id).length)
  const first = !live.length && !drafts.length
  return (
    <div className="bh-bots" data-setting="bots-list">
      {first
        ? (
          <section className="st-sec bh-first" data-setting="bots-first">
            <h4>{t('Make Your First Bot')}</h4>
            <p className="muted small">{t('A bot answers people in Slack, Discord or Microsoft Teams from a folder on this computer, as a Claude Code session that remembers each thread.')}</p>
            <p className="small">{t('Say what it\'s for in a sentence: AI Assist proposes the rest (its name, instructions, folders, model and who may ask) for you to look over, then connects it.')}</p>
            <div className="st-row"><button type="button" className="btn primary" onClick={() => openBot('new')} data-setting="bots-new"><Icon name="plus" size={13} /> {t('New bot')}</button></div>
          </section>
        )
        : (
          <div className="st-row bh-new-row">
            <button type="button" className="btn small primary" onClick={() => openBot('new')} data-setting="bots-new"><Icon name="plus" size={12} /> {t('New bot')}</button>
            <span className="muted small">{t('Say what it\'s for: AI Assist proposes the rest.')}</span>
          </div>
        )}
      {chiefs.length > 0 && (
        <section className="bh-group" data-group="chiefs">
          <h4 className="bh-group-head">{chiefs.length === 1 ? t('Chief') : t('Chiefs')}</h4>
          <div className="bh-cards">{chiefs.map((b) => <BotCard key={b.id} b={b} chief={chiefOf(b.id)} />)}</div>
        </section>
      )}
      {rest.length > 0 && (
        <section className="bh-group" data-group="specialists">
          {chiefs.length > 0 && <h4 className="bh-group-head">{t('Specialists')}</h4>}
          <div className="bh-cards">{rest.map((b) => <BotCard key={b.id} b={b} />)}</div>
        </section>
      )}
      {drafts.length > 0 && (
        <section className="bh-group" data-group="drafts">
          <h4 className="bh-group-head">{t('Drafts')}</h4>
          <div className="cn-bots">{drafts.map((b) => <button key={b.id} type="button" className="sb-chip" data-bot={b.id} onClick={() => openBot(b.id)}><BotDot status="draft" size={8} /><span className="sb-chip-name">{b.name}</span><span className="bt-tag">{t('Draft')}</span></button>)}</div>
        </section>
      )}
      {deleted.length > 0 && (
        <details className="sb-how bh-gone" data-group="deleted">
          <summary><Icon name="chevron" size={11} />{t('Deleted Bots ({n})', { n: deleted.length })}</summary>
          {deleted.map((d) => (
            <details key={d.id} className="sb-how bh-gone-one" data-bot={d.id}>
              <summary><Icon name="archive" size={11} />{d.name}</summary>
              <DeletedBot key={`${d.id}-${d.cleared || ''}`} d={d} reload={refreshBots} />
            </details>
          ))}
        </details>
      )}
    </div>
  )
}

// A bot as a card: what it's for, what it may do, how it stands, today, and what waits for you.
function BotCard({ b, chief = [] }) {
  const st = statusOf(b)
  return (
    <button type="button" className={`bo-card bo-${st}`} data-bot={b.id} onClick={() => openBot(b.id)}>
      <span className="bo-card-head">
        <BotDot status={st} size={8} />
        <b className="bo-name">{b.name}</b>
        <span className="muted small bo-status">{t(STATUS[st])}</span>
      </span>
      <span className={`small bo-for${b.description ? '' : ' muted'}`}>{b.description || t('No line on what it\'s for yet: the Chief has only its name to go by.')}</span>
      {b.cantAnswer && b.connected && <span className="small bo-cant" data-setting="bot-cant-answer"><Icon name="alert" size={11} /> <span>{t('Can\'t answer now: {why}', { why: b.cantAnswer })}</span></span>}
      {chief.length > 0 && <span className="small muted">{t('Chief of {names}', { names: chief.map((c) => (c.platform === 'teams' ? c.name : `@${c.name}`)).join(', ') })}</span>}
      {b.access && <span className="small bo-access"><Icon name="lock" size={11} /> <span>{accessSaid(b.access)}</span></span>}
      <span className="small bo-stats">
        <span className="muted">{b.today === 1 ? t('1 question today') : t('{n} questions today', { n: b.today || 0 })}</span>
        {b.waiting > 0 && <span className="bo-wait">{b.waiting === 1 ? t('{n} waits for you', { n: b.waiting }) : t('{n} wait for you', { n: b.waiting })}</span>}
        {b.proposed > 0 && <span className="muted">{t('{n} to keep', { n: b.proposed })}</span>}
      </span>
    </button>
  )
}

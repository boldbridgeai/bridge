// The find box at the top of the phone's Agents list (Board.jsx): agents by their names as you type,
// and Search everything, which hands what's typed over to Search (Palette.jsx: closed threads, what
// was said in them, and your other computers).
import Icon from './Icon.jsx'
import { ownTitle } from '../agentTitle.js'
import { t } from '../i18n/index.js'
import { parse, hasAll } from '../../shared/findwords.js'
import './found.css'

export function matchesAgent(a, q) {
  const text = [ownTitle(a), a.title, a.tab, a.workspace, a.worktree?.branch].filter(Boolean).join('\n')
  // (One letter is a start too, here: the list is short.)
  const { words } = parse(q)
  return hasAll(text, words.length ? words : [q.trim().normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase()])
}
export default function AgentFind({ value, onChange }) {
  return (
    <div className="agent-find">
      <Icon name="search" size={15} />
      <input type="search" enterKeyHint="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('Find an agent')} aria-label={t('Find an agent')} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
      {value && <button type="button" onClick={() => onChange('')} aria-label={t('Clear')}><Icon name="x" size={14} /></button>}
    </div>
  )
}
export function SearchEverything({ q, none, onSearch }) {
  return (
    <div className="agent-find-more">
      {none && <p className="muted small">{t('No open agent here is called “{q}”.', { q })}</p>}
      <button type="button" className="btn" onClick={() => onSearch(q)}><Icon name="search" size={14} /> {t('Search everything')}</button>
      <p className="muted small">{t('Closed threads, what was said in them, and your other computers.')}</p>
    </div>
  )
}

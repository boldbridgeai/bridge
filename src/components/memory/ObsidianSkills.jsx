import { useState } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll, viaRelay } from '../../api.js'
import { t } from '../../i18n/index.js'

// Let your agents use Obsidian (server/agentmemory.js, BR-305): once Bridge AI Sync has reported a
// vault, one click copies Obsidian's own agent skills (obsidianmd/obsidian-skills, from Bridge AI's
// copy pinned to a commit, never fetched) into Claude Code's and Codex's skills folders. What would be
// written, and where, is shown first; once they're there, Remove takes away what Bridge AI wrote (a
// skill of yours by the same name is left as it is). Nothing in a project changes. At this computer
// only (Settings › Bridge AI Sync for Obsidian, and a project's view).
const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+|^\/home\/[^/]+|^[A-Z]:\\Users\\[^\\]+/, '~')

export default function ObsidianSkills() {
  const { data, refresh } = usePoll(viaRelay ? null : '/memory/obsidian-skills', 120000)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  if (viaRelay || !data?.offered) return null
  const go = async (method) => { setBusy(true); setErr(null); try { await api('/memory/obsidian-skills', { method }); refresh() } catch (e) { setErr(e.message) } finally { setBusy(false) } }
  const where = data.where || []
  const ours = where.flatMap((w) => w.skills.filter((s) => s.state === 'installed').map((s) => ({ ...s, label: w.label })))
  const yours = where.flatMap((w) => w.skills.filter((s) => s.state === 'yours').map((s) => `${w.label}: ${s.name}`))
  return (
    <div className="st-sub" data-obsidian-skills={data.installed ? 'installed' : 'offered'}>
      <p><b>{t('Let your agents use Obsidian')}</b> <span className="muted small">{t("Obsidian's own skills for agents: how to write its notes, Bases and Canvas, and use its command line. Copied from Bridge AI, into your agents' skills folders. Nothing in your projects changes.")}</span></p>
      {data.problem && <p className="st-note warn"><Icon name="alert" size={13} /> {data.problem}</p>}
      {!data.problem && !data.installed && (
        <>
          <details className="muted small" data-skills-preview>
            <summary>{t('What it writes')}</summary>
            {where.map((w) => (
              <p key={w.dir}>{t('{agent}: {n} skills in {dir}', { agent: w.label, n: w.skills.filter((s) => s.state !== 'yours').length, dir: tilde(w.dir) })} <span>({w.skills.filter((s) => s.state !== 'yours').map((s) => s.name).join(', ')})</span></p>
            ))}
            {yours.length > 0 && <p>{t('Left as they are, as yours: {names}', { names: yours.join(', ') })}</p>}
            {data.bundle && <p>{t('From {repo}, as of {date}.', { repo: data.bundle.repo.replace(/^https:\/\/github\.com\//, ''), date: data.bundle.date })}</p>}
          </details>
          <button type="button" className="btn small" disabled={busy} onClick={() => go('POST')}><Icon name="book" size={12} /> {t('Let your agents use Obsidian')}</button>
        </>
      )}
      {data.installed && (
        <p className="muted small" data-skills-installed>
          {t('Your agents have Obsidian\'s skills: {where}.', { where: [...new Set(ours.map((s) => s.label))].join(', ') })}{' '}
          <button type="button" className="link-btn small" disabled={busy} onClick={() => go('DELETE')}>{t('Remove')}</button>
        </p>
      )}
      {err && <p className="error-text small" role="alert">{err}</p>}
    </div>
  )
}

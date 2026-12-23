import { useState } from 'react'
import Icon from '../Icon.jsx'
import { api, usePoll, viaRelay } from '../../api.js'
import { t } from '../../i18n/index.js'

// What your agents already keep for a project (server/agentmemory.js harness, BR-298): CLAUDE.md,
// AGENTS.md, GEMINI.md and Kiro's steering files in its folder, and Claude Code's own memory for it,
// read-only, folded under the project's notes (the project's view mounts it: <Harness pid={id} />).
// Each line has Keep in project memory, which makes it a note of yours, kept, citing that file and
// line. At this computer only: nothing shows on a phone, or for a project with no folder or none of
// these files.
const clip = (s, n) => { const a = Array.from(String(s || '').trim()); return a.length > n ? `${a.slice(0, n - 1).join('').trimEnd()}…` : a.join('') }
// (Markdown's own marks off a line, for a note's title: "- **Use pnpm**" is "Use pnpm".)
const plain = (s) => String(s || '').replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+|#{1,6}\s+|>\s*)/, '').replace(/[*_`]/g, '').trim()

export default function Harness({ pid }) {
  const { data, error } = usePoll(pid && !viaRelay ? `/memory/projects/${encodeURIComponent(pid)}/harness` : null, 120000)
  if (viaRelay || !pid || error || !data?.files?.length) return null
  return (
    <details className="mm-card mm-harness" data-harness={pid}>
      <summary className="mm-card-head">
        <Icon name="book" size={14} />
        <b>{t('What your agents keep here')}</b>
        <span className="muted small">{data.files.length}</span>
      </summary>
      <p className="muted small">{t('Instructions and notes your agents keep in this project\'s folder, as they are. Keep a line in project memory and every agent working here is given it.')}</p>
      {data.files.map((f) => <File key={f.path} pid={pid} f={f} />)}
    </details>
  )
}

function File({ pid, f }) {
  const [kept, setKept] = useState({})
  const [err, setErr] = useState(null)
  const keep = async (l) => {
    setErr(null)
    const line = plain(l.text)
    try {
      await api(`/memory/projects/${encodeURIComponent(pid)}/notes`, { method: 'POST', body: { type: 'fact', title: clip(line, 100), body: line, source: `file:${f.path}#L${l.n}` } })
      setKept((k) => ({ ...k, [l.n]: true }))
    } catch (e) { setErr(e.message) }
  }
  return (
    <details className="mm-harness-file" data-harness-file={f.name}>
      <summary><span className="mm-harness-name">{f.name}</span> <span className="muted small">{f.kind}</span></summary>
      {err && <p className="error-text small" role="alert">{err}</p>}
      <ol className="mm-harness-lines">
        {f.lines.filter((l) => plain(l.text)).map((l) => (
          <li key={l.n} value={l.n} data-line={l.n}>
            <span className="mm-harness-text">{l.text}</span>
            {kept[l.n]
              ? <span className="muted small" role="status">{t('Kept')}</span>
              : <button type="button" className="link-btn small" onClick={() => keep(l)} aria-label={t('Keep line {n} in project memory', { n: l.n })}>{t('Keep in project memory')}</button>}
          </li>
        ))}
      </ol>
      {f.cut && <p className="muted small">{t('Only its first 200 lines are shown here.')}</p>}
    </details>
  )
}

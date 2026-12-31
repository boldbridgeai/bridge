import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from '../Icon.jsx'
import { api, usePoll, refetch } from '../../api.js'
import { OpenInAppButton } from '../OpenInApp.jsx'
import { t } from '../../i18n/index.js'
import { did } from '../../undo.js'
import { SettleAll, askedToGo } from '../bots/SettleAll.jsx'
import { leftAsIs } from '../trash/kept.js'
import { TYPE, whoOf, ownerLine, flagWords, dayOf, SourceLink, NoteFields, Diff, useDone } from './notes.jsx'

// To Keep (BR-299, BR-301): everything proposed to memory and waiting for you, by project or helper
// role, then by where it came from ("Weekly sync, 14 Dec: 4"): a meeting's decisions and owners, an
// agent's or a helper's proposals, the nightly tidy's, your vault's edits, a bot's memory and the
// Chief's playbook changes. Each says what it is, where from and why, what looks wrong about it in
// words, and Keep, Edit (then Keep) or Drop; a group of two or more from one place has Keep all.
// What's kept is said with Undo (⌘Z too), and what the nightly tidy changed waits in Recently Deleted
// for 30 days. What a bot remembers that waits because someone asked to be forgotten has Keep All and
// Delete All (bots/SettleAll.jsx), in a group for whoever asked. On a phone each is a card across the
// screen with its project and source on top and large buttons. Kept, a note goes into the project's
// MEMORY.md at once; nothing counts until it's
// kept. keep: where this screen keeps from ('computer' | 'phone'), or null (a browser tab, which
// can only look: it says where to keep). A scope may say more for itself (may: the Chief's playbook and
// a bot's memory, on a server with no app, are kept from its own page), and how many wait beyond the
// ones listed (more). With two or more, Go Through Them shows them one at a time, whatever they're
// about: Keep, Drop or Not now, then the next.
const WHOLE = ['playbook', 'bot', 'about'] // (each of these looked at by itself: no Keep all)
// More changes to the Chief's playbook or ledger than anyone makes, whose maker can't be told (a program
// can leave a hundred files there): one card for them all, folded until you ask to see them.
const MANY = 10
const isMany = (s, items) => s.kind === 'playbook' && items.filter((x) => x.by !== 'chief').length > MANY
export default function ToKeep({ keep, scope: only = null, onShowAll, onOpenProject }) {
  const { data, error, refresh } = usePoll('/memory/review', 30_000)
  const [gone, setGone] = useState({}) // `${scope}/${id}` -> true, off the list while it catches up
  const [err, setErr] = useState(null)
  const [bar, setDone] = useDone()
  const [acted, setActed] = useState(false)
  const [oneAt, setOneAt] = useState(null) // going through them: which one is showing
  const [many, setMany] = useState(false) // the folded ones, shown
  const scopes = (data?.scopes || []).filter((s) => !only || s.scope === only)
  const live = (x, s) => !gone[`${s.scope}/${x.id}`]
  const left = scopes.reduce((n, s) => n + s.groups.reduce((m, g) => m + g.items.filter((x) => live(x, s)).length, 0), 0)
  const after = () => { refresh(); refetch('/memory'); refetch('/memory/projects'); refetch('/trash') }
  const act = async (fn) => { setErr(null); try { const r = await fn(); setActed(true); return r } catch (e) { setErr(e.message); return null } finally { after() } }
  // Kept (run), and said here with Undo, for ⌘Z too: they wait again, and a note one of them changed is as
  // it was. (A bot's memory and the playbook have no way back, and so no Undo.)
  const kept = (s, items, run, said) => act(async () => {
    const hide = (on) => setGone((was) => { const n = { ...was }; for (const x of items) { if (on) n[`${s.scope}/${x.id}`] = true; else delete n[`${s.scope}/${x.id}`] } return n })
    let r = await run()
    hide(true)
    const text = said(r)
    const undo = r?.undo ? did({
      text,
      undo: async () => {
        setDone(null)
        const got = await api('/memory/review/undo-group', { method: 'POST', body: { undo: r.undo } })
        hide(false)
        after()
        return [items.length === 1 ? t('"{title}" is waiting to be kept again.', { title: items[0].title || '' }) : t('{n} are waiting to be kept again.', { n: items.length - (got?.since?.length || 0) - (got?.there?.length || 0) }), ...leftAsIs(got || {})].join(' ')
      },
      redo: async () => { r = await run(); hide(true); after() },
    }, { quiet: true }) : null
    setDone({ text, undo, ms: 10_000 })
  })
  const keepOne = (s, x, edits = null) => kept(s, [x], () => api(`/memory/review/${encodeURIComponent(s.scope)}/${encodeURIComponent(x.id)}/keep`, { method: 'POST', body: edits ? { edits } : {} }), () => t('Kept: {title}', { title: x.title || '' }))
  const dropOne = (s, x) => act(async () => {
    const r = await api(`/memory/review/${encodeURIComponent(s.scope)}/${encodeURIComponent(x.id)}/drop`, { method: 'POST', body: {} })
    setGone((g) => ({ ...g, [`${s.scope}/${x.id}`]: true }))
    setDone({ text: r.kept ? t('Deleted: {title}. It\'s in Recently Deleted.', { title: x.title || '' }) : t('Dropped: {title}. It won\'t be proposed again.', { title: x.title || '' }) })
  })
  const keepAll = (s, g) => kept(s, g.items, () => api('/memory/review/keep-group', { method: 'POST', body: { scope: s.scope, source: g.source, ids: g.items.map((x) => x.id) } }), (r) => (r.problems?.length ? t('Kept {n}; {m} couldn\'t be: {why}', { n: r.kept, m: r.problems.length, why: r.problems[0] }) : t('Kept all {n}', { n: r.kept })))
  const phone = keep === 'phone'
  const shownOf = (s, items) => (!many && isMany(s, items) ? items.filter((x) => x.by === 'chief') : items)
  const canOf = (s) => keep || (s.may ? 'computer' : null)
  const flat = scopes.flatMap((s) => s.groups.flatMap((g) => shownOf(s, g.items.filter((x) => live(x, s))).map((x) => ({ x, s, g })))).filter((y) => canOf(y.s))
  const one = oneAt != null && flat.length ? flat[Math.min(oneAt, flat.length - 1)] : null
  const none = !!data && !flat.length
  useEffect(() => { if (none) setOneAt(null) }, [none])
  const step = (by) => setOneAt(Math.min(oneAt, flat.length - 1) + by)
  if (one) {
    const n = Math.min(oneAt, flat.length - 1)
    return (
      <section className={`mk-view mk-one${phone ? ' phone' : ''}`} aria-label={t('To Keep')}>
        <div className="mk-head">
          <h2>{t('To Keep')}<span className="mk-count num">{t('{n} of {m}', { n: n + 1, m: flat.length })}</span></h2>
          <button type="button" className="link-btn" onClick={() => setOneAt(null)}>{t('Show all')}</button>
        </div>
        {err && <p className="error-text small" role="alert">{err}</p>}
        {bar}
        <Proposal key={`${one.s.scope}/${one.x.id}`} x={one.x} s={one.s} g={one.g} keep={canOf(one.s)} onKeep={(e) => keepOne(one.s, one.x, e)} onDrop={() => dropOne(one.s, one.x)} />
        <div className="mk-step">
          <button type="button" className="btn small" disabled={n === 0} onClick={() => step(-1)}>{t('Previous')}</button>
          <button type="button" className="btn small" onClick={() => (n + 1 < flat.length ? step(1) : setOneAt(null))}>{t('Not now')}</button>
        </div>
      </section>
    )
  }
  return (
    <section className={`mk-view${phone ? ' phone' : ''}`} aria-label={t('To Keep')}>
      <div className="mk-head">
        <h2>{t('To Keep')}{left > 0 && <span className="mk-count num">{left}</span>}</h2>
        {only && <button type="button" className="link-btn" onClick={onShowAll}>{t('Show everything to keep')}</button>}
      </div>
      <p className="muted small mk-how">{t('What meetings, agents, helpers and the nightly tidy proposed to memory. Nothing counts until you keep it; kept notes go into the project\'s memory, which your agents read.')}</p>
      {!keep && data && scopes.some((s) => !s.may && s.groups.some((g) => g.items.some((x) => live(x, s)))) && <p className="mm-note muted small" role="status"><Icon name="lock" size={13} /> <span>{data.app === false ? t('Keep, edit and drop from a phone paired with this computer. Here you can look.') : t('Keep, edit and drop in Bridge AI\'s own window on this computer, or from your phone. Here you can look.')} <OpenInAppButton place="keep" /></span></p>}
      {err && <p className="error-text small" role="alert">{err}</p>}
      {bar}
      {flat.length >= 2 && <p className="mk-through"><button type="button" className="btn small" onClick={() => { setErr(null); setOneAt(0) }}><Icon name="check" size={12} /> {t('Go Through Them')}</button> <span className="muted small">{t('One at a time: Keep, Drop or Not now.')}</span></p>}
      {error && !data && <p className="mm-note muted small" role="alert"><Icon name="alert" size={13} /> {t('To Keep can\'t be shown right now ({error}).', { error })}</p>}
      {!data && !error && <div className="skeleton-rows"><div /><div /></div>}
      {data && left === 0 && (
        <p className="mk-empty muted" role="status"><Icon name="check" size={14} /> {acted ? t('All kept or dropped.') : t('Nothing to keep right now.')}</p>
      )}
      {scopes.map((s) => {
        const groups = s.groups.map((g) => ({ ...g, items: g.items.filter((x) => live(x, s)) })).filter((g) => g.items.length)
        if (!groups.length) return null
        const can = canOf(s)
        return (
          <div key={s.scope} className="mk-scope" data-scope={s.scope}>
            <h3 className="mk-scope-name">
              <Icon name={s.kind === 'role' ? 'users' : s.kind === 'bot' ? 'bot' : s.kind === 'playbook' ? 'book' : s.kind === 'about' ? 'user' : 'shapes'} size={13} />
              {s.kind === 'project' && onOpenProject ? <button type="button" className="link-btn" onClick={() => onOpenProject(s.scope.slice(2))}>{s.name}</button> : <span>{s.name}</span>}
            </h3>
            {s.overflow > 0 && <p className="muted small">{s.overflow === 1 ? t('One older proposal went: 200 were waiting here.') : t('{n} older proposals went: 200 were waiting here.', { n: s.overflow })}</p>}
            {s.more > 0 && <p className="muted small">{s.more === 1 ? t('One more waits after these.') : t('{n} more wait after these.', { n: s.more })}</p>}
            {groups.map((g) => (
              <div key={g.source} className="mk-group" data-group={g.source}>
                <div className="mk-group-head">
                  <span className="mk-group-name">{g.asked ? askedToGo(g.asked.names) : g.label}<span className="muted">: {g.items.length}</span></span>
                  {can && g.asked && g.items.length >= 2 && <SettleAll bot={{ id: s.scope.slice(2), name: s.name }} items={g.items} asked={g.asked.ids} names={g.asked.names} changed={() => { setActed(true); after() }} />}
                  {can && !WHOLE.includes(s.kind) && g.items.length >= 2 && <button type="button" className="btn small" onClick={() => keepAll(s, g)}><Icon name="check" size={12} /> {t('Keep all {n}', { n: g.items.length })}</button>}
                </div>
                {isMany(s, g.items) && (
                  <article className="mk-card" data-many>
                    <h4 className="mk-title">{t('{n} changes to Chief of Staff\'s playbook or ledger', { n: g.items.filter((x) => x.by !== 'chief').length })}</h4>
                    <p className="mk-why muted small">{t('Bridge AI can\'t tell who made them. That\'s more than anyone makes by hand, so a program may have. If one is yours, made in an editor, it\'s among them.')}</p>
                    <div className="mk-acts"><button type="button" className="btn small" aria-expanded={many} onClick={() => setMany((v) => !v)}>{many ? t('Hide them') : t('Show them')}</button></div>
                  </article>
                )}
                {shownOf(s, g.items).map((x) => <Proposal key={x.id} x={x} s={s} g={g} keep={can} onKeep={(e) => keepOne(s, x, e)} onDrop={() => dropOne(s, x)} />)}
              </div>
            ))}
          </div>
        )
      })}
    </section>
  )
}

// What a change to a kept note does (the tidy's, your vault's), in words.
function changeOf(x) {
  if (x.act === 'retire') return t('Retire it: past its date')
  if (x.act === 'done') return t('Mark it done')
  if (x.act === 'replace') return x.with ? t('Replaced by "{title}"', { title: x.with.title }) : t('Mark it replaced')
  if (x.act === 'edit') return t('Changed in your vault')
  if (x.replaces) return t('Meant to replace a note')
  return null
}

// One proposal: its project and source (on a phone), kind, title, what it says, the quote folded,
// who and why, what looks wrong in words; a change to a note with that note as it is and what would
// change; Keep, Edit and Drop.
function Proposal({ x, s, g, keep, onKeep, onDrop }) {
  const phone = keep === 'phone'
  const [editing, setEditing] = useState(false)
  const [quote, setQuote] = useState(false)
  const [busy, setBusy] = useState(false)
  const flags = flagWords(x.flags)
  const change = changeOf(x)
  const at = /@([\d:]+)$/.exec(x.source || '')?.[1]
  const run = async (fn) => { setBusy(true); try { await fn() } finally { setBusy(false) } }
  // (The Chief's playbook and About You as shared: a change to keep or drop as it is, shown line by line.)
  const playbook = s.kind === 'playbook' || s.kind === 'about'
  const title = x.title || x.text || ''
  return (
    <article className={`mk-card${flags.length ? ' flagged' : ''}`} data-id={x.id} data-type={x.type || ''} aria-label={title}>
      <p className="mk-where muted small">{s.name} · {g.label}{at ? `, ${at}` : ''}</p>
      <div className="mk-top">
        {x.type && TYPE[x.type] && <span className="mm-kind mk-type">{t(TYPE[x.type])}</span>}
        {change && <span className="mk-change small"><Icon name="edit" size={11} /> {change}</span>}
        {x.seen > 1 && <span className="muted small">{t('proposed {n} times', { n: x.seen })}</span>}
      </div>
      {editing && !phone && <NoteFields n={x} saveLabel={t('Keep')} busy={busy} kinds={!x.act && !playbook} dates={!x.act} onCancel={() => setEditing(false)} onSave={(e) => run(async () => { await onKeep(e); setEditing(false) })} />}
      {/* On a phone, Edit is a sheet from the bottom over the cards. */}
      {editing && phone && createPortal(
        <div className="mk-sheet-back" onMouseDown={(e) => { if (e.target === e.currentTarget) setEditing(false) }}>
          <div className="mk-sheet" role="dialog" aria-label={t('Edit, then keep')}>
            <header><b>{t('Edit, then keep')}</b><button type="button" className="ghost-btn" onClick={() => setEditing(false)} aria-label={t('Close')}><Icon name="x" size={16} /></button></header>
            <NoteFields n={x} saveLabel={t('Keep')} busy={busy} kinds={!x.act && !playbook} dates={!x.act} onCancel={() => setEditing(false)} onSave={(e) => run(async () => { await onKeep(e); setEditing(false) })} />
          </div>
        </div>, document.body)}
      {(!editing || phone) && <>
        <h4 className="mk-title">{title}</h4>
        {x.act === 'edit' && x.before ? <>
          {x.before.title !== x.title && <Diff before={x.before.title} after={x.title} label={t('The title, changed')} />}
          <Diff before={x.before.body} after={x.body} label={t('What it says, changed')} />
        </> : x.body && !playbook && <p className="mk-body">{x.body}</p>}
        {x.before && x.act !== 'edit' && (
          <div className="mk-before">
            <span className="muted small">{x.act ? t('The note as it is') : t('It would replace')}</span>
            <p><b>{x.before.title}</b>{x.before.body ? ` · ${x.before.body}` : ''}</p>
          </div>
        )}
        {playbook && x.diff && <pre className="mk-playbook" data-diff>{typeof x.diff === 'string' ? x.diff : x.diff.filter((d) => d.op !== ' ').map((d) => `${d.op} ${d.text}`).join('\n')}</pre>}
        {playbook && x.earlier?.length > 0 && <p className="mk-why muted small">{x.earlier.length === 1 ? t('An earlier save of it had: {line}', { line: x.earlier[0] }) : t('Earlier saves of it had: {lines}', { lines: x.earlier.join(' / ') })}</p>}
        {x.quote && (
          <div className="mk-quote">
            <button type="button" className="link-btn small" aria-expanded={quote} onClick={() => setQuote((v) => !v)}><Icon name="quote" size={11} /> {quote ? t('Hide what was said') : t('What was said')}</button>
            {quote && <blockquote>“{x.quote}”{x.quote_from ? <span className="muted"> ({x.quote_from})</span> : null}</blockquote>}
          </div>
        )}
        <p className="mk-who muted small">
          {(x.by === 'meeting' && /^meeting:/.test(x.source || '')) || (x.by === 'insights' && /^insights:/.test(x.source || '')) ? <SourceLink n={x} /> : <>
            <span>{t('From {who}', { who: whoOf(x) })}</span>
            {x.source && x.source !== 'you' && <> · <SourceLink n={x} /></>}
          </>}
          {x.created && <> · {dayOf(x.created)}</>}
          {(x.owner || x.due) && <> · {ownerLine(x)}</>}
        </p>
        {x.why && <p className="mk-why muted small">{x.why}</p>}
        {flags.map((f) => <p key={f} className="mk-flag small" role="note"><Icon name="alert" size={12} /> {f}</p>)}
        {keep && (
          <div className="mk-acts">
            {!x.big && <button type="button" className="btn small primary mk-keep" disabled={busy} onClick={() => run(() => onKeep(null))}><Icon name="check" size={12} /> {t('Keep')}</button>}
            {(!x.act || x.act === 'edit') && !playbook && <button type="button" className="btn small mk-edit" disabled={busy} onClick={() => setEditing(true)}><Icon name="edit" size={12} /> {t('Edit')}</button>}
            <button type="button" className="btn small mk-drop" disabled={busy} onClick={() => run(onDrop)}>{t('Drop')}</button>
          </div>
        )}
      </>}
    </article>
  )
}

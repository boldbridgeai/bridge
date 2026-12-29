import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, apiUrl } from '../../api.js'
import { undoable } from '../../undoable.js'
import Icon from '../Icon.jsx'
import { More, Needs } from './Advanced.jsx'
import { wordsChanged } from '../../dictation/controller.js'
import { snippetsOf, phraseKey, SAY_MAX, TEXT_MAX } from '../../../shared/dictation/snippets.js'
import { DEFAULT_APPS, STYLES, mine, defaultFor } from '../../../shared/dictation/styles.js'
import { t, tx } from '../../i18n/index.js'

// Settings › Meetings & Voice › Dictation: Words and Snippets, and A Style for Each App. Both on a
// phone too (Settings there is the computer's), and both kept in what Back Up & Move carries.
//
// Words and Snippets: one list of what you say and what's written for it. A word Bridge AI gets
// wrong (heard as "pria", written Priya) is meeting memory's, the same list "Fix a word" and the
// dictation window's Remember it add to (server/dictation.js fixes), so it's put right in meetings
// too and listened for; added, changed and taken out here through memory's routes. A snippet ("my
// address" typed as your address) is dictation's own (dictation.snippets, shared/dictation/snippets.js):
// said on its own or among other words, never inside another word, with or without a model, and
// never given to one. Neither needs a model, and neither leaves this computer.
//
// A Style for Each App (shared/dictation/styles.js): the apps with a style, by style (Formal, Casual,
// Exact), each changed by picking it; the defaults, yours over them, and Add an app from the apps
// you've dictated into lately (Dictation History). Only where this computer can tell which app
// you're dictating into (a Mac: /dictation/apps can), greyed with Turn On while dictation from other
// apps is off. Off (dictation.styles false): as before, every app the same.

const shown = (s, n = 90) => { const one = String(s || '').replace(/\s+/g, ' ').trim(); return one.length > n ? `${one.slice(0, n - 1)}…` : one }

export function WordsAndSnippets({ d, set }) {
  const snippets = useMemo(() => snippetsOf(d.snippets), [d.snippets])
  const [words, setWords] = useState(null) // meeting memory's misheard names: [{ id, term, heard, you, only }]
  const [form, setForm] = useState(null) // { kind: 'word' | 'snippet', at (editing: its key), say, text }
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [all, setAll] = useState(false)
  const load = useCallback(() => api('/dictation/fixes').then((r) => setWords(r.words || []), () => setWords([])), [])
  useEffect(() => { load() }, [load])
  const saveSnippets = (list) => set({ snippets: list.map(({ say, text }) => ({ say, text })) })
  const rows = [
    ...snippets.map((x) => ({ kind: 'snippet', key: `s:${x.k}`, say: x.say, write: x.text, x })),
    ...(words || []).map((w) => ({ kind: 'word', key: `w:${w.id}`, say: w.heard.join(', '), write: w.term, w })),
  ]
  const LIMIT = 8
  const visible = all ? rows : rows.slice(0, LIMIT)
  const open = (f) => { setErr(null); setForm(f) }
  const edit = (r) => open(r.kind === 'snippet' ? { kind: 'snippet', at: r.key, say: r.x.say, text: r.x.text } : { kind: 'word', at: r.key, id: r.w.id, say: r.w.heard.join(', '), text: r.w.term })
  const remove = async (r) => {
    setErr(null)
    try {
      if (r.kind === 'snippet') await saveSnippets(snippets.filter((x) => x.k !== r.x.k))
      // A name added only to put it right goes; one Memory knows more about stays, without how it's misheard.
      else {
        const at = `/meetings/memory/${encodeURIComponent(r.w.id)}`, changed = async () => { wordsChanged(); await load() }
        if (r.w.only) await undoable(() => api(at, { method: 'DELETE' }), { text: t('Removed {name}.', { name: r.w.term }), back: t('{title} is back.', { title: r.w.term }), changed })
        else { await api(at, { method: 'PATCH', body: { heard: [] } }); await changed() }
      }
      if (form?.at === r.key) setForm(null)
    } catch (e) { setErr(e.message) }
  }
  const submit = async (e) => {
    e.preventDefault()
    setErr(null)
    const say = form.say.replace(/\s+/g, ' ').trim()
    const text = form.kind === 'snippet' ? form.text : form.text.replace(/\s+/g, ' ').trim()
    if (form.kind === 'snippet') {
      if (phraseKey(say).length < 2) return setErr(t('Say a phrase of a word or more, to type this when you say it.'))
      if (!text.trim()) return setErr(t('Type what it should write.'))
      const k = phraseKey(say)
      if (snippets.some((x) => x.k === k && `s:${x.k}` !== form.at)) return setErr(t('There\'s a snippet for "{say}" already.', { say }))
      const next = form.at ? snippets.map((x) => (`s:${x.k}` === form.at ? { say, text } : x)) : [...snippets, { say, text }]
      setBusy(true)
      try { await saveSnippets(next); setForm(null) } catch (x) { setErr(x.message) } finally { setBusy(false) }
      return
    }
    const heard = say.split(/\s*,\s*/).map((h) => h.trim()).filter(Boolean)
    if (!heard.length) return setErr(t('Say how it\'s heard, as it\'s written wrong.'))
    if (text.length < 2) return setErr(t('Type how it\'s written.'))
    setBusy(true)
    try {
      if (form.id) await api(`/meetings/memory/${encodeURIComponent(form.id)}`, { method: 'PATCH', body: { term: text, heard } })
      else await api('/meetings/memory', { method: 'POST', body: { term: text, heard } })
      wordsChanged()
      await load()
      setForm(null)
    } catch (x) { setErr(x.message) } finally { setBusy(false) }
  }
  const editing = (r) => form?.at === r.key
  const formEl = form && (
    <form className="dw-form" onSubmit={submit} data-form={form.kind}>
      <label className="dw-field"><span>{form.kind === 'snippet' ? t('When I say') : t('Heard as')}</span>
        <input className="st-input" value={form.say} maxLength={form.kind === 'snippet' ? SAY_MAX : 200} autoFocus onChange={(e) => setForm({ ...form, say: e.target.value })}
          placeholder={form.kind === 'snippet' ? t('my address') : t('pria, preeya')} aria-label={form.kind === 'snippet' ? t('When I say') : t('Heard as')} /></label>
      <label className="dw-field"><span>{form.kind === 'snippet' ? t('Type') : t('Written as')}</span>
        {form.kind === 'snippet'
          ? <textarea className="st-input" rows={3} value={form.text} maxLength={TEXT_MAX} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder={t('221B Baker Street, London NW1 6XE')} aria-label={t('Type')} />
          : <input className="st-input" value={form.text} maxLength={60} onChange={(e) => setForm({ ...form, text: e.target.value })} placeholder={t('Priya')} aria-label={t('Written as')} />}
      </label>
      {form.kind === 'word' && <p className="muted small">{t('Several ways it\'s heard, with commas between. Put right in meetings too.')}</p>}
      <div className="st-row">
        <button type="submit" className="btn small primary" disabled={busy}>{busy ? t('Saving…') : form.at ? t('Save') : form.kind === 'snippet' ? t('Add the snippet') : t('Add the word')}</button>
        <button type="button" className="btn small" onClick={() => { setForm(null); setErr(null) }}>{t('Cancel')}</button>
      </div>
    </form>
  )
  return (
    <section className="st-sec st-dict-words" data-setting="dictation-words">
      <h4>{t('Words and Snippets')}</h4>
      <p className="muted small">{t('Names Bridge AI gets wrong, written your way, and snippets: say "my address" and what you saved is typed.')} <More>{t('A word is put right wherever it\'s heard, in dictation and in meetings, and listened for. A snippet is typed when you say its phrase, on its own or among other words, never inside another word. Neither needs a model, and neither leaves this computer: a snippet\'s text is never given to the model that tidies what you say.')}</More></p>
      {rows.length > 0 && (
        <ul className="dw-list">
          {visible.map((r) => (editing(r) ? <li key={r.key} className="dw-row is-editing">{formEl}</li> : (
            <li key={r.key} className="dw-row" data-kind={r.kind} data-say={r.say}>
              <span className={`dw-tag ${r.kind === 'snippet' ? 'is-snippet' : ''}`}>{r.kind === 'snippet' ? t('Snippet') : t('Word')}</span>
              <span className="dw-pair">
                <span className="dw-say" title={r.say}>{r.kind === 'snippet' ? `“${r.say}”` : r.say}</span>
                <span className="dw-arrow" aria-hidden="true">→</span>
                <span className="dw-write" title={r.write}>{shown(r.write)}</span>
              </span>
              <span className="dw-acts">
                <button type="button" className="dw-edit ghost-btn" onClick={() => edit(r)} aria-label={t('Edit {what}', { what: r.say })}><Icon name="edit" size={12} /></button>
                <button type="button" className="dw-remove ghost-btn" onClick={() => remove(r)} aria-label={t('Remove {what}', { what: r.say })}><Icon name="x" size={12} /></button>
              </span>
            </li>
          )))}
        </ul>
      )}
      {words && !rows.length && !form && <p className="muted small dw-none">{t('None yet. Fix a word in a dictation or a meeting with Remember it, or add one here.')}</p>}
      {rows.length > LIMIT && <button type="button" className="dw-all link-btn small" onClick={() => setAll((v) => !v)}>{all ? t('Show fewer') : t('Show all {n}', { n: rows.length })}</button>}
      {form && !form.at && formEl}
      {err && <p className="error-text small" role="alert">{err}</p>}
      {!form && (
        <div className="st-row dw-add">
          <button type="button" className="btn small" onClick={() => open({ kind: 'word', say: '', text: '' })}><Icon name="plus" size={12} /> {t('Add a word')}</button>
          <button type="button" className="btn small" onClick={() => open({ kind: 'snippet', say: '', text: '' })}><Icon name="plus" size={12} /> {t('Add a snippet')}</button>
        </div>
      )}
    </section>
  )
}

// ---------- A Style for Each App ----------
const STYLE_SAYS = {
  formal: [tx('Formal'), tx('full sentences')],
  casual: [tx('Casual'), tx('light, no full stop at the end')],
  exact: [tx('Exact'), tx('word for word, never reworded')],
  none: [tx('No style'), tx('as other apps')],
}
// The defaults' names that are words, not an app's own name, for the packs.
const NAMED = { jetbrains: tx('JetBrains IDEs'), terminals: tx('Other terminals and code editors') }
const icon = (bundle) => apiUrl(`/dictations/icons/${encodeURIComponent(bundle)}`)

// fromApps: dictation from other apps is on (else greyed, with turnOn).
export function AppStyles({ d, set, fromApps = true, turnOn = null }) {
  const [info, setInfo] = useState(null) // /dictation/apps: { can, recent }
  const [open, setOpen] = useState(null) // the app whose style is being picked, by its key
  const [add, setAdd] = useState({ app: '', style: 'formal' })
  useEffect(() => { api('/dictation/apps').then(setInfo, () => setInfo({ can: false, recent: [] })) }, [])
  const yours = mine(d)
  const on = d.styles !== false
  // Each app with a style: the defaults (yours over them), then yours for other apps.
  const apps = useMemo(() => {
    const recent = info?.recent || []
    const list = DEFAULT_APPS.map((e) => {
      const own = yours.find((x) => x.id === e.id)
      return { key: `d:${e.id}`, id: e.id, name: NAMED[e.id] ? t(NAMED[e.id]) : e.name, style: own?.style || e.style, dflt: e.style, mine: !!own, icon: recent.find((r) => r.icon && defaultFor(r)?.id === e.id)?.bundle || null, title: e.bundles.join(', ') }
    })
    for (const x of yours.filter((y) => !y.id)) list.push({ key: x.bundle ? `b:${x.bundle}` : `n:${x.name}`, name: x.name, bundle: x.bundle || null, style: x.style, mine: true, own: true, icon: x.bundle && recent.some((r) => r.bundle === x.bundle && r.icon) ? x.bundle : null, title: x.bundle || x.name })
    return list
  }, [d.apps, info]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!info?.can) return null
  const write = (list) => set({ apps: list })
  const pick = (a, style) => {
    if (a.own) write(yours.map((x) => ((x.bundle ? `b:${x.bundle}` : `n:${x.name}`) === a.key ? { ...x, style } : x)))
    else if (style === a.dflt) write(yours.filter((x) => x.id !== a.id))
    else write([...yours.filter((x) => x.id !== a.id), { id: a.id, style }])
  }
  const drop = (a) => { write(yours.filter((x) => (x.id ? `d:${x.id}` : x.bundle ? `b:${x.bundle}` : `n:${x.name}`) !== a.key)); setOpen(null) }
  // The apps you dictated into lately that have no style here yet.
  const listed = (r) => !!defaultFor(r) || yours.some((x) => !x.id && (x.bundle ? x.bundle === r.bundle : x.name === r.name))
  const addable = (info.recent || []).filter((r) => !listed(r))
  const adding = addable.find((r) => (r.bundle || r.name) === add.app) || null
  const groups = [...STYLES, 'none'].map((s) => [s, apps.filter((a) => a.style === s)]).filter(([s, l]) => l.length || s !== 'none')
  const cur = apps.find((a) => a.key === open)
  return (
    <section className="st-sec st-app-styles" data-setting="app-styles">
      <h4>{t('A Style for Each App')}</h4>
      <Needs what={t('dictation from other apps')} on={fromApps} onTurnOn={turnOn}>
      <div className="st-dict-opts">
      <label className="st-check"><input type="checkbox" checked={on} onChange={(e) => set({ styles: e.target.checked })} />
        <span><b>{t('Write for the app you\'re in')}</b> <span className="muted small">{t('Mail and documents in full sentences, chats casual, terminals and code word for word.')} <More>{t('Picked by the app in front when you hold the key. With Tidy what I say, the model writes Formal in full sentences and keeps Casual light; Exact is never given to a model, and only "um" and words said twice come out, with no capital or full stop added. Without a model, Casual leaves off the full stop at the end. Inside Bridge AI nothing is reworded: its terminals get your words as you said them. Off, every app is the same.')}</More></span></span></label>
      {on && (
        <>
          <div className="das-groups">
            {groups.map(([s, list]) => (
              <div key={s} className="das-group" data-style={s}>
                <span className="das-style"><b>{t(STYLE_SAYS[s][0])}</b> <span className="muted small">{t(STYLE_SAYS[s][1])}</span></span>
                <span className="das-apps">
                  {list.length ? list.map((a) => (
                    <button key={a.key} type="button" className={`das-app${a.mine ? ' is-mine' : ''}${open === a.key ? ' is-open' : ''}`} aria-expanded={open === a.key} title={a.title} data-app={a.name} onClick={() => setOpen(open === a.key ? null : a.key)}>
                      {a.icon && <img src={icon(a.icon)} alt="" width={14} height={14} onError={(e) => { e.currentTarget.style.display = 'none' }} />}{a.name}
                    </button>
                  )) : <span className="muted small">{t('None')}</span>}
                </span>
              </div>
            ))}
          </div>
          {cur && (
            <div className="das-edit" role="group" aria-label={t('Style for {app}', { app: cur.name })}>
              <span className="das-edit-name"><b>{cur.name}</b>{cur.mine && !cur.own && <span className="muted small"> · {t('set by you; {style} by default', { style: t(STYLE_SAYS[cur.dflt][0]) })}</span>}</span>
              <span className="st-choices st-choices-row">{[...STYLES, 'none'].map((s) => (
                <label key={s}><input type="radio" name="das-style" checked={cur.style === s} onChange={() => pick(cur, s)} /> {t(STYLE_SAYS[s][0])}</label>
              ))}</span>
              <span className="das-edit-acts">
                {cur.own && <button type="button" className="link-btn" onClick={() => drop(cur)}>{t('Remove')}</button>}
                {cur.mine && !cur.own && <button type="button" className="link-btn" onClick={() => drop(cur)}>{t('Back to the default')}</button>}
                <button type="button" className="btn small" onClick={() => setOpen(null)}>{t('Done')}</button>
              </span>
            </div>
          )}
          {addable.length > 0 ? (
            <div className="st-row das-add"><span>{t('Add an app')}</span>
              {/* On a phone, each a 16 px select iOS doesn't zoom into, with what's picked shown over it
                  at the size of the rows around it (.pick-face, styles.css), and its arrow drawn (the
                  select's own goes with its hidden words). */}
              <span className="das-pick">
                <select className="st-input ph-select" value={add.app} onChange={(e) => setAdd({ ...add, app: e.target.value })} aria-label={t('An app you dictated into')}>
                  <option value="">{t('Pick an app you dictated into…')}</option>
                  {addable.map((r) => <option key={r.bundle || r.name} value={r.bundle || r.name}>{r.name}</option>)}
                </select>
                <span className="pick-face" aria-hidden="true">{adding ? adding.name : t('Pick an app you dictated into…')}</span>
                <Icon name="down" size={12} className="das-pick-arrow" />
              </span>
              <span className="das-pick">
                <select className="st-input ph-select" value={add.style} onChange={(e) => setAdd({ ...add, style: e.target.value })} aria-label={t('Its style')}>
                  {STYLES.map((s) => <option key={s} value={s}>{t(STYLE_SAYS[s][0])}</option>)}
                </select>
                <span className="pick-face" aria-hidden="true">{t(STYLE_SAYS[add.style]?.[0] || STYLE_SAYS.formal[0])}</span>
                <Icon name="down" size={12} className="das-pick-arrow" />
              </span>
              <button type="button" className="btn small" disabled={!adding} onClick={() => { write([...yours, { ...(adding.bundle ? { bundle: adding.bundle } : {}), name: adding.name, style: add.style }]); setAdd({ app: '', style: add.style }) }}><Icon name="plus" size={12} /> {t('Add')}</button>
            </div>
          ) : <p className="muted small das-none">{t('Another app you dictate into is offered here to add.')}</p>}
        </>
      )}
      </div>
      </Needs>
    </section>
  )
}

import { useState } from 'react'
import Icon from '../Icon.jsx'
import { api, refetch } from '../../api.js'
import { did } from '../../undo.js'
import { Dialog } from '../meetings/tools.jsx'
import { restoreKept } from '../trash/kept.js'
import { t } from '../../i18n/index.js'
import '../meetings/meetings.css'
import './conversations.css'

// Someone asked a bot to forget them: what it remembers that may be about them waits for you, in a
// group for whoever asked, in its Memory (settings/Bots.jsx) and in To Keep (memory/ToKeep.jsx). Kept or
// deleted at once here, each as one is by itself; deleting asks first, and says what can come back.

export const namesIn = (l) => (l?.length > 1 ? t('{list} and {last}', { list: l.slice(0, -1).join(', '), last: l.at(-1) }) : l?.[0] || t('Someone'))
export const askedToGo = (names) => t('{names} asked to be forgotten', { names: namesIn(names) })

// items: [{ id, yours }] (yours: your own words, which wait in Recently Deleted); asked: who asked, by id;
// names: theirs. changed: what to look at again.
export function SettleAll({ bot, items, asked, names, changed = () => {} }) {
  const [sure, setSure] = useState(null) // the ones it asks about: those there as it was pressed
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const yours = (sure || []).filter((x) => x.yours).length
  const made = (sure || []).length - yours
  const run = async (act, those) => {
    setBusy(true); setErr(null)
    try {
      const r = await api(`/bots/${encodeURIComponent(bot.id)}/memory/settle`, { method: 'POST', body: { act, ids: those.map((x) => x.id), asked } })
      const n = r.done.length
      const back = r.kept.length
      const missed = r.failed.length ? ' ' + t('{n} couldn\'t be: {why}', { n: r.failed.length, why: r.failed[0].error }) : ''
      setSure(null)
      if (act === 'keep') did({ text: t('Kept {n}.', { n }) + missed })
      else {
        refetch('/trash')
        did({
          text: (!back || back === n ? t('Deleted {n}.', { n }) : t('Deleted {n}. Undo brings back the {m} you wrote.', { n, m: back })) + missed,
          back: t('Back in {bot}\'s memory: {n}.', { bot: bot.name, n: back }),
          ...(back ? { undo: async () => { await restoreKept(r.kept.map((x) => x.kept), Object.fromEntries(r.kept.map((x) => [x.kept, x.undo]))); await changed() } } : {}),
        })
      }
    } catch (e) { setErr(e.message) }
    await changed()
    setBusy(false)
  }
  return (
    <span className="bcv-settle">
      <button type="button" className="btn small" disabled={busy} onClick={() => run('keep', items)}><Icon name="check" size={12} /> {t('Keep All')}</button>
      <button type="button" className="ghost-btn danger" disabled={busy} onClick={() => { setErr(null); setSure(items) }}><Icon name="trash" size={12} /> {t('Delete All')}</button>
      {err && !sure && <span className="error-text small" role="alert">{err}</span>}
      {sure && (
        <Dialog title={t('Delete all {n}?', { n: sure.length })} onClose={() => setSure(null)}>
          <div className="mt-fix mt-confirm bcv-settle-sure">
            <p>{t('What {bot} remembers that may be about {names}, or repeat what they said.', { bot: bot.name, names: namesIn(names) })}</p>
            {made > 0 && <p>{made === 1 ? t('1 that {bot} noted is deleted for good.', { bot: bot.name }) : t('{n} that {bot} noted are deleted for good.', { n: made, bot: bot.name })}</p>}
            {yours > 0 && <p>{yours === 1 ? t('1 that you wrote waits in Recently Deleted, where you can restore it.') : t('{n} that you wrote wait in Recently Deleted, where you can restore them.', { n: yours })}</p>}
            <p className="muted small">{t('Their words go from {bot}\'s activity too, with the copies of the answers they were used in.', { bot: bot.name })}</p>
            {err && <p className="error-text small" role="alert">{err}</p>}
            <div className="mt-dialog-acts">
              <button type="button" className="ghost-btn" onClick={() => setSure(null)} autoFocus>{t('Cancel')}</button>
              <button type="button" className="btn small danger" disabled={busy} onClick={() => run('delete', sure)}><Icon name="trash" size={12} /> {t('Delete All')}</button>
            </div>
          </div>
        </Dialog>
      )}
    </span>
  )
}

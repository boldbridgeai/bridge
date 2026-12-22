import Icon from '../Icon.jsx'
import { usePoll } from '../../api.js'
import { useSwitch } from './General.jsx'
import { More } from './Advanced.jsx'
import { t, locale } from '../../i18n/index.js'
import ObsidianSkills from '../memory/ObsidianSkills.jsx'

// Settings › Meetings & Voice › Meetings: how saving notes has gone (SavingState, under Save every
// meeting as Markdown), and Bridge AI Sync for Obsidian (server/obsidian.js): off until you turn it
// on, here at this computer; on, the plugin in Obsidian reads your meetings' notes (and your
// dictations, if you say so) with a key of its own and keeps them in your vault, and your projects'
// kept memory too (Memory in your vault, on with it: server/memvault.js). When it last synced, into
// which vault, and why it didn't, said in place. Only memory comes back: a change to a memory note,
// or a ticked open item, as a proposal in To Keep.
// The plugin's own repository: how to install it, and its releases, which Obsidian installs from.
const PLUGIN = 'https://github.com/boldbridgeai/bridge-ai-sync#install'
const when = (iso) => (iso ? new Date(iso).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')
// The same folder, written either way (a slash at its end, or another case on a Mac or Windows).
const same = (a, b) => String(a).replace(/[\\/]+$/, '').toLowerCase() === String(b).replace(/[\\/]+$/, '').toLowerCase()
const tilde = (p) => String(p || '').replace(/^\/Users\/[^/]+|^\/home\/[^/]+|^[A-Z]:\\Users\\[^\\]+/, '~')

// The last meeting saved, the ones that couldn't be and why, the notes left as you changed them.
export function SavingState({ data }) {
  if (!data) return null
  const { last, failed = [], held = [] } = data
  return (
    <>
      {last && <p className="muted small" data-saving-last>{t('Last saved {when}: {title}.', { when: when(last.at), title: last.title })}</p>}
      {failed.length > 0 && (
        <p className="st-note warn" data-saving-failed><Icon name="alert" size={13} /> {failed.length === 1
          ? t('"{title}" couldn\'t be saved: {error}', { title: failed[0].title, error: failed[0].error })
          : t('{n} meetings couldn\'t be saved. The last: "{title}": {error}', { n: failed.length, title: failed[0].title, error: failed[0].error })}</p>
      )}
      {held.length > 0 && (
        <p className="st-note" data-saving-held><Icon name="info" size={13} /> {held.length === 1
          ? t('"{title}" wasn\'t updated, because you changed its note. Save on the meeting writes Bridge AI\'s version and keeps yours beside it.', { title: held[0].title })
          : t('{n} meetings weren\'t updated, because you changed their notes. Save on a meeting writes Bridge AI\'s version and keeps yours beside it.', { n: held.length })}</p>
      )}
    </>
  )
}

export default function ObsidianSync({ s, save, saving }) {
  const sync = usePoll('/sync', 30_000).data
  const [on, setOn] = useSwitch(s?.effective?.obsidianSync?.on === true, (v) => save({ obsidianSync: { on: v } }))
  const [dict, setDict] = useSwitch(s?.effective?.obsidianSync?.dictations === true, (v) => save({ obsidianSync: { dictations: v } }))
  // Memory in your vault (BR-304): on with Bridge AI Sync unless turned off.
  const [mem, setMem] = useSwitch(s?.effective?.obsidianSync?.memory !== false, (v) => save({ obsidianSync: { memory: v } }))
  const last = sync?.last
  return (
    <section className="st-sec" data-setting="obsidian-sync">
      <label className="st-check">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        <span><b>{t('Bridge AI Sync for Obsidian')}</b> <span className="muted small">{t('The Bridge AI Sync plugin keeps your meetings in your Obsidian vault.')} <More>{t("Turn this on, then add the Bridge AI Sync plugin to Obsidian: its page says how, in a minute, until Obsidian lists it in Settings › Community plugins. It finds Bridge AI on this computer by itself, with a key that only reads your meetings' notes, and talks to nothing else. New and changed meetings arrive as they're made. What you write or tick in your meetings' notes stays in Obsidian. A note whose Bridge AI part you changed is left as you made it, until you take Bridge AI's version, which keeps yours beside it.")}</More> <a href={PLUGIN} target="_blank" rel="noreferrer">{t('Get the plugin')}</a></span></span>
      </label>
      {on && (
        <>
          <label className="st-check">
            <input type="checkbox" checked={dict} onChange={(e) => setDict(e.target.checked)} />
            <span><b>{t('Your dictations too')}</b> <span className="muted small">{t('A note a day, beside your meetings.')}</span></span>
          </label>
          <label className="st-check" data-setting="obsidian-memory">
            <input type="checkbox" checked={mem} onChange={(e) => setMem(e.target.checked)} />
            <span><b>{t('Memory in your vault')}</b> <span className="muted small">{t('Your projects\' kept notes, people and decisions, in a Memory folder.')} <More>{t('Only notes you kept, for projects that have some: never what waits in To Keep. Change a note there, or tick an open item, and the change comes back to Bridge AI once, for you to keep or drop in To Keep. Your agents still read the copy in Bridge AI\'s data folder.')}</More></span></span>
          </label>
          {mem && sync?.memoryNotice && <p className="muted small" data-sync-memory-notice><Icon name="info" size={13} /> {sync.memoryNotice}</p>}
          {sync && !sync.ready && <p className="st-note warn"><Icon name="alert" size={13} /> {t("Bridge AI couldn't write the plugin's key to its data folder, so the plugin can't reach it. Turn this off and on again.")}</p>}
          {sync?.ready && !last && <p className="muted small" data-sync-none>{sync.vault ? t('Not synced yet. Once the Bridge AI Sync plugin is in Obsidian and turned on in {vault}, it syncs by itself.', { vault: tilde(sync.vault) }) : t("Not synced yet. Once the Bridge AI Sync plugin is in Obsidian and turned on, it syncs by itself.")}</p>}
          {sync?.vault && last?.vault && !same(last.vault, sync.vault) && <p className="st-note" data-sync-elsewhere><Icon name="info" size={13} /> {t('Setup was pointed at {vault}, but Bridge AI Sync is in {other}, so your notes go there. To use {vault}, turn on Bridge AI Sync in that vault instead.', { vault: tilde(sync.vault), other: tilde(last.vault) })}</p>}
          {last?.ok && <p className="muted small" data-sync-last>{t('Last synced {when} into {vault}.', { when: when(last.at), vault: tilde(last.vault) || t('your vault') })}{last.wrote + last.updated > 0 ? ` ${t('{n} notes written or updated.', { n: last.wrote + last.updated })}` : ''}{last.held > 0 ? ` ${t("{n} left as you changed them.", { n: last.held })}` : ''}</p>}
          {sync?.closed?.writing && <p className="muted small" data-sync-closed><Icon name="info" size={13} /> {t('Obsidian is closed: Bridge AI is writing your notes into the vault until it opens.')}{sync.closed.error ? ` ${sync.closed.error}` : ''}</p>}
          {/* (Once a vault is reported: Let your agents use Obsidian, BR-305.) */}
          {last?.vault && <ObsidianSkills />}
          {last && !last.ok && <p className="st-note warn" data-sync-failed><Icon name="alert" size={13} /> {t("Its last sync, {when}, didn't work: {error}", { when: when(last.at), error: last.error })}</p>}
          {sync?.sameVault && saving?.auto && <p className="st-note" data-sync-same><Icon name="info" size={13} /> {t('Bridge AI Sync keeps your meetings in {vault}, where Save every meeting as Markdown saves them too, so Bridge AI leaves saving them there to the plugin.', { vault: tilde(sync.sameVault) })}</p>}
        </>
      )}
    </section>
  )
}

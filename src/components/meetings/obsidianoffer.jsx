import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { api, onThisComputer, settingsChanged } from '../../api.js'
import { Failure } from '../ReportThis.jsx'
import { t } from '../../i18n/index.js'
import { PLUGIN } from '../settings/obsidianplugin.js'

// Notes in Obsidian, offered once: one line under the first meeting's notes you open, when Obsidian
// has a vault on this computer and Bridge AI Sync is off (server: /api/sync/offer, which keeps which
// meeting it came with, so it stays there until it's answered and never comes with another). At this
// computer only, where the vault is. Later: Settings › Meetings & Voice.
export default function ObsidianOffer({ id }) {
  const [vaults, setVaults] = useState(null)
  const [vault, setVault] = useState('')
  const [state, setState] = useState(null) // 'busy' | 'on' | 'no' | an Error
  useEffect(() => {
    if (!onThisComputer()) return undefined
    let live = true
    setVaults(null); setState(null)
    api(`/sync/offer?meeting=${encodeURIComponent(id)}`).then((r) => {
      if (!live || !r.offer) return
      setVaults(r.vaults); setVault(r.vaults[0].path)
      if (!r.shown) api('/sync/offer', { method: 'POST', body: { shown: id } }).catch(() => {})
    }).catch(() => {})
    return () => { live = false }
  }, [id])
  if (!vaults?.length || state === 'no') return null
  if (state === 'on') return <p className="muted small mt-memline" role="status" data-obsidian="on"><Icon name="check" size={12} /> {t('On. One step left: add the Bridge AI Sync plugin to Obsidian. It finds Bridge AI by itself.')} <a href={PLUGIN} target="_blank" rel="noreferrer">{t('Get the plugin')}</a></p>
  const answer = async (on) => {
    setState('busy')
    try { await api('/sync/offer', { method: 'POST', body: on ? { on: true, vault } : { on: false } }); if (on) settingsChanged(); setState(on ? 'on' : 'no') } catch (e) { setState(e) }
  }
  return (
    <p className="muted small mt-memline mt-obsidian" data-obsidian="offer">
      <Icon name="folder" size={12} />{' '}
      {vaults.length === 1 ? t('Keep your meeting notes in Obsidian too, in {vault}?', { vault: vaults[0].name }) : t('Keep your meeting notes in Obsidian too?')}
      {vaults.length > 1 && <>{' '}<select value={vault} onChange={(e) => setVault(e.target.value)} aria-label={t('Your vault')}>{vaults.map((v) => <option key={v.path} value={v.path} title={v.path}>{v.name}</option>)}</select></>}
      {' '}<button type="button" className="link-btn" disabled={state === 'busy'} onClick={() => answer(true)}>{t('Use Obsidian')}</button>
      {' '}· <button type="button" className="link-btn" disabled={state === 'busy'} onClick={() => answer(false)}>{t('No thanks')}</button>
      {state instanceof Error && <span className="error-text"> <Failure error={state} /></span>}
    </p>
  )
}

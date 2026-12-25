import { useEffect, useMemo, useState } from 'react'
import { api, usePoll } from '../../api.js'
import { ask, known } from '../../known.js'
import { agentRows, chatRows, learnNames } from '../../models.js'

// What the picker needs to know: the agents here, who's signed in, the accounts, and each agent's
// models (asked for once, when they're wanted). open: whether it shows, for what's only wanted then.
export function usePickerData({ open, kind = null, chat = false, enabled = true }) {
  const [kinds, setKinds] = useState(() => known('/agent-kinds'))
  const [subs, setSubs] = useState(() => known('/subscriptions'))
  const [chatInfo, setChat] = useState(() => known('/chat/models'))
  const [infos, setInfos] = useState({}) // kind -> /agent-models
  const quota = usePoll('/quota', 5 * 60 * 1000, { enabled })
  const config = usePoll('/config', 10 * 60 * 1000).data
  const loadKinds = () => ask('/agent-kinds').then(setKinds).catch(() => setKinds((k) => k || []))
  const loadSubs = (fresh) => (fresh ? api('/subscriptions?refresh=1') : ask('/subscriptions')).then(setSubs).catch(() => {})
  const loadChat = (fresh) => (fresh ? api('/chat/models?refresh=1') : ask('/chat/models')).then(setChat).catch(() => setChat((c) => c || { models: [] }))
  const loadModels = (k) => {
    const had = known(`/agent-models/${encodeURIComponent(k)}`)
    if (had) { learnNames(had); setInfos((m) => (m[k] ? m : { ...m, [k]: had })) }
    return askModels(k)
  }
  const askModels = (k) => ask(`/agent-models/${encodeURIComponent(k)}`).then((r) => {
    learnNames(r)
    setInfos((m) => ({ ...m, [k]: r }))
  }).catch(() => setInfos((m) => (m[k] ? m : { ...m, [k]: { models: kinds?.find((x) => x.kind === k)?.models || [], labels: {}, failed: true } })))
  useEffect(() => { if (enabled) { loadKinds(); loadSubs() } }, [enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  // The one picked: its models at once, as the button names the one it stands for.
  const flag = !!kinds?.find((k) => k.kind === kind)?.modelFlag
  useEffect(() => { if (enabled && kind && kind !== 'chat' && flag && !infos[kind]) loadModels(kind) }, [enabled, kind, flag]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (enabled && (open || chat)) loadChat() }, [enabled, open, chat]) // eslint-disable-line react-hooks/exhaustive-deps
  // Opened: the accounts too, as one may have been added on your phone or in another window since.
  useEffect(() => { if (open) { loadKinds(); loadSubs(); quota.refresh() } }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  // Installed, signed in or out, or an account added, from anywhere: looked at again.
  useEffect(() => {
    if (!enabled) return undefined
    const again = () => { loadKinds(); loadSubs(true); quota.refresh() }
    window.addEventListener('bridge-accounts-changed', again)
    return () => window.removeEventListener('bridge-accounts-changed', again)
  }, [enabled]) // eslint-disable-line react-hooks/exhaustive-deps
  const chatList = useMemo(() => chatRows(chatInfo?.models), [chatInfo])
  return {
    kinds, subs, settled: !!kinds && !!(quota.data || quota.error), groups: quota.data?.accounts || [], quotaOff: !!quota.data?.off, config,
    chat: chatInfo, chatRows: chatInfo ? chatList : null, infos, loadModels, loadChat,
    reload: () => { loadKinds(); loadSubs(true); quota.refresh() },
    signedOut: (k) => !!subs?.some((x) => x.kind === k && x.signedIn === false),
  }
}

// A list to look an agent's models up in, once they're known.
export const rowsFor = (data, kind, on = []) => (data.infos[kind] ? agentRows(kind, data.infos[kind], on.filter(Boolean)) : null)

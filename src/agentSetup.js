import { useCallback, useEffect, useRef, useState } from 'react'
import { api, refetch } from './api.js'
import { useRecheck } from './permissions.js'
import { t } from './i18n/index.js'

// Every agent Bridge AI can use here and where its setup is (server: /api/setup/agents,
// server/agentsetup.js), looked at once for everything that shows it: setup's first page, Settings ›
// Agents & Models › Agents and the model picker (components/AgentSetup.jsx). Again every second and a
// half while one is being set up, and when you come back to the window (an agent installed or signed in
// somewhere else shows by itself).
const shared = { data: null, error: null, subs: new Set(), wants: 0, timer: null, pending: null, freshAt: 0 }
const tell = () => { for (const f of shared.subs) f({ data: shared.data, error: shared.error }) }
// (anew: after something was set going here. A look already on its way was before it, and would show the
// row as it was, with nothing under way to look again for.)
export function loadAgents({ fresh = false, anew = false } = {}) {
  if (shared.pending && !fresh && !anew) return shared.pending
  if (fresh) shared.freshAt = Date.now()
  const p = api(`/setup/agents${fresh ? '?fresh=1' : ''}`).then((d) => { if (shared.pending === p) { said(shared.data, d); Object.assign(shared, { data: d, error: null }); tell() } return d },
    (e) => { if (shared.pending === p) { shared.error = e; tell() } throw e }).finally(() => { if (shared.pending === p) shared.pending = null })
  shared.pending = p
  return p
}
// One that's just become ready: what lists agents and accounts (New, Settings, the top bar) looks again.
function said(was, now) {
  if (!was) return
  const before = new Set(was.agents.filter(isReady).map((a) => a.kind))
  const got = now.agents.filter((a) => isReady(a) && !before.has(a.kind))
  if (!got.length) return
  refetch('/agent-kinds')
  refetch('/quota')
  for (const a of got) window.dispatchEvent(new CustomEvent('bridge-accounts-changed', { detail: { kind: a.kind, ready: true } }))
}
const moving = (d) => !!d?.going || !!d?.agents.some((a) => a.signing)
function tick() {
  clearTimeout(shared.timer)
  if (!shared.wants) return
  shared.timer = setTimeout(() => { (document.hidden || !moving(shared.data) ? Promise.resolve() : loadAgents().catch(() => {})).finally(tick) }, 1500)
}

// Ready to work: here, with nothing left to do that Bridge AI knows of (one whose sign-in can't be
// told from here counts, as it always has).
export const isReady = (a) => !!a?.installed && a.signedIn !== false && !a.job
export const startSetup = async (kinds) => { await api('/setup/agents', { method: 'POST', body: { kinds } }); await loadAgents({ anew: true }).catch(() => {}) }
export const cancelSetup = async (kind) => { await api(`/setup/agents/${encodeURIComponent(kind)}`, { method: 'DELETE' }); await loadAgents({ anew: true }).catch(() => {}) }

// Who makes it, where its name could be someone else's (server/agents.js madeBy).
export const maker = (m) => (!m ? null : !m.not ? t('Made by {name}', { name: m.name }) : m.name ? t('Made by {name}, not {other}', { name: m.name, other: m.not })
  : m.pkg ? t('From the npm package {pkg}, not from {other}', { pkg: m.pkg, other: m.not }) : t('Bridge AI can\'t tell who makes this one.'))

// { agents (null while it looks), byKind(kind), error, load({ fresh }) }
export function useAgents() {
  const [s, setS] = useState({ data: shared.data, error: shared.error })
  useEffect(() => {
    shared.subs.add(setS)
    shared.wants++
    loadAgents().catch(() => {}).finally(tick)
    return () => { shared.subs.delete(setS); shared.wants--; if (!shared.wants) clearTimeout(shared.timer) }
  }, [])
  // (Every row asks for this; one look does for all of them.)
  useRecheck(() => { if (Date.now() - shared.freshAt > 1500) loadAgents({ fresh: true }).catch(() => {}) })
  const load = useCallback((o) => loadAgents(o).catch(() => {}), [])
  return { agents: s.data?.agents || null, byKind: (kind) => s.data?.agents.find((a) => a.kind === kind) || null, error: s.error, load }
}

// Those listed first: what's here, then the most used that can be installed on this computer; and
// the rest, for More agents. As they were when first shown: a row stays where it is as it's set up.
const MOST_USED = ['claude', 'codex', 'gemini']
export function useAgentGroups() {
  const { agents } = useAgents()
  const kept = useRef(null)
  if (!kept.current && agents) {
    const rank = (a) => (isReady(a) ? 0 : a.installed ? 1 : 2) * 10 + (MOST_USED.includes(a.kind) ? MOST_USED.indexOf(a.kind) : 9)
    // (xAI's own Grok, where the one here is someone else's: the two together, whether it can be set up
    // or its row says why not.)
    const others = agents.some((a) => a.kind === 'grok-cli' && a.installed)
    const beside = (a) => others && a.kind === 'grok'
    const can = agents.filter((a) => a.installed || a.canInstall || a.job || beside(a))
    const first = can.filter((a) => a.installed || a.job || MOST_USED.includes(a.kind) || beside(a)).sort((a, b) => rank(a) - rank(b))
    kept.current = { first: first.map((a) => a.kind), more: agents.filter((a) => !first.includes(a)).sort((a, b) => (b.canInstall ? 1 : 0) - (a.canInstall ? 1 : 0)).map((a) => a.kind) }
  }
  return kept.current || { first: null, more: [] }
}

// The one to start with, of these: the order setup has always gone by (server: GET /api/setup).
const ORDER = ['claude', 'codex', 'agy', 'gemini', 'copilot', 'opencode', 'cursor', 'qwen', 'amp', 'grok', 'grok-cli', 'aider', 'goose', 'crush']
const place = (a) => { const i = ORDER.indexOf(a.kind); return (a.signedIn === true ? 0 : 100) + (i < 0 ? 99 : i) }
export const bestOf = (agents) => [...agents].sort((a, b) => place(a) - place(b))[0]?.kind || null

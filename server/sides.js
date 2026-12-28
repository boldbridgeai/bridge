// Which account's side of your work a conversation is on, for Insights' report and findings. A space can
// stay on an account of its own (spaceaccounts.js), so work and personal stay apart: what's said in one is
// never read, noted, written about or kept with the other's, nor given to the other's account. Each side
// has its own report, notes and findings, and is read only on its own account.
//
// A side is the account some of your spaces stay on (with the other agents' accounts those spaces have);
// everything else is one more (MAIN), as it always was: the accounts new agents start on. With no space on
// an account of its own there's only that one, and nothing here shows.
//
// Whose a conversation is: the side of the account it ran on, when that's known; else its space's, else its
// folder's. One that ran on two sides, at any time, or that nothing tells, is on neither (null): it's in no
// report, and the page says how many there are. So is one of which only some of the time is known, where its
// space or folder says another side than that.
import * as accounts from './accounts.js'
import * as spaceAccounts from './spaceaccounts.js'
import * as spaceMemory from './spacememory.js'

export const MAIN = 'main'
const real = (id) => !!id && id !== '?'

// The sides as they're set now: [{ id, ids: the accounts on it, claude: the one it's read on, or null,
// name, several }], MAIN first.
export function sides() {
  const spaces = spaceAccounts.all()
  const groups = []
  for (const s of spaces) {
    const ids = Object.values(s.accounts).map((a) => a.id)
    const hit = groups.filter((g) => ids.some((id) => g.ids.has(id)))
    const g = hit[0] || { ids: new Set(), claudes: [], labels: {}, spaces: [] }
    if (!hit.length) groups.push(g)
    for (const x of hit.slice(1)) { x.ids.forEach((id) => g.ids.add(id)); g.claudes.push(...x.claudes); Object.assign(g.labels, x.labels); g.spaces.push(...x.spaces); groups.splice(groups.indexOf(x), 1) }
    ids.forEach((id) => g.ids.add(id))
    for (const [kind, a] of Object.entries(s.accounts)) { g.labels[a.id] = accounts.has(kind, a.id) ? accounts.nameOf(kind, a.id) : a.label || accounts.nameOf(kind, a.id); if (kind === 'claude' && !g.claudes.includes(a.id)) g.claudes.push(a.id) }
    g.spaces.push(s)
  }
  const own = groups.map((g) => {
    const claude = [...g.claudes].sort()[0] || null
    const id = claude || [...g.ids].sort()[0]
    return { id, ids: g.ids, claude, name: g.labels[id], spaces: g.spaces }
  })
  const taken = new Set(own.flatMap((g) => [...g.ids]))
  // (Everything else is read on your default, unless that's a side's: then the first that isn't.)
  const all = accounts.folders('claude').map((a) => a.id).filter((id) => accounts.has('claude', id))
  const free = all.filter((id) => !taken.has(id))
  const dflt = accounts.defaultAccount('claude') || accounts.activeId('claude') || 'claude-default'
  const claude = !taken.has(dflt) ? dflt : free[0] || null
  // (several: there's more than one Claude Code account, so which one is asked is worth saying.)
  return [{ id: MAIN, ids: null, claude, name: claude ? accounts.nameOf('claude', claude) : 'Everything Else', spaces: [] }, ...own].map((x) => ({ ...x, several: all.length > 1 }))
}
// The side your default account is on: where what no space is known for goes, and your meetings.
export const usual = (all = sides()) => { const d = accounts.defaultAccount('claude') || 'claude-default'; return all.find((x) => x.ids?.has(d))?.id || MAIN }

// A function of a conversation (insights.js) to its side's id, or null.
export function sorter(all = sides()) {
  if (all.length === 1) return () => MAIN
  const own = all.filter((x) => x.ids)
  const usually = usual(all)
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
  const spaceOf = (id, name) => { for (const g of own) for (const s of g.spaces) if (id != null && s.id != null ? String(s.id) === String(id) && (!name || same(s.name, name)) : name && same(s.name, name)) return { g, s }; return null }
  const folders = new Map()
  const byFolder = (dir) => {
    if (!dir) return undefined
    if (!folders.has(dir)) {
      const at = spaceMemory.lastOf(dir) || []
      const to = new Set(at.map((w) => spaceOf(w.id, w.label)?.g.id || usually))
      folders.set(dir, to.size === 1 ? [...to][0] : to.size ? null : undefined)
    }
    return folders.get(dir)
  }
  return (s) => {
    const ran = (s.accounts || []).filter(([id, ms]) => real(id) && (ms > 0 || s.accounts.length === 1)).map(([id]) => id)
    const on = new Set([...ran, ...(s.ever || [])].map((id) => own.find((g) => g.ids.has(id))?.id || MAIN))
    if (on.size > 1) return null
    const kept = s.space || s.spaceName ? spaceOf(s.space, s.spaceName)?.g.id || (s.spaceName ? usually : byFolder(s.cwd)) : byFolder(s.cwd)
    if (!on.size) return kept ?? null
    const [one] = on
    return (s.accounts || []).some(([id, ms]) => !real(id) && ms > 0) && kept !== undefined && kept !== one ? null : one
  }
}
// Made on that side's own account, and no other's, whatever limit it's at (accounts.js withAccounts).
export const onIt = (side, fn) => (side.claude && accounts.supports('claude') ? accounts.withAccounts({ claude: { id: side.claude, label: side.name, ...(accounts.has('claude', side.claude) || side.claude === 'claude-default' ? {} : { problem: `The Claude Code account ${side.name} was removed, so nothing was read or written on another.` }) } }, fn) : fn())

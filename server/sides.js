// Which account's side of your work a conversation is on, for Insights' report and findings. A space can
// stay on an account of its own (spaceaccounts.js), so work and personal stay apart: what's said in one is
// never read, noted, written about or kept with the other's, nor given to the other's account. Each side
// has its own report, notes and findings, and is read only on its own account.
//
// A side is the account some of your spaces stay on (with the other agents' accounts those spaces have);
// everything else is one more (MAIN), as it always was: the accounts new agents start on. With no space on
// an account of its own there's only that one, and nothing here shows.
//
// Whose a conversation is: the side of the account it ran on and of its space (or, with no space known, its
// folder), which have to agree. An agent with no account of its own in that space tells nothing by the one
// it ran on (one login of Codex does for work and personal; Antigravity, Grok and one of your own have none
// here): it's its space's side then. Any that ran on two sides, at any time, whose space and account say two
// different ones, or that nothing tells, is on neither (null): it's in no report, and the page says how many
// there are.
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
  const spaces = own.flatMap((g) => g.spaces.map((s) => ({ side: g.id, s })))
  // The side a space is on, and which agents have an account of their own in it: { side, has }. By its name
  // (its number can change, and one that's closed has none). One with the number and another name was
  // renamed, or is another space with a closed one's number: side null, as it can't be told.
  const spaceOf = (id, name) => {
    const hit = name ? spaces.find((x) => same(x.s.name, name)) : spaces.find((x) => id != null && x.s.ids.includes(String(id)))
    if (hit) return { side: hit.side, has: (kind) => !!hit.s.accounts[kind] }
    if (!name) return null
    return { side: id != null && spaces.some((x) => x.s.ids.includes(String(id))) ? null : usually, has: () => false }
  }
  // (A folder that was open in several: theirs, when it's one side. has: all of those that are on a side.)
  const folders = new Map()
  const folderOf = (dir) => {
    if (!dir) return null
    if (!folders.has(dir)) {
      const at = (spaceMemory.lastOf(dir) || []).map((w) => spaceOf(w.id, w.label) || { side: usually, has: () => false })
      const on = new Set(at.map((x) => x.side))
      const kept = at.filter((x) => x.side !== MAIN)
      folders.set(dir, at.length ? { side: on.size === 1 ? at[0].side : null, has: (kind) => kept.length > 0 && kept.every((x) => x.has(kind)) } : null)
    }
    return folders.get(dir)
  }
  const anyHas = (kind) => spaces.some((x) => !!x.s.accounts[kind])
  return (s) => {
    const accs = s.accounts || []
    const ran = accs.filter(([id, ms]) => real(id) && (ms > 0 || accs.length === 1)).map(([id]) => id)
    const on = new Set([...ran, ...(s.ever || [])].map((id) => own.find((g) => g.ids.has(id))?.id || MAIN))
    if (on.size > 1) return null
    const kept = (s.space || s.spaceName ? spaceOf(s.space, s.spaceName) : null) || folderOf(s.cwd)
    if (!on.size) return kept?.side ?? null
    const [one] = on
    // (An account that's on no side tells whose it is only by what the sides have of that agent's.)
    if (!kept) return one !== MAIN || usually === MAIN || anyHas(s.kind) ? one : null
    if (kept.side === one) return one
    if (one === MAIN && !kept.has(s.kind)) return kept.side
    return kept.side === null && !accs.some(([id, ms]) => !real(id) && ms > 0) ? one : null
  }
}
// Made on that side's own account, and no other's, whatever limit it's at (accounts.js withAccounts).
export const onIt = (side, fn) => (side.claude && accounts.supports('claude') ? accounts.withAccounts({ claude: { id: side.claude, label: side.name, ...(accounts.has('claude', side.claude) || side.claude === 'claude-default' ? {} : { problem: `The Claude Code account ${side.name} was removed, so nothing was read or written on another.` }) } }, fn) : fn())

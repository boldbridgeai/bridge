// Which account's side of your work a conversation is on, for Insights' report and findings. A space can
// stay on an account of its own (spaceaccounts.js), so work and personal stay apart: what's said in one is
// never read, noted, written about or kept with the other's, nor given to the other's account. Each side
// has its own report, notes and findings, and is read only on its own account.
//
// A side is the account some of your spaces stay on (with the other agents' accounts those spaces have);
// everything else is one more (MAIN), as it always was: the accounts new agents start on. With no space on
// an account of its own there's only that one, and nothing here shows.
//
// Whose a conversation is: nobody's (null), until something says so for certain and nothing says otherwise.
// Two things can. The account it ran on, all of it, where that agent's accounts tell your sides apart. Or
// every space it was in, when it's been watched since it began (insights.js spacesOf): that's what tells for
// an agent with one login for all of them (Codex, often; Antigravity, Grok and one of your own have none
// here). One that was in spaces of two sides, on two accounts, or in a space that isn't its account's, is on
// neither, and so is one nothing tells: run in a terminal, say, by an agent with one login, whatever its
// folder. It's in no report, and the page says how many there are, and why.
import * as accounts from './accounts.js'
import * as spaceAccounts from './spaceaccounts.js'
import * as spaceMemory from './spacememory.js'
import { paneKey } from './scope.js'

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

// What's noted of a space with no account of its own (insights.js noteSpace): the one new agents start on.
export const none = () => `~${accounts.defaultAccount('claude') || 'claude-default'}`

// A function of a conversation (insights.js whose) to its side's id, or null; and .why, for one on neither:
// 'two' (something says one side, and something another) or 'untold' (nothing says for certain). spacesOf: a
// conversation to { spaces: [[key, name, the accounts it was kept on then, or none]], whole: that's every one it
// was in }. .turned(s): the names of the spaces it was in that are on another side now than they were then.
export function sorter(all = sides(), spacesOf = () => ({ spaces: [], whole: false })) {
  if (all.length === 1) return Object.assign(() => MAIN, { why: () => null, turned: () => [] })
  const own = all.filter((x) => x.ids)
  const usually = usual(all)
  const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
  const spaces = own.flatMap((g) => g.spaces.map((s) => ({ side: g.id, s })))
  const anyHas = (kind) => spaces.some((x) => !!x.s.accounts[kind])
  // The side a space is on, and which agents' accounts tell anything in it: { side, has }. In one kept on an
  // account, those it has one of; in any other, those any space has one of (the rest are all on one login).
  // Found by its name (its number can change, and one that's closed has none). Two of one name on two sides,
  // or one with the number and another name (renamed, or a new space with a closed one's number), can't be
  // told: side null.
  const spaceOf = (key, name) => {
    const at = /^@[^/]*\//.exec(key)?.[0] || '' // (which herdr session it's in: each has a w1)
    const numbered = (x) => x.s.ids.includes(key), of = name ? spaces.filter((x) => x.s.at === at && same(x.s.name, name)) : spaces
    const hit = of.find(numbered) || (name && new Set(of.map((x) => x.side)).size === 1 ? of[0] : null)
    if (hit) return { side: hit.side, has: (kind) => !!hit.s.accounts[kind] }
    return { side: !name || of.length || spaces.some(numbered) ? null : usually, has: anyHas }
  }
  // (A folder never says whose one is: only the spaces it was last open in are known. It can say another's.)
  const folders = new Map()
  const folderOf = (dir) => {
    if (!dir) return null
    if (!folders.has(dir)) {
      const at = (spaceMemory.lastOf(dir) || []).map((w) => spaceOf(paneKey(String(w.id)), w.label))
      const on = new Set(at.map((x) => x.side))
      folders.set(dir, on.size === 1 && at[0].side ? { side: at[0].side, has: (kind) => at.every((x) => x.has(kind)) } : null)
    }
    return folders.get(dir)
  }
  // An account tells whose something is: one of a side's own (unless it's also what new agents of that kind
  // start on, for spaces of another side), or any other's where every space on a side has its own for it.
  const tells = (kind, side) => {
    if (side === MAIN) return spaces.every((x) => !!x.s.accounts[kind])
    const first = accounts.defaultAccount(kind) // (null: whichever has the most left)
    return side === usually || (!!first && !own.find((g) => g.id === side).ids.has(first))
  }
  // The sides of the accounts a space was kept on when a conversation was there, or of the one it went by.
  const then = (on) => { if (!on) return []; const hit = String(on).replace(/^~/, '').split(',').map((id) => own.find((g) => g.ids.has(id))?.id).filter(Boolean); return hit.length ? hit : [MAIN] }
  const judge = (s) => {
    const accs = s.accounts || []
    const ran = accs.filter(([id, ms]) => real(id) && (ms > 0 || accs.length === 1)).map(([id]) => id)
    const on = new Set([...ran, ...(s.ever || [])].map((id) => own.find((g) => g.ids.has(id))?.id || MAIN))
    if (on.size > 1) return { why: 'two' }
    const [one] = on // (undefined: not known at all)
    const { spaces: list, whole } = spacesOf(s)
    // (One that was kept on another side's account when it was there is that side's too.)
    const at = list.map(([key, name]) => spaceOf(String(key), name)), said = new Set([...at.map((x) => x.side), ...list.flatMap((x) => (/^~/.test(x[2]) ? [] : then(x[2])))].filter(Boolean))
    if (said.size > 1) return { why: 'two' }
    const [space] = said
    // Its account on one side and a space, or with none known its folder, on another, where that agent's
    // account would have told: one of them is wrong.
    const against = (x) => x.side && one && x.side !== one && (one !== MAIN || x.has(s.kind))
    if (at.some(against) || (!list.length && [folderOf(s.cwd)].some((x) => x && against(x)))) return { why: 'two' }
    const all_ = !accs.some(([id, ms]) => !real(id) && ms > 0)
    if (one && all_ && tells(s.kind, one) && (!space || space === one)) return { side: one }
    // (And only spaces that were on this side then as well: one put on an account since was on another.)
    if (space && whole && at.every((x) => x.side === space)) return list.every((x) => then(x[2]).length && then(x[2]).every((id) => id === space)) ? { side: space } : { why: list.every((x) => x[2]) ? 'two' : 'untold' }
    return { why: 'untold' }
  }
  const turned = (s) => spacesOf(s).spaces.filter(([key, name, on]) => { const { side } = spaceOf(String(key), name), was = then(on); return side && was.length && !was.includes(side) }).map((x) => x[1])
  return Object.assign((s) => judge(s).side ?? null, { why: (s) => judge(s).why || null, turned })
}
// Made on that side's own account, and no other's, whatever limit it's at (accounts.js withAccounts).
export const onIt = (side, fn) => (side.claude && accounts.supports('claude') ? accounts.withAccounts({ claude: { id: side.claude, label: side.name, ...(accounts.has('claude', side.claude) || side.claude === 'claude-default' ? {} : { problem: `The Claude Code account ${side.name} was removed, so nothing was read or written on another.` }) } }, fn) : fn())

// The space a project already has, for a new agent on it that no space was picked for (New Agent's
// box, a meeting's action item): the one where its agents work, the one with its name first, else the
// one with most of them; else one with its name. null when there's none: a new one, by that name.
const base = (p) => String(p || '').split(/[\\/]/).filter(Boolean).pop() || ''
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()

// Its name as a space: a project on GitHub is called by its owner too (acme/shop).
export const spaceName = (name) => base(name).slice(0, 60)

// paths: the project's folder (and as the system resolves it, when that's another).
export function projectSpace(fleet, { paths, name }) {
  const at = new Set([].concat(paths).filter(Boolean))
  // (On its own branch, an agent works in a copy of the project: the same folder of the project itself.)
  const folder = (a) => (a.worktree ? a.worktree.repo + (a.worktree.folder && a.cwd.startsWith(a.worktree.folder) ? a.cwd.slice(a.worktree.folder.length) : '') : a.cwd)
  // (Chief of Staff, its helpers and the bots have spaces of their own, whatever they work on.)
  const agents = (fleet?.agents || []).filter((a) => a.workspaceId && !a.chief && !a.helper && !a.cloud && !a.plainChat && a.cwd)
  const spaces = fleet?.workspaces || []
  const n = new Map()
  for (const a of agents) if (at.has(folder(a)) || at.has(a.worktree?.repo)) n.set(a.workspaceId, (n.get(a.workspaceId) || 0) + 1)
  const label = (id) => spaces.find((w) => w.id === id)?.label
  const own = [...n.keys()].find((id) => same(label(id), name))
  if (own) return own
  if (n.size) return [...n].reduce((x, y) => (y[1] > x[1] ? y : x))[0]
  // By its name: not one where another project of the same name is worked on.
  return spaces.find((w) => same(w.label, name) && !agents.some((a) => a.workspaceId === w.id && same(base(folder(a)), base([...at][0]))))?.id || null
}

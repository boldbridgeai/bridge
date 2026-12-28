// Insights › Overview's headline: the most useful true thing about a week or a month, picked by rules
// from its numbers (server/mynumbers.js, as server/insightsyou.js shows them), never by a model. What got
// finished comes before how long anything took; nothing here counts your hours, or says how you did.
// The words are the page's own (src/components/insights/headline.js).
const H = 3600000
const MIN = 60000

// Where most of it was: the one project with three fifths or more, when there were others too.
export function mostly(projects, of) {
  const all = projects.map((p) => [p.name, of(p) || 0]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])
  const sum = all.reduce((a, [, v]) => a + v, 0)
  return all.length > 1 && all[0][0] && all[0][1] / sum >= 0.6 ? all[0][0] : null
}

// Every candidate that's true of w, the most useful first. big: worth being the headline; the rest only
// ever stand under it. was: the same count the period before, when that's known and had any.
export function candidates(w) {
  const d = w.done
  const a = w.agents
  const was = (k) => w.before?.done?.[k] || null
  const out = []
  const add = (id, big, x) => out.push({ id, big, ...x })
  // Held up for longer than they worked, and asked for it often: what to change first.
  if (a.waiting >= 2 * H && a.asks >= 5 && a.waiting >= a.ms) add('held', true, { ms: a.waiting, asks: a.asks, where: mostly(w.projects, (p) => p.waiting) })
  if (d?.merged > 0) add('merged', true, { n: d.merged, was: was('merged'), where: mostly(w.projects, (p) => p.done.merged) })
  if (d?.opened > 0) add('opened', true, { n: d.opened, was: was('opened'), where: mostly(w.projects, (p) => p.done.opened) })
  if (d?.commits > 0) add('commits', d.commits >= 3, { n: d.commits, was: was('commits'), where: mostly(w.projects, (p) => p.done.commits) })
  if (w.away.longest?.ms >= H) add('alone', w.away.longest.ms >= 3 * H, { ms: w.away.longest.ms, at: w.away.longest.at })
  if (d?.files > 0) add('files', d.files >= 5, { n: d.files, was: was('files'), where: mostly(w.projects, (p) => p.done.files) })
  if (!out.some((x) => x.id === 'held') && a.waiting >= 30 * MIN && a.asks >= 2) add('waited', a.waiting >= H && a.asks >= 3, { ms: a.waiting, asks: a.asks, where: mostly(w.projects, (p) => p.waiting) })
  if (a.ms >= MIN) add('worked', true, { ms: a.ms, projects: w.projects.filter((p) => p.name && p.agents >= MIN).length, was: w.before?.ms || null })
  if (w.meetings?.n > 0) add('met', true, { n: w.meetings.n })
  return out
}

// The headline and at most two facts to stand under it: each of another kind (a merged pull request is
// also an opened one, and its commits are the same work), and none of how long unless little else is known.
// shown: what the page's numbers say already, so it isn't said twice.
const KIND = { held: 'wait', waited: 'wait', merged: 'pr', opened: 'pr', commits: 'work', files: 'files', alone: 'alone', worked: 'time', met: 'met' }
export function headline(w, shown = []) {
  const all = candidates(w)
  const top = all.find((x) => x.big) || all[0] || null
  if (!top) return { top: null, more: [] }
  const seen = new Set([KIND[top.id]])
  const more = []
  for (const x of all) {
    if (more.length === 2 || shown.includes(x.id) || seen.has(KIND[x.id]) || (x.id === 'met' && top.id !== 'worked') || (x.id === 'worked' && more.length)) continue
    seen.add(KIND[x.id])
    more.push(x)
  }
  return { top, more }
}

// Someone new: nothing of their agents' yet, or a day or two of it and no week before.
export function fresh(you) {
  const days = Object.keys(you.year?.agents || {}).length
  return !days && !you.last.agents.ms && !you.now.agents.ms ? 'none' : days <= 2 && !you.weeks.some((w) => w.agents > 0) && !you.last.agents.ms ? 'few' : null
}

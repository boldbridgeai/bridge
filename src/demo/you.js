// Insights › Overview in the demo (server/insightsyou.js): what the agents finished and made-up records of
// their time and yours, last week, this one so far and 30 days, eight weeks over time, suggestions and what
// you keep an eye on, all in this page and gone with it. The Studio Mac's; a new install has the record on
// and nothing in it yet.
const H = 3600000
const MIN = 60000
const pad = (d) => d.toLocaleDateString('en-CA')
const monday = (weeks = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + weeks * 7); return d }
const plus = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const sum = (l) => l.reduce((a, b) => a + b, 0)
const round = (v) => Math.round(v * 10) / 10
const fail = (msg, status = 400) => { throw Object.assign(new Error(msg), { status }) }

const YOU = [95, 130, 150, 110, 85, 0, 20] // minutes
const AWAY = [3.1, 4.4, 3.8, 5.2, 2.6, 0.9, 1.5] // hours
const THERE = [1.3, 1.9, 2.1, 1.6, 1.2, 0, 0.2]
// (Each with its share of the time, and what was finished in it in a week.)
const PROJECTS = [['acme-shop', 0.46, { opened: 5, merged: 5, commits: 23, files: 61 }], ['billing-api', 0.31, { opened: 3, merged: 2, commits: 12, files: 28 }], ['docs-site', 0.15, { opened: 1, merged: 1, commits: 6, files: 17 }], ['mobile-app', 0.08, { opened: 0, merged: 0, commits: 2, files: 9 }]]
const BEFORE = { opened: 6, merged: 5, commits: 31, files: 88, stopped: 4 }
const TREND = [[14, 8.2, 9.1, 6.2], [17.5, 10.1, 8.4, 5.8], [16, 9.4, 9.8, 5.1], [21, 13.2, 8.9, 4.6], [19.5, 12, 10.2, 4.9], [24, 16.1, 9.5, 3.8], [26.5, 18.4, 9.9, 3.4], [29.8, 21.5, 9.8, 2.6]]

const LINES = { stopped: 'My agents here were stopped or turned down 6 times in a week: say what you\'re about to do before a big change.', waiting: 'Agents here waited 2.6 h for answers: ask early, and all at once.', answers: 'I answered 39 questions from agents in a week: ask only when it matters.', open: 'I had 4 action items from meetings that no agent had: offer to take them on.' }
const doneLine = (d) => `I kept an eye on this: ${d.base} a week when I began, and ${d.last} by the end.`

export function createYou({ all }) {
  const S = { on: true, since: monday(-9), how: { rate: 0.5, wpm: 40, note: 10 }, kept: all, focus: all ? { id: 'waiting', at: monday(-4), week: pad(monday(-4)), base: 4.6 } : null, away: new Set(), noted: new Set(), done: [] }

  function week(which) {
    const days = { month: 30, seven: 7 }[which] || 0 // up to today; else a week from its Monday
    const month = which === 'month'
    const from = days ? plus(new Date(new Date().setHours(0, 0, 0, 0)), 1 - days) : monday(which === 'last' ? -1 : 0)
    const wd = (from.getDay() + 6) % 7
    const today = (new Date().getDay() + 6) % 7
    const upto = (l) => days ? Array.from({ length: days }, (_, i) => (all ? l[(wd + i) % 7] * (0.55 + ((i * 7) % 11) / 20) : 0)) : l.map((v, i) => (!all || (which === 'now' && i > today) ? 0 : which === 'now' && i === today ? v / 2 : v))
    const has = S.kept && all
    const mine = upto(YOU).map(Math.round)
    const away = upto(AWAY).map((h) => h * H)
    const there = upto(THERE).map((h) => h * H)
    const ms = sum(away) + sum(there)
    const min = sum(mine)
    const part = ms / ((sum(AWAY) + sum(THERE)) * H)
    const n = (x) => Math.round(x * part)
    const done = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, n(v)]))
    const projects = PROJECTS.map(([name, k, d]) => ({ name, you: has ? Math.round(min * 0.6 * k) * MIN : 0, agents: ms * k, waiting: 2.6 * H * part * (name === 'acme-shop' ? 0.7 : 0.1), done: done(d) })).filter((x) => x.agents)
    const total = (k) => sum(projects.map((x) => x.done[k]))
    const w = {
      v: 1, from: pad(from), to: pad(plus(from, days ? days - 1 : 6)), ...(which !== 'last' ? { today: pad(new Date()) } : {}),
      you: has || all === false ? { min, daily: mine, parts: min ? { agents: n(330), chief: n(110), meetings: n(80), studio: n(45), home: n(25) } : {}, from: min ? { computer: n(440), phone: n(105), other: n(45) } : {}, kept: 'all', since: null } : { min: null, kept: 'none', since: null },
      did: has ? { computer: { messages: n(96), answers: n(14), started: n(21) }, phone: { messages: n(18), answers: n(23), started: n(4) }, other: { messages: n(7), answers: n(2) } } : null,
      agents: { ms, daily: away.map((v, i) => v + there[i]), sessions: n(31), messages: n(121), waiting: 2.6 * H * part, asks: n(17), with: sum(there), tools: ms ? [['claude', 'Claude Code', 0.66], ['codex', 'Codex', 0.27], ['gemini', 'Gemini CLI', 0.07]].map(([kind, label, k]) => ({ kind, label, ms: ms * k })) : [] },
      away: { ms: sum(away), daily: away, longest: ms ? { ms: 2.3 * H, at: new Date(+plus(from, 0) + 22.5 * H).toISOString() } : null, most: ms ? 4 : 0, typical: ms ? 2 : 0, by: 'record' },
      meetings: all ? { n: n(9), seconds: 6.5 * 3600 * part } : null, notes: n(8), dictated: { n: n(34), words: n(2600), ms: 19 * MIN * part }, screens: { n: n(3), seconds: 14 * 60 * part }, open: null,
      projects, done: { opened: total('opened'), merged: total('merged'), commits: total('commits'), files: total('files'), stopped: n(6) },
      before: days || !all ? null : { ms: 24.1 * H * part, waiting: which === 'last' ? 3.4 * H : null, done: done(BEFORE) },
    }
    return { ...w, saved: saved(w) }
  }
  // Ninety days and a year, a column a week, as far back as the year goes (server/myweeks.js over).
  function over(n) {
    const by = year().agents
    const weeks = Array.from({ length: Math.ceil(n / 7) }, (_, i) => monday(i + 1 - Math.ceil(n / 7))).map((m) => [pad(m), sum(Array.from({ length: 7 }, (_, d) => by[pad(plus(m, d))] || 0))])
    const from = Math.max(0, weeks.findIndex(([, ms]) => ms > 0))
    const has = weeks.slice(from), total = sum(has.map(([, ms]) => ms))
    const w = week('month'), k = w.agents.ms ? total / w.agents.ms : 0
    const times = (o) => Object.fromEntries(Object.entries(o).map(([x, v]) => [x, Math.round(v * k)]))
    return {
      v: 1, from: has[0][0], to: pad(new Date()), today: pad(new Date()), weekly: has.map(([d]) => d), agents: { ...w.agents, ms: total, sessions: Math.round(w.agents.sessions * k), daily: has.map(([, ms]) => ms) },
      away: { ...w.away, ms: total * 0.72, daily: has.map(([, ms]) => ms * 0.72) }, meetings: w.meetings && { n: Math.round(w.meetings.n * k), seconds: w.meetings.seconds * k },
      done: times(w.done), projects: w.projects.map((p) => ({ ...p, agents: p.agents * k, done: times(p.done) })),
    }
  }
  // As server/mynumbers.js saved works it out.
  function saved(w) {
    const agents = { ms: w.agents.ms, rate: S.how.rate, with: w.agents.with, saved: Math.max(0, w.agents.ms * S.how.rate - w.agents.with) }
    const dictation = { words: w.dictated.words, wpm: S.how.wpm, ms: w.dictated.ms, saved: Math.max(0, (w.dictated.words / S.how.wpm) * MIN - w.dictated.ms) }
    const notes = { n: w.notes, each: S.how.note, saved: w.notes * S.how.note * MIN }
    return { enough: w.agents.ms >= H || w.notes > 0, ms: agents.saved + dictation.saved + notes.saved, agents, dictation, notes }
  }
  // A year of days, the last two weeks' as the weeks above have them.
  function year() {
    const out = { agents: {}, you: {}, meetings: {}, tokens: {} }
    if (!all) return out
    for (let i = 364; i >= 0; i--) {
      const d = plus(new Date(), -i), k = pad(d), wd = (d.getDay() + 6) % 7
      const s = 0.35 + 0.65 * ((364 - i) / 364), r = ((i * 7919) % 97) / 97 // more as the year goes on, no two weeks alike
      if (r < 0.08 || (wd > 4 && r < 0.6)) continue
      if (i > 13) { if (i < 70) { out.agents[k] = (AWAY[wd] + THERE[wd]) * H * s * (0.5 + r); if (S.kept) out.you[k] = Math.max(10, YOU[wd]) * MIN * s * (0.5 + r) } } else if (i) { out.agents[k] = (AWAY[wd] + THERE[wd]) * H; if (S.kept && YOU[wd]) out.you[k] = YOU[wd] * MIN }
      if (wd < 5 && r > 0.25) out.meetings[k] = (0.5 + r * 2) * H
      out.tokens[k] = Math.round((AWAY[wd] + THERE[wd]) * 9e6 * s * (0.4 + r))
    }
    return out
  }
  function view() {
    const last = week('last')
    const weeks = S.kept && all ? TREND.map(([agents, away, you, waiting], i) => ({ from: pad(monday(i - TREND.length)), agents, away, waiting, you, merged: 2 + Math.round(i * 0.8), opened: 3 + Math.round(i * 0.8), commits: 14 + i * 4, remote: round(you * 0.25), meetings: round(5 + (i % 3)), dictated: 900 + i * 240, saved: round(agents * 0.24 + 3) })) : []
    const offered = all ? [
      { id: 'waiting', value: 2.6, act: 'notifications', up: false, asks: 17, project: 'acme-shop' },
      { id: 'answers', value: 39, act: 'access', up: false, project: null },
      { id: 'open', value: 4, act: 'todos', up: false, project: null },
    ].filter((s) => s.id !== S.focus?.id && !S.away.has(s.id)).map((s) => ({ ...s, week: last.from, last: true, kept: S.noted.has(s.id), line: { text: LINES[s.id], project: s.project } })) : []
    const f = S.focus
    const since = f ? weeks.filter((w) => w.from > f.week && w[f.id] != null).map((w) => ({ from: w.from, value: w[f.id] })) : []
    const end = since.at(-1)?.value
    return {
      may: { change: true, off: true, keepFirst: false, app: true, computer: 'Studio Mac' }, trouble: [],
      updating: false, year: year(), record: status(), last, now: week('now'), month: week('month'), spans: { 7: week('seven'), 30: week('month'), 90: over(90), 365: over(365) }, how: S.how, weeks, better: offered,
      focus: f && { id: f.id, at: f.at.toISOString(), base: f.base, up: false, act: { waiting: 'notifications', answers: 'access', open: 'todos' }[f.id], weeks: since, now: null, better: end == null || end === f.base ? null : end < f.base, same: end === f.base },
      done: S.done.filter((d) => !d.kept).slice(-1).map((d) => ({ ...d, line: { text: doneLine(d), project: null } })),
    }
  }
  const status = () => ({ on: S.on, since: S.since.toISOString(), failed: null, why: null })
  const value = { waiting: 2.6, answers: 39, open: 4 }
  return {
    view,
    computers: () => ({ computers: all ? [{ id: 'laptop', name: 'MacBook Air', state: 'offline' }] : [] }),
    record: (on) => { S.on = on === true; return status() },
    clear: () => { Object.assign(S, { kept: false, since: new Date(), focus: null, done: [] }); S.away.clear(); return status() },
    how: (b) => { const n = (v, min, max, is) => (Number.isFinite(v) && v >= min && v <= max ? v : is); S.how = { rate: [0.5, 1, 2].includes(b?.rate) ? b.rate : S.how.rate, wpm: n(b?.wpm, 10, 150, S.how.wpm), note: n(b?.note, 0, 120, S.how.note) }; return { how: S.how } },
    focus: (id) => { if (!(id in value)) fail('That suggestion isn\'t there any more', 404); S.focus = { id, at: new Date(), week: pad(monday(-1)), base: value[id] }; return view() },
    end: (done) => { const v = view().focus; if (done && v) S.done.push({ id: v.id, at: v.at, base: v.base, last: v.weeks.at(-1)?.value ?? null }); if (v) S.away.add(v.id); S.focus = null; return view() },
    notNow: (id) => { S.away.add(id); return view() },
    remember: ({ id, done } = {}) => {
      const d = done && S.done.find((x) => x.id === id && x.at === done)
      if (d) d.kept = true; else S.noted.add(id)
      const text = d ? doneLine(d) : LINES[id] || fail('That isn\'t there any more', 404)
      return { ...view(), remembered: { ...(['waiting', 'stopped'].includes(id) && !d ? { project: id === 'waiting' ? 'acme-shop' : 'billing-api' } : { about: true }), text } }
    },
  }
}

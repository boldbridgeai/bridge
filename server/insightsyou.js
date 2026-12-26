// Insights › You, over the API: your own time and what's made of it (mytime.js the record, mynumbers.js
// the counting, myweeks.js the weeks kept, mycoach.js the suggestions and your focus).
//
// Who may: Bridge AI's own page only. A window or browser tab here, a phone paired here (the relay
// proving it), and another of your computers for a page of its own (it marks one: machines.js
// PAGE_ROUTES, and the relay proves which computer it is). Never a program with only the key, the Chief
// of Staff's bin/bridge, an agent, a helper, or a web page (guard.js, apiauth.js). One route answers
// another of your computers itself: its agents' hours in a week, as its summary says its agents.
import * as insights from './insights.js'
import * as mytime from './mytime.js'
import * as myweeks from './myweeks.js'
import * as coach from './mycoach.js'
import { figure, saved } from './mynumbers.js'
import * as projMemory from './projmemory.js'
import * as projects from './projects.js'
import { projectAt } from './agentnote.js'

const fail = (message, status, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })
const TREND = ['agents', 'away', 'waiting', 'you', 'remote', 'meetings', 'dictated']

// A week as the page takes it: projects and spaces by name (two folders of one name are one, as in
// Your Week), yours beside your agents', the most first; no folder leaves this computer.
function shown(w, spaces, how) {
  const by = (yours, theirs, nameOf) => {
    const all = new Map()
    const put = (o, k, to) => { for (const [id, v] of Object.entries(o || {})) { const name = id ? nameOf(id) : null; const x = all.get(name) || { name, you: 0, agents: 0 }; x[k] += to(v); all.set(name, x) } }
    put(yours, 'you', (m) => m * 60000)
    put(theirs, 'agents', (ms) => ms)
    return [...all.values()].sort((a, b) => (a.name === null) - (b.name === null) || b.you + b.agents - a.you - a.agents)
  }
  const { places, spaces: ys, ...you } = w.you
  const { places: ap, spaces: as, waitPlaces, tools, ...agents } = w.agents
  return {
    ...w, you,
    agents: { ...agents, tools: Object.entries(tools).map(([kind, ms]) => ({ kind, label: insights.labelOf(kind), ms })) },
    projects: by(places, ap, insights.placeName),
    // (A space closed since has no name to show: together, last.)
    spaces: by(ys, as, (id) => spaces.get(id) || null),
    saved: saved(w, how),
  }
}

// o: whereFrom(req, { page }) -> 'computer' | 'phone' | 'other' | null, itself(req): another of your
// computers itself, or null; fromOlder(req): the computer a page came through without its mark;
// agentAt(pane); spaces(): Map id -> name; can(): what works here (mycoach.js); machines: { list(req),
// ask(id, u) }; about: { shared(), sameAsShared(), approve(), canKeep(req), add(line) }.
export function routes(app, wrap, o) {
  const yours = (req) => {
    const from = o.whereFrom(req, { page: true })
    if (from) return from
    const old = o.fromOlder(req)
    if (old) throw fail(`Update Bridge AI on ${old} to see this from there.`, 403, 'older')
    throw fail('Your own time is only for Bridge AI\'s own pages: open Insights in Bridge AI.', 403, 'page')
  }
  const week = (req) => (req.query.week === 'now' ? 'now' : 'last')
  async function view() {
    const [b, can, spaces] = await Promise.all([myweeks.both(), o.can(), o.spaces()])
    const y = myweeks.yours()
    return {
      record: mytime.status(), last: shown(b.last, spaces, y.how), now: shown(b.now, spaces, y.how), how: y.how,
      // (Each week that's over, from the first with anything in it: Over time.)
      weeks: b.past.slice(-12).map((w) => ({ from: w.from, ...Object.fromEntries([...TREND, 'saved'].map((k) => [k, figure(w, k, y.how)])) })),
      better: coach.suggest(b, can, y).map(({ project, ...s }) => ({ ...s, project: project && keepable(project.dir) ? project.name : null, kept: !!y.kept[s.id] })),
      focus: coach.progress(b, can, y),
      done: y.done.filter((d) => !d.kept && d.last != null && Date.now() - Date.parse(d.ended) < 28 * 864e5).slice(-1).map(({ id, at, base, last }) => ({ id, at, base, last })),
    }
  }
  // One of your projects, so it can have memory.
  const keepable = (dir) => { try { return !!projects.projectOfDir(dir) } catch { return false } }

  // A minute of you (src/activeTime.js): the part of the page, and the agent you were on. Its folder and
  // space are looked up here, never taken from the page.
  app.post('/api/insights/here', wrap(async (req) => {
    const from = yours(req)
    if (!mytime.status().on) return { on: false }
    const b = req.body && typeof req.body === 'object' ? req.body : {}
    const a = typeof b.pane === 'string' && b.pane.length < 200 ? await o.agentAt(b.pane).catch(() => null) : null
    return mytime.here({ from, area: a?.chief ? 'chief' : a ? 'agents' : typeof b.area === 'string' ? b.area : null, place: a && !a.chief && !a.plainChat && !a.cloud ? insights.folderOf(a.cwd) : null, space: a?.workspaceId ?? null })
  }))
  app.get('/api/insights/you', wrap(async (req) => { yours(req); return view() }))
  // This computer's agents in a week, for another of yours: hours, tools and projects' names.
  app.get('/api/insights/you/agents', wrap(async (req) => {
    if (!o.itself(req)) yours(req)
    const w = shown(await myweeks.oneWeek(week(req)), new Map(), null)
    return { from: w.from, to: w.to, ms: w.agents.ms, sessions: w.agents.sessions, away: w.away.ms, tools: w.agents.tools, projects: w.projects.filter((p) => p.name && p.agents > 0).slice(0, 5).map((p) => ({ name: p.name, ms: p.agents })) }
  }))
  // Your other computers' agents in the same week, each asked now: one that's off, or older than this,
  // says so rather than counting as none.
  app.get('/api/insights/you/computers', wrap(async (req) => {
    yours(req)
    const num = (x) => (Number.isFinite(x) && x >= 0 ? Math.min(x, 1e11) : 0)
    const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '')
    const list = (x) => (Array.isArray(x) ? x.slice(0, 12) : [])
    const computers = await Promise.all(o.machines.list(req).map(async ({ id, name }) => {
      try {
        const r = await o.machines.ask(id, `/api/insights/you/agents?week=${week(req)}`)
        if (!r || !Number.isFinite(r.ms)) throw fail('Not found', 404)
        return { id, name, state: 'ok', from: str(r.from, 10), ms: num(r.ms), sessions: num(r.sessions), away: num(r.away), tools: list(r.tools).map((t) => ({ kind: str(t?.kind, 40), label: str(t?.label, 60), ms: num(t?.ms) })), projects: list(r.projects).map((p) => ({ name: str(p?.name, 120), ms: num(p?.ms) })) }
      } catch (e) {
        const state = e.code === 'offline' ? 'offline' : e.status === 404 || /^(Not found|.*answered 404)$/.test(e.message) ? 'older' : 'failed'
        return { id, name, state, ...(state === 'failed' ? { why: str(e.message, 200) } : {}) }
      }
    }))
    return { computers }
  }))
  app.post('/api/insights/you/record', wrap((req) => {
    yours(req)
    if (typeof req.body?.on !== 'boolean') throw fail('Say on or off', 400)
    return mytime.setOn(req.body.on)
  }))
  // The record, every week's totals, your focus and what you put away: deleted for good.
  app.delete('/api/insights/you/record', wrap((req) => { yours(req); const r = mytime.clear(); myweeks.clear(); return r }))
  app.post('/api/insights/you/how', wrap((req) => {
    yours(req)
    const b = req.body || {}
    const is = myweeks.yours().how
    return { how: myweeks.save({ how: { rate: b.rate ?? is.rate, wpm: b.wpm ?? is.wpm, note: b.note ?? is.note } }) && myweeks.yours().how }
  }))
  app.post('/api/insights/you/focus', wrap(async (req) => { yours(req); await coach.workOn(String(req.body?.id || ''), await o.can()); return view() }))
  app.post('/api/insights/you/focus/end', wrap(async (req) => { yours(req); await coach.endFocus({ done: req.body?.done === true }, await o.can()); return view() }))
  app.post('/api/insights/you/not-now', wrap(async (req) => { yours(req); coach.notNow(String(req.body?.id || '')); return view() }))
  // Remember This: one line, pressed by you. About one project, it's proposed to that project's memory
  // (To Keep, where you keep or drop it); about how you work, it's added to About You. While your agents
  // are given About You, only from the app's window or a kept phone, as changing it is (BR-303).
  app.post('/api/insights/you/remember', wrap(async (req) => {
    yours(req)
    const what = { id: String(req.body?.id || ''), done: req.body?.done ? String(req.body.done) : null }
    const line = await coach.lineFor(what, await o.can())
    const p = line.project && keepable(line.project.dir) ? projectAt(line.project.dir, { make: true }) : null
    let to
    if (p) {
      const r = projMemory.propose({ scope: `p.${p.id}`, type: 'fact', title: line.text, body: '', source: `insights:${insights.day(Date.now())}`, why: 'Remember This, from Insights', by: { kind: 'insights', name: 'Insights' } })
      if (r.refused) throw fail(r.refused, 422)
      to = { project: p.name }
    } else {
      if (o.about.shared() && !o.about.canKeep(req)) throw fail('About You is shared with your agents, so it\'s changed in Bridge AI\'s own window on this computer, or from your phone.', 403, 'window')
      // (Given to your agents too only when what they had was About You as it stood: a change of it
      // you haven't looked at waits in To Keep, this line with it.)
      const same = o.about.sameAsShared()
      await o.about.add(line.project ? coach.LINES[what.id](line.project.value) : line.text)
      if (same) o.about.approve()
      to = { about: true }
    }
    coach.remembered(what)
    return { ...(await view()), remembered: { ...to, text: line.text } }
  }))
}

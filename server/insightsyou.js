// Insights › Overview, over the API: what your agents finished, your own time and what's made of them
// (mytime.js the record, made.js what was finished, mynumbers.js the counting, myweeks.js the weeks kept, mycoach.js the suggestions and your focus).
//
// Who may see it: Bridge AI's own page only. A window or browser tab here, a phone paired here (the
// relay proving it), and another of your computers for a page of its own (it marks one: machines.js
// PAGE_ROUTES, and the relay proves which computer it is). Not a program with only the key, the Chief
// of Staff's bin/bridge, an agent asking with its own, a helper, or a web page (guard.js, apiauth.js).
// That's what this API gives out, and no more than that: the files are yours, so a program running as
// you, an agent among them, can read them, as it can the rest of your files (PRIVACY.md says so).
//
// Who may turn the record on, delete it, set your focus or have a line remembered: a person at this
// computer's own window, or on a phone it keeps, as only they may delete a meeting or keep memory
// (o.person); not a browser tab or another computer's page, nor while an agent has this screen with
// nobody at it. With no app on this computer (npm start, the CLI, Docker: windowkey.js none) nothing
// tells its window from its page, so there the page may too. Turning the record off is any page's of
// this computer's, or a phone's, whatever has the screen: it only ever keeps less. The page is told
// (may), so it says where the rest is done instead.
//
// One route answers another of your computers itself: its agents' hours and sessions in a week, by tool
// and project name, which is what's shown there.
import * as insights from './insights.js'
import * as mytime from './mytime.js'
import * as myweeks from './myweeks.js'
import * as coach from './mycoach.js'
import { figure, saved } from './mynumbers.js'
import { totals } from './made.js'
import * as projMemory from './projmemory.js'
import * as projects from './projects.js'
import * as findings from './findings.js'
import * as report from './report.js'
import * as sides from './sides.js'
import { written, sentences } from './written.js'
import { projectAt } from './agentnote.js'

const fail = (message, status, code) => Object.assign(new Error(message), { status, ...(code ? { code } : {}) })
const TREND = ['merged', 'opened', 'commits', 'agents', 'away', 'waiting', 'you', 'remote', 'meetings', 'dictated']

// A week as the page takes it: projects by name (two folders of one name are one), each with your agents'
// time and yours, what was finished in it and how long agents waited there, the most first; no folder
// leaves this computer.
function shown(w, how) {
  const by = () => {
    const all = new Map()
    const put = (o, to) => { for (const [id, v] of Object.entries(o || {})) { const name = id ? insights.placeName(id) : null; if (!all.has(name)) all.set(name, { name, you: 0, agents: 0, waiting: 0, done: { opened: 0, merged: 0, commits: 0, files: 0 } }); to(all.get(name), v) } }
    put(w.you.places, (x, m) => { x.you += m * 60000 })
    put(w.agents.places, (x, ms) => { x.agents += ms })
    put(w.agents.waitPlaces, (x, ms) => { x.waiting += ms })
    put(w.done?.places, (x, v) => { ['opened', 'merged', 'commits', 'files'].forEach((k, i) => { x.done[k] += v[i] }) })
    return [...all.values()].sort((a, b) => (a.name === null) - (b.name === null) || b.you + b.agents - a.you - a.agents)
  }
  const { places, spaces: ys, ...you } = w.you
  const { places: ap, spaces: as, waitPlaces, tools, ...agents } = w.agents
  return {
    ...w, you, done: totals(w.done),
    agents: { ...agents, tools: Object.entries(tools).map(([kind, ms]) => ({ kind, label: insights.labelOf(kind), ms })) },
    projects: by(),
    saved: saved(w, how),
  }
}

// o: whereFrom(req, { page }) -> 'computer' | 'phone' | 'other' | null, itself(req): another of your
// computers itself, or null; fromOlder(req): the computer a page came through without its mark;
// agentAtIt(from): an agent has this screen, so what's done in its window may not be you; person(req,
// { look }) -> 'window' | 'phone' | null; noApp(): resolves whether this computer has no app to prove a
// window's its; through(req): it comes through another of your computers; keepFirst(req): a phone here
// not kept yet; thisName();
// ai: who writes the report and how they're asked (report.js setup); people(): names Bridge AI knows;
// agentAt(pane); can(): what works here (mycoach.js); machines: { list(req),
// ask(id, u) }; tokens(): each day's, { days, updating }; about: { shared(), sameAsShared(), approve(), canKeep(req), text(), add(line), change(from, to) }.
export function routes(app, wrap, o) {
  const yours = (req) => {
    const from = o.whereFrom(req, { page: true })
    if (from) return from
    const old = o.fromOlder(req)
    if (old) throw fail(`Update Bridge AI on ${old} to see this from there.`, 403, 'older')
    throw fail('Your own time is only for Bridge AI\'s own pages: open Insights in Bridge AI.', 403, 'page')
  }
  // What only you may do: refused with where it's done.
  const refuse = (req, noApp) => {
    throw fail(o.keepFirst(req) ? `Keep this phone in Bridge AI on ${o.thisName()} first: only you can do that, there or on a phone it keeps.`
      : noApp ? `Only you can do that: in Bridge AI on ${o.thisName()} itself, or on a phone paired with it. Not from another computer, a program or an agent.`
        : `Only you can do that: in the Bridge AI app on ${o.thisName()}, or on a phone paired with it. Not from a browser tab, another computer, a program or an agent.`, 403, 'person')
  }
  // Its own page, with no app here to ask for more: this computer's, or a phone's that isn't New.
  const pageMay = (req, noApp) => noApp && ['computer', 'phone'].includes(o.whereFrom(req, { page: true })) && !o.through(req) && !o.keepFirst(req)
  const person = async (req) => {
    if (o.person(req)) return
    yours(req)
    const noApp = await o.noApp()
    if (!pageMay(req, noApp)) refuse(req, noApp)
  }
  const mayOf = (req, noApp) => ({ change: !!o.person(req, { look: true }) || pageMay(req, noApp), off: offMay(req), keepFirst: o.keepFirst(req), app: !noApp, computer: o.thisName() })
  // Turning the record off.
  const offMay = (req) => !!o.person(req, { look: true }) || ['computer', 'phone'].includes(o.whereFrom(req, { page: true }))
  // Each line Remember This was shown with, and where it goes: what's kept is one of these, as it was
  // shown, whatever the numbers have come to since.
  const shownLines = new Map()
  const keyOf = (id, done, text) => JSON.stringify([id, done || null, text])
  const offer = (id, done, line) => {
    const k = keyOf(id, done, line.text)
    shownLines.delete(k)
    shownLines.set(k, line)
    if (shownLines.size > 200) shownLines.delete(shownLines.keys().next().value)
    return { text: line.text, project: line.project?.name || null }
  }
  const week = (req) => (req.query.week === 'now' ? 'now' : 'last')
  // Which side of your work a page is on (sides.js): what it asks for, else the one you use most.
  const sideOf = (req) => report.sideOf(req.query.side ? String(req.query.side) : null)
  const usual = (side) => sides.usual() === side.id
  async function view(req) {
    // (What's open is counted once for all of it.)
    const [can, noApp] = await Promise.all([o.can(), o.noApp()])
    const b = await myweeks.both(Date.now(), { open: can.open, soon: true })
    const y = coach.settle(b, can, myweeks.yours())
    const record = mytime.status()
    const tokens = o.tokens()
    // (With Meeting Insights off, none of a week kept while it was on either.)
    const show = (w) => ({ ...shown(w, y.how), ...(b.met ? {} : { meetings: null }) })
    // (With more than one side, the numbers under the report are its own side's, as far back as the logs go;
    // the weeks kept are every account's together, and so is what's worked out from those.)
    const all = sides.sides(), side = sideOf(req), split = all.length > 1
    const sorted = split && insights.whose(all)
    const own = split ? myweeks.only(b, (s) => sorted(s) === side.id, { met: usual(side) }) : b
    const there = split && new Set(own.all.sessions.map((s) => insights.placeName(s.cwd)))
    const ours = (w) => { const x = show(w); return split ? { ...x, projects: x.projects.filter((p) => there.has(p.name)), ...(usual(side) ? {} : { meetings: null }) } : x }
    return {
      ...(split ? { side: side.id } : {}),
      // change: all of it, off: turning the record off; app: there's one here, to say it's done in.
      may: mayOf(req, noApp),
      trouble: [...(record.why ? [{ what: 'record', why: record.why, ...(record.code ? { code: record.code } : {}) }] : []), ...myweeks.trouble()],
      updating: myweeks.updating() || tokens.updating, year: { ...myweeks.year(b), tokens: tokens.days }, record, last: show(b.last), now: show(b.now), month: ours(myweeks.month(own)), spans: Object.fromEntries(Object.entries(myweeks.over(own, undefined, { short: split })).map(([k, w]) => [k, ours(w)])), how: y.how,
      // (Each week that's over, from the first with anything in it: Over time.)
      weeks: b.past.slice(-12).map((w) => ({ from: w.from, ...Object.fromEntries([...TREND, 'saved'].map((k) => [k, k === 'meetings' && !b.met ? null : figure(w, k, y.how)])) })),
      better: coach.suggest(b, can, y).map((s) => ({ ...s, project: s.project?.name || null, ...(s.act === 'rule' ? { memory: can.memoryOf(s.project.dir) } : {}), n: s.project?.value ?? null, kept: !!y.kept[s.id], line: offer(s.id, null, coach.lineOf(s, keepable)) })),
      focus: coach.progress(b, can, y),
      done: y.done.filter((d) => !d.kept && d.last != null && Date.now() - Date.parse(d.ended) < 28 * 864e5).slice(-1).map(({ id, at, base, last }) => ({ id, at, base, last, line: offer(id, at, coach.doneLine({ id, base, last })) })),
    }
  }
  // One of your projects, so it can have memory.
  const keepable = (dir) => { try { return !!projects.projectOfDir(dir) } catch { return false } }

  // A minute of you (src/activeTime.js): the part of the page, and the agent you were on. Its folder and
  // space are looked up here, never taken from the page.
  app.post('/api/insights/here', wrap(async (req) => {
    const from = yours(req)
    const { on, why } = mytime.status()
    if (!on) return { on: why === 'unread' ? null : false } // (null: asked again in a minute)
    if (o.agentAtIt(from)) return { on: true, counted: false }
    const b = req.body && typeof req.body === 'object' ? req.body : {}
    const a = typeof b.pane === 'string' && b.pane.length < 200 ? await o.agentAt(b.pane).catch(() => null) : null
    return mytime.here({ from, area: a?.chief ? 'chief' : a ? 'agents' : typeof b.area === 'string' ? b.area : null, place: a && !a.chief && !a.plainChat && !a.cloud ? insights.folderOf(a.cwd) : null, space: a?.workspaceId ?? null })
  }))
  app.get('/api/insights/you', wrap(async (req) => { yours(req); return view(req) }))
  // This computer's agents in a week, for another of yours: hours, sessions, hours by tool, and the names
  // of the projects they were most in. Not when you were away: that would say when you were here.
  app.get('/api/insights/you/agents', wrap(async (req) => {
    if (!o.itself(req)) yours(req)
    const w = shown(await myweeks.agentsWeek(week(req)), null)
    return { from: w.from, to: w.to, ms: w.agents.ms, sessions: w.agents.sessions, tools: w.agents.tools, projects: w.projects.filter((p) => p.name && p.agents > 0).slice(0, 5).map((p) => ({ name: p.name, ms: p.agents })) }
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
        return { id, name, state: 'ok', from: str(r.from, 10), ms: num(r.ms), sessions: num(r.sessions), tools: list(r.tools).map((t) => ({ kind: str(t?.kind, 40), label: str(t?.label, 60), ms: num(t?.ms) })), projects: list(r.projects).map((p) => ({ name: str(p?.name, 120), ms: num(p?.ms) })) }
      } catch (e) {
        const state = e.code === 'offline' ? 'offline' : e.status === 404 || /^(Not found|.*answered 404)$/.test(e.message) ? 'older' : 'failed'
        return { id, name, state, ...(state === 'failed' ? { why: str(e.message, 200) } : {}) }
      }
    }))
    return { computers }
  }))
  app.post('/api/insights/you/record', wrap(async (req) => {
    const on = req.body?.on
    if (on !== false) await person(req)
    else if (!offMay(req)) { yours(req); refuse(req, await o.noApp()) }
    if (typeof on !== 'boolean') throw fail('Say on or off', 400)
    const was = mytime.status().on
    const now = mytime.setOn(on)
    // (What was said to agents is kept as this record is: none of it from before, off or on again.)
    if (now.on !== was) forgetSaid()
    return now
  }))
  // The record, every week's totals, your focus and what you put away, what was said to agents and what
  // was found in it, and the report with the notes it's written from: deleted for good. Each whatever
  // happens to the others: one that can't be deleted just now is said once the rest are gone.
  app.delete('/api/insights/you/record', wrap(async (req) => {
    await person(req)
    let failed = null
    for (const gone of [forgetSaid, () => mytime.clear(), () => myweeks.clear(), () => shownLines.clear()]) { try { gone() } catch (e) { failed ||= e } }
    if (failed) throw failed
    return mytime.status()
  }))
  app.post('/api/insights/you/how', wrap((req) => {
    yours(req)
    const b = req.body || {}
    const is = myweeks.yours().how
    return { how: myweeks.save({ how: { rate: b.rate ?? is.rate, wpm: b.wpm ?? is.wpm, note: b.note ?? is.note } }) && myweeks.yours().how }
  }))
  // ---------- The findings (findings.js), for all three tabs ----------
  // What was found last is given at once, and looked for again behind it when it's a minute old or the
  // logs have been read since: from the logs as they were last read (insights.js scan), which are read
  // again at their own pace. The first time of all there's nothing to give yet: it says so, and the page
  // asks again. What a rule goes in and what it says is this page's to show first; where is worked out here.
  let round = 0 // (one more each time it's deleted: what was being worked out then isn't kept)
  const going = new Map() // side -> the look under way there
  function forgetSaid() { round++; try { insights.forgetWords() } finally { try { findings.forget() } finally { report.forget() } } }
  const notesOf = (a) => a.notes.flatMap(({ memory, note }) => { try { const n = projMemory.notes(`p.${memory}`).find((x) => x.id === note); return n ? [{ scope: `p.${memory}`, id: note, title: n.title }] : [] } catch { return [] } })
  const noteOf = (a) => {
    try {
      if (a.notes) return notesOf(a)[0]?.title || null
      return a.rule && o.about.text().includes(a.rule) ? a.rule : null
    } catch { return null }
  }
  // What's written already where a rule would go: an agent's instructions there, its project's memory and
  // About You, as sentences, each place looked at once; null where that can't be looked at.
  const readsNow = () => {
    const seen = new Map()
    return (dir) => {
      if (!seen.has(dir)) seen.set(dir, (async () => {
        const texts = await written(dir)
        if (!texts) return null
        const p = dir && projectAt(dir)
        const kept = p ? projMemory.notes(`p.${p.id}`).flatMap((n) => [n.title, n.body]) : []
        return sentences([...texts, ...kept.filter(Boolean), o.about.text()])
      })().catch(() => null))
      return seen.get(dir)
    }
  }
  const isProject = (dir) => (projects.cantBe(dir) ? null : keepable(dir))
  const look = async (side) => {
    const r = round
    // (Read over a day ago, as after a holiday, it says nothing of now: the logs are read first, and
    // what was found last stays on the page meanwhile.)
    const old = insights.readAt() !== null && Date.now() - insights.readAt() > 864e5
    const [s, meetings, can] = await Promise.all([insights.scan({ last: !old }), o.meetings(), o.can()])
    const { on, from } = insights.words()
    const all = sides.sides(), at = insights.whose(all)
    const mine = all.length > 1 ? s.sessions.filter((x) => at(x) === side.id) : s.sessions
    const out = await findings.find({ side: side.id, wordsFrom: from, sessions: mine, meetings: usual(side) ? meetings : null, can, away: myweeks.yours().away, earlier: myweeks.earlier(Date.now() - 30 * 864e5), words: on, reads: readsNow(), rule: noteOf, project: isProject })
    if (r !== round) return look(side)
    return findings.keep({ at: Date.now(), scan: s.at, ...out }, side.id)
  }
  const again = (side) => { if (!going.has(side.id)) going.set(side.id, look(side).catch((e) => { trouble = e.message; throw e }).then((x) => { trouble = null; return x }).finally(() => { going.delete(side.id) })); return going.get(side.id) }
  let trouble = null
  // (Pressed: what it changed is in the answer, so one already under way is waited for first.)
  const afresh = async (side) => { await going.get(side.id)?.catch(() => {}); return given(await again(side), side) }
  // (away: what Not Now put away, so a report written before doesn't bring it up either.)
  const away = () => { const today = insights.day(new Date()); return Object.entries(myweeks.yours().away).filter(([, until]) => until > today).map(([k]) => k) }
  // (Meeting Insights turned off since: nothing from a meeting, though the last look had some.)
  const given = (k, side) => findings.noFiles({ list: k ? (o.met() ? k.list : k.list.filter((f) => f.tab !== 'meetings')) : null, work: k?.work || [], basis: k?.basis ? { ...k.basis, ...(o.met() ? {} : { meetings: 0 }) } : null, away: away(), updating: going.has(side.id) || insights.updating(), ...(trouble && !k ? { trouble } : {}) })
  const last = (side) => { const k = findings.kept(side.id); return k && k.basis?.words === insights.words().on ? k : null }
  // (One the report leans on is there for as long as the report is.)
  const at = (req) => { const [id, key] = [String(req.body?.id || ''), String(req.body?.key || '')]; const side = sideOf(req); const f = (last(side)?.list || []).find((x) => x.id === id && x.key === key) || report.kept(side.id)?.findings?.[`${id}:${key}`]; if (!f) throw fail('That isn\'t here any more', 404); return f }
  app.get('/api/insights/findings', wrap(async (req) => {
    yours(req)
    const side = sideOf(req)
    const k = last(side)
    if (!k || Date.now() - k.at > 60_000 || k.scan !== insights.readAt()) {
      const g = again(side)
      g.catch((e) => console.log(`Insights: what's worth telling couldn't be worked out: ${e.name}`))
      if (!k) await Promise.race([g.catch(() => {}), new Promise((go) => setTimeout(go, 1500))])
    }
    return given(last(side), side)
  }))
  // ---------- The report (report.js) ----------
  // Written when you ask, and read back from what's kept: opening it asks no model anything.
  report.setup({
    ai: o.ai, met: o.met, meetings: o.meetings, people: o.people, places: isProject, there: (dir) => readsNow()(dir),
    found: async (id) => { const side = report.sideOf(id); await going.get(side.id)?.catch(() => {}); return again(side) },
    titles: async (dir) => { try { const p = projectAt(dir); return p ? projMemory.notes(`p.${p.id}`).map((n) => n.title).filter(Boolean) : [] } catch { return [] } },
  })
  // may: whether starting one is this page's to do, and where it's done if not (as for the record, above).
  const story = async (req) => { const side = sideOf(req).id; return { ...(await report.view({ side, acted: findings.actedOn(side) })), may: mayOf(req, await o.noApp()) } }
  app.get('/api/insights/story', wrap(async (req) => { yours(req); return story(req) }))
  // Which models would write one, and about how many tokens they'd be given (?who=: with that one).
  app.get('/api/insights/story/plan', wrap(async (req) => { yours(req); return report.plan(req.query.who ? String(req.query.who) : null, { side: sideOf(req).id }) }))
  // Only you: it gives a model your words, and spends its tokens. (Not a program with the key, nor a
  // browser tab, which any program here could pass for.) who: the model that writes it, takes: the one that
  // takes the notes, and places: where each runs, as the page showed them; none: the last report's own.
  app.post('/api/insights/story', wrap(async (req) => {
    await person(req)
    const as = (x) => (x ? String(x).slice(0, 300) : null), at = req.body?.places
    const placesIn = (x) => (x && typeof x === 'object' ? { writes: as(x.writes), takes: as(x.takes), sides: as(x.sides) } : null)
    await report.begin({ who: as(req.body?.who), takes: as(req.body?.takes), places: placesIn(at), side: sideOf(req).id })
    o.counted?.()
    return story(req)
  }))
  app.post('/api/insights/story/stop', wrap(async (req) => { yours(req); report.stop(sideOf(req).id); return story(req) }))
  // Kept up to date each week by itself (only you turn that on), or not; asked: it was asked about, so it
  // isn't again.
  app.post('/api/insights/story/weekly', wrap(async (req) => {
    if (req.body?.on === true) await person(req); else yours(req)
    report.choice({ side: sideOf(req).id, weekly: req.body?.on, asked: req.body?.asked })
    return story(req)
  }))
  // A write-up from before the report was one, as it was written.
  app.get('/api/insights/story/old', wrap((req) => { yours(req); const r = report.old(); if (!r) throw fail('That write-up isn\'t here any more', 404); return r }))
  // Looked for again now: after something done about one here (an action item handed on).
  app.post('/api/insights/findings/again', wrap(async (req) => { yours(req); return afresh(sideOf(req)) }))
  app.post('/api/insights/findings/not-now', wrap(async (req) => {
    yours(req)
    const f = at(req)
    const until = insights.day(insights.plusDays(new Date(), 28))
    myweeks.save({ away: { ...myweeks.yours().away, [`${f.id}:${f.key}`]: until } })
    return afresh(sideOf(req))
  }))
  // About You, changed by a press here. (Given to your agents too only when what they had was About You as
  // it stood: a change of it you haven't looked at waits in To Keep, this one with it.)
  const inAbout = async (req, change) => {
    if (o.about.shared() && !o.about.canKeep(req)) throw fail(await o.noApp() ? `About You is shared with your agents, so it's changed only from a phone paired with ${o.thisName()}.` : 'About You is shared with your agents, so it\'s changed in Bridge AI\'s own window on this computer, or from your phone.', 403)
    const same = o.about.sameAsShared()
    await change()
    if (same) o.about.approve()
  }
  // Saved as a rule, or one saved from here changed: kept at once, as it's your own press and your own words.
  app.post('/api/insights/findings/rule', wrap(async (req) => {
    await person(req)
    const f = at(req), side = sideOf(req)
    if (!['told', 'asked', 'helped'].includes(f.id)) throw fail('There\'s no rule in that one', 400)
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!text) throw fail('Say what the rule is', 400)
    const from = projMemory.canKeep(req)
    const when = new Date().toISOString()
    let to
    if (f.id === 'helped') {
      const a = findings.actedOn(side.id).find((x) => x.at === f.at)
      const is = a && noteOf(a)
      if (!is) throw fail('That rule isn\'t there any more, so nothing was changed.', 409)
      if (a.notes) {
        const all = notesOf(a)
        for (const n of all) projMemory.edit(n.scope, n.id, { title: text }, { from })
        to = { projects: all.map((n) => projMemory.nameOf(n.scope)), memory: all[0].scope.slice(2) }
      } else { await inAbout(req, () => o.about.change(is, text)); to = { about: true } }
      findings.noteActed({ ...a, rule: text, at: when, marks: f.marks }, a.at)
      return { ...(await afresh(side)), saved: { ...to, text, changed: true } }
    }
    const places = f.places || (f.where ? [f.where] : [])
    const kept = await keepRule(req, places, text, from)
    const { notes } = kept
    findings.noteActed({ ...(side.id === sides.MAIN ? {} : { side: side.id }), id: f.id, key: f.key, text: f.id === 'asked' ? f.q : f.text, rule: text, at: when, n: f.n, marks: f.marks || f.waits.map((x) => x[0]), where: places.length === 1 ? { name: places[0].name } : null, ...(notes.length ? { notes: notes.map(({ memory, note }) => ({ memory, note })) } : {}) })
    return { ...(await afresh(side)), saved: { ...kept.to, text } }
  }))
  // A rule of the report's own (one with no finding behind it), as you've left it, where it says it goes.
  app.post('/api/insights/story/rule', wrap(async (req) => {
    await person(req)
    const is = report.ruleAt(req.body?.i, sideOf(req).id)
    // (was: the rule as it was shown, so the one kept is that one, whatever has gone from the report since.)
    if (!is || is.at !== String(req.body?.at || '') || (req.body?.was != null && String(req.body.was) !== is.x.text)) throw fail('That isn\'t in the report any more', 404)
    const text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 200)
    if (!text) throw fail('Say what the rule is', 400)
    const { to } = await keepRule(req, is.x.where ? [is.x.where] : [], text, projMemory.canKeep(req))
    const saved = { ...to, text }
    report.ruleSaved(is.x.text, is.at, { ...saved, at: new Date().toISOString() }, sideOf(req).id)
    return { ...(await story(req)), saved }
  }))
  // Kept as a rule: in the memory of each of these places, or in About You with none. -> { to: where it
  // went, for the page to say, notes: the notes made }
  async function keepRule(req, places, text, from) {
    const notes = []
    let to
    if (places.length) {
      // (A folder agents ran in outside Bridge AI isn't a project yet: it's made one, as starting an agent
      // there does, which the page says before.)
      const all = []
      for (const x of places) {
        let p = projectAt(x.dir, { make: true })
        if (!p) { await projects.used(x.dir).catch(() => {}); p = projectAt(x.dir, { make: true }) }
        if (p && !all.some((y) => y.id === p.id)) all.push(p)
      }
      if (!all.length) throw fail('That folder can\'t be read just now, so nothing was kept.', 409)
      const not = []
      for (const p of all) {
        try { notes.push({ name: p.name, memory: p.id, note: projMemory.add(`p.${p.id}`, { type: 'rule', title: text, body: '', source: `insights:${insights.day(Date.now())}` }, { from }).note.id }) } catch (e) { not.push(`${p.name}: ${e.message}`); if (not.length === all.length) throw e }
      }
      to = { projects: notes.map((n) => n.name), memory: notes[0].memory, ...(not.length ? { not } : {}) }
    } else { await inAbout(req, () => o.about.add(text)); to = { about: true } }
    return { to, notes }
  }
  app.post('/api/insights/you/focus', wrap(async (req) => { await person(req); await coach.workOn(String(req.body?.id || ''), await o.can()); return view(req) }))
  app.post('/api/insights/you/focus/end', wrap(async (req) => { await person(req); await coach.endFocus({ done: req.body?.done === true }, await o.can()); return view(req) }))
  app.post('/api/insights/you/not-now', wrap(async (req) => { yours(req); coach.notNow(String(req.body?.id || '')); return view(req) }))
  // Remember This: one line, pressed by you, and exactly the one shown beside it (text). About one
  // project, it's proposed to that project's memory (To Keep, where you keep or drop it); about how you
  // work, it's added to About You. While your agents are given About You, as changing it is (BR-303).
  app.post('/api/insights/you/remember', wrap(async (req) => {
    await person(req)
    const what = { id: String(req.body?.id || ''), done: req.body?.done ? String(req.body.done) : null }
    const text = String(req.body?.text || '')
    if (!text) throw fail('Say which line', 400)
    let line = shownLines.get(keyOf(what.id, what.done, text))
    if (!line) {
      // (Shown before Bridge AI started again: kept if it's still what it would say.)
      line = await coach.lineFor(what, await o.can(), keepable)
      if (line.text !== text) throw fail('The numbers behind this line have changed since it was shown, so nothing was kept. Read it again, then press Remember This.', 409, 'moved')
    }
    // (That it's remembered is written down after: whether it can be is found out first, so what's said
    // to have changed nothing has.)
    myweeks.save({})
    let to
    if (line.project) {
      const p = projectAt(line.project.dir, { make: true })
      if (!p) throw fail('That project can\'t have memory yet, so nothing was kept: start an agent in its folder from Bridge AI first.', 409)
      const r = projMemory.propose({ scope: `p.${p.id}`, type: 'fact', title: line.text, body: '', source: `insights:${insights.day(Date.now())}`, why: 'Remember This, from Insights', by: { kind: 'insights', name: 'Insights' } })
      if (r.refused) throw fail(r.refused, 422)
      to = { project: p.name }
    } else {
      await inAbout(req, () => o.about.add(line.text))
      to = { about: true }
    }
    try { coach.remembered(what) } catch (e) { console.log(`Insights: a line was remembered, and that it was couldn't be saved: ${e.message}`) }
    return { ...(await view(req)), remembered: { ...to, text: line.text } }
  }))
}

// What the one card is shown for smart-card.mjs: made-up agents, meetings and names, in the shapes the
// app has them (the card's rules: src/card/cardof.js), and its page with them for answers.
import { fromNeeds } from '../../server/home.js'

export const ago = (min) => new Date(Date.now() - min * 60_000).toISOString()
const inMin = (min) => new Date(Date.now() + min * 60_000).toISOString()

export const LONG = `cat > release-notes.md <<'END'\n${Array.from({ length: 26 }, (_, i) => `Line ${i + 1}: totals are kept in each customer's own currency`).join('\n')}\nEND`
const item = (n, o) => ({ id: `p${n}@4`, paneId: `p${n}`, seq: 4, type: 'question', text: null, about: null, whole: null, answers: null, qid: null, agent: { title: `Agent ${n}`, kind: 'claude' }, machine: null, device: 'Studio Mac', online: true, since: ago(2), active: ago(2), ...o })
const YES = [{ n: '1', title: 'Yes' }, { n: '3', title: 'No' }]
export const NEEDS = {
  push: item(1, { type: 'permission', text: 'Do you want to proceed?', about: 'git push origin release-notes', whole: 'git push origin release-notes', answers: YES, qid: 'q1', agent: { title: 'Release notes', kind: 'claude' } }),
  long: item(4, { type: 'permission', text: 'Do you want to proceed?', about: "cat > release-notes.md <<'END'", whole: LONG, answers: YES, qid: 'q4', agent: { title: 'Release notes', kind: 'claude' } }),
  cut: item(5, { type: 'permission', text: 'Do you want to proceed?', about: 'node scripts/import.mjs --all …', whole: null, answers: YES, qid: 'q5', agent: { title: 'Customer records clean-up', kind: 'claude' } }),
  which: item(2, { text: 'Which currency should totals be kept in?', answers: [{ n: '1', title: "Each customer's" }, { n: '2', title: 'US dollars' }], qid: 'q2', agent: { title: 'Invoice import', kind: 'claude' }, machine: 'm1', device: 'Office mini' }),
  fail: item(3, { type: 'failed', text: 'Stopped: two checks still fail', agent: { title: 'Website copy', kind: 'codex' } }),
  away: item(6, { type: 'permission', text: 'Do you want to proceed?', about: 'npm test', whole: 'npm test', answers: YES, qid: 'q6', agent: { title: 'Price list', kind: 'claude' }, machine: 'm2', device: 'Travel laptop', online: false }),
  done: item(8, { type: 'review', text: 'The totals match the ledger.', agent: { title: 'Ledger check', kind: 'claude' } }),
  signin: item(7, { type: 'signin', text: 'Claude Code is signed out', agent: { title: 'Docs site', kind: 'claude' } }),
}
export const needsOf = (...items) => ({ items, outside: [], slack: [], letIn: [], folders: [], devices: [{ id: null, name: 'Studio Mac', online: true }, { id: 'm1', name: 'Office mini', online: true }] })
const at = (n, o) => ({ paneId: `w${n}`, kind: 'claude', status: 'working', name: `Agent ${n}`, doing: { tool: null, text: 'Working on it' }, statusSince: ago(5), subagents: null, ...o })
export const WORK = {
  build: at(1, { name: 'Checkout build', doing: { tool: 'Running the tests' }, statusSince: ago(23) }),
  docs: at(2, { kind: 'codex', name: 'Docs site', doing: { tool: 'Editing getting-started.md' }, statusSince: ago(6) }),
  import: at(3, { name: 'Customer records clean-up', doing: { tool: 'Reading 14 files in the archive' }, statusSince: ago(48) }),
  search: at(4, { kind: 'agy', name: 'Search ranking for the product catalogue', doing: { text: 'Comparing results' }, statusSince: ago(95) }),
  notes: at(5, { name: 'Release notes', doing: { tool: 'Writing' }, statusSince: ago(3) }),
  pass: at(6, { kind: 'codex', name: 'Accessibility pass', doing: { tool: 'Checking contrast' }, statusSince: ago(12) }),
}
const idle = at(9, { name: 'Chief of Staff', status: 'idle', doing: null, chief: true })
export const mapOf = (here = [], there = []) => ({ devices: [{ id: null, name: 'Studio Mac', here: true, online: true, agents: [idle, ...here] }, { id: 'm1', name: 'Office mini', here: false, online: true, agents: there }] })
export const ON = { id: 'm-on', title: 'Weekly sync with the platform team', start: inMin(-12), end: inMin(18), join: 'https://meet.example.com/b', now: true }
export const NEXT = { id: 'm-next', title: 'Design review', start: inMin(95), end: inMin(140), join: 'https://meet.example.com/a', now: false }
const REC = { id: 'r1', title: 'Weekly sync with the platform team', status: 'recording', seconds: 754, callEnded: null }
const calls = (o = {}) => ({ menuBar: true, calendar: 'ok', next: [NEXT], recording: null, prompt: null, focus: false, ...o })
const base = (o = {}) => ({ calls: calls(), needs: needsOf(), map: mapOf(), jobs: { running: [] }, quota: { providers: [], accounts: [] }, passit: { targets: [{ id: 'd1', name: 'My phone', kind: 'phone' }, { id: 'd2', name: 'Office mini', kind: 'computer' }], items: [], clipboard: { read: true } }, kinds: [{ kind: 'claude' }], ...o })
// Each state of it, as its page's answers.
export const STATES = {
  quiet: base(),
  review: base({ needs: needsOf(NEEDS.done, { ...NEEDS.done, id: 'p9@4', paneId: 'p9' }) }),
  working: base({ map: mapOf([WORK.build]) }),
  needs: base({ needs: needsOf(NEEDS.push, NEEDS.which, NEEDS.fail), map: mapOf([WORK.docs]) }),
  push: base({ needs: needsOf(NEEDS.push) }),
  meeting: base({ calls: calls({ next: [ON, NEXT] }), map: mapOf([WORK.build]) }),
  recording: base({ calls: calls({ next: [ON, NEXT], recording: REC }), map: mapOf([WORK.build, WORK.docs]) }),
  paused: base({ calls: calls({ next: [ON, NEXT], recording: { ...REC, status: 'paused' } }), map: mapOf([WORK.build]) }),
  over: base({ calls: calls({ next: [NEXT], recording: { ...REC, callEnded: 'ended', endWhy: null } }) }),
  busy: base({ calls: calls({ next: [ON, NEXT] }), needs: { ...needsOf(NEEDS.push, NEEDS.which, NEEDS.fail, NEEDS.done), slack: [{ id: 's1' }, { id: 's2' }] }, map: mapOf([WORK.build, WORK.docs, WORK.search, WORK.notes, WORK.pass], [WORK.import]), jobs: { running: [{ id: 'j1', name: 'PDF to Text', files: ['Quarterly figures.pdf'], fraction: 0.62 }] } }),
  long: base({ needs: needsOf(NEEDS.long) }),
  cut: base({ needs: needsOf(NEEDS.cut) }),
  away: base({ needs: needsOf(NEEDS.away) }),
  signin: base({ needs: needsOf(NEEDS.signin) }),
  other: base({ map: mapOf([WORK.build], [WORK.import]) }),
  asks: base({ needs: { ...needsOf(), slack: [{ id: 's1', at: ago(3), text: 'Which plan has it?', from: { name: 'Priya' }, bot: { id: 'b1', name: 'Scout' } }], folders: [{ folder: '/work/Customer handbook/Team', bot: { id: 'b1', name: 'Scout' } }] } }),
  call: base({ calls: calls({ prompt: { app: 'Zoom', at: 5, browser: false, title: 'Design review' } }), map: mapOf([WORK.build]) }),
  first: base({ calls: calls({ calendar: 'access', next: [] }), map: { devices: [{ id: null, name: 'Studio Mac', here: true, online: true, agents: [] }] }, kinds: [], passit: { targets: [], items: [] } }),
  calendar: base({ calls: calls({ calendar: 'error', next: [] }) }),
}

// Its page, answering as that state (state(): the one now, changed as a test likes), and what it asked
// of the server and of the desktop app (asked, did). app: with the desktop app's own side of it,
// opened by window.__card({ open, data, room }).
const sent = (q) => { try { return q.postDataJSON() } catch { return null } } // (a recording's sound isn't JSON)
export async function answersFor(ctx, state) {
  const asked = []
  await ctx.route(/\/api\//, async (r) => {
    const u = new URL(r.request().url()), m = r.request().method()
    const p = u.pathname.replace(/^.*?\/api/, '')
    const S = state()
    const to = { '/calls': S.calls, '/needs-you': S.needs, '/agent-map': S.map, '/tools/jobs': S.jobs, '/quota': S.quota, '/passit': S.passit, '/agent-kinds': S.kinds }[p]
    asked.push([m, u.pathname, sent(r.request()), u.search])
    // (down: nothing answers, or not these; wait: an answer that takes that long to be taken or not.)
    if (m === 'GET' && S.down && (S.down === true || S.down.includes(p))) return r.fulfill({ status: 502, json: { error: 'Not answering' } })
    if (m === 'POST' && S.wait) await new Promise((go) => setTimeout(go, S.wait))
    if (m === 'GET' && to !== undefined) return r.fulfill({ json: to })
    // (Home's list of the same: the count on the phone's icon is Home's while Home is on.)
    if (m === 'GET' && p === '/home' && S.needs) return r.fetch().then(async (x) => r.fulfill({ json: { ...await x.json(), ...S.needs, items: S.needs.items.map(fromNeeds) } })).catch(() => {})
    if (m === 'POST' && /\/(needs-you\/answer|prompt|restart)$/.test(p)) return r.fulfill({ json: S.answer || { ok: true } })
    return r.fallback()
  })
  return asked
}
export const asDesktop = (ctx, { shot = null } = {}) => ctx.addInitScript((shot) => {
  window.__did = []
  let heard = null
  window.bridgeApp = { ...(window.bridgeApp || {}), card: {
    on: (fn) => { heard = fn; window.__did.push(['loaded']); return () => { heard = null } },
    size: (...a) => { window.__did.push(['size', ...a]) }, drawn: (n) => { window.__did.push(['drawn', n]) }, close: () => { window.__did.push(['close']) },
    do: async (what, arg) => { window.__did.push(['do', what, arg ?? null]); return what === 'shot' ? shot : null },
  } }
  window.__card = (m) => heard?.(m)
}, shot)

// Electron's window for desktop/card.js, with a page of this browser's behind it (?card=1) and a time
// kept of each thing: where Electron isn't installed, the window's own rules are looked at with it, in
// real time. Never on the screen. ctx: a browser's context; ipc: what the page says goes to.
export function pageWindow(ctx, ipc, log) {
  return class {
    constructor(opts) {
      this.opts = opts; this.gone = false; this.heard = {}; this.up = false; this.opacity = 1; this.bounds = null
      log.made++; log.win = this
      const w = this
      this.webContents = {
        send: (_ch, m) => { w.page?.evaluate((m) => window.__card?.(m), m).catch(() => {}) }, on: (k, f) => { (w.heard[k] ||= []).push(f) },
        setWindowOpenHandler: () => {}, getZoomFactor: () => 1, isDestroyed: () => w.gone,
      }
      this.sent = { sender: this.webContents }
    }
    on(k, f) { (this.heard[k] ||= []).push(f) }
    emit(k, ...a) { for (const f of this.heard[k] || []) f(...a) }
    async loadURL(url) {
      this.page = await ctx.newPage()
      await this.page.setViewportSize({ width: 384, height: 900 })
      const on = (ch, ...a) => ipc.said[ch]?.(this.sent, ...a)
      await this.page.exposeFunction('__say', (what, ...a) => (what === 'do' ? ipc.handles['bridge:card-do'](this.sent, ...a) : on(`bridge:card-${what}`, ...a)))
      await this.page.addInitScript(() => { let fn = null; window.__card = (m) => fn?.(m); window.bridgeApp = { card: { on: (f) => { fn = f; window.__say('loaded'); return () => { fn = null } }, size: (...a) => window.__say('size', ...a), drawn: (n) => window.__say('drawn', n), close: () => window.__say('close'), do: (...a) => window.__say('do', ...a) } } })
      await this.page.goto(url)
    }
    show() { this.up = true; log.shows++; log.shownAt = performance.now() }
    hide() { this.up = false; log.hides++; log.onHide?.() }
    setOpacity(v) { this.opacity = v; if (v === 1) log.clearAt = performance.now() }
    setBounds(b) { this.bounds = b }
    isFocused() { return this.up }
    isDestroyed() { return this.gone }
    destroy() { this.gone = true; this.page?.close().catch(() => {}) }
    setAlwaysOnTop() {} setVisibleOnAllWorkspaces() {} setContentProtection(v) { log.hidden = v }
  }
}

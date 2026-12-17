// Computer Use's benchmark: what a task costs in model calls, tokens, bytes and time, with nothing
// real seen, pressed or asked of a model. A made-up computer (screens with their Accessibility
// elements, drawn as JPEGs the way the capture page sends them) and a scripted model that answers
// as a careful vision model would (by element number when it's given a list, else by the grid).
//
//   node test/bench/computer-use.mjs [--json out.json] [--tasks open,mail] [--providers anthropic]
//
// Counted per task, for each provider's way of counting a picture (their documented formulas):
//   Anthropic   the picture made to fit 1568 px on its long edge and ~1,600 tokens; tokens = w × h / 750
//   OpenAI      high detail: fit in 2048², shortest side to 768, tiles of 512; 85 + 170 a tile
//   Gemini      both sides 384 or less: 258; else 768 × 768 tiles, 258 a tile
// Words: Bridge AI's own estimate (chatmodels.js tokensOf: about 3.2 characters a token), as no
// tokenizer is in the dependencies. Cached: the part of the prompt a provider's prompt cache reads
// back (Anthropic's cache_control, read at a tenth of the price; OpenAI and Gemini cache a repeated
// prefix by themselves, which this doesn't count).
// Time: the model is taken as 500 ms before its first word plus 0.1 ms a token read, then 25 ms a
// token written (about 40 a second); a still takes 60 ms, a small grey look 12 ms, an Accessibility
// look 8 ms, its list of elements 45 ms, and input as remote.js paces it (each step's gap). A
// countdown before a high-risk step is taken as let through at once (the same in both).
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null }
process.env.BRIDGE_HOME ||= fs.mkdtempSync(path.join(os.tmpdir(), 'bridge-cu-bench-'))
const require = createRequire(import.meta.url)
const sharp = require(path.join(ROOT, 'node_modules/sharp'))
const { makeScreenPilot } = await import(path.join(ROOT, 'server/screenpilot.js'))

const shared = await import(path.join(ROOT, 'shared/screenpilot.js'))
const ROLE_WORD = (role) => (shared.roleWord ? shared.roleWord(role).replace(/ /g, '') : role)
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms) })
const W = 1280
const H = 800
const tokensOf = (s) => Math.ceil(String(s || '').length / 3.2)
const IMG = {
  anthropic: (w, h) => { const k = Math.min(1, 1568 / Math.max(w, h), Math.sqrt((1600 * 750) / (w * h))); return Math.ceil((Math.round(w * k) * Math.round(h * k)) / 750) },
  openai: (w, h) => {
    let k = Math.min(1, 2048 / Math.max(w, h)); let a = w * k; let b = h * k
    if (Math.min(a, b) > 768) { const s = 768 / Math.min(a, b); a *= s; b *= s }
    return 85 + 170 * Math.ceil(Math.round(a) / 512) * Math.ceil(Math.round(b) / 512)
  },
  gemini: (w, h) => (w <= 384 && h <= 384 ? 258 : 258 * Math.ceil(w / 768) * Math.ceil(h / 768)),
}
const LAT = { ttft: 500, perIn: 0.1, perOut: 25, still: 60, look: 12, ax: 8, list: 45 }

// ---------- the made-up computer ----------
// An element: { id, role, name, value?, x, y, w, h (still pixels), focus?, checked?, enabled? }.
const el = (id, role, name, x, y, w, h, more = {}) => ({ id, role, name, x, y, w, h, ...more })
const menuBar = (app) => [el('apple', 'AXMenuBarItem', 'Apple', 8, 0, 30, 24), el('app', 'AXMenuBarItem', app, 40, 0, 70, 24), ...['File', 'Edit', 'View', 'Window', 'Help'].map((n, i) => el(`m-${n}`, 'AXMenuBarItem', n, 120 + i * 56, 0, 50, 24))]
const filler = (n, seed) => Array.from({ length: n }, (_, i) => `${seed} ${['quarterly', 'notes', 'review', 'plan', 'draft', 'update', 'meeting', 'invoice', 'report', 'summary'][(i * 7 + seed.length) % 10]} ${1000 + ((i * 37) % 9000)} — ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'][i % 5]} ${10 + (i % 18)}:${(i * 13) % 60}`.padEnd(48, '·'))

function scenarios() {
  const S = {}
  // Open an app: Spotlight, then its window.
  S.open = {
    prompt: 'open Notes',
    start: 'desktop',
    states: {
      desktop: { app: 'com.apple.finder', name: 'Finder', els: () => [...menuBar('Finder'), ...['Macintosh HD', 'Projects', 'Screenshots'].map((n, i) => el(`d${i}`, 'AXImage', n, 1180, 60 + i * 100, 80, 80))] },
      notes: { app: 'com.apple.Notes', name: 'Notes', els: () => [...menuBar('Notes'), el('new', 'AXButton', 'New Note', 900, 40, 40, 30), el('search', 'AXSearchField', 'Search', 1000, 40, 220, 30), ...filler(10, 'Note').map((t, i) => el(`n${i}`, 'AXRow', t.slice(0, 30), 260, 90 + i * 56, 300, 52)), el('body', 'AXTextArea', 'Note body', 580, 90, 680, 680, { value: '' })] },
    },
    script: [[{ do: 'open', app: 'Notes' }], [{ do: 'done', text: 'Opened Notes.' }]],
    ok: (w) => w.state === 'notes',
  }
  // Find and click a button.
  S.mail = {
    prompt: 'Archive the selected email in Mail',
    start: 'mail',
    states: {
      mail: { app: 'com.apple.mail', name: 'Mail', els: (w) => [...menuBar('Mail'), ...['Get Mail', 'New Message', 'Archive', 'Delete', 'Junk', 'Reply', 'Reply All', 'Forward', 'Flag'].map((n, i) => el(`tb-${n}`, 'AXButton', n, 300 + i * 70, 40, 60, 32)), el('search', 'AXSearchField', 'Search', 1000, 40, 260, 30), ...['Inbox', 'VIPs', 'Flagged', 'Drafts', 'Sent', 'Archive', 'Junk', 'Trash'].map((n, i) => el(`mb-${n}`, 'AXRow', n, 10, 90 + i * 30, 180, 28)), ...filler(12, 'From Sam').slice(w.archived ? 1 : 0).map((t, i) => el(`msg${i}`, 'AXRow', t.slice(0, 34), 200, 90 + i * 54, 360, 50, i === 0 ? { selected: true } : {})), el('body', 'AXTextArea', 'Message', 580, 90, 680, 680, { value: 'Hi, here are the numbers for the quarter…' })] },
    },
    onClick: (w, e) => { if (e.name === 'Archive' && e.role === 'AXButton') w.archived = true },
    script: [[{ do: 'click', target: 'Archive', role: 'AXButton' }], [{ do: 'done', text: 'Archived the selected email.' }]],
    ok: (w) => w.archived,
  }
  // Fill a form, then submit it.
  S.form = {
    prompt: 'Fill in the sign-up form with name Ada Lovelace, email ada@example.com and city London, then submit it',
    start: 'form',
    states: {
      form: { app: 'com.apple.Safari', name: 'Safari', els: (w) => [...menuBar('Safari'), el('addr', 'AXTextField', 'Address and search bar', 400, 40, 480, 30, { identifier: 'WEB_BROWSER_ADDRESS_AND_SEARCH_FIELD', toolbar: true, value: 'https://example.com/signup' }), ...['Home', 'Pricing', 'Docs', 'Blog', 'Sign in'].map((n, i) => el(`nav-${n}`, 'AXLink', n, 200 + i * 120, 100, 100, 24)), ...['Name', 'Email', 'City'].map((n, i) => el(`f-${n}`, 'AXTextField', n, 400, 200 + i * 80, 480, 36, { value: w.fields[n] || '' })), el('country', 'AXPopUpButton', 'Country', 400, 440, 480, 36, { value: 'United Kingdom' }), el('sub', 'AXCheckBox', 'Send me product news', 400, 500, 300, 24, { checked: false }), el('submit', 'AXButton', 'Submit', 400, 560, 160, 44), el('terms', 'AXLink', 'Terms', 600, 570, 80, 24)] },
      thanks: { app: 'com.apple.Safari', name: 'Safari', els: () => [...menuBar('Safari'), el('addr', 'AXTextField', 'Address and search bar', 400, 40, 480, 30, { identifier: 'WEB_BROWSER_ADDRESS_AND_SEARCH_FIELD', toolbar: true, value: 'https://example.com/thanks' }), el('h', 'AXHeading', 'Thanks for signing up', 400, 200, 480, 40), el('home', 'AXLink', 'Back to home', 400, 260, 140, 24)] },
    },
    onClick: (w, e) => { if (e.role === 'AXTextField') w.focus = e.id; if (e.id === 'submit') w.state = 'thanks' },
    script: [
      [{ do: 'click', target: 'Name' }, { do: 'type', text: 'Ada Lovelace' }, { do: 'click', target: 'Email' }, { do: 'type', text: 'ada@example.com' }, { do: 'click', target: 'City' }, { do: 'type', text: 'London' }],
      [{ do: 'click', target: 'Submit', role: 'AXButton' }],
      [{ do: 'done', text: 'Filled in and submitted the form.' }],
    ],
    ok: (w) => w.state === 'thanks' && w.fields.Name === 'Ada Lovelace' && w.fields.Email === 'ada@example.com' && w.fields.City === 'London',
  }
  // Scroll a list, then open what's in it.
  const files = Array.from({ length: 40 }, (_, i) => (i === 30 ? 'budget.xlsx' : `${['notes', 'photo', 'draft', 'scan', 'export', 'backup'][i % 6]}-${String(i + 1).padStart(2, '0')}.${['txt', 'jpg', 'docx', 'pdf', 'csv', 'zip'][i % 6]}`))
  S.scroll = {
    prompt: 'In Finder, scroll down to budget.xlsx and open it',
    start: 'finder',
    states: {
      finder: { app: 'com.apple.finder', name: 'Finder', els: (w) => [...menuBar('Finder'), ...['Back', 'Forward', 'View', 'Share', 'Tags'].map((n, i) => el(`tb-${n}`, 'AXButton', n, 220 + i * 60, 40, 50, 30)), el('search', 'AXSearchField', 'Search', 1000, 40, 260, 30), ...['Recents', 'Applications', 'Desktop', 'Documents', 'Downloads'].map((n, i) => el(`sb-${n}`, 'AXRow', n, 10, 90 + i * 30, 180, 28)), el('list', 'AXOutline', 'Files', 200, 90, 1060, 700), ...files.slice(w.offset, w.offset + 14).map((n, i) => el(`file-${n}`, 'AXRow', n, 200, 100 + i * 48, 1060, 46))] },
      opened: { app: 'com.microsoft.Excel', name: 'Excel', els: () => [...menuBar('Excel'), el('sheet', 'AXTable', 'budget.xlsx', 0, 120, 1280, 680)] },
    },
    onWheel: (w, dy) => { w.offset = Math.max(0, Math.min(files.length - 14, w.offset + Math.sign(dy))) },
    onClick: (w, e, n) => { if (n >= 2 && e.name === 'budget.xlsx') w.state = 'opened' },
    script: [
      [{ do: 'scroll', target: 'Files', role: 'AXOutline', dir: 'down', n: 10 }],
      [{ do: 'scroll', target: 'Files', role: 'AXOutline', dir: 'down', n: 10 }],
      [{ do: 'click', target: 'budget.xlsx', clicks: 2 }],
      [{ do: 'done', text: 'Opened budget.xlsx.' }],
    ],
    ok: (w) => w.state === 'opened',
  }
  // A web task over a few pages.
  S.web = {
    prompt: 'Search the web for weather in Paris and open the first result',
    start: 'start',
    states: {
      start: { app: 'com.apple.Safari', name: 'Safari', els: (w) => [...menuBar('Safari'), el('addr', 'AXTextField', 'Address and search bar', 400, 40, 480, 30, { identifier: 'WEB_BROWSER_ADDRESS_AND_SEARCH_FIELD', toolbar: true, value: w.fields.addr || '' }), ...['Back', 'Forward', 'Sidebar', 'Share', 'New Tab'].map((n, i) => el(`tb-${n}`, 'AXButton', n, 100 + (i > 2 ? i + 10 : i) * 50, 40, 40, 30)), ...['Apple', 'iCloud', 'Wikipedia', 'News', 'Maps', 'Weather', 'GitHub', 'Docs'].map((n, i) => el(`fav-${n}`, 'AXLink', n, 300 + (i % 4) * 180, 200 + Math.floor(i / 4) * 160, 140, 120))] },
      results: { app: 'com.apple.Safari', name: 'Safari', els: () => [...menuBar('Safari'), el('addr', 'AXTextField', 'Address and search bar', 400, 40, 480, 30, { identifier: 'WEB_BROWSER_ADDRESS_AND_SEARCH_FIELD', toolbar: true, value: 'weather in Paris' }), ...['All', 'News', 'Images', 'Maps', 'Videos'].map((n, i) => el(`tab-${n}`, 'AXLink', n, 200 + i * 80, 100, 70, 24)), el('ad', 'AXLink', 'Sponsored: Cheap flights to Paris', 200, 140, 600, 40), ...['Paris, France — 10-day weather forecast', 'Weather in Paris today, hourly', 'Paris weather radar and maps', 'Paris climate by month', 'Météo Paris : prévisions', 'Is it raining in Paris now?'].map((n, i) => el(`r${i}`, 'AXLink', n, 200, 200 + i * 90, 700, 30))] },
      page: { app: 'com.apple.Safari', name: 'Safari', els: () => [...menuBar('Safari'), el('addr', 'AXTextField', 'Address and search bar', 400, 40, 480, 30, { identifier: 'WEB_BROWSER_ADDRESS_AND_SEARCH_FIELD', toolbar: true, value: 'https://weather.example/paris' }), el('h', 'AXHeading', 'Paris, France — 10-day forecast', 200, 120, 700, 40), ...filler(8, 'Day').map((t, i) => el(`d${i}`, 'AXStaticText', t, 200, 180 + i * 60, 700, 40))] },
    },
    onClick: (w, e) => { if (e.id === 'addr') w.focus = 'addr'; if (e.id === 'r0') w.state = 'page' },
    onEnter: (w) => { if (w.focus === 'addr' && /weather in paris/i.test(w.fields.addr || '')) w.state = 'results' },
    script: [
      [{ do: 'click', target: 'Address and search bar' }, { do: 'type', text: 'weather in Paris' }, { do: 'key', keys: 'enter' }],
      [{ do: 'click', target: 'Paris, France — 10-day weather forecast' }],
      [{ do: 'done', text: 'Opened the first result: Paris, France — 10-day forecast.' }],
    ],
    ok: (w) => w.state === 'page',
  }
  // An app with no usable Accessibility (a drawing canvas): pixels only.
  S.canvas = {
    prompt: 'In the drawing app, click the red circle',
    start: 'canvas',
    states: {
      canvas: { app: 'com.example.Sketch', name: 'Sketch', thin: true, els: () => [el('cv', 'AXGroup', '', 0, 30, 1280, 770)], shapes: [{ kind: 'circle', color: 'red', x: 820, y: 460, r: 50 }, { kind: 'rect', color: 'blue', x: 300, y: 300, w: 120, h: 90 }] },
    },
    onPoint: (w, x, y) => { if ((x - 820) ** 2 + (y - 460) ** 2 < 50 ** 2) w.hit = true },
    script: [[{ do: 'click', at: [820, 460], label: 'Red circle' }], [{ do: 'done', text: 'Clicked the red circle.' }]],
    ok: (w) => w.hit,
  }
  return S
}

// The screen as a JPEG (as the capture page sends one: quality 0.88), drawn from the elements.
const shots = new Map()
async function picture(world, sc, w, h) {
  const st = sc.states[world.state]
  const els = st.els(world)
  const key = crypto.createHash('sha1').update(JSON.stringify([world.state, els, st.shapes || null, w, h])).digest('hex')
  if (shots.has(key)) return shots.get(key)
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const parts = els.map((e) => `<rect x="${e.x}" y="${e.y}" width="${e.w}" height="${e.h}" rx="5" fill="${e.role === 'AXButton' ? '#e8ecf3' : e.selected ? '#cfe0ff' : '#ffffff'}" stroke="#c4c9d2"/>${e.name ? `<text x="${e.x + 8}" y="${e.y + Math.min(e.h - 6, 20)}" font-family="Helvetica" font-size="14" fill="#1d2330">${esc(e.name)}${e.value ? `: ${esc(e.value)}` : ''}</text>` : ''}`)
  for (const s of st.shapes || []) parts.push(s.kind === 'circle' ? `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="${s.color}"/>` : `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="${s.color}"/>`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#f4f5f7"/><rect y="0" width="${W}" height="26" fill="#e9eaee"/>${parts.join('')}</svg>`
  const buf = await sharp(Buffer.from(svg)).resize(w, h).jpeg({ quality: 88 }).toBuffer()
  const out = { data: buf.toString('base64'), look: crypto.createHash('sha1').update(buf).digest() }
  shots.set(key, out)
  return out
}

// remote.js, made up: one 1280 x 800 screen, what's pressed acted on by the scenario.
function fakeRemote(sc, world, meter) {
  const els = () => sc.states[world.state].els(world)
  const hit = (x, y) => { const all = els(); for (let i = all.length - 1; i >= 0; i--) { const e = all[i]; if (x >= e.x && y >= e.y && x < e.x + e.w && y < e.y + e.h) return e } return null }
  let held = new Set()
  let spot = null
  let last = { w: W, h: H }
  const r = {
    agentNeeds: async () => null,
    agentBegin: () => 'sid-1',
    agentEnd: () => {},
    agentState: () => ({ live: true, paused: 0, locked: false }),
    agentCompanion: () => true,
    agentCovered: () => null,
    agentCountdown: async () => true,
    approveAgentCountdown: () => true,
    cancelAgentCountdown: () => true,
    stopKey: () => true,
    widen: () => {},
    agentKeyChars: async () => null,
    agentStill: async (_sid, o = {}) => {
      await sleep(LAT.still)
      meter.stills++
      const k = o.max ? Math.min(1, o.max.w / W, o.max.h / H) : 1
      last = { w: Math.round(W * k), h: Math.round(H * k) }
      const p = await picture(world, sc, last.w, last.h)
      return { type: 'image/jpeg', data: p.data, w: last.w, h: last.h, screen: { n: 1, name: 'Built-in' }, screens: ['Built-in'] }
    },
    agentLook: async () => { await sleep(LAT.look); const p = await picture(world, sc, 320, 200); return { look: Buffer.alloc(48 * 48, p.look[0]), side: 48 } },
    // (The still's pixels to the screen's, and back.)
    agentAxAt: async (_sid, at) => {
      await sleep(LAT.ax)
      meter.ax++
      const e = hit(Math.round((at.x * W) / last.w), Math.round((at.y * H) / last.h))
      if (!e || sc.states[world.state].thin) return { title: '', role: e?.role || '' }
      const fr = (q) => ({ x: Math.round((q.x * last.w) / W), y: Math.round((q.y * last.h) / H), width: Math.round((q.w * last.w) / W), height: Math.round((q.h * last.h) / H) })
      // (What holds it too, as the helper says it: each control there, the one on top first.)
      const sx = Math.round((at.x * W) / last.w)
      const sy = Math.round((at.y * H) / last.h)
      const chain = els().filter((q) => sx >= q.x && sy >= q.y && sx < q.x + q.w && sy < q.y + q.h).reverse().slice(0, 6).map((q) => ({ role: q.role, name: q.name, frame: fr(q) }))
      return { title: e.name, name: e.name, role: e.role, app: sc.states[world.state].app, appName: sc.states[world.state].name, ...(e.toolbar ? { toolbar: true, identifier: e.identifier } : {}), frame: fr(e), chain }
    },
    agentFocus: async () => {
      await sleep(LAT.ax)
      const f = world.focus ? els().find((e) => e.id === world.focus || e.id === `f-${world.focus}`) : null
      if (!f) return { front: sc.states[world.state].app, role: '' }
      return { front: sc.states[world.state].app, role: f.role, subrole: '', identifier: f.identifier || '', description: f.name, title: '', toolbar: !!f.toolbar, value: world.fields[world.focus.replace(/^f-/, '')] || '', sel: [(world.fields[world.focus.replace(/^f-/, '')] || '').length, 0] }
    },
    // (What the new engine asks for: the front app's elements, in the still's pixels.)
    agentElements: async () => {
      await sleep(LAT.list)
      meter.lists++
      const st = sc.states[world.state]
      const k = last.w / W
      return { app: st.app, appName: st.name, window: st.name, elements: st.thin ? [] : els().map((e) => ({ role: e.role, name: e.name, ...(e.value != null ? { value: e.value } : {}), ...(e.selected ? { selected: true } : {}), ...(e.checked != null ? { checked: e.checked } : {}), ...(world.focus && (e.id === world.focus || e.id === `f-${world.focus}`) ? { focused: true } : {}), frame: { x: Math.round(e.x * k), y: Math.round(e.y * k), width: Math.round(e.w * k), height: Math.round(e.h * k) } })) }
    },
    agentInput: async (_sid, steps) => {
      for (const x of steps) {
        if (x.t === 'wait') { await sleep(Math.min(2000, x.ms || 0)); continue }
        await sleep(x.gap ?? 12)
        const sx = Math.round(((x.x ?? 0) * W) / last.w)
        const sy = Math.round(((x.y ?? 0) * H) / last.h)
        if (x.t === 'key') {
          if (x.down) held.add(x.code); else held.delete(x.code)
          if (x.down && x.code === 'Space' && held.has('MetaLeft')) spot = ''
          else if (x.down && x.code === 'Enter') {
            if (spot != null) { const want = Object.entries(sc.states).find(([, v]) => v.name.toLowerCase() === spot.trim().toLowerCase()); if (want) { world.state = want[0]; world.focus = null } spot = null } else sc.onEnter?.(world)
          }
        } else if (x.t === 'text') {
          if (spot != null) spot += x.s
          else if (world.focus) { const k = world.focus.replace(/^f-/, ''); world.fields[k] = `${world.fields[k] || ''}${x.s}` }
        } else if (x.t === 'click') {
          const e = hit(sx, sy)
          sc.onPoint?.(world, sx, sy)
          if (e) { if (e.role === 'AXTextField') world.focus = e.id.startsWith('f-') ? e.id.slice(2) : e.id; sc.onClick?.(world, e, x.n || 1) }
        } else if (x.t === 'wheel') sc.onWheel?.(world, x.dy)
      }
      return { done: steps.length }
    },
  }
  return r
}

// ---------- the scripted model ----------
// It answers each turn from the task's script, as a vision model that saw the screen would: by an
// element's number when the turn listed them (and it's there), else by the grid over the screenshot.
function fakeModel(sc, world, meter, provider) {
  let turn = 0
  const grid = (x, y) => `${Math.round((x / W) * 1000)},${Math.round((y / H) * 1000)}`
  const reply = async (model, messages, o = {}) => {
    const m = messages[messages.length - 1]
    const text = messages.map((x) => x.text || '').join('\n')
    const images = messages.flatMap((x) => x.images || [])
    const list = new Map()
    for (const mm of String(m.text || '').matchAll(/^#(\d+) (\S+) "([^"]*)"/gm)) list.set(`${mm[2]}|${mm[3]}`, Number(mm[1]))
    // (By its name; where two share it, by its kind as the list words it.)
    const numberOf = (name, role) => { const hits = [...list.entries()].filter(([k]) => k.endsWith(`|${name}`)); return (hits.length > 1 && role ? hits.find(([k]) => k.startsWith(`${ROLE_WORD(role)}|`)) || hits[0] : hits[0])?.[1] }
    const step = sc.script[Math.min(turn, sc.script.length - 1)]
    turn++
    const els = sc.states[world.state].els(world)
    const lines = step.map((a) => {
      const e = a.target ? els.find((x) => x.name === a.target && (!a.role || x.role === a.role)) : null
      const n = a.target ? numberOf(a.target, a.role) : null
      const c = e ? grid(e.x + e.w / 2, e.y + e.h / 2) : a.at ? grid(a.at[0], a.at[1]) : null
      if (a.do === 'open') return `open ${a.app}`
      if (a.do === 'done') return `done ${a.text}`
      if (a.do === 'type') return `type ${a.text}`
      if (a.do === 'key') return `press ${a.keys}`
      const verb = a.do === 'click' && a.clicks === 2 ? 'doubleclick' : a.do
      const where = n != null ? `#${n}` : c
      if (a.do === 'scroll') return `scroll ${where} ${a.dir} ${a.n}`
      return `${verb} ${where} -- ${a.label || a.target}`
    })
    const commands = lines.join('\n')
    // What went in: words, pictures, and what a cache reads back.
    const sys = String(o.system || '')
    const tools = JSON.stringify(o.tools || [])
    const words = tokensOf(sys) + tokensOf(tools) + tokensOf(text)
    const img = images.map((u) => { const meta = /;w=(\d+);h=(\d+)/.exec(u); return meta ? [Number(meta[1]), Number(meta[2])] : [W, H] })
    const sizes = images.map((u, i) => o.imageSizes?.[i] || null)
    void sizes
    const imgT = Object.fromEntries(Object.entries(IMG).map(([p, f]) => [p, img.reduce((n, [w, h]) => n + f(w, h), 0)]))
    const cached = o.cache && provider === 'anthropic' && turn > 1 ? tokensOf(sys) + tokensOf(tools) : 0
    const out = tokensOf(JSON.stringify({ commands }))
    const bytes = JSON.stringify({ system: sys, tools: o.tools || [], messages }).length
    meter.calls.push({ words, imgT, cached, out, bytes, images: img.length })
    if (process.env.BENCH_DEBUG) console.error(`--- turn ${turn} (${img.length} image)\n${m.text}\n>>> ${commands}`)
    // How long: the first word, then a token at a time; lines handed on as they're written.
    const inT = words + imgT[provider]
    await sleep(LAT.ttft + inT * LAT.perIn)
    if (typeof o.onPartial === 'function') {
      let so = ''
      for (const l of lines) { await sleep(tokensOf(`${l}\n`) * LAT.perOut); so += `${l}\n`; o.onPartial({ commands: so }) }
    } else await sleep(out * LAT.perOut)
    return { text: '', calls: [{ id: `c${turn}`, name: 'computer', args: { commands } }], usage: { input_tokens: inT, output_tokens: out } }
  }
  return { models: async () => [{ id: `${provider}:vision`, label: 'Vision', provider, via: 'key' }], canSee: async () => true, reply }
}

// ---------- one task ----------
async function runTask(name, provider) {
  const sc = scenarios()[name]
  const world = { state: sc.start, fields: {}, focus: null, offset: 0 }
  const meter = { calls: [], stills: 0, ax: 0, lists: 0 }
  const remote = fakeRemote(sc, world, meter)
  // (The data URL says its size for the counting: the new engine sends smaller pictures.)
  const origStill = remote.agentStill
  remote.agentStill = async (...a) => { const r = await origStill(...a); return { ...r, type: `image/jpeg;w=${r.w};h=${r.h}` } }
  const chatModels = fakeModel(sc, world, meter, provider)
  const pilot = makeScreenPilot({ remote, chatModels, thisName: () => 'Bench', fromWindow: () => true, asker: () => null, log: () => {} })
  const t0 = performance.now()
  const s = await pilot.start({ prompt: sc.prompt, mode: 'drive', model: `${provider}:vision` }, { isWindow: true })
  await pilot.waitFor(s.id)
  const ms = performance.now() - t0
  const end = pilot.get(s.id, { isWindow: true })
  const steps = end.steps.filter((x) => x.status === 'executed' && !['done', 'say'].includes(x.kind)).length
  const sum = (f) => meter.calls.reduce((n, c) => n + f(c), 0)
  return {
    task: name, provider, ok: !!sc.ok(world), state: end.state, calls: meter.calls.length, images: sum((c) => c.images),
    inTokens: sum((c) => c.words + c.imgT[provider]), imageTokens: sum((c) => c.imgT[provider]), cachedTokens: sum((c) => c.cached), outTokens: sum((c) => c.out), bytes: sum((c) => c.bytes),
    ms: Math.round(ms), steps, msPerStep: steps ? Math.round(ms / steps) : null,
  }
}

const TASKS = (arg('--tasks') || 'open,mail,form,scroll,web,canvas').split(',')
const PROVIDERS = (arg('--providers') || 'anthropic,openai,gemini').split(',')
const rows = []
for (const p of PROVIDERS) rows.push(...await Promise.all(TASKS.map((t) => runTask(t, p))))
const pad = (s, n) => String(s).padEnd(n)
console.log(`${pad('provider', 10)}${pad('task', 8)}${pad('ok', 4)}${pad('calls', 6)}${pad('images', 7)}${pad('in tok', 8)}${pad('(img)', 7)}${pad('cached', 7)}${pad('out tok', 8)}${pad('KB sent', 9)}${pad('ms', 7)}ms/step`)
for (const r of rows) console.log(`${pad(r.provider, 10)}${pad(r.task, 8)}${pad(r.ok ? 'yes' : 'NO', 4)}${pad(r.calls, 6)}${pad(r.images, 7)}${pad(r.inTokens, 8)}${pad(r.imageTokens, 7)}${pad(r.cachedTokens, 7)}${pad(r.outTokens, 8)}${pad((r.bytes / 1024).toFixed(0), 9)}${pad(r.ms, 7)}${r.msPerStep ?? '-'}`)
for (const p of PROVIDERS) {
  const rs = rows.filter((r) => r.provider === p)
  const t = (k) => rs.reduce((n, r) => n + (r[k] || 0), 0)
  console.log(`${pad(p, 10)}${pad('TOTAL', 8)}${pad(rs.every((r) => r.ok) ? 'yes' : 'NO', 4)}${pad(t('calls'), 6)}${pad(t('images'), 7)}${pad(t('inTokens'), 8)}${pad(t('imageTokens'), 7)}${pad(t('cachedTokens'), 7)}${pad(t('outTokens'), 8)}${pad((t('bytes') / 1024).toFixed(0), 9)}${pad(t('ms'), 7)}${Math.round(t('ms') / Math.max(1, t('steps')))}`)
}
if (arg('--json')) fs.writeFileSync(arg('--json'), `${JSON.stringify(rows, null, 2)}\n`)

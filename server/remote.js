// Remote Screen and Preview (remoteScreen.on, off until turned on here): this computer's screen, and the apps
// its agents serve, seen from your other devices, and controlled from them once you allow it here.
//
// Who: only your own devices, paired with this computer (relay.js): each session comes over the
// device's encrypted link (a WebSocket through relay.js, or through another of your computers that
// is linked to this one, machines.js), and the relay sees only sealed messages. Never from this
// computer's own page (there's nothing to see from here), never from a web page.
//
// Guardrails, each set here at this computer only (index.js remoteHere), never from a device:
//   Remote Access Password  asked of every session (a screen, an app as pictures, or a preview of an
//                           app at an address of its own) before anything is taken, and checked here,
//                           one at a time; kept only as a salted scrypt hash in remote.json, never sent
//                           or logged. 5 wrong tries lock that device out for 15 minutes (recorded),
//                           each counted before it's checked. Changed or taken off: sessions end.
//   control                 off until you turn on "Let my other devices control this computer", which
//                           needs the password set, and on a Mac asks for Accessibility then; a
//                           session's control goes back to view-only after 10 minutes without input,
//                           and while someone here moves the mouse or presses a key, remote input
//                           waits a moment (remoteinput.js).
//   Ask Here First          (off by default) Allow or Deny here for each session; no answer in 30
//                           seconds is a no. Allowed to view, control is asked for again; taken back
//                           after it went idle, the password and Allow again.
//   which devices           every paired phone and linked computer may, until it's unticked here.
//                           One you untick can't use this computer at all (no agents, terminals,
//                           files, previews or screen: letin.js), with Remote Screen and Preview on or off.
//                           Once any guardrail is set, one paired after that starts New (in Needs
//                           You with Allow), and waits while Remote Screen and Preview is on. Through
//                           another of your computers, that computer checks its own list first,
//                           then this one checks that computer and the device it's for (shutFor).
// What a device is told (status): its own standing and the screens it may pick, never who else
// looked or what at; only this computer itself sees that.
// Viewing needs nobody at this computer otherwise (it's yours): it shows that it's being viewed (the
// desktop app's badge, on top of everything, with Stop; and a line in Bridge AI itself), and
// afterwards says who looked, when and for how long, until you've seen it. Every session (who, from
// which device, what, when, how long, whether it controlled anything, and how it came), and every
// one turned away (a lockout, a no here, a device not allowed), is kept in ~/.bridge-ai/remote.json,
// the last 200 sessions and apart from them the last 100 turned away (the same again counted on one),
// and shown in Settings.
// Your other devices are told too (on unless it's turned off here): a session starting, control
// taken and an ask waiting each go to your phones as a notification, and to your other computers,
// which pass it on to theirs and show it in every window they have open (screentell.js), with Stop
// and Block This Device. Either is carried out here (endFrom), and only narrows who may connect: a
// device is let back in only at the computer it was unticked on. Each notification, and where it
// went, is in the record. They say who, from which computer and for how long: never what's on the
// screen, nor the record.
//
// The picture: the desktop app's capture page (src/components/remote/Capture.jsx, in a window of
// its own that never shows) takes the screen and sends it peer-to-peer (WebRTC; the offer, answer
// and candidates go over the link, here), or, where the network won't allow that, as pictures over
// the link, a few a second at most (shared/remote.js RATE). A project's app (a preview on a phone)
// comes as pictures from a window of the desktop app's that's drawn off screen (desktop/remote.js).
// Tests stand in for both: BRIDGE_TEST_SCREEN=fake draws pictures here, and the capture page takes
// a canvas instead of a screen with ?fake=1.
// Starting it: the desktop app is waited for while it's expected (just started, reopening), and the
// capture page for as long as a cold start takes (it connects, then says which screens there are),
// a fresh one asked for once when it doesn't. What can't be got past is said to the device as it is,
// with what fixes it (Open or Reopen Bridge AI here, Allow Screen Recording here), carried out once
// it's past the guardrails and chosen (screenFor), only while it's still let in as it was then, one
// of each at a time, and told to your other devices as a session is; and a line in this server's
// log (a few a minute from one device, none for one not let in). Meanwhile the session is shown here
// with Stop, and ends as one viewing does (Stop, a new password, Ask Here First turned on, Remote
// Screen off). Open Bridge AI only with a Remote Access Password set, and not once you quit the app
// here yourself, until it's opened here. The capture page comes in with a token given to the app
// for it, once, and only from this computer.
// A locked screen (the desktop app says when, on a Mac or Windows: desktop/remote.js): neither lets
// an app take one. A device starting to view is told so before the password, and waits; unlocked,
// the guardrails ask as ever. Locked in a session, it waits over its last picture with nothing
// pressed, and the screen is taken again once it's unlocked, over the same connection. LOCKED_MS at
// most, either way. Said only to a device that may connect, never to one kept out or locked out.
//
// An agent on this screen (@screen, screenuse.js): a person gives one agent this screen for one task
// by writing @screen in a message to it, from this computer's own window (as a person here may), or
// from one of your devices past the same guardrails as taking control here from that device
// (agentReady: the device let in and not locked out, control on, then the proof of a Remote Screen
// session of its own that may control this screen now, which only that session's page has, or the
// password; then Ask Here First when it's on), and the message carrying the one-use nonce that left
// it (agentTicket). Its use is a session
// of this screen's (kind 'agent', with no viewer): the badge, the line in Bridge AI, your other
// devices' cards and notifications say which agent, for what and from which device, with Stop
// (endFrom, as for any session); Screen Activity keeps it; everything it presses goes through the
// same input helper as a viewer's (remoteinput.js), paused while someone here uses the mouse or
// keyboard, never while the screen is locked; and what it sees is a still of one screen, asked of
// the capture page, never kept here. While an agent has this screen, what it could press here to
// widen what it may do (an Allow, the guardrails, another @screen from this computer's window) is
// taken only with someone at this computer (widen: their own input lately, and since the agent last
// pressed anything), so an agent can't let itself, another agent or a device in. It ends when the
// desktop app here goes (nothing would show it's on), and presses nothing where the input helper
// can't see someone here, nor on a screen whose lock isn't known.
import fs from 'node:fs'
import zlib from 'node:zlib'
import { totalmem } from 'node:os'
import path from 'node:path'
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { execFile } from 'node:child_process'
import { WebSocketServer } from 'ws'
import { dataFile, ensureDir, writeFileAtomic } from './paths.js'
import { noRoom } from './diskroom.js'
import * as failures from './failures.js'
import * as input from './remoteinput.js'
import { cleanInput, iceServers, RATE, MAX_FRAME, PAUSE_MS, ACCESS, LOCKED_WAIT_MINUTES, AGENT_SHOT, captureSize, packFrame, plainName, KEYS } from '../shared/remote.js'
import { placeEn } from '../shared/places.js'
import { provenDevice } from './relayproof.js'

const FILE = dataFile('remote.json')
const LOG_MAX = 200
const REFUSED_MAX = 100
const REPEAT_MS = 10 * 60000 // turned away again within this, for the same reason: counted on the last
const REFUSALS = new Set(['locked', 'denied', 'unanswered', 'password', 'device', 'stopped', 'blocked'])
const FAKE = process.env.BRIDGE_TEST_SCREEN === 'fake'
// The capture page starting: this long for it to connect, and as long again, once it has, for it to
// say which screens there are (a cold start opens a window and loads Bridge AI's page in it first,
// and macOS can be slow to list the screens).
const CAPTURE_WAIT_MS = Number(process.env.BRIDGE_REMOTE_CAPTURE_WAIT_MS) || 10000
// The desktop app reporting in when it's expected to (this server just started or its feed just
// dropped: the app connects again every few seconds), and after it was asked to reopen or opened.
const APP_BACK_MS = Number(process.env.BRIDGE_REMOTE_APP_BACK_MS) || 20000
const REOPEN_MS = Number(process.env.BRIDGE_REMOTE_REOPEN_MS) || 60000
// A fix offered in a session (Reopen Bridge AI there, say): chosen within this, or the session goes.
const FIX_MS = 60000
// Someone at this computer turning on Screen Recording for Bridge AI, once a device asked for it.
const ALLOW_MS = Number(process.env.BRIDGE_REMOTE_ALLOW_MS) || 3 * 60000
// What a session ends with when a guardrail turned it away, or this computer said no (said in Screen
// Activity, not the log).
const GUARDED = new Set([...REFUSALS, 'timeout', 'busy', 'here', 'changed', 'trial', 'off'])
// The capture page's way in (a token in need-capture, put in its window's address): good this long,
// once. BRIDGE_TEST_CAPTURE_TOKEN: the tests' own, good every time.
const TOKEN_MS = 2 * 60000
const TEST_TOKEN = process.env.BRIDGE_FIX_DRYRUN === '1' ? process.env.BRIDGE_TEST_CAPTURE_TOKEN || null : null
// Lines a device's tries can put in the log: this many a minute, each device; and through another of
// your computers, its own and all it speaks for together, this many.
const LOG_PER_MINUTE = 10
const LOG_PER_HOP = 20
// You quit the desktop app here and it couldn't say so to this server (desktop/main.js): it left this.
const QUIT_MARK = dataFile('remote-quit.json')
const IDLE_MS = 5 * 60000 // the capture window, with nothing to capture, closes after this long
// The guardrails' times (shared/remote.js ACCESS), shorter in tests.
const LOCK_MS = Number(process.env.BRIDGE_REMOTE_LOCK_MS) || ACCESS.lockMinutes * 60000
const ASK_MS = Number(process.env.BRIDGE_REMOTE_ASK_MS) || ACCESS.askSeconds * 1000
const CONTROL_IDLE_MS = Number(process.env.BRIDGE_REMOTE_CONTROL_IDLE_MS) || ACCESS.idleMinutes * 60000
const PASSWORD_WAIT_MS = 2 * 60000 // a password not typed in this long: the session goes
const PENDING_MAX = 2 // sessions of one device waiting at the password or for Allow, at once
const PENDING_TOTAL_MAX = 20 // sessions waiting at guardrails or starting across all devices
const SESSIONS_MAX = 12 // concurrent active remote viewer sessions across all devices
const INPUT_EVENTS_PER_SEC = 300 // per-session input event budget (past it, only releases of what's held go)
const INPUT_CHARS_PER_SEC = 4000 // per-session typed text character budget
const CLIP_PER_WINDOW = 6 // per-session clipboard operations per window
const CLIP_WINDOW_MS = 10000
// Wrong passwords through another of your computers, for every device it speaks for together, before
// all of them are locked out through it (each device has its own ACCESS.tries too): those within one
// lockout's time (LOCK_MS) count, so one device's tries, a lockout apart, never add up to it.
const HOP_TRIES = ACCESS.tries * 4
// Devices kept out here other than by you (this computer itself, or another of your computers saying
// so): at most this many, the oldest going first, said in the log. Those you kept out never go.
const AUTO_MAX = 500
// This computer's screen locked: a session waits this long for it, by the clock (looked at every
// LOCK_LOOK_MS, so the tests' clock can move it on).
const LOCKED_MS = LOCKED_WAIT_MINUTES * 60000
const LOCK_LOOK_MS = 1000
// An agent on this screen (@screen): a device past the guardrails for it has this long to send the
// message that gives it (agentReady's ticket, good once); a still of a screen, this long to come from
// the capture page; and while an agent has this screen, someone here has used its mouse or keyboard
// within this long for what widens access to be taken from this computer's windows (widen).
const TICKET_MS = 10 * 60000
const STILL_MS = Number(process.env.BRIDGE_REMOTE_STILL_MS) || 12000
const LOCAL_MS = Number(process.env.BRIDGE_REMOTE_LOCAL_MS) || 15000
// Nobody at the computer this long (or its screen locked): an agent's high-risk step waits for an
// Approve from the computer or a phone instead of counting down; one waits this long at most.
const NOBODY_MS = Number(process.env.BRIDGE_REMOTE_NOBODY_MS) || 120000
const APPROVE_MS = Number(process.env.BRIDGE_REMOTE_APPROVE_MS) || 120000
// What an agent presses is at the pixels of a screenshot no older than this (the screen moves on).
const SHOT_MS = 2 * 60000
// (Those windows, and when someone here or an agent last pressed something, on a monotonic clock:
// a wall clock set back or forward never opens or shuts one.)
const mono = () => performance.now()
const clean = (s, n = 60) => plainName(s, n)

const read = () => {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8'))
    const ids = (x) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string').slice(-500) : [])
    // (Kept out and New are never cut short, which would let one in: what's in them is bounded where
    // it's added instead: kept, auto.)
    const all_ = (x) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string' && v.length <= 81) : [])
    // (One from before kept those turned away in its log too.)
    const all = Array.isArray(d.log) ? d.log.filter((e) => e && typeof e === 'object') : []
    const turned = (e) => !e.source && REFUSALS.has(e.end)
    // Kept apart: blocked, kept out by you (in the list, Keep Out, Block This Device); fresh, New
    // (paired once a guardrail was set, not let in yet). One from before kept both in blocked.
    const fresh = all_(d.fresh)
    const through = d.through && typeof d.through === 'object' && !Array.isArray(d.through) ? d.through : {}
    return {
      control: d.control === true,
      password: d.password && typeof d.password.hash === 'string' && typeof d.password.salt === 'string' ? d.password : null,
      askFirst: d.askFirst === true,
      blocked: all_(d.blocked).filter((x) => !fresh.includes(x)),
      // Those of blocked kept out by this computer itself, or by another of your computers, rather than
      // by you (sync, shutFor, a computer's word that it unticked a phone: setDevice by 'computer'):
      // AUTO_MAX at most, the oldest going first. Yours never go but by your own hand.
      auto: all_(d.auto),
      known: Array.isArray(d.known) ? ids(d.known) : null,
      fresh,
      // The keys of the devices you kept out: one paired again with the same key is kept out again.
      outKeys: Array.isArray(d.outKeys) ? d.outKeys.filter((v) => typeof v === 'string' && v.length <= 200) : [],
      through: Object.fromEntries(Object.entries(through).filter(([k, v]) => /^[\w-]{1,40}\/[\w-]{1,40}$/.test(k) && v && typeof v === 'object').slice(-100)),
      notify: d.notify !== false,
      // When you quit the desktop app here yourself: Open Bridge AI isn't offered to a device until
      // it's opened here again.
      quit: typeof d.quit === 'string' ? d.quit : null,
      locks: d.locks && typeof d.locks === 'object' && !Array.isArray(d.locks) ? d.locks : {},
      log: all.filter((e) => !turned(e)).slice(-LOG_MAX),
      refused: [...all.filter(turned), ...(Array.isArray(d.refused) ? d.refused : [])].slice(-REFUSED_MAX),
    }
  } catch { return { control: false, password: null, askFirst: false, blocked: [], auto: [], known: null, fresh: [], outKeys: [], through: {}, notify: true, quit: null, locks: {}, log: [], refused: [] } }
}

// ---------- the Remote Access Password ----------
// scrypt, salted, its settings kept beside the hash so an older one still checks after they change,
// and is made again with these once it's typed right. OWASP's: N=2^17, r=8, p=1 (128 MB while it
// checks); a computer with less memory, their equal in time at less of it (2^16 and p=2, 2^15 and p=3).
const GB = 2 ** 30
const SCRYPT = totalmem() >= 4 * GB ? { N: 2 ** 17, r: 8, p: 1 } : totalmem() >= 2 * GB ? { N: 2 ** 16, r: 8, p: 2 } : { N: 2 ** 15, r: 8, p: 3 }
const hashOf = (pw, salt, o = SCRYPT) => new Promise((resolve, reject) => scrypt(String(pw).normalize('NFC'), salt, 32, { N: o.N, r: o.r, p: o.p, maxmem: 256 * o.N * o.r + 2 ** 20 }, (e, k) => (e ? reject(e) : resolve(k))))
async function makePassword(pw) {
  const salt = randomBytes(16)
  return { kdf: 'scrypt', ...SCRYPT, salt: salt.toString('base64'), hash: (await hashOf(pw, salt)).toString('base64'), at: new Date().toISOString() }
}
// { ok, stale }: stale, made with settings older than these.
async function passwordMatches(stored, pw) {
  if (!stored || typeof pw !== 'string' || !pw || pw.length > 1024) return { ok: false }
  const want = Buffer.from(stored.hash, 'base64')
  const o = { N: stored.N || 16384, r: stored.r || SCRYPT.r, p: stored.p || SCRYPT.p }
  const got = await hashOf(pw, Buffer.from(stored.salt, 'base64'), o).catch(() => null)
  return { ok: !!got && got.length === want.length && timingSafeEqual(got, want), stale: o.N !== SCRYPT.N || o.r !== SCRYPT.r || o.p !== SCRYPT.p }
}

// trialOn(): Remote Screen and Preview is on here (remoteScreen.on; a Beta Feature until 3.23.1, so
// "trial" in the codes other computers and their apps know). deviceOf(id): a device paired here
// (relay.js), or null.
// thisName(): this computer's name. os: 'mac' | 'windows' | 'linux'. hosted(): this computer's relay
// is Bridge AI's (each message counts against the account's allowance). isDevPort(port): one of
// this computer's dev servers (servers.js). screenAllowed(): on a Mac, whether macOS lets Bridge AI
// record the screen, looked at without asking (calls.js screen). devices(): the phones and computers
// paired here ({ id, name, kind }, relay.js); byKey(key): the one paired with that key, or null.
// onChange(): what Bridge AI shows of this changed. onBlocked(id): a device unticked here (an id, or
// hop/id for one through another of your computers), whose terminals, copies and sessions through
// this computer to another end too.
// tell(event): your other devices told of a session, control taken or an ask (screentell.js), and
// what became of it ({ sent, computers }). notifyTo(): where that goes, for Settings. blockThere(hop,
// id): a device that came through another of your computers (hop, its device here) blocked there.
// version: this Bridge AI's (a device offers Update to one older than its own). openApp(): the
// desktop app opened here when it isn't (index.js), or null where there's none to open (from a
// terminal); log(line): a line in this server's log. here(req): the request is this computer's own
// page (not a device's, nor Tailscale's): index.js atThisComputer. onAgentEnd({ id, pane, why, by }):
// an agent's use of this screen ended here (Stop, a guardrail changed), for screenuse.js.
// onUntick(id): a device you unticked here (setDevice: here, Block This Device, or another of your
// computers blocking one that came through it), which this computer passes on to the others its
// phones reach (index.js). onTick(id): one you ticked here (let in again).
export function makeRemote({ trialOn, deviceOf, thisName, os, hosted = () => false, isDevPort = async () => false, screenAllowed = async () => null, grants = async () => null, screenPipe = () => 'relay', devices = () => [], byKey = () => null, onChange = () => {}, onBlocked = () => {}, onUntick = () => {}, onTick = () => {}, tell: tellDevices = async () => null, notifyTo = () => ({}), blockThere = async () => null, version = null, openApp = null, log: logOut = (line) => console.log(line), here = (req) => !req.headers['x-bridge-relay'], onAgentEnd = () => {}, meetingNow = () => null }) {
  // One line each, whatever is in it: nothing in it starts another.
  const log = (line) => logOut(String(line).replace(/[\r\n\u2028\u2029]+/g, ' '))
  let conf = read()
  const save = () => { ensureDir(path.dirname(FILE)); writeFileAtomic(FILE, JSON.stringify(conf, null, 2), { mode: 0o600 }) }
  // Control turned on before it needed a password: off, so setting one later doesn't turn it back on.
  if (conf.control && !conf.password) { conf.control = false; save() }
  const sessions = new Map() // id -> session
  const desktops = new Set() // the desktop app's own feeds (index.js /api/events): fn(event)
  // The capture page once it's connected: { ws, ready (it said which screens there are), old (its app
  // went, or is going: reopening, quitting, or its window closing as idle), sources, permission,
  // none, problem, p2p, listed (how many times it has said), at }. Only one ready and not old is used.
  let capture = null
  const readyPage = () => (capture && capture.ready && !capture.old ? capture : null)
  let idleTimer = null
  let sink = null // what presses keys here, while anything controls this computer
  let sinkError = null
  let pausedUntil = 0
  let localAt = -Infinity // when someone here last used the mouse or keyboard, as the input helper saw it (mono)
  let agentAt = 0 // when an agent last pressed something here (@screen), or let go of what it held
  let escAt = [] // the Esc key here, its last presses (Esc twice stops agents)
  let secureOn = false // macOS's Secure Input on (a password field): the watch hears no keys, so agents wait
  let refusedAt = 0 // the helper last refused an agent's text or ⌘V there
  let stopKeyOk = null // the app's Stop key: registered (true), held by another app (false), not tried yet
  // The app's companion and badge left out of the screen's pictures, as the app last said: true, false
  // (the helper couldn't), null (not said yet: agents are shown nothing, while the app is here, until it says).
  let overlayHidden = null
  // Whether the input helper sees someone here (remoteinput.js onWatch): true, false (its watch
  // didn't start), 'pointer' (X11: only where the pointer is), null (not said yet).
  let watching = null
  const asks = new Map() // Ask Here First, waiting on an answer here: id -> ask
  const stills = new Map() // an agent's still on its way from the capture page: id -> what takes it
  const pending = new Set() // sessions at the password, or waiting for Allow
  // Sessions past the guardrails, their screen not started yet (waiting on the capture page, or on
  // a fix): what ends sessions ends these too, and they're shown with Stop as the others are.
  const opening = new Set()
  // This computer's screen locked, as the desktop app last said: true, false, or null where it isn't
  // known (Linux, an app older than this, no app). Each word the app says is numbered (n, in that
  // run of it: id), so an older one coming in late (with a capture page's list) doesn't undo a newer.
  let lock = { locked: null, id: null, n: -1 }
  const screenLocked = () => lock.locked === true

  // What waits on the capture page or the desktop app (until): each is looked at again on any change.
  const waits = new Set()
  const poke = () => { for (const fn of [...waits]) fn() }
  const until = (test, ms) => new Promise((resolve) => {
    if (test()) return resolve(true)
    const done = (v) => { clearTimeout(tm); waits.delete(look); resolve(v) }
    const look = () => { if (test()) done(true) }
    const tm = setTimeout(() => done(!!test()), Math.max(0, ms))
    waits.add(look)
  })
  // The desktop app: open while its feed is, except a feed of the app that was asked to reopen,
  // until it's gone (or it didn't go within REOPEN_MS: then it's open after all). Expected to report
  // in soon: this server just started (the app connects its feed again every few seconds), its feed
  // just dropped, or it was asked to reopen, or opened, a moment ago.
  const started = Date.now()
  const app = { gone: 0, reopen: 0, opened: 0, came: 0 }
  const leaving = new Set()
  const desktopOpen = () => {
    if (leaving.size && Date.now() - app.reopen > REOPEN_MS) leaving.clear()
    return [...desktops].some((fn) => !leaving.has(fn))
  }
  const backBy = () => Math.max(started + APP_BACK_MS, app.gone + APP_BACK_MS, app.reopen + REOPEN_MS, app.opened + REOPEN_MS)
  const expected = () => !desktopOpen() && Date.now() < backBy()
  const appBack = () => (desktopOpen() ? Promise.resolve(true) : until(desktopOpen, backBy() - Date.now()))
  const toDesktop = (ev) => { for (const fn of desktops) { try { fn(ev) } catch { /* gone */ } } }
  // One line in this server's log for each start that didn't work, and each thing done to make one
  // work: who (when it's for a device), and what it was. (Never what's on the screen, nor the password.)
  const whoSaid = (s) => (s.for ? `${s.by.name} (for ${s.for})` : s.by.name)
  const note = (s, what) => log(`${new Date().toISOString()} Remote Screen: ${s ? `${whoSaid(s)}: ` : ''}${what}`)
  // A device's tries: LOG_PER_MINUTE lines a minute each, at most, and LOG_PER_HOP for a computer
  // and every device it says it speaks for (s.key hop/id), by that computer (s.by.id, the one paired
  // here). The oldest kept go first past 500.
  const saidBy = new Map() // device key -> when it put a line in, the last minute's
  const recent = (k, now) => (saidBy.get(k) || []).filter((x) => now - x < 60000)
  const mayNote = (s) => {
    const now = Date.now()
    const hop = s.by.id
    const mine = recent(s.key, now)
    const all = [...saidBy.keys()].filter((k) => k === hop || k.startsWith(`${hop}/`)).reduce((n, k) => n + recent(k, now).length, 0)
    if (mine.length >= LOG_PER_MINUTE || all >= LOG_PER_HOP) return false
    saidBy.delete(s.key)
    saidBy.set(s.key, [...mine, now])
    while (saidBy.size > 500) saidBy.delete(saidBy.keys().next().value)
    return true
  }
  const tell = (ws, msg) => { if (ws?.readyState === 1) ws.send(JSON.stringify(msg)) }
  const rate = (s) => Math.min(s.slow || hosted() ? RATE.hosted : RATE.own, s.kind === 'page' ? RATE.own : 99)
  // Control is on only with a password set (an older remote.json may have it on without one).
  const controlOn = () => conf.control && !!conf.password
  // Whether a session may press anything now: a page always (it's that app, not this computer); a
  // screen once it was allowed control, while it shows a whole screen (where the pointer goes is known).
  // (An agent given this screen: for as long as it has it.)
  const ctl = (s) => (s.kind === 'page' ? !s.grant : s.kind === 'agent' ? !!s.may : !!s.may && s.source?.kind === 'screen')
  const watchers = () => [...sessions.values()].filter((x) => x.kind === 'screen')
  const agents = () => [...sessions.values()].filter((x) => x.kind === 'agent')
  // The desktop app's badge: who sees this screen, and who asks to (Ask Here First); and each agent
  // using it. (With those still connecting: past the guardrails, the screen not started yet, or
  // waiting on a fix.)
  const badgeList = () => [...watchers().map(shown), ...agents().map(shown), ...[...opening].map(shownWaiting)]
  const toBadge = () => toDesktop({ t: 'sessions', list: badgeList(), asks: [...asks.values()].map(shownAsk) })

  // ---------- what can be seen and done here ----------
  const desktopNeeded = () => `Open the Bridge AI app on ${thisName()}: its screen can be seen while the app runs there.`
  // What fixes each, from another of your devices, past the guardrails: Open Bridge AI here (it
  // isn't running, and there's an app to open: only with a Remote Access Password set, as control
  // asks, and never once you quit the app here yourself, until it's opened here again), Allow
  // Screen Recording (System Settings, opened here for someone at this computer), Reopen Bridge AI here.
  const canOpen = () => !!conf.password && !conf.quit && typeof openApp === 'function' && !!openApp(false)
  const permissionWhy = () => `macOS doesn't let Bridge AI record the screen on ${thisName()}. On ${thisName()}, turn on Bridge AI in System Settings › Privacy & Security › Screen & System Audio Recording.`
  // local: for an agent at this computer's own screen, given it from this computer's own window (Computer
  // Use's box, or @screen typed here), which needs no Remote Screen and Preview: that's for your other
  // devices only.
  function screenStatus({ local = false } = {}) {
    if (!trialOn() && !local) return { can: false, code: 'trial', why: `Remote Screen and Preview is off on ${thisName()}. Turn it on there in ${placeEn('remote-screen-on')}.` }
    if (os === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY && !FAKE && !capture) return { can: false, code: 'noDisplay', why: `${thisName()} has no screen to show (Bridge AI runs there without a desktop, as on a server or in Docker).` }
    const permission = capture?.permission || null
    if (permission === 'denied' || permission === 'restricted') return { can: false, code: 'screenPermission', permission, why: permissionWhy(), ...(permission === 'denied' && os === 'mac' && desktopOpen() ? { fix: 'allow' } : {}) }
    if (capture || FAKE) return { can: true, permission, sources: readyPage() ? capture.sources : FAKE && !capture ? FAKE_SOURCES : null, p2p: !!capture?.p2p }
    // (The app just started, or is reopening: it's waited for, in the session.)
    if (desktopOpen() || expected()) return { can: true, permission, sources: null, p2p: true }
    return { can: false, code: 'noApp', why: desktopNeeded(), ...(canOpen() ? { fix: 'open' } : {}) }
  }
  const passwordFirst = () => `Control needs a Remote Access Password on ${thisName()}. Set one there in ${placeEn('remote')}, then turn on "Let my other devices control this computer".`
  async function controlStatus(o) {
    const st = await input.status(o)
    return { on: controlOn(), ...st, ...(sinkError === 'accessibility' ? { allowed: false } : {}), ...(!conf.password ? { needs: 'password', ...(st.can ? { why: passwordFirst() } : {}) } : {}) }
  }
  const limits = () => ({ tries: ACCESS.tries, lockMinutes: Math.round(LOCK_MS / 60000) || 1, askSeconds: Math.round(ASK_MS / 1000), idleMinutes: Math.round(CONTROL_IDLE_MS / 60000) || 1, passwordMin: ACCESS.passwordMin })
  // The guardrails, as this computer itself sees them (never the password itself, nor its hash).
  // fresh: paired since a guardrail was set (New), so unticked until it's let in here. out: kept out
  // by you, which holds with Remote Screen and Preview off too. Then the devices seen coming through another
  // of your computers (through: its name), each by that computer and its id there, as the lockout
  // keeps them (hop/id).
  function accessStatus() {
    sync()
    const locks = activeLocks()
    const list = devices()
    const lockOf_ = (id) => locks.find((l) => l.id === id)?.until || null
    const kindOf = (k) => (k === 'computer' ? 'computer' : 'phone')
    // older: a computer on a Bridge AI from before its devices were told apart from it (relay.js
    // builtOf), whose devices this list can't keep out apart from it; with its version.
    // twin: a phone paired with the code another of your computers handed it, as that phone comes
    // through that computer (hop/id): the same phone, for certain.
    const own = list.map((d) => ({ id: d.id, name: clean(d.name) || 'A device', kind: kindOf(d.kind), allowed: !conf.blocked.includes(d.id) && !conf.fresh.includes(d.id), fresh: conf.fresh.includes(d.id), out: conf.blocked.includes(d.id), locked: lockOf_(d.id), ...(d.kind === 'computer' && !d.forDevices ? { older: true, version: d.version || null } : {}), ...(d.through ? { pairedThrough: clean(d.through.name) || 'Another computer' } : {}), k: deviceOf(d.id)?.key || null, twin: d.through ? `${d.through.id}/${d.through.for}` : null }))
    const via = Object.entries(conf.through).map(([key, v]) => {
      const hop = list.find((d) => d.id === key.split('/')[0])
      return hop && { id: key, name: clean(v.name) || 'A device', kind: kindOf(v.kind), through: clean(hop.name) || 'Another computer', allowed: !conf.blocked.includes(key) && !conf.fresh.includes(key), fresh: conf.fresh.includes(key), out: conf.blocked.includes(key), locked: lockOf_(key), k: v.key || null }
    }).filter(Boolean)
    // The same phone can be listed more than once (paired here, and through each of your other
    // computers it's paired with): same, the others that may be it, by its key or its name, for
    // Settings to offer keeping them out too. (Never the key itself.)
    const all = [...own, ...via]
    const named = (x) => x.name.trim().toLowerCase()
    const devicesShown = all.map(({ k, twin, ...d }) => ({ ...d, same: all.filter((x) => x.id !== d.id && ((k && x.k === k) || named(x) === named(d) || (twin && x.id === twin) || (x.twin && x.twin === d.id))).map((x) => x.id) }))
    return {
      password: !!conf.password, passwordAt: conf.password?.at || null,
      askFirst: !!conf.askFirst,
      devices: devicesShown,
      locks,
      limits: limits(),
    }
  }
  // device: the one asking (relay.js id; 'page', another way that isn't this computer itself), or
  // null here. A device is told its own standing and the screens it may pick: behind a guardrail (a
  // password, Ask Here First, a device not allowed) not the windows' titles, nor is the capture page
  // started for it (that waits for the session's own way in); and never the record, who else is
  // looking, what's asked here, nor the other devices.
  async function status({ sources = false, device = null } = {}) {
    const guarded = !!device && (!!conf.password || conf.askFirst || !allows(device))
    // (Started, and waited for a while: a session waits on the same start for the rest.)
    if (sources && !guarded && trialOn() && !readyPage() && desktopOpen()) await Promise.race([needCapture().catch(() => {}), new Promise((r) => { setTimeout(r, CAPTURE_WAIT_MS).unref?.() })])
    else if (sources && !guarded && readyPage()) await askSources().catch(() => {})
    // macOS asks about Screen Recording the first time the screen is taken (someone looks), never
    // before; until then, whether it's allowed, as macOS says without asking.
    const screen = screenStatus()
    // (Behind a guardrail, not even which screens: Which screen? comes in the session, past them.)
    if (device && screen.sources) screen.sources = guarded ? [] : screen.sources.map(forViewer)
    // Whether it's locked: this computer itself only (a device is told in a session it may start).
    if (!device) screen.locked = lock.locked
    if (os === 'mac' && !screen.permission && trialOn()) { const a = await screenAllowed().catch(() => null); if (a != null) screen.permission = a ? 'ok' : 'ask' }
    const base = {
      on: trialOn(), name: thisName(), os, ...(version ? { version } : {}),
      screen,
      control: await controlStatus(),
      preview: { can: trialOn() && (desktopOpen() || FAKE), why: !trialOn() ? null : desktopOpen() || FAKE ? null : desktopNeeded() },
      // (This Bridge AI gives an agent this screen for a task, @screen: a device's Remote Screen
      // offers Hand to an agent. One from before doesn't say so, and isn't offered it.)
      agents: true,
    }
    if (device) {
      const lock = lockedFor({ key: device, by: { id: device } })
      return { ...base, notify: { on: conf.notify }, access: { password: !!conf.password, askFirst: !!conf.askFirst, limits: limits(), you: { allowed: allows(device), locked: lock ? new Date(lock.until).toISOString() : null } } }
    }
    const latest = (e) => (e.ended ? Date.parse(e.ended) : Infinity)
    const newest = (list) => list.sort((a, b) => latest(b) - latest(a) || Date.parse(b.started) - Date.parse(a.started))
    return {
      ...base,
      access: accessStatus(),
      // Where its notifications go, at this computer only (a device is told whether they're on).
      notify: { on: conf.notify, ...notifyTo() },
      asks: [...asks.values()].map(shownAsk),
      paused: pausedUntil > mono(),
      sessions: [...[...sessions.values()].map(shown), ...[...opening].map(shownWaiting)],
      log: newest([...conf.log.slice(-50), ...conf.refused.slice(-50)]),
      unseen: newest([...conf.log.filter((e) => !e.seen && e.kind === 'screen' && e.ended), ...conf.refused.filter((e) => !e.seen)]),
    }
  }
  const shown = (s) => ({ id: s.id, kind: s.kind, by: s.by, for: s.for, source: { kind: s.source.kind, name: s.source.name, port: s.source.port }, control: ctl(s), controlled: s.controlled, via: s.via, started: new Date(s.started).toISOString(), told: s.told, ...(s.agent ? { agent: { name: s.agent.name, task: s.agent.task, pane: s.agent.pane, ...(watching === false ? { noWatch: true } : {}), state: secureOn ? 'paused' : s.companion?.state || 'working', ...(secureOn ? { paused: 'secure' } : {}), ...(s.companion?.caption ? { caption: s.companion.caption } : {}), ...(s.countdown ? { countdown: { id: s.countdown.id, text: s.countdown.text, ...(s.countdown.words ? { words: s.countdown.words } : {}), until: new Date(s.countdown.until).toISOString(), ...(s.countdown.needs ? { needs: s.countdown.needs } : {}) } } : {}) }, ...(s.here ? { here: true } : {}) } : {}) })
  const shownWaiting = (s) => ({ id: s.id, kind: 'screen', by: s.by, for: s.for, source: null, control: false, controlled: false, via: null, started: new Date(s.started).toISOString(), told: s.told, waiting: true })
  // Who asks, what kind of device and how it came (straight, or through which of your computers),
  // and what for: the screen (and control), or an app.
  // (Or to give an agent this screen: which one.)
  const shownAsk = (a) => ({ id: a.id, by: a.by, for: a.for, ...(a.for ? { forKind: a.s?.forKind || 'phone' } : {}), control: a.control, ...(a.port ? { port: a.port } : {}), ...(a.agent ? { agent: a.agent } : {}), at: new Date(a.at).toISOString(), until: new Date(a.until).toISOString() })

  // ---------- the capture page ----------
  // The desktop app opens it when it's needed, and closes it once nothing has been seen for a while.
  // Ready once it has said which screens there are: before that, nothing is taken from it (nor is
  // the tests' stand-in's list used in its place). One start at a time, however many sessions wait on
  // it. Each try waits CAPTURE_WAIT_MS for the page to connect, and as long again once it has, for it
  // to list the screens; a try that gets neither asks the app for a fresh window (one that never
  // loaded, or hangs, closed first). The app not open: waited for while it's expected (expected).
  // Rejects with why: code noApp, or noCapture with cause window (the page never connected) or list
  // (it connected and never said which screens).
  // The capture page's way in: a token for each ask (need-capture), good once and for TOKEN_MS.
  const tokens = new Map() // token -> when it was given
  const tokenFor = () => {
    const now = Date.now()
    for (const [k, at] of tokens) if (now - at > TOKEN_MS) tokens.delete(k)
    while (tokens.size >= 8) tokens.delete(tokens.keys().next().value)
    const k = randomBytes(18).toString('base64url')
    tokens.set(k, now)
    return k
  }
  const needs = (more = {}) => ({ t: 'need-capture', token: tokenFor(), ...more })
  let starting = null
  function needCapture() {
    if (readyPage()) return Promise.resolve(capture)
    starting ||= startCapture().finally(() => { starting = null; poke(); idleLater() })
    return starting
  }
  async function startCapture() {
    let connected = false
    let tries = [false, true]
    // A page connected already, its screens on their way: those first, and a fresh one after.
    const was = capture && !capture.old ? capture : null
    if (was) {
      if (await until(() => was.ready || capture !== was, CAPTURE_WAIT_MS) && readyPage() === was) return was
      if (capture === was) { connected = true; tries = [true] }
    }
    for (const fresh of tries) {
      if (!(await appBack())) throw Object.assign(new Error(desktopNeeded()), { code: 'noApp' })
      const stale = fresh ? capture : null
      if (fresh) note(null, `the capture window didn't ${connected ? 'list the screens' : 'connect'} within ${Math.round(CAPTURE_WAIT_MS / 1000)} seconds: asked the app for a fresh one`)
      toDesktop(needs(fresh ? { fresh: true } : {}))
      const page = () => (capture && capture !== stale && !capture.old ? capture : null)
      await until(() => page() || !desktopOpen(), CAPTURE_WAIT_MS)
      const c = page()
      if (c) {
        connected = true
        if (await until(() => c.ready || capture !== c, CAPTURE_WAIT_MS) && readyPage() === c) return c
      }
      // (The app went meanwhile, reopening say: waited for, then asked again.)
      if (!desktopOpen()) { if (await appBack()) return startCapture(); throw Object.assign(new Error(desktopNeeded()), { code: 'noApp' }) }
    }
    throw Object.assign(new Error(connected ? `Bridge AI on ${thisName()} opened its screen sharing but never said which screens there are: ${os === 'mac' ? 'macOS' : os === 'windows' ? 'Windows' : 'the system'} didn't list them in time.` : `The Bridge AI app on ${thisName()} didn't open its screen sharing.`), { code: 'noCapture', cause: connected ? 'list' : 'window' })
  }
  // Its screens again: true once it has said (or false after ms).
  function askSources(ms = 4000) {
    const c = readyPage()
    if (!c) return Promise.resolve(false)
    const n = c.listed
    tell(c.ws, { t: 'sources?' })
    return until(() => capture !== c || c.listed > n, ms)
  }
  // Nothing to capture for a while: the window closes. Not while a session is starting (its screen
  // about to be taken), and from then on the page isn't ready (a session after it gets a new one).
  function idleLater() {
    clearTimeout(idleTimer)
    const busy = () => [...sessions.values()].some((s) => s.provider === 'capture' || s.kind === 'agent') || opening.size > 0 || !!starting
    if (busy()) return
    idleTimer = setTimeout(() => { if (busy()) return; if (capture) capture.old = true; toDesktop({ t: 'capture-idle' }) }, IDLE_MS)
    idleTimer.unref?.()
  }
  function onCapture(ws) {
    const was = capture
    const c = { ws, ready: false, sources: null, permission: null, p2p: false, listed: 0, at: Date.now(), next: null }
    capture = c
    if (was && was.ws !== ws) try { was.ws.close(1000, 'replaced') } catch { /* closed */ }
    poke()
    ws.on('message', (data, binary) => {
      if (capture !== c) return
      if (binary) {
        const target = c.next
        c.next = null
        const s = sessions.get(target)
        if (s) frameIn(s, data)
        return
      }
      let m
      try { m = JSON.parse(String(data)) } catch { return }
      if (m.t === 'hello' || m.t === 'sources') {
        c.sources = Array.isArray(m.sources) ? m.sources.slice(0, 80).map(cleanSource).filter(Boolean) : []
        c.permission = typeof m.permission === 'string' ? m.permission : null
        // No screens: why, as far as the app could tell ('reopen': Screen Recording turned on since it
        // started), and what macOS said.
        c.none = m.none === 'reopen' || m.none === 'none' ? m.none : null
        c.problem = clean(m.problem, 200) || null
        c.p2p = m.p2p === true
        c.ready = true
        c.listed++
        // (With the screen locked or not, as the app said when it listed them.)
        if (m.lock && typeof m.lock === 'object') setLocked(m.lock)
        if (m.t === 'hello') idleLater()
        poke()
        onChange()
        return
      }
      // A still an agent asked for (agentStill), by the id it was asked with: no other.
      if (m.t === 'still') { if (typeof m.id === 'string') stills.get(m.id)?.(m); return }
      const s = sessions.get(m.session)
      // The pictures that follow are that session's; one that has ended gets none, nor another its.
      if (m.t === 'frame') { c.next = s?.provider === 'capture' ? s.id : null; return }
      if (!s || s.provider !== 'capture') return
      if (m.t === 'offer' || m.t === 'ice') return tell(s.viewer, { t: m.t, ...(m.sdp ? { sdp: String(m.sdp) } : {}), ...(m.c ? { c: m.c } : {}) })
      if (m.t === 'started') { s.size = { w: m.w | 0, h: m.h | 0 }; return tell(s.viewer, { t: 'size', w: s.size.w, h: s.size.h }) }
      if (m.t === 'input') return applyInput(s, m.evs)
      if (m.t === 'thumbs') return thumbsOut(s, m.list)
      // Its screen not taken (or stopped) as it's locked: the session waits for it to be unlocked;
      // unlocked already, by a newer word of the app's, taken again now.
      if (m.t === 'locked') { setLocked(m.lock && typeof m.lock === 'object' ? m.lock : { locked: true }); return screenLocked() ? lockOn(s) : takeAgain(s) }
      if (m.t === 'error') {
        // (Locked meanwhile, as the app said: waited for, not ended.)
        if (screenLocked()) return lockOn(s)
        // Not taken, tried twice there: said plainly (and what the system said, as detail), and why
        // in this computer's log.
        if (m.code !== 'capture') return end(s, 'error', clean(m.why, 300) || 'The screen couldn\'t be shared')
        const detail = clean(m.detail, 200)
        if (mayNote(s)) note(s, `the screen couldn't be taken: ${detail || 'no reason given'}`)
        return end(s, 'error', cantStart(), { code: 'capture', ...(detail ? { detail } : {}) })
      }
    })
    ws.on('close', () => {
      if (capture !== c) return
      capture = null
      for (const fn of [...stills.values()]) fn({ error: 'gone' })
      // (An agent's use too: nothing here would show it's on.)
      for (const s of [...sessions.values()]) if (s.provider === 'capture' || s.kind === 'agent') end(s, 'lost', `The Bridge AI app on ${thisName()} stopped sharing its screen.`)
      poke()
      onChange()
    })
  }
  const cleanSource = (x) => {
    if (!x || typeof x.id !== 'string') return null
    const b = x.bounds && Number.isFinite(x.bounds.width) ? { x: +x.bounds.x || 0, y: +x.bounds.y || 0, width: +x.bounds.width, height: +x.bounds.height, ...(x.bounds.px && Number.isFinite(x.bounds.px.width) ? { px: { x: +x.bounds.px.x || 0, y: +x.bounds.px.y || 0, width: +x.bounds.px.width, height: +x.bounds.px.height } } : {}) } : null
    // (A window's app, as the capture helper says whose it is, and where it is on the desktop, in
    // points: for an app set to Never, kept out of what Computer Use is shown. Never its bounds, which
    // a window shared in Remote Screen doesn't have.)
    const f = x.kind === 'window' && x.frame && Number.isFinite(x.frame.width) ? { x: +x.frame.x || 0, y: +x.frame.y || 0, width: +x.frame.width, height: +x.frame.height } : null
    const whose = x.kind === 'window' && typeof x.bundle === 'string' && x.bundle ? { bundle: clean(x.bundle, 120), app: clean(x.app, 80) } : {}
    return { id: x.id.slice(0, 120), name: clean(x.name, 80) || 'Screen', kind: x.kind === 'window' ? 'window' : 'screen', w: x.w | 0, h: x.h | 0, primary: !!x.primary, scale: Number.isFinite(x.scale) ? Math.min(8, Math.max(0.5, x.scale)) : null, bounds: b, ...(f ? { frame: f } : {}), ...whose }
  }
  // (The tests' stand-in's only with no capture page: one that hasn't said yet has none.)
  const sourceList = () => (capture ? readyPage()?.sources || [] : FAKE ? FAKE_SOURCES : [])
  const forViewer = ({ id, name, kind, w, h, primary, scale }) => ({ id, name, kind, w, h, primary, scale })

  // ---------- a still of each screen, for the viewer's Which screen? ----------
  // Only in a session (past the guardrails), at most every few seconds, each one a picture of its own
  // (a JPEG the desktop app made, or the stand-in's drawing) of a screen that's there.
  const THUMB = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/
  function askThumbs(s) {
    // (Nor while it's locked: nothing of a locked screen is taken.)
    if (Date.now() - (s.thumbsAt || 0) < 3000 || s.lockedAt || screenLocked()) return
    s.thumbsAt = Date.now()
    if (s.provider === 'capture') return tell(capture?.ws, { t: 'thumbs', session: s.id })
    for (const x of sourceList().filter((y) => y.kind === 'screen')) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${x.w}" height="${x.h}" viewBox="0 0 ${x.w} ${x.h}"><rect width="100%" height="100%" fill="hsl(${Math.round(x.w / 7) % 360},55%,42%)"/><text x="50%" y="50%" font-family="sans-serif" font-size="${Math.round(Math.min(x.w, x.h) / 8)}" fill="#fff" text-anchor="middle">${x.name.replace(/[<&>]/g, '')}</text></svg>`
      tell(s.viewer, { t: 'thumb', id: x.id, data: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` })
    }
  }
  function thumbsOut(s, list) {
    if (!Array.isArray(list)) return
    const screens = new Set(sourceList().filter((x) => x.kind === 'screen').map((x) => x.id))
    for (const x of list.slice(0, 12)) if (x && screens.has(x.id) && typeof x.data === 'string' && x.data.length <= 80000 && THUMB.test(x.data)) tell(s.viewer, { t: 'thumb', id: x.id, data: x.data })
  }

  // ---------- the guardrails ----------
  // Once any is set (a password, Ask Here First, a device you kept out), a device paired after that
  // starts unticked (New): let in here, it may connect. One you kept out stays counted when it unpairs
  // itself (its id stays in blocked), so the guardrail is yours to take off, not its. The devices
  // paired before this was kept are known.
  const guarded = () => !!conf.password || conf.askFirst || conf.blocked.length > 0
  // Kept out: by you (never undone but by you), or else (auto: this computer itself, or another of your
  // computers saying so), AUTO_MAX of those at most.
  function keepOut(ids, { auto = false } = {}) {
    const add = ids.filter(Boolean)
    if (!add.length) return
    if (auto) {
      const fresh = add.filter((x) => !conf.blocked.includes(x))
      conf.auto = [...conf.auto.filter((x) => !fresh.includes(x)), ...fresh]
      if (conf.auto.length > AUTO_MAX) {
        const gone = conf.auto.slice(0, conf.auto.length - AUTO_MAX)
        conf.auto = conf.auto.slice(-AUTO_MAX)
        conf.blocked = conf.blocked.filter((x) => !gone.includes(x))
        log(`${new Date().toISOString()} Which Devices May Connect: more than ${AUTO_MAX} devices kept out here other than by you; the ${gone.length} kept out longest of those are no longer (those you kept out stay)`)
      }
    } else conf.auto = conf.auto.filter((x) => !add.includes(x))
    conf.blocked = [...new Set([...conf.blocked, ...add])]
  }
  // New entries for what isn't here any more (a device unpaired, or one seen through another of your
  // computers that this computer no longer keeps: conf.through), so New never needs cutting short.
  const tidyFresh = () => { const ids = new Set(devices().map((d) => d.id)); conf.fresh = conf.fresh.filter((x) => ids.has(x) || !!conf.through[x]) }
  function sync() {
    const list = devices()
    if (!conf.known) { conf.known = list.map((d) => d.id); save(); return }
    const fresh = list.filter((d) => !conf.known.includes(d.id))
    if (!fresh.length) return
    const block = guarded()
    conf.known = [...conf.known, ...fresh.map((d) => d.id)].slice(-500)
    // Paired again with a key you kept out: kept out again. Else New, once a guardrail is set; but a
    // phone that paired with the code another of your computers handed it (relay.js handCode) is the
    // phone you let in here as it comes through that computer (hop/id), so it's let in as that is, and
    // kept out as that is. Kept out too while another pairing of the same phone through the same
    // computer is kept out here (a new key each time never gets it back in). Let in only as one let in
    // that way: one that's New there is New here too, whether Remote Screen and Preview is on or not.
    const twin = (d) => (d.through ? `${d.through.id}/${d.through.for}` : null)
    const sibling = (d) => !!d.through && list.some((x) => x.id !== d.id && x.through?.id === d.through.id && x.through.for === d.through.for && conf.blocked.includes(x.id))
    const out = fresh.filter((d) => conf.outKeys.includes(deviceOf(d.id)?.key) || (twin(d) && conf.blocked.includes(twin(d))) || sibling(d))
    keepOut(out.map((d) => d.id), { auto: true })
    const letIn = (d) => !!twin(d) && !!conf.through[twin(d)] && !conf.fresh.includes(twin(d)) && !conf.blocked.includes(twin(d)) && !throughOut(twin(d))
    if (block) conf.fresh = [...new Set([...conf.fresh, ...fresh.filter((d) => !out.includes(d) && !letIn(d)).map((d) => d.id)])]
    tidyFresh()
    save()
    onChange()
  }
  // Ticked: neither kept out nor New. (Looked at on every request a device makes: the list of
  // devices is asked for only when this one hasn't been seen here yet.)
  // A phone that paired here with the code another of your computers handed it, while that computer
  // isn't let in here: kept out with it (it came only through it).
  // Paired here and not kept yet (Keep, where the app says it paired: relay.js unkept). Any program here
  // can pair a device of its own, so until you keep it, it has nothing of this screen.
  const unkept = (id) => { const d = deviceOf(id); return !!d?.fresh && !d.through }
  const viaOut = (id) => { const t = deviceOf(id)?.through; return !!t?.id && t.id !== id && !admits(t.id) }
  const allows = (id) => { if (!id) return false; if (!conf.known?.includes(id)) sync(); return !conf.blocked.includes(id) && !conf.fresh.includes(id) && !viaOut(id) }
  // Which Devices May Connect for everything a device does here (letin.js), not only the screen. One
  // you kept out gets nothing, whether Remote Screen and Preview is on or not. One New (paired once a
  // guardrail was set) waits to be let in while it's on; off, nothing else is asked of anyone (no
  // screen, no password), and it's still New for when it's on again. A computer nobody set up for
  // this keeps no one out: only you do, or a guardrail you set.
  function admits(id) { if (!id) return false; if (!conf.known?.includes(id)) sync(); return !conf.blocked.includes(id) && !(trialOn() && conf.fresh.includes(id)) && !viaOut(id) }
  // A device through another of your computers (hop, a computer paired here; via: { id, name, kind,
  // key } as that computer says): null when it may, else who isn't let in here, 'computer' (the
  // hop) or 'device'. That device is kept out when you kept it out here as it comes through that
  // computer (hop/id, as the lockout keeps it), or, when it's paired here too with the same key, as
  // it is here. A phone keeps a key of its own for each computer it's paired with (a browser, the
  // Android app), so most aren't known here as the same device: those are kept out through each
  // computer apart.
  // One seen through a computer for the first time once a guardrail is set here starts New, as one
  // paired here would; one with a key you kept out, kept out.
  // A computer too old to say which of its devices it's for (via.unknown), once a guardrail is set
  // here: 'update', as its devices can't be told apart (its own requests, as itself, go on as before).
  function shutFor(hop, via = null) {
    if (!admits(hop)) return via ? 'computer' : 'device'
    if (via?.unknown && deviceOf(hop)?.kind === 'computer') return guarded() ? 'update' : null
    if (!via?.id || deviceOf(hop)?.kind !== 'computer') return null
    const key = `${hop}/${via.id}`
    const was = conf.through[key]
    const name = clean(via.name) || 'A device'
    const kind = via.kind === 'computer' ? 'computer' : 'phone'
    const vkey = typeof via.key === 'string' && via.key.length <= 200 ? via.key : null
    if (!was || was.name !== name || was.kind !== kind || (vkey && was.key !== vkey)) {
      conf.through = Object.fromEntries([...Object.entries(conf.through).filter(([k]) => k !== key), [key, { name, kind, ...(vkey ? { key: vkey } : {}), at: was?.at || new Date().toISOString() }]].slice(-100))
      // (Known here by its key as one you let in: the same device, not New.)
      const twin = vkey ? byKey(vkey) : null
      if (!was && vkey && conf.outKeys.includes(vkey)) keepOut([key], { auto: true })
      else if (!was && guarded() && !(twin && allows(twin.id))) conf.fresh = [...new Set([...conf.fresh, key])]
      tidyFresh()
      save()
      onChange()
    }
    return throughOut(key) ? 'device' : null
  }
  // Whether a device through another of your computers (hop/id) is kept out here: you kept it out
  // that way, it's New while Remote Screen and Preview is on, or it's known here by its key as one you kept out.
  function throughOut(key) {
    if (conf.blocked.includes(key) || (trialOn() && conf.fresh.includes(key))) return true
    const k = conf.through[key]?.key
    if (!k) return false
    if (conf.outKeys.includes(k)) return true
    const same = byKey(k)
    return !!same && !admits(same.id)
  }
  // The devices of another of your computers (hop, a computer paired here) kept out here as they come
  // through it, by that computer's ids for them: it hides what it shows of this computer from those
  // (its summary of this one, machines.js).
  const outVia = (hop) => (hop ? Object.keys(conf.through).filter((k) => k.startsWith(`${hop}/`) && throughOut(k)).map((k) => k.slice(hop.length + 1)) : [])
  // ...or, with a guardrail set here while Remote Screen and Preview is on, the ones it lets in, and no
  // others: one of that computer's devices not seen here yet would start New, so it's shown nothing
  // of this computer until it's let in. { keepOut } or { letIn }, for that computer's summary.
  const viaList = (hop) => (!hop ? { keepOut: [] } : trialOn() && guarded()
    ? { letIn: Object.keys(conf.through).filter((k) => k.startsWith(`${hop}/`) && !throughOut(k)).map((k) => k.slice(hop.length + 1)) }
    : { keepOut: outVia(hop) })
  // One not let in that asked for something here: when, for Needs You.
  const tried = new Map() // device id -> when
  const turnedAway = (id) => { tried.set(id, Date.now()) }
  // Devices waiting to be let in, for Needs You here: paired once a guardrail was set (New), not
  // ticked yet, and when each last tried (null: not since Bridge AI started).
  function waiting() {
    if (!trialOn()) return []
    sync()
    const list = devices()
    const when = (id) => (tried.has(id) ? new Date(tried.get(id)).toISOString() : null)
    const own = list.filter((d) => conf.fresh.includes(d.id))
      .map((d) => ({ id: d.id, name: clean(d.name) || 'A device', kind: d.kind === 'computer' ? 'computer' : 'phone', paired: d.addedAt || null, tried: when(d.id) }))
    // (Through another of your computers: first seen then, and when it last tried through it.)
    const via = Object.entries(conf.through).filter(([k]) => conf.fresh.includes(k)).map(([k, v]) => {
      const hop = list.find((d) => d.id === k.split('/')[0])
      return hop && { id: k, name: clean(v.name) || 'A device', kind: v.kind === 'computer' ? 'computer' : 'phone', through: clean(hop.name) || 'Another computer', paired: v.at || null, tried: when(hop.id) }
    }).filter(Boolean)
    return [...own, ...via]
  }
  // Who's asking, as the lockout counts it (s.key): the device, or, through another of your computers,
  // that computer and the device there it speaks for, each on its own; and all of those through that
  // computer together too, so it can't speak for a new one each time (those within one lockout's time:
  // hopTries). A phone that paired here with the code another of your computers handed it (relay.js
  // handCode) is that phone as it comes through that computer too: its tries count as that one's
  // (hop/id), so pairing again through it never starts the count over. It's a device of its own here,
  // paired with a code for it alone and let in as that phone, so the count for everything through that
  // computer (hop/*) neither counts its tries nor locks it out.
  const lockKeys = (s) => {
    if (s.key !== s.by.id) return [s.key, `${s.by.id}/*`]
    const t = deviceOf(s.key)?.through
    return t?.id && t.for ? [s.key, `${t.id}/${t.for}`] : [s.key]
  }
  // (hop/*: every device through that computer, which has more tries before it's locked out.)
  const allVia = (k) => k.endsWith('/*')
  // The tries left for that device: the fewest of the counts that are its own.
  const leftFor = (s) => ACCESS.tries - Math.max(0, ...lockKeys(s).filter((k) => !allVia(k)).map((k) => conf.locks[k]?.fails || 0))
  // Locked out here as it comes through that computer (hop: its device here): a code for that phone
  // isn't made meanwhile (relay.js handCode). (Not for everything through it being locked out alone,
  // which a phone let in here on its own doesn't answer for.)
  const lockedThrough = (hop, forId) => lockOf(`${hop}/${forId}`)
  // The tries of everything through another of your computers (hop/*) that still count: those within
  // one lockout's time.
  const hopTries = (l, now = Date.now()) => { if (!l.until) { l.seen = (Array.isArray(l.seen) ? l.seen : []).filter((t) => t > now - LOCK_MS); l.fails = l.seen.length } return l }
  // ...and a device paired here, locked out here (as itself, or as the phone it is through another of
  // your computers): its lockout, or null.
  const lockedOut = (id) => lockedFor({ key: id, by: { id } })
  function lockOf(key) {
    const l = conf.locks[key]
    if (!l?.until) return null
    if (l.until > Date.now()) return l
    delete conf.locks[key]
    save()
    return null
  }
  const lockedFor = (s) => lockKeys(s).map(lockOf).filter(Boolean).sort((a, b) => b.until - a.until)[0] || null
  const activeLocks = () => Object.entries(conf.locks).filter(([, l]) => l?.until > Date.now()).map(([id, l]) => ({ id, name: l.name || 'A device', ...(l.for ? { for: l.for } : {}), until: new Date(l.until).toISOString() }))
  const clock = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const lockedWhy = (until) => `Too many wrong passwords: ${thisName()} won't let this device try again until ${clock(until)}.`
  const lockedSay = (fail, until) => fail(lockedWhy(until), 'locked', { until: new Date(until).toISOString() })
  // (Through another of your computers, the device it's for, when that computer itself may.)
  const notAllowed = (s) => unkept(s.by.id) ? `Keep ${s.by.name} in Bridge AI on ${thisName()} first, where it says it paired.` : `${thisName()} doesn't let ${s.forId && s.by.id && allows(s.by.id) ? s.for || 'this device' : s.by.name} connect. That's changed at ${thisName()} itself, in ${placeEn('remote-devices')}.`
  // A session turned away, kept apart from the sessions that ran, so many can't push those out of
  // the record; the same again soon after (that device, the same why) is counted on the last one.
  function refuse(s, end, more = {}) {
    const now = new Date().toISOString()
    const last = conf.refused.findLast((e) => e.key === (s.key || s.by.id) && e.end === end)
    if (last && !last.seen && Date.now() - Date.parse(last.ended) < REPEAT_MS) {
      Object.assign(last, { ended: now, count: (last.count || 1) + 1, ...(more.tries ? { tries: (last.tries || 0) + more.tries } : {}), ...(more.until ? { until: more.until } : {}) })
    } else {
      conf.refused = [...conf.refused, { id: s.id, kind: s.kind || 'screen', key: s.key || s.by.id, by: s.by, for: s.for, ...(s.port ? { port: s.port } : {}), ...(s.agent ? { agent: { name: s.agent.name } } : {}), source: null, control: false, controlled: false, via: null, started: new Date(s.started).toISOString(), ended: now, seconds: 0, end, ...(s.told?.length ? { told: s.told } : {}), ...more, seen: false }].slice(-REFUSED_MAX)
    }
    save()
    onChange()
  }
  // The next message the viewer sends that's one of names ({ t: name }, or what want(m) says), or
  // null when it's gone or doesn't within ms.
  const answerOf = (ws, names, ms) => new Promise((resolve) => {
    let tm = null
    const want = typeof names === 'function' ? names : (m) => [].concat(names).includes(m?.t)
    const done = (v) => { clearTimeout(tm); ws.off('message', on); ws.off('close', gone); resolve(v) }
    const on = (data, binary) => { if (binary) return; let m; try { m = JSON.parse(String(data)) } catch { return } if (m && want(m)) done(m) }
    const gone = () => done(null)
    tm = setTimeout(() => done(null), ms)
    ws.on('message', on)
    ws.on('close', gone)
    if (ws.readyState !== 1) done(null)
  })
  // The password, checked one at a time on this computer (scrypt takes memory while it checks). Each
  // try is counted before it's checked, so tries at once can't get past the limit; at the limit
  // there's no check at all, and a lockout is kept until it's over (or Unlock here).
  // { ok } | { wrong, left } | { locked: until, now: it just began }
  let checking = Promise.resolve()
  function checkPassword(s, pw) {
    const run = checking.then(() => check(s, pw))
    checking = run.catch(() => {})
    return run
  }
  // { ok, at: the password it was right for (its at) } | ...
  async function check(s, pw) {
    const lock = lockedFor(s)
    if (lock) return { locked: lock.until }
    const stored = conf.password
    if (!stored) return { ok: true, at: null }
    const keys = lockKeys(s)
    const most = (i) => (allVia(keys[i]) ? HOP_TRIES : ACCESS.tries)
    // (Counted as a phone through another of your computers: listed with that computer, for that phone.)
    const viaName = (k) => (k.startsWith(`${s.by.id}/`) ? s.by.name : clean(deviceOf(k.split('/')[0])?.name) || 'Another computer')
    const shownAs = (k, i) => (i === 0 ? { name: s.by.name, ...(s.for ? { for: s.for } : {}) } : allVia(k) ? { name: viaName(k) } : { name: viaName(k), for: s.by.name })
    const ls = keys.map((k, i) => { conf.locks[k] ||= { ...shownAs(k, i), fails: 0 }; return allVia(k) ? hopTries(conf.locks[k]) : conf.locks[k] })
    // (The oldest tries of devices that aren't locked out go first past 200: a computer speaking for
    // many can't fill this.)
    const idle = Object.entries(conf.locks).filter(([, l]) => !l.until && !ls.includes(l)).sort(([, a], [, b]) => (a.at || 0) - (b.at || 0))
    for (const [k] of idle.slice(0, Math.max(0, Object.keys(conf.locks).length - 200))) delete conf.locks[k]
    const lockNow = () => { for (const [i, l] of ls.entries()) if (l.fails >= most(i) && !l.until) l.until = Date.now() + LOCK_MS; save(); return Math.max(...ls.map((l) => l.until || 0)) }
    if (ls.some((l, i) => l.fails >= most(i))) return { locked: lockNow(), now: true }
    for (const [i, l] of ls.entries()) { l.fails++; l.at = Date.now(); if (allVia(keys[i])) l.seen = [...(l.seen || []), l.at] }
    save()
    const m = await passwordMatches(stored, pw)
    if (m.ok) {
      // Right: that device starts again, and this try isn't counted against the computer it came through.
      for (const k of keys) {
        if (!allVia(k)) delete conf.locks[k]
        else if (conf.locks[k] && !conf.locks[k].until) { conf.locks[k].seen = (conf.locks[k].seen || []).slice(0, -1); conf.locks[k].fails = conf.locks[k].seen.length }
      }
      // (Made again with today's settings, unless it was changed here meanwhile.)
      if (m.stale) { const again = await makePassword(pw); if (conf.password === stored) conf.password = { ...again, at: stored.at } }
      save()
      return { ok: true, at: stored.at }
    }
    s.tries = (s.tries || 0) + 1
    if (ls.some((l, i) => l.fails >= most(i))) return { locked: lockNow(), now: true }
    return { wrong: true, left: leftFor(s) }
  }
  // ---------- a locked screen ----------
  // What the desktop app says (as it changes, and asked as its feed connects: lock?), or its capture
  // page (with its list of screens, or a screen it couldn't take). Locked: each session showing this
  // screen waits (lockOn). Unlocked: each takes it again (lockOff), and a device waiting to start goes
  // on to the password (untilUnlocked). (Linux: never; nothing waits there.)
  function setLocked(r) {
    const id = typeof r?.id === 'string' ? r.id.slice(0, 40) : null
    const n = Number.isSafeInteger(r?.n) ? r.n : -1
    if (id && id === lock.id && n < lock.n) return false
    const locked = os === 'linux' ? null : r?.locked === true ? true : r?.locked === false ? false : null
    const was = lock.locked
    lock = { locked, id, n }
    if (locked === was) return true
    if (locked) {
      tell(capture?.ws, { t: 'locked' })
      for (const s of agents()) { sink?.releaseAll(s.source?.bounds); s.last = null }
    }
    for (const s of watchers()) { if (locked) lockOn(s); else lockOff(s) }
    poke()
    onChange()
    return true
  }
  const lockedLong = () => `${thisName()} stayed locked for ${LOCKED_WAIT_MINUTES} minutes, so this stopped. View it again once it's unlocked there.`
  const cantStart = () => `Bridge AI couldn't start showing this screen. Try again; if it keeps happening, reopen Bridge AI on ${thisName()}.`
  // A session's screen locked: it waits where it is, the viewer told (over its last picture), with
  // no pictures and nothing pressed (keys held let go first); LOCKED_MS at most, then it ends.
  function lockOn(s) {
    if (s.lockedAt || !sessions.has(s.id)) return
    s.lockedAt = Date.now()
    if (s.may) sink?.releaseAll(s.source.bounds)
    s.pending = null
    if (s.provider === 'capture') tell(capture?.ws, { t: 'lock', session: s.id })
    tell(s.viewer, { t: 'locked', os, ms: LOCKED_MS })
    clearInterval(s.lockTimer)
    s.lockTimer = setInterval(() => { if (Date.now() - s.lockedAt >= LOCKED_MS) end(s, 'screenLocked', lockedLong()) }, LOCK_LOOK_MS)
    s.lockTimer.unref?.()
  }
  function lockOff(s) {
    if (!s.lockedAt) return
    s.lockedAt = 0
    clearInterval(s.lockTimer)
    tell(s.viewer, { t: 'unlocked' })
    takeAgain(s)
  }
  // Unlocked: its screen taken again by the capture page, over the same connection (the one it had,
  // when it has it still); the same screen when it's still there, else the main one.
  async function takeAgain(s) {
    if (s.provider !== 'capture') return
    await askSources(2000).catch(() => {})
    if (!sessions.has(s.id) || s.lockedAt) return
    // (Gone over to pictures while it was locked: told first.)
    if (s.fallBack) { s.fallBack = false; tell(capture?.ws, fallbackOf(s)) }
    const list = sourceList()
    const main = list.length && !list.some((x) => x.id === s.source.id && x.kind === s.source.kind) && (list.find((x) => x.kind === 'screen' && x.primary) || list.find((x) => x.kind === 'screen'))
    if (main) return switchTo(s, `screen:${main.id}`, { again: true })
    tell(capture?.ws, resumeOf(s))
  }
  const fallbackOf = (s) => ({ t: 'fallback', session: s.id, rate: rate(s), max: MAX_FRAME })
  // (Peer-to-peer again only while the viewer hasn't gone over to pictures meanwhile.)
  const resumeOf = (s) => ({ t: 'resume', session: s.id, source: s.source, p2p: s.via === 'relay' ? null : s.ice || null, rate: rate(s), max: MAX_FRAME })
  // Before the guardrails, with this computer's screen locked: the viewer told (nobody types a
  // password for nothing), and waited for; LOCKED_MS at most. True once it's unlocked; false when the
  // viewer went, it's no longer let in, or it waited too long (said).
  function untilUnlocked(s) {
    const ws = s.viewer
    const since = Date.now()
    tell(ws, { t: 'locked', os, ms: LOCKED_MS })
    return new Promise((resolve) => {
      let tm = null
      const done = (v) => { clearInterval(tm); waits.delete(look); ws.off('close', gone); resolve(v) }
      const gone = () => done(false)
      const look = () => {
        // (Turned away meanwhile: unticked, the password changed, said already.)
        if (ws.readyState !== 1 || s.over || !pending.has(s)) return done(false)
        if (!trialOn()) { s.fail('Remote Screen and Preview was turned off on this computer.', 'off'); return done(false) }
        if (!s.mayView()) { refuse(s, 'device'); s.fail(notAllowed(s), 'device'); return done(false) }
        if (!screenLocked()) { tell(ws, { t: 'unlocked' }); return done(true) }
        if (Date.now() - since >= LOCKED_MS) { s.fail(lockedLong(), 'screenLocked'); return done(false) }
      }
      tm = setInterval(look, LOCK_LOOK_MS)
      waits.add(look)
      ws.on('close', gone)
      look()
    })
  }

  // Before anything is taken: a device locked out goes; the password, when one is set (ACCESS.tries
  // wrong, and that device is locked out); then Ask Here First, when it's on. True to go on, with
  // what was allowed (s.okControl: control may be taken without asking here again).
  async function gate(s, fail) {
    const ws = s.viewer
    const lock = lockedFor(s)
    if (lock) { lockedSay(fail, lock.until); return false }
    // (Which password it got past: the one it typed was right for, or none.)
    s.pwAt = conf.password?.at || null
    if (conf.password && !(await passwordFrom(s, fail))) return false
    if (conf.askFirst) {
      tell(ws, { t: 'asking', ms: ASK_MS, until: new Date(Date.now() + ASK_MS).toISOString() })
      const control = s.kind === 'screen' && !!s.wants && controlOn()
      const said = await askHere(s, { control })
      if (said === 'gone') return false
      // Stopped (or the device blocked) from another of your devices meanwhile: endFrom.
      if (said === 'stopped' || said === 'blocked') {
        refuse(s, said, { stoppedBy: s.stoppedBy })
        if (said === 'blocked') fail(`${s.blockedAt || thisName()} stopped letting this device connect.`, 'blocked', s.blockedAt ? { at: s.blockedAt } : {})
        else fail(`Stopped from ${s.stoppedBy}.`, 'stopped', { by: s.stoppedBy })
        return false
      }
      if (said !== 'allow') {
        refuse(s, said === 'deny' ? 'denied' : 'unanswered')
        fail(said === 'deny' ? `Someone at ${thisName()} said no to this.` : `Nobody at ${thisName()} answered within ${Math.round(ASK_MS / 1000)} seconds, so it wasn't allowed.`, said === 'deny' ? 'denied' : 'unanswered')
        return false
      }
      s.okControl = control
    } else s.okControl = true
    // The password changed while it waited here (on Allow, say): not let in on the one it typed.
    if ((conf.password?.at || null) !== s.pwAt) { fail(changedWhy(), 'changed'); return false }
    // What it got past: a session that waits to start is let in only while it's so.
    s.guards = { pw: s.pwAt, ask: !!conf.askFirst }
    return true
  }
  // Still let in as it was at the gate: Remote Screen on, the device allowed and not locked out, the
  // password neither set nor changed since, nor Ask Here First turned on; not ended here meanwhile.
  // Else said (it connects again, past the guardrails as they are now), and false.
  function stillIn(s, mayView, fail) {
    if (s.over) return false
    if (!trialOn()) { fail('Remote Screen and Preview was turned off on this computer.', 'off'); return false }
    if (!mayView()) { refuse(s, 'device'); fail(notAllowed(s), 'device'); return false }
    const lock = lockedFor(s)
    if (lock) { lockedSay(fail, lock.until); return false }
    if (s.guards && ((conf.password?.at || null) !== s.guards.pw || (conf.askFirst && !s.guards.ask))) { fail(changedWhy(), 'changed'); return false }
    return true
  }
  const changedWhy = () => `Remote Access changed on ${thisName()}. Connect again.`
  // The password from the viewer; again: to take control back after it went idle, in a session that
  // goes on view-only if it isn't (or { t: 'control', on: false }, Cancel). True once it's right.
  async function passwordFrom(s, fail, { again = false } = {}) {
    const ws = s.viewer
    let wrong = false
    for (;;) {
      tell(ws, { t: 'password', wrong, left: leftFor(s), tries: ACCESS.tries, lockMinutes: Math.round(LOCK_MS / 60000) || 1, ...(again ? { again: true } : {}) })
      const m = await answerOf(ws, again ? (x) => x.t === 'password' || (x.t === 'control' && x.on === false) : 'password', PASSWORD_WAIT_MS)
      if (!m) { if (s.tries) refuse(s, 'password', { tries: s.tries }); if (!again && ws.readyState === 1) fail('The password wasn\'t typed in time. Try again.', 'timeout'); return false }
      if (m.t === 'control') return false
      if (!conf.password) { s.pwAt = null; return true } // taken off here meanwhile
      const r = await checkPassword(s, m.p)
      if (r.ok) { s.pwAt = r.at; return true }
      if (r.locked) {
        if (r.now) refuse(s, 'locked', { tries: s.tries, until: new Date(r.locked).toISOString() })
        lockedSay(fail, r.locked)
        return false
      }
      wrong = true
    }
  }
  // Ask Here First: Allow or Deny here (the badge, Bridge AI's window), within ASK_MS. control: what
  // Allow lets it do (see, or see and control). An ask to give an agent this screen (agentReady) has
  // no viewer: it says which agent instead.
  function askHere(s, { control = false } = {}) {
    return new Promise((resolve) => {
      const a = { id: randomBytes(6).toString('base64url'), by: s.by, for: s.for, control, port: s.kind === 'page' ? s.port : null, ...(s.agent ? { agent: s.agent.name } : {}), at: Date.now(), until: Date.now() + ASK_MS }
      const gone = () => a.done('gone')
      a.done = (v) => {
        if (!asks.delete(a.id)) return
        clearTimeout(a.timer)
        s.viewer?.off('close', gone)
        toBadge()
        onChange()
        resolve(v)
      }
      a.timer = setTimeout(() => a.done('timeout'), ASK_MS)
      a.s = s
      s.viewer?.on('close', gone)
      asks.set(a.id, a)
      if (s.kind === 'screen' || s.kind === 'agent') announce(s, 'ask', a.id, { control })
      toBadge()
      onChange()
    })
  }
  // (Allow, while an agent has this screen, only with someone here: widen.)
  function answer(id, allow) {
    const a = asks.get(id)
    if (!a) throw Object.assign(new Error(`That ask has gone: it was answered, or ${Math.round(ASK_MS / 1000)} seconds passed.`), { status: 404 })
    if (allow) widen()
    a.done(allow ? 'allow' : 'deny')
    return true
  }
  // A preview of one of this computer's apps, at an address of its own on another of your computers
  // (devpreview.js): that device may, and while a password or Ask Here First is set, only while it
  // has a session for that app open that got past them (view, source=preview:<port>). null, or why not.
  function mayPreview(id, port) {
    if (!allows(id)) return { code: 'device', why: notAllowed({ by: { name: deviceOf(id)?.name || 'this device' } }) }
    const lock = lockedFor({ key: id, by: { id } })
    if (lock) return { code: 'locked', why: lockedWhy(lock.until) }
    if (!conf.password && !conf.askFirst) return null
    if ([...sessions.values()].some((s) => s.grant && s.key === id && s.port === Number(port))) return null
    return { code: 'gate', why: `${thisName()} asks for its password${conf.askFirst ? ', or someone there to allow it,' : ''} before it shows its apps.` }
  }

  // ---------- a session ----------
  // A viewer's WebSocket (/api/remote/view?source=screen:<id>|window:<id>|page:<port>|preview:<port>
  // &control=1&p2p=1): the session lasts as long as it's open. page: an app drawn here as pictures;
  // preview: an app at an address of its own on that computer, whose requests may come while this is
  // open (mayPreview). Through another of your computers, it says which of its devices it's for
  // (for, forId: machines.js), having checked that device may.
  // fixes=1: this device takes what fixes a screen that can't be shown (Open Bridge AI, Allow Screen
  // Recording, Reopen Bridge AI: screenFor), and fix=<one>: the one it chose from what it was told
  // before it connected. Each is carried out only past the guardrails.
  async function view(ws, req) {
    const q = new URL(req.url, 'http://x').searchParams
    let who = null
    // Said, and the session goes. One that didn't start for a reason of its own (not a guardrail
    // turning it away): a line in the log too, with why; only for a device let in here and not
    // locked out, LOG_PER_MINUTE a minute at most.
    const fail = (why, code, more = {}) => {
      if (!GUARDED.has(code) && who && allows(who.by.id) && !lockedFor(who) && mayNote(who)) note(who, `couldn't see this screen (${code}${more.cause ? `, ${more.cause}` : ''}): ${why}`)
      tell(ws, { t: 'error', why, code, ...more })
      setTimeout(() => { try { ws.close(1008, 'refused') } catch { /* closed */ } }, 50)
    }
    const fixes = q.get('fixes') === '1'
    const dev = deviceOf(provenDevice(req))
    if (dev) who = { by: { id: dev.id, name: clean(dev.name) || 'A device' }, key: dev.id, for: dev.kind === 'computer' ? clean(q.get('for')) || null : null }
    if (!dev) return fail(`This is ${thisName()} itself: view its screen from another of your devices.`, 'here')
    if (!trialOn()) return fail(screenStatus().why, 'trial')
    const [kind, ...rest] = String(q.get('source') || 'screen:').split(':')
    const sid = rest.join(':')
    const forId = dev.kind === 'computer' && /^[\w-]{1,40}$/.test(q.get('forId') || '') ? q.get('forId') : null
    const s = {
      id: randomBytes(8).toString('base64url'), viewer: ws, started: Date.now(),
      by: { id: dev.id, name: clean(dev.name) || 'A device', kind: dev.kind || 'phone' },
      for: dev.kind === 'computer' ? clean(q.get('for')) || null : null,
      key: forId ? `${dev.id}/${forId}` : dev.id,
      // The device it's for, as the computer it came through knows it: that one's notifications leave
      // it out, and Block This Device unticks it there.
      forId,
      forKind: forId && q.get('for') ? (q.get('forKind') === 'computer' ? 'computer' : 'phone') : null,
      kind: kind === 'page' || kind === 'preview' ? 'page' : 'screen', grant: kind === 'preview', via: null, controlled: false, frames: 0, acked: true, pending: null, sent: 0, told: [],
      slow: q.get('slow') === '1', p2p: q.get('p2p') === '1', wants: q.get('control') === '1', lastInput: Date.now(),
      // (Its own proof, said only to its viewer: Hand to an agent gives an agent this screen from it
      // with no password asked again, agentReady. A program that only holds a key can't have it.)
      hand: randomBytes(18).toString('base64url'),
    }
    who = s
    // Ticked here; through another of your computers, the device it's for too (shutFor).
    const forKey = dev.kind === 'computer' && typeof req.headers['x-bridge-for-key'] === 'string' ? req.headers['x-bridge-for-key'] : null
    const mayView = () => allows(dev.id) && !(s.kind === 'screen' && unkept(dev.id)) && !(s.forId && shutFor(dev.id, { id: s.forId, name: s.for, kind: s.forKind, key: forKey }))
    if (!mayView()) { refuse(s, 'device'); return fail(notAllowed(s), 'device') }
    if (s.kind === 'page') {
      const port = Number(sid)
      if (!(port > 1023 && port < 65536) || !(await isDevPort(port))) return fail(`${Number.isInteger(port) ? `Port ${port}` : 'That'} isn't one of the apps ${thisName()} serves.`, 'port')
      if (!s.grant && !desktopOpen() && !FAKE) return fail(`Open the Bridge AI app on ${thisName()} to see its apps on a phone: they're drawn there.`, 'noApp')
      s.port = port
    } else {
      const st = screenStatus()
      // (What fixes it, chosen before it connected: carried out past the guardrails.)
      if (!st.can && !(fixes && st.fix && q.get('fix') === st.fix)) return fail(st.why, st.code, fixes && st.fix ? { fix: st.fix } : {})
    }
    // Nothing is taken (nor macOS asked about the screen) before the guardrails let it in; a few at
    // a time from one device. Unticked here meanwhile, it ends (setDevice).
    // (Those waiting on the screen to start, or on a fix, are counted too.)
    if (sessions.size >= SESSIONS_MAX) return fail(`Too many remote sessions are already open on ${thisName()}. Close one first.`, 'busy')
    if (pending.size + opening.size >= PENDING_TOTAL_MAX) return fail(`${thisName()} is busy handling other connection attempts. Try again in a moment.`, 'busy')
    if ([...pending, ...opening].filter((x) => x.key === s.key).length >= PENDING_MAX) return fail(`This device is already waiting to connect to ${thisName()}. Finish that first, or close it.`, 'busy')
    s.fail = fail
    s.mayView = mayView
    pending.add(s)
    let passed = false
    try {
      // This computer's screen locked: said before the password, and waited for (counted as waiting
      // at it); unlocked, the guardrails as ever. (A device locked out is told that instead: gate.)
      if (s.kind === 'screen' && screenLocked() && !lockedFor(s) && !(await untilUnlocked(s))) return
      passed = await gate(s, fail)
    } finally { pending.delete(s) }
    if (!passed || ws.readyState !== 1) return
    if (!mayView()) { refuse(s, 'device'); return fail(notAllowed(s), 'device') }
    if (s.kind === 'page') {
      s.source = { kind: 'page', port: s.port, name: `:${s.port}` }
      s.provider = s.grant ? 'none' : FAKE && !desktopOpen() ? 'fake' : 'desktop'
      s.page = { w: Math.min(1600, Math.max(320, Number(q.get('w')) || 390)), h: Math.min(2400, Math.max(320, Number(q.get('h')) || 800)) }
      s.may = !s.grant // a page drawn off screen: what's clicked is that page, not this computer
    } else {
      // (Listed as connecting until it starts, or goes: no gap between the two in what's shown.)
      waitStart(s, true)
      let src = null
      let found = false
      try {
        src = await screenFor(s, { kind, sid, fixes, want: q.get('fix'), fail, mayView })
        if (src) {
          s.source = { kind: src.kind, id: src.id, name: src.name, bounds: src.bounds, w: src.w, h: src.h }
          s.provider = capture ? 'capture' : 'fake'
          // Control when it's on here and asked for (of a whole screen: where the pointer goes is
          // known there), and allowed here when Ask Here First asked.
          s.may = s.wants && s.okControl && controlOn() && (await input.status()).can
          found = true
        }
      } finally { if (!found && opening.has(s)) waitStart(s, false); idleLater() }
      if (!found) return
    }
    // The viewer went while this was being worked out: nothing to start. Nor for one no longer let in.
    if (ws.readyState !== 1 || !stillIn(s, mayView, fail)) { if (opening.has(s)) waitStart(s, false); return }
    opening.delete(s)
    sessions.set(s.id, s)
    clearTimeout(idleTimer)
    s.entry = { id: s.id, kind: s.kind, by: s.by, for: s.for, source: { kind: s.source.kind, name: s.source.name, ...(s.source.port ? { port: s.source.port } : {}) }, control: ctl(s), controlled: false, via: null, started: new Date(s.started).toISOString(), ended: null, seconds: 0, end: null, told: s.told, seen: false }
    conf.log = [...conf.log, s.entry].slice(-LOG_MAX)
    save()
    if (s.kind === 'screen') announce(s, 'view', s.id)
    if (ctl(s) && s.kind === 'screen') startSink()
    if (s.kind === 'screen') { s.idleCheck = setInterval(() => idleBack(s), Math.min(30000, Math.max(200, CONTROL_IDLE_MS / 5))); s.idleCheck.unref?.() }
    ws.on('message', (data, binary) => { if (!binary) { let m; try { m = JSON.parse(String(data)) } catch { return } fromViewer(s, m) } })
    ws.on('close', () => end(s, 'viewer'))
    const p2p = s.kind === 'screen' && s.provider === 'capture' && s.p2p && capture?.p2p
    s.ice = p2p ? { ice: iceServers(process.env) } : null
    tell(ws, {
      t: 'hello', session: s.id, name: thisName(), os, source: { kind: s.source.kind, id: s.source.id, name: s.source.name, w: s.source.w, h: s.source.h, ...(s.port ? { port: s.port } : {}) },
      sources: s.kind === 'screen' ? sourceList().map(forViewer) : [],
      p2p: s.ice, rate: rate(s), control: controlInfo(s), ...(s.grant ? { grant: true } : {}), ...(s.kind === 'screen' ? { hand: s.hand } : {}),
    })
    // (Locked since it got past the password: it waits, and the screen is taken once it's unlocked.)
    if (s.kind === 'screen' && screenLocked()) lockOn(s)
    if (s.provider === 'capture') { if (!s.lockedAt) tell(capture.ws, { t: 'start', session: s.id, source: s.source, p2p: s.ice, rate: rate(s), max: MAX_FRAME }) }
    else if (s.provider === 'desktop') toDesktop({ t: 'page-start', session: s.id, port: s.source.port, w: s.page.w, h: s.page.h, rate: rate(s) })
    else if (s.provider === 'fake') fakeFrames(s)
    if (!p2p) via(s, 'relay')
    toBadge()
    onChange()
  }
  const controlWhy = (s) => (!conf.password ? passwordFirst()
    : !conf.control ? `Control is off on ${thisName()}. Turn on "Let my other devices control this computer" there, in ${placeEn('remote')}.`
      : s.source.kind !== 'screen' ? 'Control works on a whole screen: pick one of the screens to control it.'
        : s.idled ? `View only now: nothing was pressed for ${Math.round(CONTROL_IDLE_MS / 60000) || 1} minutes. Choose Control to take it again.` : null)
  const controlInfo = (s) => ({ on: controlOn(), allowed: ctl(s), ...(s.idled ? { idle: true } : {}), why: s.kind === 'screen' && !ctl(s) ? controlWhy(s) : null })
  const via = (s, how) => { if (s.via === how) return; s.via = how; s.entry.via = how; save(); onChange() }

  function fromViewer(s, m) {
    if (m.t === 'answer' || m.t === 'ice') { if (s.provider === 'capture') tell(capture?.ws, { t: m.t, session: s.id, ...(m.sdp ? { sdp: String(m.sdp) } : {}), ...(m.c ? { c: m.c } : {}) }); return }
    if (m.t === 'p2p' && m.state === 'connected') return via(s, 'p2p')
    // (Locked: kept, and said once it's unlocked, before the screen is taken again (takeAgain), so
    // nothing is taken meanwhile and the capture page doesn't come back on a connection the viewer closed.)
    if (m.t === 'fallback') { via(s, 'relay'); if (s.provider === 'capture') { if (s.lockedAt || screenLocked()) s.fallBack = true; else tell(capture?.ws, fallbackOf(s)) } return }
    if (m.t === 'ack') { s.acked = true; sendPending(s); return }
    if (m.t === 'input') return applyInput(s, m.evs)
    if (m.t === 'clip' || m.t === 'clip?') return clip(s, m)
    if (m.t === 'source' && s.kind === 'screen') return switchTo(s, String(m.source || ''))
    if (m.t === 'thumbs?' && s.kind === 'screen') return askThumbs(s)
    if (m.t === 'control' && s.kind === 'screen' && m.on === true) return takeControl(s)
    if (m.t === 'go' && s.kind === 'page' && typeof m.path === 'string' && m.path.startsWith('/') && !m.path.startsWith('//')) { s.path = m.path.slice(0, 2000); if (s.provider === 'desktop') toDesktop({ t: 'page-go', session: s.id, path: s.path }); return }
    if (m.t === 'resize' && s.kind === 'page') { s.page = { w: Math.min(1600, Math.max(320, Number(m.w) || s.page.w)), h: Math.min(2400, Math.max(320, Number(m.h) || s.page.h)) }; if (s.provider === 'desktop') toDesktop({ t: 'page-resize', session: s.id, ...s.page }) }
  }

  // Another of its screens (or windows), in the same session: nothing to reconnect, nor to ask again.
  // again: taken again once it's unlocked (its own screen gone meanwhile: this one instead).
  function switchTo(s, want, { again = false } = {}) {
    if (!again && (s.lockedAt || screenLocked())) return
    const [kind, ...rest] = want.split(':')
    const sid = rest.join(':')
    const src = sourceList().find((x) => x.id === sid && x.kind === (kind === 'window' ? 'window' : 'screen'))
    if (!src) return tell(s.viewer, { t: 'error', code: 'source', why: 'That screen or window isn\'t there any more. Pick another.', keep: true })
    if (src.id === s.source.id && src.kind === s.source.kind && !again) return
    if (s.may) sink?.releaseAll(s.source.bounds)
    s.source = { kind: src.kind, id: src.id, name: src.name, bounds: src.bounds, w: src.w, h: src.h }
    s.entry.also = [...new Set([...(s.entry.also || []), src.name])].filter((n) => n !== s.entry.source.name).slice(0, 10)
    save()
    if (s.provider === 'capture') tell(capture?.ws, again ? resumeOf(s) : { t: 'switch', session: s.id, source: s.source, rate: rate(s), max: MAX_FRAME })
    else if (s.provider === 'fake') tell(s.viewer, { t: 'size', w: src.w, h: src.h })
    tell(s.viewer, { t: 'source', source: { kind: src.kind, id: src.id, name: src.name, w: src.w, h: src.h }, control: controlInfo(s) })
    if (ctl(s)) startSink()
    else stopSinkIfIdle()
    toBadge()
    onChange()
  }

  // Control back to view-only after CONTROL_IDLE_MS without input, and taken again from the viewer.
  function idleBack(s) {
    if (!s.may || Date.now() - s.lastInput < CONTROL_IDLE_MS) return
    s.may = false
    s.idled = true
    sink?.releaseAll(s.source.bounds)
    stopSinkIfIdle()
    tell(s.viewer, { t: 'control', ...controlInfo(s) })
    toBadge()
    onChange()
  }
  // Only what was allowed: control not allowed here yet (Ask Here First allowed viewing) is asked
  // for here; taken back after it went idle, the password again (when there's one) and Allow again
  // (when Ask Here First is on). Turned down, or not answered, it stays view-only.
  async function takeControl(s) {
    if (s.taking) return
    s.taking = true
    try {
      const stay = (why) => sessions.has(s.id) && tell(s.viewer, { t: 'control', ...controlInfo(s), why })
      const ended = (why, code, more = {}) => { tell(s.viewer, { t: 'error', why, code, ...more }); end(s, code) }
      if (s.source.kind !== 'screen') return stay(controlWhy(s))
      if (onLockedScreen(s)) return stay(`${thisName()} is locked: control comes back once it's unlocked there.`)
      if (!stillIn(s, s.mayView, ended)) return
      const st = controlOn() ? await input.status() : null
      if (!sessions.has(s.id)) return
      if (!st?.can) return tell(s.viewer, { t: 'control', ...controlInfo(s), ...(st?.why ? { why: st.why } : {}) })
      if (s.idled && conf.password && !(await passwordFrom(s, ended, { again: true }))) return stay(`Still view only: control comes back with ${thisName()}'s password.`)
      if (!sessions.has(s.id)) return
      if (onLockedScreen(s)) return stay(`${thisName()} is locked: control comes back once it's unlocked there.`)
      if (!stillIn(s, s.mayView, ended)) return
      if (conf.askFirst && (s.idled || !s.okControl)) {
        tell(s.viewer, { t: 'asking', ms: ASK_MS, until: new Date(Date.now() + ASK_MS).toISOString(), control: true })
        const said = await askHere(s, { control: true })
        if (!sessions.has(s.id) || said === 'gone') return
        if (said === 'blocked') {
          refuse(s, 'blocked', { stoppedBy: s.stoppedBy })
          ended(`${s.blockedAt || thisName()} stopped letting this device connect.`, 'blocked', s.blockedAt ? { at: s.blockedAt } : {})
          return
        }
        if (said === 'stopped') return stay(`Denied from ${s.stoppedBy}, so it's still view only.`)
        if (said !== 'allow') return stay(said === 'timeout' ? `Nobody at ${thisName()} answered within ${Math.round(ASK_MS / 1000)} seconds, so it's still view only.` : `Someone at ${thisName()} said no to control.`)
        s.okControl = true
      }
      if (!sessions.has(s.id) || !controlOn()) return stay(null)
      if (onLockedScreen(s)) return stay(`${thisName()} is locked: control comes back once it's unlocked there.`)
      if (!stillIn(s, s.mayView, ended)) return
      s.may = true
      s.idled = false
      s.lastInput = Date.now()
      if (ctl(s)) { s.entry.control = true; save(); startSink() }
      tell(s.viewer, { t: 'control', ...controlInfo(s) })
      toBadge()
      onChange()
    } finally { s.taking = false }
  }

  // A picture for the viewer: sent once the last one was shown (ack), at most rate(s) a second; one
  // that comes meanwhile takes the place of one still waiting, so what's shown is never behind.
  function frameIn(s, data) {
    // (Its screen locked: none, so the viewer keeps the last one, which was this screen's.)
    if (s.kind === 'screen' && (s.lockedAt || screenLocked())) return
    const b = Buffer.isBuffer(data) ? data : Buffer.from(data)
    if (b.byteLength > MAX_FRAME + 64) { tell(capture?.ws, { t: 'smaller', session: s.id }); return }
    s.pending = b
    sendPending(s)
  }
  function sendPending(s) {
    if (!s.pending || !s.acked || s.viewer.readyState !== 1) return
    const gap = 1000 / rate(s) - (Date.now() - s.sent)
    if (gap > 0) { if (!s.waitTimer) s.waitTimer = setTimeout(() => { s.waitTimer = null; sendPending(s) }, gap); return }
    const b = s.pending
    s.pending = null
    s.acked = false
    s.sent = Date.now()
    s.frames++
    s.viewer.send(b, { binary: true })
  }
  // A picture of a project's app, from the desktop app's page window (POST /api/remote/sessions/:id/frame).
  function pageFrame(id, { type, w, h, body }) {
    const s = sessions.get(id)
    if (!s || s.kind !== 'page') return false
    frameIn(s, Buffer.from(packFrame(type, w, h, body)))
    return true
  }

  // ---------- input ----------
  // (An agent given this screen keeps the helper, and its watch for someone here, for as long as it
  // has it: what it presses waits for them too, and widen needs to know they're here.)
  const controlling = () => [...watchers().filter((s) => ctl(s)), ...agents()]
  function startSink() {
    if (sink) return
    sinkError = null
    watching = null
    sink = input.start({
      onLocal: (j = {}) => {
        localAt = mono()
        pausedUntil = mono() + PAUSE_MS
        // (Esc twice within a second, from the keyboard here: every agent's use of this screen ends.)
        if (j?.esc) { escAt = escAt.filter((t) => localAt - t <= 1000); escAt.push(localAt); if (escAt.length >= 2 && agents().length) { escAt = []; stopAgents(`Esc Esc at ${thisName()}`) } }
        const let_ = sink?.releaseAll() || 0
        // (What an agent held, let go of now, finishes a press of its own: their next touch is what
        // counts as them for widen. And the screen may have changed under them: it looks again.)
        if (agents().length) { if (let_) agentAt = mono(); for (const s of agents()) s.last = null }
        for (const s of controlling()) if (!s.lockedAt && s.viewer) tell(s.viewer, { t: 'paused', ms: PAUSE_MS, why: 'local' })
        onChange()
      },
      onWatch: (on) => { watching = on; onChange() },
      // (Secure Input on: Esc twice and someone's keys can't be heard, so what agents press waits,
      // and every card says why.)
      onSecure: (on) => {
        if (on === secureOn) return
        secureOn = on
        if (on && agents().length) sink?.releaseAll()
        toCompanion()
        toBadge()
        onChange()
      },
      onRefused: () => { refusedAt = mono() },
      onError: (e) => {
        sinkError = e
        for (const s of controlling()) if (s.viewer) tell(s.viewer, { t: 'error', code: e === 'accessibility' ? 'accessibility' : 'input', why: e === 'accessibility' ? `macOS doesn't let Bridge AI control ${thisName()}. On ${thisName()}, turn on Bridge AI in System Settings › Privacy & Security › Accessibility.` : `Control stopped on ${thisName()}: ${e}`, keep: true })
      },
    })
  }
  function stopSinkIfIdle() {
    if (!sink || controlling().length) return
    sink.stop()
    sink = null
    watching = null
  }
  // (Never to a locked screen: nothing pressed there until it's unlocked, whatever comes meanwhile.)
  const onLockedScreen = (s) => s.kind === 'screen' && (!!s.lockedAt || screenLocked())
  function applyInput(s, evs) {
    if (!Array.isArray(evs) || !ctl(s)) return
    if (onLockedScreen(s)) return
    if (s.kind === 'screen' && mono() < pausedUntil) return
    const cleaned = evs.slice(0, 200).map(cleanInput).filter(Boolean)
    if (!cleaned.length) return
    const now = Date.now()
    const isRelease = (ev) => ev.t === 'up' || (ev.t === 'key' && !ev.down)
    if (!s.inputRate) s.inputRate = { at: now, evs: INPUT_EVENTS_PER_SEC, chars: INPUT_CHARS_PER_SEC }
    const dt = Math.max(0, (now - s.inputRate.at) / 1000)
    s.inputRate.at = now
    s.inputRate.evs = Math.min(INPUT_EVENTS_PER_SEC, s.inputRate.evs + dt * INPUT_EVENTS_PER_SEC)
    s.inputRate.chars = Math.min(INPUT_CHARS_PER_SEC, s.inputRate.chars + dt * INPUT_CHARS_PER_SEC)
    const list = []
    const held = (s.held ||= new Set()) // what it pressed and hasn't let go of: keys, buttons
    const id = (ev) => (ev.t === 'key' ? `k:${ev.code}` : `b:${ev.b}`)
    for (const ev of cleaned) {
      // A release counts too. Past the limit only one of what it's holding still goes (nothing is
      // left down), where the pointer already is.
      if (s.inputRate.evs < 1) {
        if (isRelease(ev) && held.delete(id(ev))) list.push(ev.t === 'up' && s.pointer ? { ...ev, ...s.pointer } : ev)
        continue
      }
      if (ev.t === 'text') {
        const n = ev.s.length
        if (s.inputRate.chars < n) continue
        s.inputRate.chars -= n
      }
      s.inputRate.evs -= 1
      if (ev.t === 'down' || (ev.t === 'key' && ev.down)) held.add(id(ev))
      else if (isRelease(ev)) held.delete(id(ev))
      if (ev.x != null) s.pointer = { x: ev.x, y: ev.y }
      list.push(ev)
    }
    if (!list.length) return
    s.lastInput = now
    if (!s.controlled) { s.controlled = true; s.entry.controlled = true; save(); if (s.kind === 'screen') { toBadge(); announce(s, 'control', s.id) } }
    if (s.kind === 'page') {
      if (s.provider === 'desktop') toDesktop({ t: 'page-input', session: s.id, evs: list })
      else if (process.env.BRIDGE_TEST_INPUT) for (const ev of list) fs.appendFileSync(process.env.BRIDGE_TEST_INPUT, `${JSON.stringify({ page: s.source.port, ...ev })}\n`)
      return
    }
    startSink()
    for (const ev of list) sink.send(ev, s.source.bounds)
  }
  async function clip(s, m) {
    if (!ctl(s) || s.kind !== 'screen') return tell(s.viewer, { t: 'error', code: 'clipboard', why: controlWhy(s) || 'The clipboard goes along only while you control the computer.', keep: true })
    if (onLockedScreen(s)) return tell(s.viewer, { t: 'error', code: 'clipboard', why: `${thisName()} is locked: the clipboard goes along again once it's unlocked there.`, keep: true })
    const now = Date.now()
    s.clipAt = (s.clipAt || []).filter((t) => now - t < CLIP_WINDOW_MS)
    if (s.clipBusy || s.clipAt.length >= CLIP_PER_WINDOW) return tell(s.viewer, { t: 'error', code: 'clipboard', why: 'Too many clipboard requests at once. Try again in a moment.', keep: true })
    s.clipAt.push(now)
    s.clipBusy = true
    s.lastInput = now
    if (!s.controlled) { s.controlled = true; s.entry.controlled = true; save(); toBadge(); announce(s, 'control', s.id) }
    try {
      if (m.t === 'clip') {
        const text = String(m.text ?? '').slice(0, 1_000_000)
        await input.writeClipboard(text)
        tell(s.viewer, { t: 'clip-sent', n: text.length })
      } else {
        tell(s.viewer, { t: 'clip', text: (await input.readClipboard()).slice(0, 1_000_000) })
      }
    } catch (e) { tell(s.viewer, { t: 'error', code: 'clipboard', why: e.message, keep: true }) }
    finally { s.clipBusy = false }
  }

  // ---------- the end ----------
  // say: more for the viewer (a code of its own, the system's words as detail).
  function end(s, why, error = null, say = {}) {
    if (!sessions.delete(s.id)) return
    clearTimeout(s.fakeTimer)
    clearTimeout(s.waitTimer)
    clearInterval(s.idleCheck)
    clearInterval(s.lockTimer)
    if (error) tell(s.viewer, { t: 'error', why: error, code: why, ...say, ...(s.blockedAt ? { at: s.blockedAt } : {}) })
    if (why === 'here') tell(s.viewer, { t: 'ended', why: 'here', text: `Stopped on ${thisName()}.` })
    if (why === 'stopped') tell(s.viewer, { t: 'ended', why: 'stopped', by: s.stoppedBy, text: `Stopped from ${s.stoppedBy}.` })
    try { if (s.viewer && s.viewer.readyState <= 1) s.viewer.close(1000, why) } catch { /* closed */ }
    if (s.provider === 'capture') tell(capture?.ws, { t: 'stop', session: s.id })
    if (s.provider === 'desktop') toDesktop({ t: 'page-stop', session: s.id })
    if ((s.kind === 'screen' || s.kind === 'agent') && s.may) sink?.releaseAll(s.source.bounds)
    if (s.kind === 'agent') { s.may = false; agentAt = mono(); if (s.countdown) { const c = s.countdown; s.countdown = null; c.done(false) } toCompanion() }
    stopSinkIfIdle()
    Object.assign(s.entry, { ended: new Date().toISOString(), seconds: Math.round((Date.now() - s.started) / 1000), end: why, ...(error && why !== 'blocked' && why !== 'screenLocked' ? { error: clean(error, 300) } : {}), ...(s.stoppedBy ? { stoppedBy: s.stoppedBy } : {}), controlled: s.controlled, via: s.via, ...(s.kind === 'agent' ? { shots: s.shots, pressed: s.pressed } : {}) })
    save()
    idleLater()
    toBadge()
    onChange()
    // (An agent's: its grant goes with it, so the next thing it asks is refused: screenuse.js.)
    if (s.kind === 'agent') { try { onAgentEnd({ id: s.id, pane: s.agent.pane, why, by: s.stoppedBy || null, started: s.started, seconds: s.entry.seconds }) } catch { /* said in the record */ } }
  }
  const waitingOne = (id) => [...opening].find((x) => x.id === id) || null
  const stopWaiting = (s, by = thisName()) => { s.stoppedBy = by; refuse(s, 'stopped', { stoppedBy: by }); endWaiting(s, 'stopped', `Stopped from ${by}.`, { by }) }
  const stop = (id) => {
    const s = sessions.get(id)
    const w = !s && waitingOne(id)
    if (!s && !w) throw Object.assign(new Error('That session has ended'), { status: 404 })
    if (s) end(s, 'here')
    else stopWaiting(w)
    return true
  }
  const stopAll = () => { for (const s of [...sessions.values()]) end(s, 'here'); for (const s of [...opening]) stopWaiting(s); for (const a of [...asks.values()]) a.done('deny') }
  // Stop, or Block This Device, from another of your devices (a notification's button, the card in
  // a window), carried out here: the session ends (an ask waiting is a no), and Block unticks that
  // device in Which Devices May Connect, which ends anything else of its too; one that came through
  // another of your computers is unticked there, the computer it came through (blockThere), not that
  // computer here. by: who did it, for the record. Either only narrows who may connect; a device is
  // let back in at the computer it's unticked on, only (setDevice).
  async function endFrom(id, { block = false, by = '' } = {}) {
    const s = sessions.get(id)
    const a = asks.get(id)
    const w = !s && !a ? waitingOne(id) : null
    if (!s && !a && !w) throw Object.assign(new Error('That session has ended'), { status: 404 })
    const x = s || w || a.s
    const who = x.by
    const from = clean(by) || 'another of your devices'
    const hop = who.kind === 'computer' && x.forId ? who : null
    if (block && hop) x.blockedAt = hop.name
    if (s) { s.stoppedBy = from; end(s, block ? 'blocked' : 'stopped', block ? `${hop?.name || thisName()} stopped letting this device connect.` : null) }
    // (An agent's use: stopped, and Block This Device for the device that gave it the screen, when
    // a device did. Given from this computer itself, there's no device to block.)
    if (s?.kind === 'agent' && (!block || s.here)) return { ok: true, said: `Stopped: ${s.agent.name} isn't using ${thisName()}'s screen now.` }
    if (w) {
      w.stoppedBy = from
      refuse(w, block ? 'blocked' : 'stopped', { stoppedBy: from })
      if (block) endWaiting(w, 'blocked', `${hop?.name || thisName()} stopped letting this device connect.`, hop ? { at: hop.name } : {})
      else endWaiting(w, 'stopped', `Stopped from ${from}.`, { by: from })
    }
    if (a) {
      a.s.stoppedBy = from
      a.done(block ? 'blocked' : 'stopped')
      if (block && sessions.has(a.s.id)) end(a.s, 'blocked', `${hop?.name || thisName()} stopped letting this device connect.`)
    }
    if (!block) return { ok: true, said: `Stopped: ${x.for || who.name} isn't viewing ${thisName()}'s screen now.` }
    if (hop) {
      try { await blockThere(hop.id, x.forId) } catch (e) { return { ok: false, said: `Stopped, but ${x.for} couldn't be blocked on ${hop.name}: ${e.message}` } }
      return { ok: true, said: `${x.for} can't connect through ${hop.name} any more.` }
    }
    if (devices().some((d) => d.id === who.id)) setDevice(who.id, false)
    return { ok: true, said: `${who.name} can't connect to ${thisName()} any more.` }
  }

  // ---------- the screen a session asked for ----------
  // Its screen (sid, or the main one) once the capture page is ready. What goes wrong on the way is
  // said with what fixes it, when something here can (problem: { why, code, cause, fix }), and, once
  // the device chooses it ({ t: 'fix' }, within FIX_MS; or before it connected: want), carried out
  // here and the screen asked for again, in the same session: nothing to connect again, nor the
  // password asked again. Each fix once in a session. null when it's said and over.
  async function screenFor(s, { kind, sid, fixes, want, fail, mayView }) {
    const ws = s.viewer
    const used = new Set()
    for (;;) {
      const p = await screenNow(kind, sid)
      if (ws.readyState !== 1 || s.over) return null
      if (!mayView()) { refuse(s, 'device'); fail(notAllowed(s), 'device'); return null }
      if (p.src) return p.src
      const fix = p.fix && !used.has(p.fix) ? p.fix : null
      // A device from before fixes: Reopen as it knows it, after which it connects again.
      if (fix === 'reopen' && !fixes) return oldReopen(s, p)
      if (!fix || !fixes) { fail(p.why, p.code, p.cause ? { cause: p.cause } : {}); return null }
      if (want !== fix) {
        note(s, `couldn't see this screen (${p.code}${p.cause ? `, ${p.cause}` : ''}): ${p.why} Offered: ${fix}.`)
        tell(ws, { t: 'error', why: p.why, code: p.code, fix, waits: true, ...(p.cause ? { cause: p.cause } : {}) })
        const m = await answerOf(ws, (x) => x.t === 'fix' && x.fix === fix, FIX_MS)
        if (!m || ws.readyState !== 1) { setTimeout(() => { try { ws.close(1008, 'refused') } catch { /* closed */ } }, 50); return null }
      }
      want = null
      used.add(fix)
      // (Still let in as at the gate, right before it's carried out.)
      if (!stillIn(s, mayView, fail)) return null
      if (!(await doFix(s, fix, fail))) return null
    }
  }
  // { src }, or the problem.
  async function screenNow(kind, sid) {
    if (!FAKE || capture) {
      try { await needCapture() } catch (e) { return { why: e.message, code: e.code || 'noCapture', cause: e.cause, fix: e.code === 'noApp' ? (canOpen() ? 'open' : null) : desktopOpen() ? 'reopen' : null } }
      // The capture page's first look is when macOS asks about Screen Recording (first use): turned
      // down, or not answered yet, it's said, and the question is on that screen.
      const after = screenStatus()
      if (!after.can) return { why: after.why, code: after.code, fix: after.fix }
    }
    let list = sourceList()
    // No screens yet: asked for again (the app looks a few times) before saying so.
    if (!sid && !list.some((x) => x.kind === 'screen') && capture) { await askSources(); list = sourceList() }
    const src = list.find((x) => x.id === sid && x.kind === (kind === 'window' ? 'window' : 'screen')) || (!sid ? list.find((x) => x.kind === 'screen' && x.primary) || list.find((x) => x.kind === 'screen') : null)
    if (!src && sid) return { why: 'That screen or window isn\'t there any more. Pick another.', code: 'source' }
    return src ? { src } : noScreens()
  }
  // The app here had no screens to share: on a Mac, macOS asking there whether Bridge AI may record
  // the screen (the first look), or nearly always Screen Recording turned on since it opened (macOS
  // lets it record only once it's reopened), or macOS giving none.
  function noScreens() {
    const name = thisName()
    const reopen = desktopOpen() ? 'reopen' : null
    if (os === 'mac' && capture?.permission === 'ask') return { code: 'screenPermission', why: permissionWhy(), fix: reopen && 'allow' }
    if ((capture?.none || 'none') === 'reopen') return { code: 'reopen', why: `Screen Recording was turned on for Bridge AI on ${name} after it opened, and macOS lets it record only once it's reopened.`, fix: reopen }
    if (os === 'mac') return { code: 'noScreens', why: `macOS on ${name} gave Bridge AI no screens to share. If it's asking there whether Bridge AI may record the screen, answer it there; if not, reopening Bridge AI there usually sorts it.`, fix: reopen }
    return { code: 'source', why: `${name} gave Bridge AI no screens to share${capture?.problem ? `: ${capture.problem}` : ''}.`, fix: reopen }
  }
  // As a device from before fixes knows it: Reopen offered ({ reopen: true }), answered { t: 'reopen' }
  // within FIX_MS; the app here reopens, and the device is told to try again.
  async function oldReopen(s, p) {
    const ws = s.viewer
    note(s, `couldn't see this screen (${p.code}): ${p.why} Offered: reopen.`)
    tell(ws, { t: 'error', why: p.why, code: p.code, reopen: true })
    const m = await answerOf(ws, 'reopen', FIX_MS)
    if (m && ws.readyState === 1 && stillIn(s, s.mayView, s.fail)) {
      if (!reopening() && meetingNow()) { s.fail(notNowMeeting(), 'meeting'); return null }
      if (!reopening()) { announce(s, 'reopen', s.id); reopenApp(s) }
      refuse(s, 'reopened')
      tell(ws, { t: 'error', why: `Bridge AI is reopening on ${thisName()}. Try again in a few seconds.`, code: 'reopening' })
    }
    setTimeout(() => { try { ws.close(1008, 'refused') } catch { /* closed */ } }, 50)
    return null
  }
  // A fix the device chose, carried out here and kept in Screen Activity with who chose it; the
  // device told what it's waiting for meanwhile ({ t: 'wait', why }). False when that's over.
  // One of each at a time on this computer, however many sessions choose it: one on its way is
  // waited for, not done again (so is a window of System Settings already asked for). Each one done
  // is told to your other devices, as a session starting is.
  let allowUntil = 0
  const reopening = () => leaving.size > 0 && Date.now() - app.reopen < REOPEN_MS
  // Reopening the app would stop a meeting being recorded there, with no one there to ask.
  const notNowMeeting = () => `A meeting is recording on ${thisName()}, and reopening Bridge AI there would stop it. Try again once the meeting has ended.`
  async function doFix(s, fix, fail) {
    const ws = s.viewer
    if (fix === 'reopen') {
      if (!reopening() && meetingNow()) { fail(notNowMeeting(), 'meeting'); return false }
      if (!reopening()) { announce(s, 'reopen', s.id); reopenApp(s) }
      refuse(s, 'reopened')
      tell(ws, { t: 'wait', why: 'reopen' })
      return true
    }
    if (fix === 'open') {
      // (Only while it may be: a password set, and not quit here since it was offered.)
      if (!canOpen() && !desktopOpen()) { fail(desktopNeeded(), 'noApp'); return false }
      if (!desktopOpen() && Date.now() - app.opened > REOPEN_MS) {
        try { await openApp(true) } catch (e) { fail(`Bridge AI couldn't be opened on ${thisName()}: ${clean(e.message, 200)}`, 'noApp'); return false }
        app.opened = Date.now()
        note(s, 'opened the Bridge AI app here')
        announce(s, 'open', s.id)
      }
      refuse(s, 'opened')
      tell(ws, { t: 'wait', why: 'open' })
      return true
    }
    if (fix === 'allow') {
      if (Date.now() >= allowUntil) {
        allowUntil = Date.now() + ALLOW_MS
        note(s, 'asked for Screen Recording here: System Settings opened at it')
        announce(s, 'allow', s.id)
        toDesktop({ t: 'allow-screen' })
      }
      refuse(s, 'allow')
      const end = allowUntil
      tell(ws, { t: 'wait', why: 'allow', until: new Date(end).toISOString() })
      // Someone here turns it on, and macOS offers Quit & Reopen: the app going (or a new one
      // reporting in), or the page saying it's allowed (asked every few seconds), is what's waited for.
      const feeds = new Set(desktops)
      const reopened = () => [...desktops].some((fn) => !feeds.has(fn)) || !desktopOpen()
      const done = () => ws.readyState !== 1 || s.over || readyPage()?.permission === 'ok' || reopened()
      while (Date.now() < end && !(await until(done, Math.min(3000, end - Date.now())))) askSources().catch(() => {})
      // Reopened: the capture page from before, which said Screen Recording was off, was the app's
      // that's going, and isn't asked again; the screen waits for the reopened app's own page (whose
      // app can report in before the page from before has closed).
      if (reopened() && capture && capture.permission !== 'ok') capture.old = true
      return ws.readyState === 1 && !s.over
    }
    return false
  }
  // A session past the guardrails, its screen not started yet: listed (the badge, Settings, your other
  // devices' cards), with Stop, until it starts or goes.
  function waitStart(s, on) {
    if (on) opening.add(s)
    else opening.delete(s)
    toBadge()
    onChange()
  }
  // One of those ended here (Stop, the password changed, Remote Screen off, Ask Here First turned on,
  // the device unticked) or from another of your devices: said to it (code, why), and it goes; what
  // it waited on stops there (screenFor, doFix look at s.over).
  function endWaiting(s, code, why, more = {}) {
    if (s.over) return
    s.over = code
    opening.delete(s)
    s.fail(why, code, more)
    poke()
    toBadge()
    onChange()
  }

  // The desktop app here asked to reopen (it does in a moment: desktop/remote.js). Its feed isn't
  // counted as open from now, nor its capture page as ready, so what waits on it waits for the app
  // to come back (REOPEN_MS at most).
  function reopenApp(s) {
    note(s, 'reopened the Bridge AI app here')
    app.reopen = Date.now()
    for (const fn of desktops) leaving.add(fn)
    if (capture) capture.old = true
    toDesktop({ t: 'reopen' })
    poke()
  }

  // ---------- your other devices, told ----------
  // A session starting (view), control taken (control) or an ask waiting (ask), told to your other
  // devices (tell, screentell.js) unless that's off here. What became of each goes in the record
  // with the session: when, and how many of your devices it reached, here and through each computer.
  function announce(s, what, id, { control = null } = {}) {
    const told = { at: new Date().toISOString(), what }
    s.told.push(told)
    if (!conf.notify) { told.off = true; save(); return }
    const ev = { what, id, by: s.by, for: s.for, forId: s.forId, forKind: s.forKind, control: control ?? (what === 'ask' ? !!s.wants && controlOn() : ctl(s)), started: new Date(s.started).toISOString(), ...(s.agent ? { agent: { name: s.agent.name, task: s.agent.task || null } } : {}), ...(s.here ? { here: true } : {}) }
    Promise.resolve().then(() => tellDevices(ev)).then((r) => Object.assign(told, r || {}), (e) => { told.error = clean(e.message, 200) })
      .finally(() => { save(); onChange() })
  }
  function setNotify(on) { if (!on) widen(); conf.notify = !!on; save(); onChange(); return { on: conf.notify, ...notifyTo() } }
  // What's going on here now, for your other devices' cards (screentell.js): who views or controls
  // this screen, and who asks to; never what's on it.
  const live = () => ({
    sessions: [
      ...watchers().map((s) => ({ id: s.id, by: { name: s.by.name, kind: s.by.kind }, for: s.for, forKind: s.forKind, control: ctl(s), controlled: s.controlled, started: new Date(s.started).toISOString() })),
      // (An agent using it: which, for what, and from which device; or given here.)
      ...agents().map((s) => ({ id: s.id, by: { name: s.by.name, kind: s.by.kind }, for: s.for, forKind: s.forKind, control: true, controlled: s.controlled, started: new Date(s.started).toISOString(), agent: { name: s.agent.name, task: s.agent.task || null, ...(watching === false ? { noWatch: true } : {}) }, ...(s.here ? { here: true } : {}) })),
      ...[...opening].map((s) => ({ id: s.id, by: { name: s.by.name, kind: s.by.kind }, for: s.for, forKind: s.forKind, control: false, controlled: false, started: new Date(s.started).toISOString(), waiting: true })),
    ],
    asks: [...asks.values()].filter((a) => !a.port).map((a) => ({ id: a.id, by: { name: a.by.name, kind: a.by.kind }, for: a.for, forKind: a.s.forKind, control: a.control, ...(a.agent ? { agent: { name: a.agent } } : {}), at: new Date(a.at).toISOString(), until: new Date(a.until).toISOString() })),
  })

  // ---------- set here: control, the password, Ask Here First, which devices ----------
  async function setControl(on) {
    if (on) {
      widen()
      if (!conf.password) throw Object.assign(new Error('Set a Remote Access Password first: control needs one.'), { status: 400, code: 'needsPassword' })
      const st = await input.status({ fresh: true })
      if (!st.can) throw Object.assign(new Error(st.why), { status: 400, code: 'controlUnavailable' })
    }
    conf.control = !!on
    save()
    controlChanged()
    return controlStatus({ fresh: true })
  }
  // Each session told what it may do now. (Turned off, an agent's use of this screen given from one of
  // your devices ends, as that device's control would; one given here goes on.)
  function controlChanged() {
    for (const s of watchers()) {
      if (!controlOn() && s.may) { sink?.releaseAll(s.source.bounds); s.may = false }
      tell(s.viewer, { t: 'control', ...controlInfo(s), ...(controlOn() && !ctl(s) && s.source.kind === 'screen' ? { why: 'Control is on now: choose Control to use it.' } : {}) })
    }
    if (!controlOn()) for (const s of agents()) if (!s.here) end(s, 'control', `Control was turned off on ${thisName()}.`)
    if (!controlOn()) { sink?.releaseAll(); stopSinkIfIdle() }
    toDesktop({ t: 'control', on: controlOn() })
    toBadge()
    onChange()
  }
  async function setPassword(pw) {
    widen()
    if (typeof pw !== 'string' || [...pw].length < ACCESS.passwordMin) throw Object.assign(new Error(`A Remote Access Password needs at least ${ACCESS.passwordMin} characters.`), { status: 400, code: 'short' })
    if (pw.length > 200) throw Object.assign(new Error('That password is too long (200 characters at most).'), { status: 400, code: 'long' })
    conf.password = await makePassword(pw)
    save()
    passwordChanged()
    controlChanged()
    return accessStatus()
  }
  // Taken off: control needs it, so control goes off too.
  function clearPassword() {
    widen()
    conf.password = null
    conf.control = false
    save()
    passwordChanged()
    controlChanged()
    return accessStatus()
  }
  // Changed or taken off: every session ends, to connect again as it is now.
  // So does one at the password or waiting for Allow here (its ask goes too). (An agent's given at this
  // computer itself never needed it, and goes on; one given from a device ends.)
  function passwordChanged() {
    const why = `The Remote Access Password changed on ${thisName()}. Connect again.`
    for (const s of [...sessions.values()]) if (!(s.kind === 'agent' && s.here)) end(s, 'changed', why)
    for (const s of [...opening]) endWaiting(s, 'changed', why)
    for (const s of [...pending]) if (!s.over) { s.over = 'changed'; pending.delete(s); s.fail(why, 'changed') }
    for (const a of [...asks.values()]) if (!sessions.has(a.s?.id)) a.done('gone')
  }
  // Turned on: a session still connecting goes, to be asked here when it connects again.
  function setAskFirst(on) {
    if (!on) widen()
    conf.askFirst = !!on
    save()
    if (on) for (const s of [...opening]) endWaiting(s, 'changed', changedWhy())
    onChange()
    return accessStatus()
  }
  // Unticked: it can't connect, and a session of its going now ends, as does one at the password or
  // waiting for Allow; and the rest of what it has open here (its terminals, what it's fetching or
  // sending) and through this computer to another (onBlocked). Ticked or not, it isn't New any more.
  // id: a device paired here, or one seen through another of your computers (hop/id). A phone paired
  // here with the code another of your computers handed it, and that phone as it comes through that
  // computer, are the same phone for certain: ticked or unticked, each is (samePhone). by: 'you', or
  // 'computer' (another of your computers said it unticked one of its phones: relay.js outHanded),
  // which is kept apart from yours (keepOut).
  function samePhone(id) {
    const [hop, forId] = id.split('/')
    const paired = (h, f, but) => devices().filter((d) => d.id !== but && d.through?.id === h && d.through.for === f).map((d) => d.id)
    if (forId) return paired(hop, forId, null)
    const t = deviceOf(id)?.through
    return t?.id && t.for ? [`${t.id}/${t.for}`, ...paired(t.id, t.for, id)] : []
  }
  function setDevice(id, allowed, { by = 'you' } = {}) {
    if (allowed) widen()
    sync()
    if (!devices().some((d) => d.id === id) && !(conf.through[id] && devices().some((d) => d.id === id.split('/')[0]))) throw Object.assign(new Error('That device isn\'t paired with this computer.'), { status: 404 })
    const ids = [id, ...samePhone(id)]
    if (allowed) { conf.blocked = conf.blocked.filter((x) => !ids.includes(x)); conf.auto = conf.auto.filter((x) => !ids.includes(x)) } else keepOut(ids, { auto: by !== 'you' })
    conf.fresh = conf.fresh.filter((x) => !ids.includes(x))
    // Its key too (one it pairs with again, or comes through another computer with, is the same).
    const keys = ids.map((x) => deviceOf(x)?.key || conf.through[x]?.key).filter(Boolean)
    conf.outKeys = allowed ? conf.outKeys.filter((x) => !keys.includes(x)) : [...new Set([...conf.outKeys, ...keys])]
    for (const x of ids) tried.delete(x)
    save()
    if (!allowed) {
      const why = `${thisName()} stopped letting this device connect.`
      for (const x of ids) {
        const its = (s) => s.by.id === x || s.key === x
        for (const s of [...sessions.values()]) if (its(s)) end(s, 'device', why)
        for (const a of [...asks.values()]) if (a.s ? its(a.s) : a.by.id === x) a.done('gone')
        for (const s of [...pending]) if (its(s)) { s.over = 'device'; pending.delete(s); refuse(s, 'device'); s.fail(why, 'device') }
        for (const s of [...opening]) if (its(s)) { refuse(s, 'device'); endWaiting(s, 'device', why) }
        for (const k of [...tickets.keys()]) if (k.startsWith(`${x}\n`) || k.startsWith(`${x}/`)) tickets.delete(k)
        onBlocked(x)
        onUntick(x)
      }
    } else for (const x of ids) onTick(x)
    onChange()
    return accessStatus()
  }
  // A paired device removed from this computer (DELETE /api/relay/devices/:id): end every active
  // session of its (including @screen agent sessions granted by it), cancel pending asks/connects,
  // and revoke any unused @screen tickets immediately.
  function deviceRemoved(id) {
    if (!id) return
    const why = `${thisName()} stopped letting this device connect.`
    const its = (s) => s.by?.id === id || s.key === id || !!s.key?.startsWith(`${id}/`)
    for (const s of [...sessions.values()]) if (its(s)) end(s, 'device', why)
    for (const a of [...asks.values()]) if (a.s ? its(a.s) : a.by?.id === id) a.done('gone')
    for (const s of [...pending]) if (its(s)) { s.over = 'device'; pending.delete(s); s.fail(why, 'device') }
    for (const s of [...opening]) if (its(s)) endWaiting(s, 'device', why)
    for (const k of [...tickets.keys()]) if (k.startsWith(`${id}\n`) || k.startsWith(`${id}/`)) tickets.delete(k)
    tried.delete(id)
    onChange()
  }
  // (A phone that paired with the code another of your computers handed it: as it comes through that
  // computer too, the same phone.)
  function unlock(id) {
    widen()
    const t = deviceOf(id)?.through
    const ks = [id, ...(t?.id && t.for ? [`${t.id}/${t.for}`] : [])].filter((k) => conf.locks[k])
    if (ks.length) { for (const k of ks) delete conf.locks[k]; save(); onChange() }
    return accessStatus()
  }

  // What you've seen of who looked while you were away.
  // Computer Use's runs here (Insights › You): when each began and how long it took, nothing else of
  // them. The latest LOG_MAX of everything Screen Activity has, so only for before Insights counted
  // them itself (onAgentEnd, mytime.js ran).
  const agentRuns = () => conf.log.filter((e) => e.kind === 'agent' && e.started).map((e) => ({ at: Date.parse(e.started), seconds: Number(e.seconds) || 0 })).filter((e) => Number.isFinite(e.at))
  function seen() { for (const e of [...conf.log, ...conf.refused]) e.seen = true; save(); onChange(); return { ok: true } }

  // ---------- an agent on this screen (@screen: screenuse.js) ----------
  const coded = (code, why) => Object.assign(new Error(why), { code })
  const endedErr = () => coded('ended', `The agent's use of ${thisName()}'s screen has ended.`)
  const lockedErr = () => coded('locked', `${thisName()}'s screen is locked, so nothing can be seen or pressed there until someone unlocks it at ${thisName()}.`)
  const sleep = (ms) => new Promise((r) => { setTimeout(r, Math.max(0, ms)).unref?.() })
  // What widens access, from this computer's windows, while an agent has this screen: taken only with
  // someone here, their own mouse or keyboard within LOCAL_MS and since anything the agent pressed
  // (the input helper tells their input from what it presses for the agent, so a click of the
  // agent's own on Allow, or on another agent's Send, isn't theirs). Narrowing (Stop, Deny, turning
  // something off) never waits.
  // (Where the helper can't tell someone here from a program, X11's pointer, or sees nothing: never.)
  const heldForAgent = () => agents().length > 0 && (watching !== true || mono() - localAt > LOCAL_MS || localAt <= agentAt)
  function widen() {
    if (heldForAgent()) throw Object.assign(new Error(`An agent is using ${thisName()}'s screen, so this is done only by someone at ${thisName()} itself: use its mouse or keyboard first, or stop the agent's use of the screen.`), { status: 403, code: 'agentScreen' })
  }
  // A device asking (screenuse.js, from its request: the device paired here, and through another of
  // your computers the device it's for there), as a session of its would be for the guardrails.
  // who: { dev: { id, name, kind }, forId, for, forKind, forKey, unknown }.
  const asking = (who) => {
    const d = who.dev
    const forId = d.kind === 'computer' && who.forId ? String(who.forId) : null
    return {
      id: randomBytes(6).toString('base64url'), kind: 'agent', viewer: null, started: Date.now(), told: [],
      by: { id: d.id, name: clean(d.name) || 'A device', kind: d.kind === 'computer' ? 'computer' : 'phone' },
      for: forId ? clean(who.for) || null : null, forId, forKind: forId ? (who.forKind === 'computer' ? 'computer' : 'phone') : null,
      key: forId ? `${d.id}/${forId}` : d.id, forKey: typeof who.forKey === 'string' ? who.forKey : null, unknown: d.kind === 'computer' && !forId && who.unknown === true,
    }
  }
  // Let in here as a session of its would be (Which Devices May Connect; through another of your
  // computers, that computer and the device it's for).
  const mayGive = (s) => !!deviceOf(s.by.id) && !unkept(s.by.id) && allows(s.by.id) && !((s.forId || s.unknown) && shutFor(s.by.id, s.unknown ? { unknown: true } : { id: s.forId, name: s.for, kind: s.forKind, key: s.forKey }))
  // Its own session that may control this screen now, past the guardrails as they are, control
  // allowed, with that session's proof (hand: said only to its viewer, over the session's own
  // socket), so a program on the device (or on the computer it comes through) holding only a key
  // can't use a session a person opened there.
  const same = (a, b) => {
    if (typeof a !== 'string' || typeof b !== 'string' || !a.length) return false
    const ba = Buffer.from(a)
    const bb = Buffer.from(b)
    return ba.length === bb.length && timingSafeEqual(ba, bb)
  }
  const ownControl = (s, hand) => !!hand && !screenLocked() && watchers().find((x) => x.key === s.key && same(x.hand, hand) && ctl(x) && !x.lockedAt && x.guards && (conf.password?.at || null) === x.guards.pw && (!conf.askFirst || x.guards.ask))
  // device key and pane -> { until, pw, ask, nonce }: past the guardrails for that agent; the message
  // that gives it carries the nonce, which only the page that got past them was told.
  const tickets = new Map()
  const ticketKey = (s, pane) => `${s.key}\n${pane}`
  // Still let in as it was when it got past them: Remote Screen and Preview and control on, the device let in
  // and not locked out, the password the same one, Ask Here First not turned on since.
  const stillGiven = (s, t) => trialOn() && controlOn() && mayGive(s) && !lockedFor(s) && t.pw === (conf.password?.at || null) && (!conf.askFirst || t.ask)
  const controlOffWhy = () => (!conf.password ? passwordFirst() : `${thisName()} doesn't let your other devices control it, so an agent can't be given its screen from here either. That's turned on at ${thisName()} itself, in ${placeEn('remote')}: "Let my other devices control this computer".`)
  const axWhy = (here) => (here ? 'macOS doesn\'t let Bridge AI control this Mac yet. Turn on Bridge AI in System Settings › Privacy & Security › Accessibility.' : `macOS doesn't let Bridge AI control ${thisName()} yet: that's allowed at ${thisName()} itself, in System Settings › Privacy & Security › Accessibility.`)

  // What an agent's use of this screen needs that isn't so now: null, or { code, why, fix, never }.
  // fix: what one click does about it, at this computer only ('turn-on', 'accessibility', 'screen');
  // never: it can't be on this computer at all (Wayland, no desktop, a build without the input
  // helper), so the @ menu doesn't offer it. who: the device asking (null: this computer's own window).
  // look: Computer Use's Guide mode, which presses nothing: only seeing the screen is needed (no input
  // helper, no Accessibility).
  async function agentNeeds(who = null, { look = false, fresh = false } = {}) {
    // (On a Mac, what macOS lets Bridge AI do now, as the app's own new process reads it: the one
    // reading, never a kept answer: a capture page's last look or a key press that failed before.
    // Read first, so every check below is of the moment it answers: none waits after them.)
    const g = os === 'mac' && !look ? await ownGrants({ fresh }) : null
    const here = !who
    const name = thisName()
    if (os === 'linux' && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY && !FAKE && !capture) return { code: 'noDisplay', never: true, why: `${name} has no screen to use (Bridge AI runs there without a desktop).` }
    const st = look ? { can: true, allowed: true } : await input.status()
    if (!st.can) return { code: 'input', why: st.why, never: st.via !== 'xdotool' && !st.later }
    // (From this computer's own window, a person here: no Remote Screen and Preview needed. From one
    // of your devices it is, with control and its password, below and in agentReady.)
    if (!here && !trialOn()) return { code: 'trial', why: `Remote Screen and Preview is off on ${name}. It's turned on at ${name} itself, in ${placeEn('remote-screen-on')}.` }
    if (here && heldForAgent()) return { code: 'agentScreen', why: `An agent is using this screen now: only someone at ${name} gives another one the screen (use its mouse or keyboard first), or stop that one.` }
    if (!here) {
      const s = asking(who)
      if (!mayGive(s)) return { code: 'device', why: notAllowed(s) }
      const lock = lockedFor(s)
      if (lock) return { code: 'locked', why: lockedWhy(lock.until) }
      if (!controlOn()) return { code: 'control', why: controlOffWhy() }
    }
    const axOff = g ? !(g.accessibility || g.post) : st.allowed === false || sinkError === 'accessibility'
    if (os === 'mac' && !look && axOff) return { code: 'accessibility', why: axWhy(here), ...(here ? { fix: 'accessibility' } : {}) }
    const screenOff = g ? g.screen !== true : null
    // (On, and the running app can't record with it yet: the setup's Screen Recording row says
    // Restart Bridge AI to finish, so it's that row's code; no other button.)
    if (g && g.screen === true && g.usable === false) return { code: 'screenPermission', restart: true, why: here ? 'Screen Recording is on for Bridge AI. Restart Bridge AI to finish: macOS lets it record only once it restarts.' : `Screen Recording is on for Bridge AI on ${name}, and macOS lets it record only once Bridge AI restarts there.` }
    const sc = screenStatus({ local: here })
    if (screenOff === true || (screenOff === null && sc.code === 'screenPermission')) return { code: 'screenPermission', why: here ? 'macOS doesn\'t let Bridge AI record this screen, so an agent couldn\'t see it. Turn on Bridge AI in System Settings › Privacy & Security › Screen & System Audio Recording.' : permissionWhy(), ...(here ? { fix: 'screen' } : {}) }
    if (!sc.can && sc.code !== 'screenPermission') return { code: sc.code, why: sc.why }
    return null
  }
  // (The app's reading, or null where there's none. Accessibility on there: a key press that failed
  // before it was turned on is old news, once nothing's pressing.)
  async function ownGrants({ fresh = false } = {}) {
    const g = await Promise.resolve(grants({ fresh })).catch(() => null)
    if (!g || typeof g !== 'object' || g.error) return null
    if ((g.accessibility || g.post) && sinkError === 'accessibility' && !sink) sinkError = null
    return g
  }
  // Computer Use's setup (src/components/ComputerUseSetup.jsx: the box's first run and Settings ›
  // Permissions), each thing this computer needs for it and whether it's so now, whatever else is
  // missing: on a Mac Bridge AI Screen's screen (Screen Recording) and access (Accessibility), null
  // while it isn't known (Bridge AI Screen not connected yet); and for your other devices only, remote
  // (Remote Screen and Preview on) and control (Let my other devices control this computer, which
  // needs the Remote Access Password). fresh: macOS asked again now, as the list ticks each one by
  // itself while you turn it on.
  async function agentSetup({ fresh = false } = {}) {
    const out = { remote: trialOn(), control: controlOn() && !!conf.password }
    if (os !== 'mac') return out
    // What macOS lets Bridge AI do now, read by a new process run as the app's own: the one reading.
    // Screen Recording on that the running app can't record with yet: restart (said with Restart
    // Bridge AI). Without the app to ask (from source), as the server sees it itself, below.
    // (A server the app didn't start this run has no pipe to its screen tools: only a restart of
    // Bridge AI gives it one. Said as Restart Bridge AI to finish.)
    if (screenPipe() === 'none') return { ...out, screen: false, access: null, restart: true, pipe: false }
    const g = await ownGrants({ fresh })
    if (g) {
      out.access = g.accessibility === true || g.post === true
      out.screen = g.screen === true && g.usable !== false
      if (g.screen === true && g.usable === false) out.restart = true
      return out
    }
    const st = await input.status({ fresh })
    out.access = sinkError === 'accessibility' ? false : st.can && typeof st.allowed === 'boolean' ? st.allowed : null
    const perm = capture?.permission || null
    if (perm === 'ok') out.screen = true
    else if (perm === 'denied' || perm === 'restricted') out.screen = false
    else out.screen = await screenAllowed({ fresh }).then((a) => (typeof a === 'boolean' ? a : perm === 'ask' ? false : null), () => null)
    return out
  }
  // What a device will be asked when it gives an agent this screen: nothing (a session of its own
  // that may control this screen, or past the guardrails for that agent already), the password,
  // and whether someone here is asked too.
  function agentAsks(who, pane) {
    const s = asking(who)
    void pane
    return { password: !!conf.password, here: !!conf.askFirst }
  }

  // One of your devices asking to give an agent this screen (screenuse.js ready), checked as taking
  // control from it would be (agentNeeds), then a session of its own that may control this screen
  // now, or the Remote Access Password (counted toward the lockout as a viewer's tries are), then
  // Ask Here First when it's on. Past them, a ticket for that agent, and its nonce for the message
  // that gives it (agentTicket takes both). { ok, nonce }; { code: 'password', why, wrong, left,
  // tries } when the password is what's next; else { code, why }, turned away (kept in Screen
  // Activity as a session turned away is). agent: its name. hand: a session's proof (ownControl).
  // nonce: a ticket's, from before (Hand to an agent's, when the message goes): still good, it's ok.
  async function agentReady(who, { pane, agent, password = null, hand = null, nonce = null } = {}) {
    const s = asking(who)
    s.agent = { pane, name: clean(agent, 80) || 'An agent', task: null }
    const no = (code, why, more = {}) => ({ code, why, ...more })
    const need = await agentNeeds(who)
    if (need) { if (need.code === 'device') refuse(s, 'device'); return no(need.code, need.why) }
    const k = ticketKey(s, pane)
    const had = tickets.get(k)
    if (had && had.until > Date.now() && same(had.nonce, nonce) && stillGiven(s, had)) return { ok: true, nonce }
    const give = (pw) => {
      for (const [x, v] of tickets) if (v.until < Date.now()) tickets.delete(x)
      const n = randomBytes(18).toString('base64url')
      tickets.set(k, { until: Date.now() + TICKET_MS, pw, ask: !!conf.askFirst, nonce: n })
      return { ok: true, nonce: n }
    }
    if (ownControl(s, hand)) return give(conf.password?.at || null)
    if (typeof password !== 'string' || !password) return no('password', `${thisName()} asks for its Remote Access Password to give an agent its screen.`, { left: leftFor(s), tries: ACCESS.tries })
    const r = await checkPassword(s, password)
    if (r.locked) {
      if (r.now) refuse(s, 'locked', { tries: 1, until: new Date(r.locked).toISOString() })
      return no('locked', lockedWhy(r.locked), { until: new Date(r.locked).toISOString() })
    }
    if (!r.ok) { refuse(s, 'password', { tries: 1 }); return no('password', `That isn't ${thisName()}'s Remote Access Password.`, { wrong: true, left: r.left, tries: ACCESS.tries }) }
    if (conf.askFirst) {
      if ([...asks.values()].filter((a) => a.s?.key === s.key).length >= PENDING_MAX || asks.size >= PENDING_TOTAL_MAX) {
        return no('busy', `This device is already waiting on ${thisName()}. Answer or close that first.`)
      }
      const said = await askHere(s, { control: true })
      if (said === 'stopped' || said === 'blocked') { refuse(s, said, { stoppedBy: s.stoppedBy }); return no(said, said === 'blocked' ? `${thisName()} stopped letting this device connect.` : `Stopped from ${s.stoppedBy}.`) }
      if (said !== 'allow') { refuse(s, said === 'deny' ? 'denied' : 'unanswered'); return no(said === 'deny' ? 'denied' : 'unanswered', said === 'deny' ? `Someone at ${thisName()} said no to this.` : `Nobody at ${thisName()} answered within ${Math.round(ASK_MS / 1000)} seconds, so it wasn't allowed.`) }
    }
    if ((conf.password?.at || null) !== r.at) return no('changed', changedWhy())
    return give(r.at)
  }
  // The message that gives it, sent from that device with the ticket's nonce: its ticket for that
  // agent, taken (once). What it got past ({ pw, ask }) for agentBegin, or null when it has none,
  // the nonce isn't its, or what it got past has changed since. (A wrong nonce leaves the ticket.)
  function agentTicket(who, pane, nonce) {
    const s = asking(who)
    const k = ticketKey(s, pane)
    const t = tickets.get(k)
    if (!t || !same(t.nonce, nonce)) return null
    tickets.delete(k)
    return t.until > Date.now() && stillGiven(s, t) ? { pw: t.pw, ask: t.ask } : null
  }

  const pick = (src) => ({ kind: 'screen', id: src.id, name: src.name, bounds: src.bounds, w: src.w, h: src.h })
  const mainScreen = () => { const l = sourceList().filter((x) => x.kind === 'screen'); const m = l.find((x) => x.primary) || l[0]; return m ? pick(m) : { kind: 'screen', id: null, name: null, bounds: null } }
  // An agent given this screen (screenuse.js begin, as the message that gives it goes in): its
  // session, shown and told wherever a session is. from: { here: true } (this computer's own window),
  // or { who, pw } (a device, past agentReady, and still let in as it was then). Its id, or throws why.
  // Whether what a device gave (its guardrails, as they were then: the password, Ask Here First) still
  // holds now, for a message held until the agent is free (screenuse.js deliver): null, or why not.
  const agentChangedWhy = () => `Remote Access changed on ${thisName()} since this was sent, so the agent wasn't given its screen. Give it again with @screen.`
  function agentStillMay(from) {
    if (from?.here) return null
    if (!trialOn()) return screenStatus().why
    const s = asking(from.who)
    return !controlOn() || !mayGive(s) || lockedFor(s) || (from.pw ?? null) !== (conf.password?.at || null) || (conf.askFirst && !from.ask) ? agentChangedWhy() : null
  }
  // look: a session that only sees (Computer Use's Guide mode): nothing is pressed for it, ever.
  function agentBegin({ pane, name, task, from, look = false }) {
    if (!trialOn() && !from?.here) throw coded('trial', screenStatus().why)
    let s
    if (from?.here) s = { by: { id: null, name: thisName(), kind: 'computer' }, for: null, forId: null, forKind: null, key: null, here: true, told: [] }
    else {
      s = asking(from.who)
      if (agentStillMay(from)) throw coded('changed', agentChangedWhy())
    }
    Object.assign(s, { id: randomBytes(8).toString('base64url'), kind: 'agent', provider: 'agent', viewer: null, started: Date.now(), agent: { pane, name: clean(name, 80) || 'An agent', task: clean(task, 160) || null }, source: mainScreen(), may: true, controlled: false, via: null, last: null, shots: 0, pressed: 0, from, lookOnly: look === true })
    s.entry = { id: s.id, kind: 'agent', agent: { name: s.agent.name, task: s.agent.task }, by: s.by, for: s.for, ...(s.here ? { here: true } : {}), source: { kind: 'screen', name: s.source.name }, control: true, controlled: false, via: null, started: new Date(s.started).toISOString(), ended: null, seconds: 0, end: null, told: s.told, seen: false, shots: 0, pressed: 0 }
    // (Kept in Screen Activity first: one that can't be, with the disk full, isn't begun, and so never
    // holds the screen after, refusing every task from then on as "an agent is using this screen".)
    const was = conf.log
    conf.log = [...conf.log, s.entry].slice(-LOG_MAX)
    try { save() } catch (e) {
      conf.log = was
      // (Counted by its cause, failures.js: Computer Use that couldn't start, its disk full.)
      throw noRoom(e) ? failures.fail(coded('disk', `There's no room left on ${thisName()}'s disk to keep this in Screen Activity, so nothing was started. Make some room, then try again.`), 'fail.computerUse.diskFull', e) : e
    }
    sessions.set(s.id, s)
    clearTimeout(idleTimer)
    announce(s, 'agent', s.id)
    s.companion = { state: 'connecting', ink: [] }
    toCompanion()
    startSink()
    // (Ready for its first look, where there's an app to take it.)
    if (!FAKE || capture) needCapture().catch(() => {})
    toBadge()
    onChange()
    return s.id
  }
  function agentEnd(id, why = 'turn') { const s = sessions.get(id); if (s?.kind === 'agent') end(s, why); return !!s }
  const liveAgent = (id) => { const s = sessions.get(id); if (!s || s.kind !== 'agent' || !s.may) throw endedErr(); return s }
  // Where the desktop app says whether this screen is locked (a Mac, Windows) and hasn't, it's taken
  // as locked: nothing is seen or pressed on a screen that may be.
  const lockUnknown = () => os !== 'linux' && !FAKE && lock.locked == null
  const agentLocked = () => screenLocked() || lockUnknown()
  const lockErr = () => (screenLocked() ? lockedErr() : coded('locked', `Bridge AI can't tell whether ${thisName()}'s screen is locked, so nothing is seen or pressed there until the Bridge AI app there says.`))
  const noWatchWhy = () => (watching === false ? `Bridge AI can't see when someone at ${thisName()} uses its mouse or keyboard (its input helper's watch didn't start), so it presses nothing for an agent: screenshots still work. Reopen Bridge AI there to try again.` : null)

  // The windows on one of this computer's screens (the one an agent's next still is of: named, else the
  // one it last saw, else the main one), as the capture helper lists them now: [{ bundle, app, x, y,
  // width, height }] in points on the desktop, each window's app by its bundle id; null when they
  // can't be listed with whose each is (no capture page, an app from before that doesn't say, another
  // system), so the caller doesn't take it as none. (Computer Use's apps set to Never: screenexec.js.)
  async function agentWindows(id, { screen = null } = {}) {
    const s = liveAgent(id)
    if (FAKE && !capture) return []
    if (!capture || !readyPage()) return null
    await askSources(1500).catch(() => {})
    const list = sourceList()
    const screens = list.filter((x) => x.kind === 'screen')
    const src = pickScreen(screens, screen, s.source?.id)
    const b = src?.bounds
    if (!b) return null
    const windows = list.filter((x) => x.kind === 'window')
    // (The helper lists 60 at most: as many as that may not be all of them.)
    if (windows.length >= 60 || windows.some((x) => !x.bundle || !x.frame)) return null
    const meets = (f) => f.x < b.x + b.width && b.x < f.x + f.width && f.y < b.y + b.height && b.y < f.y + f.height
    return windows.filter((x) => meets(x.frame)).map((x) => ({ bundle: x.bundle, app: x.app || '', ...x.frame }))
  }
  // An app opened by its name through Launch Services (a Mac's /usr/bin/open -a): only an app, never a
  // file, a Shortcut or another of Spotlight's hits, with the same guardrails as a key pressed for it.
  // { opened: true }, { paused }, or null where it can't be done this way (another system: the keys
  // instead). The tests' stand-in notes it instead (testOpened).
  const testOpened = []
  async function agentOpenApp(id, name) {
    const s = liveAgent(id)
    if (s.lookOnly) throw coded('look', 'This session only looks (Guide mode): nothing is pressed for it.')
    if (agentLocked()) throw lockErr()
    if (noWatchWhy()) throw coded('noWatch', noWatchWhy())
    if (mono() < pausedUntil) return { paused: pausedUntil - mono(), partial: false }
    if (secureOn) return { paused: 1000, partial: false, secure: true }
    const app = String(name || '').trim().replace(/\.app$/i, '')
    if (!/^[\p{L}\p{N}][\p{L}\p{N} .&'+-]{0,59}$/u.test(app)) throw coded('bad', 'Which app? Its name, as it\'s called in Applications.')
    if (FAKE && !capture) { testOpened.push(app); agentAt = mono(); return { opened: true } }
    if (os !== 'mac') return null
    await new Promise((resolve, reject) => { execFile('/usr/bin/open', ['-a', app], { timeout: 8000 }, (e) => (e ? reject(coded('open', `There's no app called "${clean(app, 60)}" on ${thisName()}.`)) : resolve())) })
    agentAt = mono()
    return { opened: true }
  }
  // A still of one of this computer's screens for the agent (screenuse.js screenshot): the one it
  // names (by name or number, as a screenshot lists them), else the one it last saw, else the main
  // one; all of it, or region (in the pixels of its last still of that screen), at most AGENT_SHOT,
  // its shape kept. It goes to the agent and nowhere else: never kept here, nor in a log. From then on
  // what it presses is at the pixels of this still (s.last). { type, data (base64), w, h, screen: {
  // name, n }, screens: [their names] }, or throws why (with a code).
  // (The app couldn't leave its companion and badge out of the screen's pictures: none for an agent,
  // saying why, rather than ones it could read them in.)
  const overlayErr = () => coded('overlay', overlayHidden === null ? `The Bridge AI app on ${thisName()} hasn't said yet that its own bar and drawings are kept out of the screen's pictures, so the agent is shown none. Try again in a moment.` : `Bridge AI couldn't keep its own bar and drawings out of ${thisName()}'s screen pictures, so it shows the agent none until it can. Reopen Bridge AI there.`)
  // Agents are shown the screen only while the app says its companion and badge are left out of its
  // pictures. Not said yet, with the app here: a moment for it to say, then none. (No app here, and
  // no capture page: nothing of its is on the screen.)
  const overlayOpen = () => overlayHidden === true || (overlayHidden === null && !desktopOpen() && !capture)
  async function overlayReady() {
    for (let i = 0; i < 40 && overlayHidden === null && !overlayOpen(); i++) await sleep(50)
    if (!overlayOpen()) throw overlayErr()
  }
  // (max: { w, h } smaller than AGENT_SHOT, for Computer Use's picture beside its list of controls.)
  async function agentStill(id, { screen = null, region = null, max = null } = {}) {
    const s = liveAgent(id)
    if (agentLocked()) throw lockErr()
    if (overlayHidden === false) throw overlayErr()
    if (!FAKE || capture) {
      try { await needCapture() } catch (e) { throw coded(e.code || 'noCapture', e.message) }
      const sc = screenStatus({ local: !!s.here })
      if (!sc.can) throw coded(sc.code, sc.why)
    }
    // (The app up by now: what it says of its companion and badge, waited for a moment if not said yet.)
    await overlayReady()
    liveAgent(id)
    let list = sourceList().filter((x) => x.kind === 'screen')
    if (!list.length && capture) { await askSources(); list = sourceList().filter((x) => x.kind === 'screen') }
    if (!list.length) throw coded('noScreens', noScreens().why)
    // (The same picker as the Never check's, agentWindows: the windows checked are this picture's.)
    const src = pickScreen(list, screen, s.source?.id)
    if (!src) throw coded('screen', `There's no screen "${clean(String(screen), 40)}" on ${thisName()}. Its screens: ${list.map((x, i) => `${i + 1}. ${x.name}`).join(', ')}.`)
    // The part of it, as units of that screen: region, in the pixels of its last still of it.
    let u = { x: 0, y: 0, w: 1, h: 1 }
    if (region) {
      const l = s.last
      if (!l || l.id !== src.id) throw coded('region', 'A region is a part of your latest screenshot of that screen: take a screenshot of all of it first.')
      const { x, y, width, height } = region
      if (x + width > l.W || y + height > l.H) throw coded('region', `That region goes past the edge of your latest screenshot, which is ${l.W} × ${l.H} pixels.`)
      u = { x: l.ux + (x / l.W) * l.uw, y: l.uy + (y / l.H) * l.uh, w: (width / l.W) * l.uw, h: (height / l.H) * l.uh }
    }
    const px = captureSize(src.w, src.h)
    const cap = max && max.w > 0 && max.h > 0 ? { w: Math.min(AGENT_SHOT.w, Math.round(max.w)), h: Math.min(AGENT_SHOT.h, Math.round(max.h)) } : AGENT_SHOT
    const k = Math.min(1, cap.w / Math.max(1, px.w * u.w), cap.h / Math.max(1, px.h * u.h))
    const want = { w: Math.max(1, Math.round(px.w * u.w * k)), h: Math.max(1, Math.round(px.h * u.h * k)) }
    const img = FAKE && !capture ? fakeStill(src, u, want) : await stillFrom(src, u, want)
    liveAgent(id)
    if (agentLocked()) throw lockErr()
    // (And still so as the picture came: else it's not shown.)
    if (!overlayOpen()) throw overlayErr()
    if (s.source?.id !== src.id) {
      if (s.source?.id) { sink?.releaseAll(s.source.bounds); s.entry.also = [...new Set([...(s.entry.also || []), src.name])].filter((n) => n !== s.entry.source.name).slice(0, 10) } else s.entry.source.name = src.name
      s.source = pick(src)
      toBadge()
    }
    s.last = { id: src.id, ux: u.x, uy: u.y, uw: u.w, uh: u.h, W: img.w, H: img.h, at: mono() }
    s.shots++
    s.entry.shots = s.shots
    save()
    onChange()
    return { type: img.type, data: img.data, w: img.w, h: img.h, screen: { name: src.name, n: list.indexOf(src) + 1 }, screens: list.map((x) => x.name) }
  }
  // From the capture page (Capture.jsx still), by an id of its own: what it took, or why not.
  const STILL = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/
  function stillFrom(src, u, want) {
    const c = readyPage()
    if (!c) return Promise.reject(coded('noCapture', cantStart()))
    const id = randomBytes(8).toString('base64url')
    return new Promise((resolve, reject) => {
      const done = (m) => {
        clearTimeout(tm)
        stills.delete(id)
        if (m?.lock?.locked) { setLocked(m.lock); return reject(lockedErr()) }
        const d = typeof m?.data === 'string' && m.data.length <= 2_600_000 ? STILL.exec(m.data) : null
        if (!d || !(m.w > 0) || !(m.h > 0)) return reject(coded('capture', m?.error === 'gone' ? `The Bridge AI app on ${thisName()} stopped sharing its screen.` : `Bridge AI couldn't take a picture of ${thisName()}'s screen${m?.error && m.error !== 'timeout' ? ` (${clean(String(m.error), 120)})` : ''}. Try again in a moment.`))
        resolve({ type: `image/${d[1]}`, data: d[2], w: Math.round(m.w), h: Math.round(m.h) })
      }
      const tm = setTimeout(() => done({ error: 'timeout' }), STILL_MS)
      stills.set(id, done)
      tell(c.ws, { t: 'still', id, source: { id: src.id, kind: 'screen', name: src.name, w: src.w, h: src.h }, region: u, max: want })
    })
  }

  // What an agent presses (screenuse.js), each step at the pixels of its latest still: through the
  // input helper as a viewer's input goes, one step at a time, never while someone here uses the
  // mouse or keyboard (what's held is let go of then), nor while the screen is locked. steps: { t:
  // 'move', x, y } | { t: 'click', x, y, b, n } | { t: 'drag', x, y, x2, y2, b } | { t: 'wheel', x, y,
  // dx, dy } | { t: 'key', code, down } | { t: 'text', s } | { t: 'wait', ms }, each with a gap after
  // it (ms). A mouse button is pressed only as a whole click or drag, which the helper does in one go
  // (down, moves, up), so no step ever leaves one down: a stop, someone here or the screen locking
  // comes between steps, never in one. { done: n } | { paused: ms, partial } | { ended, partial },
  // or throws why (with a code).
  const along = (x) => (x.t === 'drag' ? Array.from({ length: 11 }, (_, i) => ({ x: Math.round(x.x + ((x.x2 - x.x) * i) / 10), y: Math.round(x.y + ((x.y2 - x.y) * i) / 10) })) : x.x != null ? [{ x: x.x, y: x.y }] : [])
  async function agentInput(id, steps) {
    if (steps.some((x) => x.t === 'down' || x.t === 'up')) throw coded('bad', 'A mouse button is pressed only as a whole click or drag.')
    const s = liveAgent(id)
    if (s.lookOnly) throw coded('look', 'This session only looks (Guide mode): nothing is pressed for it.')
    if (agentLocked()) throw lockErr()
    if (noWatchWhy()) throw coded('noWatch', noWatchWhy())
    if (mono() < pausedUntil) return { paused: pausedUntil - mono(), partial: false }
    const l = s.last
    const pointed = steps.some((x) => x.x != null)
    if (pointed && (!l || mono() - l.at > SHOT_MS)) throw coded('noShot', l ? `Take a screenshot first: your latest is over ${Math.round(SHOT_MS / 60000)} minutes old, and x and y are pixels in your latest screenshot.` : 'Take a screenshot first: x and y are pixels in your latest screenshot (someone at the computer, or the screen locking, means a fresh one).')
    if (pointed && !s.source?.bounds) throw coded('noBounds', `Bridge AI can't tell where ${s.source?.name || 'that screen'} is on ${thisName()}'s desktop, so it can't press anything there.`)
    for (const x of steps) for (const q of along(x)) if (!(q.x >= 0 && q.y >= 0 && q.x < l.W && q.y < l.H)) throw coded('outside', `(${q.x}, ${q.y}) isn't in your latest screenshot, which is ${l.W} × ${l.H} pixels.`)
    // (No step of it under the app's own badge: a move, a click, a drag's way, or a wheel.)
    for (const x of steps) for (const q of along(x)) { const why = coveredWhy(s, q); if (why) throw coded('covered', why) }
    startSink()
    if (secureOn) return { paused: 1000, partial: false, secure: true }
    if (sinkError === 'accessibility') throw coded('accessibility', axWhy(false))
    // (Its watch not said yet, just started: a moment for it, and nothing pressed until it's known.)
    for (let i = 0; watching == null && i < 60; i++) await sleep(50)
    if (watching == null) throw coded('noWatch', `Bridge AI is still checking that it can see when someone at ${thisName()} uses its mouse or keyboard, so nothing was pressed yet. Wait a moment (the wait tool), then try again.`)
    if (noWatchWhy()) throw coded('noWatch', noWatchWhy())
    const unit = (x) => ({ x: l.ux + (x.x / l.W) * l.uw, y: l.uy + (x.y / l.H) * l.uh })
    let n = 0
    const t0 = mono()
    let typed = false
    // (The helper refused an agent's text or ⌘V where a password goes: nothing more.)
    const refused = () => refusedAt >= t0
    try {
      for (const x of steps) {
        if (!sessions.has(s.id) || !s.may) return { ended: true, partial: n > 0 }
        if (agentLocked()) { sink?.releaseAll(s.source.bounds); throw lockErr() }
        if (mono() < pausedUntil) return { paused: pausedUntil - mono(), partial: n > 0 }
        if (secureOn) { sink?.releaseAll(s.source.bounds); return { paused: 1000, partial: n > 0, secure: true } }
        if (refused()) { sink?.releaseAll(s.source.bounds); return { refused: 'secure', partial: n > 0 } }
        if (x.t === 'wait') { await sleep(Math.min(2000, x.ms || 0)); continue }
        const ev = x.t === 'click' || x.t === 'drag' ? whole(x, unit) : cleanInput(x.x != null ? { ...x, ...unit(x) } : x)
        if (!ev || !sink) continue
        if (ev.t === 'text' || ev.t === 'key') typed = true
        sink.send(ev, s.source.bounds, { agent: true })
        if (ev.t === 'drag') pointerAt(s, { x: ev.x2, y: ev.y2 })
        else if (ev.x != null) pointerAt(s, ev)
        agentAt = mono()
        n++
        await sleep(x.gap ?? 12)
      }
    } catch (e) { sink?.releaseAll(s.source.bounds); throw e } finally {
      s.pressed += n
      if (n && !s.controlled) { s.controlled = true; s.entry.controlled = true; toBadge() }
      s.entry.pressed = s.pressed
      if (n) { save(); onChange() }
    }
    // (The helper's answer to the last of it, a moment behind.)
    if (typed) await sleep(40)
    if (refused()) { sink?.releaseAll(s.source.bounds); return { refused: 'secure', partial: n > 0 } }
    return { done: n }
  }
  // A click or a drag, whole, as the helper takes it (in units of the screen): the button, how many
  // clicks, where to and from.
  function whole(x, unit) {
    const b = [0, 1, 2].includes(x.b) ? x.b : 0
    const a = unit(x)
    if (x.t === 'click') return { t: 'click', b, n: Math.min(3, Math.max(1, Math.round(Number(x.n) || 1))), ...a }
    const z = unit({ x: x.x2, y: x.y2 })
    return { t: 'drag', b, ...a, x2: z.x, y2: z.y }
  }
  // Where it stands: still on, paused for someone here (how much longer), the screen locked.
  const agentState = (id) => { const s = sessions.get(id); return { live: !!s && s.kind === 'agent' && !!s.may, paused: secureOn ? 1000 : Math.max(0, pausedUntil - mono()), secure: secureOn, locked: agentLocked(), noWatch: noWatchWhy() } }

  // A small grey picture of part of the screen (Screen Pilot's settle: screenexec.js look), side x side,
  // from the same stream as the agent's stills: region is a part of its latest still of that screen
  // ({ x, y, w, h } as fractions of it). { look: Buffer } (one byte a pixel), or throws why.
  async function agentLook(id, { region = null, side = 48 } = {}) {
    const s = liveAgent(id)
    if (agentLocked()) throw lockErr()
    await overlayReady()
    const l = s.last
    if (!l) throw coded('noShot', 'Take a screenshot first.')
    const n = Math.max(8, Math.min(64, Math.round(side) || 48))
    const r = region && region.w > 0 && region.h > 0 ? region : { x: 0, y: 0, w: 1, h: 1 }
    const u = { x: l.ux + r.x * l.uw, y: l.uy + r.y * l.uh, w: r.w * l.uw, h: r.h * l.uh }
    if (FAKE && !capture) return { look: Buffer.alloc(n * n, 128), side: n }
    const src = sourceList().find((x) => x.id === l.id)
    if (!src) throw coded('screen', 'That screen is gone.')
    const c = readyPage()
    if (!c) throw coded('noCapture', cantStart())
    const rid = randomBytes(8).toString('base64url')
    return new Promise((resolve, reject) => {
      const tm = setTimeout(() => { stills.delete(rid); reject(coded('capture', 'No picture came.')) }, STILL_MS)
      stills.set(rid, (m) => {
        clearTimeout(tm)
        stills.delete(rid)
        const b = typeof m?.look === 'string' && m.look.length <= 20000 ? Buffer.from(m.look, 'base64') : null
        if (!b || b.length !== n * n) return reject(coded('capture', m?.error ? clean(String(m.error), 120) : 'No picture came.'))
        resolve({ look: b, side: n })
      })
      tell(c.ws, { t: 'still', id: rid, source: { id: src.id, kind: 'screen', name: src.name, w: src.w, h: src.h }, region: u, look: n })
    })
  }

  // ---------- the companion ----------
  // What an agent using this screen shows the person at it, drawn by the desktop app over the screen
  // and left out of every picture taken of it (desktop/remote.js companion): its state and its words,
  // a tile where its own pointer is, the drawings it made for them (rect, circle, line, arrow,
  // label), and a countdown before a step they can cancel. The cards in every window and on your
  // phone say the state, the words and the countdown too (shown). Everything is in the desktop's
  // points, mapped from the grid of the agent's latest still of that screen.
  let badgeAt = null // the badge's place (points), as the app says: never a place an agent may click
  const deskPoint = (s, ux, uy) => {
    const b = s.source?.bounds
    return b ? { x: Math.round(b.x + ux * Math.max(1, b.width - 1)), y: Math.round(b.y + uy * Math.max(1, b.height - 1)) } : null
  }
  const gridPoint = (s, gx, gy) => (s.last ? deskPoint(s, s.last.ux + (gx / 1000) * s.last.uw, s.last.uy + (gy / 1000) * s.last.uh) : null)
  const companionList = () => agents().filter((s) => s.may).map((s) => ({ id: s.id, name: s.agent.name, state: secureOn ? 'paused' : s.companion?.state || 'working', ...(secureOn ? { paused: 'secure' } : {}), caption: s.companion?.caption || null, note: s.companion?.note || null, at: s.companion?.at || null, display: s.source?.bounds || null, ink: s.companion?.ink || [], countdown: s.countdown ? { id: s.countdown.id, text: s.countdown.text, words: s.countdown.words || null, from: s.countdown.from, until: s.countdown.until, at: s.countdown.at, needs: s.countdown.needs || null } : null }))
  let companionAt = 0
  let companionTimer = null
  // (At most 25 a second: the pointer moves often.)
  function toCompanion() {
    const wait = 40 - (Date.now() - companionAt)
    if (wait > 0) { if (!companionTimer) { companionTimer = setTimeout(() => { companionTimer = null; toCompanion() }, wait); companionTimer.unref?.() } return }
    companionAt = Date.now()
    toDesktop({ t: 'companion', list: companionList() })
  }
  function pointerAt(s, ev) {
    const p = deskPoint(s, ev.x, ev.y)
    if (!p) return
    s.companion = { ...(s.companion || {}), at: p }
    toCompanion()
  }
  // patch: { state, caption, note, ink: { add } | { clear: id | null } }. state: connecting, working,
  // listening, paused, confirm, done, stopped. caption: the agent's own words (shown quoted); note:
  // Bridge AI's, such as why a step wasn't done (an app set to Never, a password field).
  const STATES = new Set(['connecting', 'working', 'listening', 'paused', 'confirm', 'done', 'stopped'])
  function agentCompanion(id, patch = {}) {
    const s = sessions.get(id)
    if (!s || s.kind !== 'agent' || !s.may) return false
    const c = { ink: [], ...(s.companion || {}) }
    if (STATES.has(patch.state)) c.state = patch.state
    if (patch.caption !== undefined) c.caption = patch.caption == null ? null : clean(String(patch.caption), 300)
    if (patch.note !== undefined) c.note = patch.note == null ? null : clean(String(patch.note), 240)
    const add = patch.ink?.add
    if (add && Array.isArray(add.pts) && s.last) {
      const pts = add.pts.slice(0, 2).map(([gx, gy]) => gridPoint(s, Math.max(0, Math.min(1000, Number(gx) || 0)), Math.max(0, Math.min(1000, Number(gy) || 0)))).filter(Boolean)
      const r = add.r ? Math.round((Math.max(1, Math.min(1000, Number(add.r))) / 1000) * (s.source?.bounds?.width || 1000) * s.last.uw) : null
      const one = { shape: ['rect', 'circle', 'line', 'arrow', 'label'].includes(add.shape) ? add.shape : 'label', pts, ...(r ? { r } : {}), color: /^(?:[a-z]{3,6}|#[0-9a-f]{3,8})$/i.test(add.color || '') ? add.color : 'red', ...(add.id ? { id: clean(String(add.id), 40) } : {}), ...(add.text ? { text: clean(String(add.text), 120) } : {}) }
      if (pts.length) c.ink = [...c.ink.filter((x) => !one.id || x.id !== one.id), one].slice(-24)
    }
    if (patch.ink && 'clear' in patch.ink) c.ink = patch.ink.clear ? c.ink.filter((x) => x.id !== patch.ink.clear) : []
    s.companion = c
    toCompanion()
    if (patch.state !== undefined || patch.caption !== undefined || patch.note !== undefined) { toBadge(); onChange() }
    return true
  }
  // A countdown before a step (confirm, or a high-risk one of an agent's): the person has ms to cancel
  // it (the badge's Cancel, a card's in any window or on your phone, Stop). True if it went by.
  // Nobody at the computer lately (their own mouse or keyboard), or its screen locked: then a high-risk
  // step waits for an Approve (needs: 'approve') from the computer or a phone, at most APPROVE_MS,
  // instead of counting down (fail closed). words: the agent's own, shown quoted beside ours.
  const nobodyHere = () => mono() - localAt > NOBODY_MS || screenLocked()
  function agentCountdown(id, { ms = 3000, text = '', words = null, gx = 500, gy = 500, px = null } = {}) {
    const s = sessions.get(id)
    if (!s || s.kind !== 'agent' || !s.may) return Promise.resolve(false)
    if (s.countdown) { const old = s.countdown; s.countdown = null; old.done(false) }
    return new Promise((resolve) => {
      const cid = randomBytes(6).toString('base64url')
      const ask = nobodyHere()
      const wait = ask ? APPROVE_MS : Math.max(3000, Math.min(10000, Number(ms) || 3000))
      const at = px && s.last ? deskPoint(s, s.last.ux + (px.x / Math.max(1, s.last.W)) * s.last.uw, s.last.uy + (px.y / Math.max(1, s.last.H)) * s.last.uh) : gridPoint(s, gx, gy)
      const c = { id: cid, text: clean(String(text || 'The next step'), 160), ...(words ? { words: clean(String(words), 160) } : {}), ...(ask ? { needs: 'approve' } : {}), from: Date.now(), until: Date.now() + wait, at }
      c.done = (go) => { clearTimeout(c.timer); if (s.countdown === c) s.countdown = null; toCompanion(); toBadge(); onChange(); resolve(go) }
      // (An Approve not given in time is a no.)
      c.timer = setTimeout(() => c.done(!ask), wait)
      s.countdown = c
      toCompanion()
      toBadge()
      onChange()
    })
  }
  // Cancel, from the badge, a card or the phone: the countdown's step doesn't happen.
  function cancelCountdown(cid, by = '') {
    for (const s of agents()) {
      if (s.countdown && same(s.countdown.id, String(cid || ''))) { note(s, `${clean(by, 60) || 'Someone'} cancelled a step before it ran`); s.countdown.done(false); return true }
    }
    return false
  }
  // Approve, where a step waits for one (nobody at the computer): from this computer, someone at it
  // (widen: their own mouse or keyboard, not the agent's); or a device that's a person's: the one that
  // gave the agent the screen (still let in as it was then), or one with a session of its own that
  // controls this screen now (hand). Else refused.
  function approveCountdown(cid, by = '', o = {}) {
    const s = agents().find((x) => x.countdown?.needs === 'approve' && same(x.countdown.id, String(cid || '')))
    return s ? approveOf(s, by, o) : false
  }
  // (By the agent's session: Screen Pilot's own Approve, which checked who asks itself.)
  function approveAgentCountdown(id, by = '') {
    const s = sessions.get(id)
    if (s?.kind !== 'agent' || s.countdown?.needs !== 'approve') return false
    note(s, `${clean(by, 60) || 'Someone'} approved a step`)
    s.countdown.done('approved')
    return true
  }
  function approveOf(s, by, { who = null, here = false, hand = null } = {}) {
    // (Where only the pointer is seen, X11, someone's own keyboard can't be told from an agent's:
    // the window's Approve stays refused, and says so.)
    if (here && watching === 'pointer') throw Object.assign(new Error(`On ${thisName()} Bridge AI can't tell your own mouse and keyboard from an agent's (Linux with X11), so Approve isn't taken from its window. Approve it on your phone instead.`), { status: 403, code: 'pointer' })
    if (here) widen()
    else if (who?.dev?.kind === 'computer' || who?.forId) {
      // (Through another of your computers: only with a session of its own that controls this screen.)
      if (!agentMay(who, { hand })) throw Object.assign(new Error(`Through another computer, a step is approved only with ${thisName()}'s screen open in Remote Screen there.`), { status: 403, code: 'password' })
    } else {
      const mine = !!who?.dev && !!s.key && asking(who).key === s.key && !agentStillMay(s.from)
      if (!mine && !agentMay(who, { hand })) throw Object.assign(new Error(`Only someone at ${thisName()}, the device that gave this agent the screen, or one controlling it in Remote Screen approves this.`), { status: 403, code: 'password' })
    }
    note(s, `${clean(by, 60) || 'Someone'} approved a step`)
    s.countdown.done('approved')
    return true
  }
  // The same, by the agent's session (Screen Pilot's Cancel).
  function cancelAgentCountdown(id, by = '') {
    const s = sessions.get(id)
    if (s?.kind !== 'agent' || !s.countdown) return false
    note(s, `${clean(by, 60) || 'Someone'} cancelled a step before it ran`)
    s.countdown.done(false)
    return true
  }
  // Where the app has its badge (with Stop): a point of the agent's latest still that lands there
  // isn't one it may click (it isn't in its screenshot). Why, or null.
  function coveredWhy(s, at) {
    if (!s?.last || !badgeAt || !at) return null
    const p = deskPoint(s, s.last.ux + (at.x / Math.max(1, s.last.W)) * s.last.uw, s.last.uy + (at.y / Math.max(1, s.last.H)) * s.last.uh)
    const b = badgeAt
    return p && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height ? `That point is under Bridge AI's own bar with Stop (at the top of the screen, not in your screenshot). Scroll, or move the window, instead.` : null
  }
  const agentCovered = (id, at) => coveredWhy(sessions.get(id), at)
  // The focused control (Accessibility, through the input helper): what it is, what it holds and its
  // cursor, the app in front. For typing's checks (screenexec.js).
  async function agentFocus(id) {
    const s = sessions.get(id)
    if (!s || s.kind !== 'agent' || !s.may) return null
    startSink()
    return sink?.focus ? sink.focus().catch(() => null) : null
  }
  // The app's word on its companion and badge being left out of the screen's pictures.
  // (Said on every report of the app's, and as it starts or connects: overlay?.)
  const setOverlayHidden = (ok) => { const was = overlayHidden; overlayHidden = ok === true ? true : ok === false ? false : null; if (was !== overlayHidden) { if (was !== null || overlayHidden === false) note(null, overlayHidden ? 'The companion is left out of the screen\'s pictures again' : 'The companion couldn\'t be left out of the screen\'s pictures: agents are shown none'); onChange() } return true }
  // The control at a point of the agent's latest still (Accessibility, through the input helper): its
  // title and role, or null. It names a step and can raise its risk (screenexec.js).
  // (With what holds it, a few levels out, each with its frame in the still's pixels: what Computer Use
  // checks a control by number against, just before it's pressed.)
  async function agentAxAt(id, at) {
    const s = sessions.get(id)
    if (!s || s.kind !== 'agent' || !s.may || !s.last || !at) return null
    const p = deskPoint(s, s.last.ux + (at.x / Math.max(1, s.last.W)) * s.last.uw, s.last.uy + (at.y / Math.max(1, s.last.H)) * s.last.uh)
    startSink()
    const r = p && sink?.ax ? await sink.ax(p).catch(() => null) : null
    if (!r) return null
    const { chain, frame, ...rest } = r
    const f = stillFrame(s, frame)
    return { ...rest, ...(f ? { frame: f } : {}), ...(Array.isArray(chain) ? { chain: chain.slice(0, 6).map((c) => ({ role: clean(String(c?.role || ''), 40), name: clean(String(c?.name || ''), 120), frame: stillFrame(s, c?.frame) })) } : {}) }
  }
  // A frame of the desktop's points as the agent's latest still's pixels (deskPoint the other way).
  function stillFrame(s, f) {
    const b = s?.source?.bounds
    const l = s?.last
    if (!f || !b || !l || ![f.x, f.y, f.width, f.height].every(Number.isFinite)) return null
    const px = (X, Y) => ({ x: (((X - b.x) / Math.max(1, b.width - 1) - l.ux) / l.uw) * l.W, y: (((Y - b.y) / Math.max(1, b.height - 1) - l.uy) / l.uh) * l.H })
    const a = px(f.x, f.y)
    const z = px(f.x + f.width, f.y + f.height)
    return { x: Math.round(a.x), y: Math.round(a.y), width: Math.round(z.x - a.x), height: Math.round(z.y - a.y) }
  }
  // The front window's controls (Accessibility, through the input helper; a Mac's), for Computer Use
  // to act on by number: { app, appName, window: { title, frame }, elements: [{ role, name, value,
  // focused, enabled, checked, selected, identifier, toolbar, frame }], timeout }, frames in the
  // latest still's pixels, only those on it. Never a password field's value (the helper doesn't read
  // one), never while the screen is or may be locked, and never Bridge AI's own windows (its Approve,
  // its Stop): with Bridge AI in front, none are listed. Null where there's no list.
  async function agentElements(id) {
    const s = sessions.get(id)
    if (!s || s.kind !== 'agent' || !s.may || !s.last) return null
    if (agentLocked()) return null
    startSink()
    const r = sink?.elements ? await sink.elements().catch(() => null) : null
    if (!r || typeof r !== 'object') return null
    const app = clean(String(r.app || ''), 120)
    if (/^dev\.bridge-ai\.app(?:\.|$)/.test(app)) return { app, appName: 'Bridge AI', own: true, elements: [] }
    const out = []
    for (const e of Array.isArray(r.elements) ? r.elements.slice(0, 200) : []) {
      const f = stillFrame(s, e?.frame)
      if (!f || f.width < 2 || f.height < 2 || f.x + f.width <= 0 || f.y + f.height <= 0 || f.x >= s.last.W || f.y >= s.last.H) continue
      // (A password field, by its role or its subrole: its value never kept.)
      const role = e.subrole === 'AXSecureTextField' ? 'AXSecureTextField' : clean(String(e.role || ''), 40)
      out.push({ role, name: clean(String(e.name || ''), 120), ...(typeof e.value === 'string' && role !== 'AXSecureTextField' ? { value: clean(e.value, 200) } : {}), ...(e.focused === true ? { focused: true } : {}), ...(e.enabled === false ? { enabled: false } : {}), ...(typeof e.checked === 'boolean' ? { checked: e.checked } : {}), ...(e.selected === true ? { selected: true } : {}), ...(e.identifier ? { identifier: clean(String(e.identifier), 120) } : {}), ...(e.toolbar === true ? { toolbar: true } : {}), frame: f })
    }
    const wf = stillFrame(s, r.window?.frame)
    return { app, appName: clean(String(r.appName || ''), 80), window: wf ? { title: clean(String(r.window?.title || ''), 120), frame: wf } : null, elements: out, ...(r.timeout === true ? { timeout: true } : {}) }
  }
  // What each key types in the keyboard layout in use here (the input helper's, a Mac's), by its
  // KeyboardEvent code: { KeyQ: ['a', 'A'], … }, or null (then a US layout's is taken). For an agent's
  // key that types a character, checked as typing (screenexec.js).
  async function agentKeyChars(id) {
    const s = sessions.get(id)
    if (!s || s.kind !== 'agent' || !s.may) return null
    startSink()
    const t = sink?.chars ? await sink.chars().catch(() => null) : null
    if (!t || typeof t !== 'object') return null
    const out = {}
    for (const [code, k] of Object.entries(KEYS)) {
      const v = t[String(k[0])]
      if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'string' && x.length <= 2)) out[code] = v
    }
    return out
  }
  // A device's own key, and whether it has a session of its own here that may control this screen
  // now (hand: that session's proof), past the guardrails as they are (Screen Pilot: a session another
  // device started is that device's, or one's that controls this screen).
  const deviceKey = (who) => (who?.dev ? asking(who).key : null)
  const agentMay = (who, { hand = null } = {}) => !!who?.dev && !!ownControl(asking(who), hand)
  // The app's Stop key, as the app said: registered, or held by another app.
  const setStopKey = (ok) => { stopKeyOk = ok === true ? true : ok === false ? false : null; onChange(); return true }
  const setBadgeAt = (r) => { badgeAt = r && [r.x, r.y, r.width, r.height].every(Number.isFinite) && r.width > 0 && r.height > 0 ? { x: r.x, y: r.y, width: Math.min(2000, r.width), height: Math.min(400, r.height) } : null; return true }
  // Esc twice here, or the app's Stop key: every agent's use of this screen ends now.
  function stopAgents(by = thisName()) {
    const list = agents()
    for (const s of list) { s.stoppedBy = clean(by, 80); end(s, 'stopped') }
    return list.length
  }

  // The tests' stand-in's still, with no capture page: a picture of the screen's own colour with a
  // box at its middle, drawn as that part of it would be (a PNG, as the capture page's might be).
  function fakeStill(src, u, want) {
    const hue = (Math.round((src.w || 1280) / 7) % 360) / 360
    const bg = hsl(hue, 0.55, 0.42)
    const png = fakePng(want.w, want.h, (px, py) => {
      const x = u.x + (px / want.w) * u.w
      const y = u.y + (py / want.h) * u.h
      const edge = 0.004
      const onBox = x >= 0.25 && x <= 0.75 && y >= 0.25 && y <= 0.75 && (x < 0.25 + edge || x > 0.75 - edge || y < 0.25 + edge || y > 0.75 - edge)
      return onBox ? [255, 255, 255] : bg
    })
    return { type: 'image/png', data: png.toString('base64'), w: want.w, h: want.h }
  }

  // ---------- test stand-in: pictures made here ----------
  function fakeFrames(s) {
    const tick = () => {
      if (!sessions.has(s.id)) return
      const n = s.frames + 1
      const [w, h] = s.kind === 'page' ? [s.page.w, s.page.h] : [s.source.w || 1280, s.source.h || 800]
      const label = s.kind === 'page' ? `Preview of port ${s.source.port}` : `${s.source.name}`
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="100%" height="100%" fill="hsl(${(n * 37) % 360},55%,42%)"/><rect x="${w / 4}" y="${h / 4}" width="${w / 2}" height="${h / 2}" fill="none" stroke="#fff" stroke-width="${Math.max(2, Math.round(w / 400))}"/><text x="50%" y="50%" font-family="sans-serif" font-size="${Math.round(Math.min(w, h) / 12)}" fill="#fff" text-anchor="middle">${label.replace(/[<&>]/g, '')} · ${n}</text></svg>`
      frameIn(s, Buffer.from(packFrame('image/svg+xml', w, h, Buffer.from(svg))))
      s.fakeTimer = setTimeout(tick, 1000 / rate(s))
    }
    tell(s.viewer, { t: 'size', w: s.kind === 'page' ? s.page.w : s.source.w, h: s.kind === 'page' ? s.page.h : s.source.h })
    tick()
  }

  // ---------- WebSockets ----------
  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 })
  const VIEW = /^(?:\/m\/[A-Za-z0-9_-]{1,20})?\/api\/remote\/(view|capture)(?:\?|$)/
  const isPath = (u) => VIEW.test(String(u || ''))
  // capture: only this computer's own page (the desktop app's capture window), never a device's nor
  // one through Tailscale, and only with a token the app was given for it (need-capture), once.
  function upgrade(req, socket, head) {
    const kind = VIEW.exec(req.url)?.[1]
    if (kind === 'capture') {
      let token = null
      try { token = new URL(req.url, 'http://x').searchParams.get('token') } catch { /* none */ }
      let matched = null
      if (token) {
        for (const [k, at] of tokens) {
          if (same(k, token) && Date.now() - at <= TOKEN_MS) matched = k
        }
      }
      const good = !!matched || (!!TEST_TOKEN && !!token && same(TEST_TOKEN, token))
      if (!here(req) || !good) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return socket.destroy() }
      if (matched) tokens.delete(matched)
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => {})
      if (kind === 'capture') onCapture(ws)
      else view(ws, req).catch((e) => { tell(ws, { t: 'error', why: e.message }); try { ws.close(1011) } catch { /* closed */ } })
    })
  }

  // ---------- the desktop app's feed ----------
  let quitSaid = 0 // when the app here last said you quit it (appQuit), until its feed goes
  // Who's viewing, said each time it connects, nobody too: an app that heard of a session that ended
  // while its feed was down lets the display sleep again, and takes its badge down. Opened here again
  // (not by a device): Open Bridge AI may be offered once more.
  function onDesktop(fn) {
    desktops.add(fn)
    app.came = Date.now()
    takeQuitMark()
    fn({ t: 'control', on: controlOn() })
    fn({ t: 'sessions', list: badgeList(), asks: [...asks.values()].map(shownAsk) })
    fn({ t: 'companion', list: companionList() })
    // Whether this computer's screen is locked (it says again each time that changes), and whether
    // its companion and badge are left out of the screen's pictures (overlay-hidden).
    fn({ t: 'lock?' })
    fn({ t: 'overlay?' })
    // A start waiting on the app (it just started, or reopened): its capture page, asked for now.
    if (starting) fn(needs())
    quitSaid = 0
    if (conf.quit && Date.now() - app.opened > REOPEN_MS) { conf.quit = null; save() }
    poke()
    onChange()
    // (Its capture page goes with it: not used meanwhile, the app's next one is waited for. Gone
    // just after it said you quit it: kept, so Open Bridge AI isn't offered until it's opened here.)
    return () => {
      desktops.delete(fn)
      leaving.delete(fn)
      app.gone = Date.now()
      if (capture && !desktopOpen()) capture.old = true
      // (No app to say whether the screen is locked: not known, so nothing waits on it. Nor whether
      // what it shows over the screen is left out of its pictures: the next one says again.)
      if (!desktopOpen()) { setLocked({ locked: null }); overlayHidden = null }
      // (Nor to show an agent is using this screen, with Stop: its use ends.)
      if (!desktopOpen()) for (const s of agents()) end(s, 'app', `The Bridge AI app on ${thisName()} closed.`)
      if (!desktopOpen() && app.gone - quitSaid < 15000) { quitSaid = 0; conf.quit = new Date().toISOString(); save() }
      poke()
      onChange()
    }
  }
  // The desktop app here, quitting because you quit it (desktop/main.js: not to reopen or update).
  function appQuit() { quitSaid = Date.now(); return { ok: true } }
  // ...or, when it couldn't say so (this server down then: Quit and Stop Agents, say), the mark it left
  // in the data folder, taken as this server starts (and as the app connects, which is it opened again).
  function takeQuitMark() {
    let at = null
    try { at = JSON.parse(fs.readFileSync(QUIT_MARK, 'utf8'))?.at } catch { return }
    try { fs.rmSync(QUIT_MARK, { force: true }) } catch { /* taken next time */ }
    if (!desktopOpen() && typeof at === 'string') { conf.quit = new Date(Date.parse(at) || Date.now()).toISOString(); save() }
  }
  takeQuitMark()

  // Trial turned off: every session ends, and every ask is a no. Turned on: what a New device has
  // open here ends, as when it's unticked (it waits to be let in from now); one you kept out was
  // let in to nothing meanwhile either.
  function trialChanged() {
    if (trialOn()) { sync(); for (const id of [...conf.fresh, ...conf.blocked]) if (devices().some((d) => d.id === id)) onBlocked(id); return }
    // (An agent given this screen from its own window here carries on: that never needed it.)
    for (const s of [...sessions.values()]) if (!(s.kind === 'agent' && s.here)) end(s, 'off', 'Remote Screen and Preview was turned off on this computer.')
    for (const s of [...opening]) endWaiting(s, 'off', 'Remote Screen and Preview was turned off on this computer.')
    for (const a of [...asks.values()]) a.done('deny')
    poke() // (a device waiting for this screen to be unlocked is told too)
  }

  // Whether a device of this computer's may go on through it to another of your computers (machines.js):
  // allowed here and not locked out here. null, or why not.
  function mayPass(id) {
    if (!allows(id)) return { code: 'device', why: notAllowed({ by: { name: deviceOf(id)?.name || 'this device' } }) }
    const lock = lockedFor({ key: id, by: { id } })
    return lock ? { code: 'locked', why: lockedWhy(lock.until), until: new Date(lock.until).toISOString() } : null
  }

  // Whether a device may have Bridge AI here updated (Update Bridge AI, offered to one that can't see
  // this screen: ScreenView): not one locked out, nor one that typed a wrong password since it last
  // typed the right one, while that still counts. null, or why not. forId: the device it's for,
  // through another of your computers.
  function mayUpdate(id, forId = null) {
    const s = { key: forId ? `${id}/${forId}` : id, by: { id } }
    const lock = lockedFor(s)
    if (lock) return lockedWhy(lock.until)
    if (lockKeys(s).filter((k) => !allVia(k)).map((k) => conf.locks[k]).some((l) => l?.fails > 0 && Date.now() - (l.at || 0) < LOCK_MS)) return `Type ${thisName()}'s Remote Access Password first: a wrong one was typed from this device.`
    return null
  }
  // The names of the devices seen through your other computers, for what a crash report takes out.
  const throughNames = () => Object.values(conf.through).map((v) => clean(v.name)).filter(Boolean)

  // ---------- a phone of another of your computers', pairing here (relay.js handCode) ----------
  // Kept out here by you (unticked), whatever Remote Screen and Preview is.
  const keptOut = (id) => !!id && conf.blocked.includes(id)
  // A device through another of your computers (hop: that computer, paired here; forId: that device's
  // id there) let in here now, that computer too, as letin.js would find it, with nothing recorded.
  const letsThrough = (hop, forId) => admits(hop) && !throughOut(`${hop}/${forId}`)

  // Another computer's screen that didn't show on this one, or on one of its devices (ScreenView.jsx
  // says what it showed instead): a line in this log too, so it says next time. 20 a minute at most.
  let saidAt = []
  function didntShow({ name, code, cause, why, version: theirs } = {}, on = null) {
    const now = Date.now()
    saidAt = saidAt.filter((x) => now - x < 60000)
    if (saidAt.length >= 20) return { ok: false }
    saidAt.push(now)
    log(`${new Date(now).toISOString()} Remote Screen: ${clean(name) || 'Another computer'}'s screen didn't show ${on ? `on ${clean(on)}` : 'here'} (${clean(code, 40) || 'error'}${cause ? `, ${clean(cause, 20)}` : ''}${theirs ? `; it has Bridge AI ${clean(theirs, 40)}` : ''}): ${clean(why, 300) || 'it said no more'}`)
    return { ok: true }
  }

  return { tellDesktop: (ev) => toDesktop(ev), agentLook, agentCompanion, agentCountdown, cancelCountdown, approveCountdown, approveAgentCountdown, cancelAgentCountdown, agentCovered, agentAxAt, agentElements, agentFocus, agentKeyChars, setOverlayHidden, deviceKey, agentMay, setStopKey, stopKey: () => stopKeyOk, secure: () => secureOn, setBadgeAt, stopAgents, status, setControl, setPassword, clearPassword, setAskFirst, setDevice, deviceRemoved, setNotify, unlock, answer, setLocked, allows, admits, shutFor, outVia, viaList, turnedAway, waiting, mayPass, mayPreview, stop, stopAll, endFrom, live, seen, upgrade, isPath, onDesktop, pageFrame, trialChanged, desktopOpen, didntShow, appQuit, mayUpdate, throughNames, keptOut, letsThrough, lockedThrough, lockedOut, desktopSince: () => app.came, active: () => sessions.size,
    // An agent on this screen (@screen: screenuse.js).
    agentNeeds, agentSetup, agentAsks, agentReady, agentTicket, agentStillMay, agentBegin, agentEnd, agentRuns, agentStill, agentInput, agentState, heldForAgent, widen, agentWindows, agentOpenApp, testOpened: () => [...testOpened] }
}

// The test stand-in's screens: its main one, one beside it, a 5K one at twice its points (as a
// Retina display is), one turned on its side to the left, one below, and a window.
// One of a computer's screens by what an agent named (screen: its number, its id, its whole name, else
// the first whose name has it), else the one it last saw, else the main one: the one picker for a
// picture and for what's checked on it (agentStill, agentWindows). Undefined when none is so named.
export function pickScreen(list, screen, current = null) {
  const named = screen == null ? '' : String(screen).trim().toLowerCase()
  if (!named) return list.find((x) => x.id === current) || list.find((x) => x.primary) || list[0]
  const n = /^\d+$/.test(named) ? Number(named) : null
  return n ? list[n - 1] : list.find((x) => String(x.id).toLowerCase() === named) || list.find((x) => x.name.toLowerCase() === named) || list.find((x) => x.name.toLowerCase().includes(named))
}

const FAKE_SOURCES = [
  { id: 'fake-1', name: 'Test screen', kind: 'screen', w: 1280, h: 800, primary: true, scale: 1, bounds: { x: 0, y: 0, width: 1280, height: 800 } },
  { id: 'fake-2', name: 'Second screen', kind: 'screen', w: 1024, h: 768, scale: 1, bounds: { x: 1280, y: 0, width: 1024, height: 768 } },
  { id: 'fake-5k', name: 'Studio Display', kind: 'screen', w: 5120, h: 2880, scale: 2, bounds: { x: 2304, y: 0, width: 2560, height: 1440 } },
  { id: 'fake-portrait', name: 'Portrait screen', kind: 'screen', w: 1080, h: 1920, scale: 1, bounds: { x: -1080, y: -400, width: 1080, height: 1920 } },
  { id: 'fake-air', name: 'MacBook Air', kind: 'screen', w: 1440, h: 900, scale: 1, bounds: { x: 0, y: 800, width: 1440, height: 900 } },
  { id: 'fake-w1', name: 'Test window', kind: 'window', w: 800, h: 600 },
]

// ---------- a picture, for the tests' stand-in ----------
// A PNG w x h, each pixel's colour from at(x, y) ([r, g, b]), with nothing from outside: the rows,
// deflated, between the chunks every PNG has.
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c } return t })()
const crc32 = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0 }
function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'latin1')
  const tail = Buffer.alloc(4)
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0)
  return Buffer.concat([head, data, tail])
}
export function fakePng(w, h, at) {
  const rows = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    const o = y * (w * 3 + 1)
    for (let x = 0; x < w; x++) { const [r, g, b] = at(x, y); rows[o + 1 + x * 3] = r; rows[o + 2 + x * 3] = g; rows[o + 3 + x * 3] = b }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bits a channel
  ihdr[9] = 2 // red, green and blue
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}
const hsl = (h, s, l) => {
  const f = (n) => { const k = (n + h * 12) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))) }
  return [f(0), f(8), f(4)]
}

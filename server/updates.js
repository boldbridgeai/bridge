// "A new version is available": checks GitHub for the latest release now and then, and updates
// the desktop app on request by running the same one-line installer people install with.
// Running from source, it says how to update instead (git pull), since that's your clone; the desktop
// app around it (its window showing this server) is installed apart, and can be behind: that one
// still updates here, on a Mac or Windows (install({ app: true })).
// A release that needs a newer macOS than this Mac has isn't offered (the app's own update neither):
// Bridge AI says once that it stays on this version, and why.
// The desktop app on a Mac or Windows also updates by itself while you're away (autoView, below).
// Three channels, picked in Settings › About & Updates on the computer itself (POST
// /api/updates/channel), with no code: Stable, the default, GitHub's latest release (never a
// pre-release), offered a few computers at a time when its notes say so (a staged rollout,
// shared/rollout.js); Early Access, the newest release there is, betas too; and Nightly, the newest
// of everything, nightly builds of main too (scripts/nightly.js). None goes to an older version:
// leaving Early Access or Nightly on a pre-release stays on it until a regular release passes it.
import { spawn, execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, IN_APP, IS_WIN, IS_MAC, cacheFile, ensureDir, cleanAppEnv } from './paths.js'
import { machine, atLeast } from './machine.js'
import { serverWhy, quietWhy, releaseWhy, RETRY_HOURS, INSTALL_MINUTES } from '../shared/autoupdate.js'
import { newer, compare, isPre, isNightly, RELEASE_VERSION } from '../shared/version.js'
import { rolloutOf, inRollout, shown } from '../shared/rollout.js'
import { readCode } from './earlyaccess.js'
import * as failures from './failures.js'
import { rawIn } from '../shared/failures.js'

const REPO = 'boldbridgeai/bridge'
// BRIDGE_RELEASES_API (tests): where the latest release is asked for. Early Access and Nightly ask
// for the list of releases beside it (…/releases, GitHub's newest first).
const LATEST = process.env.BRIDGE_RELEASES_API || `https://api.github.com/repos/${REPO}/releases/latest`
const LIST = `${LATEST.replace(/\/latest$/, '')}?per_page=30`
const EVERY = 6 * 60 * 60 * 1000
// Nightly asks every half hour: a build of main can come after any change, not once a night only.
const NIGHTLY_EVERY = 30 * 60 * 1000
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const current = PKG.version
// This build: when it was made and from which commit (desktop/stage.js stamps both in the app; a
// clone has neither), for About & Updates.
const built = { at: PKG.bridgeBuild || null, commit: /^[0-9a-f]{40}$/.test(PKG.bridgeCommit || '') ? PKG.bridgeCommit : null }

// The oldest macOS a release's Mac app opens on, in its notes as a line GitHub doesn't show
// (scripts/release.js writes it there from desktop/package.json): <!-- macOS 14.0 or later -->.
// A release without one opens wherever this version does.
const MIN_MAC = /^<!-- macOS ([\d.]+) or later -->\s*$/m
// The notes' last line asks for a GitHub star (scripts/release.js); that's for GitHub's page, not
// for the app's own update notes.
const STAR = /^If Bridge AI is useful to you, a star on GitHub helps other people find it\.\s*$/m
export const minMacOf = (notes) => String(notes || '').match(MIN_MAC)?.[1] || null

let last = { at: 0, latest: null, url: null, notes: null, minMac: null, error: null, channel: null }
const ask = async (url) => {
  const r = await fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'bridge-ai' }, signal: AbortSignal.timeout(8000) })
  if (!r.ok) throw Object.assign(new Error(`GitHub answered ${r.status}`), { status: r.status })
  return r.json().catch(() => { throw new Error('GitHub\'s answer couldn\'t be read: a network that wants you to sign in first may have answered instead') })
}
// Why GitHub couldn't be asked, in words (About & Updates shows it in "Couldn't check for updates
// (…)"): never fetch's own "fetch failed", which is all it says for no network, a dropped connection
// or a proxy that wants a sign-in (407), nor GitHub's status. What it was is the log's (failures.js).
const checkWhy = (e) => (e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'GitHub didn\'t answer in time'
  : e?.status === 403 || e?.status === 429 ? 'GitHub is limiting how often it\'s asked; it checks again later'
    : e?.status && e.status !== 407 ? 'GitHub didn\'t answer as it should; try again later'
      : e?.status === 407 || /fetch failed|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|UND_ERR/.test(`${e?.message} ${e?.cause?.code || ''}`) ? 'GitHub can\'t be reached from here: no internet, or a network that wants you to sign in first'
        : e?.message && !rawIn(e.message) ? e.message : 'something went wrong asking GitHub; try again')
const versionOf = (j) => String(j?.tag_name || '').replace(/^v/, '')
// What the update check keeps of a release. The notes shown leave out the lines GitHub hides.
const releaseOf = (j) => {
  const body = String(j?.body || '')
  return { latest: versionOf(j) || null, url: j?.html_url || null, notes: j ? shown(body).replace(STAR, '').trim().slice(0, 4000) : null, minMac: minMacOf(body), publishedAt: j?.published_at || null, prerelease: !!j?.prerelease, rollout: rolloutOf(body) }
}
// The newest release of GitHub's list that's offered: not a draft, a version Bridge AI is released
// as, not paused (rollout 0), a pre-release only for Early Access (early) or Nightly, and a nightly
// build only for Nightly (nightly).
export function newestOf(releases, { early = false, nightly = false } = {}) {
  const ok = (v) => RELEASE_VERSION.test(v) || (nightly && isNightly(v))
  return (Array.isArray(releases) ? releases : [])
    .filter((j) => j && !j.draft && ok(versionOf(j)) && (early || nightly || (!j.prerelease && !isPre(versionOf(j)))) && rolloutOf(j.body) !== 0)
    .sort((a, b) => compare(versionOf(b), versionOf(a)))[0] || null
}

// What GitHub says. Stable asks for the latest release, as every version has; Early Access and
// Nightly, the list of releases, for the newest each takes (newestOf).
async function check(force = false) {
  const { channel } = channelNow()
  if (!force && last.channel === channel && Date.now() - last.at < (channel === 'nightly' ? NIGHTLY_EVERY : EVERY)) return last
  try {
    if (channel === 'stable') last = { at: Date.now(), ...releaseOf(await ask(LATEST)), channel, error: null }
    else {
      const all = await ask(LIST)
      if (!Array.isArray(all)) throw new Error('GitHub sent no list of releases')
      last = { at: Date.now(), ...releaseOf(newestOf(all, { [channel]: true })), channel, error: null }
    }
  } catch (e) {
    last = { ...last, at: Date.now(), channel, error: checkWhy(e) }
    // (Counted when someone asked: a check by itself while offline is no failure anyone saw.)
    if (force) failures.failed('fail.update.check', e)
  }
  return last
}

// Early Access and Nightly: where this copy installs its updates itself (the desktop app) or shows
// the one command that does (Linux's). From a clone it's git pull, and the Docker image is pulled by
// its tag: neither takes a pre-release, so neither is offered them.
export const canPick = () => ['app', 'app-linux'].includes(how())
// The channel picked on this computer, whether or not this copy can take it: Nightly
// (updates.nightly), else Early Access (earlyAccess: picked here, or with a code an older version
// took, pasted or from your Bold Bridge account), else Stable.
function picked() {
  const { nightly, early } = settings()
  return nightly ? 'nightly' : early ? 'early' : 'stable'
}
// For Settings › About & Updates: each on, or picked where it can't be (Docker, a clone): why not.
// Early Access from your Bold Bridge account (account.js) says so (fromAccount).
const notHere = () => (how() === 'docker' ? 'docker' : 'source')
function earlyView() {
  const { early, from } = settings()
  if (!early) return { on: false }
  const acct = from === 'account' ? { fromAccount: true } : {}
  return canPick() ? { on: picked() === 'early', ...acct } : { on: false, ...acct, problem: notHere() }
}
function nightlyView() {
  if (!settings().nightly) return { on: false }
  return canPick() ? { on: true } : { on: false, problem: notHere() }
}
// The channel this computer is on now, and on Early Access with a code that checks out, who it's for
// (your Bold Bridge account's id): what the usage stats and crash reports say (PRIVACY.md), so each
// version can be told apart on each channel. Early Access picked with no code names no one.
export function channelNow() {
  const channel = canPick() ? picked() : 'stable'
  const { code } = settings()
  const r = channel === 'early' && code ? readCode(code) : null
  return { channel, tester: r?.ok ? r.for : null }
}
// Whether the newest release is offered here: only when it's newer than the version here (never an
// older one, so a computer that left Early Access on a pre-release stays on it until Stable passes
// it); on Early Access at once; on Stable, when this computer's bucket is under the release's
// percentage, or a person asked for it (asked), but never while it's paused (0). Pure, for the tests.
export function offered({ current: here, latest, channel = 'stable', bucket = null, rollout = null, asked: byHand = null }) {
  if (!latest || !newer(latest, here) || rollout === 0) return false
  return channel === 'early' || channel === 'nightly' || inRollout(bucket, rollout) || byHand === latest
}
// A release this computer's bucket isn't in yet, asked for by hand ("Check now", Check for
// Updates…): offered all the same, until Bridge AI closes.
let asked = null

// How this copy was installed decides how it updates. The Docker image sets BRIDGE_DOCKER.
// BRIDGE_INSTALL_HOW (tests): stands in for it ('app': the desktop app on a Mac or Windows).
const HOWS = ['app', 'app-linux', 'docker', 'source']
export const how = () => (HOWS.includes(process.env.BRIDGE_INSTALL_HOW) ? process.env.BRIDGE_INSTALL_HOW : IN_APP ? (IS_MAC || IS_WIN ? 'app' : 'app-linux') : process.env.BRIDGE_DOCKER ? 'docker' : 'source')
const COMMAND = { source: 'git pull && npm start', 'app-linux': `curl -fsSL https://raw.githubusercontent.com/${REPO}/main/install.sh | sh`, docker: 'docker compose pull && docker compose up -d' }
// On Linux a pre-release is installed by its tag: the installer takes the latest release otherwise.
const commandFor = (h, latest) => (h === 'app-linux' && isPre(latest) ? COMMAND[h].replace(/\| sh$/, `| BRIDGE_VERSION=v${latest} sh`) : COMMAND[h] || null)

// A newer release this Mac can't open (m: machine()): { latest, macos: what it needs, have: what
// this Mac has }, or null. Any Mac, however Bridge AI was installed: from source too, the helpers
// it builds are built for that macOS. Pure, so tests can ask it about any Mac and release.
export function heldBack(s, m) {
  if (!s.latest || !newer(s.latest, current) || !s.minMac || m.platform !== 'darwin' || !m.os) return null
  return atLeast(m.os, s.minMac) ? null : { latest: s.latest, macos: s.minMac.replace(/\.0$/, ''), have: m.os }
}

// The newest release needs a newer macOS than this Mac has, whatever version anything here is: for
// the desktop app's own update (its version can be behind a server run from your clone, which
// heldBack compares with). { latest, macos, have }, or null.
export function below(s, m) {
  if (!s.latest || !s.minMac || m.platform !== 'darwin' || !m.os || atLeast(m.os, s.minMac)) return null
  return { latest: s.latest, macos: s.minMac.replace(/\.0$/, ''), have: m.os }
}

// force: ask GitHub now. byHand: a person asked ("Check now"), so a release that's out to some
// computers and not to this one yet is offered here too.
export async function status({ force = false, byHand = false, disabled = false } = {}) {
  const { bucket } = settings()
  if (disabled) return { current, built, disabled: true, after: null, channel: channelNow().channel, early: earlyView(), nightly: nightlyView(), bucket, how: how(), relaunchFailed: relaunchFailed() }
  const s = await check(force)
  const m = await machine()
  const held = heldBack(s, m)
  const low = below(s, m)
  const { channel } = channelNow()
  if (byHand && s.latest && newer(s.latest, current) && s.rollout > 0) asked = s.latest
  return {
    current,
    built,
    latest: s.latest,
    available: !held && offered({ current, latest: s.latest, channel, bucket, rollout: s.rollout, asked }),
    held,
    // For the desktop app's own update (UpdateChip.jsx withApp): the newest needs a newer macOS.
    below: low,
    url: s.url,
    notes: s.notes,
    checkedAt: s.at ? new Date(s.at).toISOString() : null,
    // When it came out: one that's been out a few days is said more plainly (UpdateChip.jsx), and
    // one only just out doesn't go in by itself yet (autoView).
    publishedAt: s.publishedAt || null,
    prerelease: !!s.prerelease || isPre(s.latest),
    // Stable, Early Access or Nightly, and each as picked here (on, or why it can't be).
    channel,
    early: earlyView(),
    nightly: nightlyView(),
    // The staged rollout: the release's percentage (null: everyone) and this computer's bucket.
    rollout: s.rollout ?? null,
    bucket,
    error: s.error,
    how: how(),
    // Shown when the app can't update itself: from source, Linux (the .deb asks for a password),
    // or Docker (on the device running it, in the folder with docker-compose.yml).
    command: commandFor(how(), s.latest),
    // The desktop app can be updated from here even when this server is your clone (its window
    // knows its own version: the page compares).
    appUpdate: (how() === 'app' || (how() === 'source' && (IS_MAC || IS_WIN))) && !low,
    // Asked for while a meeting recorded, to go in once it has ended (afterMeeting): that meeting.
    after: after && { title: after.title, at: new Date(after.at).toISOString() },
    // The last update that didn't go through, while this server is still here to say so (one that
    // did replaces it), or recorded on disk if it failed after stopping the server. Its last line
    // says why. One tried by itself while you were away is said until it's tried again (auto: it was
    // by itself).
    failed: lastRun?.failed && Date.now() - lastRun.at < 60 * 60 * 1000 ? lastRun.failed : failedOnDisk(s.latest),
    // The update installed, but reopening Bridge AI failed (written by install.sh / install.ps1):
    // shown once Bridge AI is opened again, until dismissed or another update runs.
    relaunchFailed: relaunchFailed(),
  }
}

// Desktop app on macOS or Windows: run the installer on its own, outside this server, because it
// closes the app and stops this server, then installs and reopens the new version.
// The installer comes from the release it installs (its tag, not main), and the folder goes to it in
// its environment, never in the command.
// app: the desktop app only, for a server run from your clone: the installer replaces the app where
// it's running and opens it again, and leaves this server be (it stops only what's inside the app).
// BRIDGE_INSTALL_STANDIN: the tests' stand-in runs instead, told what would have.
// auto: by itself while you're away (the desktop app asks, desktop/main.js), or once the meeting it
// was put off for has ended (afterMeeting). Everything is asked again with GitHub's answer as it is
// now (a release pulled meanwhile isn't installed), and nothing starts unless it's still the time:
// { started: false, why } then.
// before: what to do once it's sure to start, right before it does (a meeting recording is stopped,
// index.js): an update that can't start leaves it recording.
let lastRun = null // { at, log, failed: { code, line, auto } | null }
// When this server last started installing an update (0: not since it started).
export const installStarted = () => lastRun?.at || 0
export async function install({ app = false, auto = false, before = null } = {}) {
  const put = auto ? after : null // asked for, and put off until a meeting ended
  if (put) app = put.app
  const forApp = app && how() === 'source' && (IS_MAC || IS_WIN)
  if (how() !== 'app' && !forApp) throw new Error('This copy updates from a terminal; see the command shown.')
  const s = await check(true)
  const { latest } = s
  if (auto) {
    // And the app said it's the time within the last minute (it asks again right before this).
    const v = await autoView()
    const fresh = !!v.desktop && Date.now() - Date.parse(v.desktop.at) < 60 * 1000
    if (!v.ready || !fresh) return { started: false, why: v.why.length ? v.why : v.desktop?.why.length ? v.desktop.why : ['desktop'] }
  }
  if (!RELEASE_VERSION.test(latest || '') && !(channelNow().channel === 'nightly' && isNightly(latest))) throw new Error('Couldn\'t find the newest version on GitHub; try again in a minute.')
  // Never to an older version or the same one again (the desktop app's own update, forApp, can be
  // behind a clone's server), and never to one the project paused.
  if (!forApp && !newer(latest, current)) throw new Error(`Bridge AI ${current} is the newest version for this computer; there's nothing to update to.`)
  if (s.rollout === 0) throw new Error(`Bridge AI ${latest} is paused for now, so Bridge AI stays on ${current}.`)
  const m = await machine()
  const held = heldBack(s, m) || (forApp ? below(s, m) : null)
  if (held) throw new Error(`Bridge AI ${held.latest} needs macOS ${held.macos} or later, and this Mac has macOS ${held.have}.`)
  await before?.()
  after = null
  if (put) auto = false // (asked for by hand: said as that, if it doesn't go through)
  const tag = `v${latest}`
  const at = `https://raw.githubusercontent.com/${REPO}/${tag}`
  const log = path.join(ensureDir(cacheFile('update')), 'update.log')
  const out = fs.openSync(log, 'w')
  const dir = forApp ? await runningAppDir() : appDir()
  const env = cleanAppEnv(process.env, { BRIDGE_VERSION: tag, ...(dir ? { BRIDGE_APP_DIR: dir } : {}) })
  // Fresh update starting: clear any stale failure markers from an earlier attempt.
  clearMarker(RELAUNCH_FAILED)
  clearMarker(INSTALL_FAILED)
  const command = IS_WIN ? `irm ${at}/install.ps1 | iex` : `curl --proto '=https' -fsSL ${at}/install.sh | sh`
  const standIn = process.env.BRIDGE_INSTALL_STANDIN
  // On Windows the stand-in is a .cmd that runs Node. Started on its own (detached), cmd.exe has no
  // console, so the Node it runs gets one of its own and what it says misses the log: Node runs the
  // stand-in itself instead, handed the log as the installer is.
  const standInJs = IS_WIN && standIn && /\.cmd$/i.test(standIn) ? standIn.replace(/\.cmd$/i, '.cjs') : null
  const child = standIn
    ? standInJs && fs.existsSync(standInJs)
      ? spawn(process.execPath, [standInJs, Buffer.from(command).toString('base64')], { detached: true, stdio: ['ignore', out, out], windowsHide: true, env })
      : spawn(standIn, [Buffer.from(command).toString('base64')], { detached: true, stdio: ['ignore', out, out], env, shell: IS_WIN })
    : IS_WIN
      ? spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { detached: true, stdio: ['ignore', out, out], windowsHide: true, env })
      : spawn('/bin/sh', ['-c', command], { detached: true, stdio: ['ignore', out, out], env })
  // An update that works stops this server (the app's) on the way; one that fails before that (no
  // network, a download that doesn't match its checksum) is said here, with the installer's last words.
  const run = { at: Date.now(), log, failed: null }
  lastRun = run
  // Kept on disk too, as this server is stopped on the way: whether it went in by itself, and
  // which version not to try by itself again for a while if it didn't.
  const t = { version: latest, from: current, at: run.at, auto: !!auto, failed: null }
  setTried(t)
  const failed = (f, raw) => { run.failed = { ...f, ...(auto ? { auto: true } : {}) }; setTried({ ...t, failed: f }); failures.failed(f.cause, raw) }
  // (Ended by a signal, or still running long after an update that works would have stopped this
  // server: it didn't go through either, so the desktop app doesn't take one for an update under way.)
  const hung = setTimeout(() => { if (!run.failed) failed({ code: null, ...whyOf(lastLine(log)) }, `The installer was still running after ${INSTALL_MINUTES} minutes: ${lastLine(log)}`) }, INSTALL_MINUTES * 60 * 1000)
  hung.unref?.()
  child.on('exit', (code, signal) => { clearTimeout(hung); const line = lastLine(log); if (installerFailed(code, signal, line)) failed({ code, ...whyOf(line) }, `The installer stopped (${signal || code}): ${line}`) })
  child.on('error', (e) => { clearTimeout(hung); failed({ code: -1, ...whyOf(e.message) }, e) })
  child.unref()
  return { started: true, log }
}
// The installer's last words: what it was doing when it stopped. PowerShell ends its lines with \r\n.
function lastLine(log) {
  try { return String(fs.readFileSync(log, 'utf8')).split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop() || '' } catch { return '' }
}
// Said as the end of "The last update didn't go through: …", with its cause (failures.js): the
// installers' own words ("couldn't download the .deb", lowercase, said as they are), or for a tool's
// own (curl's, PowerShell's, a progress bar), what they mean; those stay in the log.
export function whyOf(raw) {
  const t = String(raw || '').replace(/^Bridge AI install:\s*/, '').trim()
  const cause = /checksum|damaged|doesn't contain/i.test(t) ? 'fail.update.verify'
    : /couldn't reopen/i.test(t) ? 'fail.update.relaunch'
      : /download|curl|resolve host|timed? ?out|connection|remote server|ENOTFOUND|ECONN|SSL|TLS|certificate/i.test(t) ? 'fail.update.download'
        : /can't write|couldn't (move|replace|create)|apt|permission|denied|EACCES|EPERM|in use|read-only/i.test(t) ? 'fail.update.install'
          : 'fail.update.other'
  if (t && !rawIn(t) && !/\d+:\d\d:\d\d|--:--:--|#{3,}|%/.test(t)) return { line: t.slice(0, 300), cause }
  // A sentence of the installer's with a tool's words in brackets: the sentence.
  const before = /^([^(]{12,}?)\s*\(/.exec(t)?.[1]
  if (before && !rawIn(before) && !/:\s*$|\berror\b/i.test(before)) return { line: before.slice(0, 300), cause }
  const line = { 'fail.update.download': 'it couldn\'t download (check the internet connection, then try again)', 'fail.update.verify': 'the download didn\'t match its checksum (try again)', 'fail.update.install': 'it couldn\'t be put in place (quit Bridge AI and try again, or download it from boldbridge.ai)', 'fail.update.relaunch': 'the new version couldn\'t reopen by itself (open Bridge AI again)' }[cause] || 'the installer stopped (try again, or download it from boldbridge.ai)'
  return { line, cause }
}
// An install that didn't go through: the installer stopped with an error, or said why it couldn't
// ("Bridge AI install: …", both installers' words for it, and only for it). install.ps1 says so and
// returns without an error, so a PowerShell window it was pasted into stays open: on Windows that
// line is the only sign.
export const didntGoThrough = (code, line) => !!code || /^Bridge AI install:/.test(line || '')
// ...and the installer ending by a signal (killed, or stopped from outside) didn't either.
export const installerFailed = (code, signal, line) => !!signal || didntGoThrough(code, line)

// ---------- Updating by itself while you're away ----------
// Settings › About & Updates › Update by itself while you're away: on unless turned off, in the
// desktop app on a Mac or Windows (where install() works). The desktop app asks once a minute
// (desktop/main.js), and this says what the server waits for (shared/autoupdate.js): a release
// that's offered here and has been out a few hours, and nothing running that an update would cut
// short (quiet, from index.js). The app says what it waits for itself (you're here, a window with
// unsaved work); that's kept a few minutes, for About & Updates to say why when it's been a while.
// useSettings gives the switch and Check for new versions (on, checks), and for the channels, Early
// Access (early, with a code an older version took: code, from), Nightly (nightly) and this
// computer's rollout bucket (bucket), from the settings (index.js).
let settings = () => ({ on: true, checks: true, early: false, code: null, from: null, bucket: null, nightly: false })
let quiet = async () => ({ agents: null })
export const useSettings = (fn) => { settings = fn }
export const useQuiet = (fn) => { quiet = fn }
let desktopSaid = null // { why, at }
const SAID_FOR = 5 * 60 * 1000

// ---------- Once the meeting ends ----------
// Update now, pressed while a meeting records (index.js asks first: an update stops it) and put off:
// it goes in once that meeting has ended and its notes are written, and nothing here is being
// dictated. The desktop app asks once a minute, as for one by itself (autoView), and it holds that
// one back for unsaved work in its windows too, though not for you being there. With no desktop app
// to ask (the server on its own), this server starts it. Kept until Bridge AI closes.
let after = null // { at, app: the desktop app's own update (install), title: the meeting's }
let afterTimer = null
const AFTER_EVERY = Number(process.env.BRIDGE_AFTER_MEETING_MS) || 60 * 1000 // (the tests' is shorter)
export function afterMeeting({ app = false, title = null } = {}) {
  after = { at: Date.now(), app: !!app, title: title || null }
  clearInterval(afterTimer)
  afterTimer = setInterval(() => { onItsOwn().catch(() => {}) }, AFTER_EVERY)
  afterTimer.unref?.()
  return { started: false, waiting: true }
}
export function notAfter() { after = null; clearInterval(afterTimer); return { ok: true } }
async function onItsOwn() {
  if (!after) return clearInterval(afterTimer)
  if (Date.now() - Math.max(after.at, desktopSaid?.at || 0) < 2 * AFTER_EVERY) return // the desktop app is asking
  const v = await autoView()
  if (v.release && !v.why.length) await install({ app: after?.app })
}
// What of its waiting still counts for one asked for: not you being there, the battery, agents (they
// carry on), nor an earlier try.
const STILL = ['meeting', 'dictation', 'installing']
const NOT_YOU = ['here', 'battery']

// The last update this copy started ({ version, from, at, auto, failed }), in the cache, plus
// markers written by install.sh / install.ps1 when an install fails after stopping this server
// (install-failed.json) or installs the new version but fails to reopen it (relaunch-failed.json).
const TRIED = () => path.join(cacheFile('update'), 'tried.json')
const RELAUNCH_FAILED = 'relaunch-failed.json'
const INSTALL_FAILED = 'install-failed.json'
const RELAUNCH_KEEP_MS = 7 * 24 * 60 * 60 * 1000
let tried
function lastTried() {
  if (tried === undefined) try { const x = JSON.parse(fs.readFileSync(TRIED(), 'utf8')); tried = x?.version ? x : null } catch { tried = null }
  return tried
}
function setTried(t) {
  tried = t
  try { ensureDir(cacheFile('update')); fs.writeFileSync(TRIED(), JSON.stringify(t)) } catch { /* kept in memory */ }
}
function readMarker(name) {
  try {
    const raw = fs.readFileSync(path.join(cacheFile('update'), name), 'utf8').replace(/^\uFEFF/, '')
    const x = JSON.parse(raw)
    return x && typeof x === 'object' ? { version: typeof x.version === 'string' ? x.version : '', at: Number(x.at) || 0, ...whyOf(String(x.line || '')), raw: String(x.line || '').slice(0, 500), counted: !!x.counted } : null
  } catch { return null }
}
// A failure the installer wrote down after this server had stopped: counted once (failures.js), with
// its own words, and marked so in its file, which is read again with each look.
function countMarker(name, m, cause) {
  if (!m || m.counted) return
  failures.failed(cause, `The installer wrote down (${name}): ${m.raw}`)
  try {
    const f = path.join(cacheFile('update'), name)
    fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')), counted: true }))
  } catch { /* counted again next time, at worst */ }
}
function clearMarker(name) {
  try { fs.rmSync(path.join(cacheFile('update'), name), { force: true }) } catch { /* none */ }
}
export function relaunchFailed() {
  const m = readMarker(RELAUNCH_FAILED)
  if (!m) return null
  // Stale (older than a week, or superseded by a different version): clean up and ignore.
  if ((m.at && Date.now() - m.at >= RELAUNCH_KEEP_MS) || (m.version && m.version !== current)) {
    clearMarker(RELAUNCH_FAILED)
    return null
  }
  countMarker(RELAUNCH_FAILED, m, 'fail.update.relaunch')
  // (Its line is what the new version or macOS said as it didn't open: said only when it's words.)
  return { version: m.version || current, at: m.at || Date.now(), line: m.raw && !rawIn(m.raw) ? m.line : 'it didn\'t open (open Bridge AI again yourself)', cause: 'fail.update.relaunch' }
}
export function dismissRelaunchFailed() {
  clearMarker(RELAUNCH_FAILED)
  return { ok: true }
}
// An update that didn't go through, kept on disk across a restart: either written by the installer
// after it stopped this server (install-failed.json), or tracked in tried.json (auto or manual).
function failedOnDisk(latest) {
  const x = lastTried()
  const inst = readMarker(INSTALL_FAILED)
  if (inst) {
    if (inst.version === current || (inst.at && Date.now() - inst.at >= RETRY_HOURS * 60 * 60 * 1000)) clearMarker(INSTALL_FAILED)
    else if (!inst.version || inst.version === latest) {
      const why = inst.raw ? inst : whyOf(lastLine(path.join(cacheFile('update'), 'update.log')))
      countMarker(INSTALL_FAILED, inst, why.cause)
      return { code: 1, line: why.line, cause: why.cause, ...(x?.auto && x.version === latest ? { auto: true } : {}) }
    }
  }
  if (!x || x.from !== current || x.version !== latest) return null
  const ago = Date.now() - x.at
  if (ago >= RETRY_HOURS * 60 * 60 * 1000) return null
  if (x.auto) {
    if (!x.failed && ago < INSTALL_MINUTES * 60 * 1000) return null
    return { ...(x.failed || { code: null, ...whyOf(lastLine(path.join(cacheFile('update'), 'update.log'))) }), auto: true }
  }
  // Manual update: already recorded as failed, or the server restarted / timed out while still on the old version.
  if (x.failed) return x.failed
  if (lastRun && lastRun.at === x.at && !lastRun.failed && ago < INSTALL_MINUTES * 60 * 1000) return null
  const logLine = lastLine(path.join(cacheFile('update'), 'update.log'))
  if (!didntGoThrough(0, logLine) && ago < INSTALL_MINUTES * 60 * 1000) return null
  return { code: null, ...whyOf(logLine) }
}

// { on, release: there's one to update to, why: what the server waits for, desktop: what the app
// last said it waits for ({ why, at }, null when it hasn't lately), ready: neither waits, done: the
// update that went in by itself to this version ({ version, at }), kept until the next one }.
// said: what the desktop app waits for, now.
export async function autoView({ said } = {}) {
  if (Array.isArray(said)) desktopSaid = { why: said.filter((x) => typeof x === 'string').slice(0, 20).map((x) => x.slice(0, 40)), at: Date.now() }
  const { on, checks } = settings()
  const u = await status({ disabled: !checks })
  const now = Date.now()
  // Put off until a meeting ends (afterMeeting): whatever the switch says, however new the release.
  const put = !!after && !u.held && (u.available || (after.app && !!u.appUpdate && !!u.latest))
  const release = put || !releaseWhy({ u, on, checks, now }).length
  // What runs here is only asked while there's something to update to.
  const runs = release ? await quiet().catch(() => ({ agents: null, meeting: put })) : {}
  const why = put ? quietWhy({ quiet: runs, tried: lastTried(), current, latest: u.latest, now }).filter((x) => STILL.includes(x)) : serverWhy({ u, on, checks, quiet: runs, tried: lastTried(), current, now })
  const desktop = desktopSaid && now - desktopSaid.at < SAID_FOR ? { why: put ? desktopSaid.why.filter((x) => !NOT_YOU.includes(x)) : desktopSaid.why, at: new Date(desktopSaid.at).toISOString() } : null
  const x = lastTried()
  return {
    on, release, why, desktop,
    ready: release && !why.length && !!desktop && !desktop.why.length,
    done: x?.auto && x.version === current ? { version: x.version, at: new Date(x.at).toISOString() } : null,
  }
}

// The desktop app that's open now (its window shows this server), for its update to go where it is.
// From a Mac's list of programs: the folder of a running Bridge AI app.
function runningAppDir() {
  if (!IS_MAC) return Promise.resolve(null)
  return new Promise((resolve) => execFile('ps', ['-axo', 'command='], { timeout: 5000, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
    const m = err ? null : /^(\/.*?)\/Bridge AI\.app\/Contents\/MacOS\/Bridge AI$/m.exec(String(out))
    resolve(m && !m[1].includes('/AppTranslocation/') ? m[1] : null)
  }))
}

// The folder this app is installed in (so an update replaces it where it is, not in a new place).
// The outermost .app: the server runs on the Helper inside it (desktop/main.js). Opened straight
// from the .dmg, or copied there other than with Finder, macOS runs it from a read-only copy of its
// own (App Translocation), which can't be replaced: then none, and the installer puts the update in
// Applications as for a new install.
function appDir() {
  const m = process.execPath.match(/^(.*?)\/[^/]+\.app\/Contents\//)
  return m && !m[1].includes('/AppTranslocation/') ? m[1] : null
}

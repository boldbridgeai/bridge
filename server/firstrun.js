// An agent's first-run screens, read off its terminal: the look, the sign-in, safety notes and
// trusting the folder. They wait in the terminal, where Chat can't show them, so the app walks you
// through them instead (Console.jsx, FirstRun.jsx). Their wording as of Claude Code 2.1 and Codex
// 0.160; a screen this doesn't know still shows as an ordinary question, or in the terminal. Also
// a sign-in run in a terminal tab of its own (signInScreen: Sign in buttons, server/index.js).
import fs from 'node:fs'
import { parseScreen } from '../src/components/questionParse.js'

// Some of these screens are answered with nobody pressing anything (FirstRun.jsx, delegate.js), so a
// screen counts only when it's all there and nothing comes after it: its own words, then what it ends
// with, then the end of the screen. Its words alone prove nothing: an agent can have read them in a
// file or on a page and have a permission question under them, and answering that is yours. at: its
// own words; ok(rows): the rows from there to the last with anything on it are that screen's.
const last = (rows) => rows.at(-1).trim()
const has = (rows, re) => rows.some((l) => re.test(l))
// A menu's row: its pointer, number and tick, if it has them, then its words.
const option = (words, after = '\\s*$') => new RegExp(`^\\s*(?:[❯›>]\\s*)?(?:\\d+\\.\\s*)?(?:✔\\s*)?(?:${words})${after}`, 'i')
const CONFIRM = /^enter to confirm\b.*\besc to (?:cancel|exit)$/i
const GO_ON = /^press enter to (?:continue|confirm)\b(?!.*\besc\b)[^?]*$/i // ("or esc to cancel" is how its approvals end)
const STEPS = {
  claude: [
    { step: 'trust', at: /Quick safety check: Is this a project you created|Do you trust the files in this folder|^\s*Trust this folder\?\s*$/, ok: (r) => CONFIRM.test(last(r)) && !!trustKeys(r, 'claude') },
    { step: 'terminal', at: /^\s*Use Claude Code's terminal setup\?/, ok: (r) => has(r, option('No, maybe later', '')) },
    { step: 'continue', at: /^\s*Security notes:\s*$|^\s*Login successful\. Press/, ok: (r) => /^(?:Login successful\. )?Press Enter to continue…?$/.test(last(r)) },
    { step: 'browser', at: /Browser didn't open\? (?:Use the url below|Visit)|Paste code here if prompted/, ok: (r) => r.slice(1).every((l) => !l.trim() || URL_CHARS.test(l.trim()) || /^\s*Paste code here if prompted|^\s*esc to (?:cancel|go back)\s*$/i.test(l)) },
    { step: 'login', at: /^\s*Select login method:\s*$/, ok: (r) => has(r, option('Claude account with subscription', '')) && has(r, option('Anthropic Console account', '')) && loginMenu(r) },
    { step: 'theme', at: /Choose the text style that looks best with your terminal/, ok: (r) => !!themeKeys(r) },
  ],
  codex: [
    { step: 'trust', at: /allow Codex to work in this folder|Do you trust the contents of this directory/i, ok: (r) => GO_ON.test(last(r)) && !!trustKeys(r, 'codex') },
    { step: 'browser', at: /^\s*Finish signing in via your browser\s*$/, ok: (r) => /^press esc to cancel$/i.test(last(r)) },
    { step: 'login', at: /Sign in with ChatGPT to use Codex as part of your paid plan|^\s*Choose how you want to use Codex\.\s*$/, ok: (r) => GO_ON.test(last(r)) && has(r, option('Sign in with ChatGPT')) },
    { step: 'continue', at: /^\s*Welcome to Codex\b/, ok: (r) => GO_ON.test(last(r)) && !has(r, /^\s*(?:[❯›>]\s*)?\d+\.\s/) },
  ],
}
// What none of them has under its own words, and a conversation does: a rule across the terminal (an
// input box, a permission question's panel), a message's or a command's mark, an empty input box, a
// question about doing something.
const TALK = /^\s*(?:[─━]{8,}|[⏺●⎿✻✽✶]|[❯›>]\s*$|(?:Do you want to|Would you like to|Allow)\b)/
// Asking to do something, anywhere on the screen: over its own words too, as a command being asked
// about is printed under the question, and can have any words in it.
const ASKED = /\b(?:Do you want to|Would you like to)\b/i
// Only these, as a link the card may show: the agents' own sign-in pages (Claude Code 2.1.311
// signs in at claude.com/cai/oauth/authorize).
const SIGN_IN_URL = /^https:\/\/(?:claude\.ai|claude\.com|console\.anthropic\.com|platform\.claude\.com|auth\.openai\.com)\/\S+$/
const URL_CHARS = /^[\w%.~:/?#[\]@!$&'()*+,;=-]+$/

export const knows = (kind) => !!STEPS[kind]

// Whether a conversation (its log's file) says its agent has worked, and so is past its first-run
// screens: it has a message. (The file alone doesn't say so: it can be there, empty, while the folder's
// trust is still asked about.) since: only one from then on (ms), for one that began with another
// conversation's messages. What can't be told counts as worked, which leaves its question to you: a log
// that can't be read, one packed away, or one whose first message is further in than this looks.
const LOOK_IN = 256 * 1024
export function worked(file, since = 0) {
  if (!file) return false
  if (file.endsWith('.zst')) return !since // (packed a week after its last message)
  try {
    const fd = fs.openSync(file, 'r')
    try {
      const { size, mtimeMs } = fs.fstatSync(fd)
      const b = Buffer.alloc(Math.min(size, LOOK_IN))
      const text = b.toString('utf8', 0, fs.readSync(fd, b, 0, b.length, since ? size - b.length : 0))
      if (!since) return /"(?:type|role)":\s*"(?:user|assistant)"/.test(text) || size > LOOK_IN
      if (mtimeMs < since) return false
      let first = null // when the earliest of those read was written
      for (const l of text.split('\n')) {
        let e
        try { e = JSON.parse(l) } catch { continue } // (the first, cut off, or one being written)
        if (first === null && e?.timestamp) first = Date.parse(e.timestamp)
        if ([e?.type, e?.payload?.role].some((x) => x === 'user' || x === 'assistant') && !(Date.parse(e.timestamp) < since)) return true
      }
      // (All of what's read written since: a message can be further back than that.)
      return size > LOOK_IN && !(first !== null && first < since)
    } finally { fs.closeSync(fd) }
  } catch { return true }
}

// lines: the screen, one string per row. Returns { step, url, keys, code } or null. keys: what
// answers yes to trusting the folder, wherever that answer is: Claude Code 2.1 put "Yes, proceed"
// first, later versions put "No, exit" first and drop the numbers; for its look, { dark, light }, as
// 2.1.354 put "Auto" first. code: Codex's one-time code, when it signs in with one (Sign in with
// Device Code), to enter on the page at url.
export function firstRun(kind, lines) {
  const steps = STEPS[kind]
  if (!steps) return null
  const end = lines.findLastIndex((l) => l.trim())
  if (ASKED.test(lines.join(' ').replace(/\s+/g, ' '))) return null // (joined: a narrow terminal wraps it)
  for (const { step, at, ok } of steps) {
    for (let from = 0; from <= end; from++) {
      if (!at.test(lines[from])) continue
      const rows = lines.slice(from, end + 1)
      if (rows.slice(1).some((l) => TALK.test(l)) || !ok(rows)) continue
      const code = step === 'browser' ? deviceCode(rows) : null
      return { step, url: step === 'browser' ? signInUrl(rows, code ? /Open this link/ : null) : null, keys: step === 'trust' ? trustKeys(rows, kind) : step === 'theme' ? themeKeys(rows) : null, code }
    }
  }
  return null
}

// Claude Code's ways to sign in: the pointer on one of them, and no answer of another kind of question
// (a yes or no, or the rows it adds to choices of its own).
const loginMenu = (rows) => {
  const on = rows.filter((l) => /^\s*[❯›>]/.test(l))
  return on.length === 1 && option('Claude account|Anthropic Console|3rd-party platform', '').test(on[0]) && !has(rows, option('Yes\\b|No\\b|Type something|Chat about this', ''))
}

// Down or up to a row of the menu, then Enter.
const moves = (d) => [...Array(Math.abs(d)).fill(d > 0 ? 'down' : 'up'), 'enter']

// Trusting a folder: a menu of two, its yes and its no in the agent's own words, and nothing else. (An
// approval's has more, or says it another way: Codex's yes to a command is "Yes, proceed (y)".)
const TRUST = {
  claude: { yes: /^yes,? (?:i trust this folder|proceed)$/i, no: /^no,? exit$/i },
  codex: { yes: /^yes,? (?:continue$|allow codex to work in this folder\b)/i, no: /^no,? (?:quit$|exit$|ask me to approve\b)/i },
}
function trustKeys(rows, kind) {
  const q = parseScreen(rows.join('\n'))
  const yes = q?.options?.find((o) => TRUST[kind].yes.test(o.label))
  // (Counted on the screen as well: parseScreen leaves out the rows Claude Code adds to choices of its own.)
  const numbered = rows.filter((l) => /^\s*(?:[❯›>]\s*)?\d+\.\s/.test(l)).length
  if (!yes || (numbered && numbered !== 2) || q.options.length !== 2 || !q.options.some((o) => TRUST[kind].no.test(o.label))) return null
  if (!q.arrows) return yes.selected ? ['enter'] : [yes.n]
  return moves(yes.i - Math.max(0, q.at))
}

// Its look: the plain dark and light ones, from the one the pointer is on. Its menu is the only one
// there, all of it looks: a pointer or a number on any other row is another question's.
const LOOK = option('Auto(?: \\(match terminal\\))?|(?:Dark|Light) mode(?: \\((?:colorblind-friendly|ANSI colors only)\\))?', '\\s*✔?\\s*$')
function themeKeys(rows) {
  const menu = rows.filter((l) => LOOK.test(l))
  if (rows.some((l) => /^\s*(?:[❯›>]|\d+\.\s)/.test(l) && !LOOK.test(l))) return null
  const on = menu.findIndex((l) => /^\s*[❯›>]/.test(l))
  if (on < 0 || !menu.some((l) => /colorblind-friendly/.test(l))) return null
  const to = (words) => menu.findIndex((l) => option(words, '\\s*✔?\\s*$').test(l))
  const dark = to('Dark mode'), light = to('Light mode')
  return dark < 0 || light < 0 ? null : { dark: moves(dark - on), light: moves(light - on) }
}

// The sign-in link, which the agent wraps across rows: its first row, then rows that carry on with
// nothing but URL characters. after: only a link after the row this matches.
function signInUrl(lines, after = null) {
  const from = after ? lines.findIndex((l) => after.test(l)) : 0
  if (from < 0) return null
  const at = lines.findIndex((l, i) => i >= from && /https:\/\//.test(l))
  const url = at < 0 ? null : linkAt(lines, at)
  return url && SIGN_IN_URL.test(url) ? url : null
}
// The link in this row, and the rows it goes on in when nothing follows it here.
function linkAt(lines, at) {
  const rest = lines[at].slice(lines[at].indexOf('https://')).trim()
  let url = rest.split(/\s/)[0]
  if (url.length < rest.length) return url
  for (let i = at + 1; i < lines.length; i++) {
    const l = lines[i].trim()
    if (!l || !URL_CHARS.test(l)) break
    url += l
  }
  return url
}

// Codex's one-time code, on its own row after "Enter this one-time code" (ABCD-12345).
function deviceCode(lines) {
  const at = lines.findIndex((l) => /Enter this one-time code/.test(l))
  if (at < 0) return null
  const row = lines.slice(at + 1).map((l) => l.trim()).find(Boolean)
  return row && /^[A-Z0-9]{3,}(?:-[A-Z0-9]{3,})+$/.test(row) ? row : null
}

// A sign-in in a terminal tab of its own (`claude auth login`, `codex login`, typed by the Sign in
// buttons), read off its screen (ansi: the tab's rows, as rt.read gives them), in the agents' own
// words as of Claude Code 2.1.311 and Codex 0.160. Returns what the app can offer beside it:
//   codeUrl   Claude Code's other link ("If the browser didn't open, visit:"), whose page shows a
//             code to paste, for when the browser can't come back to it on localhost
//   asksCode  it's waiting at "Paste code here if prompted >", where that code goes
//   pageUrl   its sign-in page, as it printed it: to open again
//   device    { url, code }: signing in with a one-time code, typed on that page (codex login
//             --device-auth, copilot login)
//   asks      it asks something else (which provider, a yes or no, a folder to trust), which only
//             its own terminal can answer: the app shows that
//   ended     the login is over (the line Bridge AI types after it has printed), and why, when it
//             said: its last line that reads as a failure
// eslint-disable-next-line no-control-regex
const ESC = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][A-Z0-9]|\r/g
export const SIGN_IN_ENDED = '[Bridge AI] The sign-in has ended.'
// ...and for an agent's install, in a tab of its own too (server/agentsetup.js).
export const INSTALL_ENDED = '[Bridge AI] The install has ended.'
const FAILED = /\b(error|failed|failure|denied|invalid|timed out|aborted|cancell?ed|expired)\b/i

// What a command typed in a tab of its own has said: its lines (from the line typed on: the shell's
// greeting isn't the command's), whether it's over (the line typed after it, mark, printed), and
// the last line that reads as a failure. typed: the line typed was seen (one that wrapped too).
function ranIn(ansi, mark) {
  const rows = String(ansi || '').replace(ESC, '').split('\n').map((l) => l.trimEnd())
  const typedAs = `echo '${mark.slice(0, 11)}`
  let from = -1
  for (let i = rows.length - 1; i >= 0 && from < 0; i--) {
    if (rows[i].includes(typedAs)) from = i
    else if (i + 1 < rows.length && `${rows[i]}${rows[i + 1]}`.includes(typedAs)) from = i + 1
  }
  const lines = rows.slice(Math.max(0, from + 1))
  const endedAt = lines.findIndex((l) => l.trim() === mark)
  const live = endedAt < 0 ? lines : lines.slice(0, endedAt)
  const said = live.filter((l) => l.trim() && !/https?:\/\//.test(l))
  return { live, said, typed: from >= 0, ended: endedAt >= 0, failure: [...said].reverse().find((l) => FAILED.test(l))?.trim() || null }
}

// An agent's install in its tab: over or not, and its last lines, for why when it didn't work.
export function installScreen(ansi) {
  const { said, ended } = ranIn(ansi, INSTALL_ENDED)
  return { ended, tail: said.slice(-12).map((l) => l.trim()).join('\n') }
}

// The other agents' sign-in pages, for the link they print. One on no list isn't offered: the browser
// they open, or their terminal, has it.
const PAGES = {
  codex: /^https:\/\/auth\.openai\.com\/\S+$/,
  gemini: /^https:\/\/accounts\.google\.com\/\S+$/,
  agy: /^https:\/\/accounts\.google\.com\/\S+$/,
  copilot: /^https:\/\/github\.com\/login\/\S+$/,
  cursor: /^https:\/\/(?:www\.)?cursor\.com\/\S+$/,
  amp: /^https:\/\/ampcode\.com\/\S+$/,
}
// The last link of the agent's own it printed.
function pageUrl(kind, lines) {
  const re = PAGES[kind]
  if (!re) return null
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!/https:\/\//.test(lines[i])) continue
    const url = linkAt(lines, i)?.replace(/[).,;]+$/, '')
    if (url && re.test(url)) return url
  }
  return null
}
// A one-time code beside the word for it ("and enter code ABCD-1234", "one-time code: ABCD-1234").
const codeBeside = (lines) => {
  const at = lines.findIndex((l) => /\bcode\b/i.test(l))
  return at < 0 ? null : /\b[A-Z0-9]{4}-[A-Z0-9]{4}\b/.exec(lines.slice(at, at + 3).join('\n'))?.[0] || null
}
// It waits on something typed: a list to pick from, a yes or no, a prompt with nothing after it.
function asksYou(live) {
  const rows = live.filter((l) => l.trim())
  const foot = rows.slice(-16)
  const last = rows.at(-1) || ''
  if (foot.filter((l) => /^[\s│┃|]*[●○◉◯◻◼☐☑]\s+\S/.test(l)).length > 1 || foot.some((l) => /^[\s│┃|]*●\s+\d+\.\s/.test(l))) return true
  if ((parseScreen(live.join('\n'))?.options?.length || 0) > 1) return true
  return /[?:>›❯]$/.test(last.trim()) || /[([]y(?:es)?\/n(?:o)?[)\]]/i.test(last) || /\bpress (?:any key|enter|return)\b/i.test(last)
}
// The agents that draw a whole screen to sign in, which can take the line typed off it.
const DRAWS = new Set(['gemini', 'agy'])

export function signInScreen(kind, ansi) {
  const { live, said, typed, ended, failure } = ranIn(ansi, SIGN_IN_ENDED)
  const out = { codeUrl: null, asksCode: false, pageUrl: null, device: null, asks: false, ended, problem: null, success: said.some((l) => /\b(Login successful|Successfully logged in)\b/i.test(l)) }
  if (out.ended && !out.success) out.problem = failure
  if (kind === 'claude') {
    out.codeUrl = signInUrl(live, /If the browser didn't open|Browser didn't open/)
    out.asksCode = !out.ended && /Paste code here if prompted/.test(said.slice(-2).join('\n'))
  }
  const code = kind === 'codex' ? deviceCode(live) : kind === 'claude' ? null : codeBeside(live)
  const url = code && (kind === 'codex' ? signInUrl(live, /Open this link/) : pageUrl(kind, live))
  if (code && url) out.device = { url, code }
  if (!out.device && kind !== 'claude') out.pageUrl = pageUrl(kind, live)
  out.asks = !ended && !out.success && !out.asksCode && !out.device && (typed || DRAWS.has(kind)) && !(kind === 'codex' && out.pageUrl) && asksYou(live)
  return out
}

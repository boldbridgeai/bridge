// An agent's first-run screens, read off its terminal: the look, the sign-in, safety notes and
// trusting the folder. They wait in the terminal, where Chat can't show them, so the app walks you
// through them instead (Console.jsx, FirstRun.jsx). Their wording as of Claude Code 2.1 and Codex
// 0.160; a screen this doesn't know still shows as an ordinary question, or in the terminal. Also
// a sign-in run in a terminal tab of its own (signInScreen: Sign in buttons, server/index.js).
import { parseScreen } from '../src/components/questionParse.js'

const STEPS = {
  claude: [
    ['trust', /Quick safety check: Is this a project you created|Do you trust the files in this folder/],
    ['terminal', /Use Claude Code's terminal setup\?/],
    ['continue', /Security notes:|Login successful\. Press/],
    ['browser', /Browser didn't open\? (?:Use the url below|Visit)|Paste code here if prompted/],
    ['login', /Select login method:/],
    ['theme', /Choose the text style that looks best with your terminal/],
  ],
  codex: [
    ['trust', /allow Codex to work in this folder|Do you trust the contents of this directory/i],
    ['browser', /Finish signing in via your browser/],
    ['login', /Sign in with ChatGPT to use Codex as part of your paid plan/],
    ['continue', /Welcome to Codex[\s\S]*Press Enter to continue/],
  ],
}
// Only these, as a link the card may show: the agents' own sign-in pages (Claude Code 2.1.311
// signs in at claude.com/cai/oauth/authorize).
const SIGN_IN_URL = /^https:\/\/(?:claude\.ai|claude\.com|console\.anthropic\.com|platform\.claude\.com|auth\.openai\.com)\/\S+$/
const URL_CHARS = /^[\w%.~:/?#[\]@!$&'()*+,;=-]+$/

export const knows = (kind) => !!STEPS[kind]

// lines: the screen, one string per row. Returns { step, url, keys, code } or null. keys: what
// answers yes to trusting the folder, wherever that answer is: Claude Code 2.1 put "Yes, proceed"
// first, later versions put "No, exit" first and drop the numbers. code: Codex's one-time code, when
// it signs in with one (Sign in with Device Code), to enter on the page at url.
export function firstRun(kind, lines) {
  const steps = STEPS[kind]
  if (!steps) return null
  const text = lines.join('\n')
  const hit = steps.find(([, re]) => re.test(text))
  if (!hit) return null
  const code = hit[0] === 'browser' ? deviceCode(lines) : null
  return { step: hit[0], url: hit[0] === 'browser' ? signInUrl(lines, code ? /Open this link/ : null) : null, keys: hit[0] === 'trust' ? trustKeys(text) : null, code }
}

function trustKeys(text) {
  const q = parseScreen(text)
  const yes = q?.options.find((o) => /^yes\b/i.test(o.label))
  if (!yes) return null
  if (!q.arrows) return yes.selected ? ['enter'] : [yes.n]
  const d = yes.i - Math.max(0, q.at)
  return [...Array(Math.abs(d)).fill(d > 0 ? 'down' : 'up'), 'enter']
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

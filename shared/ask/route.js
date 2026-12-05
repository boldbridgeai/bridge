// Who an ask from another app is for (Ask From Any App), from its words, as you'd say it:
//   "Remind me to call Dana tomorrow at 10"      a reminder (when.js says when)
//   "Compress PDF" or "Compress PDF: smaller"     a tool, by its name (the Tools engine's list)
//   "Codex, why does this fail?"                 the agent with that name: its tab's, its title, its
//   "Ask the payments agent to look at this"     project's, or its kind's (Codex, Claude Code) when
//   "Hey billing: what changed?"                 only one agent is of that kind
//   "Chief of Staff, …", "Chief, …"              Chief of Staff
//   anything else                                Chief of Staff
// A name counts only at the start, followed by a comma or colon (or after "ask" or "tell", before
// "to"), so "Billing is broken, why?" is a question for Chief of Staff, not one for the billing
// agent. Plain functions, for the server (server/askapp.js routes the ask) and the page (the ask
// panel says who it's going to as you type).
import { whenOf } from './when.js'

// Words as they're matched: lower case, no punctuation, one space between them.
const norm = (s) => String(s || '').toLowerCase().replace(/[‘’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s)
const CHIEF = ['chief of staff', 'chief', 'cos']

// "Remind me to …", "Set a reminder to …", "Reminder: …". Not "remind me what (who, how, when…)",
// which asks something: that's a question, for Chief of Staff.
const REMIND = /^\s*(?:(?:hey|ok|okay)\s+\w+[,\s]+)?(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:remind me\b(?!\s+(?:what|who|whom|whose|how|why|where|which|when|whether|if)\b)|set (?:a|me a) reminder\b|reminder\s*:)[\s,:]*(?:(?:to|that|about|of)\s+)?/i
export const isReminder = (text) => REMIND.test(String(text || ''))

// agents: [{ id, names: [...], chief }]: each agent running, by the names it can be called (the
// server makes them: names()). tools: [{ id, name, also: [...] }], the Tools engine's.
export function route(text, { agents = [], tools = [], now = new Date() } = {}) {
  const said = String(text || '').trim()
  if (REMIND.test(said)) {
    const what = said.replace(REMIND, '')
    const { at, rest } = whenOf(what, now)
    return { kind: 'reminder', text: cap(rest || what.trim()), at }
  }
  const t = norm(said)
  // A tool by its name, at the start: the rest is what's said to it.
  let tool = null
  for (const x of tools) {
    for (const n of [x.name, ...(x.also || [])].map(norm).filter(Boolean)) {
      if ((t === n || t.startsWith(`${n} `)) && (!tool || n.length > tool.n.length)) tool = { id: x.id, name: x.name, n }
    }
  }
  if (tool) return { kind: 'tool', id: tool.id, name: tool.name, text: restAfter(said, tool.n.split(' ').length) }
  // An agent by its name, at the start: "<name>, …", "<name>: …", "hey <name>, …", "ask <name> to …",
  // "tell <name> to …", with "the" before it and "agent" after it said or not.
  const lead = /^\s*(?:(hey|hi|ok|okay)\s+)?(?:(ask|tell)\s+)?(?:the\s+)?/i.exec(said)
  const hey = !!lead[1]
  const verb = !!lead[2]
  const words = said.slice(lead[0].length).split(/\s+/).filter(Boolean)
  const bare = (w) => norm(w || '')
  const sepd = (w) => /[,:]$/.test(w || '')
  let best = null // { who, rest }
  const look = (id, chief, name) => {
    const n = norm(name)
    if (!n || n.split(' ').length > 4) return
    // How many of the words said it ("payments-api" is one word said, two matched).
    let k = 0
    for (let j = 1; j <= Math.min(words.length, 5) && !k; j++) if (norm(words.slice(0, j).join(' ')) === n) k = j
    if (!k) return
    // What comes after the name: a comma or colon on it, or on "agent" after it; "to" after ask or
    // tell; after "hey", nothing needed.
    let at = -1
    if (sepd(words[k - 1])) at = k
    else if (bare(words[k]) === 'agent' && sepd(words[k])) at = k + 1
    else if (verb && bare(words[k]) === 'to') at = k + 1
    else if (verb && bare(words[k]) === 'agent' && bare(words[k + 1]) === 'to') at = k + 2
    else if (hey) at = bare(words[k]) === 'agent' ? k + 1 : k
    const rest = at < 0 ? '' : words.slice(at).join(' ').replace(/^[\s,:.-]+/, '').trim()
    if (rest && (!best || k > best.k)) best = { who: { id, chief, name }, k, rest }
  }
  for (const a of agents) for (const n of a.names || []) look(a.id, !!a.chief, n)
  for (const n of CHIEF) look(agents.find((a) => a.chief)?.id || null, true, n)
  if (best?.who.chief) return { kind: 'chief', id: best.who.id, name: 'Chief of Staff', text: cap(best.rest), named: true }
  if (best) return { kind: 'agent', id: best.who.id, name: best.who.name, text: cap(best.rest) }
  return { kind: 'chief', id: null, name: 'Chief of Staff', text: said, named: false }
}

// Whether the words ask for a picture of the window, plainly: "take a screenshot", "screenshot this",
// "look at my screen", "a picture of this window", "what's on my screen". A screenshot only talked
// about ("the screenshot in this email", "I took a screenshot") isn't one. Even then the picture is
// shown in the box with the words, and goes only when you press Ask (src/ask/Ask.jsx).
export const wantsPicture = (text) => /\b(take|grab|get|send|attach|include|with)\s+(a\s+|the\s+)?(screen ?shot|picture|snapshot)\b|\bscreen ?shot\s+(this|it|that|the window|this window|my screen)\b|\b(screen ?shot|picture|snapshot|image)\s+of\s+(this|my)\s+(window|screen)\b|\blook(ing)?\s+at\s+(this|my)\s+(window|screen)\b|\bwhat(?:'?s|\s+is)\s+on\s+(this|my)\s+(window|screen)\b|\bsee\s+(this|my)\s+(window|screen)\b/i.test(String(text || ''))

// The words after the first n of them, without the comma or colon there.
function restAfter(said, n) {
  return cap(said.split(/\s+/).slice(n).join(' ').replace(/^[\s,:.-]+/, '').trim())
}

// The names an agent can be called by, from the fleet: its tab's name (unless it's a number) or its
// title, its project's folder, and its kind's name when no other agent running is of that kind.
// a: an agent as /api/fleet has it. kinds: how many agents of each kind are running.
export function names(a, kinds = {}) {
  if (a.chief) return CHIEF
  const out = []
  if (a.tab && !/^\d+$/.test(a.tab)) out.push(a.tab)
  else if (a.title) out.push(a.title)
  const project = String(a.worktree?.repo || a.cwd || '').split(/[\\/]/).filter(Boolean).pop()
  if (project) out.push(project)
  if (a.kindLabel && kinds[a.kind] === 1) out.push(a.kindLabel)
  return [...new Set(out.filter((n) => norm(n) && norm(n).split(' ').length <= 4))]
}

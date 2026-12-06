// Agents you add yourself (Settings › Agents & Models › Agents › Your Own Agents): any agent CLI by
// its name, the command that starts it, how its first message goes in, and, if it can, how it picks
// up its last conversation. Kept in your settings (config.json customAgents), each as
//   { kind: 'custom-kiro', name: 'Kiro', command: 'kiro-cli chat', firstMessage: 'last', flag: '', resume: '--resume' }
// and checked here, the same way in the app (as you type) and on the server (as it's saved, and as
// it's read back from the file, which you can edit by hand).
//
// The command is a program and its arguments, never a line for a shell: Bridge AI starts the
// program with each word as one argument (server/runtime/spawn.js quotes each for /bin/sh, the
// terminal's own shell never parses them), so each word may hold only letters, digits and
// _ @ + = : , . / - (nothing a shell would read as its own, in any shell: no quotes, spaces in a
// word, $, ;, |, &, <, >, `, \, *, ?, ~ past the start of the program's path, % or !). The first word is
// the program: a name looked for on your PATH, or its full path (/…, or ~/… in your home folder).
// firstMessage: how what you ask goes in. 'type' (typed into it once it's up, as Bridge AI does for
// agents that take nothing on their command line: works with any CLI), 'last' (its last argument),
// or 'flag' (after flag, as -p "…" or --prompt "…"). The message itself is one argument, made
// plain and never an option (spawn.js forCommandLine).
// resume: words added after the command's to go on with its last conversation in that folder
// (--resume, --continue), when Bridge AI starts it again after a restart or an update.

export const OWN = 'custom-'
export const isOwn = (kind) => typeof kind === 'string' && kind.startsWith(OWN)
export const KIND = /^custom-[a-z0-9][a-z0-9-]{0,39}$/
export const HOW = ['type', 'last', 'flag']
export const NAME_MAX = 40
const WORDS_MAX = 24
const WORD_MAX = 200
const SAFE = /^[\w@+=:,./-]+$/
const SAFE_CHAR = /[\w@+=:,./-]/
const PROGRAM = /^(~\/|\/)?[\w@+=:,./-]+$/
const WIN_PROGRAM = /^[A-Za-z]:[\\/][\w@+=:,.\\/-]+$/
const FLAG = /^--?[A-Za-z0-9][\w.-]*$/
// (Control characters and the ones nobody sees, as shared/plaintext.js takes them out.)
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu
const HAS_HIDDEN = new RegExp(HIDDEN.source, 'u')

const fail = (message, field) => Object.assign(new Error(message), { field })
export const words = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean)
// The first character in a word that can't be in it, as it's said: "&", a space, a quote.
const badIn = (w) => { const c = [...w].find((x) => !SAFE_CHAR.test(x)); return c === undefined ? null : c }
const said = (c) => (c === '"' || c === "'" || c === '`' ? 'Quotes' : c === '\\' ? 'A backslash' : `"${c}"`)
const NOT_A_SHELL = 'Bridge AI starts the program itself, each word one argument, never through a shell. For more than a program and its arguments, put the steps in a script and give its path here.'

// Its name as shown: plain, on one line, and short.
export const cleanName = (s) => String(s ?? '').replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim()

// The words of a command, checked: { program, args }. Throws with what's wrong, for the field it's in.
export function checkCommand(text, { win = false } = {}) {
  // (A tab or a line break is only space between words.)
  if (HAS_HIDDEN.test(String(text ?? '').replace(/[\t\r\n]/g, ' '))) throw fail('The command has a character in it that can\'t be seen: type it again', 'command')
  const w = words(text)
  if (!w.length) throw fail('Give the command that starts it, like kiro-cli chat', 'command')
  if (w.length > WORDS_MAX) throw fail(`That's more than ${WORDS_MAX} words: put them in a script and give its path`, 'command')
  const [program, ...args] = w
  for (const x of w) if (x.length > WORD_MAX) throw fail(`Each word of the command is at most ${WORD_MAX} characters`, 'command')
  const winPath = win && WIN_PROGRAM.test(program)
  if (!winPath) {
    const c = badIn(program.replace(/^~\//, ''))
    if (c !== null) throw fail(`${said(c)} can't be in the command. ${NOT_A_SHELL}`, 'command')
    if (!PROGRAM.test(program) || program.startsWith('-')) throw fail('The command starts with the program: a name on your PATH or a full path', 'command')
    if (program.includes('/') && !/^(~\/|\/)/.test(program)) throw fail(`Give the program's full path (/usr/local/bin/${program.split('/').pop()} or ~/bin/${program.split('/').pop()}), or only its name to find it on your PATH`, 'command')
    if (/(^|\/)\.\.?(\/|$)/.test(program.replace(/^~\//, '/'))) throw fail('Give the program\'s full path, without . or .. in it', 'command')
  }
  for (const a of args) {
    const c = badIn(a)
    if (c !== null) throw fail(`${said(c)} can't be in the command. ${NOT_A_SHELL}`, 'command')
  }
  return { program, args }
}

// The words that pick up its last conversation, checked (none: it can't).
export function checkResume(text) {
  const w = words(text)
  if (w.length > 8) throw fail('Resuming takes at most 8 words, added after the command', 'resume')
  for (const a of w) {
    const c = badIn(a)
    if (c !== null) throw fail(`${said(c)} can't be in how it resumes: these are words added to its command, as --resume or --continue`, 'resume')
    if (a.length > WORD_MAX) throw fail(`Each word is at most ${WORD_MAX} characters`, 'resume')
  }
  return w
}

// A kind for a new one, from its name: custom-kiro, or custom-kiro-2 when that's taken.
export function kindFor(name, kinds = []) {
  const slug = cleanName(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') || 'agent'
  const taken = new Set(kinds)
  let k = `${OWN}${slug}`
  for (let n = 2; taken.has(k); n++) k = `${OWN}${slug}-${n}`
  return k
}

// One agent as you gave it, checked: the def to keep, or an error saying what's wrong (err.field:
// name, command, flag or resume). taken: the names of the agents there are already (the built-in
// ones and your others), which it can't have too; kinds: their kinds. kind: the one it has, when
// it's changed rather than added. win: on Windows (a program's path may start C:\).
export function checkOwn(x, { taken = [], kinds = [], kind = null, win = false } = {}) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw fail('Give it a name and the command that starts it', 'name')
  const name = cleanName(x.name)
  if (!name) throw fail('Give it a name', 'name')
  if ([...name].length > NAME_MAX) throw fail(`Keep its name to ${NAME_MAX} characters`, 'name')
  if (taken.some((t) => String(t).toLowerCase() === name.toLowerCase())) throw fail(`There's an agent called ${name} already: give this one another name`, 'name')
  const { program, args } = checkCommand(x.command, { win })
  const firstMessage = HOW.includes(x.firstMessage) ? x.firstMessage : 'type'
  const flag = String(x.flag ?? '').trim()
  if (firstMessage === 'flag' && !FLAG.test(flag)) throw fail('Give the flag its first message goes after: one word starting with -, like -p or --prompt', 'flag')
  const resume = checkResume(x.resume)
  if (kind != null && !KIND.test(String(kind))) throw fail('That isn\'t one of your own agents', 'name')
  const k = kind || kindFor(name, kinds)
  return { kind: k, name, command: [program, ...args].join(' '), firstMessage, flag: firstMessage === 'flag' ? flag : '', resume: resume.join(' ') }
}

// How it's started: the program, the arguments for a fresh start (with its first message as it
// takes one; prompt: that message, already made safe for a command line), and for starting it again.
export function partsOf(def) {
  const [program, ...args] = words(def.command)
  const resume = words(def.resume)
  const start = (prompt) => [...args, ...(prompt && def.firstMessage === 'last' ? [prompt] : prompt && def.firstMessage === 'flag' ? [def.flag, prompt] : [])]
  return { program, args, start, again: resume.length ? [...args, ...resume] : null, promptArg: def.firstMessage === 'last' || def.firstMessage === 'flag' }
}

// The list in your settings: the ones that can be used, and what's wrong with any that can't (one
// typed into config.json by hand, say), so Settings can say so rather than leave it out unsaid.
export function readOwn(list, { builtIn = [], win = false } = {}) {
  const out = []
  const problems = []
  if (list != null && !Array.isArray(list)) return { agents: out, problems: ['customAgents in your settings isn\'t a list, so none of your own agents could be read'] }
  for (const x of (list || []).slice(0, 50)) {
    const k = x && typeof x === 'object' ? String(x.kind || '') : ''
    try {
      if (!KIND.test(k)) throw new Error('its kind isn\'t custom- and a short name')
      if (out.some((y) => y.kind === k)) throw new Error(`there's another with the kind ${k}`)
      out.push(checkOwn(x, { taken: [...builtIn, ...out.map((y) => y.name)], kind: k, win }))
    } catch (e) {
      problems.push(`${cleanName(x?.name) || k || 'One of your own agents'} was left out: ${e.message}`)
    }
  }
  return { agents: out, problems }
}

// As you'd type it in a terminal, to show: each word as it is (none needs quoting), and the first
// message quoted.
export function lineOf(def, { prompt = null, again = false } = {}) {
  const p = partsOf(def)
  const quote = (s) => (SAFE.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`)
  return [p.program, ...(again && p.again ? p.again : p.start(prompt))].map(quote).join(' ')
}

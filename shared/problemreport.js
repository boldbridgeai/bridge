// Report this's details, written one way and checked the same way: by the app (server/crashes.js
// problemReport, from server/failures.js codes) and by the crash server (counts/worker.js, over what
// arrives, from an app of any version or a fork). Built from a list of what's known to say nothing of
// anyone; everything else is left out, not cleaned: an error's own words can hold a meeting's title,
// a file's name, what an agent or a model said, and what could be personal can't be listed.
// What's kept of a failure, each time it happened:
//   where: the route, as the code names it (POST /api/meetings/:id/merge), never the address asked;
//   an HTTP status; errno and ERR_ codes, a signal, an OSStatus, an error's kind (TypeError);
//   an exit code; Node's or Electron's version;
//   the kind of raw text it had (shared/failures.js RAW: errno, http, network…) and what that means,
//     in Bridge AI's own fixed words (MEANINGS);
//   up to three places in Bridge AI's own code: <app>/<its folder>/<file>:<line>:<column> (function).
import { RAW, MEANINGS } from './failures.js'

// ---------- Codes ----------
export const ERRNO = /\bE(?:NOENT|ACCES|PERM|EXIST|NOTDIR|ISDIR|NOTEMPTY|BUSY|MFILE|NFILE|NOSPC|DQUOT|FBIG|ROFS|XDEV|PIPE|CONNREFUSED|CONNRESET|CONNABORTED|TIMEDOUT|HOSTUNREACH|NETUNREACH|NETDOWN|NOTFOUND|AI_AGAIN|AI_NONAME|ADDRINUSE|ADDRNOTAVAIL|NOMEM|INVAL|NOTCONN|PROTO|CANCELED|AGAIN|NOTSUP|NOSYS|LOOP|NAMETOOLONG|BADF|SPIPE|IO|NXIO|2BIG|NOEXEC|SRCH|INTR|CHILD|DEADLK|ALREADY|INPROGRESS|MSGSIZE|PROTONOSUPPORT|AFNOSUPPORT|NOBUFS|ISCONN|SHUTDOWN|TOOMANYREFS|HOSTDOWN|STALE|NOLCK|OVERFLOW|ILSEQ)\b/g
export const ERR_CODE = /\bERR_[A-Z][A-Z0-9_]{2,60}\b/g
export const SIGNAL = /\bSIG(?:SEGV|ABRT|BUS|ILL|TRAP|KILL|TERM|INT|HUP|PIPE|FPE|QUIT|USR1|USR2|XCPU|XFSZ|SYS)\b/g
export const ERROR_NAME = /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|EvalError|URIError|AggregateError|DOMException|AbortError|TimeoutError|NotAllowedError|NotFoundError|NotReadableError|OverconstrainedError|SecurityError|InvalidStateError)\b/g
const WHOLE = [ERRNO, ERR_CODE, SIGNAL, ERROR_NAME, /OSStatus -\d{2,6}/].map((re) => new RegExp(`^(?:${re.source})$`))
// A code on its own, as one of those.
export const isCode = (c) => typeof c === 'string' && c.length <= 64 && WHOLE.some((re) => re.test(c))

// ---------- Each field, as what it's known to be ----------
export const ROUTE = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/[\w/:.*()?|^$\\[\]+-]{0,160}$/
export const FRAME = /^<app>\/(?:server|shared|desktop|src|bin|scripts|counts|relay|public)(?:\/[\w-][\w.-]{0,80}){1,6}\.(?:m?js|cjs|jsx):\d{1,6}:\d{1,6}(?: \([\w$.<>[\]]{1,80}\))?$/
export const RUNTIME = /^(?:Node\.js|Electron) v\d{1,3}\.\d{1,3}\.\d{1,3}$/
const KINDS = new Set(RAW.map(([kind]) => kind))
const int = (n, lo, hi) => (Number.isInteger(n) && n >= lo && n <= hi ? n : null)
const STATUS = /^status ([1-5]\d\d)$/
const EXIT = /^exit (-?\d{1,5})$/
// One token of a codes line, kept as it is or left out.
function token(x) {
  if (typeof x !== 'string') return null
  if (ROUTE.test(x) || STATUS.test(x) || EXIT.test(x) || RUNTIME.test(x) || isCode(x)) return x
  const k = /^([a-z]{2,10})(?:: (.{1,100}))?$/.exec(x)
  if (k && KINDS.has(k[1])) return k[2] && MEANINGS.has(k[2]) ? x : k[1]
  return null
}

// One time a failure happened ({ times, codes }: server/failures.js recent), as lines: its codes on
// one, then where in Bridge AI's own code, a line each. Only what each field is known to be.
export function entryLines(x) {
  const k = x?.codes || {}
  const status = int(k.status, 100, 599)
  const exit = int(k.exit, -99999, 99999)
  const first = [
    k.where,
    status != null ? `status ${status}` : null,
    ...[].concat(k.codes || []).slice(0, 8),
    exit != null ? `exit ${exit}` : null,
    k.runtime,
    typeof k.kind === 'string' ? (typeof k.said === 'string' ? `${k.kind}: ${k.said}` : k.kind) : null,
  ].map(token).filter(Boolean)
  const times = int(x?.times, 1, 1e6)
  return [
    `${first.length ? first.join(', ') : 'no codes'}${times > 1 ? ` (${times} times)` : ''}`,
    ...[].concat(k.frames || []).filter((f) => typeof f === 'string' && FRAME.test(f)).slice(0, 3).map((f) => `  at ${f}`),
  ]
}

// ---------- The details, whole ----------
const CHANNEL = { stable: 'Stable', early: 'Early Access', nightly: 'Nightly' }
export const EACH = 'Each time in the last ten minutes, as codes:'
export const NONE = 'Nothing else was kept for it in the last ten minutes.'
// about: { version, install, channel, tester, system, chip, arch }; entries: [{ times, codes }].
export function details(cause, words, about = {}, entries = []) {
  const lines = entries.slice(-3).flatMap(entryLines)
  return [
    `Cause: ${cause}`,
    `What it is: ${words}`,
    `Bridge AI: ${about.version || 'unknown'} (${about.install}, ${CHANNEL[about.channel] || 'Stable'}${about.tester ? `, tester ${about.tester}` : ''})`,
    `System: ${[about.system, about.chip].filter(Boolean).join(', ') || 'unknown'} (${about.arch})`,
    '',
    lines.length ? EACH : NONE,
    ...lines.map((l) => `  ${l}`),
  ].join('\n')
}

// What arrives, checked (counts/worker.js): the cause and its words as the list says them, the
// version line from the report's own checked fields, the system line only in the shapes the app
// writes it (else unknown), and each codes line and place in the code token by token. Any other
// line, or token, is left out. r: { cause, app, install, channel, tester, arch }, checked already.
const SYSTEM = /^System: (?:(?:macOS|Windows|Ubuntu|Debian|Fedora|Arch|Linuxmint|Pop|Manjaro|Opensuse[\w-]{0,12}|Rhel|Centos|Rocky|Almalinux|Alpine|Nixos|Gentoo|Kali|Zorin|Endeavouros|Elementary|Linux|mac|windows|linux)(?: [\d.]{1,12})?(?: \(\d{1,6}\))?(?: \(under Rosetta\)| \(emulated\)| \(in Docker\))?(?:, (?:Apple M\d{1,2}(?: Pro| Max| Ultra)?|Intel Core Ultra \d|Intel Core i\d|Intel Xeon|Intel, other|AMD Ryzen \d|AMD EPYC|AMD, other|Qualcomm Snapdragon|Arm, other|other))?|unknown) \((?:arm64|x64|ia32|arm|other|unknown)\)$/
export function checkDetails(text, words, r = {}) {
  const lines = String(text || '').split('\n')
  const system = lines.find((l) => l.startsWith('System: '))
  const out = [
    `Cause: ${r.cause}`,
    `What it is: ${words}`,
    `Bridge AI: ${r.app || 'unknown'} (${r.install || 'unknown'}, ${CHANNEL[r.channel] || 'Stable'}${r.tester ? `, tester ${r.tester}` : ''})`,
    system && SYSTEM.test(system) ? system : `System: unknown (${r.arch || 'unknown'})`,
    '',
  ]
  const kept = []
  let frames = 0 // since the last codes line: three at most
  for (const l of lines) {
    const frame = /^ {4}at (.+)$/.exec(l)
    if (frame) { if (FRAME.test(frame[1]) && kept.length && frames < 3) { kept.push(l); frames++ } continue }
    const one = /^ {2}(\S.*)$/.exec(l)
    if (!one) continue
    const m = /^(.*?)(?: \((\d{1,6}) times\))?$/.exec(one[1])
    const tokens = m[1] === 'no codes' ? [] : m[1].split(', ').map(token).filter(Boolean)
    frames = 0
    kept.push(`  ${tokens.length ? tokens.join(', ') : 'no codes'}${Number(m[2]) > 1 ? ` (${Number(m[2])} times)` : ''}`)
    if (kept.filter((x) => !x.startsWith('    ')).length > 3) { kept.pop(); break }
  }
  out.push(kept.length ? EACH : NONE, ...kept)
  return out.join('\n')
}

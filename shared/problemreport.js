// Report this's details, written one way and checked the same way: by the app (server/crashes.js
// problemReport, from server/failures.js codes) and by the crash server (counts/worker.js, over what
// arrives, from an app of any version or a fork). Built from a list of what's known to say nothing of
// anyone; everything else is left out, not cleaned: an error's own words can hold a meeting's title,
// a file's name, what an agent or a model said, and what could be personal can't be listed.
// What's kept of a failure, each time it happened:
//   where: the route, as the code names it (POST /api/meetings/:id/merge), never the address asked;
//   an HTTP status; errno codes, the ERR_ codes Node defines and the app's own, a signal, an
//     OSStatus, an error's kind (TypeError); an exit code; Node's or Electron's version;
//   the kind of raw text it had (shared/failures.js RAW: errno, http, network…) and what that means,
//     in Bridge AI's own fixed words (MEANINGS);
//   up to three places in Bridge AI's own code: <app>/<its folder>/<file>:<line>:<column>.
// The crash server holds routes and places to the app's own (shared/appmap.json: its routes' templates
// and its source files, as scripts/appmap.mjs lists them at each release).
import { RAW, MEANINGS } from './failures.js'
import APPMAP from './appmap.json' with { type: 'json' }

// ---------- Codes ----------
export const ERRNO = /\bE(?:NOENT|ACCES|PERM|EXIST|NOTDIR|ISDIR|NOTEMPTY|BUSY|MFILE|NFILE|NOSPC|DQUOT|FBIG|ROFS|XDEV|PIPE|CONNREFUSED|CONNRESET|CONNABORTED|TIMEDOUT|HOSTUNREACH|NETUNREACH|NETDOWN|NOTFOUND|AI_AGAIN|AI_NONAME|ADDRINUSE|ADDRNOTAVAIL|NOMEM|INVAL|NOTCONN|PROTO|CANCELED|AGAIN|NOTSUP|NOSYS|LOOP|NAMETOOLONG|BADF|SPIPE|IO|NXIO|2BIG|NOEXEC|SRCH|INTR|CHILD|DEADLK|ALREADY|INPROGRESS|MSGSIZE|PROTONOSUPPORT|AFNOSUPPORT|NOBUFS|ISCONN|SHUTDOWN|TOOMANYREFS|HOSTDOWN|STALE|NOLCK|OVERFLOW|ILSEQ)\b/
export const SIGNAL = /\bSIG(?:SEGV|ABRT|BUS|ILL|TRAP|KILL|TERM|INT|HUP|PIPE|FPE|QUIT|USR1|USR2|XCPU|XFSZ|SYS)\b/
export const ERROR_NAME = /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|EvalError|URIError|AggregateError|DOMException|AbortError|TimeoutError|NotAllowedError|NotFoundError|NotReadableError|OverconstrainedError|SecurityError|InvalidStateError)\b/
const ERR_CODES = new Set(APPMAP.errCodes)
const WHOLE = [ERRNO, SIGNAL, ERROR_NAME, /OSStatus -\d{2,6}/].map((re) => new RegExp(`^(?:${re.source})$`))
// A code on its own, as one of those: an ERR_ one only when Node defines it or the app is its own.
export const isCode = (c) => typeof c === 'string' && c.length <= 64 && (ERR_CODES.has(c) || WHOLE.some((re) => re.test(c)))

// ---------- Each field, as what it's known to be ----------
// A route's template as the app registers them: lowercase parts, :params and *rest (never an address).
export const ROUTE = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) (\/(?:[a-z0-9_-]{1,40}|:[a-zA-Z]{1,30}|\*[a-zA-Z]{1,30})(?:\/(?:[a-z0-9_.-]{1,40}|:[a-zA-Z]{1,30}\??|\*[a-zA-Z]{1,30})){0,12}\/?)$/
// A place in Bridge AI's own code: its file from the app's folder, line and column; no function name.
export const FRAME = /^<app>\/((?:server|shared|desktop|bin|src)(?:\/[\w-][\w.-]{0,80}){1,6}\.(?:m?js|cjs|jsx)):\d{1,6}:\d{1,6}$/
export const RUNTIME = /^(?:Node\.js|Electron) v\d{1,3}\.\d{1,3}\.\d{1,3}$/
const KINDS = new Set(RAW.map(([kind]) => kind))
const int = (n, lo, hi) => (Number.isInteger(n) && n >= lo && n <= hi ? n : null)
const STATUS = /^status ([1-5]\d\d)$/
const EXIT = /^exit (-?\d{1,5})$/
// The app's own routes and files (appmap.json), for the crash server: { routes, files } as Sets, or
// null for the shape alone (the app, which writes only its own).
const OWN = { routes: new Set(APPMAP.routes), files: new Set(APPMAP.files) }
// One token of a codes line, kept as it is or left out.
function token(x, own = null) {
  if (typeof x !== 'string') return null
  const route = ROUTE.exec(x)
  if (route) return !own || own.routes.has(route[1]) ? x : null
  if (STATUS.test(x) || EXIT.test(x) || RUNTIME.test(x) || isCode(x)) return x
  const k = /^([a-z]{2,10})(?:: (.{1,100}))?$/.exec(x)
  if (k && KINDS.has(k[1])) return k[2] && MEANINGS.has(k[2]) ? x : k[1]
  return null
}
const frame = (f, own = null) => { const m = FRAME.exec(typeof f === 'string' ? f : ''); return m && (!own || own.files.has(m[1])) ? f : null }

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
  ].map((t) => token(t)).filter(Boolean)
  const times = int(x?.times, 1, 1e6)
  return [
    `${first.length ? first.join(', ') : 'no codes'}${times > 1 ? ` (${times} times)` : ''}`,
    ...[].concat(k.frames || []).map((f) => frame(f)).filter(Boolean).slice(0, 3).map((f) => `  at ${f}`),
  ]
}

// ---------- The details, whole ----------
const CHANNEL = { stable: 'Stable', early: 'Early Access', nightly: 'Nightly' }
export const EACH = 'Each time in the last ten minutes, as codes:'
export const NONE = 'Nothing else was kept for it in the last ten minutes.'
// about: { version, install, channel, system, chip, arch }; entries: [{ times, codes }]. (A tester's
// name goes in the report's own tester field, never in its details.)
export function details(cause, words, about = {}, entries = []) {
  const lines = entries.slice(-3).flatMap(entryLines)
  return [
    `Cause: ${cause}`,
    `What it is: ${words}`,
    `Bridge AI: ${about.version || 'unknown'} (${about.install}, ${CHANNEL[about.channel] || 'Stable'})`,
    `System: ${[about.system, about.chip].filter(Boolean).join(', ') || 'unknown'} (${about.arch})`,
    '',
    lines.length ? EACH : NONE,
    ...lines.map((l) => `  ${l}`),
  ].join('\n')
}

// What arrives, checked (counts/worker.js): the cause and its words as the list says them, the
// version line from the report's own checked fields, the system line only in the shapes the app
// writes it (else unknown), and each codes line and place in the code token by token, a route and
// a place only when they're the app's own (appmap.json). Any other line, or token, is left out.
// r: { cause, app, install, channel, arch }, checked already.
const SYSTEM = /^System: (?:(?:macOS|Windows|Ubuntu|Debian|Fedora|Arch|Linuxmint|Pop|Manjaro|Opensuse[\w-]{0,12}|Rhel|Centos|Rocky|Almalinux|Alpine|Nixos|Gentoo|Kali|Zorin|Endeavouros|Elementary|Linux|mac|windows|linux)(?: [\d.]{1,12})?(?: \(\d{1,6}\))?(?: \(under Rosetta\)| \(emulated\)| \(in Docker\))?(?:, (?:Apple M\d{1,2}(?: Pro| Max| Ultra)?|Intel Core Ultra \d|Intel Core i\d|Intel Xeon|Intel, other|AMD Ryzen \d|AMD EPYC|AMD, other|Qualcomm Snapdragon|Arm, other|other))?|unknown) \((?:arm64|x64|ia32|arm|other|unknown)\)$/
export function checkDetails(text, words, r = {}) {
  const lines = String(text || '').slice(0, 8000).split('\n')
  const system = lines.find((l) => l.startsWith('System: '))
  const out = [
    `Cause: ${r.cause}`,
    `What it is: ${words}`,
    `Bridge AI: ${r.app || 'unknown'} (${r.install || 'unknown'}, ${CHANNEL[r.channel] || 'Stable'})`,
    system && SYSTEM.test(system) ? system : `System: unknown (${r.arch || 'unknown'})`,
    '',
  ]
  const kept = []
  let frames = 0 // since the last codes line: three at most
  for (const l of lines) {
    const at = /^ {4}at (.+)$/.exec(l)
    if (at) { if (kept.length && frames < 3 && frame(at[1], OWN)) { kept.push(`    at ${at[1]}`); frames++ } continue }
    const one = /^ {2}(\S.*)$/.exec(l)
    if (!one) continue
    const m = /^(.*?)(?: \((\d{1,6}) times\))?$/.exec(one[1])
    const tokens = m[1] === 'no codes' ? [] : m[1].split(', ').map((t) => token(t, OWN)).filter(Boolean)
    frames = 0
    kept.push(`  ${tokens.length ? tokens.join(', ') : 'no codes'}${Number(m[2]) > 1 ? ` (${Number(m[2])} times)` : ''}`)
    if (kept.filter((x) => !x.startsWith('    ')).length > 3) { kept.pop(); break }
  }
  out.push(kept.length ? EACH : NONE, ...kept)
  return out.join('\n')
}

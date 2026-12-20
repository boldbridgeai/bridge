// A failure people see, said in plain words, with its cause. One place, used by every way an error
// reaches the window: the server's answers (server/failures.js, each failed answer as it goes), the
// page's own requests (src/api.js) and what the page says itself (src/components/ReportThis.jsx). Raw
// technical text (an exception's own words, a stack, what a process wrote, Node's or Electron's
// version line, an HTTP status or body, an errno code) never reaches people: what it means does,
// and what to do. The text itself never goes anywhere: the log has its codes (server/failures.js).
// A cause is fail.<area>.<reason>, from a closed list: the counters named so in
// shared/telemetry-schema.json, counted in the usage stats (only while those are on) and sent with
// Report this (only when someone clicks Send).
import { placeEn } from './places.js'

// What raw text looks like, each with the kind of thing it says. Checked against every error shown
// (test/suites/field-failures.mjs), so a pattern added here is one the tests hold the app to.
export const RAW = [
  ['stack', /(?:^|\n)\s*at\s+(?:async\s+)?(?:[\w$.<>[\]]+\s+)?\(?(?:file:|node:|https?:|\/|[A-Za-z]:\\|<anonymous>)[^\n]*?:\d+(?::\d+)?\)?/],
  ['stack', /Traceback \(most recent call last\)|\bat line \d+, column \d+/],
  ['runtime', /\b(?:Node\.js|Electron|Chrome|V8) v\d+\.\d+/],
  ['code', /(?<![\w$])(?:Uncaught\s+)?(?:TypeError|ReferenceError|SyntaxError|RangeError|EvalError|URIError|AggregateError|InternalError|DOMException|AbortError|TimeoutError|NotAllowedError|NotFoundError|NotReadableError|OverconstrainedError|SecurityError|InvalidStateError|NotSupportedError|UnknownError)\b/],
  ['code', /^(?:Uncaught\s+)?[A-Z]?[A-Za-z]*Error: |\bError invoking remote method\b|\[object (?:Object|Error|Response|Promise|Event)\]|\bundefined\b|\bNaN\b/],
  ['code', /\b[A-Za-z_][\w.]{0,80}\(\) failed\b|\b[a-z]{1,40}_[a-z_]{1,60}\s+failed\b|\b(?:error|status|OSStatus)\s+-\d{2,}\b/],
  ['code', /Cannot read propert(?:y|ies) of|Cannot set propert(?:y|ies) of|\bis not a function\b|\bis not defined\b|\bis not iterable\b|\bis not a constructor\b|Unexpected token|Unexpected end of (?:JSON|input)|is not valid JSON|in JSON at position|Maximum call stack/],
  ['errno', /\bE(?:NOENT|ACCES|PERM|EXIST|NOTDIR|ISDIR|NOTEMPTY|BUSY|MFILE|NFILE|NOSPC|ROFS|XDEV|PIPE|CONNREFUSED|CONNRESET|CONNABORTED|TIMEDOUT|HOSTUNREACH|NETUNREACH|NETDOWN|NOTFOUND|AI_AGAIN|AI_NONAME|ADDRINUSE|ADDRNOTAVAIL|NOMEM|INVAL|NOTCONN|PROTO|CANCELED|LOOP|NAMETOOLONG|NOTSUP|OPNOTSUPP|BADF|2BIG|FBIG|DQUOT|IO|NOEXEC|NOSYS|SRCH|CHILD|SHUTDOWN|NOBUFS|MSGSIZE|PROTONOSUPPORT)\b/],
  ['errno', /\bERR_[A-Z][A-Z0-9_]{3,}\b|\bUV_[A-Z]+\b|\berrno\b|\bsyscall\b/],
  ['errno', /\b(?:no such file or directory|permission denied|operation not permitted|not a directory|illegal operation on a directory|file exists|directory not empty|resource busy or locked|too many open files|no space left on device|read-only file system|connection refused|connection reset by peer|broken pipe|address already in use|command not found|exec format error|bad CPU type)\b/i],
  ['http', /\bHTTP(?:\/[\d.]+)?\s*[1-5]\d\d\b|\b(?:status(?:\s+code)?|answered|returned|responded(?:\s+with)?|said)\s*:?\s*[1-5]\d\d\b(?!\s*(?:MB|GB|KB|words|minutes|seconds|ms|px|%|results|items|files|lines|messages|tokens))/i],
  ['http', /(?:\(\s*)?\b[1-5]\d\d(?:\s*\))?\s+(?:Bad Request|Unauthorized|Payment Required|Forbidden|Not Found|Method Not Allowed|Not Acceptable|Request Timeout|Conflict|Gone|Payload Too Large|Unprocessable|Too Many Requests|Internal Server Error|Not Implemented|Bad Gateway|Service Unavailable|Gateway Time-?out)\b/i],
  ['body', /^\s*[{[]\s*["{[]|<!doctype\s+html|<html[\s>]|<\/?(?:head|body|title|pre|h1)>|\bCannot (?:GET|POST|PUT|DELETE|PATCH) \//i],
  ['body', /\b[a-z]{1,30}(?:_[a-z]{1,30}){0,6}_(?:error|exceeded)\b|\binvalid_api_key\b|\binsufficient_quota\b|\binvalid x-api-key\b/],
  ['network', /\bFailed to fetch\b|\bLoad failed\b|\bNetworkError when attempting\b|\bfetch failed\b|\bsocket hang up\b|\bgetaddrinfo\b|\bnet::ERR_|\bThe network connection was lost\b|\bA server with the specified hostname could not be found\b/i],
  ['network', /\bcurl: \(\d+\)|\bCould not resolve host\b|\bSSL certificate problem\b/i],
  ['network', /\b(?:The|This) operation was aborted\b|\bsignal is aborted\b|\buser aborted a request\b|\bThe request timed out\b|\bThe operation timed out\b/i],
  ['media', /\bnot allowed by the user agent or the platform\b|\bPermission (?:denied|dismissed) by (?:system|user)\b|\bRequested device not found\b|\bCould not start (?:audio|video) source\b|\bDevice in use\b|\bStarting (?:audio|video)(?:input)? failed\b/i],
  ['exit', /\b(?:exited|exit(?:ed)? with|ended with)\s+(?:code|status)\s+-?\d+|\bexit (?:code|status) -?\d+|\bkilled by signal\b|\bSIG(?:SEGV|ABRT|BUS|ILL|TRAP|KILL|TERM|INT|HUP|PIPE|FPE)\b|\bcore dumped\b/i],
  ['exit', /\bCommand failed:|\bspawn\s+\S+\s+E[A-Z]+\b|\bspawnSync\b|\bchild process\b/],
  ['native', /\bdyld\b|\bdlopen\(|Symbol not found|Library not loaded|image not found|libc\+\+abi|terminate called|\bbad_alloc\b|Segmentation fault|\bGLIBC_\d|\.(?:dylib|so|dll)\b.{0,200}\b(?:not found|cannot open|could not be found)|\bProtobuf\b|\bonnxruntime\b/i],
]
// What's read of any text: raw text shows near its start, and reading more costs time (a service
// can send back megabytes).
const TEXT_MAX = 4096
// The first kind of raw text in s ('stack', 'http'…), or null: what's there reads as words.
export function rawIn(s) {
  const t = String(s ?? '').slice(0, TEXT_MAX)
  if (!t.trim()) return null
  for (const [kind, re] of RAW) if (re.test(t)) return kind
  return null
}
const at = (t) => {
  let first = null
  for (const [kind, re] of RAW) { const m = re.exec(t); if (m && (first == null || m.index < first.index)) first = { index: m.index + (m[0].length - m[0].trimStart().length), kind, text: m[0] } }
  return first
}

// What raw text means, said as the end of a sentence ("Couldn't save the notes: <this>") and on its
// own, with what to do. where: 'server' (the page couldn't reach Bridge AI on this computer),
// 'computer' (through a phone or another of your devices: your computer), or null (anything else).
// fixed: only Bridge AI's own words, nothing from t in them (no program's name), for Report this.
const TEXT = (t) => String(t ?? '').slice(0, TEXT_MAX)
const MEDIA = /^(?:NotAllowedError|NotFoundError|NotReadableError|OverconstrainedError|SecurityError|AbortError)$/
export function meaningOf(t, { where = null, status = null, name = null, fixed = false } = {}) {
  const s = TEXT(t)
  if (MEDIA.test(String(name)) && name !== 'AbortError' && /microphone|camera|audio|video|device|permission|not allowed|user agent|source|constraint/i.test(s)) return mediaMeaning(`${name} ${s}`)
  const program = fixed ? null : /\bspawn\s+(\S+)\s+ENOENT\b/.exec(s)?.[1]?.split(/[\\/]/).pop()?.replace(/["'`]/g, '').slice(0, 40)
  const http = Number(/\b(?:HTTP(?:\/[\d.]+)?|status(?:\s+code)?|answered|returned|responded(?:\s+with)?|said)\s*:?\s*([1-5]\d\d)\b/i.exec(s)?.[1] || /\b([1-5]\d\d)\)?\s+(?:Bad|Unauthorized|Forbidden|Not Found|Too Many|Internal|Bad Gateway|Service Unavailable|Gateway)/i.exec(s)?.[1] || status || 0)
  if (program) return [`${program} isn't installed here, or Bridge AI can't find it`, `Install it, or check ${placeEn('agents')}, and try again.`]
  if (has(s, 'network') || /ECONNREFUSED|ECONNRESET|ECONNABORTED|EHOSTUNREACH|ENETUNREACH|ENETDOWN|ENOTFOUND|EAI_AGAIN|EAI_NONAME|ENOTCONN|EPIPE|connection refused|connection reset|broken pipe/i.test(s)) {
    if (/\b(?:aborted|timed out)\b/i.test(s) && !/Failed to fetch|Load failed|NetworkError|fetch failed/i.test(s)) return ['it took too long to answer', 'Try again.']
    if (where === 'server') return ['Bridge AI isn\'t answering on this computer', 'If it\'s starting, wait a moment; if not, quit Bridge AI and open it again.']
    if (where === 'computer') return ['your computer isn\'t answering', 'Check that it\'s on and Bridge AI is open there, then try again.']
    return ['it couldn\'t connect', 'Check the internet connection and try again.']
  }
  if (/ETIMEDOUT|timed? ?out|TimeoutError/i.test(s)) return ['it took too long to answer', 'Try again.']
  if (/ENOSPC|EDQUOT|EFBIG|no space left/i.test(s)) return ['the disk is full', 'Free up some space and try again.']
  if (/ENOMEM|bad_alloc|out of memory|Allocation failed/i.test(s)) return ['this computer ran out of memory', 'Close some apps and try again.']
  if (/EADDRINUSE|address already in use/i.test(s)) return ['another app is using the port Bridge AI needs', 'Quit that app, then open Bridge AI again.']
  if (/EMFILE|ENFILE|too many open files/i.test(s)) return ['too many files are open at once', 'Quit Bridge AI and open it again.']
  if (/EACCES|EPERM|EROFS|permission denied|operation not permitted|read-only file system/i.test(s)) return ['Bridge AI isn\'t allowed to open a file or folder it needs', 'Check that it may use that folder (on a Mac: System Settings › Privacy & Security), and try again.']
  if (/ENOENT|ENOTDIR|no such file|not a directory/i.test(s)) return ['a file or folder it needs isn\'t there', 'Check that it\'s still there, and try again.']
  if (/EEXIST|ENOTEMPTY|file exists|directory not empty/i.test(s)) return ['something with that name is already there', 'Pick another name and try again.']
  if (/EBUSY|resource busy/i.test(s)) return ['a file it needs is in use by another app', 'Close it there and try again.']
  if (has(s, 'media')) return mediaMeaning(s)
  if (http === 401 || http === 403 || /authentication_error|permission_error|invalid_api_key|invalid x-api-key|\bunauthori[sz]ed\b/i.test(s)) return ['a sign-in or key it needs wasn\'t accepted', 'Sign in again, or check the key, and try again.']
  if (/rate_limit_(?:error|exceeded)|insufficient_quota|quota_exceeded|resource_exhausted|\brate limit/i.test(s)) return ['it\'s at a usage limit for now', 'Wait a little and try again.']
  if (/overloaded_error|\boverloaded\b/i.test(s)) return ['the service is too busy right now', 'Try again in a minute.']
  if (http === 404) return ['what it asked for isn\'t there any more', 'Refresh and try again.']
  if (http === 408 || http === 504) return ['it took too long to answer', 'Try again.']
  if (http === 413) return ['that\'s too big to send', 'Try something smaller.']
  if (http === 429) return ['it\'s at a usage limit for now', 'Wait a little and try again.']
  if (http >= 500) return where === 'server' || where === 'computer' ? ['Bridge AI had a problem doing that', 'Try again. If it keeps happening, report it.'] : ['the service it asked had a problem', 'Try again in a minute.']
  if (http >= 400) return ['the request was turned down', 'Try again. If it keeps happening, report it.']
  if (/\bexec format error|bad CPU type|wrong ELF class|incompatible architecture/i.test(s)) return ['a program it needs is built for another kind of computer', 'Install Bridge AI again from boldbridge.ai.']
  if (has(s, 'native')) return ['a part of Bridge AI couldn\'t run on this computer', 'Quit Bridge AI and open it again. If it keeps happening, report it.']
  if (has(s, 'exit')) return ['a program it started stopped unexpectedly', 'Try again. If it keeps happening, report it.']
  return ['Bridge AI hit a problem of its own', 'Try again. If it keeps happening, report it.']
}
const has = (s, kind) => RAW.some(([k, re]) => k === kind && re.test(s))
function mediaMeaning(s) {
  if (/not found|NotFoundError|OverconstrainedError/i.test(s)) return ['no microphone or camera was found', 'Connect one and try again.']
  if (/in use|NotReadableError|Could not start|Starting .* failed/i.test(s)) return ['the microphone or camera is in use by another app', 'Close that app and try again.']
  return ['the microphone or camera isn\'t allowed', 'Allow it for Bridge AI (on a Mac: System Settings › Privacy & Security) and try again.']
}
// What each of those says, as said (its first part): the fixed words Report this may carry with a
// failure's codes, and the only ones the crash server keeps (shared/problemreport.js). Every one
// above is here (test/suites/field-failures.mjs reads them from this file).
export const MEANINGS = new Set([
  'it took too long to answer', 'Bridge AI isn\'t answering on this computer', 'your computer isn\'t answering', 'it couldn\'t connect',
  'the disk is full', 'this computer ran out of memory', 'another app is using the port Bridge AI needs', 'too many files are open at once',
  'Bridge AI isn\'t allowed to open a file or folder it needs', 'a file or folder it needs isn\'t there', 'something with that name is already there',
  'a file it needs is in use by another app', 'a sign-in or key it needs wasn\'t accepted', 'it\'s at a usage limit for now',
  'the service is too busy right now', 'what it asked for isn\'t there any more', 'that\'s too big to send', 'Bridge AI had a problem doing that',
  'the service it asked had a problem', 'the request was turned down', 'a program it needs is built for another kind of computer',
  'a part of Bridge AI couldn\'t run on this computer', 'a program it started stopped unexpectedly', 'Bridge AI hit a problem of its own',
  'no microphone or camera was found', 'the microphone or camera is in use by another app', 'the microphone or camera isn\'t allowed',
])
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1)

// An error, said for people: e (an Error, an answer's error, or text) as it is when it's words;
// when it's raw, what came before the raw part, if anything ("Couldn't save the notes"), then what
// the raw part means, and what to do. Words after it that aren't raw stay. Never empty: fallback (or
// what it means) when there's nothing else.
// o: { where: 'server' | 'computer' | null, status: an HTTP status that came with it, fallback }.
export function plainError(e, o = {}) {
  const whole = String((typeof e === 'string' ? e : e?.message ?? e) ?? '')
  const t = TEXT(whole).trimEnd()
  // (A browser's own error about the mic or camera says "Permission denied" and the like: its name says which.)
  if (e && typeof e === 'object' && MEDIA.test(String(e.name)) && e.name !== 'AbortError' && (rawIn(t) || !t.trim())) o = { ...o, name: e.name }
  if (!t.trim()) return o.fallback || capital(meaningOf('', o).join('. '))
  if (!rawIn(t)) return whole.trimEnd()
  // Sentence by sentence: one with nothing raw stays as it is.
  const parts = t.split(/(?<=[.!?])\s+(?=[A-Z])|\n+/).map((x) => x.trim()).filter(Boolean)
  const out = []
  let said = false
  for (const p of parts) {
    const hit = at(p)
    if (!hit) { out.push(p); continue }
    if (said) continue
    said = true
    // The words before it, without what joins them to it (": ", " (", " - ", a quote it's in) or a word
    // that only leads into it.
    const before = p.slice(0, hit.index).replace(/[\s"'`“‘«(\[{]+$/, '').replace(/\s*\(-?\d+\)\s*:?\s*$/, '').replace(/(?:\s*(?:[:(\-–—,]|\bwith\b|\bbecause\b|\bas\b|\bfrom\b|\bsaid\b|\banswered\b|\breturned\b|\berror\b))+\s*$/i, '').trim()
    const [what, todo] = meaningOf(p, o)
    // (Words that only lead into what was said, "The remote server returned an error", say nothing.)
    const leads = /\b(?:returned|answered|responded|said|reported|threw|raised|failed with|an?|the)\s*$/i.test(before)
    out.push(before.length >= 8 && !leads && !rawIn(before) ? `${before.replace(/[.!?]$/, '')}: ${what}. ${todo}` : `${capital(what)}. ${todo}`)
  }
  const said2 = out.join(' ').replace(/\s+/g, ' ').trim()
  // (Still raw somewhere, as words around a code can be: what it means alone.)
  return !said2 || rawIn(said2) ? o.fallback || capital(meaningOf(t, o).join('. ')) : said2.slice(0, 600)
}

// fail.<area>.<reason>: a cause's shape (whether it's on the list is the schema's to say).
export const CAUSE = /^fail\.[a-z][a-zA-Z]{1,30}\.[a-z][a-zA-Z]{1,30}$/
export const isCause = (c) => typeof c === 'string' && CAUSE.test(c)

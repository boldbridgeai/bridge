// Whether words hold a password, a key or a token. One set of rules for everything that looks: what
// Insights keeps of a conversation and gives a model (findread.js plain), a bot's answer and the files it
// sends, and notes kept in memory (botattach.js secretInText), and an MCP server's settings as they're shown
// (mcp.js redactText). No rule knows every password: what's said of it is that the ones Bridge AI
// recognizes are found.
//
//   certain(text) a key by its beginning, one in an address or in a command. For a file.
//   told(text)    that, and one set to a name, or a password said in words, in any of the app's languages.
//   holds(text)   that, and what may be one though nothing says so: a long random run, a payment card, one
//                 split over lines. For a message on its way to a model: left out whole when it's true.
//
// All of it runs while nothing else in Bridge AI can, on words anyone may have written. So the time each
// rule takes goes with how long the text is and no faster: every repeat in one has an end, or can only
// begin where the last one stopped (insights-guard has text made to be slow for each).
import { INVISIBLE } from '../shared/plaintext.js'

// ---------- By how they begin ----------
export const KNOWN = /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-(?!sk-)(?:ant-|proj-|or-)?(?=[A-Za-z0-9_-]{0,40}\d)[A-Za-z0-9_-]{16,}|xox[abeprs]-[A-Za-z0-9-]{10,}|xapp-\d-[A-Za-z0-9-]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|glpat-[A-Za-z0-9_-]{10,}|sntrys_[A-Za-z0-9_]{10,}|lin_api_[A-Za-z0-9]{10,}|[srp]k_(?:live|test)_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9+/=]{16,}|GOCSPX-[A-Za-z0-9_-]{16,}|ya29\.[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{24,}|npm_[A-Za-z0-9]{30,}|dop_v1_[a-f0-9]{32,}|shp(?:at|ss|ca)_[a-f0-9]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|AGE-SECRET-KEY-1[A-Z0-9]{20,}|(?<![_-])eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.?|eyJ[A-Za-z0-9_-]{8,120}\.[A-Za-z0-9_-]{8,}\.?)/
const PRIVATE = /-----BEGIN(?: [A-Z0-9]+)* (?:PRIVATE KEY|KEY BLOCK)|-----BEGIN[ A-Z]*$|(?:LS0tLS1CRUdJTi|0tLS0tQkVHSU4|tLS0tLUJFR0lO)/
// An address anyone holding it can post to.
export const HOOK = /hooks\.slack\.com\/(?:services|workflows|triggers)\/\S{8,}|discord(?:app)?\.com\/api\/webhooks\/\d+\/\S{8,}|webhook\.office\.com\/\S{8,}|api\.telegram\.org\/bot\d+:\S{8,}|hooks\.zapier\.com\/hooks\/catch\/\S{6,}/i

// ---------- What stands where one would ----------
// Not one: a place for it (<your key>, ${VAR}, ****, changeme), or the word for it again.
const EMPTY = /^(?:["'`]?[<[{(]|\$|%|\*+|x{3,}|\.{2,}|…|your|my[-_]|change[-_ ]?me|example|sample|placeholder|redacted|dummy|foo|none$|null$|nil$|undefined$|true$|false$|process\.|env[.(]|os\.|import\.|config\.|settings\.|secrets\.)/i
const NAMED = /^(?:the[-_]?)?(?:pass(?:word|wd|code|phrase)?|pwd|pw|secret|token|key|api[-_]?key|credentials?|user(?:name)?|admin|root|test|demo|local|dev)\d{0,2}$/i
// (As much of one as says what it is.)
const VALUE = 400
const bare = (s) => String(s).slice(0, VALUE).replace(/^[\s"'`“”‘’([{<「『«*_]+|[\s"'`“”‘’)\]}>」』»*_.,;:!?…]+$/g, '')
// Letters and digits that are something else: a version, a size, a day, a time, a hash or an id, a file or
// a path, an address with nothing in it, a ticket, a kind of cipher, a step in code.
const HEX = /^(?:0x)?[0-9a-f]{7,128}$/i
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const OTHER = [
  /^[v^~]?\d+(?:\.\d+)+(?:[-+.][\w.]+)?$/i, /^[-+]?[\d.,]+(?:px|r?em|ms|s|m|h|d|min|[kmgt]i?b?|%|x|k|pt|vh|vw|fps|hz|deg|st|nd|rd|th|am|pm|w)?(?:[x/×][\d.,]+\w{0,3})?$/i,
  /^\d{1,4}[-/.]\d{1,2}(?:[-/.]\d{1,4})?(?:T[\d:.]+Z?)?$/, /^\d{1,2}:\d\d(?::\d\d)?(?:am|pm)?$/i, HEX, UUID, /^#?[A-Z]{1,8}-?\d{1,6}$/, /^#[\w-]+$/,
  /^(?:sha|md|aes|rsa|utf|es|ecma|http|oauth|web|p|x|arm|win|ipv?|mp|h|base|bcrypt|argon|ed|secp|crc|gpt|llama|qwen|gemma|node|python|java|vue|ios|iphone|ipad|macos|m)[-_]?\d[\w.-]{0,8}$/i,
  /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+$/, /^[a-z][a-z0-9+.-]*:\/\//i, /^(?:www\.)?[\w-]+(?:\.[\w-]+)+(?:[:/].*)?$/i, /[(){}[\]]|=>|::|->/, /^[-\w]+=|^--?[a-z]/i, /^@[\w-]+/,
  /^(?:localhost|[a-z]+:[\w.-]+|[\w-]+(?:\.[\w-]+)+):\d{2,5}(?:\/.*)?$/i, /^(?:control|ctrl|alt|cmd|command|shift|option|meta|super|fn)\+/i, /^1password/i,
  /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/, /^(?:[A-Z]{2,}\d{0,3}[-_])+[A-Z]*\d{0,3}$/, /^[a-z]+\/[a-z.+-]+$/, /^[A-Za-z][\w.]*(?:-[\w.]+)*-\d{4}-\d\d-\d\d$/,
  /abcdefgh|bcdefgh|jkmnpq|23456789/i, /^[a-z]+\d{1,2}(?:[:,;/|][a-z]+\d{1,2})+$/i,
]
// A name given to something: a constant, or words with dashes between.
const nameLike = (s) => /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(s) || /^[a-z]+(?:[-_][a-z]+)+(?:[-_]?v?\d{1,3})?$/.test(s) || (wordy(s) > 0.75 && /[-_]/.test(s))
const pieces = (s) => s.split(/[^A-Za-z0-9]+|(?<=[a-z])(?=[A-Z])|(?<=[A-Za-z])(?=\d)|(?<=\d)(?=[A-Za-z])/).filter(Boolean)
// How much of it is words, as in a name in code or a path.
const wordy = (s) => pieces(s).filter((x) => /^[A-Za-z]?[a-z]{2,}$/.test(x) && x.length >= 4 && /[aeiouy]/i.test(x)).reduce((n, x) => n + x.length, 0) / Math.max(1, s.replace(/[^A-Za-z0-9]/g, '').length)
const isPath = (s) => /[/\\]/.test(s) && !/[!@$%^&*+=]/.test(s) && wordy(s) >= 0.4
const other = (s) => { const x = s.replace(/^[.:/-]+/, ''); return OTHER.some((re) => re.test(x)) || isPath(s) }
const mixed = (s) => /[A-Za-z]/.test(s) && /\d|[!@#$%^&*+=?~]/.test(s)
// Said to be one: anything but an empty place, a plain word, or a name in code.
const PLAIN = new Set(('a an the this that these those it its is are was were be been being not no never always still also only just now then there here in on at to for of from with by as and or but so if when what which who why how '
  + 'your my our his her their same different new old wrong right correct incorrect invalid valid missing empty blank required optional mandatory needed set unset stored saved kept sent shown hidden visible encrypted hashed salted reset changed expired rejected refused accepted '
  + 'okay good bad fine weak strong long short longer shorter plain plaintext clear cleared safe unsafe secure insecure public private known unknown unique random secret null none true false string number boolean text object array varchar char integer float unknown undefined any void '
  + 'field fields form input label button page screen prompt policy manager rules rule check checks length strength reset login error errors message placeholder autofill visible toggle column table schema type types value values before after again twice once yet already '
  + 'whatever something nothing anything everything somewhere actually really probably maybe should would could cannot forgot forgotten needs has have had does did do works broken okay').split(/\s+/))
const PLAIN_END = /(?:ed|ing|ly|able|ible|ion|ment|ness|ory|ful|less|ive|ous|ant|ent|er|al|ity|ance|ence|est)$/i
const isOne = (raw, { letters = true } = {}) => {
  const s = bare(raw)
  if (s.length < 4 || EMPTY.test(raw) || EMPTY.test(s) || NAMED.test(s)) return false
  if (mixed(s)) return !(other(s) && !HEX.test(s)) || (HEX.test(s) && s.length >= 20)
  if (/^\d+$/.test(s)) return false
  return letters && /^[A-Za-z]{6,}$/.test(s) && !PLAIN.has(s.toLowerCase()) && !PLAIN_END.test(s) && !/pass|pwd|secret|token|key|user|input|value|hash|crypt|field|form/i.test(s) && !/[a-z][A-Z]/.test(s)
}
// Beside the word for one, with nothing between them saying so: it has to look like one by itself.
const looksIt = (raw) => { const s = bare(raw); return s.length >= 8 && !EMPTY.test(raw) && !NAMED.test(s) && /[A-Za-z]/.test(s) && /\d/.test(s) && !/^[A-Za-z]+\d{1,2}$/.test(s) && !other(s) && !nameLike(s) }

// ---------- Said in words ----------
// "Password", in the app's languages and a few beside; where a language has no spaces it stands anywhere.
const LATIN = 'pass\\s?words?|pass\\s?phrases?|pass\\s?codes?|passwd|pwd|passw(?:o|ö)rte?r?|kennw(?:o|ö)rte?r?|zugangsdaten|contrase(?:ñ|n)as?|claves?|mots?\\s{1,5}de\\s{1,5}passe|mdp|senhas?|palavras?[- ]passe|parola\\s{1,5}d.ordine|wachtwoord(?:en)?|has(?:ł|l)[oa]|(?:ş|s)ifre(?:si)?|credentials?|creds|api[ _-]?(?:keys?|schl(?:ü|u)ssel|token)|access[ _-]?(?:keys?|tokens?)|secret[ _-]?keys?|cl(?:é|e)s?\\s{1,5}(?:api|d.api|secr(?:è|e)te)|clave\\s{1,5}de\\s{1,5}api|chave\\s{1,5}(?:de\\s{1,5})?(?:api|secreta)'
const SCRIPT = 'पासवर्ड|कूटशब्द|पासकोड|गुप्त\\s?शब्द|パスワード|パスコード|合言葉|暗証番号|密码|密碼|口令|密钥|密鑰|秘钥|비밀번호|암호|парол[ьяю]'
const STRONG = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${LATIN})(?![\\p{L}])|${SCRIPT}`, 'giu')
const WEAK = /(?<![\p{L}\p{N}_])(?:log(?:ged)?[ -]?in|sign(?:ed)?[ -]?in|anmelden|anmeldung|iniciar sesi(?:ó|o)n|connexion|entrar|ログイン|登录|登錄|लॉग ?इन|user\s?name|secrets?|tokens?|auth|geheimnis|schl(?:ü|u)ssel|clave|llave|chave|キー|トークン|令牌)(?![\p{L}])/giu
const IS = /^["'”’»」』)\]]*\s*(?:\([^)\n]{0,30}\)\s*)?(?:(?:for|to|of|on|für|para|pour|von|de)\s+[^\s:=]{1,40}\s+){0,2}(?:(?:is|are|was|be|now|should be|has been|set to|changed to|ist|lautet|sind|war|es|son|era|est|sont|était|é|e|são|foi|è|jest|:|=|→|->|–|—|-|は|が|を|是|为|為|है|हैं|था|का)\s*){1,3}["'“‘`«「『(]*/iu
const PINS = /(?<![\p{L}\p{N}_])(?:pin(?:\s?code)?|pass\s?code|otp|one[- ]time (?:code|password)|verification code|cvv|cvc|暗証番号|验证码|認証コード)["']?\s{0,9}(?:(?:is|:|=|ist|es|est|é|は|是)\s{0,9})?\d{4,8}(?!\d)/iu
const RUN = /[!-~]{4,}/g
// (Of what's beside a word for one, only what has a digit in it can be one by itself: looked for first.)
const near = (s, from, to) => { const x = s.slice(Math.max(0, from), to); return /\d/.test(x) ? x.match(RUN) || [] : [] }
function inWords(s) {
  if (PINS.test(s)) return true
  for (const m of s.matchAll(STRONG)) {
    const end = m.index + m[0].length
    // (Said to be: the very next thing. "La contraseña es …", "password: …", "पासवर्ड … है". Not one of two
    // answers in code.)
    const after = s.slice(end, end + 90)
    const is = IS.exec(after)
    if (is?.[0].trim() && !/\?\s{0,20}["']$/.test(s.slice(Math.max(0, m.index - 24), m.index))) { const v = /^[!-~]{4,}/.exec(after.slice(is[0].length)); if (v && isOne(v[0], { letters: /^(?:pass|pwd|kenn|cred)/i.test(m[0]) })) return true }
    if (near(s, end, end + 60).some(looksIt) || near(s, m.index - 45, m.index).some(looksIt)) return true
  }
  for (const m of s.matchAll(WEAK)) {
    // (Not what goes on from the word itself: login.test.mjs, token-limit2.)
    const at = m.index + m[0].length, x = s.slice(at, at + 60)
    if (!/\d/.test(x)) continue
    for (const v of x.replace(/^[\w./-]+/, '').match(RUN) || []) if (looksIt(v) && (/[A-Z]/.test(v) || /[!@#$%^&*]/.test(bare(v)) || /\d.*\d/.test(v))) return true
  }
  // (A key as hex, said to be one: by itself it's a commit. A short one, only where it says it is.)
  if (/(?<![\p{L}\p{N}_])(?:token|secret|(?:api |secret |access )key|schl(?:ü|u)ssel|clave|chave|密钥|キー)["']?\s{0,9}(?:is|:|=|ist|es|est|é|は|是)\s{0,9}["']?(?=[a-f]{0,40}\d)(?=\d{0,40}[a-f])[0-9a-f]{10,}(?![0-9a-z])/iu.test(s)) return true
  return /(?<![\p{L}\p{N}_])(?:key|token|secret|schl(?:ü|u)ssel|clave|cl(?:é|e)|chave|キー|密钥)["']?\s{0,9}(?:(?:is|:|=|ist|es|est|é|は|是)\s{0,9})?["']?(?:(?:0x)?[0-9a-f]{24,}(?![0-9a-z])|(?:[0-9a-f]{2}[ :-]){5,}[0-9a-f]{2}\b)/iu.test(s)
}

// ---------- In an address, a command, a setting ----------
// (Looked for from the "@" back, to the space or quote before it.)
const NOT_IN_ONE = /[\s"'<>]/
const LONGEST = 330
function inAddress(s) {
  let from = 0
  for (let at = s.indexOf('@'); at >= 0; from = at + 1, at = s.indexOf('@', from)) {
    if (!/[\w.[-]/.test(s[at + 1] || '')) continue
    const run = s.slice(Math.max(from, at - LONGEST), at)
    // (Each "://" in it: a password can have one in it, and an address can be inside another.)
    for (let i = run.length, n = 0; n < 8 && (i = i > 0 ? run.lastIndexOf('://', i - 1) : -1) >= 0; n++) {
      const rest = run.slice(i + 3)
      if (NOT_IN_ONE.test(rest)) break
      if (!/[a-z][a-z0-9+.-]{0,20}$/i.test(run.slice(Math.max(0, i - 21), i))) continue
      const m = /^([^/:?#]{0,100}):([^]{1,200})$/.exec(rest)
      if (m ? !/^\d{2,5}(?:$|[/?#])/.test(m[2]) && !EMPTY.test(m[2]) && !NAMED.test(m[2]) : /^[^/:?#]{8,200}$/.test(rest) && !EMPTY.test(rest) && (rest.length >= 20 || (rest.length >= 12 && /\d/.test(rest))) && !rest.includes('.')) return true
    }
  }
  return false
}
const IN_QUERY = /[?&#;](?:[\w.-]{0,60}?(?:key|token|secret|password|passwd|auth|sig|signature|credential)[\w.-]{0,60})=([^&\s#"'<>]{8,})/gi
const HEADER = /\b(?:Bearer|Basic)\s+(?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{12,}/i
// Each: a command that takes one, and what it's given it by, in the thousand characters after it on that
// line. (http and https are commands too, but not at the start of an address.)
const COMMANDS = [
  [/(?<![\w.-])(?:curl|wget|xh)(?![\w-])|(?<![^\s`$(&])https?(?=[ \t])/gi, /\s(?:-u|--user|-a|--auth|--proxy-user|-U)[ =]?["']?[^\s:"']{1,80}:([^\s"']{3,})/gi],
  [/\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump|mycli)\b/gi, /\s-p([^\s"'-][^\s"']{2,})/gi],
  [/\b(?:redis-cli|mongo|mongosh|mongodump|ldapsearch|docker login|podman login|helm|sqlcmd|7z[a]?|zip|unzip|rar|htpasswd|smbclient|lftp|ftp|psql|cqlsh|kinit)\b/g, /\s(?:-a|-p|-P|-w|--pass)[ =]?["']?([^\s"'-][^\s"']{3,})/g],
  [/\bnet\s{1,5}use\b/gi, /\s([^\s/\\:]{4,80})\s{1,5}\/user:/gi, /\n/g],
]
const REACH = 1000
const SAYS_IT = [
  /\bsshpass\s{1,5}-p\s{0,5}["']?([^\s"']{3,})/gi,
  /\bpass:([^\s"']{4,})/g,
  /(?:^|\s)--?[a-z0-9-]{0,40}?(?:password|passwd|passphrase|secret|token|api-?key|auth-?key|credential)[a-z0-9-]{0,40}(?:=|\s{1,5})["']?([^\s"']{4,})/gi,
]
const isGiven = (v) => { const b = bare(v); return !EMPTY.test(v) && !NAMED.test(b) && !/^\d{1,5}(?::\d+)?$/.test(b) && (mixed(b) ? !/^\d+:\d+$/.test(b) && !/^[./~]/.test(b) : isOne(b)) }
// (The command's place and what it's given's are both found going forward, once through the text.)
function inCommand(s) {
  for (const [name, by, end = /[\n|;]/g] of COMMANDS) {
    const cmds = s.matchAll(name), stops = s.matchAll(end)
    let c = cmds.next().value
    if (!c) continue
    let last = -1, stop = stops.next().value
    for (const m of s.matchAll(by)) {
      while (c && c.index < m.index) { last = c.index; c = cmds.next().value }
      if (last < 0 || m.index - last > REACH) continue
      while (stop && stop.index < last) stop = stops.next().value
      if ((!stop || stop.index > m.index) && isGiven(m[1])) return true
    }
  }
  return false
}
const given = (s) => {
  if (inAddress(s) || inCommand(s)) return true
  for (const m of s.matchAll(IN_QUERY)) if (!EMPTY.test(m[1]) && /\d/.test(m[1]) && /[A-Za-z]/.test(m[1])) return true
  for (const re of SAYS_IT) for (const m of s.matchAll(re)) if (isGiven(m[1])) return true
  return false
}
const set = (s) => {
  // NAME=value, as in a .env: whatever it's called, when the value is like a key.
  for (const m of s.matchAll(/(?:^|[\s;&"'`({,])(?:export\s{1,5}|set\s{1,5}|\$env:|-e\s{1,5})?([A-Za-z_][A-Za-z0-9_.-]{1,60})\s?=\s?["']?([^\s"'`;,&|(){}<>]{6,400})/gm)) {
    const [, name, v] = m
    const env = /^[A-Z][A-Z0-9_]+$/.test(name)
    const said = pieces(name).some((x) => /^(?:[a-z]*pass(?:word|wd|phrase|code)?|pwd?|pw|secrets?|tokens?|(?:api|auth|access)?keys?|auth|creds?|credentials?|dsn|conn|cookie|session|salt|signature|private|webhook)$/i.test(x))
    if (EMPTY.test(v) || NAMED.test(bare(v)) || /:\/\/|\?\.|^[/!?+]/.test(v) || nameLike(bare(v))) continue
    if (said && mixed(v) && !/^\d/.test(v) && !other(bare(v))) return true
    if (said && env && HEX.test(v) && v.length >= 16) return true
    if (env && looksIt(v) && !/(?:version|commit|sha|hash|rev|build|date|id|name|path|dir|url|host|region|zone|image|tag|model)$/i.test(name)) return true
    if (!env && looksIt(v) && /[A-Z]/.test(v) && /[a-z]/.test(v) && /\d.*\d/.test(v) && wordy(v) < 0.5 && !v.includes('.')) return true
  }
  return false
}
// password: Hunter2Hunter2, "db_password": "…", aws_secret_access_key = …: in a file of settings, or in code.
const SAID = /(password|passwd|passphrase|pwd|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|credentials?|passwort|kennwort|contraseña|senha)["']?[ \t]{0,40}[:=][ \t]{0,40}["']?([^\s"'`,;<>(){}]{4,})/giu
const named = (s) => { for (const m of s.matchAll(SAID)) { const code = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/.test(bare(m[2])); if (!code && isOne(m[2], { letters: /pass|pwd|kennwort|senha/i.test(/[\w.-]*$/.exec(s.slice(Math.max(0, m.index - 60), m.index))[0] + m[1]) }) && !(HEX.test(m[2]) && m[2].length < 20)) return true } return false }

// Not a picture written as text, nor a file's hash in a lockfile.
// (Over lines, only lines as long as those are: not the words after it.)
const PICTURES = /\bdata:[\w.+-]{1,60}\/[\w.+-]{1,80}(?:;[\w=-]{1,60}){0,6},[^\s"')]+|\b(?:sha(?:1|256|384|512)-)[A-Za-z0-9+/=]+|(?<![A-Za-z0-9+/])(?:iVBORw0KGgo|\/9j\/|R0lGOD|UklGR|PHN2Zy|JVBERi)[A-Za-z0-9+/=]*(?:[ \t]{0,8}\r?\n[ \t]{0,8}[A-Za-z0-9+/=]{60,})*(?:[ \t]{0,8}\r?\n[ \t]{0,8}[A-Za-z0-9+/]{1,80}={1,2})?/g
// Words are looked at in so much of a text at a time, and no more than MOST of it for what's only said.
// (Longer than any message or answer. What's certain is looked for in all of it.)
const MOST = 200_000
export const without = (text) => String(text || '').replace(PICTURES, ' ')
// (For a file, where the words for one stand beside a lot that isn't. A big one is given a piece at a time:
// botattach.js.)
const sure = (s) => PRIVATE.test(s) || KNOWN.test(s) || HOOK.test(s) || HEADER.test(s) || given(s)
const said = (s) => { const x = s.length > MOST ? s.slice(0, MOST) : s; return set(x) || named(x) || inWords(x) }
export const certain = (text) => sure(without(text))
export const told = (text) => { const s = without(text); return sure(s) || said(s) }

// ---------- Though nothing says so ----------
const random = (run) => {
  const s = run.slice(0, VALUE).replace(/^[-_/=+]+|[-_/=+]+$/g, '')
  if (s.length < 20 || HEX.test(s) || UUID.test(s) || !/\d/.test(s) && s.length < 32) return false
  const letters = (/[a-z]/.test(s) ? 1 : 0) + (/[A-Z]/.test(s) ? 1 : 0)
  if (!letters || wordy(s) >= 0.45) return false
  // (Several ids, days or numbers in a row, with dashes between.)
  if (letters < 2 && /[-_/]/.test(s) && (/^[a-z]{0,12}(?:[-_/]?[0-9a-f])+$/.test(s) || /^(?:[-_/]?[0-9A-Z])+$/.test(s))) return false
  let turns = 0
  const kind = (c) => (/[a-z]/.test(c) ? 1 : /[A-Z]/.test(c) ? 2 : /\d/.test(c) ? 3 : 4)
  for (let i = 1; i < s.length; i++) if (kind(s[i]) !== kind(s[i - 1])) turns++
  return letters === 2 ? turns / s.length >= 0.28 : /\d/.test(s) && turns / s.length >= 0.32
}
const anyRandom = (s) => (s.match(/[A-Za-z0-9+/_=-]{20,}/g) || []).some((run) => random(run) || (run.includes('/') && !isPath(run) && run.split('/').some((x) => x.length >= 24 && random(x))))
const sumsUp = (d) => { let n = 0; for (let i = 0; i < d.length; i++) { let x = Number(d[d.length - 1 - i]); if (i % 2) { x *= 2; if (x > 9) x -= 9 } n += x } return n % 10 === 0 }
const card = (s) => [...s.matchAll(/(?<![\d.-])(?:[3-6]\d{3}[ -]\d{4}[ -]\d{4}[ -]\d{4}|3[47]\d{2}[ -]\d{6}[ -]\d{5}|[4-6]\d{15}|3[47]\d{13})(?![\d.-])/g)].some((m) => sumsUp(m[0].replace(/\D/g, '')))
// As people type one to an agent: "pw: …", "my pass is …", an email or a user name with its password after
// it, a wallet's or an account's words and codes to get back in. Each asks for a value that isn't a word (a
// digit in it, or a sign at its end), or for the name of what it is.
const TYPED = /(?<![\p{L}\p{N}_./-])(?:(?:pass|pw|pwd|passwd|passphrase|password|passcode)["']?\s{0,3}(?:[:=]|\bis\b)\s{0,3}|(?:pw|pwd|passwd|password)\s{1,3})["'`]?([^\s"'`,;]{6,64})/giu
const BY_EMAIL = /(?<![\w./-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,4}\s{0,3}[/|:,]?\s{0,3}(?:pass(?:word)?\s)?["'`]?([^\s"'`,;/]{8,64})/gi
const BY_NAME = /(?<![\w./:@-])(?:[a-z][a-z.-]{1,30}:|(?:admin|root|user(?:name)?)\s?[:/]\s?)(?=[^\s]{0,63}[A-Z])(?=[^\s]{0,63}[a-z])(?=[^\s]{0,63}\d)[A-Za-z\d!@#$%^&*?_-]{8,64}(?=$|[\s,;.)])/
const SEED = /\b(?:seed|recovery|mnemonic|backup|secret)\s(?:phrase|words?)\b[^\n]{0,20}?[:\s]\s{0,3}(?:\d{0,2}\.?\s?[a-z]{3,8}[ ,\n]{1,3}){11}\d{0,2}\.?\s?[a-z]{3,8}\b/i
const CODES = /\b(?:recovery|backup)\scodes?\b\W{0,6}(?:[a-z\d]{4,6}-[a-z\d]{4,6}|\d{6,8})\b/i
const DASHED = /\bpassphrase\b\s{0,3}(?:[:=]|is)\s{0,3}["'`]?(?:[a-z]{3,}-){2,}[a-z]{3,}/i
const notPath = (v) => { const x = v.replace(/[.,;:!?)]+$/, ''); return x.length >= 6 && !/^(?:https?:|[~./]|\$|<|\{|\*+$|x+$)/i.test(x) && !/[/\\(){}[\]<>=]|\.\w{1,4}$/.test(x) }
const valued = (v) => notPath(v) && ((/[a-z]/i.test(v) && /\d/.test(v)) || (/[a-z][!@#$%^&*]+$/i.test(v) && !/!$/.test(v)))
const typed = (s) => [...s.matchAll(TYPED)].some((m) => valued(m[1])) || [...s.matchAll(BY_EMAIL)].some((m) => valued(m[1]) && /[A-Z]|[!@#$%^&*]/.test(m[1])) || BY_NAME.test(s) || SEED.test(s) || CODES.test(s) || DASHED.test(s)
export function holds(text) {
  // (As a reader would have it: letters from another set made the usual ones, what can't be seen gone.)
  const s = String(text || '').normalize('NFKC').replace(INVISIBLE, '')
  const all = without(s)
  if (sure(all) || said(all)) return true
  const rest = all.length > MOST ? all.slice(0, MOST) : all
  if (typed(rest) || card(rest) || anyRandom(rest)) return true
  // One split over lines, each line a piece of it.
  const joined = rest.replace(/(?<=[A-Za-z0-9+/=_-]{4})[ \t]*\r?\n[ \t]*(?=[A-Za-z0-9+/=_-]{6,}[ \t]*(?:\r?\n|$))/g, '')
  return joined !== rest && (KNOWN.test(joined) || (joined.match(/[A-Za-z0-9+/=_]{24,}/g) || []).some((x) => /[a-z]/.test(x) && /[A-Z]/.test(x) && /\d/.test(x) && random(x)))
}

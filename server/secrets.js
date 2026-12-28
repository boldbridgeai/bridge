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
import { INVISIBLE } from '../shared/plaintext.js'

// ---------- By how they begin ----------
export const KNOWN = /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|sk-(?:ant-|proj-|or-)?(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{16,}|xox[abeprs]-[A-Za-z0-9-]{10,}|xapp-\d-[A-Za-z0-9-]{10,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|glpat-[A-Za-z0-9_-]{10,}|sntrys_[A-Za-z0-9_]{10,}|lin_api_[A-Za-z0-9]{10,}|[srp]k_(?:live|test)_[A-Za-z0-9]{8,}|whsec_[A-Za-z0-9+/=]{16,}|GOCSPX-[A-Za-z0-9_-]{16,}|ya29\.[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{24,}|npm_[A-Za-z0-9]{30,}|dop_v1_[a-f0-9]{32,}|shp(?:at|ss|ca)_[a-f0-9]{20,}|SG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}|AGE-SECRET-KEY-1[A-Z0-9]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.?)/
const PRIVATE = /-----BEGIN(?: [A-Z0-9]+)* (?:PRIVATE KEY|KEY BLOCK)|-----BEGIN[ A-Z]*$|(?:LS0tLS1CRUdJTi|0tLS0tQkVHSU4|tLS0tLUJFR0lO)/
// An address anyone holding it can post to.
export const HOOK = /hooks\.slack\.com\/(?:services|workflows|triggers)\/\S{8,}|discord(?:app)?\.com\/api\/webhooks\/\d+\/\S{8,}|webhook\.office\.com\/\S{8,}|api\.telegram\.org\/bot\d+:\S{8,}|hooks\.zapier\.com\/hooks\/catch\/\S{6,}/i

// ---------- What stands where one would ----------
// Not one: a place for it (<your key>, ${VAR}, ****, changeme), or the word for it again.
const EMPTY = /^(?:["'`]?[<[{(]|\$|%|\*+|x{3,}|\.{2,}|…|your|my[-_]|change[-_ ]?me|example|sample|placeholder|redacted|dummy|foo|none$|null$|nil$|undefined$|true$|false$|process\.|env[.(]|os\.|import\.|config\.|settings\.|secrets\.)/i
const NAMED = /^(?:the[-_]?)?(?:pass(?:word|wd|code|phrase)?|pwd|pw|secret|token|key|api[-_]?key|credentials?|user(?:name)?|admin|root|test|demo|local|dev)\d{0,2}$/i
const bare = (s) => String(s).replace(/^[\s"'`“”‘’([{<「『«*_]+|[\s"'`“”‘’)\]}>」』»*_.,;:!?…]+$/g, '')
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
const LATIN = 'pass\\s?words?|pass\\s?phrases?|pass\\s?codes?|passwd|pwd|passw(?:o|ö)rte?r?|kennw(?:o|ö)rte?r?|zugangsdaten|contrase(?:ñ|n)as?|claves?|mots?\\s+de\\s+passe|mdp|senhas?|palavras?[- ]passe|parola\\s+d.ordine|wachtwoord(?:en)?|has(?:ł|l)[oa]|(?:ş|s)ifre(?:si)?|credentials?|creds|api[ _-]?(?:keys?|schl(?:ü|u)ssel|token)|access[ _-]?(?:keys?|tokens?)|secret[ _-]?keys?|cl(?:é|e)s?\\s+(?:api|d.api|secr(?:è|e)te)|clave\\s+de\\s+api|chave\\s+(?:de\\s+)?(?:api|secreta)'
const SCRIPT = 'पासवर्ड|कूटशब्द|पासकोड|गुप्त\\s?शब्द|パスワード|パスコード|合言葉|暗証番号|密码|密碼|口令|密钥|密鑰|秘钥|비밀번호|암호|парол[ьяю]'
const STRONG = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${LATIN})(?![\\p{L}])|${SCRIPT}`, 'giu')
const WEAK = /(?<![\p{L}\p{N}_])(?:log(?:ged)?[ -]?in|sign(?:ed)?[ -]?in|anmelden|anmeldung|iniciar sesi(?:ó|o)n|connexion|entrar|ログイン|登录|登錄|लॉग ?इन|user\s?name|secrets?|tokens?|auth|geheimnis|schl(?:ü|u)ssel|clave|llave|chave|キー|トークン|令牌)(?![\p{L}])/giu
const IS = /^["'”’»」』)\]]*\s*(?:\([^)\n]{0,30}\)\s*)?(?:(?:for|to|of|on|für|para|pour|von|de)\s+[^\s:=]{1,40}\s+){0,2}(?:(?:is|are|was|be|now|should be|has been|set to|changed to|ist|lautet|sind|war|es|son|era|est|sont|était|é|e|são|foi|è|jest|:|=|→|->|–|—|-|は|が|を|是|为|為|है|हैं|था|का)\s*){1,3}["'“‘`«「『(]*/iu
const PINS = /(?<![\p{L}\p{N}_])(?:pin(?:\s?code)?|pass\s?code|otp|one[- ]time (?:code|password)|verification code|cvv|cvc|暗証番号|验证码|認証コード)["']?\s*(?:is|:|=|ist|es|est|é|は|是)?\s*\d{4,8}(?!\d)/iu
const RUN = /[!-~]{4,}/g
function inWords(s) {
  if (PINS.test(s)) return true
  for (const m of s.matchAll(STRONG)) {
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 90)
    const is = /\?\s*["']$/.test(s.slice(0, m.index)) ? null : IS.exec(after) // (one of two answers in code)
    // (Said to be: the very next thing. "La contraseña es …", "password: …", "पासवर्ड … है".)
    if (is?.[0].trim()) { const v = /^[!-~]{4,}/.exec(after.slice(is[0].length)); if (v && isOne(v[0], { letters: /^(?:pass|pwd|kenn|cred)/i.test(m[0]) })) return true }
    for (const v of after.slice(0, 60).match(RUN) || []) if (looksIt(v)) return true
    for (const v of s.slice(Math.max(0, m.index - 45), m.index).match(RUN) || []) if (looksIt(v)) return true
  }
  for (const m of s.matchAll(WEAK)) {
    // (Not what goes on from the word itself: login.test.mjs, token-limit2.)
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 60).replace(/^[\w./-]+/, '')
    for (const v of after.match(RUN) || []) if (looksIt(v) && (/[A-Z]/.test(v) || /[!@#$%^&*]/.test(bare(v)) || /\d.*\d/.test(v))) return true
  }
  // (A key as hex, said to be one: by itself it's a commit. A short one, only where it says it is.)
  if (/(?<![\p{L}\p{N}_])(?:token|secret|(?:api |secret |access )key|schl(?:ü|u)ssel|clave|chave|密钥|キー)["']?\s*(?:is|:|=|ist|es|est|é|は|是)\s*["']?(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{10,}(?![0-9a-z])/iu.test(s)) return true
  return /(?<![\p{L}\p{N}_])(?:key|token|secret|schl(?:ü|u)ssel|clave|cl(?:é|e)|chave|キー|密钥)["']?\s*(?:is|:|=|ist|es|est|é|は|是)?\s*["']?(?:(?:0x)?[0-9a-f]{24,}(?![0-9a-z])|(?:[0-9a-f]{2}[ :-]){5,}[0-9a-f]{2}\b)/iu.test(s)
}

// ---------- In an address, a command, a setting ----------
const IN_ADDRESS = /\b[a-z][a-z0-9+.-]{0,20}:\/\/([^\s/@:?#"'<>]{0,100}):([^\s@"'<>]{1,200})@(?=[\w.[-])/gi
const AS_USER = /\b[a-z][a-z0-9+.-]{0,20}:\/\/([^\s/@:?#"'<>]{8,200})@(?=[\w.[-])/gi
const IN_QUERY = /[?&#;](?:[\w.-]{0,60}(?:key|token|secret|password|passwd|auth|sig|signature|credential)[\w.-]{0,60})=([^&\s#"'<>]{8,})/gi
const HEADER = /\b(?:Bearer|Basic)\s+(?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{12,}/i
// Each: a command that takes one, and where in it.
const COMMANDS = [
  /\b(?:curl|http|https|wget|xh)\b[^\n|;]*?\s(?:-u|--user|-a|--auth|--proxy-user|-U)[ =]?["']?[^\s:"']{1,80}:([^\s"']{3,})/gi,
  /\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump|mycli)\b[^\n|;]*?\s-p([^\s"'-][^\s"']{2,})/gi,
  /\bsshpass\s+-p\s*["']?([^\s"']{3,})/gi,
  /\b(?:redis-cli|mongo|mongosh|mongodump|ldapsearch|docker login|podman login|helm|sqlcmd|7z[a]?|zip|unzip|rar|htpasswd|smbclient|lftp|ftp|psql|cqlsh|kinit)\b[^\n|;]*?\s(?:-a|-p|-P|-w|--pass)[ =]?["']?([^\s"'-][^\s"']{3,})/g,
  /\bnet\s+use\b[^\n]*?\s([^\s/\\:]{4,})\s+\/user:/gi,
  /\bpass:([^\s"']{4,})/g,
  /(?:^|\s)--?[a-z0-9-]{0,40}(?:password|passwd|passphrase|secret|token|api-?key|auth-?key|credential)[a-z0-9-]{0,40}(?:=|\s+)["']?([^\s"']{4,})/gi,
]
const given = (s) => {
  for (const m of s.matchAll(IN_ADDRESS)) if (!/^\d{2,5}(?:$|[/?#])/.test(m[2]) && !EMPTY.test(m[2]) && !NAMED.test(m[2])) return true
  for (const m of s.matchAll(AS_USER)) if (!EMPTY.test(m[1]) && (m[1].length >= 20 || (m[1].length >= 12 && /\d/.test(m[1]))) && !m[1].includes('.')) return true
  for (const m of s.matchAll(IN_QUERY)) if (!EMPTY.test(m[1]) && /\d/.test(m[1]) && /[A-Za-z]/.test(m[1])) return true
  for (const re of COMMANDS) for (const m of s.matchAll(re)) { const v = bare(m[1]); if (!EMPTY.test(m[1]) && !NAMED.test(v) && !/^\d{1,5}(?::\d+)?$/.test(v) && (mixed(v) ? !/^\d+:\d+$/.test(v) && !/^[./~]/.test(v) : isOne(v))) return true }
  return false
}
const set = (s) => {
  // NAME=value, as in a .env: whatever it's called, when the value is like a key.
  for (const m of s.matchAll(/(?:^|[\s;&"'`({,])(?:export\s+|set\s+|\$env:|-e\s+)?([A-Za-z_][A-Za-z0-9_.-]{1,60})\s?=\s?["']?([^\s"'`;,&|(){}<>]{6,400})/gm)) {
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
const SAID = /(?:^|[^A-Za-z0-9])([A-Za-z0-9_.-]{0,60}?(?:password|passwd|passphrase|pwd|secret|token|api[_-]?key|private[_-]?key|access[_-]?key|credentials?|passwort|kennwort|contraseña|senha))["']?[ \t]*[:=][ \t]*["']?([^\s"'`,;<>(){}]{4,})/giu
const named = (s) => { for (const m of s.matchAll(SAID)) { const code = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/.test(bare(m[2])); if (!code && isOne(m[2], { letters: /pass|pwd|kennwort|senha/i.test(m[1]) }) && !(HEX.test(m[2]) && m[2].length < 20)) return true } return false }

// Not a picture written as text, nor a file's hash in a lockfile.
const PICTURES = /\bdata:[\w.+-]+\/[\w.+-]+(?:;[\w=-]+)*,[^\s"')]+|\b(?:sha(?:1|256|384|512)-)[A-Za-z0-9+/=]+|(?<![A-Za-z0-9+/])(?:iVBORw0KGgo|\/9j\/|R0lGOD|UklGR|PHN2Zy|JVBERi)[A-Za-z0-9+/=\s]*/g
// (For a file, where the words for one stand beside a lot that isn't.)
export function certain(text) {
  const s = String(text || '').replace(PICTURES, ' ')
  return PRIVATE.test(s) || KNOWN.test(s) || HOOK.test(s) || HEADER.test(s) || given(s)
}
export function told(text) {
  const s = String(text || '').replace(PICTURES, ' ')
  return certain(s) || set(s) || named(s) || inWords(s)
}

// ---------- Though nothing says so ----------
const random = (run) => {
  const s = run.replace(/^[-_/=+]+|[-_/=+]+$/g, '')
  if (s.length < 20 || HEX.test(s) || UUID.test(s) || !/\d/.test(s) && s.length < 32) return false
  const letters = (/[a-z]/.test(s) ? 1 : 0) + (/[A-Z]/.test(s) ? 1 : 0)
  if (!letters || wordy(s) >= 0.45) return false
  // (Several ids, days or numbers in a row, with dashes between.)
  if (/^[A-Za-z]{0,12}(?:[-_/]?(?:[0-9a-f]+|\d+|[A-Z]{1,6}))+$/.test(s) && /[-_/]/.test(s) && letters < 2) return false
  let turns = 0
  const kind = (c) => (/[a-z]/.test(c) ? 1 : /[A-Z]/.test(c) ? 2 : /\d/.test(c) ? 3 : 4)
  for (let i = 1; i < s.length; i++) if (kind(s[i]) !== kind(s[i - 1])) turns++
  return letters === 2 ? turns / s.length >= 0.28 : /\d/.test(s) && turns / s.length >= 0.32
}
const anyRandom = (s) => (s.match(/[A-Za-z0-9+/_=-]{20,}/g) || []).some((run) => random(run) || (run.includes('/') && !isPath(run) && run.split('/').some((x) => x.length >= 24 && random(x))))
const sumsUp = (d) => { let n = 0; for (let i = 0; i < d.length; i++) { let x = Number(d[d.length - 1 - i]); if (i % 2) { x *= 2; if (x > 9) x -= 9 } n += x } return n % 10 === 0 }
const card = (s) => [...s.matchAll(/(?<![\d.-])(?:[3-6]\d{3}[ -]\d{4}[ -]\d{4}[ -]\d{4}|3[47]\d{2}[ -]\d{6}[ -]\d{5}|[4-6]\d{15}|3[47]\d{13})(?![\d.-])/g)].some((m) => sumsUp(m[0].replace(/\D/g, '')))
export function holds(text) {
  // (As a reader would have it: letters from another set made the usual ones, what can't be seen gone.)
  const s = String(text || '').normalize('NFKC').replace(INVISIBLE, '')
  if (told(s)) return true
  const rest = s.replace(PICTURES, ' ')
  if (card(rest) || anyRandom(rest)) return true
  // One split over lines, each line a piece of it.
  const joined = rest.replace(/(?<=[A-Za-z0-9+/=_-]{4})[ \t]*\r?\n[ \t]*(?=[A-Za-z0-9+/=_-]{6,}[ \t]*(?:\r?\n|$))/g, '')
  return joined !== rest && (KNOWN.test(joined) || (joined.match(/[A-Za-z0-9+/=_]{24,}/g) || []).some((x) => /[a-z]/.test(x) && /[A-Z]/.test(x) && /\d/.test(x) && random(x)))
}

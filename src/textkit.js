// Bridge AI's instant tools (src/tools.js, the ones marked local): jobs that are fixed rules, worked
// out with no model and nothing sent anywhere. In the window as you type or paste (tools/Instant.jsx),
// and on the computer for a file (server/tools/local.js), from these same plain functions: no page,
// no Node, so the phone and the server get the same answers.
//
// What they say back is data, and English where it's words (marked with tx for the translations, as
// src/tools.js is): the window shows it with t(), the server as it is.
//
// One file the app and the server share (desktop/stage.js copies it into the app).
const tx = (s) => s
const said = (why, at = {}) => ({ why, ...at })
// A template's {names} filled in, for the server (the window does it with t()).
export const fill = (s, v = {}) => String(s).replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? String(v[k]) : m))

const seg = (g) => { try { return typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: g }) : null } catch { return null } }
// What a person sees as one character (an emoji with its skin tone, a letter with its accent).
export function graphemes(s) {
  const g = seg('grapheme')
  return g ? Array.from(g.segment(s), (x) => x.segment) : Array.from(s)
}

// ---------- Count Words ----------
// Words as each language splits them (Chinese and Japanese too, which leave no spaces), characters as
// you see them, sentences, paragraphs (blocks with a blank line between) and lines; and how long it
// takes to read (238 words a minute) and to say aloud (150).
export function count(text) {
  const s = String(text ?? '')
  const ws = seg('word')
  const words = ws ? [...ws.segment(s)].filter((x) => x.isWordLike).length : (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length
  const gs = graphemes(s)
  const characters = gs.length
  const noSpaces = gs.filter((c) => !/^\s+$/u.test(c)).length
  const ss = seg('sentence')
  const sentences = ss ? [...ss.segment(s)].filter((x) => /[\p{L}\p{N}]/u.test(x.segment)).length : s.split(/[.!?。！？]+/u).filter((x) => /[\p{L}\p{N}]/u.test(x)).length
  const paragraphs = s.split(/\r?\n\s*\r?\n/).filter((p) => /\S/.test(p)).length
  const lines = s === '' ? 0 : s.split(/\r\n|\r|\n/).length
  return { words, characters, noSpaces, sentences, paragraphs, lines, reading: words / 238, speaking: words / 150 }
}

// ---------- Change Case ----------
export const CASES = ['title', 'sentence', 'upper', 'lower', 'camel', 'pascal', 'snake', 'kebab', 'constant']
// Small words a title leaves small (but first and last), as most style guides have them.
const SMALL = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'so', 'yet', 'as', 'at', 'by', 'in', 'of', 'off', 'on', 'per', 'to', 'up', 'via', 'vs', 'vs.', 'with', 'from', 'into', 'over'])
const capFirst = (w) => w.replace(/\p{L}/u, (c) => c.toUpperCase())
// A word that keeps its own capitals: NASA, iPhone, McDonald (unless it's shouted).
const ownCaps = (w, shouting) => !shouting && (/^\P{Ll}*\p{Lu}\P{Ll}*\p{Lu}\P{Ll}*$/u.test(w) || /\p{Ll}\p{Lu}/u.test(w))
// A line's words for code (camelCase, snake_case…): split at anything not a letter or digit, and where
// the capitals change (XMLHttpRequest: XML, Http, Request).
function codeWords(line) {
  return line.split(/[^\p{L}\p{N}]+/u).flatMap((part) => part.split(/(?<=\p{Ll})(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})|(?<=\p{L})(?=\p{N})(?<=[\p{Lu}\p{Ll}]{2})/u)).filter(Boolean)
}
// Words written in capitals because the text is (three or more in a row, or most of its letters):
// made small like the rest, not kept as names (NASA alone is a name; THIS IS LOUD isn't).
const capsWord = (w) => /\p{Lu}/u.test(w) && !/\p{Ll}/u.test(w)
function loudWords(parts) {
  const loud = new Set()
  const up = parts.join('').match(/\p{Lu}/gu)?.length || 0
  const low = parts.join('').match(/\p{Ll}/gu)?.length || 0
  const words = parts.map((p, i) => [p, i]).filter(([p]) => /\S/.test(p))
  if (up > 1 && up > low * 2) { for (const [, i] of words) loud.add(i); return loud }
  for (let k = 0; k < words.length; k++) {
    let e = k
    while (e < words.length && capsWord(words[e][0])) e++
    if (e - k >= 3) for (let z = k; z < e; z++) loud.add(words[z][1])
    k = Math.max(k, e)
  }
  return loud
}
export function changeCase(text, style) {
  const s = String(text ?? '')
  if (style === 'upper') return s.toUpperCase()
  if (style === 'lower') return s.toLowerCase()
  if (style === 'title') {
    return s.split(/(\r?\n)/).map((line) => {
      const parts = line.split(/(\s+)/)
      const loud = loudWords(parts)
      const idx = parts.map((p, i) => (/\S/.test(p) ? i : -1)).filter((i) => i >= 0)
      const first = idx[0]
      const last = idx[idx.length - 1]
      return parts.map((p, i) => {
        if (!/\S/.test(p)) return p
        if (ownCaps(p, loud.has(i))) return p
        const low = p.toLowerCase()
        // (After a colon, a dash or a sentence's end, a small word starts a part of its own.)
        const afterBreak = i > 0 && /[:—–.!?-]$/.test(parts[i - 2] || '')
        if (i !== first && i !== last && !afterBreak && SMALL.has(low.replace(/[^\p{L}.]/gu, ''))) return low
        return low.split('-').map(capFirst).join('-')
      }).join('')
    }).join('')
  }
  if (style === 'sentence') {
    let start = true
    const parts = s.split(/(\s+)/)
    const loud = loudWords(parts)
    return parts.map((p, i) => {
      if (!/\S/.test(p)) { if (/\n/.test(p)) start = true; return p }
      let w = ownCaps(p, loud.has(i)) ? p : p.toLowerCase()
      if (start && /\p{L}/u.test(w)) { w = capFirst(w); start = false }
      else if (w === 'i' || /^i['’]/.test(w)) w = capFirst(w)
      if (/[.!?。！？]["'”’)\]]*$/u.test(p)) start = true
      return w
    }).join('')
  }
  // Code styles: one line at a time, each line's words joined.
  return s.split(/(\r?\n)/).map((line) => {
    if (/^\r?\n$/.test(line)) return line
    const words = codeWords(line)
    if (!words.length) return line
    if (style === 'camel') return words.map((w, i) => (i ? capFirst(w.toLowerCase()) : w.toLowerCase())).join('')
    if (style === 'pascal') return words.map((w) => capFirst(w.toLowerCase())).join('')
    if (style === 'snake') return words.map((w) => w.toLowerCase()).join('_')
    if (style === 'kebab') return words.map((w) => w.toLowerCase()).join('-')
    if (style === 'constant') return words.map((w) => w.toUpperCase()).join('_')
    return line
  }).join('')
}

// ---------- Clean Links ----------
// The parts of a link that only say where you came from (utm_source, fbclid…) taken out, a link
// that goes through another site first (Google's, Facebook's, Outlook's Safe Links) as the one it
// goes to, and an Amazon product as its short link. The rest of the text stays as it is.
const TRACKING = new Set(['fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'mc_cid', 'mc_eid', 'igshid', 'igsh', 'yclid', 'twclid', 'ttclid', 'li_fat_id', 's_cid', 'mkt_tok', 'vero_id', 'vero_conv', 'oly_anon_id', 'oly_enc_id', 'rb_clickid', 'wickedid', '_ga', '_gl', '_hsenc', '_hsmi', '__hstc', '__hssc', '__hsfp', 'hsctatracking', 'spm', 'scid', 'ref_src', 'ref_url', 'trk', 'trkcampaign', 'sr_share', 'ncid', 'cmpid', 'epik', 'srsltid', 'sc_cid', 'ef_id', 'gad_source', 'gad_campaignid'])
const TRACKING_START = ['utm_', 'pk_', 'mtm_', 'hsa_', 'piwik_', 'matomo_', 'stm_']
// A share link's own marks, on the sites that add them.
const SHARE = [[/(^|\.)(youtube\.com|youtu\.be)$/i, ['si', 'feature', 'pp']], [/(^|\.)spotify\.com$/i, ['si', 'context']], [/(^|\.)(twitter\.com|x\.com)$/i, ['s', 't']], [/(^|\.)instagram\.com$/i, ['img_index']]]
// Sites a link goes through first: where the link it goes to is.
function through(u) {
  const h = u.hostname.toLowerCase()
  const q = (k) => u.searchParams.get(k)
  if (/(^|\.)google\.[a-z.]+$/.test(h) && u.pathname === '/url') return q('q') || q('url')
  if (/^(l|lm)\.facebook\.com$/.test(h) && u.pathname === '/l.php') return q('u')
  if (h === 'l.instagram.com') return q('u')
  if (/\.safelinks\.protection\.outlook\.com$/.test(h)) return q('url')
  if (/(^|\.)youtube\.com$/.test(h) && u.pathname === '/redirect') return q('q')
  if (/(^|\.)linkedin\.com$/.test(h) && /^\/redir\/redirect/.test(u.pathname)) return q('url')
  return null
}
export function cleanLink(raw) {
  const bare = !/^https?:\/\//i.test(raw)
  let u
  try { u = new URL(bare ? `https://${raw}` : raw) } catch { return { url: raw, removed: [] } }
  const removed = []
  for (let i = 0; i < 3; i++) {
    const to = through(u)
    if (!to || !/^https?:\/\//i.test(to)) break
    try { u = new URL(to); removed.push(tx('the detour')) } catch { break }
  }
  const h = u.hostname.toLowerCase()
  const asin = /(^|\.)amazon\.[a-z.]+$/.test(h) && /\/(?:dp|gp\/product|gp\/aw\/d)\/([A-Z0-9]{10})(?:[/?]|$)/i.exec(u.pathname)
  if (asin) {
    const short = `${u.protocol}//${u.host}/dp/${asin[1]}`
    if (short !== u.href) removed.push(tx('the extra parts of an Amazon link'))
    return { url: short, removed }
  }
  const own = SHARE.filter(([re]) => re.test(h)).flatMap(([, ks]) => ks)
  for (const k of [...u.searchParams.keys()]) {
    const lk = k.toLowerCase()
    if (TRACKING.has(lk) || TRACKING_START.some((p) => lk.startsWith(p)) || own.includes(lk)) { u.searchParams.delete(k); if (!removed.includes(k)) removed.push(k) }
  }
  let out = u.href
  if (!u.search && out.includes('?')) out = out.replace('?', '')
  // (As it was written: without https:// when it had none, without a / it didn't end with.)
  if (bare) out = out.replace(/^https:\/\//, '')
  if (!/\/$/.test(raw.split(/[?#]/)[0]) && u.pathname === '/' && !u.search && !u.hash) out = out.replace(/\/$/, '')
  return { url: removed.length ? out : raw, removed }
}
export function cleanLinks(text) {
  const s = String(text ?? '')
  const links = []
  const out = s.replace(/\bhttps?:\/\/[^\s<>"'`]+|\bwww\.[^\s<>"'`]+/gi, (m) => {
    // Punctuation after a link is the sentence's, not the link's (a ) only when it opened none).
    let link = m
    let tail = ''
    for (;;) {
      const last = link.slice(-1)
      if (/[.,;:!?'"”’>\]]/.test(last) || (last === ')' && (link.match(/\(/g) || []).length < (link.match(/\)/g) || []).length)) { tail = last + tail; link = link.slice(0, -1) } else break
    }
    const c = cleanLink(link)
    links.push({ from: link, to: c.url, removed: c.removed })
    return c.url + tail
  })
  return { text: out, links, cleaned: links.filter((l) => l.removed.length).length }
}

// ---------- Base64 ----------
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
export const utf8 = (s) => new TextEncoder().encode(String(s ?? ''))
export function toBase64(bytes, { url = false } = {}) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0)
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=')
  }
  return url ? out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : out
}
// Base64 back to bytes (the web's kind with - and _ too, and with or without its = at the end), or
// where it stops being Base64.
export function fromBase64(text) {
  const s = String(text ?? '').replace(/\s+/g, '')
  const bad = /[^A-Za-z0-9+/\-_=]/.exec(s)
  if (bad) return said(tx('That isn\'t Base64: “{char}” at character {at} isn\'t one of its letters.'), { char: bad[0], at: bad.index + 1 })
  const body = s.replace(/=+$/, '')
  if (body.includes('=')) return said(tx('That isn\'t Base64: it has an = before its end.'))
  if (body.length % 4 === 1) return said(tx('That isn\'t Base64: it\'s a letter too long or too short.'))
  const out = new Uint8Array(Math.floor((body.length * 3) / 4))
  let bits = 0, n = 0, j = 0
  for (const ch of body) {
    const v = ch === '-' ? 62 : ch === '_' ? 63 : B64.indexOf(ch)
    n = (n << 6) | v
    bits += 6
    if (bits >= 8) { bits -= 8; out[j++] = (n >> bits) & 255 }
  }
  return { bytes: out.subarray(0, j) }
}
// Bytes as text, when they're text (UTF-8 throughout, and not a file's bytes).
export function asText(bytes) {
  try {
    const s = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return /[\u0000-\u0008\u000e-\u001f]/.test(s) ? null : s
  } catch { return null }
}
// What kind of file some bytes are, by how they start: its ending, for a name to save it as.
export function kindOf(b) {
  const at = (...xs) => xs.every((x, i) => b[i] === x)
  if (at(0x89, 0x50, 0x4e, 0x47)) return 'png'
  if (at(0xff, 0xd8, 0xff)) return 'jpg'
  if (at(0x47, 0x49, 0x46, 0x38)) return 'gif'
  if (at(0x25, 0x50, 0x44, 0x46)) return 'pdf'
  if (at(0x50, 0x4b, 0x03, 0x04)) return 'zip'
  if (at(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45) return 'webp'
  if (at(0x1f, 0x8b)) return 'gz'
  return 'bin'
}
// Whether pasted text looks like Base64 already (so the form offers Decode).
export const looksBase64 = (text) => { const s = String(text || '').replace(/\s+/g, ''); if (s.length < 8 || s.length % 4 === 1 || !/^[A-Za-z0-9+/\-_]+=*$/.test(s) || !/\d|[+/=_-]|[a-z][A-Z]/.test(s)) return false; const d = fromBase64(s); return !!d.bytes && asText(d.bytes) != null }

// ---------- New UUIDs ----------
// Version 4 (random) or 7 (the time first, then random: they sort in the order they were made).
export function uuids(n = 5, { version = 4, upper = false, now = Date.now() } = {}) {
  const out = []
  const many = Math.max(1, Math.min(1000, Math.floor(Number(n)) || 1))
  let ms = now
  let seq = -1
  for (let i = 0; i < many; i++) {
    const b = new Uint8Array(16)
    globalThis.crypto.getRandomValues(b)
    if (Number(version) === 7) {
      // (Made in the same millisecond: a counter in the next 12 bits keeps them in order.)
      seq = seq < 0 ? b[6] & 0x03 : seq + 1
      if (seq > 0xfff) { ms++; seq = 0 }
      for (let k = 0; k < 6; k++) b[k] = Math.floor(ms / 2 ** (8 * (5 - k))) & 255
      b[6] = 0x70 | ((seq >> 8) & 0x0f)
      b[7] = seq & 255
    } else b[6] = (b[6] & 0x0f) | 0x40
    b[8] = (b[8] & 0x3f) | 0x80
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
    const id = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
    out.push(upper ? id.toUpperCase() : id)
  }
  return out
}

// ---------- Convert a Timestamp ----------
// A Unix timestamp (seconds, or milliseconds, microseconds or nanoseconds by how long it is), a date
// and time as written (2026-12-02 09:30, 2026-12-02T09:30:00Z, Tue, 2 Dec 2026 09:30 GMT), or
// nothing (now). A date without a time zone is in yours.
const UNITS = [[11, 1000, tx('seconds')], [14, 1, tx('milliseconds')], [17, 1e-3, tx('microseconds')], [20, 1e-6, tx('nanoseconds')]]
const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,9}))?)?)?\s*(Z|UTC|GMT|[+-]\d{2}(?::?\d{2})?)?$/i
export function readTime(input, now = Date.now()) {
  const s = String(input ?? '').trim()
  if (!s || /^now$/i.test(s)) return { ms: now, read: tx('now') }
  if (/^[-+]?\d+(\.\d+)?$/.test(s)) {
    const digits = s.replace(/^[-+]/, '').split('.')[0].replace(/^0+(?=\d)/, '').length
    const u = UNITS.find(([most]) => digits <= most)
    if (!u) return said(tx('That number is too long to be a timestamp.'))
    const ms = Number(s) * u[1]
    return Math.abs(ms) > 8.64e15 ? said(tx('That\'s further from 1970 than a date can be.')) : { ms: Math.round(ms), read: tx('a Unix timestamp in {unit}'), unit: u[2] }
  }
  const m = ISO.exec(s)
  if (m) {
    const [, y, mo, d, h = '0', mi = '0', sec = '0', frac = '0', zone] = m
    const parts = [Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(sec), Math.round(Number(`0.${frac}`) * 1000)]
    if (parts[1] > 11 || parts[2] < 1 || parts[2] > 31 || parts[3] > 23 || parts[4] > 59 || parts[5] > 60) return said(tx('That date or time isn\'t one that can be.'))
    let ms
    if (!zone) ms = new Date(...parts).getTime()
    else {
      ms = Date.UTC(...parts)
      const z = /^([+-])(\d{2}):?(\d{2})?$/.exec(zone)
      if (z) ms -= (z[1] === '-' ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3] || 0)) * 60000
    }
    if (new Date(ms).getUTCDate() !== parts[2] && !zone && new Date(ms).getDate() !== parts[2]) return said(tx('That date or time isn\'t one that can be.'))
    return { ms, read: zone ? tx('a date and time') : h === '0' && !m[4] ? tx('a date, at midnight in your time zone') : tx('a date and time in your time zone') }
  }
  const p = Date.parse(s)
  if (Number.isFinite(p)) return { ms: p, read: tx('a date and time') }
  return said(tx('That isn\'t a timestamp or a date Bridge AI can read. Try 1796203800 or 2026-12-02 09:30.'))
}
// The ways to write it: yours, UTC, ISO 8601, Unix in seconds and milliseconds, and how long ago.
export function timeRows(ms, { locale, timeZone, now = Date.now() } = {}) {
  const d = new Date(ms)
  const zone = (() => { try { return timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined } })()
  const local = (() => { try { return d.toLocaleString(locale, { dateStyle: 'full', timeStyle: 'long', timeZone: zone }) } catch { return d.toString() } })()
  const off = -d.getTimezoneOffset()
  const pad = (n, w = 2) => String(Math.abs(n)).padStart(w, '0')
  const isoLocal = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${d.getMilliseconds() ? `.${pad(d.getMilliseconds(), 3)}` : ''}${off === 0 ? 'Z' : `${off < 0 ? '-' : '+'}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`}`
  const ago = (() => {
    const diff = (ms - now) / 1000
    const a = Math.abs(diff)
    const [n, unit] = a < 60 ? [diff, 'second'] : a < 3600 ? [diff / 60, 'minute'] : a < 86400 ? [diff / 3600, 'hour'] : a < 86400 * 30 ? [diff / 86400, 'day'] : a < 86400 * 365 ? [diff / (86400 * 30.44), 'month'] : [diff / (86400 * 365.25), 'year']
    try { return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(n), unit) } catch { return '' }
  })()
  return [
    ['local', tx('In your time zone'), local, zone || ''],
    ['utc', tx('UTC'), d.toISOString().replace('T', ' ').replace(/\.000Z$/, 'Z').replace(/Z$/, ' UTC')],
    ['iso', tx('ISO 8601'), isoLocal],
    ['unix', tx('Unix (seconds)'), String(Math.floor(ms / 1000))],
    ['unixms', tx('Unix (milliseconds)'), String(ms)],
    ['ago', tx('From now'), ago],
  ]
}

// ---------- JSON ----------
// Read as it's written, so a number stays exactly as it is (an ID like 12345678901234567890 that a
// plain reader would round), with where it goes wrong, in words: line, column and what was expected.
// A tree: { t: 'o', m: [[keyRaw, key, node]] }, { t: 'a', v: [node] }, or { t: 's'|'n'|'l', raw }.
const DEEPEST = 1000
export function readJson(src) {
  const s = String(src ?? '')
  let i = s.charCodeAt(0) === 0xfeff ? 1 : 0
  const where = (at) => { const before = s.slice(0, at); const line = (before.match(/\n/g) || []).length + 1; return { at, line, col: at - before.lastIndexOf('\n') } }
  const fail = (why, at = i, v = {}) => { throw Object.assign(new Error(why), { said: true, ...where(at), v }) }
  const space = () => {
    for (;;) {
      while (i < s.length && /[ \t\n\r]/.test(s[i])) i++
      if (s[i] === '/' && (s[i + 1] === '/' || s[i + 1] === '*')) fail(tx('Comments aren\'t allowed in JSON.'))
      return
    }
  }
  const near = () => (s[i] === undefined ? tx('the end') : `“${(/^[^\s,:\]}]{1,16}/.exec(s.slice(i)) || [s[i]])[0]}”`)
  let keys = 0
  let deepest = 0
  const dups = []
  const value = (depth) => {
    if (depth > DEEPEST) fail(tx('It\'s nested more than {n} levels deep, which is more than this can read.'), i, { n: DEEPEST })
    deepest = Math.max(deepest, depth)
    space()
    const c = s[i]
    if (c === '{') {
      i++
      const m = []
      const seen = new Set()
      space()
      if (s[i] === '}') { i++; return { t: 'o', m } }
      for (;;) {
        space()
        if (s[i] === '}') fail(tx('There\'s a comma before the }: JSON has none after the last item.'), i - 1)
        if (s[i] === '\'') fail(tx('Names and text are in double quotes in JSON, not single ones.'))
        if (s[i] !== '"') fail(s[i] === undefined ? tx('It ends before the } that closes an object.') : tx('A name in double quotes was expected here, not {near}.'), i, { near: near() })
        const k = string()
        const key = JSON.parse(k)
        if (seen.has(key)) dups.push(key)
        seen.add(key)
        space()
        if (s[i] !== ':') fail(tx('A : was expected after the name {key}.'), i, { key: k })
        i++
        m.push([k, key, value(depth + 1)])
        keys++
        space()
        if (s[i] === ',') { i++; continue }
        if (s[i] === '}') { i++; return { t: 'o', m } }
        fail(s[i] === undefined ? tx('It ends before the } that closes an object.') : tx('A comma or a } was expected here, not {near}.'), i, { near: near() })
      }
    }
    if (c === '[') {
      i++
      const v = []
      space()
      if (s[i] === ']') { i++; return { t: 'a', v } }
      for (;;) {
        space()
        if (s[i] === ']') fail(tx('There\'s a comma before the ]: JSON has none after the last item.'), i - 1)
        v.push(value(depth + 1))
        space()
        if (s[i] === ',') { i++; continue }
        if (s[i] === ']') { i++; return { t: 'a', v } }
        fail(s[i] === undefined ? tx('It ends before the ] that closes a list.') : tx('A comma or a ] was expected here, not {near}.'), i, { near: near() })
      }
    }
    if (c === '"') return { t: 's', raw: string() }
    if (c === '\'') fail(tx('Names and text are in double quotes in JSON, not single ones.'))
    const num = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(s.slice(i, i + 400))
    if (num && num[0] !== '-') { i += num[0].length; if (/[\d.]/.test(s[i] || '')) fail(tx('That number isn\'t written as JSON writes one.')); return { t: 'n', raw: num[0] } }
    for (const w of ['true', 'false', 'null']) if (s.startsWith(w, i)) { i += w.length; return { t: 'l', raw: w } }
    if (/^(NaN|-?Infinity|undefined)/.test(s.slice(i, i + 10))) fail(tx('{near} isn\'t a value JSON has.'), i, { near: near() })
    fail(c === undefined ? (i === 0 || !s.slice(0, i).trim() ? tx('There\'s nothing here.') : tx('It ends before the value that was expected.')) : tx('A value was expected here, not {near}.'), i, { near: near() })
  }
  const string = () => {
    const start = i
    i++
    for (;;) {
      const c = s[i]
      if (c === undefined) fail(tx('Text that starts here has no closing ".'), start)
      if (c === '"') { i++; return s.slice(start, i) }
      if (c === '\\') {
        const e = s[i + 1]
        if (e === 'u') { if (!/^[0-9a-fA-F]{4}$/.test(s.slice(i + 2, i + 6))) fail(tx('\\u needs four hexadecimal digits after it.')); i += 6; continue }
        if (!'"\\/bfnrt'.includes(e || 'x')) fail(tx('\\{char} isn\'t an escape JSON has.'), i, { char: e || '' })
        i += 2
        continue
      }
      if (c < ' ') fail(c === '\n' ? tx('Text can\'t go over a line break in JSON: write \\n instead.') : tx('Text can\'t have a control character in it in JSON.'))
      i++
    }
  }
  try {
    const tree = value(0)
    space()
    if (i < s.length) fail(tx('There\'s more after the end of the JSON: {near}.'), i, { near: near() })
    return { tree, keys, depth: deepest, dups: [...new Set(dups)] }
  } catch (e) {
    if (!e.said) throw e
    return said(e.message, { line: e.line, col: e.col, pos: e.at, ...e.v })
  }
}
// The tree written out again: indent 2, 4 or '\t' (0: on one line), names in order when sort.
export function writeJson(tree, { indent = 2, sort = false } = {}) {
  const pad = indent === '\t' ? '\t' : ' '.repeat(Number(indent) || 0)
  const out = []
  const w = (n, lead) => {
    if (n.t === 'o' || n.t === 'a') {
      const items = n.t === 'o' ? (sort ? [...n.m].sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)) : n.m) : n.v
      const [open, close] = n.t === 'o' ? ['{', '}'] : ['[', ']']
      if (!items.length) { out.push(open + close); return }
      out.push(open)
      const inner = lead + pad
      items.forEach((x, k) => {
        if (pad) out.push(`\n${inner}`)
        if (n.t === 'o') { out.push(x[0], pad ? ': ' : ':'); w(x[2], inner) } else w(x, inner)
        if (k < items.length - 1) out.push(',')
      })
      if (pad) out.push(`\n${lead}`)
      out.push(close)
    } else out.push(n.raw)
  }
  w(tree, '')
  return out.join('')
}
export function formatJson(text, { indent = 2, sort = false } = {}) {
  const r = readJson(text)
  if (r.why) return r
  const top = r.tree.t === 'o' ? { kind: 'object', n: r.tree.m.length } : r.tree.t === 'a' ? { kind: 'list', n: r.tree.v.length } : { kind: 'value', n: 0 }
  return { text: writeJson(r.tree, { indent, sort }), top, keys: r.keys, depth: r.depth, dups: r.dups }
}

// ---------- CSV ↔ JSON ----------
export const looksJson = (text) => /^\s*[[{]/.test(String(text ?? '').replace(/^﻿/, ''))
// The column separator: whichever of , ; tab | splits the first lines most evenly.
function sepOf(s) {
  const lines = s.split(/\r?\n/).filter((l) => l.trim()).slice(0, 10)
  let best = ','
  let score = 0
  for (const d of [',', ';', '\t', '|']) {
    const n = lines.map((l) => l.replace(/"[^"]*"/g, '').split(d).length - 1)
    if (!n[0]) continue
    const even = n.filter((x) => x === n[0]).length
    const sc = even * 100 + n[0]
    if (sc > score) { score = sc; best = d }
  }
  return best
}
// Rows of cells, as a spreadsheet writes them: quotes around a cell with the separator, a quote ("")
// or a line break in it.
export function readCsv(text, { sep = null } = {}) {
  const s = String(text ?? '').replace(/^﻿/, '')
  const d = sep || sepOf(s)
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  let line = 1
  let opened = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else { if (c === '\n') line++; cell += c }
      continue
    }
    if (c === '"' && cell === '') { quoted = true; opened = line; continue }
    if (c === d) { row.push(cell); cell = ''; continue }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''; line++
      continue
    }
    cell += c
  }
  if (quoted) return said(tx('A quote opened on line {line} isn\'t closed.'), { line: opened })
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  // (Blank lines aren't rows.)
  return { rows: rows.filter((r) => r.length > 1 || r[0] !== ''), sep: d }
}
// A cell's value in JSON: a number or true/false when it reads back exactly so (02134 stays text).
const typed = (c) => (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(c) && String(Number(c)) === c ? Number(c) : c === 'true' ? true : c === 'false' ? false : c)
export function csvToJson(text, { header = true, types = true } = {}) {
  const r = readCsv(text)
  if (r.why) return r
  if (!r.rows.length) return said(tx('There\'s nothing here.'))
  const notes = []
  const widest = Math.max(...r.rows.map((x) => x.length))
  const val = (c) => (types ? typed(c) : c)
  let data
  let columns = widest
  if (header) {
    const head = r.rows[0]
    const seen = new Map()
    const names = Array.from({ length: widest }, (_, k) => {
      let n = (head[k] || '').trim() || fill(tx('Column {n}'), { n: k + 1 })
      if (seen.has(n)) { seen.set(n, seen.get(n) + 1); n = `${n} ${seen.get(n)}` } else seen.set(n, 1)
      return n
    })
    data = r.rows.slice(1).map((row) => Object.fromEntries(names.map((n, k) => [n, val(row[k] ?? '')])))
    columns = names.length
  } else data = r.rows.map((row) => row.map(val))
  const short = r.rows.filter((x) => x.length !== widest).length
  if (short) notes.push(short === 1 ? tx('One row had fewer cells than the others: the missing ones are empty.') : fill(tx('{n} rows had fewer cells than the others: the missing ones are empty.'), { n: short }))
  return { text: JSON.stringify(data, null, 2), rows: data.length, columns, sep: r.sep, notes }
}
const csvCell = (v, d) => (/["\r\n]/.test(v) || v.includes(d) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)
export function jsonToCsv(text, { sep = ',' } = {}) {
  const r = readJson(text)
  if (r.why) return r
  const cell = (n) => (n.t === 's' ? JSON.parse(n.raw) : n.t === 'n' ? n.raw : n.t === 'l' ? (n.raw === 'null' ? '' : n.raw) : writeJson(n, { indent: 0 }))
  const top = r.tree
  const list = top.t === 'a' ? top.v : top.t === 'o' ? [top] : null
  if (!list) return said(tx('JSON to CSV needs a list of rows ([…]) or one object ({…}).'))
  if (!list.length) return said(tx('The list is empty: there are no rows to write.'))
  let lines
  let columns
  if (list.every((x) => x.t === 'o')) {
    const names = []
    const have = new Set()
    for (const o of list) for (const [, k] of o.m) if (!have.has(k)) { have.add(k); names.push(k) }
    columns = names.length
    lines = [names.map((n) => csvCell(n, sep)).join(sep), ...list.map((o) => { const by = new Map(o.m.map(([, k, v]) => [k, v])); return names.map((n) => csvCell(by.has(n) ? cell(by.get(n)) : '', sep)).join(sep) })]
  } else if (list.every((x) => x.t === 'a')) {
    columns = Math.max(...list.map((x) => x.v.length))
    lines = list.map((a) => a.v.map((x) => csvCell(cell(x), sep)).join(sep))
  } else {
    columns = 1
    lines = list.map((x) => csvCell(cell(x), sep))
  }
  return { text: `${lines.join('\n')}\n`, rows: list.length, columns, notes: [] }
}

// ---------- Compare Two Texts ----------
// Line by line, the fewest changes that make the first the second (Myers' way), with the words that
// changed inside a changed line.
function myers(a, b, most) {
  const n = a.length, m = b.length
  const max = n + m
  const off = max + 1
  let v = new Int32Array(2 * max + 3)
  const trace = []
  for (let d = 0; d <= max; d++) {
    if (d > most) return null
    trace.push(v.slice(off - d - 1, off + d + 2))
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[x] === b[y]) { x++; y++ }
      v[off + k] = x
      if (x >= n && y >= m) {
        // Back through the steps: what's kept, taken out and put in.
        const ops = []
        let cx = n, cy = m
        for (let dd = d; dd > 0; dd--) {
          const pv = trace[dd]
          const at = (kk) => pv[kk + dd + 1]
          const kk = cx - cy
          const prevK = kk === -dd || (kk !== dd && at(kk - 1) < at(kk + 1)) ? kk + 1 : kk - 1
          const px = at(prevK)
          const py = px - prevK
          while (cx > px && cy > py) { ops.push(['=', --cx, --cy]) }
          if (cx === px) ops.push(['+', null, --cy])
          else ops.push(['-', --cx, null])
        }
        while (cx > 0 && cy > 0) ops.push(['=', --cx, --cy])
        return ops.reverse()
      }
    }
  }
  return null
}
const ids = (list, norm) => { const map = new Map(); return list.map((x) => { const k = norm(x); if (!map.has(k)) map.set(k, map.size); return map.get(k) }) }
// Two runs of line numbers as changes: the same start and end first, then Myers' way when they're
// close; when they're far apart, lines that are in each once (and so must be the same line) hold
// the rest in place, and the parts between them are worked out the same way (patience). ops:
// ['=', x, y], ['-', x, null], ['+', null, y]. rough: some part was too far apart to line up.
function lineUp(a, b, ax = 0, bx = 0, out = { ops: [], rough: false }, depth = 0) {
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) { out.ops.push(['=', ax + p, bx + p]); p++ }
  let q = 0
  while (q < a.length - p && q < b.length - p && a[a.length - 1 - q] === b[b.length - 1 - q]) q++
  const ma = a.slice(p, a.length - q), mb = b.slice(p, b.length - q)
  const end = () => { for (let k = 0; k < q; k++) out.ops.push(['=', ax + a.length - q + k, bx + b.length - q + k]) }
  const all = () => { for (let k = 0; k < ma.length; k++) out.ops.push(['-', ax + p + k, null]); for (let k = 0; k < mb.length; k++) out.ops.push(['+', null, bx + p + k]) }
  if (!ma.length || !mb.length) { all(); end(); return out }
  const close = ma.length * mb.length < 4e6 || depth > 30 ? myers(ma, mb, 1500) : null
  if (close) { for (const [t, x, y] of close) out.ops.push([t, x == null ? null : ax + p + x, y == null ? null : bx + p + y]); end(); return out }
  // Lines in each part exactly once, in the order they're in the first, kept where the second has
  // them in the same order (the longest such run).
  const once = (arr) => { const c = new Map(); arr.forEach((v, k) => c.set(v, c.has(v) ? -1 : k)); return c }
  const ca = once(ma), cb = once(mb)
  const pairs = []
  ca.forEach((k, v) => { if (k >= 0 && cb.get(v) >= 0) pairs.push([k, cb.get(v)]) })
  pairs.sort((x, y) => x[0] - y[0])
  const tails = [], prev = new Int32Array(pairs.length).fill(-1)
  pairs.forEach(([, y], k) => {
    let lo = 0, hi = tails.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pairs[tails[mid]][1] < y) lo = mid + 1; else hi = mid }
    if (lo > 0) prev[k] = tails[lo - 1]
    tails[lo] = k
  })
  const anchors = []
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) anchors.push(pairs[k])
  anchors.reverse()
  if (!anchors.length) {
    const far = myers(ma, mb, 1500)
    if (far) for (const [t, x, y] of far) out.ops.push([t, x == null ? null : ax + p + x, y == null ? null : bx + p + y])
    else { out.rough = true; all() }
    end()
    return out
  }
  let x0 = 0, y0 = 0
  for (const [x, y] of [...anchors, [ma.length, mb.length]]) {
    lineUp(ma.slice(x0, x), mb.slice(y0, y), ax + p + x0, bx + p + y0, out, depth + 1)
    if (x < ma.length) out.ops.push(['=', ax + p + x, bx + p + y])
    x0 = x + 1
    y0 = y + 1
  }
  end()
  return out
}
const tokens = (s) => s.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || []
// The words of two lines: [['=', 'same '], ['-', 'old'], ['+', 'new']].
export function wordDiff(a, b) {
  const ta = tokens(a), tb = tokens(b)
  const all = ids([...ta, ...tb], (x) => x)
  const ops = myers(all.slice(0, ta.length), all.slice(ta.length), 400)
  if (!ops) return { a: [['-', a]], b: [['+', b]] }
  const left = [], right = []
  const put = (arr, t, s) => { const last = arr[arr.length - 1]; if (last && last[0] === t) last[1] += s; else arr.push([t, s]) }
  for (const [t, x, y] of ops) {
    if (t === '=') { put(left, '=', ta[x]); put(right, '=', tb[y]) } else if (t === '-') put(left, '-', ta[x]); else put(right, '+', tb[y])
  }
  return { a: left, b: right }
}
const splitLines = (s) => { const l = String(s ?? '').split(/\r\n|\r|\n/); if (l.length > 1 && l[l.length - 1] === '') l.pop(); return l }
export function compare(first, second, { space = false, letterCase = false } = {}) {
  const a = splitLines(first), b = splitLines(second)
  const norm = (x) => { let y = x; if (space) y = y.replace(/\s+/g, ' ').trim(); if (letterCase) y = y.toLowerCase(); return y }
  const all = ids([...a, ...b], norm)
  const { ops, rough } = lineUp(all.slice(0, a.length), all.slice(a.length))
  const rows = ops.map(([t, x, y]) => ({ t, a: x == null ? null : x + 1, b: y == null ? null : y + 1, text: t === '+' ? b[y] : a[x] }))
  // A run taken out next to a run put in: their lines paired, with the words that changed.
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].t !== '-') continue
    let j = i
    while (j < rows.length && rows[j].t === '-') j++
    let k = j
    while (k < rows.length && rows[k].t === '+') k++
    const n = Math.min(j - i, k - j)
    for (let z = 0; z < n && z < 200; z++) { const w = wordDiff(rows[i + z].text, rows[j + z].text); rows[i + z].words = w.a; rows[j + z].words = w.b }
    i = k - 1
  }
  const removed = rows.filter((r) => r.t === '-').length
  const added = rows.filter((r) => r.t === '+').length
  return { rows, removed, added, same: !removed && !added, rough, lines: [a.length, b.length] }
}
// The changes as a unified diff (- and +, with three lines around each), to copy.
export function unified(c, { names = ['first', 'second'], around = 3 } = {}) {
  const r = c.rows
  const keep = new Set()
  r.forEach((x, i) => { if (x.t !== '=') for (let k = Math.max(0, i - around); k <= Math.min(r.length - 1, i + around); k++) keep.add(k) })
  const out = [`--- ${names[0]}`, `+++ ${names[1]}`]
  let i = 0
  while (i < r.length) {
    if (!keep.has(i)) { i++; continue }
    let j = i
    while (j < r.length && keep.has(j)) j++
    const part = r.slice(i, j)
    const a0 = part.find((x) => x.a != null)?.a ?? 0
    const b0 = part.find((x) => x.b != null)?.b ?? 0
    out.push(`@@ -${a0},${part.filter((x) => x.t !== '+').length} +${b0},${part.filter((x) => x.t !== '-').length} @@`)
    for (const x of part) out.push(`${x.t === '=' ? ' ' : x.t}${x.text}`)
    i = j
  }
  return `${out.join('\n')}\n`
}

// ---------- Inspect Characters ----------
// Each character as you see it, and the code points it's made of: what each is, U+ its number and its
// bytes in UTF-8; what's invisible or isn't a plain space; and letters from another alphabet that
// look like Latin ones (a Cyrillic а in an English word).
const NAMES = {
  0x09: 'Tab', 0x0a: 'Line break (LF)', 0x0d: 'Carriage return (CR)', 0x20: tx('Space character'), 0xa0: 'No-break space', 0xad: 'Soft hyphen',
  0x034f: 'Combining grapheme joiner', 0x061c: 'Arabic letter mark', 0x115f: 'Hangul choseong filler', 0x1160: 'Hangul jungseong filler', 0x180e: 'Mongolian vowel separator',
  0x2000: 'En quad', 0x2001: 'Em quad', 0x2002: 'En space', 0x2003: 'Em space', 0x2004: 'Three-per-em space', 0x2005: 'Four-per-em space', 0x2006: 'Six-per-em space', 0x2007: 'Figure space', 0x2008: 'Punctuation space', 0x2009: 'Thin space', 0x200a: 'Hair space',
  0x200b: 'Zero width space', 0x200c: 'Zero width non-joiner', 0x200d: 'Zero width joiner', 0x200e: 'Left-to-right mark', 0x200f: 'Right-to-left mark',
  0x2028: 'Line separator', 0x2029: 'Paragraph separator', 0x202a: 'Left-to-right embedding', 0x202b: 'Right-to-left embedding', 0x202c: 'Pop directional formatting', 0x202d: 'Left-to-right override', 0x202e: 'Right-to-left override', 0x202f: 'Narrow no-break space',
  0x205f: 'Medium mathematical space', 0x2060: 'Word joiner', 0x2061: 'Function application', 0x2062: 'Invisible times', 0x2063: 'Invisible separator', 0x2064: 'Invisible plus',
  0x2066: 'Left-to-right isolate', 0x2067: 'Right-to-left isolate', 0x2068: 'First strong isolate', 0x2069: 'Pop directional isolate', 0x3000: 'Ideographic space', 0x3164: 'Hangul filler',
  0xfe0e: 'Text style', 0xfe0f: 'Emoji style', 0xfeff: 'Byte order mark (zero width no-break space)', 0xfffc: 'Object replacement character', 0xfffd: 'Replacement character (a character that couldn\'t be read)',
  0x2018: 'Left single quotation mark', 0x2019: 'Right single quotation mark', 0x201c: 'Left double quotation mark', 0x201d: 'Right double quotation mark', 0x2013: 'En dash', 0x2014: 'Em dash', 0x2026: 'Ellipsis', 0x2212: 'Minus sign',
}
// Invisible: taken out of a clean copy (a zero width joiner only outside emoji and the scripts that need it).
const HIDDEN = new Set([0xad, 0x034f, 0x061c, 0x115f, 0x1160, 0x180e, 0x200b, 0x200c, 0x200d, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0x2066, 0x2067, 0x2068, 0x2069, 0x3164, 0xfeff])
const SCRIPTS = ['Latin', 'Greek', 'Cyrillic', 'Armenian', 'Hebrew', 'Arabic', 'Syriac', 'Thaana', 'Devanagari', 'Bengali', 'Gurmukhi', 'Gujarati', 'Oriya', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Sinhala', 'Thai', 'Lao', 'Tibetan', 'Myanmar', 'Georgian', 'Hangul', 'Ethiopic', 'Khmer', 'Mongolian', 'Hiragana', 'Katakana', 'Bopomofo', 'Han']
const SCRIPT_RE = Object.fromEntries(SCRIPTS.map((s) => [s, new RegExp(`^\\p{Script=${s}}$`, 'u')]))
const scriptOf = (ch) => SCRIPTS.find((s) => SCRIPT_RE[s].test(ch)) || null
const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`
const utf8Of = (ch) => Array.from(utf8(ch), (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')
// What a code point is: kind (letter, mark, digit, number, punctuation, symbol, emoji, space, control,
// format, private, unassigned, broken), its script for a letter, and its name when it's one to know.
export function codePoint(cp) {
  const ch = String.fromCodePoint(cp)
  const name = NAMES[cp] || null
  let kind
  if (/\p{Cs}/u.test(ch)) kind = 'broken'
  else if (/\p{Extended_Pictographic}/u.test(ch) && cp > 0xff) kind = 'emoji'
  else if (/\p{Emoji_Modifier}/u.test(ch)) kind = 'emoji'
  else if (/\p{L}/u.test(ch)) kind = 'letter'
  else if (/\p{M}/u.test(ch)) kind = 'mark'
  else if (/\p{Nd}/u.test(ch)) kind = 'digit'
  else if (/\p{N}/u.test(ch)) kind = 'number'
  else if (/\p{Zs}|\p{Zl}|\p{Zp}/u.test(ch)) kind = 'space'
  else if (/\p{Cc}/u.test(ch)) kind = 'control'
  else if (/\p{Cf}/u.test(ch)) kind = 'format'
  else if (/\p{P}/u.test(ch)) kind = 'punctuation'
  else if (/\p{S}/u.test(ch)) kind = 'symbol'
  else if (/\p{Co}/u.test(ch)) kind = 'private'
  else kind = 'unassigned'
  if (cp === 0xfe0e || cp === 0xfe0f || cp === 0x200d) kind = 'format'
  if (cp === 0x115f || cp === 0x1160 || cp === 0x3164) kind = 'format'
  return { cp, hex: hex(cp), ch, kind, script: kind === 'letter' || kind === 'mark' ? scriptOf(ch) : null, name, utf8: utf8Of(ch), hidden: HIDDEN.has(cp), oddSpace: kind === 'space' && cp !== 0x20 }
}
const SHOWN = 3000
export function inspect(text) {
  const s = String(text ?? '')
  const gs = graphemes(s)
  const list = []
  let points = 0
  const hidden = []
  const spaces = []
  let at = 0
  for (const g of gs) {
    const cps = Array.from(g, (c) => c.codePointAt(0))
    points += cps.length
    const parts = cps.map(codePoint)
    const emoji = parts.some((p) => p.kind === 'emoji')
    parts.forEach((p) => {
      // (A joiner inside an emoji, or in a script that joins letters with it, is part of the character.)
      if (p.hidden && !((p.cp === 0x200d || p.cp === 0x200c || p.cp === 0xfe0f) && (emoji || parts.some((x) => x.script && x.script !== 'Latin')))) hidden.push({ at: at + 1, ...p })
      if (p.oddSpace) spaces.push({ at: at + 1, ...p })
    })
    if (list.length < SHOWN) list.push({ at: at + 1, g, parts })
    at++
  }
  // Words with letters from two alphabets that look alike (paypaI with a Cyrillic а).
  const mixed = []
  // (A word with something invisible in it is still one word.)
  for (const raw of s.match(/[\p{L}\p{M}\u00AD\u200B-\u200D\u2060\uFEFF]+/gu) || []) {
    const w = raw.replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, '')
    const sc = new Set(Array.from(w, scriptOf).filter(Boolean))
    if (sc.has('Latin') && (sc.has('Cyrillic') || sc.has('Greek')) && !mixed.includes(w)) mixed.push(w)
    if (mixed.length >= 20) break
  }
  const scripts = [...new Set(gs.slice(0, 20000).flatMap((g) => Array.from(g, scriptOf)).filter(Boolean))]
  const clean = hidden.length ? Array.from(s).filter((c, k, all) => {
    const cp = c.codePointAt(0)
    if (!HIDDEN.has(cp)) return true
    if (cp === 0x200d || cp === 0x200c) { const prev = all[k - 1] || '', next = all[k + 1] || ''; return /\p{Extended_Pictographic}|\p{Emoji_Modifier}|️/u.test(prev + next) || [prev, next].some((x) => { const sc = scriptOf(x); return sc && sc !== 'Latin' }) }
    return false
  }).join('') : s
  return { characters: gs.length, points, bytes: utf8(s).length, list, more: Math.max(0, gs.length - list.length), hidden, spaces, mixed, scripts, clean }
}

// ---------- Placeholder Text ----------
const LOREM = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure in reprehenderit voluptate velit esse cillum fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim id est laborum'.split(' ')
const FIRST = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.'
// paragraphs of them, each of a few sentences; seed: another set of the same words each time.
export function lorem(n = 3, { classic = true, seed = 1 } = {}) {
  let x = (Math.floor(Number(seed)) || 1) >>> 0
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296 }
  const sentence = () => {
    const len = 6 + Math.floor(rnd() * 10)
    const w = Array.from({ length: len }, () => LOREM[Math.floor(rnd() * LOREM.length)])
    if (len > 9) w[Math.floor(len / 2)] += ','
    const s = w.join(' ')
    return `${s[0].toUpperCase()}${s.slice(1)}.`
  }
  const many = Math.max(1, Math.min(50, Math.floor(Number(n)) || 1))
  return Array.from({ length: many }, (_, p) => {
    const ss = Array.from({ length: 4 + Math.floor(rnd() * 4) }, sentence)
    if (p === 0 && classic) ss[0] = FIRST
    return ss.join(' ')
  }).join('\n\n')
}

// ---------- Hashes of text ----------
// SHA-256, SHA-1 and MD5 of text's bytes (UTF-8), here in plain code: the window has no other way
// everywhere (a page that isn't on https or this computer has no crypto.subtle). A file's are worked
// out on the computer (server/tools/local.js).
const rotl = (x, n) => (x << n) | (x >>> (32 - n))
const rotr = (x, n) => (x >>> n) | (x << (32 - n))
const hexOf = (words, little = false) => words.map((w) => { const v = w >>> 0; return little ? [0, 8, 16, 24].map((s) => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('') : v.toString(16).padStart(8, '0') }).join('')
function blocks(bytes, little) {
  const len = bytes.length
  const n = (((len + 8) >> 6) + 1) * 16
  const w = new Int32Array(n)
  for (let i = 0; i < len; i++) w[i >> 2] |= bytes[i] << (little ? (i % 4) * 8 : 24 - (i % 4) * 8)
  w[len >> 2] |= 0x80 << (little ? (len % 4) * 8 : 24 - (len % 4) * 8)
  const bits = len * 8
  if (little) { w[n - 2] = bits >>> 0; w[n - 1] = Math.floor(bits / 4294967296) } else { w[n - 1] = bits >>> 0; w[n - 2] = Math.floor(bits / 4294967296) }
  return w
}
const K256 = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]
export function sha256(bytes) {
  const w = blocks(bytes, false)
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  const m = new Int32Array(64)
  for (let o = 0; o < w.length; o += 16) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) m[i] = w[o + i]
      else { const a = m[i - 15], b = m[i - 2]; m[i] = (m[i - 16] + (rotr(a, 7) ^ rotr(a, 18) ^ (a >>> 3)) + m[i - 7] + (rotr(b, 17) ^ rotr(b, 19) ^ (b >>> 10))) | 0 }
    }
    let [a, b, c, d, e, f, g, hh] = h
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + m[i]) | 0
      const t2 = ((rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + hh) | 0
  }
  return hexOf(h)
}
export function sha1(bytes) {
  const w = blocks(bytes, false)
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]
  const m = new Int32Array(80)
  for (let o = 0; o < w.length; o += 16) {
    for (let i = 0; i < 80; i++) m[i] = i < 16 ? w[o + i] : rotl(m[i - 3] ^ m[i - 8] ^ m[i - 14] ^ m[i - 16], 1)
    let [a, b, c, d, e] = h
    for (let i = 0; i < 80; i++) {
      const [f, k] = i < 20 ? [(b & c) | (~b & d), 0x5a827999] : i < 40 ? [b ^ c ^ d, 0x6ed9eba1] : i < 60 ? [(b & c) | (b & d) | (c & d), 0x8f1bbcdc] : [b ^ c ^ d, 0xca62c1d6]
      const t = (rotl(a, 5) + f + e + k + m[i]) | 0
      e = d; d = c; c = rotl(b, 30); b = a; a = t
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0; h[4] = (h[4] + e) | 0
  }
  return hexOf(h)
}
const S5 = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
const K5 = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0)
export function md5(bytes) {
  const w = blocks(bytes, true)
  const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]
  for (let o = 0; o < w.length; o += 16) {
    let [a, b, c, d] = h
    for (let i = 0; i < 64; i++) {
      const r = i >> 4
      const [f, g] = r === 0 ? [(b & c) | (~b & d), i] : r === 1 ? [(d & b) | (~d & c), (5 * i + 1) % 16] : r === 2 ? [b ^ c ^ d, (3 * i + 5) % 16] : [c ^ (b | ~d), (7 * i) % 16]
      const t = d
      d = c; c = b
      b = (b + rotl((a + f + K5[i] + w[o + g]) | 0, S5[r * 4 + (i % 4)])) | 0
      a = t
    }
    h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d) | 0
  }
  return hexOf(h, true)
}
export const HASHES = [['sha256', 'SHA-256'], ['sha1', 'SHA-1'], ['md5', 'MD5']]
export const hashText = (text) => { const b = utf8(text); return { sha256: sha256(b), sha1: sha1(b), md5: md5(b), bytes: b.length } }
// A checksum given to check against: which of them it is (in any case, with spaces or colons in it).
export function matchHash(hashes, given) {
  const g = String(given || '').toLowerCase().replace(/[\s:-]+/g, '')
  if (!g) return null
  const hit = HASHES.find(([k]) => hashes[k] === g)
  return hit ? { ok: true, which: hit[1] } : { ok: false }
}

// ---------- Test a Regex ----------
// The matches of a pattern in some text, with their groups: at most MATCHES, and the pattern's own
// error in words. (The window runs it away from the page, with a time limit: tools/Instant.jsx.)
export const MATCHES = 1000
export function regexMatches(pattern, flags, text) {
  let re
  const f = [...new Set(String(flags || '').replace(/[^dgimsuyv]/g, '').split(''))].join('')
  try { re = new RegExp(String(pattern ?? ''), f.includes('g') ? f : `${f}g`) } catch (e) { return said(tx('That pattern isn\'t one JavaScript can read: {error}'), { error: String(e.message).replace(/^Invalid regular expression: /, '') }) }
  const out = []
  const s = String(text ?? '')
  let m
  let guard = 0
  while ((m = re.exec(s)) && out.length < MATCHES) {
    out.push({ at: m.index, end: m.index + m[0].length, text: m[0], groups: m.slice(1).map((x) => (x === undefined ? null : x)), named: m.groups ? { ...m.groups } : null })
    if (m[0] === '') re.lastIndex += s.codePointAt(re.lastIndex) > 0xffff ? 2 : 1
    if (!f.includes('g')) break
    if (++guard > 100000) break
  }
  return { matches: out, more: !!m && out.length >= MATCHES }
}
// A comparison as it's shown: the changes with `around` lines the same on each side, the rest of
// what's the same as a gap ({ t: 'gap', n }), at most `most` lines (cut: there was more), and a
// line longer than LINE (minified code, say) shown up to there (long).
const LINE = 2000
const shortLine = (x) => (x.text && x.text.length > LINE ? { ...x, text: `${x.text.slice(0, LINE)}…`, words: null, long: true } : x)
export function changesOnly(c, { around = 3, most = 3000 } = {}) {
  const r = c.rows
  const keep = new Uint8Array(r.length)
  r.forEach((x, i) => { if (x.t !== '=') for (let k = Math.max(0, i - around); k <= Math.min(r.length - 1, i + around); k++) keep[k] = 1 })
  const rows = []
  let gap = 0
  let cut = false
  for (let i = 0; i < r.length; i++) {
    if (!keep[i]) { gap++; continue }
    if (gap) { rows.push({ t: 'gap', n: gap }); gap = 0 }
    if (rows.length >= most) { cut = true; break }
    rows.push(shortLine(r[i]))
  }
  if (gap && !cut) rows.push({ t: 'gap', n: gap })
  return { ...c, rows, cut }
}

// ---------- Password Generator ----------
// Made with the device's own secure random numbers (crypto.getRandomValues), each pick even across
// what it picks from (no modulo bias), and kept nowhere. chars: letters, with numbers and symbols if
// asked, and none that look alike (0 O 1 l I |) if asked, with at least one of each kind asked for;
// words: a passphrase from a list (EFF's long list of 7,776, src/effwords.js), joined by a separator.
// bits: how many guesses it would take, as a power of two, from what it was picked from.
const LOOK_ALIKE = /[0O1lI|`'"]/g
export const PASSWORD_SETS = { lower: 'abcdefghijkmnopqrstuvwxyz' + 'l', upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ' + 'IO', digits: '0123456789', symbols: '!#$%&*+-=?@^_~.:,;/|()[]{}<>' }
function pickIndex(n) {
  // The largest multiple of n under 2^32: a number above it is drawn again.
  const top = Math.floor(0x100000000 / n) * n
  const b = new Uint32Array(1)
  for (;;) { globalThis.crypto.getRandomValues(b); if (b[0] < top) return b[0] % n }
}
export function password({ mode = 'chars', length = 18, numbers = true, symbols = true, plain = false, words = 6, separator = '-', list = null } = {}) {
  if (mode === 'words') {
    const n = Math.max(3, Math.min(12, Math.floor(Number(words)) || 6))
    if (!list?.length) return { why: tx('The word list isn\'t here yet.') }
    const picked = Array.from({ length: n }, () => list[pickIndex(list.length)])
    const text = picked.join(separator === 'space' ? ' ' : separator)
    return { text, bits: n * Math.log2(list.length), length: text.length, words: n }
  }
  const len = Math.max(8, Math.min(64, Math.floor(Number(length)) || 18))
  const clean = (s) => [...new Set(plain ? s.replace(LOOK_ALIKE, '') : s)].join('')
  const sets = [clean(PASSWORD_SETS.lower), clean(PASSWORD_SETS.upper), numbers && clean(PASSWORD_SETS.digits), symbols && clean(PASSWORD_SETS.symbols)].filter(Boolean)
  const all = sets.join('')
  // One of each kind asked for, then the rest from all of them, shuffled (Fisher–Yates).
  const out = sets.map((s) => s[pickIndex(s.length)])
  while (out.length < len) out.push(all[pickIndex(all.length)])
  for (let i = out.length - 1; i > 0; i--) { const j = pickIndex(i + 1); [out[i], out[j]] = [out[j], out[i]] }
  return { text: out.join(''), bits: len * Math.log2(all.length), length: len }
}
// How strong, in words, from its bits.
export const strength = (bits) => (bits >= 100 ? tx('Very strong') : bits >= 75 ? tx('Strong') : bits >= 50 ? tx('Fair') : tx('Weak'))

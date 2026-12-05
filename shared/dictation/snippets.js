// Snippets (Settings › Meetings & Voice › Dictation › Words and Snippets): a phrase you say ("my
// address", "my calendar link") typed as the text you saved for it. No model: the same in the
// desktop app, a browser and the phone, with Tidy what I say on or off. Kept in config.json on this
// computer (dictation.snippets: [{ say, text }]), and never given to a model: tidying sees the phrase
// you said, and the text goes in its place after.
//   Said on its own (the whole dictation, whatever its case and punctuation): the text, as it is,
//     with nothing added (no capital, no full stop) and nothing tidied.
//   Said among other words: replaced where it's said as whole words, any case, with spaces or
//     hyphens between them; never inside another word ("my addresses", "my address's", "submy
//     address" are left as they are). The longest first, when one is part of another.
//   A full stop after it (the light cleanup's, or the model's) stays, unless its text ends with one of
//     its own or with a link, a path or an address, where it would read as part of it.
export const SNIPPETS_MAX = 200
export const SAY_MAX = 60
export const TEXT_MAX = 4000

// What a phrase is made of, for matching: its letters and digits, in lower case, a space between.
export const phraseKey = (s) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// The list, checked: a phrase of two letters or more and some text; the first for a phrase wins.
export function snippetsOf(list) {
  const out = []
  const seen = new Set()
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || typeof x !== 'object' || typeof x.text !== 'string') continue
    const say = String(x.say ?? '').replace(/\s+/g, ' ').trim().slice(0, SAY_MAX)
    const k = phraseKey(say)
    const text = x.text.slice(0, TEXT_MAX)
    if (k.length < 2 || !text.trim() || seen.has(k)) continue
    seen.add(k)
    out.push({ say, text, k })
    if (out.length >= SNIPPETS_MAX) break
  }
  return out
}

// The whole dictation is one of the phrases: its text; else null.
export function wholeSnippet(said, list) {
  const k = phraseKey(said)
  if (!k) return null
  return snippetsOf(list).find((x) => x.k === k)?.text ?? null
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Ends with a full stop (or ? ! …) of its own, or a link, a path, an email address or a file name.
const OWN_END = /[.!?…]$|:\/\/\S*$|[/\\@]\S*$|\.[\p{L}\p{N}]+$/u
// Every phrase said among other words, replaced by its text.
export function expandSnippets(text, list) {
  const s = String(text ?? '')
  const all = snippetsOf(list)
  if (!s || !all.length) return s
  const alt = all.map((x) => x.k).sort((a, b) => b.length - a.length).map((k) => k.split(' ').map(esc).join("[\\s'’-]+")).join('|')
  // (Whole words: no letter or digit just before it, nor just after it, nor an apostrophe and one.)
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?!['’]?[\\p{L}\\p{N}])(\\.(?!\\.))?`, 'giu')
  return s.replace(re, (m, dot) => {
    const body = dot ? m.slice(0, -1) : m
    const hit = all.find((x) => x.k === phraseKey(body))
    if (!hit) return m
    return hit.text + (dot && !OWN_END.test(hit.text.trimEnd()) ? dot : '')
  })
}

// What AI Assist puts in front of you while a meeting goes on: the rules that count, merge and
// leave off (meetings.js boardLook and assist ask the model; what it answers goes through here).
// In code, not only in the prompt, so a model that says too much, or the same thing five times,
// doesn't fill a daily scrum's board. Pure: no files, no model.
//   The board takes decisions, blockers and work given to someone, in every kind of meeting: at most
// BOARD_MOST a look, taken in turn from each, in the order the model gave them (the most important
// first). The same thing said again goes with the one that's there, which gets the owner or the
// date it was missing. What's left off is kept with why (board.json's left), so nothing it heard
// is lost: the meeting's Board has it under a count, to put on the board with a click.

export const PUT = ['decision', 'blocker', 'action']
export const BOARD_MOST = 3

const STOP = new Set(['the', 'and', 'for', 'with', 'that', 'this', 'will', 'are', 'was', 'our', 'its', 'has', 'have', 'from', 'into', 'about', 'should', 'need', 'needs'])
// The words that say what a sentence is about.
export const gist = (s) => new Set(String(s || '').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase()

// ---------- The same thing? ----------
// Said another way: the same words but for their endings, and for the verbs any work is said with
// ("fix the login timeout", "finish fixing the login timeout"). Never the same: other numbers
// (ticket 31, ticket 32), someone else's, or the opposite ("don't ship on Friday"). When in doubt
// they're two: one too many on the board is better than one lost in another.
const WORK = new Set(['finish', 'complete', 'continue', 'work', 'keep', 'start', 'get', 'look', 'make', 'sure', 'try', 'still', 'also', 'then', 'just', 'please'])
const NOT = /\b(?:not|never|no longer|cannot|without|instead|cancel(?:led|ed)?|drop(?:ped)?|stop(?:ped)?|undo)\b|n['’]t\b/i
const stem = (w) => {
  const s = w.replace(/(?:ies)$/, 'y').replace(/(?:ing|ed|es|s)$/, '')
  const x = s.length >= 3 ? s : w
  return x.replace(/([^aeiou])\1$/, '$1').replace(/e$/, '')
}
const numbers = (s) => new Set(String(s || '').match(/\d+(?:[.:]\d+)*/g) || [])
const within = (a, b) => [...a].every((x) => b.has(x))
const names = (s) => flat(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)
// The same person: "Priya" and "Priya Shah".
export function samePerson(a, b) {
  const x = names(a), y = names(b)
  if (!x.length || !y.length) return false
  return x[0] === y[0] && (x.length === 1 || y.length === 1 || x[x.length - 1] === y[y.length - 1])
}
export function sameItem(a, b) {
  if (flat(a.text) === flat(b.text)) return !(a.who && b.who) || samePerson(a.who, b.who)
  if (a.who && b.who && !samePerson(a.who, b.who)) return false
  if (NOT.test(a.text) !== NOT.test(b.text)) return false
  const na = numbers(a.text), nb = numbers(b.text)
  if (na.size && nb.size && !within(na, nb) && !within(nb, na)) return false
  const who = new Set([...names(a.who), ...names(b.who)].map(stem))
  const words = (s) => {
    const all = [...new Set([...gist(s)].map(stem))].filter((w) => !who.has(w))
    const kept = all.filter((w) => !WORK.has(w))
    return new Set(kept.length > 1 ? kept : all)
  }
  const x = words(a.text), y = words(b.text)
  let n = 0
  for (const w of x) if (y.has(w)) n++
  return n >= 2 && n / Math.min(x.size, y.size) >= 0.8
}

// ---------- What goes on the board ----------
// How someone's work is going, not work given to them: "finished the export", "still on the login
// bug", "continue with the migration". (The prompt says so too, in any language; this is for the
// models that give them anyway, and knows English only.)
const UPDATE = new RegExp([
  '^(?:(?:has|have|had|is|are|was|were|been|being|just|already|still|now|also|currently|mostly|almost|nearly)\\s+)*(?:',
  '(?:finished|completed|done|worked|started|continued|wrapped|merged|shipped|deployed|fixed|sent|tested|reviewed|closed|updated|on track|in progress|in review)\\b',
  '|(?:finishing|completing|working|starting|continuing|wrapping|testing|reviewing|debugging|investigating|looking|fixing|updating)\\s+(?:the|a|an|on|up|at|into|with|through|his|her|their|my|its)\\b',
  '|(?:continue|carry on)\\s+(?:with|on|to|the|working|testing|building)\\b|keep\\s+(?:working|going|testing|building|debugging)\\b)',
  '|\\bstill (?:working|on)\\b',
].join(''), 'i')
export const isUpdate = (it) => UPDATE.test(String(it?.text || '').trim())
// Why an item isn't for the board by itself, or null: another kind of thing (a date, a question),
// an update, or work nobody was given.
const HELD = /^(?:(?:is|are|still)\s+)*(?:waiting (?:on|for)|blocked (?:by|on)|stuck (?:on|with|behind)|held up by)\b/i
function offWhy(it) {
  if (!PUT.includes(it.part)) return 'kind'
  if (it.part === 'action' && isUpdate(it)) return 'update'
  if (it.part === 'action' && !it.who) return 'nobody'
  return null
}
// What saying it again adds to the one that's there: an owner or a date it didn't have, or another
// date than it had. null: nothing.
export function adds(was, now) {
  const patch = {}
  if (now.who && !was.who) patch.who = now.who
  if (now.when && flat(now.when) !== flat(was.when)) patch.when = now.when
  return Object.keys(patch).length ? patch : null
}

// One look's answer (heard: [{ part, text, who, when, t }], in the order given), sorted into what
// goes on the board (add), with one that's there already (merge: [{ key, patch, t }]) and what's
// left off (left, each with why: more, kind, update, nobody). on: the board's items; written: words
// written on it by hand; gone: what was taken off it, which never comes back; before: what was left
// off by the looks before. left is the whole list from now on.
export function sortHeard(heard, { on = [], written = [], gone = [], before = [], most = BOARD_MOST } = {}) {
  const merge = [], fresh = []
  let left = [...before]
  const off = (it, why) => { if (!left.some((x) => sameItem(x, it))) left.push({ ...it, why }) }
  for (const said of heard) {
    // Work that's only waiting for something is a blocker, whichever list it came in.
    const it = said.part === 'action' && HELD.test(said.text) ? { ...said, part: 'blocker' } : said
    const there = on.find((x) => sameItem(x, it))
    if (there) {
      const patch = there.part === 'decision' ? null : adds(there, it)
      // Kept with another date is yours as it is: the new date is news, on a note of its own.
      if (!(patch?.when && there.when && there.state === 'kept')) { merge.push({ key: there.key, patch, t: it.t ?? null }); continue }
    }
    if (gone.some((x) => sameItem(x, it)) || written.some((w) => sameItem({ text: w }, it))) continue
    const twin = fresh.find((x) => sameItem(x, it))
    if (twin) { Object.assign(twin, adds(twin, it) || {}); continue }
    fresh.push({ ...it })
  }
  const lines = Object.fromEntries(PUT.map((p) => [p, []]))
  for (const it of fresh) { const why = offWhy(it); if (why) off(it, why); else lines[it.part].push(it) }
  const add = []
  while (add.length < most && PUT.some((p) => lines[p].length)) for (const p of PUT) if (add.length < most && lines[p].length) add.push(lines[p].shift())
  for (const p of PUT) for (const it of lines[p]) off(it, 'more')
  // Said again and on the board now: no longer left off.
  left = left.filter((x) => !add.some((y) => sameItem(x, y)))
  return { add, merge, left: left.slice(-200) }
}

// ---------- Anything new to read? ----------
// How many words of what was said say something: greetings, yes and no, and "can you hear me" are
// no reason to ask the model again. (A language it doesn't know counts whole.)
const CHAT = /\b(?:(?:good )?(?:morning|afternoon|evening)|hi|hey|hello|bye|goodbye|yes|yeah|yep|yup|no|nope|ok|okay|right|sure|cool|great|nice|perfect|awesome|exactly|absolutely|totally|thanks(?: a lot| so much| everyone| all)?|thank you(?: so much| very much| everyone| all)?|sorry|please|welcome|alright|all right|mm+|mhm|hm+|uh+|um+|er+m?|ah+|oh+|ha(?:ha)*|lol|you know|i mean|i think|let me see|one (?:second|sec|moment)|can you (?:hear|see) (?:me|my screen)|you(?:'re| are) on mute|see you(?: tomorrow| later| all)?|have a (?:good|nice|great) (?:one|day|weekend|evening)|sounds good|got it|makes sense|go ahead|who's next)\b/giu
export const saysHow = (texts) => [].concat(texts).reduce((n, t) => n + (String(t || '').replace(CHAT, ' ').match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) || []).length, 0)

// ---------- Suggest what to ask ----------
// The ones to show of what a look suggested: at most most, none that was suggested before, in the
// same words or in others, whatever became of it.
export function freshTips(found, before, most) {
  const out = []
  for (const x of found) {
    if (out.length >= most) break
    if (![...before, ...out].some((y) => sameItem({ text: y.text }, { text: x.text }))) out.push(x)
  }
  return out
}

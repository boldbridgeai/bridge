// Notes changed in two places since both had the same ones: base (what both had), mine and theirs
// (what each has now), made into one with nothing anyone wrote left out. Used where a meeting's notes
// are saved (server/meetings.js setNotes) and on its page while you type (notesaver.js).
// What only one of them changed is taken as they have it. Lines both changed: theirs, then mine.
export function mergeNotes(base, mine, theirs) {
  if (mine === theirs || theirs === base) return mine
  if (mine === base) return theirs
  // Mine has theirs already, and more (or theirs mine): what one saved, its answer lost.
  if (mine.startsWith(theirs) && theirs.startsWith(base)) return mine
  if (theirs.startsWith(mine) && mine.startsWith(base)) return theirs
  // Added to the end, the usual way: a thought from the floating card, or typing on.
  if (addedTo(base, theirs)) return joined(mine, theirs.slice(base.length))
  if (addedTo(base, mine)) return joined(theirs, mine.slice(base.length))
  const b = base.split('\n'), m = mine.split('\n'), t = theirs.split('\n')
  const cm = changes(b, m), ct = changes(b, t)
  const out = []
  let at = 0, i = 0, j = 0
  while (i < cm.length || j < ct.length) {
    // The changes next in base, with any that touch the same lines.
    const from = Math.min(cm[i]?.from ?? Infinity, ct[j]?.from ?? Infinity)
    let to = from
    const im = i, jt = j
    for (let more = true; more;) {
      more = false
      if (i < cm.length && (cm[i].from < to || cm[i].from === from)) { to = Math.max(to, cm[i++].to); more = true }
      if (j < ct.length && (ct[j].from < to || ct[j].from === from)) { to = Math.max(to, ct[j++].to); more = true }
    }
    out.push(...b.slice(at, from))
    const side = (list) => { const s = []; let k = from; for (const c of list) { s.push(...b.slice(k, c.from), ...c.lines); k = c.to } s.push(...b.slice(k, to)); return s }
    const mineHere = im < i ? side(cm.slice(im, i)) : null
    const theirsHere = jt < j ? side(ct.slice(jt, j)) : null
    out.push(...(theirsHere || []))
    if (mineHere && mineHere.join('\n') !== theirsHere?.join('\n')) out.push(...(theirsHere ? mineHere.filter((l) => !theirsHere.includes(l)) : mineHere))
    at = to
  }
  out.push(...b.slice(at))
  return out.join('\n')
}

// Whether text is base with lines added at its end (not a line of base typed on: that's a changed line).
const addedTo = (base, text) => text.startsWith(base) && (!base || base.endsWith('\n') || text[base.length] === '\n')
const joined = (a, more) => (a && !a.endsWith('\n') && !more.startsWith('\n') ? `${a}\n${more}` : a + more)

// How lines a became lines b: [{ from, to, lines }], a's lines from..to made into lines.
const MOST = 4e6
function changes(a, b) {
  let s = 0
  while (s < a.length && s < b.length && a[s] === b[s]) s++
  let ea = a.length, eb = b.length
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb-- }
  const n = ea - s, k = eb - s
  if (!n && !k) return []
  // (Too much changed to look through: all of it, as one.)
  if (!n || !k || n * k > MOST) return [{ from: s, to: ea, lines: b.slice(s, eb) }]
  const w = k + 1
  const len = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) len[i * w + j] = a[s + i] === b[s + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1])
  const out = []
  let i = 0, j = 0, cur = null
  while (i < n || j < k) {
    if (i < n && j < k && a[s + i] === b[s + j]) { cur = null; i++; j++; continue }
    if (!cur) out.push(cur = { from: s + i, to: s + i, lines: [] })
    if (j < k && (i >= n || len[i * w + j + 1] >= len[(i + 1) * w + j])) cur.lines.push(b[s + j++])
    else { i++; cur.to = s + i }
  }
  return out
}

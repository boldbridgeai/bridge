// The code a sign-in page shows, pasted in Bridge AI (SignInSteps, the first-run card) and typed at
// Claude Code's "Paste code here if prompted >" for you (index.js, POST /api/signins/:pane/code). That
// login can end at any moment, by itself or in the browser, and its tab is a shell again then, where a
// line typed is a command. So a code goes in only while the login still waits for one, looked at before
// it's typed and again before Enter, and only when it's made of what a code can be.

// Letters, digits and what else a web address carries as it is, with a # between its two halves.
const CODE = /^[\w.~#-]{4,2000}$/
// The code in what was pasted (spaces and line ends that came with it taken out), or null.
export const codeIn = (s) => { const c = typeof s === 'string' ? s.replace(/\s+/g, '') : ''; return CODE.test(c) ? c : null }

// Whether the screen (its rows) waits for a code: the prompt for one is there with nothing after it but
// what was typed (typed: across rows when it's long, or as stars) and what its keys do. Anything else
// after it, a shell's prompt say: that login is over.
export function waitsForCode(rows, typed = '') {
  const said = rows.map((l) => l.trim()).filter(Boolean)
  const at = said.findLastIndex((l) => /Paste code here if prompted/.test(l))
  if (at < 0) return false
  const mine = (l) => !l || typed.includes(l) || /^[*•]+$/.test(l)
  return mine(said[at].replace(/^.*Paste code here if prompted\s*>?\s*/, '')) && said.slice(at + 1).every((l) => mine(l) || /\b(esc|enter)\b.{0,12}\bto\b/i.test(l))
}

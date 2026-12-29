// What a waiting agent asks, read from its screen: its last 60 lines, for everything that says or answers
// a question (the inbox, notifications, Chat: questionParse.js). For Antigravity CLI's prompt, whose start
// can't be told from what's in those lines alone, every line its terminal still has is looked at too: only
// when no other start is over them are they given as all of it (agyRead). Drawn on the full screen (its
// Alt-Screen mode), a terminal keeps nothing over what's on it, so there's no telling: never as all of it.
import { ASK_ROWS, agyRead, parseScreen } from '../src/components/questionParse.js'

const ALL = 20000 // more than a terminal keeps (runtime/screen.js SCROLLBACK, and its screen)
const DROPS = 10000 // as many as it keeps: older ones have gone, perhaps some of the prompt's
// To show it, the same lines aren't gone over again on each look (a full terminal takes a tenth of a
// second). fresh: right before an answer is typed, always.
const KEEP_MS = 10000
const seen = new Map() // pane -> { read, out, at }

// (A runtime that can't say, herdr's, counts as full screen.)
const keepsAll = (rt, pane) => { try { return rt.modes(pane).alt === false } catch { return false } }

export async function askRead(rt, pane, { fresh = false } = {}) {
  const read = await rt.read(pane, ASK_ROWS)
  const q = parseScreen(read)
  if (!q?.roles) return read
  const had = seen.get(pane)
  if (!fresh && had && had.read === read && Date.now() - had.at < KEEP_MS) return had.out
  // (Not to be had: as if there were more.)
  const all = await rt.read(pane, ALL).catch(() => null)
  const out = agyRead(read, all ?? read, all != null && all.split('\n').length < DROPS && keepsAll(rt, pane), q)
  if (seen.size > 200) seen.clear()
  seen.set(pane, { read, out, at: Date.now() })
  return out
}

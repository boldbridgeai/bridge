// How a computer's window shares out its width: the sidebar, the page in front, what's open beside
// an agent's chat (Beside.jsx) and Today (Dock.jsx). Only sums, so a test can ask them directly.
export const CHAT_MIN = 440 // an agent's chat, with something open beside it
export const BESIDE_MIN = 360 // what's open beside it
export const WORK_MIN = 620 // the page in front, with Today beside it
export const RAIL_MIN = 52 // the sidebar folded to its icons
const PAGE_MIN = 698 // the page alone, with the sidebar open: folded at the same window widths as ever
const EASY = 900 // room for a chat and what's beside it that the sidebar folds for
const GAP = 10 // a handle, or the space where one would be
const EDGE = 2 // the pane's own borders

// Whether something fits beside a chat in this much width; and how wide it's drawn: as you left it
// (kept), or a little under half, and never so wide that the chat has less than its own.
export const besideFits = (w) => w >= CHAT_MIN + BESIDE_MIN
export const besideWidth = (w, kept) => Math.max(BESIDE_MIN, Math.min(w - CHAT_MIN, kept || Math.round(w * 0.47)))

// The window's width (0: not measured yet) for:
//   railW, railOpen   the sidebar as you left it; railKept: opened by you where it had folded itself
//   todayW, today     Today, and whether it's open; todayAsked: opened with its button, so the sidebar
//                     folds for it. One left open by an older version waits for room of its own.
//   beside            whether the agent in front has something open beside its chat
//   besideLast        whether that was opened after Today was: where both don't fit, the last one shows
// → rail (open?), today (shown beside the page?), todayFits (could it be, or does it open full size?),
//   beside (is there room for what's beside the chat, once the others have made way?)
export function shareRoom({ width, railW, railOpen, railKept = false, todayW, today = false, todayAsked = false, beside = false, besideLast = false }) {
  if (!width) return { rail: railOpen, today, todayFits: true, beside: false }
  const left = (rail, withToday) => width - (rail ? railW + GAP : RAIL_MIN) - (withToday ? todayW + GAP : 0)
  const kept = railOpen && railKept // the sidebar doesn't fold
  const both = CHAT_MIN + BESIDE_MIN + EDGE
  const todayFits = left(kept, true) >= WORK_MIN
  const beforeIt = left(kept || (railOpen && !todayAsked), true) // what Today leaves, where it may
  let showToday = today && beforeIt >= WORK_MIN
  if (showToday && beside && (besideLast || !todayAsked) && beforeIt < both && left(kept, false) >= both) showToday = false
  const besideShown = beside && left(kept, showToday) >= both
  return { rail: railOpen && (kept || left(true, showToday) >= (besideShown ? EASY : showToday ? WORK_MIN : PAGE_MIN)), today: showToday, todayFits, beside: besideShown }
}

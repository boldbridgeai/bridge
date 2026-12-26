// Insights at one of its tabs, or a part of one (Insights.jsx): 'you', 'agents', 'meetings' (Meeting
// Insights, a tab of Meetings until 3.31), 'usage' (Usage's history, a tab of Today until 3.30);
// 'learned' (What You Learned), 'better' (What You Can Do Better) and 'writeup' are parts; null is its
// first tab's top. From the note Meetings shows when Meeting Insights turns itself on, ⌘K, Home's
// tiles, Today's Usage and a link (?insights=usage). Taken at once if Insights is open, else as it
// opens (asked, then taken once it's been gone to: a render React sets aside mustn't use it up).
let pending = null
export const PLACES = { you: ['you'], agents: ['agents'], meetings: ['meetings'], usage: ['usage'], learned: ['you', 'learned'], better: ['you', 'better'], writeup: ['agents', 'writeup'] }
export const placeOf = (at) => (at && Object.hasOwn(PLACES, at) ? PLACES[at] : ['you'])
export function openInsights(at = null) {
  const section = at && Object.hasOwn(PLACES, at) ? at : null
  pending = section
  window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } }))
  window.dispatchEvent(new CustomEvent('bridge-insights-at', { detail: { section } }))
}
export const askedSection = () => pending
export const takeSection = () => { const s = pending; pending = null; return s }

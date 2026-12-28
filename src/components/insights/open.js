// Insights at one of its tabs, or a part of one (Insights.jsx): 'overview', 'meetings' (Meeting Insights,
// a tab of Meetings until 3.31) and 'usage' (Usage's history, a tab of Today until 3.30); 'better' (Worth
// Trying), 'learned' (Kept in Memory), 'writeup' and 'record' are parts of Overview, the last three of
// them in its More, which opens for them. 'you' and 'agents' were tabs until 3.31, and 'week' is what
// Monday's notification asks for: all three are Overview now. null: its first tab's top. From the note
// Meetings shows when Meeting Insights turns itself on, ⌘K, Home's tiles, Today's Usage and a link
// (?insights=usage). Taken at once if Insights is open, else as it opens (asked, then taken once it's
// been gone to: a render React sets aside mustn't use it up).
let pending = null
export const PLACES = {
  overview: ['overview'], you: ['overview'], agents: ['overview'], week: ['overview'], meetings: ['meetings'], usage: ['usage'],
  better: ['overview', 'better'], learned: ['overview', 'learned'], writeup: ['overview', 'writeup'], record: ['overview', 'record'],
}
export const IN_MORE = new Set(['better', 'learned', 'writeup', 'record'])
export const placeOf = (at) => (at && Object.hasOwn(PLACES, at) ? PLACES[at] : ['overview'])
export function openInsights(at = null) {
  const section = at && Object.hasOwn(PLACES, at) ? at : null
  pending = section
  window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } }))
  window.dispatchEvent(new CustomEvent('bridge-insights-at', { detail: { section } }))
}
export const askedSection = () => pending
export const takeSection = () => { const s = pending; pending = null; return s }

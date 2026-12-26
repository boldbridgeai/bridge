// Insights at one of its sections (Insights.jsx): 'meetings' (Meeting Insights, a tab of Meetings
// until 3.31), 'learned' (What You Learned), or null for its top. From the note Meetings shows when
// Meeting Insights turns itself on, ⌘K, Home's Meeting Insights tile and a link (?insights=meetings).
// Taken at once if Insights is open, else as it opens (asked, then taken once it's been gone to: a
// render React sets aside mustn't use it up).
let pending = null
export function openInsights(section = null) {
  pending = section
  window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: 'view:insights' } }))
  window.dispatchEvent(new CustomEvent('bridge-insights-at', { detail: { section } }))
}
export const askedSection = () => pending
export const takeSection = () => { const s = pending; pending = null; return s }

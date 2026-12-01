// Issues opened at a pull request (a ready card's link, ?issues=<repo>#<n>, pwa.js): said here, so
// the view (components/Issues.jsx, loaded only when it's opened) shows it when it opens, or at once
// while it's open.
let wanted = null
export function showIssue(key) {
  wanted = key ? `pr:${key}` : null
  window.dispatchEvent(new CustomEvent('bridge-issues-show', { detail: { key: wanted } }))
}
// What it was asked to show, once.
export const takeWanted = () => { const w = wanted; wanted = null; return w }

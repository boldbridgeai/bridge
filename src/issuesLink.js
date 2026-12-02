// Issues opened at a pull request (a ready card's link, ?issues=<repo>#<n>, pwa.js): said here, so
// the view (components/Issues.jsx, loaded only when it's opened) shows it when it opens, or at once
// while it's open.
let wanted = null
export function showIssue(key) {
  wanted = key ? `pr:${key}` : null
  window.dispatchEvent(new CustomEvent('bridge-issues-show', { detail: { key: wanted } }))
}
// What it was asked to show (read as the view first draws, which may be drawn and thrown away
// before it shows: a view loading beside it), and forgotten once it has shown it.
export const wantedNow = () => wanted
export const shown = (key) => { if (wanted === key) wanted = null }

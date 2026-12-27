// What an agent is called in every list (the sidebar and its tabs, the Agents board, Agent Map, ⌘K,
// Home, Needs You, notifications, your other computers and the phone): the name you gave its tab, else
// the title it gives itself, else its agent's own name (Claude Code), so one nobody has named reads
// the same wherever it is. A bare number (a tab's place) or the program's name is no name unless you
// gave it (named), nor is a terminal's title that is only the program's path, as a Windows console's
// starts ("Administrator: C:\Windows\System32\…\powershell.exe"). A Chief of Staff thread goes by its
// topic, which its lists say in their own way.
const SHELL_TITLE = /^(?:Administrator:\s*)?(?:[A-Za-z]:[\\/]|\\\\)[^\n]*?\.(?:exe|cmd|bat|com)(?:\s.*)?$/i
const PROGRAM = /^(claude code|claude|codex|grok( build| cli)?|cursor( agent)?|gemini)$/i
export const ownTitle = (a) => (SHELL_TITLE.test(String(a?.title || '').trim()) ? '' : a?.title || '')
// none: said when even which agent it is isn't known.
export function agentName(a, none = 'Agent') {
  const tab = String(a?.tab || '').trim()
  const program = (x) => PROGRAM.test(x) || [a?.kind, a?.kindLabel].some((k) => k && String(k).toLowerCase() === x.toLowerCase())
  if (tab && (a.named || (!/^\d+$/.test(tab) && !program(tab)))) return tab
  const title = String(ownTitle(a)).trim()
  if (title && !program(title)) return title
  return a?.kindLabel || title || none
}

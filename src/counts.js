import { api } from './api.js'

// Usage stats the window counts itself (server/counts.js fromWindow): AI Assist's suggestions kept
// or dismissed, by where (assist.accepted.studio, assist.dismissed.mail…), Appearance's look
// (look.accent.on…), a job handed to Chief of Staff from Tools (tools.ask.rename…), a local
// tool worked out in the window (tools.run.json…), and something shared from a phone to its share
// sheet (share.meeting, share.via.app…: src/share/out.js). The server counts only those, only while usage
// stats are on; nothing in the demo, or on the phone with no computer (src/phonetools).
export function add(name) {
  if (import.meta.env.MODE === 'demo' || import.meta.env.MODE === 'tools') return
  api('/counts/add', { method: 'POST', body: { name } }).catch(() => {})
}
// AI Assist's suggestion in `area` (studio, mail, meetings, dictation, board, files), kept or not.
export const assistKept = (area, kept) => add(`assist.${kept ? 'accepted' : 'dismissed'}.${area}`)
// A job from Tools (or ⌘K) handed to Chief of Staff, by which (src/tools.js ASKS).
export const asked = (id) => add(`tools.ask.${id}`)
// A failure the window saw itself (the microphone not allowed, none there), by its cause
// (shared/failures.js: fail.<area>.<reason>, on the public list), never what it was about.
export const failed = (cause) => add(cause)

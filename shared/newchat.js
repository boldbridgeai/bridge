// The command that begins a new conversation in an agent's own terminal: Claude Code's /clear (also
// /new and /reset), Codex's /new (and /clear), Antigravity CLI's /clear (and /new), Grok Build's /new
// (and /clear). It's in no chat: the one before it ends there, and the
// next is empty until its first message.
const FRESH = { claude: /^\/(?:clear|new|reset)(?:\s.*)?$/i, codex: /^\/(?:new|clear)\s*$/i, agy: /^\/(?:clear|new)\s*$/i, grok: /^\/(?:new|clear)\s*$/i }
export const startsNew = (kind, text) => !!FRESH[kind]?.test(String(text || '').trim())
// A command to it rather than words for the conversation (/model, !ls): its log has it some other
// way, or not at all.
export const isCommand = (text) => /^[/!]/.test(String(text || '').trim())

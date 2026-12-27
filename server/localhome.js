// Where the agents that run on a model of this computer's (localagents.js) keep what's theirs: a
// config folder for each kind under <data>/local-agents, apart from the person's own ~/.claude and
// ~/.codex. So nothing of theirs is written to; no sign-in is in it; and its conversations aren't in
// the folders Claude Code and Codex keep the person's own in, where a "claude --continue" typed in a
// terminal would take one up on their account, and send what was said here to it, or where their use
// would be counted (usagestats.js) as an account's.
//
// Which "account" such an agent is on: one of its own by name, claude-local, never none, which
// everywhere means the usual login. It isn't in anyone's list of accounts and can't be picked as one.
import path from 'node:path'
import { DATA } from './paths.js'

export const KINDS = ['claude', 'codex', 'opencode']
export const accountId = (kind) => `${kind}-local`
export const isLocal = (id) => /^(claude|codex|opencode)-local$/.test(String(id || ''))
export const NAME = 'On this computer'
export const DIR = path.join(DATA, 'local-agents')
export const homeOf = (kind) => path.join(DIR, kind)
// Where one of Bridge AI's own chats (chatagent.js), a process of its own, finds the way to the model
// (localgate.js writes it, for you alone to read). null: not a chat's name.
export const CHATS = path.join(DIR, 'chats')
export const chatFile = (session) => (/^[\w-]{8,64}$/.test(String(session || '')) ? path.join(CHATS, `${session}.json`) : null)
// Where each kind's conversations are, for whatever reads them (transcripts.js, find.js, search.js).
export const CLAUDE_LOGS = path.join(homeOf('claude'), 'projects')
export const CODEX_LOGS = path.join(homeOf('codex'), 'sessions')
export const isLocalLog = (file) => String(file || '').startsWith(DIR + path.sep)

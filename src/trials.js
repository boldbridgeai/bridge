import { usePoll } from './api.js'
import { tx } from './i18n/index.js'

// Beta features: new parts of Bridge AI, shipped hidden. Each stays out of sight (the sidebar, ⌘K,
// the phone's More, the buttons that lead to it) until it's turned on, and turning it off hides it
// again; what was made with it stays. Its switch is at the top of its own place in Settings, marked
// Beta (setting: that switch's data-setting, search.js), and Settings › About & Updates › Beta
// Features lists them all, each with the way to its place. The server says which are on (/config
// trials) and answers a trial's routes only then (server/index.js TRIALS). card: what it is in a few
// words, on its card in Your Features while it's off; short: what it is in a line, beside its
// switch; hint: the rest, under More.
export const TRIALS = [
  { id: 'remote-screen', card: tx('See and control your other computers'), setting: 'beta-remote-screen', label: tx('Remote Screen and Preview'), short: tx('See your other computers\' screens, and control them once each allows it.'),
    hint: tx("See your other computers' screens, and control them once each one allows it, from a computer or your phone, peer-to-peer where the network allows and through your relay where it doesn't, end-to-end encrypted either way. An agent's Preview on another computer shows its app here too. Turn it on on each computer you want to see, at that computer. A computer being seen says so, with Stop, and keeps a record.") },
  // Off: Share Link… isn't offered (Files, Studio, the Preview tab, a bot's share_link) and no new link
  // is made; the links already made are still listed, open and stoppable until they end (shares.js).
  { id: 'share-links', card: tx('Links for people outside your devices'), setting: 'beta-share-links', label: tx('Share Links'), short: tx('A link for people outside your devices to a file, a folder, a Studio document or an agent\'s app.'),
    hint: tx('A link for people outside your devices to a file, a folder, a Studio document or an agent\'s app, from Files, Studio and the Preview tab: for anyone with it (and its password), or only the people you name by email, for an hour, a day or a week. It goes through your relay, end-to-end encrypted, while this computer is on, and Stop Sharing ends it at once. Turned off, no new link is made; the links already made work until they end or you stop them.') },
]

// Whether a trial is on, from the config every part of the app shares (it's asked again when
// Settings change).
export function useTrial(id) {
  const { data } = usePoll('/config', 10 * 60 * 1000)
  return data?.trials?.[id] === true
}

// Out of Beta Features, each an ordinary setting in its own place (shared/places.js). In 3.22.0:
// home (Settings › You › Home), routines (Scheduled Routines, in Settings › Agents & Models ›
// Agents), meeting-insights (Settings › Meetings & Voice › Meetings), dictation-cleanup (Tidy what I
// say, in Settings › Meetings & Voice › Dictation) and mcp-server (Settings › Agents & Models › MCP
// Servers). In 3.23.0: usage-everywhere (Usage Across Every Provider, in Settings › Agents & Models ›
// Model Providers), meeting-board (Live Meeting Board), assist-answers (Answers in AI Assist) and,
// on a Mac, call-video (Speakers From the Call's Video), all three in Settings › Meetings & Voice ›
// Meetings, and slack-bot (Bots, in Settings › Bots). Whether one is on here, as the server says
// (/config features: its default where unset).
export function useFeature(id) {
  const { data } = usePoll('/config', 10 * 60 * 1000)
  return data?.features?.[id] === true
}

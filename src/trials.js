import { usePoll } from './api.js'
import { tx } from './i18n/index.js'

// Beta features: new parts of Bridge AI, shipped hidden. Each stays out of sight (the sidebar, ⌘K,
// the phone's tabs, the buttons that lead to it) until it's turned on, and turning it off hides it
// again; what was made with it stays. Its switch is at the top of its own place in Settings, marked
// Beta (setting: that switch's data-setting, search.js), and Settings › About & Updates › Beta
// Features lists them all, each with the way to its place. The server says which are on (/config
// trials) and answers a trial's routes only then (server/index.js TRIALS). card: what it is in a few
// words, on its card in Your Features while it's off; short: what it is in a line, beside its
// switch; hint: the rest, under More.
export const TRIALS = [
  { id: 'meeting-board', card: tx('A live whiteboard of each meeting'), setting: 'beta-meeting-board', label: tx('Live Meeting Board'), short: tx('A whiteboard of the meeting, kept by AI Assist while it records.'),
    hint: tx('While a meeting records, AI Assist keeps a whiteboard of it from what\'s said: what\'s decided, a timeline with owners and dates, who does what and the questions still open, each a suggestion you keep or discard. In any call app or a room, with the model that writes your notes, one on this computer too.') },
  { id: 'slack-bot', card: tx('Your own bots in Slack, Discord and Teams'), setting: 'bots-beta', label: tx('Bots'), short: tx('Your own bots in Slack, Discord and Microsoft Teams.'),
    hint: tx('Your own bots in Slack, Discord and Microsoft Teams, each a Claude Code session in a folder you give it that remembers every thread, with a Chief that hands each question to the right one. People you choose ask them, a push waits for your OK, and everything they do is kept in their record. From this computer, never through Bold Bridge.') },
  { id: 'home-widgets', card: tx('Widgets on Home you make from a sentence'), setting: 'beta-home-widgets', label: tx('Widgets You Make'), short: tx('Widgets on Home, made from what you say you want.'),
    hint: tx('Say what you want on Home ("pull requests waiting on my review, with Merge") and the model for quick jobs makes a widget of it, shown with sample data first, with what it reads, how often it updates and what it costs. Live widgets read what Bridge AI reads itself, with no model; Agent widgets run your prompt on a schedule; Button widgets send Chief of Staff their words when you press them, asking first. A widget is data Bridge AI draws from its own parts: it runs no code.') },
  // desktop: only where the desktop app can run (not in Docker): it's the app's keys and window.
  { id: 'ask-anywhere', card: tx('Ask from any app, about what\'s in front of you'), setting: 'beta-ask-anywhere', desktop: true, label: tx('Ask From Any App'), short: tx('A key in any app to ask Chief of Staff or an agent about what\'s selected there.'),
    hint: tx('In any app, tap ⇧⌘J (Ctrl+Shift+J) for a box to type in, or hold it and talk. What\'s selected there goes along, shown first, and the answer comes back over the app, to paste or copy. Say an agent\'s name first to ask it; otherwise it goes to Chief of Staff. "Remind me to…" makes a reminder. In the desktop app.') },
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
// Servers). In 3.23.1: usage-everywhere (Usage Across Every Provider, in Settings › Agents & Models ›
// Model Providers), assist-answers (Answers in AI Assist) and, on a Mac, call-video (Speakers From
// the Call's Video), both in Settings › Meetings & Voice › Meetings, remote-screen (Remote Screen and
// Preview, in Settings › Devices & Access › Remote Access) and share-links (Share Links, in Settings ›
// Devices & Access › Share Links). Whether one is on here, as the server says (/config features: its
// default where unset).
export function useFeature(id) {
  const { data } = usePoll('/config', 10 * 60 * 1000)
  return data?.features?.[id] === true
}

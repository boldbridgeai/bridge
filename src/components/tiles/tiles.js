import { tx } from '../../i18n/index.js'

// Home's built-in tiles as the page shows them (their sizes are shared/homelayout.js's): each one's
// name, its icon and the colour of its icon (colour lives in the icons and the accent on primary
// buttons; everything else on Home is neutral), and for an app where it opens. Names in Title Case.
export const NAMES = {
  now: tx('Now'), needs: tx('Needs You'), ready: tx('Ready to Look At'), coming: tx('Coming Up'), chief: tx('Chief of Staff'),
  todos: tx('Your To-dos'), issues: tx('Issues'), start: tx('Start an Agent'), usage: tx('This Week'), recap: tx('Insights'), agents: tx('Agents'),
  away: tx('Your Other Computers'), tools: tx('Tools'), meetings: tx('Meetings'), studio: tx('Studio'), dictation: tx('Dictation'),
  links: tx('Share Links'), phone: tx('Phone'), remote: tx('Remote Screen'), bots: tx('Bots'), insights: tx('Meeting Insights'),
  routines: tx('Scheduled Routines'), backup: tx('Back Up & Move'), mcp: tx('MCP Server'), mail: tx('Mail & Calendar'),
  pdf: tx('PDF'), pictures: tx('Pictures'), text: tx('Text'),
}
export const LOOK = {
  now: ['calendar', 'red'], needs: ['bell', 'blue'], ready: ['star', 'green'], coming: ['calendar', 'indigo'], chief: ['helm', 'purple'],
  todos: ['list', 'orange'], issues: ['issue', 'blue'], start: ['edit', 'blue'], usage: ['bar-chart', 'indigo'], recap: ['sparkle', 'purple'], agents: ['terminal', 'blue'],
  away: ['laptop', 'gray'], tools: ['toolbox', 'teal'], meetings: ['meeting', 'red'], studio: ['layers', 'orange'], dictation: ['keyboard', 'red'],
  links: ['link', 'green'], phone: ['phone', 'green'], remote: ['screen', 'green'], bots: ['bot', 'purple'], insights: ['trend', 'red'],
  routines: ['repeat', 'indigo'], backup: ['archive', 'gray'], mcp: ['braces', 'gray'], mail: ['mail', 'blue'],
  pdf: ['file', 'orange'], pictures: ['image', 'pink'], text: ['type', 'teal'],
}
// What each tile is, a line in Add (and an app's line before it has one of its own).
export const ABOUT = {
  now: tx('Follows your day: a meeting soon or recording, an agent waiting, a quiet hour'),
  needs: tx('Questions, permissions and failed runs, answered here'),
  ready: tx('Finished work, meeting notes and whiteboards an agent changed'),
  coming: tx('The next meetings and the tasks that name a day'),
  chief: tx('Its helpers at work, its tasks, and Ask Chief of Staff'),
  todos: tx('Yours from your meetings, soonest due first, with Plan My Day'),
  issues: tx('Issues assigned to you and your agents\' pull requests'),
  start: tx('What should we build? One box to start an agent'),
  usage: tx('What your models cost this week'),
  recap: tx('Your week with your coding agents: sessions, hours, projects'),
  agents: tx('How many are working and waiting, then which'),
  away: tx('What\'s happening on your other computers'),
  tools: tx('PDFs, pictures and text, on this computer'),
  meetings: tx('Record now, and this week\'s meetings with their notes'),
  studio: tx('Every file on your computers'),
  dictation: tx('Hold the key and talk, in any app'),
  links: tx('Links for people outside your devices'),
  phone: tx('Your phone, paired with this computer'),
  remote: tx('See and control your other computers'),
  bots: tx('Your bots in Slack, Discord and Teams'),
  insights: tx('Your meetings and people, added up'),
  routines: tx('Routines that run on a schedule'),
  backup: tx('Your setup to a file or another computer'),
  mcp: tx('Your boards and files in other AI apps'),
  mail: tx('Read-only, with drafts in your tone'),
  pdf: tx('Merge, split, compress and more'),
  pictures: tx('Convert, resize, remove the background and more'),
  text: tx('Capture text, translate, read aloud'),
}
// A feature's switch, in its tile's menu (… › Turn Off) as it is in its place in Settings: the
// feature's id (/config features), what's saved, and whether it's turned on and off at the computer
// itself only. A tile can have more than one (Meetings: Answers in AI Assist and, on a Mac, Speakers
// From the Call's Video; Dictation: Tidy What I Say).
export const SWITCHES = {
  tools: [{ id: 'tools', label: tx('Tools'), patch: (on) => ({ tools: { on } }) }],
  routines: [{ id: 'routines', label: tx('Scheduled Routines'), patch: (on) => ({ routines: { on } }) }],
  insights: [{ id: 'meeting-insights', label: tx('Meeting Insights'), patch: (on) => ({ meetings: { insights: on } }) }],
  links: [{ id: 'share-links', label: tx('Share Links'), patch: (on) => ({ shareLinks: { on } }) }],
  remote: [{ id: 'remote-screen', label: tx('Remote Screen and Preview'), patch: (on) => ({ remoteScreen: { on } }), here: true }],
  mcp: [{ id: 'mcp-server', label: tx('Bridge AI as an MCP Server'), patch: (on) => ({ mcpServer: { on } }), here: true }],
  usage: [{ id: 'usage-everywhere', label: tx('Usage Across Every Provider'), patch: (on) => ({ usage: { everywhere: on } }) }],
  meetings: [
    { id: 'assist-answers', label: tx('Answers in AI Assist'), patch: (on) => ({ meetings: { answers: on } }) },
    { id: 'call-video', label: tx("Speakers From the Call's Video"), patch: (on) => ({ meetings: { callVideo: on } }), mac: true },
  ],
  dictation: [{ id: 'dictation-cleanup', label: tx('Tidy What I Say'), patch: (on) => ({ dictation: { tidy: on } }), apps: true }],
}
// Where each opens: a view (view:…), Meetings at a tab, Insights at a section (Meeting Insights:
// its Meetings section, since 3.31), Calendar, Everything, or a place in Settings.
export const OPENS = {
  tools: { view: 'view:tools' }, meetings: { view: 'view:meetings' }, studio: { view: 'view:studio' }, dictation: { view: 'view:dictations' },
  links: { settings: 'sharing' }, phone: { settings: 'phone' }, remote: { settings: 'remote' }, bots: { view: 'view:bots:bots' },
  insights: { insights: 'meetings' }, routines: { settings: 'scheduled-routines' }, backup: { settings: 'backup' }, mcp: { settings: 'mcp-server' },
  mail: { settings: 'mail' }, pdf: { view: 'view:tools', group: 'pdf' }, pictures: { view: 'view:tools', group: 'pictures' }, text: { view: 'view:tools', group: 'text' },
  issues: { view: 'view:issues' }, usage: { settings: 'usage-everywhere' }, recap: { view: 'view:insights' }, agents: { view: 'view:map' }, chief: { chief: true },
  away: { settings: 'machines' }, todos: { view: 'view:meetings' }, coming: { calendar: true }, ready: { everything: true },
}
// Pinned back to the sidebar from its tile's menu (shared/homelayout.js PINNABLE): its row there.
export const SIDEBAR = { studio: tx('Studio'), tools: tx('Tools'), away: tx('Your Other Computers') }

// Whether this computer can run what a tile is for (a tile it can't isn't offered): Dictation in the
// desktop app; Mail & Calendar on a Mac; Bots while it's on (Settings › Bots); Tools, PDF, Pictures and Text
// where Tools can be (not the phone apps' Cloud agents).
export function canHave(id, { conf, desktop, cloud }) {
  if (cloud) return ['now', 'needs'].includes(id)
  if (id === 'dictation') return !!desktop
  if (id === 'mail') return !!conf?.mail
  if (id === 'bots') return conf?.features?.bots === true
  return true
}

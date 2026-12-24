import { t, tx } from '../../i18n/index.js'
import { cloudOnly, peek, viaRelay } from '../../api.js'
import { placePath } from '../../../shared/places.js'

// Every setting ⌘K finds (Palette.jsx), first in its section or under Advanced: where it is, its
// name and the words it's looked for by. Its id is its data-setting there, and a link to it opens
// Settings at it, Advanced too (Settings.jsx; bridge-open-settings with section: its id). Every
// data-setting Settings shows is one of these (test/suites/settings-ui.mjs checks), so nothing in
// Settings is out of ⌘K's reach. near: what to show instead when it isn't there just now. when:
// only in the desktop app ('desktop'), with the desktop's top bar ('wide'), on a Mac ('mac'), on a
// phone through the relay ('phone'), or with
// a beta feature on (its id, src/trials.js), or a feature out of beta (Scheduled Routines: routines;
// /config features). A setting that needs another on, shown greyed with Turn On (Advanced.jsx Needs),
// is found either way. Where it is: a section, or the tab it's in (shared/places.js).
const at = (section, list) => list.map(([id, label, keywords = '', o = {}]) => ({ section, id, label, keywords, ...o }))

export const SETTINGS = [
  ...at('you', [
    ['name', tx('Your name'), 'first name call me morning brief'],
    ['location', tx('Location'), 'city weather morning brief place where'],
    ['layout', tx('Layout'), 'simple everything panels today board'],
    ['use', tx('What you use Bridge AI for'), 'agents meetings both everything purpose setup first run turn on'],
    ['home', tx('Home'), 'home where bridge ai opens needs you start page open where you were tiles'],
    ['tools', tx('Tools'), 'tools pdf pictures text translate compress merge your features'],
    ['tools-keep', tx('Keep Your Work'), 'tools keep work kept recent resume files options typed text 7 days clear forget history', { near: 'tools' }],
    ['beta-home-widgets', tx('Widgets You Make'), 'beta widgets home make your own sentence live agent button'],
    ['menu-bar', tx('Menu Bar'), 'menu bar system tray tray taskbar notification area icon next meeting join take notes needs you ask chief of staff start recording hide', { when: 'desktop', near: 'home' }],
    ['open-pdfs', tx('Open PDFs in Bridge AI'), 'pdf pdfs open default app viewer preview double click finder get info open with dock studio on this mac', { when: 'mac', near: 'tools' }],
    ['quick-actions', tx('Quick Actions in Finder'), 'finder right click right-click context menu quick actions services compress merge extract text remove background convert password shortcuts automator on this mac', { when: 'mac', near: 'tools' }],
    ['tools-key', tx('Tools Key'), 'tools key keyboard shortcut hotkey global shortcut any app open tools on this mac', { when: 'mac', near: 'tools' }],
    ['pilot-key', tx('Computer Use Key'), 'computer use key keyboard shortcut hotkey global shortcut any app hold to talk say a task push to talk option shift space control my computer use my screen screen agent stop esc screen pilot', { when: 'mac', near: 'tools' }],
    ['computer-use-model', tx('Model for Computer Use'), 'computer use model vision model that can see pictures automatic claude code gemini cli sign-in signed in subscription screen agent control my computer use my screen api key'],
    ['app-limits', tx('App Limits'), 'computer use app limits apps allowed view only never block app banks bank password manager 1password terminal finder system settings what it may do per app screen agent', { when: 'mac', near: 'tools' }],
    ['menu-bar-only', tx('Menu Bar Only'), 'menu bar only dock icon hide dock no dock icon accessory status bar on this mac', { when: 'mac', near: 'tools' }],
    ['enter-key', tx('Enter Key'), 'enter return key send new line line break message box smart command ctrl shift typing'],
    ['color-mode', tx('Color Mode'), 'dark light system mode appearance'],
    ['theme', tx('Theme'), 'theme colors accent frame appearance'],
    ['accent', tx('Accent'), 'accent color colour own custom any links buttons'],
    ['wallpaper', tx('Wallpaper'), 'wallpaper background picture photo image desktop see-through translucent sidebar blur'],
    ['home-tiles', tx("Home's Tiles"), 'home tiles solid glass see-through translucent wallpaper'],
    ['text-size', tx('Text Size'), 'text size zoom bigger smaller'],
    ['language', tx('Language'), 'language translate'],
    ['density', tx('Density'), 'compact comfortable'],
    ['font', tx('Font'), 'font typeface'],
    ['terminal-font', tx('Terminal Font'), 'terminal font monospace size jetbrains mono sf mono menlo code'],
    ['theme-file', tx('Theme File'), 'theme file export import json share copy paste'],
    ['topbar', tx('In the Top Bar'), 'pin unpin top bar status weather clock usage sounds', { when: 'wide' }],
    ['permissions', tx('Permissions'), 'allow access microphone accessibility calendars reminders full disk files automation notifications privacy macos', { near: 'name' }],
    ['computer-use-setup', tx('Set Up Computer Use'), 'computer use setup set up permissions screen recording accessibility bridge ai screen helper control my computer let ai use my mac use my screen model that can see pictures vision', { when: 'mac', near: 'permissions' }],
  ]),
  ...at('agents', [
    ['setup', tx('Set up'), 'setup install node homebrew developer tools speech model calendar mail full disk your features'],
    ['default-agent', tx('Default agent'), 'claude codex gemini new agents chats routines'],
    ['default-model', tx('Default model'), 'model opus sonnet gpt flag', { near: 'default-agent' }],
    ['resume-work', tx('Pick up unfinished work after an update, a crash or a restart'), 'resume continue crash restart update', { near: 'default-agent' }],
    ['settle-after', tx('Move quiet agents to Earlier after'), 'settle settled snooze earlier old idle quiet agents hide sidebar archive tidy days', { near: 'default-agent' }],
    ['chief', tx('Chief of Staff runs on'), 'chief of staff agent'],
    ['chief-helpers', tx('Helpers at once'), 'chief of staff helpers delegate parallel queue queued at once', { near: 'chief' }],
    ['chief-helpers-edit', tx('Helpers may edit in their own work folder'), 'chief of staff helpers edit permission ask work folder', { near: 'chief' }],
    ['chief-meeting-items', tx('Hand on action items when a meeting ends'), 'chief of staff meeting meetings action items hand on by itself automatically helpers agents to do', { near: 'chief' }],
    ['tidy-sessions', tx('Tidy Long Sessions While Idle'), 'compact compaction long session context tokens stall idle tidy chief of staff helpers bots summarize', { near: 'chief' }],
    ['scheduled-routines', tx('Scheduled Routines'), 'routines schedule scheduled every weekday run by itself time history commands'],
    ['consult', tx('Your Chief of Staff can consult'), 'consult second opinion bridge ask models', { near: 'chief' }],
    ['agent-list', tx('Install an agent'), 'agents install sign in claude codex gemini copilot cursor opencode kiro kimi auggie droid vibe cli'],
    ['own-agents', tx('Your Own Agents'), 'add your own agent cli custom command any other agent kiro kimi auggie droid vibe pi cline goose resume program'],
    ['plan-usage', tx('Plan usage'), 'quota limits read sign-in anthropic'],
    ['commands', tx('Command History'), 'history commands asked keep delete', { when: 'routines' }],
    ['terminal', tx('Terminal app'), 'open in terminal iterm ghostty warp attach'],
    ['runtime', tx('Where agents run'), 'herdr built in runtime session'],
    ['keep-agents', tx('Keep agents running when Bridge AI quits'), 'quit stop agents running', { near: 'runtime' }],
  ]),
  ...at('providers', [
    ['providers-labs', tx('API keys'), 'api key anthropic openai gemini xai grok mistral cohere perplexity meta'],
    ['accounts', tx('Accounts'), 'account switch work personal sign in login auto default', { near: 'providers-labs' }],
    ['providers-local', tx('Models on this computer'), 'open models local model ollama lm studio gemma llama gpt-oss phi nemotron granite hugging face gguf offline download'],
    ['cloud', tx('Cloud Agents'), 'cloud agents cursor copilot jules claude managed keys'],
    ['providers-clouds', tx('Clouds'), 'azure aws bedrock vertex google cloud'],
    ['providers-hosted', tx('Hosted open models'), 'openrouter groq together fireworks cerebras hugging face'],
    ['more-models', tx('More Models'), 'show more models qwen code deepseek kimi glm'],
    ['providers-speech', tx('Speech to text services'), 'deepgram assemblyai elevenlabs speech transcription keys'],
    ['usage-everywhere', tx('Usage Across Every Provider'), 'usage tokens cost every provider today api keys models'],
  ]),
  ...at('models', [
    ['models-agents', tx('Agents and the Chief of Staff'), 'which model default agent model chief of staff runs on'],
    ['model-router', tx('Default Model Flow'), 'router model router fallback chain offline local model short lightweight tools fast model gemma'],
    ['handoff-flow', tx('Autonomous Agent Handoff'), 'auto handoff automatic handoff sequence limits spend limit usage limit rate limit offline switch account autonomous workflow cooldown'],
    ['model-jobs', tx('Models for Each Task'), 'model task job meeting notes ai assist mail titles diagrams live fallback auto cloud first together groq openrouter fireworks cerebras hugging face'],
    ['models-elsewhere', tx('Speech and Dictation'), 'speech model parakeet whisper edit by voice tidy rewritten tidied'],
  ]),
  ...at('mcp', [
    ['mcp-server', tx('Bridge AI as an MCP Server'), 'mcp server claude desktop cursor codex vs code vscode windsurf lm studio boards files meeting summaries other apps'],
    ['mcp-tools', tx('Tools They Can Run'), 'tools ai apps terminal bridge_tool switch per tool allow block files trash move', { near: 'mcp-server' }],
    ['mcp-terminal', tx('In Terminal'), 'terminal command line bridge-ai tool list run script path shell add the command cli', { near: 'mcp-server' }],
    ['mcp-list', tx('MCP Servers'), 'mcp servers tools add install playwright github browser'],
  ]),
  ...at('meetings', [
    ['beta-meeting-board', tx('Live Meeting Board'), 'beta live board whiteboard decisions timeline'],
    ['transcribe', tx('Transcribe with'), 'speech engine transcription service local apple'],
    ['meetings-speech-model', tx('Speech models'), 'parakeet whisper download speech model', { near: 'transcribe' }],
    ['speech-services', tx('Speech Services'), 'openai groq deepgram assemblyai elevenlabs gemini service', { near: 'transcribe' }],
    ['meeting-language', tx('Meeting language'), 'language detect english spanish french'],
    ['names-terms', tx('Names and terms'), 'memory vocabulary words names spelling misheard'],
    ['notes-model', tx('Notes are written by'), 'model summary notes automatic write summary'],
    ['transcript-cleanup', tx('Clean up the transcript when a meeting ends'), 'clean up fix misheard words transcript'],
    ['name-speakers', tx('Name who spoke on the call'), 'speakers names them who said'],
    ['call-video', tx("Speakers From the Call's Video"), 'video speakers faces mouth names who spoke camera', { when: 'mac', near: 'name-speakers' }],
    ['prep', tx('Prepare for each meeting'), 'prepare prep goals questions mail invite calendar', { near: 'notes-model' }],
    ['meeting-board', tx('Keep a live board, in every meeting'), 'live board whiteboard every meeting', { when: 'meeting-board' }],
    ['assist-answers', tx('Answers in AI Assist'), 'answers questions perplexity web ai assist'],
    ['calls', tx('Calls'), 'notice calls zoom meet teams record other side system audio stop'],
    ['meeting-remind', tx('Remind me before meetings'), 'remind reminder before meeting snooze later floating card join turn off', { when: 'desktop', near: 'calls' }],
    ['call-audio', tx('Record the other side of calls'), 'system audio zoom meet teams them', { near: 'calls' }],
    ['crop-shots', tx("Crop pictures of a call to what's shared"), 'crop pictures screenshots slide shared', { near: 'calls' }],
    ['call-rules', tx('When a Call Starts'), 'call starts choice always remember rule notes sound screen not this one calendar app outside company skip', { near: 'calls' }],
    ['screen-video', tx('Screen recording'), 'screen recording video size small medium full quality storage space record screen too off'],
    ['screen-watch', tx("Watch the call's window by itself"), 'screen watch call window names who is talking faces screen recording permission prompt off', { near: 'screen-video' }],
    ['reduce-videos', tx('Reduce all videos'), 'reduce size shrink compress videos smaller screen recording storage space room disk ffmpeg', { near: 'screen-video' }],
    ['meeting-insights', tx('Meeting Insights'), 'insights time people talk share added up week series'],
    ['your-templates', tx('Your Templates'), 'templates template outline one on one 1:1 standup interview sales call calendar title notes before meeting'],
    ['todos-reminders', tx('Your To-dos in Reminders'), 'reminders apple reminders to-dos todos to do action items mine list iphone watch siri tick plan my day', { when: 'mac', near: 'your-templates' }],
    ['save-markdown', tx('Save every meeting as Markdown'), 'markdown obsidian save notes folder'],
    ['obsidian-sync', tx('Bridge AI Sync for Obsidian'), 'obsidian plugin vault sync community plugin key markdown notes'],
    ['meeting-assist', tx('AI Assist in meetings'), 'ai assist suggest what to ask how often instructions summary'],
    ['who-spoke', tx('Who Spoke'), 'speakers voices room learn my voice remember voices names from the call screen recording', { near: 'meeting-assist' }],
    ['mention-meeting', tx('Mention a Meeting'), 'mention meeting key @ message'],
    ['float-card', tx('The floating card'), 'floating card menu bar pause stop hover screenshot screen sharing recording hidden', { when: 'desktop' }],
    ['save-notes', tx('Save notes as Markdown'), 'folder subfolders file name pattern front matter yaml speakers obsidian granola people links wikilinks projects'],
  ]),
  ...at('dictation', [
    ['dictation', tx('Dictation'), 'dictation key talk hold fn background paste where typing'],
    ['dictation-words', tx('Words and Snippets'), 'words snippets dictionary vocabulary misheard names spelling fix a word correction text expansion phrase shortcut address calendar link signature typed', { near: 'dictation' }],
    ['app-styles', tx('A Style for Each App'), 'style styles app apps formal casual exact word for word tone slack mail messages outlook terminal code editor', { when: 'mac', near: 'dictation' }],
    ['dictation-more', tx('Cleanup and Mentions'), 'cleanup mentions dictation extras', { near: 'dictation' }],
    ['edit-by-voice', tx('Edit by voice'), 'rewrite selection voice edit', { when: 'desktop', near: 'dictation' }],
    ['tidy', tx('Tidy what I say'), 'tidy cleanup filler um false starts model local', { when: 'desktop', near: 'dictation' }],
    ['light-cleanup', tx('Light cleanup'), 'um uh capital full stop names', { near: 'dictation' }],
    ['mention-files', tx('Mention files by saying them'), 'at file mention say', { near: 'dictation' }],
    ['live-words', tx('Show the words as you talk'), 'live words as you talk', { near: 'dictation' }],
    ['dictation-history', tx('Dictation History'), 'history keep recordings delete dictations', { near: 'dictation' }],
    ['dictation-notes', tx('Save dictations as Markdown'), 'markdown obsidian notes daily note folder dictations', { near: 'dictation' }],
  ]),
  ...at('ask', [
    ['beta-ask-anywhere', tx('Ask From Any App'), 'beta ask any app shortcut command shift j key hold talk type selected selection chief of staff agent screenshot picture remind reminder'],
    ['ask-keys', tx('Keys'), 'ask key shortcut hold talk type command shift j fn right option', { when: 'ask-anywhere', near: 'beta-ask-anywhere' }],
    ['ask-goes', tx('What Goes Along'), 'selected selection text files finder explorer page window title accessibility picture screenshot screen recording', { when: 'ask-anywhere', near: 'beta-ask-anywhere' }],
    ['ask-mail', tx('Mail too'), 'mail outlook messages read open ask', { when: 'ask-anywhere', near: 'beta-ask-anywhere' }],
    ['ask-reminders', tx('Your Reminders'), 'reminders remind me later due done time', { when: 'ask-anywhere', near: 'beta-ask-anywhere' }],
  ]),
  ...at('voice', [
    ['speech-model', tx('Speech Model'), 'speech to text model parakeet whisper transcribe download voice notes listening'],
    ['whisper', tx('Whisper, for other languages'), 'whisper whisper.cpp languages', { near: 'speech-model' }],
  ]),
  ...at('spoken', [
    ['talk', tx('Talk to Chief of Staff'), 'talk voice push to talk chief of staff conversation speak ask out loud hands free'],
    ['talk-key', tx('Talk key'), 'talk key shortcut hold control shift space', { when: 'wide', near: 'talk' }],
    ['talk-follow', tx('Listen for a follow-up'), 'follow up listen conversation hands free keep talking', { near: 'talk' }],
    ['talk-reports', tx('Say reports aloud'), 'reports aloud spoken update helper finished stuck', { near: 'talk' }],
    ['spoken-answers', tx('Spoken Answers'), 'read aloud voice speed speak answers talk out loud speaking'],
  ]),
  ...at('mail', [
    ['how-you-write', tx('How You Write'), 'tone voice profile replies drafts learn'],
    ['mail-learn', tx('Learn it again now and then'), 'learn how you write again weekly profile'],
    ['find-a-time', tx('Find a Time'), 'working days hours schedule meeting times calendar'],
    ['find-a-time-more', tx('Kept clear around meetings'), 'buffer travel how many times offer'],
    ['mail-read-only', tx('Read-Only'), 'mail never changes send'],
  ]),
  ...at('studio', [
    ['signatures', tx('Your Signatures'), 'signature signatures initials sign pdf draw trackpad phone default studio'],
    ['ask-before-signing', tx('Ask Before Signing'), 'touch id password pin windows hello confirm sign signing signature security studio'],
  ]),
  ...at('bots', [
    ['bots-on', tx('Bots'), 'bots slack discord teams bot turn off on'],
    ['bots-open', tx('Open Bots'), 'bots connections who can ask instructions reads from answers limits channels scheduled posts export activity memory pause tokens socket mode manifest'],
  ]),
  ...at('phone', [
    ['relay', tx('From anywhere'), 'relay phone cloudflare pair a device remote away'],
    ['tailscale', tx('Tailscale'), 'tailscale phone access vpn'],
    ['keep-awake', tx('Keep this computer awake while your phone can reach it'), 'awake sleep lid', { near: 'relay' }],
  ]),
  ...at('machines', [
    ['machines', tx('Your Devices'), 'devices computers other computers'],
    ['link-device', tx('Link a device'), 'link pair computer address code'],
  ]),
  ...at('remote', [
    ['remote-screen-on', tx('Remote Screen and Preview'), 'remote screen view control preview see other computers'],
    ['computer-use', tx('Computer Use'), 'computer use control my computer control my mac use my screen use my computer screen agent screen control ai agent clicks types for me operator automate do it for me drive the mouse keyboard let ai use my mac @screen screen pilot'],
    ['remote-devices', tx('Which Devices May Connect'), 'which devices may connect allow untick keep out block phone computer kept out'],
    ['remote-screen', tx("This Computer's Screen"), 'screen viewing who is looking stop screen recording', { when: 'remote-screen' }],
    ['remote-access', tx('Remote Access'), 'remote access password screen control lock locked out unlock', { when: 'remote-screen' }],
    ['remote-password', tx('Remote Access Password'), 'password remote set change remove', { when: 'remote-screen', near: 'remote-access' }],
    ['remote-control', tx('Let my other devices control this computer'), 'control mouse keyboard accessibility', { when: 'remote-screen', near: 'remote-access' }],
    ['remote-ask-first', tx('Ask Here First'), 'ask here first allow deny', { when: 'remote-screen', near: 'remote-access' }],
    ['remote-sessions', tx('Screen Activity'), 'screen activity record sessions who viewed controlled lockout denied', { when: 'remote-screen' }],
  ]),
  ...at('passit', [
    ['passit-send', tx('Pass to a Device'), 'pass it send copy paste clipboard universal clipboard phone computer link text picture file another device handoff'],
    ['passit-list', tx('Passed Today'), 'pass it passed sent received clipboard history today list'],
    ['passit-auto', tx('Copy Here, Paste There'), 'copy here paste there automatic clipboard sync universal clipboard every copy by itself phones take copied paste from'],
    ['passit-from', tx('Paste From Your Computer'), 'pass it paste from computer copied there phone clipboard take', { when: 'phone' }],
    ['passit-options', tx('What Arrives Here'), 'pass it clipboard arrives put on the clipboard'],
  ]),
  ...at('sharing', [
    ['share-links-on', tx('Share Links'), 'share link sharing shared public url outside people file folder document app'],
    ['shares', tx('Links You Shared'), 'share link sharing shared public url outside people password email code expire stop qr', { when: 'share-links' }],
  ]),
  ...at('notifications', [
    ['this-device', tx('Notifications on this device'), 'notifications push turn on test'],
    ['notify', tx('What to notify about'), 'notify needs you finished usage low files arrive bridge ai inbox phone'],
    ['notify-week', tx('Your week, on Monday: last week\'s sessions and hours from Insights'), 'week weekly monday insights recap sessions hours', { near: 'notify' }],
    ['notify-sounds', tx('Notification sounds'), 'sound sounds silent mute speaker'],
    ['remote-notify', tx('Screen Sharing Notifications'), 'screen sharing notifications notify phone told stop block remote'],
    ['notify-more', tx('Answer buttons for simple questions (yes or no, or two short choices)'), 'answer buttons phone at computer muted unmute', { near: 'notify' }],
    ['notify-devices', tx('Devices getting notifications'), 'devices notifications remove', { near: 'notify' }],
  ]),
  ...at('account', [
    ['bold-bridge', tx('Bold Bridge account'), 'account sign in sign out email code bold bridge'],
    ['hosted-relay', tx('Bridge AI\'s Relay'), 'relay hosted phone allowance request access use it on this computer pair a phone', { near: 'bold-bridge' }],
    ['delete-account', tx('Delete account…'), 'delete account bold bridge'],
  ]),
  ...at('backup', [
    ['backup', tx('Back Up & Move'), 'backup back up restore move new computer migrate transfer passphrase bots connections tokens'],
    ['backup-what', tx('What Goes'), 'what goes backup included keys settings', { near: 'backup' }],
    ['backup-signatures', tx('With your signatures'), 'backup move signatures initials studio', { near: 'backup' }],
    ['backup-folder', tx('Back Up to a Folder'), 'backup back up folder external drive disk usb icloud dropbox onedrive google drive nas network meetings recordings audio video dictations schedule every day week daily weekly keep last backups'],
    ['backup-folder-restore', tx('Restore From a Folder'), 'restore backup folder meetings recordings dictations new computer another computer bring back'],
    ['backup-folder-what', tx('What a Folder Backup Holds'), 'what folder backup holds included left out encrypted encryption voices', { near: 'backup-folder' }],
  ]),
  ...at('about', [
    ['version', tx('Check for new versions'), 'version update check'],
    ['auto-update', tx("Update by itself while you're away"), 'auto update automatic', { when: 'desktop', near: 'version' }],
    ['channel', tx('Update Channel'), 'channel stable early access beta pre-release nightly testers'],
    ['what-uses', tx('What Bridge AI Uses'), 'memory ram processor cpu energy battery resources slow fan hot performance footprint'],
    ['let-go', tx('Let models go when idle'), 'unload free memory idle local model speech parakeet natural voice keep loaded', { near: 'what-uses' }],
    ['battery-lighter', tx('Do less on battery'), 'battery power saving low power background laptop', { near: 'what-uses' }],
    ['beta', tx('Beta Features'), 'beta trials live meeting board ask any app widgets'],
    ['usage-counts', tx('Usage Counts'), 'telemetry analytics anonymous share privacy', { near: 'privacy' }],
    ['crash-reports', tx('Crash Reports'), 'crash reports send privacy', { near: 'privacy' }],
    ['privacy', tx('Privacy'), 'privacy usage counts crash reports what is sent'],
    ['ai-providers', tx('AI Providers'), 'ai providers privacy consent allow allowed anthropic openai google third party send sent phone permission take back revoke what is sent'],
    ['report', tx('Report a problem'), 'bug issue github idea feedback'],
    ['report-details', tx('Details for a Report'), 'diagnostics details version system', { near: 'report' }],
    ['tour', tx('Take the tour'), 'tour help'],
    ['license', tx('License and Credits'), 'license terms privacy notices star'],
    ['config-file', tx('Config File'), 'json config file edit config.json'],
    ['config-effective', tx('Effective Settings and Defaults'), 'effective defaults json'],
  ]),
]

// The ones that show when they can't be seen from anywhere else: the agents' rows and the provider
// groups, by the start of their data-setting.
export const FAMILIES = ['agent-', 'providers-']

// Bold Bridge accounts exist (so Account & Backup has its Account tab), as the app last heard.
const accountsNow = () => !!peek('/config')?.accounts

// Where something is in Settings, in your language, for a sentence that sends you there:
// where('remote-devices') is "Settings › Devices & Access › Remote Access › Which Devices May
// Connect". By a section's, a tab's or a setting's id (shared/places.js); a setting the server
// never names comes from SETTINGS above.
export function where(id, { accounts = accountsNow() } = {}) {
  let parts = placePath(id, { accounts })
  const own = parts.length === 1 && SETTINGS.find((x) => x.id === id)
  if (own) parts = [...placePath(own.section, { accounts }), own.label].filter((x, i, l) => i < 2 || x !== l[i - 1])
  return parts.map((x) => t(x)).join(' › ')
}
// The same, without "Settings ›": a setting's section and tab, as ⌘K says it (Settings › {section}).
export const placeOf = (x) => placePath(x.section, { accounts: !!x.accounts }).slice(1).map((p) => t(p)).join(' › ')

// The ones that can show here: Mail's where Mail is read, Account's once Bold Bridge accounts exist,
// the desktop app's in it, the top bar's with it, a Mac's on one, and a beta feature's (or one out of
// beta's) while it's on.
// (Each says whether there are accounts, for its section's name.)
export const findable = (conf) => (cloudOnly ? [] : SETTINGS.filter((x) => (x.section !== 'mail' || conf?.mail) && (x.section !== 'account' || conf?.accounts)
  && (x.when !== 'desktop' || !!window.bridgeApp?.desktop) && (x.when !== 'wide' || matchMedia('(min-width: 900px)').matches) && (x.when !== 'mac' || conf?.platform === 'darwin') && (x.when !== 'phone' || viaRelay)
  && (!x.when || ['desktop', 'wide', 'mac', 'phone'].includes(x.when) || conf?.trials?.[x.when] === true || conf?.features?.[x.when] === true)).map((x) => ({ ...x, accounts: !!conf?.accounts })))

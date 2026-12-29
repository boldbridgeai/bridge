import { t, tx } from '../../i18n/index.js'
import { cloudOnly, peek, viaRelay } from '../../api.js'
import { placePath } from '../../../shared/places.js'
import { fold } from '../../../shared/findwords.js'

// Every setting Settings' own search (Find.jsx) and ⌘K (Palette.jsx) find, first in its section or
// under Advanced: where it is, its name and the everyday words it's looked for by, the likeliest
// first ("dark mode" for Color Mode): of two settings with the same words, the one that has them
// sooner comes first (findSettings, below). A new setting needs both, its line here and its words:
// the check fails without them, and for a line whose setting is nowhere. Its id is its data-setting there, and a link to it opens
// Settings at it, Advanced too (Settings.jsx; bridge-open-settings with section: its id). Every
// data-setting Settings shows is one of these (test/suites/settings-ui.mjs checks), so nothing in
// Settings is out of ⌘K's reach. near: what to show instead when it isn't there just now. when:
// only in the desktop app ('desktop'), with the desktop's top bar ('wide'), on a Mac ('mac'), on a
// computer that asks before an app uses its microphone and the like ('asks': not Linux), on a phone
// through the relay ('phone'), or with a beta feature on (its id, src/trials.js), or a feature out of beta (Scheduled Routines: routines;
// /config features). A setting that needs another on, shown greyed with Turn On (Advanced.jsx Needs),
// is found either way. Where it is: a section, or the tab it's in (shared/places.js).
const at = (section, list) => list.map(([id, label, keywords = '', o = {}]) => ({ section, id, label, keywords, ...o }))

export const SETTINGS = [
  ...at('you', [
    ['name', tx('Your name'), 'my name change name nickname what it calls me first name call me morning brief'],
    ['location', tx('Location'), 'my location where i live city town city weather morning brief place where'],
    ['use', tx('What you use Bridge AI for'), 'what i use it for agents meetings both everything purpose setup first run turn on'],
    ['home', tx('Home'), 'startup start up start screen first screen opens at launch home page home screen home where bridge ai opens needs you start page open where you were tiles'],
    ['tools', tx('Tools'), 'hide tools turn off tools tools pdf pictures text translate compress merge your features'],
    ['tools-keep', tx('Keep Your Work'), 'keep my files recent files tools keep work kept recent resume files options typed text 7 days clear forget history', { near: 'tools' }],
    ['beta-home-widgets', tx('Widgets You Make'), 'make a widget custom widget beta widgets home make your own sentence live agent button'],
    ['menu-bar', tx('Menu Bar'), 'menu bar icon menu bar system tray tray taskbar notification area icon next meeting join take notes needs you ask chief of staff start recording hide', { when: 'desktop', near: 'home' }],
    ['open-pdfs', tx('Open PDFs in Bridge AI'), 'default pdf app open pdf pdf pdfs open default app viewer preview double click finder get info open with dock studio on this mac', { when: 'mac', near: 'tools' }],
    ['quick-actions', tx('Quick Actions in Finder'), 'right click menu finder right click right-click context menu quick actions services compress merge extract text remove background convert password shortcuts automator on this mac', { when: 'mac', near: 'tools' }],
    ['tools-key', tx('Tools Key'), 'shortcut for tools tools key keyboard shortcut hotkey global shortcut any app open tools on this mac', { when: 'mac', near: 'tools' }],
    ['pilot-key', tx('Computer Use Key'), 'shortcut for computer use computer use key keyboard shortcut hotkey global shortcut any app hold to talk say a task push to talk option shift space control my computer use my screen screen agent stop esc screen pilot', { when: 'mac', near: 'tools' }],
    ['computer-use-model', tx('Model for Computer Use'), 'which model sees my screen computer use model vision model that can see pictures automatic claude code gemini cli sign-in signed in subscription screen agent control my computer use my screen api key'],
    ['app-limits', tx('App Limits'), 'block an app keep out of an app computer use app limits apps allowed view only never block app banks bank password manager 1password terminal finder system settings what it may do per app screen agent', { when: 'mac', near: 'tools' }],
    ['menu-bar-only', tx('Menu Bar Only'), 'hide dock icon menu bar only dock icon hide dock no dock icon accessory status bar on this mac', { when: 'mac', near: 'tools' }],
    ['enter-key', tx('Enter Key'), 'send with enter press enter to send new line enter return key send new line line break message box smart command ctrl shift typing'],
    ['color-mode', tx('Color Mode'), 'dark mode light mode night mode dark theme black white brightness dark light system mode appearance'],
    ['theme', tx('Theme'), 'change colors colours look skin theme colors accent frame appearance'],
    ['accent', tx('Accent'), 'button color highlight color accent color colour own custom any links buttons'],
    ['wallpaper', tx('Wallpaper'), 'background picture background image wallpaper background picture photo image desktop see-through translucent sidebar blur'],
    ['home-tiles', tx("Home's Tiles"), 'see through tiles transparent home tiles solid glass see-through translucent wallpaper'],
    ['text-size', tx('Text Size'), 'font size bigger text larger text small text make text bigger letters zoom in zoom out accessibility text size zoom bigger smaller'],
    ['language', tx('Language'), 'change language translation english spanish french german japanese chinese hindi language translate'],
    ['density', tx('Density'), 'spacing compact rows more on screen compact comfortable'],
    ['font', tx('Font'), 'change font lettering font typeface'],
    ['terminal-font', tx('Terminal Font'), 'terminal text size code font terminal font monospace size jetbrains mono sf mono menlo code'],
    ['theme-file', tx('Theme File'), 'share my theme theme file export import json share copy paste'],
    ['topbar', tx('In the Top Bar'), 'hide clock hide weather pin unpin top bar status weather clock usage sounds', { when: 'wide' }],
    ['permissions', tx('Permissions'), 'microphone mic camera screen recording access allow allow access microphone accessibility calendars reminders full disk files automation notifications privacy macos', { when: 'asks', near: 'name' }],
    ['computer-use-setup', tx('Set Up Computer Use'), 'let ai use my computer computer use setup set up permissions screen recording accessibility bridge ai screen helper control my computer let ai use my mac use my screen model that can see pictures vision', { when: 'mac', near: 'permissions' }],
  ]),
  ...at('agents', [
    ['setup', tx('Set up'), 'install everything get started setup install node homebrew developer tools speech model calendar mail full disk your features'],
    ['default-agent', tx('Default agent'), 'which agent starts change agent claude codex gemini new agents chats routines'],
    ['default-model', tx('Default model'), 'model change model which model opus sonnet gpt flag', { near: 'default-agent' }],
    ['resume-work', tx('Pick up unfinished work after an update, a crash or a restart'), 'carry on after restart after a crash resume continue crash restart update', { near: 'default-agent' }],
    ['settle-after', tx('Move quiet agents to Earlier after'), 'too many agents hide old agents settle settled snooze earlier old idle quiet agents hide sidebar archive tidy days', { near: 'default-agent' }],
    ['chief', tx('Chief of Staff runs on'), 'chief of staff model assistant chief of staff agent'],
    ['chief-helpers', tx('Helpers at once'), 'how many helpers chief of staff helpers delegate parallel queue queued at once', { near: 'chief' }],
    ['chief-helpers-edit', tx('Helpers may edit in their own work folder'), 'let helpers change files chief of staff helpers edit permission ask work folder', { near: 'chief' }],
    ['chief-meeting-items', tx('Hand on action items when a meeting ends'), 'action items by themselves chief of staff meeting meetings action items hand on by itself automatically helpers agents to do', { near: 'chief' }],
    ['tidy-sessions', tx('Tidy Long Sessions While Idle'), 'long chats slow chats compact compaction long session context tokens stall idle tidy chief of staff helpers bots summarize', { near: 'chief' }],
    ['scheduled-routines', tx('Scheduled Routines'), 'run every day automatic tasks timer cron routines schedule scheduled every weekday run by itself time history commands'],
    ['consult', tx('Your Chief of Staff can consult'), 'ask another model consult second opinion bridge ask models', { near: 'chief' }],
    ['agent-list', tx('Install an agent'), 'add an agent install claude code agents install sign in claude codex gemini copilot cursor opencode kiro kimi auggie droid vibe cli'],
    ['own-agents', tx('Your Own Agents'), 'add my own agent add your own agent cli custom command any other agent kiro kimi auggie droid vibe pi cline goose resume program'],
    ['plan-usage', tx('Plan usage'), 'how much is left remaining usage limits quota limits read sign-in anthropic'],
    ['commands', tx('Command History'), 'what was run past commands history commands asked keep delete', { when: 'routines' }],
    ['terminal', tx('Terminal app'), 'which terminal open in terminal iterm ghostty warp attach'],
    ['runtime', tx('Where agents run'), 'where agents run background herdr built in runtime session'],
    ['keep-agents', tx('Keep agents running when Bridge AI quits'), 'keep running when closed quit quit stop agents running', { near: 'runtime' }],
  ]),
  ...at('providers', [
    ['providers-labs', tx('API keys'), 'api key api keys add a key openai key anthropic key secret token paste key api key anthropic openai gemini xai grok mistral cohere perplexity meta'],
    ['accounts', tx('Accounts'), 'switch account sign out log out sign in log in logout login second account account switch work personal sign in login auto default', { near: 'providers-labs' }],
    ['providers-local', tx('Models on this computer'), 'run models offline private models free models open models local model ollama lm studio gemma llama gpt-oss phi nemotron granite hugging face gguf offline download'],
    ['cloud', tx('Cloud Agents'), 'agents in the cloud cloud agents cursor copilot jules claude managed keys'],
    ['providers-clouds', tx('Clouds'), 'company cloud work cloud azure aws bedrock vertex google cloud'],
    ['providers-hosted', tx('Hosted open models'), 'cheap models open source models openrouter groq together fireworks cerebras hugging face'],
    ['more-models', tx('More Models'), 'other models chinese models show more models qwen code deepseek kimi glm'],
    ['providers-speech', tx('Speech to text services'), 'speech key transcription key deepgram assemblyai elevenlabs speech transcription keys'],
    ['usage-everywhere', tx('Usage Across Every Provider'), 'how much am i spending cost spend usage tokens cost every provider today api keys models'],
  ]),
  ...at('models', [
    ['models-agents', tx('Agents and the Chief of Staff'), 'which model answers which model default agent model chief of staff runs on'],
    ['model-router', tx('Default Model Flow'), 'what happens when a model fails backup model router model router fallback chain offline local model short lightweight tools fast model gemma'],
    ['handoff-flow', tx('Autonomous Agent Handoff'), 'when i hit my limit run out auto handoff automatic handoff sequence limits spend limit usage limit rate limit offline switch account autonomous workflow cooldown'],
    ['model-jobs', tx('Models for Each Task'), 'which model writes notes model task job meeting notes ai assist mail titles diagrams live fallback auto cloud first together groq openrouter fireworks cerebras hugging face'],
    ['models-elsewhere', tx('Speech and Dictation'), 'which model listens speech model parakeet whisper edit by voice tidy rewritten tidied'],
  ]),
  ...at('mcp', [
    ['mcp-server', tx('Bridge AI as an MCP Server'), 'use bridge from claude desktop connect other apps mcp server claude desktop cursor codex vs code vscode windsurf lm studio boards files meeting summaries other apps'],
    ['mcp-tools', tx('Tools They Can Run'), 'what other apps may do tools ai apps terminal bridge_tool switch per tool allow block files trash move', { near: 'mcp-server' }],
    ['mcp-terminal', tx('In Terminal'), 'command line terminal command line bridge-ai tool list run script path shell add the command cli', { near: 'mcp-server' }],
    ['mcp-list', tx('MCP Servers'), 'add a server connectors plugins integrations mcp servers tools add install playwright github browser'],
  ]),
  ...at('meetings', [
    ['beta-meeting-board', tx('Live Meeting Board'), 'whiteboard in meetings beta live board whiteboard decisions blockers'],
    ['transcribe', tx('Transcribe with'), 'transcription who types the meeting speech engine transcription service local apple'],
    ['meetings-speech-model', tx('Speech models'), 'download speech model parakeet whisper download speech model', { near: 'transcribe' }],
    ['speech-services', tx('Speech Services'), 'online transcription openai groq deepgram assemblyai elevenlabs gemini service', { near: 'transcribe' }],
    ['meeting-language', tx('Meeting language'), 'language spoken in meetings language detect english spanish french'],
    ['names-terms', tx('Names and terms'), 'wrong names spelling of names memory vocabulary words names spelling misheard'],
    ['notes-model', tx('Notes are written by'), 'meeting notes summary summaries model summary notes automatic write summary'],
    ['transcript-cleanup', tx('Clean up the transcript when a meeting ends'), 'fix the transcript clean up fix misheard words transcript'],
    ['name-speakers', tx('Name who spoke on the call'), 'who is talking speaker names speakers names them who said'],
    ['call-video', tx("Speakers From the Call's Video"), 'names from video video speakers faces mouth names who spoke camera', { when: 'mac', near: 'name-speakers' }],
    ['prep', tx('Prepare for each meeting'), 'before a meeting get ready prepare prep goals questions mail invite calendar', { near: 'notes-model' }],
    ['meeting-board', tx('Keep a live board, in every meeting'), 'whiteboard for every meeting always draw a board', { when: 'meeting-board' }],
    ['assist-answers', tx('Answers in AI Assist'), 'answer questions in meetings answers questions perplexity web ai assist'],
    ['calls', tx('Calls'), 'record calls zoom call teams call detect calls notice calls zoom meet teams record other side system audio stop'],
    ['meeting-remind', tx('Remind me before meetings'), 'meeting reminder alert before a meeting remind reminder before meeting snooze later floating card join turn off', { when: 'desktop', near: 'calls' }],
    ['call-audio', tx('Record the other side of calls'), 'hear the other people other side of the call system sound system audio zoom meet teams them', { near: 'calls' }],
    ['crop-shots', tx("Crop pictures of a call to what's shared"), 'screenshots in notes crop pictures screenshots slide shared', { near: 'calls' }],
    ['call-rules', tx('When a Call Starts'), 'stop asking about calls always record never record call starts choice always remember rule notes sound screen not this one calendar app outside company skip', { near: 'calls' }],
    ['screen-video', tx('Screen recording'), 'record my screen record video of a meeting screen recording video size small medium full quality storage space record screen too off'],
    ['screen-watch', tx("Watch the call's window by itself"), 'watch the call window screen watch call window names who is talking faces screen recording permission prompt off', { near: 'screen-video' }],
    ['reduce-videos', tx('Reduce all videos'), 'free up space disk space make videos smaller reduce size shrink compress videos smaller screen recording storage space room disk ffmpeg', { near: 'screen-video' }],
    ['meeting-insights', tx('Meeting Insights'), 'time in meetings insights time people talk share added up week series'],
    ['your-templates', tx('Your Templates'), 'notes layout note template templates template outline one on one 1:1 standup interview sales call calendar title notes before meeting'],
    ['todos-reminders', tx('Your To-dos in Reminders'), 'send to reminders reminders apple reminders to-dos todos to do action items mine list iphone watch siri tick plan my day', { when: 'mac', near: 'your-templates' }],
    ['save-markdown', tx('Save every meeting as Markdown'), 'save notes to a folder markdown obsidian save notes folder'],
    ['obsidian-sync', tx('Bridge AI Sync for Obsidian'), 'obsidian obsidian plugin vault sync community plugin key markdown notes'],
    ['meeting-assist', tx('AI Assist in meetings'), 'suggestions in meetings ai assist suggest what to ask how often instructions summary'],
    ['who-spoke', tx('Who Spoke'), 'learn my voice recognise voices recognize voices voice print speakers voices room learn my voice remember voices names from the call screen recording', { near: 'meeting-assist' }],
    ['mention-meeting', tx('Mention a Meeting'), 'bring a meeting into a message mention meeting key @ message'],
    ['float-card', tx('The floating card'), 'floating window small window on top floating card menu bar pause stop hover screenshot screen sharing recording hidden', { when: 'desktop' }],
    ['save-notes', tx('Save notes as Markdown'), 'export notes where notes go folder subfolders file name pattern front matter yaml speakers obsidian granola people links wikilinks projects'],
  ]),
  ...at('dictation', [
    ['dictation', tx('Dictation'), 'talk to type voice typing speak instead of typing microphone mic dictate dictation key talk hold fn background paste where typing'],
    ['dictation-words', tx('Words and Snippets'), 'teach it a word shortcuts for text words snippets dictionary vocabulary misheard names spelling fix a word correction text expansion phrase shortcut address calendar link signature typed', { near: 'dictation' }],
    ['app-styles', tx('A Style for Each App'), 'different style per app style styles app apps formal casual exact word for word tone slack mail messages outlook terminal code editor', { when: 'mac', near: 'dictation' }],
    ['dictation-more', tx('Cleanup and Mentions'), 'dictation extras cleanup mentions dictation extras', { near: 'dictation' }],
    ['edit-by-voice', tx('Edit by voice'), 'change text by talking rewrite selection voice edit', { when: 'desktop', near: 'dictation' }],
    ['tidy', tx('Tidy what I say'), 'remove filler words tidy cleanup filler um false starts model local', { when: 'desktop', near: 'dictation' }],
    ['light-cleanup', tx('Light cleanup'), 'remove um punctuation um uh capital full stop names', { near: 'dictation' }],
    ['mention-files', tx('Mention files by saying them'), 'say a file name at file mention say', { near: 'dictation' }],
    ['live-words', tx('Show the words as you talk'), 'see words while talking live words as you talk', { near: 'dictation' }],
    ['dictation-history', tx('Dictation History'), 'delete recordings what i dictated keep recordings history keep recordings delete dictations', { near: 'dictation' }],
    ['dictation-notes', tx('Save dictations as Markdown'), 'dictations to a folder markdown obsidian notes daily note folder dictations', { near: 'dictation' }],
  ]),
  ...at('ask', [
    ['beta-ask-anywhere', tx('Ask From Any App'), 'ask from anywhere beta ask any app shortcut command shift j key hold talk type selected selection chief of staff agent screenshot picture remind reminder'],
    ['ask-keys', tx('Keys'), 'ask shortcut change key ask key shortcut hold talk type command shift j fn right option', { when: 'ask-anywhere', near: 'beta-ask-anywhere' }],
    ['ask-goes', tx('What Goes Along'), 'what is sent when i ask selected selection text files finder explorer page window title accessibility picture screenshot screen recording', { when: 'ask-anywhere', near: 'beta-ask-anywhere' }],
    ['ask-mail', tx('Mail too'), 'ask about an email mail outlook messages read open ask', { when: 'ask-anywhere', near: 'beta-ask-anywhere' }],
    ['ask-reminders', tx('Your Reminders'), 'remind me reminders remind me later due done time', { when: 'ask-anywhere', near: 'beta-ask-anywhere' }],
  ]),
  ...at('voice', [
    ['speech-model', tx('Speech Model'), 'download speech to text speech to text model parakeet whisper transcribe download voice notes listening'],
    ['whisper', tx('Whisper, for other languages'), 'other languages speech whisper whisper.cpp languages', { near: 'speech-model' }],
  ]),
  ...at('spoken', [
    ['talk', tx('Talk to Chief of Staff'), 'talk to it have a conversation talk voice push to talk chief of staff conversation speak ask out loud hands free'],
    ['talk-key', tx('Talk key'), 'push to talk key talk key shortcut hold control shift space', { when: 'wide', near: 'talk' }],
    ['talk-follow', tx('Conversations'), 'talk back and forth voice mode keep listening follow up listen conversation hands free keep talking interrupt', { near: 'talk' }],
    ['talk-reports', tx('Say reports aloud'), 'tell me out loud reports aloud spoken update helper finished stuck', { near: 'talk' }],
    ['spoken-answers', tx('Spoken Answers'), 'read answers aloud text to speech change voice natural voice robotic read aloud voice speed pace speak answers talk out loud speaking'],
  ]),
  ...at('mail', [
    ['how-you-write', tx('How You Write'), 'my writing style email tone sound like me tone voice profile replies drafts learn'],
    ['mail-learn', tx('Learn it again now and then'), 'learn my writing again learn how you write again weekly profile'],
    ['find-a-time', tx('Find a Time'), 'working hours office hours availability working days hours schedule meeting times calendar'],
    ['find-a-time-more', tx('Kept clear around meetings'), 'gap between meetings breaks buffer travel how many times offer'],
    ['mail-read-only', tx('Read-Only'), 'can it send email does it delete email mail never changes send'],
  ]),
  ...at('studio', [
    ['signatures', tx('Your Signatures'), 'my signature sign documents signature signatures initials sign pdf draw trackpad phone default studio'],
    ['ask-before-signing', tx('Ask Before Signing'), 'fingerprint touch id before signing touch id password pin windows hello confirm sign signing signature security studio'],
  ]),
  ...at('bots', [
    ['bots-on', tx('Bots'), 'slack bot discord bot bots slack discord teams bot turn off on'],
    ['bots-open', tx('Open Bots'), 'set up a bot make a bot bots connections who can ask instructions reads from answers limits channels scheduled posts export activity memory pause tokens socket mode manifest'],
  ]),
  ...at('phone', [
    ['relay', tx('From anywhere'), 'phone use from my phone away from home connect phone pair phone relay cloudflare pair a device remote away certificates company proxy network'],
    ['tailscale', tx('Tailscale'), 'private network tailscale phone access vpn'],
    ['keep-awake', tx('Keep this computer awake while your phone can reach it'), 'stop sleeping do not sleep sleep awake sleep lid', { near: 'relay' }],
  ]),
  ...at('machines', [
    ['machines', tx('Your Devices'), 'other computers my devices devices computers other computers'],
    ['link-device', tx('Link a device'), 'add a computer connect another computer link pair computer address code'],
  ]),
  ...at('remote', [
    ['remote-screen-on', tx('Remote Screen and Preview'), 'see my computer screen from my phone screen sharing remote screen view control preview see other computers'],
    ['computer-use', tx('Computer Use'), 'let ai click and type for me computer use control my computer control my mac use my screen use my computer screen agent screen control ai agent clicks types for me operator automate do it for me drive the mouse keyboard let ai use my mac @screen screen pilot'],
    ['remote-devices', tx('Which Devices May Connect'), 'remove a device lost phone block a device which devices may connect allow untick keep out block phone computer kept out'],
    ['remote-screen', tx("This Computer's Screen"), 'who is watching my screen screen viewing who is looking stop screen recording', { when: 'remote-screen' }],
    ['remote-access', tx('Remote Access'), 'control from my phone lock remote access password screen control lock locked out unlock', { when: 'remote-screen' }],
    ['remote-password', tx('Remote Access Password'), 'change password forgot password password remote set change remove', { when: 'remote-screen', near: 'remote-access' }],
    ['remote-control', tx('Let my other devices control this computer'), 'control this computer control mouse keyboard accessibility', { when: 'remote-screen', near: 'remote-access' }],
    ['remote-ask-first', tx('Ask Here First'), 'ask before connecting ask here first allow deny', { when: 'remote-screen', near: 'remote-access' }],
    ['remote-sessions', tx('Screen Activity'), 'who connected history of connections screen activity record sessions who viewed controlled lockout denied', { when: 'remote-screen' }],
  ]),
  ...at('passit', [
    ['passit-send', tx('Pass to a Device'), 'send to my phone copy to phone airdrop pass it send copy paste clipboard universal clipboard phone computer link text picture file another device handoff'],
    ['passit-list', tx('Passed Today'), 'what was sent pass it passed sent received clipboard history today list'],
    ['passit-auto', tx('Copy Here, Paste There'), 'shared clipboard copy here paste there automatic clipboard sync universal clipboard every copy by itself phones take copied paste from'],
    ['passit-from', tx('Paste From Your Computer'), 'paste from computer pass it paste from computer copied there phone clipboard take', { when: 'phone' }],
    ['passit-options', tx('What Arrives Here'), 'received files pass it clipboard arrives put on the clipboard'],
  ]),
  ...at('sharing', [
    ['share-links-on', tx('Share Links'), 'share a file send a link share link sharing shared public url outside people file folder document app'],
    ['shares', tx('Links You Shared'), 'stop sharing remove a link share link sharing shared public url outside people password email code expire stop qr', { when: 'share-links' }],
  ]),
  ...at('notifications', [
    ['this-device', tx('Notifications on this device'), 'stop notifications turn off notifications alerts pop ups popups do not disturb mute push notifications notifications push turn on test'],
    ['notify', tx('What to notify about'), 'which notifications too many notifications alerts when an agent finishes notify needs you finished usage low files arrive bridge ai inbox phone'],
    ['notify-week', tx('Your week, on Monday: what your agents got done last week, from Insights'), 'weekly summary week weekly monday insights recap sessions hours', { near: 'notify' }],
    ['notify-sounds', tx('Notification sounds'), 'sound mute turn off sound quiet beep chime volume noise sounds silent mute speaker'],
    ['remote-notify', tx('Screen Sharing Notifications'), 'tell me when my screen is shared screen sharing notifications notify phone told stop block remote'],
    ['notify-more', tx('Answer buttons for simple questions (yes or no, or two short choices)'), 'reply from a notification answer buttons phone at computer muted unmute', { near: 'notify' }],
    ['notify-devices', tx('Devices getting notifications'), 'where notifications go devices notifications remove', { near: 'notify' }],
  ]),
  ...at('account', [
    ['bold-bridge', tx('Bold Bridge account'), 'sign out log out sign in log in logout login my account email account sign in sign out email code bold bridge'],
    ['hosted-relay', tx('Bridge AI\'s Relay'), 'request access relay hosted phone allowance request access use it on this computer pair a phone', { near: 'bold-bridge' }],
    ['delete-account', tx('Delete account…'), 'delete my account close my account remove my account erase delete account bold bridge'],
  ]),
  ...at('backup', [
    ['backup', tx('Back Up & Move'), 'backup back up my settings new computer export settings restore move new computer migrate transfer passphrase bots connections tokens'],
    ['backup-what', tx('What Goes'), 'what is backed up what goes backup included keys settings', { near: 'backup' }],
    ['backup-signatures', tx('With your signatures'), 'back up signatures backup move signatures initials studio', { near: 'backup' }],
    ['backup-folder', tx('Back Up to a Folder'), 'back up my meetings save a copy backup back up folder external drive disk usb icloud dropbox onedrive google drive nas network meetings recordings audio video dictations schedule every day week daily weekly keep last backups'],
    ['backup-folder-restore', tx('Restore From a Folder'), 'get my meetings back recover lost meetings restore backup folder meetings recordings dictations new computer another computer bring back'],
    ['backup-folder-what', tx('What a Folder Backup Holds'), 'what is copied what folder backup holds included left out encrypted encryption voices', { near: 'backup-folder' }],
  ]),
  ...at('deleted', [
    ['deleted', tx('Recently Deleted'), 'deleted recently deleted trash bin undo restore recover undelete bring back deleted meeting deleted by mistake get back delete now empty trash whiteboard board dictation routine idea prompt design pack widget reminder pointer bot memory note'],
  ]),
  ...at('about', [
    ['version', tx('Check for new versions'), 'update which version update now check for updates latest version upgrade'],
    ['auto-update', tx("Update by itself while you're away"), 'automatic updates stop updates update overnight auto update automatic', { when: 'desktop', near: 'version' }],
    ['channel', tx('Update Channel'), 'get new features early nightly go back to stable channel stable early access beta pre-release nightly testers'],
    ['what-uses', tx('What Bridge AI Uses'), 'slow computer using too much memory fan is loud heat memory ram processor cpu energy battery resources slow fan hot performance footprint'],
    ['let-go', tx('Let models go when idle'), 'free memory unload free memory idle local model speech parakeet natural voice keep loaded', { near: 'what-uses' }],
    ['battery-lighter', tx('Do less on battery'), 'save battery battery life battery power saving low power background laptop', { near: 'what-uses' }],
    ['beta', tx('Beta Features'), 'try new features experimental features beta trials live meeting board ask any app widgets'],
    ['usage-counts', tx('Usage Counts'), 'stop tracking turn off analytics telemetry analytics anonymous share privacy', { near: 'privacy' }],
    ['crash-reports', tx('Crash Reports'), 'stop sending crash reports crash reports send privacy', { near: 'privacy' }],
    ['privacy', tx('Privacy'), 'delete my data my data what is collected data tracking gdpr privacy policy privacy usage counts crash reports what is sent'],
    ['ai-providers', tx('AI Providers'), 'who gets my data stop sending to ai ai providers privacy consent allow allowed anthropic openai google third party send sent phone permission take back revoke what is sent'],
    ['report', tx('Report a problem'), 'something is broken contact support help feedback send feedback bug issue github idea feedback'],
    ['report-details', tx('Details for a Report'), 'version details for support diagnostics details version system', { near: 'report' }],
    ['tour', tx('Take the tour'), 'show me around how it works tutorial tour help'],
    ['license', tx('License and Credits'), 'open source terms of use license terms privacy notices star'],
    ['config-file', tx('Config File'), 'edit settings file json config file edit config.json'],
    ['config-effective', tx('Effective Settings and Defaults'), 'default settings reset effective defaults json'],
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
  && (x.when !== 'desktop' || !!window.bridgeApp?.desktop) && (x.when !== 'wide' || matchMedia('(min-width: 900px)').matches) && (x.when !== 'mac' || conf?.platform === 'darwin') && (x.when !== 'asks' || conf?.platform !== 'linux') && (x.when !== 'phone' || viaRelay)
  && (!x.when || ['desktop', 'wide', 'mac', 'asks', 'phone'].includes(x.when) || conf?.trials?.[x.when] === true || conf?.features?.[x.when] === true)).map((x) => ({ ...x, accounts: !!conf?.accounts })))

// ---------- What's typed, in everyday words ----------
// Words that say nothing of which setting ("how do I turn off the …"), let go unless they're all
// there is.
const SAYS_NOTHING = new Set('a an the my your its i me we you it is are be to of in on off for from with and or at do does did can could should would will want need how what where when why which please turn switch change set get make stop start enable disable setting settings option options'.split(' '))
const wordsOf = (s) => fold(String(s || '')).split(/[^\p{L}\p{N}@+]+/u).filter(Boolean)
// One letter wrong, missing, added or swapped, in a word long enough for that to be a slip.
function slip(a, b) {
  if (a === b) return true
  if (a.length < 5 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const x = a.slice(i), y = b.slice(i)
  return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
}
// How well one setting answers it, 0 for not at all: its name; what's typed, as it's typed, at the
// start of its words or its name, then further in (the sooner the better); then every word that tells, in its name, its words or its place; a
// slip of the finger; and, of a longer question, most of its words.
function fits(typed, telling, { names, words, place }) {
  for (const n of names) if (n.join(' ') === typed || n.join(' ') === telling.join(' ')) return 120
  const text = ` ${words.join(' ')} `
  let best = 0
  for (const q of new Set([typed, telling.join(' ')])) {
    const i = text.indexOf(` ${q}`)
    const whole = i >= 0 && text[i + q.length + 1] === ' '
    if (i === 0 && whole) best = Math.max(best, 114)
    else if (names.some((n) => n.join(' ').startsWith(q))) best = Math.max(best, 112)
    else if (i >= 0) best = Math.max(best, 100 - Math.min(i, 200) / 20 + (whole ? 1 : 0))
    if (names.some((n) => ` ${n.join(' ')}`.includes(` ${q}`))) best = Math.max(best, 96)
  }
  if (best) return best
  const in1 = (list, w) => list.some((x) => x.startsWith(w) || (w.length > 3 && /[^s]s$/.test(w) && x.startsWith(w.slice(0, -1))))
  let sure = 0
  let near = 0
  let points = 0
  for (const w of telling) {
    if (names.some((n) => in1(n, w))) { sure++; points += 3 } else if (in1(words, w)) { sure++; points += 2 } else if (in1(place, w)) { sure++; points += 1 } else if (names.some((n) => n.some((x) => slip(w, x)))) { near++; points += 2 } else if (words.some((x) => slip(w, x))) near++
  }
  if (sure === telling.length) return 50 + (10 * points) / (3 * telling.length)
  if (sure + near === telling.length) return 30 + (10 * points) / (3 * telling.length)
  return telling.length > 2 && sure >= 2 && sure / telling.length >= 0.6 ? 20 : 0
}
// The settings that answer what's typed, best first, each with its score. In your language by its
// name, and in English by its name and its words. No model is asked and nothing is sent.
export function findSettings(q, conf) {
  const all = wordsOf(q)
  if (!all.length || all.join('').length < 2) return []
  const some = all.filter((w) => !SAYS_NOTHING.has(w))
  const telling = some.length ? some : all
  return findable(conf)
    .map((x) => ({ ...x, score: fits(all.join(' '), telling, { names: [wordsOf(t(x.label)), wordsOf(x.label)], words: wordsOf(x.keywords), place: wordsOf(placeOf(x)) }) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
}

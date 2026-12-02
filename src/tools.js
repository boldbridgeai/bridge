// Bridge AI's tools: everyday jobs on files that Bridge AI does itself, on the computer, in a second,
// with no model and no tokens. Each is a short description here and one function on the server
// (server/tools/), which says what this computer can run (GET /api/tools: a tool that can't run here
// isn't offered anywhere). One list for every way in: a right-click on files in Studio and an agent's
// Files, a file dropped on the window, ⌘K, the Tools page, Chief of Staff (`bridge tool`), Bridge AI's
// MCP server (one bridge_tool) and the phone. One options form serves them all (ToolDialog.jsx),
// drawn from opts below. A tool writes a new file and never over the one it was given.
//
// asks: the jobs Chief of Staff does with the computer's own commands, which need no tool of their
// own. They're listed beside the tools, so people find that Bridge AI does them: picked, Chief of
// Staff starts on it (with the files picked), or its message box has it, ready for the rest.
//
// One file the app and the server share (desktop/stage.js copies it into the app, as recommended.js).
// The English is marked for the translations (scripts/i18n.js finds tx('…') in src); it's translated
// with t() where it shows. Not i18n's own tx: that one needs Vite, and the server reads this file too.
const tx = (s) => s

// The groups, in the order the Tools page shows them. computer: named for the computer it's on.
export const GROUPS = [
  { id: 'pdf', label: tx('PDF'), icon: 'file' },
  { id: 'pictures', label: tx('Pictures'), icon: 'image' },
  { id: 'text', label: tx('Text'), icon: 'type' },
  { id: 'media', label: tx('Audio & Video'), icon: 'wave' },
  { id: 'files', label: tx('Files'), icon: 'folder' },
  { id: 'computer', label: tx('This Mac'), win: tx('This PC'), linux: tx('This Computer'), icon: 'laptop' },
  { id: 'dev', label: tx('Developer'), icon: 'code' },
]
export const groupLabel = (g, platform = 'darwin') => (platform === 'win32' ? g.win : platform === 'linux' ? g.linux : null) || g.label

// What a tool takes, by the file's ending.
export const PDF = ['pdf']
export const PICTURES = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'tif', 'tiff', 'gif', 'avif', 'bmp']
export const TO_TRANSLATE = ['docx', 'pptx', 'md', 'markdown', 'txt', 'srt', 'vtt']
export const TO_READ = ['docx', 'pptx', 'md', 'markdown', 'txt', 'pdf', 'rtf', 'html', 'htm']
export const MEDIA = ['mp3', 'm4a', 'aac', 'wav', 'aiff', 'aif', 'caf', 'flac', 'ogg', 'opus', 'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi']

const LEVELS = [['small', tx('Smallest file')], ['balanced', tx('Balanced')], ['quality', tx('Best quality')]]

// Each tool. files: how it takes them: each (one or many, each on its own), one (one at a time), join
// (many made into one; min, the fewest), none (it takes no file). opts: its form, in order; an opt
// with when shows only while another has that value; required: Run waits for it. needs: what it needs
// of the computer, which the server checks (mac: the Mac's Vision and PDFKit; mac14: macOS 14 or
// later; here: someone at the computer itself; model: a model you've set up). say: what saying it
// sounds like (⌘K and Chief of Staff's message box run it at once from these, with no model).
// words: what else people call it, for ⌘K. makes: what comes of it, in a word, for the form's button.
export const TOOLS = [
  // ---------- PDF ----------
  { id: 'pdf-merge', group: 'pdf', icon: 'merge', name: tx('Merge PDFs'), about: tx('Join PDFs into one, in the order you pick.'), takes: PDF, files: 'join', min: 2,
    words: 'merge combine join one pdf put together append', say: ['merge', 'merge these', 'merge them', 'combine these', 'make these one pdf', 'join these'] },
  { id: 'pdf-split', group: 'pdf', icon: 'scissors', name: tx('Split PDF'), about: tx('One PDF as several: every page, every few pages, or the parts you say.'), takes: PDF, files: 'one',
    words: 'split separate break apart pages divide', say: ['split', 'split it', 'split this'],
    opts: [
      { id: 'how', type: 'choice', label: tx('Split it'), choices: [['each', tx('Every page on its own')], ['every', tx('Every few pages')], ['ranges', tx('Into the parts I say')]], default: 'each' },
      { id: 'every', type: 'number', label: tx('Pages in each'), default: 2, min: 1, max: 1000, when: { how: 'every' } },
      { id: 'ranges', type: 'pages', label: tx('Parts'), placeholder: tx('1-3, 4-10, 11'), when: { how: 'ranges' }, required: true },
    ] },
  { id: 'pdf-compress', group: 'pdf', icon: 'shrink', name: tx('Compress PDF'), about: tx('A smaller copy, with its pictures made lighter.'), takes: PDF, files: 'each',
    words: 'compress shrink smaller reduce size optimize email attach', say: ['compress', 'compress this', 'compress these', 'compress it', 'make it smaller', 'shrink it'],
    opts: [{ id: 'level', type: 'choice', label: tx('Make it'), choices: LEVELS, default: 'balanced' }] },
  { id: 'pdf-searchable', group: 'pdf', icon: 'scan-text', name: tx('Make Searchable'), about: tx('Scanned pages get text under them, to search, select and copy.'), takes: PDF, files: 'each', needs: ['mac'],
    words: 'ocr searchable scan text recognize recognise select copy', say: ['make searchable', 'make it searchable', 'make these searchable', 'ocr', 'ocr this'] },
  { id: 'pdf-protect', group: 'pdf', icon: 'lock', name: tx('Add Password'), about: tx('A copy that asks for a password before it opens.'), takes: PDF, files: 'each',
    words: 'password protect encrypt lock secure', say: ['add a password', 'password protect', 'lock it'],
    opts: [
      { id: 'password', type: 'password', label: tx('Password'), required: true, min: 4 },
      { id: 'again', type: 'password', label: tx('Password again'), required: true, same: 'password' },
    ] },
  { id: 'pdf-unlock', group: 'pdf', icon: 'unlock', name: tx('Remove Password'), about: tx('A copy without its password, once you give it.'), takes: PDF, files: 'each',
    words: 'unlock decrypt remove password open locked', say: ['remove the password', 'unlock it'],
    opts: [{ id: 'password', type: 'password', label: tx('Its password'), help: tx('Leave it empty for a PDF that opens without one but can\'t be printed or copied.') }] },
  { id: 'pdf-redact', group: 'pdf', icon: 'redact', name: tx('Black Out Text'), about: tx('Names, numbers or words blacked out for good: the text under the black is gone.'), takes: PDF, files: 'each', needs: ['mac'],
    words: 'redact black out hide censor remove sensitive private anonymize', say: ['black out', 'redact'],
    opts: [
      { id: 'words', type: 'lines', label: tx('What to black out'), placeholder: tx('One on each line: a name, a number, a word'), any: ['words', 'emails', 'phones'] },
      { id: 'emails', type: 'check', label: tx('Every email address'), default: false },
      { id: 'phones', type: 'check', label: tx('Every phone number'), default: false },
    ] },
  { id: 'pdf-rotate', group: 'pdf', icon: 'rotate', name: tx('Rotate Pages'), about: tx('Pages turned the right way up.'), takes: PDF, files: 'each',
    words: 'rotate turn sideways upside down landscape portrait', say: ['rotate', 'rotate it'],
    opts: [
      { id: 'angle', type: 'choice', label: tx('Turn them'), choices: [['90', tx('A quarter right')], ['270', tx('A quarter left')], ['180', tx('Upside down')]], default: '90' },
      { id: 'pages', type: 'pages', label: tx('Pages'), placeholder: tx('Every page') },
    ] },
  { id: 'pdf-reorder', group: 'pdf', icon: 'sort', name: tx('Reorder Pages'), about: tx('The pages in a new order, or back to front.'), takes: PDF, files: 'one',
    words: 'reorder rearrange order organize organise move pages reverse', say: ['reverse it'],
    opts: [
      { id: 'reverse', type: 'check', label: tx('Back to front'), default: false },
      { id: 'order', type: 'pages', label: tx('New order'), placeholder: tx('3, 1, 2, 4-10'), when: { reverse: false }, required: true },
    ] },
  { id: 'pdf-extract', group: 'pdf', icon: 'copy', name: tx('Extract Pages'), about: tx('The pages you pick, as a PDF of their own.'), takes: PDF, files: 'one',
    words: 'extract pick pages take out copy pages save pages', say: [],
    opts: [
      { id: 'pages', type: 'pages', label: tx('Pages'), placeholder: tx('2-5, 9'), required: true },
      { id: 'apart', type: 'check', label: tx('Each page as its own PDF'), default: false },
    ] },
  { id: 'pdf-delete', group: 'pdf', icon: 'trash', name: tx('Delete Pages'), about: tx('A copy without the pages you pick.'), takes: PDF, files: 'one',
    words: 'delete remove pages drop pages', say: [],
    opts: [{ id: 'pages', type: 'pages', label: tx('Pages to leave out'), placeholder: tx('1, 7-8'), required: true }] },
  { id: 'images-to-pdf', group: 'pdf', icon: 'image-pdf', name: tx('Pictures to PDF'), about: tx('Pictures made into one PDF, a page each, in the order you pick.'), takes: PICTURES, files: 'join', min: 1,
    words: 'images pictures photos scans jpg png heic to pdf make a pdf', say: ['make a pdf', 'make these a pdf', 'make these one pdf'],
    opts: [{ id: 'size', type: 'choice', label: tx('Pages'), choices: [['fit', tx('The size of each picture')], ['a4', tx('A4')], ['letter', tx('Letter')]], default: 'fit' }] },

  // ---------- Pictures ----------
  { id: 'img-convert', group: 'pictures', icon: 'convert', name: tx('Convert Pictures'), about: tx('Pictures as JPEG, PNG, WebP or HEIC.'), takes: PICTURES, files: 'each',
    words: 'convert heic jpeg jpg png webp format change type', say: ['convert', 'convert these', 'convert it'],
    opts: [{ id: 'to', type: 'choice', label: tx('Make them'), choices: [['jpeg', tx('JPEG')], ['png', tx('PNG')], ['webp', tx('WebP')], ['heic', tx('HEIC')]], default: 'jpeg' }] },
  { id: 'img-compress', group: 'pictures', icon: 'shrink', name: tx('Compress Pictures'), about: tx('Lighter copies that look the same.'), takes: PICTURES, files: 'each',
    words: 'compress shrink smaller reduce optimize photos', say: ['compress', 'compress these', 'compress it', 'shrink them'],
    opts: [{ id: 'level', type: 'choice', label: tx('Make them'), choices: LEVELS, default: 'balanced' }] },
  { id: 'img-resize', group: 'pictures', icon: 'resize', name: tx('Resize Pictures'), about: tx('Pictures made smaller, keeping their shape.'), takes: PICTURES, files: 'each',
    words: 'resize scale smaller dimensions pixels width height', say: ['resize', 'resize these'],
    opts: [
      { id: 'by', type: 'choice', label: tx('Resize by'), choices: [['side', tx('Longest side')], ['percent', tx('Percent')]], default: 'side' },
      { id: 'side', type: 'number', label: tx('Longest side (pixels)'), default: 2000, min: 16, max: 20000, when: { by: 'side' } },
      { id: 'percent', type: 'number', label: tx('Percent of their size'), default: 50, min: 1, max: 100, when: { by: 'percent' } },
    ] },
  { id: 'img-strip', group: 'pictures', icon: 'pin-off', name: tx('Remove Location & Details'), about: tx('Copies without where they were taken, the camera or the date.'), takes: PICTURES, files: 'each',
    words: 'metadata exif gps location strip remove details privacy camera', say: ['remove the location', 'strip the details'] },
  { id: 'img-cutout', group: 'pictures', icon: 'cutout', name: tx('Remove Background'), about: tx('What\'s in front kept, the background made see-through.'), takes: PICTURES, files: 'each', needs: ['mac14'],
    words: 'remove background cut out cutout transparent subject lift', say: ['remove the background', 'cut it out'] },
  { id: 'img-faces', group: 'pictures', icon: 'face', name: tx('Blur Faces'), about: tx('Every face in the picture blurred past knowing.'), takes: PICTURES, files: 'each', needs: ['mac'],
    words: 'blur faces anonymize hide people privacy pixelate', say: ['blur the faces', 'blur faces'] },
  { id: 'img-watermark', group: 'pictures', icon: 'stamp', name: tx('Watermark'), about: tx('Your words across each picture.'), takes: PICTURES, files: 'each',
    words: 'watermark stamp text copyright draft mark', say: [],
    opts: [
      { id: 'text', type: 'text', label: tx('Words'), placeholder: tx('© Your name'), required: true },
      { id: 'where', type: 'choice', label: tx('Where'), choices: [['corner', tx('Bottom right')], ['center', tx('Across the middle')], ['tile', tx('All over')]], default: 'corner' },
      { id: 'strength', type: 'choice', label: tx('How strong'), choices: [['light', tx('Light')], ['medium', tx('Medium')], ['strong', tx('Strong')]], default: 'medium' },
    ] },

  // ---------- Text ----------
  { id: 'text-capture', group: 'text', icon: 'text-select', name: tx('Capture Text'), about: tx('Drag over any part of the screen to copy the text in it.'), files: 'none', needs: ['mac', 'here'],
    words: 'capture text screen copy ocr screenshot grab read screen', say: ['capture text', 'copy text from the screen'] },
  { id: 'text-extract', group: 'text', icon: 'scan-text', name: tx('Extract Text'), about: tx('The text out of pictures and scanned PDFs, as a text file.'), takes: [...PICTURES, ...PDF], files: 'each', needs: ['mac'],
    words: 'extract text ocr read words scan picture pdf to text', say: ['extract the text', 'get the text'] },
  { id: 'text-translate', group: 'text', icon: 'languages', name: tx('Translate'), about: tx('A copy in another language, laid out as it was: Word, PowerPoint, Markdown, text and subtitles.'), takes: TO_TRANSLATE, files: 'each', needs: ['model'],
    words: 'translate translation language spanish french german japanese chinese english subtitles', say: [],
    opts: [{ id: 'to', type: 'language', label: tx('Into'), required: true }] },
  { id: 'text-speak', group: 'text', icon: 'volume', name: tx('Read Aloud'), about: tx('A document read aloud, saved as audio.'), takes: TO_READ, files: 'each', needs: ['voice'],
    words: 'read aloud speak text to speech tts audio listen voice narrate', say: ['read it aloud', 'read this aloud'],
    opts: [{ id: 'voice', type: 'choice', label: tx('Voice'), choices: [], default: '' }] },

  // ---------- Audio & Video ----------
  // Bridge AI's own Transcribe, here too (Meetings' dialog opens for it).
  { id: 'transcribe', group: 'media', icon: 'wave', name: tx('Transcribe a Recording'), about: tx('A transcript of audio or video, with who said what.'), takes: MEDIA, files: 'each', link: 'transcribe',
    words: 'transcribe transcript audio video recording speech to text subtitles captions', say: ['transcribe', 'transcribe this', 'transcribe it'] },
]

// The jobs Chief of Staff does. prompt: what it's asked, in your words; {files} is the files or
// folder picked (as paths), and {{…}} a blank for you to fill in its message box. needs: what it has
// to have to start at once: files (or a folder), or text you give; without it, its message box has
// the job, its blanks to fill. Each was one of MacToolbox's tools (words: their names too).
export const ASKS = [
  // Text
  { id: 'words', group: 'text', icon: 'hash', name: tx('Count Words'), words: 'word counter count characters sentences paragraphs reading time', needs: 'files',
    prompt: tx('How many words, characters, sentences and paragraphs are in {files}, and how long does it take to read?'), blank: tx('How many words, characters, sentences and paragraphs are in this text, and how long does it take to read?\n\n{{paste the text}}') },
  { id: 'case', group: 'text', icon: 'case', name: tx('Change Case'), words: 'case converter uppercase lowercase title case camel snake kebab', needs: 'text',
    blank: tx('Change this text to {{Title Case, UPPERCASE, lowercase or camelCase}}:\n\n{{paste the text}}') },
  { id: 'links', group: 'text', icon: 'link', name: tx('Clean Links'), words: 'clean links tracking utm parameters remove url shorten', needs: 'text',
    blank: tx('Take the tracking parts (utm_ and the like) out of these links and give them back clean:\n\n{{paste the links}}') },
  { id: 'qr', group: 'text', icon: 'qr', name: tx('Make a QR Code'), words: 'qr code generator link barcode scan', needs: 'text',
    blank: tx('Make a QR code picture for {{a link or some text}}, saved in my Downloads folder.') },
  // Files
  { id: 'rename', group: 'files', icon: 'edit', name: tx('Rename Many Files'), words: 'batch rename bulk rename files numbering pattern', needs: 'files',
    prompt: tx('I want to rename the files in {files}: {{how to name them}}. Show me the new names, and the command that renames them.'), blank: tx('I want to rename the files in {{a folder}}: {{how to name them}}. Show me the new names, and the command that renames them.') },
  { id: 'duplicates', group: 'files', icon: 'copy', name: tx('Find Duplicates'), words: 'find duplicates duplicate files same copies dedupe space', needs: 'files',
    prompt: tx('Find the files in {files} that are duplicates of each other (the same contents), biggest first. Don\'t delete anything.'), blank: tx('Find the files in {{a folder}} that are duplicates of each other (the same contents), biggest first. Don\'t delete anything.') },
  { id: 'zip', group: 'files', icon: 'archive', name: tx('Zip & Unzip'), words: 'zip unzip compress archive extract tar', needs: 'files',
    prompt: tx('Zip {files} into one archive and put a copy beside them, or unzip any that are archives into a folder beside them.'), blank: tx('Zip {{the files or folder}} into one archive and put a copy beside them.') },
  { id: 'space', group: 'files', icon: 'drive', name: tx('What\'s Using Space'), words: 'storage explorer disk space usage big files large folders full', needs: null,
    prompt: tx('What\'s taking up the most space on this computer? The biggest folders in my home folder, and what\'s safe to clear out. Don\'t delete anything.'), within: tx('What\'s taking up the most space in {files}? The biggest folders and files, and what\'s safe to clear out. Don\'t delete anything.') },
  // This computer
  { id: 'battery', group: 'computer', icon: 'battery', name: tx('Battery Health'), words: 'battery health cycle count condition capacity', needs: null, laptop: true,
    prompt: tx('How healthy is this computer\'s battery? Its condition, how many charge cycles it\'s had and how much it holds compared with new.') },
  { id: 'disk-speed', group: 'computer', icon: 'gauge', name: tx('Disk Speed'), words: 'disk speed test read write ssd benchmark', needs: null,
    prompt: tx('Test how fast this computer\'s startup disk reads and writes, with a test file in your work folder that you delete afterwards.') },
  { id: 'net-speed', group: 'computer', icon: 'wifi', name: tx('Network Speed'), words: 'network speed test internet download upload latency wifi', needs: null,
    prompt: tx('Test this computer\'s internet connection: download and upload speed, and how quickly it answers.') },
  { id: 'eject', group: 'computer', icon: 'eject', name: tx('Eject All Disks'), words: 'eject all disks drives usb external unmount', needs: null,
    prompt: tx('List the external disks connected to this computer, and give me the command that ejects them all.') },
  { id: 'login-items', group: 'computer', icon: 'power', name: tx('Login & Background Items'), words: 'login items startup apps background launch agents daemons start up', needs: null,
    prompt: tx('List the apps and background items that start when I log in to this computer, with what each one is. Don\'t change anything.') },
  { id: 'wifi', group: 'computer', icon: 'wifi', name: tx('Wi-Fi Password & QR'), words: 'wifi wi-fi password qr code share network join', needs: null,
    prompt: tx('Make a QR code picture for joining the Wi-Fi network this computer is on, saved in my Downloads folder, without showing the password in our conversation.') },
  // Developer
  { id: 'json', group: 'dev', icon: 'braces', name: tx('Format JSON'), words: 'json formatter pretty print validate minify', needs: 'files',
    prompt: tx('Check that {files} is valid JSON, and save a neatly formatted copy beside it.'), blank: tx('Format this JSON neatly, and tell me if it isn\'t valid:\n\n{{paste the JSON}}') },
  { id: 'base64', group: 'dev', icon: 'binary', name: tx('Base64'), words: 'base64 encode decode', needs: 'text',
    blank: tx('Encode this as Base64, or decode it if it already is:\n\n{{paste the text}}') },
  { id: 'hash', group: 'dev', icon: 'fingerprint', name: tx('Hash a File'), words: 'hash generator sha256 sha1 md5 checksum verify', needs: 'files',
    prompt: tx('Give me the SHA-256 of {files}.'), blank: tx('Give me the SHA-256 of {{a file, or some text}}.') },
  { id: 'uuid', group: 'dev', icon: 'key', name: tx('New UUIDs'), words: 'uuid guid generator random id', needs: null,
    prompt: tx('Give me five new random UUIDs.') },
  { id: 'timestamp', group: 'dev', icon: 'clock', name: tx('Convert a Timestamp'), words: 'timestamp converter unix epoch date time iso', needs: 'text',
    blank: tx('Convert {{a timestamp or a date}} to a date and time in my time zone, and to a Unix timestamp.') },
  { id: 'diff', group: 'dev', icon: 'diff', name: tx('Compare Two Texts'), words: 'diff checker compare difference changes two files', needs: 'files', two: true,
    prompt: tx('Compare {files} and show me what\'s different.'), blank: tx('Show me what\'s different between these two:\n\n{{the first}}\n\n{{the second}}') },
  { id: 'regex', group: 'dev', icon: 'regex', name: tx('Test a Regex'), words: 'regex tester regular expression pattern match', needs: 'text',
    blank: tx('Test the regular expression {{the pattern}} against {{some text}}, and explain what it matches.') },
  { id: 'unicode', group: 'dev', icon: 'type', name: tx('Inspect Characters'), words: 'unicode inspector characters code points invisible hidden zero width', needs: 'text',
    blank: tx('Show me each character in this text, with its Unicode name and code point, and anything invisible in it:\n\n{{paste the text}}') },
  { id: 'lorem', group: 'dev', icon: 'pilcrow', name: tx('Placeholder Text'), words: 'lorem ipsum placeholder dummy filler text', needs: null,
    prompt: tx('Write three paragraphs of lorem ipsum placeholder text.') },
  { id: 'csv-json', group: 'dev', icon: 'table', name: tx('CSV ↔ JSON'), words: 'csv json convert table data', needs: 'files',
    prompt: tx('Convert {files} from CSV to JSON, or from JSON to CSV, saved beside it.'), blank: tx('Convert this CSV to JSON (or this JSON to CSV):\n\n{{paste it}}') },
]

// ---------- Matching files ----------
export const extOf = (name) => { const m = /\.([^./\\]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : '' }
// Whether a tool takes these files (their names): each of a kind it takes, as many as it takes.
export function fits(tool, names, { takes = tool.takes } = {}) {
  if (tool.files === 'none') return names.length === 0
  if (!names.length) return true
  if (!takes) return false
  if (tool.files === 'one' && names.length > 1) return false
  return names.every((n) => takes.includes(extOf(n)))
}
// What's said, as plain words: "Compress these!" → "compress these".
export const plainSaid = (s) => String(s || '').toLowerCase().replace(/[.!?,;:'"“”‘’]+/g, ' ').replace(/^\s*(please|can you|could you|now)\s+/, '').replace(/\s+(please|now)\s*$/, '').replace(/\s+/g, ' ').trim()
// The tool these words name, for these files: one whose name or one of its sayings it is, exactly,
// that takes them. null when none does, or the words could be more than a tool's name.
export function toolSaid(text, names, list = TOOLS) {
  const said = plainSaid(text)
  if (!said || said.length > 40) return null
  return list.find((x) => !x.link && (plainSaid(x.name) === said || (x.say || []).includes(said)) && fits(x, names, x)) || null
}
// An option's value as the form starts: its default, else none.
export const defaults = (tool) => Object.fromEntries((tool.opts || []).map((o) => [o.id, o.default ?? (o.type === 'check' ? false : '')]))
// Whether an option shows, for the values the form has (when: another's value it waits for).
export const shows = (o, v) => !o.when || Object.entries(o.when).every(([k, want]) => v[k] === want)
// A tool that runs at once, with no question: as it starts, its form needs nothing from you (a
// field it can do without, Rotate Pages' pages, is every page left empty; a password always asks).
const ASKS_FIRST = new Set(['password', 'language'])
export const atOnce = (tool) => { const v = defaults(tool); return !(tool.opts || []).some((o) => shows(o, v) && (ASKS_FIRST.has(o.type) || o.required || o.any)) }

// The ask's words for Chief of Staff: with the files or folder (paths, quoted), or with its blanks.
// ready: whether it can go at once (nothing left to fill in).
export function askText(ask, paths = []) {
  const quote = (p) => `"${p}"`
  const list = paths.length === 2 ? `${quote(paths[0])} and ${quote(paths[1])}` : paths.map(quote).join(', ')
  if (paths.length && ask.within) return { text: ask.within.replace('{files}', list), ready: true }
  if (paths.length && ask.prompt && ask.needs === 'files' && (!ask.two || paths.length === 2)) { const text = ask.prompt.replace('{files}', list); return { text, ready: !/\{\{/.test(text) } }
  if (!ask.needs && ask.prompt) return { text: ask.prompt, ready: true }
  return { text: ask.blank || ask.prompt, ready: false }
}

// Bridge AI's tools: everyday jobs on files that Bridge AI does itself, on the computer, in a second,
// with no model and no tokens. Each is a short description here and one function on the server
// (server/tools/), which says what this computer can run (GET /api/tools: a tool that can't run here
// isn't offered anywhere). One list for every way in: a right-click on files in Studio and an agent's
// Files, a file dropped on the window, ⌘K, the Tools page, Chief of Staff (`bridge tool`), Bridge AI's
// MCP server (one bridge_tool) and the phone. One options form serves them all (ToolDialog.jsx),
// drawn from opts below. A tool writes a new file and never over the one it was given.
//
// local: a tool that's a fixed rule on text (count words, format JSON, make a QR code…), worked out
// in the window as you type, with no model and nothing sent anywhere (src/textkit.js); one that
// takes a file too runs on the computer for it, as any tool does (server/tools/local.js).
//
// screen: a tool that reads this computer and shows what it found on a screen of its own (a dial, a
// bar, a reading: MachineTool.jsx), on the computer and on the phone for the computer you're looking
// at, which keeps the last few results (server/tools/machine.js): Network Speed, What's Using Space,
// Battery Health and Disk Speed.
//
// asks: the jobs Chief of Staff does with the computer's own commands, which need no tool of their
// own. They're listed beside the tools, so people find that Bridge AI does them: picked, a small form
// asks for what it needs (a folder, how to name the files), and its button sends Chief of Staff the
// finished words; one that needs nothing starts at once. Chief of Staff says what it will do and
// waits for your OK before it changes anything.
//
// One file the app and the server share (desktop/stage.js copies it into the app, as recommended.js).
// The English is marked for the translations (scripts/i18n.js finds tx('…') in src); it's translated
// with t() where it shows. Not i18n's own tx: that one needs Vite, and the server reads this file too.
const tx = (s) => s

// The groups, in the order the Tools page shows them. computer: named for the computer it's on.
export const GROUPS = [
  { id: 'pdf', label: tx('PDF'), icon: 'file', color: 'orange' },
  { id: 'pictures', label: tx('Pictures'), icon: 'image', color: 'pink' },
  { id: 'text', label: tx('Text'), icon: 'type', color: 'teal' },
  { id: 'media', label: tx('Audio & Video'), icon: 'wave', color: 'purple' },
  { id: 'files', label: tx('Files'), icon: 'folder', color: 'blue' },
  { id: 'computer', label: tx('This Computer'), icon: 'laptop', color: 'green' },
  { id: 'dev', label: tx('Developer'), icon: 'code', color: 'indigo' },
  { id: 'calc', label: tx('Calculate'), icon: 'calculator', color: 'green' },
  { id: 'security', label: tx('Security'), icon: 'shield', color: 'red' },
]
export const groupLabel = (g, platform = 'darwin') => (platform === 'win32' ? g.win : platform === 'linux' ? g.linux : null) || g.label
export const groupColor = (id) => GROUPS.find((g) => g.id === id)?.color || 'blue'

// What a tool takes, by the file's ending.
export const PDF = ['pdf']
export const PICTURES = ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'tif', 'tiff', 'gif', 'avif', 'bmp']
export const MARKDOWN = ['md', 'markdown']
export const HTML_FILES = ['html', 'htm']
export const OFFICE_TO_PDF = ['docx', 'xlsx', 'xlsm', 'csv', 'tsv', 'pptx', 'doc', 'xls', 'ppt', 'rtf', 'odt', 'ods', 'odp']
export const TO_TRANSLATE = ['docx', 'pptx', 'md', 'markdown', 'txt', 'srt', 'vtt']
export const TO_READ = ['docx', 'pptx', 'md', 'markdown', 'txt', 'pdf', 'rtf', 'html', 'htm']
export const MEDIA = ['mp3', 'm4a', 'aac', 'wav', 'aiff', 'aif', 'caf', 'flac', 'ogg', 'opus', 'mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi']
export const TO_COUNT = ['txt', 'text', 'md', 'markdown', 'docx', 'pdf', 'rtf', 'html', 'htm']
export const ARCHIVES = ['zip', 'tar', 'gz', 'tgz', 'bz2', 'tbz', 'xz', 'txz', '7z', 'rar']
// Any file at all (Hash a File).
export const ANY = ['*']
// Files of text, to compare (by their endings: what's in them is looked at too).
export const TEXTS = ['txt', 'text', 'md', 'markdown', 'json', 'jsonl', 'csv', 'tsv', 'xml', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env', 'properties', 'log', 'html', 'htm', 'css', 'scss', 'less', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'vue', 'svelte', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs', 'php', 'pl', 'lua', 'r', 'dart', 'scala', 'ex', 'exs', 'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'sql', 'graphql', 'proto', 'tex', 'rst', 'adoc', 'org', 'srt', 'vtt', 'diff', 'patch', 'gradle', 'lock']

const LEVELS = [['small', tx('Smallest file')], ['balanced', tx('Balanced')], ['quality', tx('Best quality')]]
const PAPER = [['a4', tx('A4')], ['letter', tx('Letter')]]

// Each tool. files: how it takes them: each (one or many, each on its own), one (one at a time), join
// (many made into one; min, the fewest; max, the most), none (it takes no file). opts: its form, in
// order; an opt with when shows only while another has that value; required: Run waits for it;
// buttons: a choice shown as buttons, not a list; slider: a number on a slider. A local tool's
// fields: what you type or paste for it to work on in the window (paste: a box of lines; text: one
// line, its example as placeholder); reads: it makes no file, only says what it found (so it runs as
// its form opens). person: only a person starts it (this computer's own window, or your phone:
// server/tools/index.js). needs: what it needs of the computer, which the server checks (mac: the
// Mac's Vision and PDFKit; mac14: macOS 14 or
// later; here: someone at the computer itself; model: a model you've set up; battery: a battery,
// Battery Health's). say: what saying it
// sounds like (⌘K and Chief of Staff's message box run it at once from these, with no model).
// words: what else people call it, for ⌘K. makes: what comes of it, in a word, for the form's button.
// touches: what it does to files besides making new ones (moves or trashes them, or writes outside
// the folder it's given), in a few words: AI apps and Terminal (bridge_tool, `bridge-ai tool`) may
// run it only once you turn it on for them (appsMay).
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
    opts: [{ id: 'level', type: 'choice', label: tx('Aim for'), choices: LEVELS, default: 'balanced' }] },
  { id: 'pdf-searchable', group: 'pdf', icon: 'scan-text', name: tx('Make Searchable'), about: tx('Scanned pages get text under them, to search, select and copy.'), takes: PDF, files: 'each', needs: ['mac'],
    words: 'ocr searchable scan text recognize recognise select copy', say: ['make searchable', 'make it searchable', 'make these searchable', 'ocr', 'ocr this'] },
  { id: 'pdf-protect', group: 'pdf', color: 'red', icon: 'lock', name: tx('Add Password'), about: tx('A copy that asks for a password before it opens.'), takes: PDF, files: 'each',
    words: 'password protect encrypt lock secure', say: ['add a password', 'password protect', 'lock it'],
    opts: [
      { id: 'password', type: 'password', label: tx('Password'), required: true, min: 4 },
      { id: 'again', type: 'password', label: tx('Password again'), required: true, same: 'password' },
    ] },
  { id: 'pdf-unlock', group: 'pdf', color: 'green', icon: 'unlock', name: tx('Remove Password'), about: tx('A copy without its password, once you give it.'), takes: PDF, files: 'each',
    words: 'unlock decrypt remove password open locked', say: ['remove the password', 'unlock it'],
    opts: [{ id: 'password', type: 'password', label: tx('Its password'), help: tx('Leave it empty for a PDF that opens without one but can\'t be printed or copied.') }] },
  { id: 'pdf-redact', group: 'pdf', color: 'red', icon: 'redact', name: tx('Black Out Text'), about: tx('Names, numbers or words blacked out for good: the text under the black is gone.'), takes: PDF, files: 'each', needs: ['mac'],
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
  { id: 'pdf-delete', group: 'pdf', color: 'red', icon: 'trash', name: tx('Delete Pages'), about: tx('A copy without the pages you pick.'), takes: PDF, files: 'one',
    words: 'delete remove pages drop pages', say: [],
    opts: [{ id: 'pages', type: 'pages', label: tx('Pages to leave out'), placeholder: tx('1, 7-8'), required: true }] },
  { id: 'images-to-pdf', group: 'pdf', icon: 'image-pdf', name: tx('Pictures to PDF'), about: tx('Pictures made into one PDF, a page each, in the order you pick.'), takes: PICTURES, files: 'join', min: 1,
    words: 'images pictures photos scans jpg png heic to pdf make a pdf', say: ['make a pdf', 'make these a pdf', 'make these one pdf'],
    opts: [{ id: 'size', type: 'choice', label: tx('Pages'), choices: [['fit', tx('The size of each picture')], ['a4', tx('A4')], ['letter', tx('Letter')]], default: 'fit' }] },
  { id: 'pdf-forms', group: 'pdf', icon: 'edit', name: tx('Fill and Detect Fields'), about: tx('A PDF form filled in, its fields found first on a flat or scanned one.'), takes: PDF, files: 'one', askFirst: true,
    words: 'fill flatten forms acroform detect fields checkbox interactive fillable pdf-fill', say: ['detect fields', 'fill form', 'fill this form'],
    opts: [
      { id: 'action', type: 'choice', label: tx('What to do'), choices: [['fill', tx('Fill in fields')], ['detect', tx('Detect fillable fields')], ['list', tx('List existing fields')]], default: 'fill' },
      { id: 'detectFields', type: 'check', label: tx('Detect fields on flat pages'), default: true, when: { action: 'fill' } },
      { id: 'values', type: 'lines', label: tx('Field values'), placeholder: tx('name = Ada Lovelace\ndate = 2026-12-07\nagree = true'), help: tx('One per line as field = value (leave empty to detect or list fields).'), when: { action: 'fill' } },
      { id: 'flatten', type: 'check', label: tx('Flatten (lock values onto the page)'), default: false, when: { action: 'fill' } },
    ] },
  { id: 'pdf-to-images', group: 'pdf', icon: 'image', name: tx('PDF to Pictures'), about: tx('Each PDF page saved as a crisp PNG or JPEG picture.'), takes: PDF, files: 'each',
    words: 'pdf to images pictures png jpeg jpg render export pages rasterize', say: ['pdf to pictures', 'pdf to images', 'make pictures'],
    opts: [
      { id: 'format', type: 'choice', label: tx('Format'), choices: [['png', tx('PNG')], ['jpeg', tx('JPEG')]], default: 'png' },
      { id: 'dpi', type: 'choice', label: tx('Resolution'), choices: [['72', tx('72 DPI (screen)')], ['150', tx('150 DPI (standard)')], ['300', tx('300 DPI (print)')]], default: '150' },
      { id: 'quality', type: 'number', label: tx('JPEG quality'), default: 88, min: 10, max: 100, when: { format: 'jpeg' } },
      { id: 'pages', type: 'pages', label: tx('Pages'), placeholder: tx('Every page') },
    ] },
  { id: 'pdf-crop', group: 'pdf', icon: 'crop', name: tx('Crop PDF'), about: tx('Trim blank whitespace or custom margins off every page or the ones you pick.'), takes: PDF, files: 'each',
    words: 'crop trim margins whitespace border cut pdf pages', say: ['crop this pdf', 'trim margins'],
    opts: [
      { id: 'mode', type: 'choice', label: tx('Crop'), choices: [['auto', tx('Auto-trim whitespace')], ['custom', tx('Custom margins')]], default: 'auto' },
      { id: 'padding', type: 'number', label: tx('Keep padding (pt)'), default: 12, min: 0, max: 144, when: { mode: 'auto' } },
      { id: 'unit', type: 'choice', label: tx('Unit'), choices: [['pt', tx('Points (pt)')], ['mm', tx('Millimetres (mm)')], ['in', tx('Inches (in)')]], default: 'pt', when: { mode: 'custom' } },
      { id: 'top', type: 'number', label: tx('Top margin'), default: 0, min: 0, max: 1000, when: { mode: 'custom' } },
      { id: 'right', type: 'number', label: tx('Right margin'), default: 0, min: 0, max: 1000, when: { mode: 'custom' } },
      { id: 'bottom', type: 'number', label: tx('Bottom margin'), default: 0, min: 0, max: 1000, when: { mode: 'custom' } },
      { id: 'left', type: 'number', label: tx('Left margin'), default: 0, min: 0, max: 1000, when: { mode: 'custom' } },
      { id: 'pages', type: 'pages', label: tx('Pages'), placeholder: tx('Every page') },
    ] },
  { id: 'pdf-page-numbers', group: 'pdf', icon: 'hash', name: tx('Page Numbers'), about: tx('Add page numbers at the top or bottom of each page.'), takes: PDF, files: 'each',
    words: 'page numbers numbering stamp footer header paginate pdf', say: ['add page numbers', 'number pages'],
    opts: [
      { id: 'position', type: 'choice', label: tx('Position'), choices: [['bottom-center', tx('Bottom center')], ['bottom-right', tx('Bottom right')], ['bottom-left', tx('Bottom left')], ['top-center', tx('Top center')], ['top-right', tx('Top right')], ['top-left', tx('Top left')]], default: 'bottom-center' },
      { id: 'format', type: 'choice', label: tx('Format'), choices: [['number', tx('1, 2, 3')], ['of', tx('1 of N')], ['page-of', tx('Page 1 of N')]], default: 'number' },
      { id: 'start', type: 'number', label: tx('Start at'), default: 1, min: 0, max: 99999 },
      { id: 'skipFirst', type: 'check', label: tx('Skip first page'), default: false },
      { id: 'fontSize', type: 'number', label: tx('Font size (pt)'), default: 10, min: 6, max: 36 },
      { id: 'margin', type: 'number', label: tx('Margin from edge (pt)'), default: 28, min: 8, max: 144 },
      { id: 'pages', type: 'pages', label: tx('Pages'), placeholder: tx('Every page') },
    ] },
  { id: 'md-to-pdf', group: 'pdf', icon: 'doc', name: tx('Markdown to PDF'), about: tx('A Markdown file as a PDF, with no pictures from the web unless you allow them.'), takes: MARKDOWN, files: 'each', optionalFiles: true,
    words: 'markdown md to pdf export print document private offline', say: ['markdown to pdf', 'make a pdf'],
    opts: [
      { id: 'markdown', type: 'paste', orFiles: true, rows: 5, label: tx('Or paste Markdown'), placeholder: tx('# Title\n\nWrite or paste Markdown here…') },
      { id: 'pageSize', type: 'choice', label: tx('Page size'), choices: PAPER, default: 'a4' },
      { id: 'allowRemoteImages', type: 'check', label: tx('Allow remote images'), default: false },
    ] },
  { id: 'web-to-pdf', group: 'pdf', icon: 'globe', name: tx('Web Page to PDF'), about: tx('Save a local HTML file or a web address as a clean PDF.'), takes: HTML_FILES, files: 'each', optionalFiles: true,
    words: 'web page html url website to pdf print save', say: ['web page to pdf', 'html to pdf'],
    opts: [
      { id: 'url', type: 'text', orFiles: true, label: tx('Or web address'), placeholder: tx('https://example.com/article') },
      { id: 'pageSize', type: 'choice', label: tx('Page size'), choices: PAPER, default: 'a4' },
      { id: 'allowRemoteAssets', type: 'check', label: tx('Allow remote images & assets'), default: false },
    ] },
  { id: 'office-to-pdf', group: 'pdf', icon: 'file', name: tx('Office to PDF'), about: tx('Word, Excel, CSV and PowerPoint files saved as PDF on this computer.'), takes: OFFICE_TO_PDF, files: 'each',
    words: 'office word docx excel xlsx spreadsheet csv powerpoint pptx rtf to pdf convert', say: ['office to pdf', 'convert to pdf'],
    opts: [{ id: 'pageSize', type: 'choice', label: tx('Page size'), choices: PAPER, default: 'a4' }] },
  { id: 'pdf-translate', group: 'pdf', color: 'indigo', icon: 'languages', name: tx('Translate PDF'), about: tx('A PDF translated into another language, keeping its layout, pictures and tables.'), takes: PDF, files: 'each', needs: ['model'],
    words: 'translate pdf translation language spanish french german japanese chinese english layout', say: [],
    opts: [{ id: 'to', type: 'language', label: tx('Language'), required: true }] },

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
  { id: 'img-strip', group: 'pictures', icon: 'pin-off', name: tx('Remove Location and Details'), about: tx('Copies without where they were taken, the camera or the date.'), takes: PICTURES, files: 'each',
    words: 'metadata exif gps location strip remove details privacy camera', say: ['remove the location', 'strip the details'] },
  { id: 'img-cutout', group: 'pictures', color: 'purple', icon: 'cutout', name: tx('Remove Background'), about: tx('What\'s in front kept, the background made see-through.'), takes: PICTURES, files: 'each', needs: ['mac14'],
    words: 'remove background cut out cutout transparent subject lift', say: ['remove the background', 'cut it out'] },
  { id: 'img-faces', group: 'pictures', color: 'purple', icon: 'face', name: tx('Blur Faces'), about: tx('Every face in the picture blurred past knowing.'), takes: PICTURES, files: 'each', needs: ['mac'],
    words: 'blur faces anonymize hide people privacy pixelate', say: ['blur the faces', 'blur faces'] },
  { id: 'img-watermark', group: 'pictures', icon: 'stamp', name: tx('Watermark'), about: tx('Your words across each picture.'), takes: PICTURES, files: 'each',
    words: 'watermark stamp text copyright draft mark', say: [],
    opts: [
      { id: 'text', type: 'text', label: tx('Words'), placeholder: tx('© Your name'), required: true },
      { id: 'where', type: 'choice', label: tx('Where'), choices: [['corner', tx('Bottom right')], ['center', tx('Across the middle')], ['tile', tx('All over')]], default: 'corner' },
      { id: 'strength', type: 'choice', label: tx('How strong'), choices: [['light', tx('Mild')], ['medium', tx('Medium')], ['strong', tx('Strong')]], default: 'medium' },
    ] },
  { id: 'img-rotate', group: 'pictures', icon: 'rotate', name: tx('Rotate and Flip'), about: tx('Pictures turned to any angle, or flipped horizontally or vertically.'), takes: PICTURES, files: 'each',
    words: 'rotate flip mirror flop turn sideways upside down angle horizontal vertical', say: ['rotate', 'rotate it', 'flip it'],
    opts: [
      { id: 'angle', type: 'choice', label: tx('Turn'), choices: [['0', tx('No turn')], ['90', tx('90° right')], ['180', tx('180° (upside down)')], ['270', tx('90° left')], ['custom', tx('Custom angle')]], default: '90' },
      { id: 'customAngle', type: 'number', label: tx('Angle (degrees)'), default: 45, min: -360, max: 360, when: { angle: 'custom' } },
      { id: 'flip', type: 'choice', label: tx('Flip'), choices: [['none', tx('No flip')], ['horizontal', tx('Horizontal (left to right)')], ['vertical', tx('Vertical (top to bottom)')], ['both', tx('Both')]], default: 'none' },
    ] },
  { id: 'img-crop', group: 'pictures', icon: 'crop', name: tx('Crop Pictures'), about: tx('Pictures cut to a shape, square, wide or tall, or to an area you set.'), takes: PICTURES, files: 'each', askFirst: true,
    words: 'crop trim cut aspect ratio square 1:1 16:9 4:3 4:5 9:16 rectangle', say: ['crop', 'crop it'],
    opts: [
      { id: 'preset', type: 'choice', label: tx('Shape'), choices: [['1:1', tx('Square (1:1)')], ['16:9', tx('Widescreen (16:9)')], ['4:3', tx('Standard (4:3)')], ['4:5', tx('Portrait (4:5)')], ['9:16', tx('Vertical (9:16)')], ['custom', tx('Custom area')]], default: '1:1' },
      { id: 'gravity', type: 'choice', label: tx('Focus on'), choices: [['center', tx('Center')], ['top', tx('Top')], ['bottom', tx('Bottom')], ['left', tx('Left')], ['right', tx('Right')], ['attention', tx('Smart focus')]], default: 'center', when: { preset: ['1:1', '16:9', '4:3', '4:5', '9:16'] } },
      { id: 'unit', type: 'choice', label: tx('Unit'), choices: [['percent', tx('Percent (0–100)')], ['px', tx('Pixels')]], default: 'percent', when: { preset: 'custom' } },
      { id: 'left', type: 'number', label: tx('Left'), default: 10, min: 0, max: 50000, when: { preset: 'custom' } },
      { id: 'top', type: 'number', label: tx('Top'), default: 10, min: 0, max: 50000, when: { preset: 'custom' } },
      { id: 'width', type: 'number', label: tx('Width'), default: 80, min: 1, max: 50000, when: { preset: 'custom' } },
      { id: 'height', type: 'number', label: tx('Height'), default: 80, min: 1, max: 50000, when: { preset: 'custom' } },
    ] },
  { id: 'img-redact', group: 'pictures', color: 'red', icon: 'redact', name: tx('Black Out Part'), about: tx('Parts of a picture covered in black for good, or pixelated or blurred.'), takes: PICTURES, files: 'each',
    words: 'redact black out censor hide blur pixelate sensitive privacy screenshot part', say: ['black out', 'redact'],
    opts: [
      { id: 'regions', type: 'lines', label: tx('Areas to black out'), placeholder: tx('x, y, width, height — one box per line\n0.1, 0.2, 0.5, 0.15'), help: tx('Pixels (100, 200, 300, 80) or fractions 0–1 (0.1, 0.2, 0.5, 0.15).'), required: true },
      { id: 'style', type: 'choice', label: tx('Cover with'), choices: [['black', tx('Black')], ['pixelate', tx('Pixelate')], ['blur', tx('Blur')]], default: 'black', warn: { on: ['pixelate', 'blur'], text: tx('Pixelate and Blur can sometimes be undone on text. Use Black for anything private.') } },
      { id: 'units', type: 'choice', label: tx('Measured in'), choices: [['auto', tx('Pixels or fractions, as typed')], ['px', tx('Pixels')], ['normalized', tx('Fractions (0–1)')]], default: 'auto' },
      { id: 'stripMetadata', type: 'check', label: tx('Remove location and details too'), default: true },
    ] },
  // A screen of its own, worked in the window (ScreenshotStudio.jsx): a capture of the screen (in the
  // Mac app) or any picture, marked up and framed. Never a job for the computer, nor an agent's.
  { id: 'screenshot', group: 'pictures', icon: 'camera', name: tx('Screenshot Studio'), about: tx('Capture an area, a window or a whole scrolling page, then add arrows, steps and blur, and frame it for a post or a slide.'), takes: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif'], files: 'one', link: 'screenshot',
    words: 'screenshot screen shot capture scrolling capture full page window area annotate markup mark up arrow callout numbered steps highlight blur redact hide beautify frame backdrop padding rounded corners shadow social post slide 16:9 4:5' },

  // ---------- Text ----------
  { id: 'text-capture', group: 'text', icon: 'text-select', name: tx('Capture Text'), about: tx('Drag over any part of the screen to copy the text in it.'), files: 'none', needs: ['mac', 'here'],
    words: 'capture text screen copy ocr screenshot grab read screen', say: ['capture text', 'copy text from the screen'] },
  { id: 'text-extract', group: 'text', icon: 'scan-text', name: tx('Extract Text'), about: tx('The text out of pictures and scanned PDFs, as a text file.'), takes: [...PICTURES, ...PDF], files: 'each', needs: ['mac'],
    words: 'extract text ocr read words scan picture pdf to text', say: ['extract the text', 'get the text'] },
  { id: 'text-translate', group: 'text', color: 'indigo', icon: 'languages', name: tx('Translate'), about: tx('A copy in another language, laid out as it was: Word, PowerPoint, Markdown, text and subtitles.'), takes: TO_TRANSLATE, files: 'each', needs: ['model'],
    words: 'translate translation language spanish french german japanese chinese english subtitles', say: [],
    opts: [{ id: 'to', type: 'language', label: tx('Language'), required: true }] },
  { id: 'text-speak', group: 'text', color: 'purple', icon: 'volume', name: tx('Read Aloud'), about: tx('A document read aloud, saved as audio.'), takes: TO_READ, files: 'each', needs: ['voice'],
    words: 'read aloud speak text to speech tts audio listen voice narrate', say: ['read it aloud', 'read this aloud'],
    opts: [{ id: 'voice', type: 'choice', label: tx('Voice'), choices: [], default: '' }] },
  // Worked out in the window (src/textkit.js); a file's on the computer (server/tools/local.js).
  { id: 'words', group: 'text', icon: 'hash', name: tx('Count Words'), about: tx('Words, characters, sentences and paragraphs, and how long it takes to read.'), local: true, reads: true, takes: TO_COUNT, files: 'each',
    words: 'word counter count characters sentences paragraphs reading time', say: ['count the words', 'count words', 'word count'],
    fields: [{ id: 'text', type: 'paste', label: tx('Text'), placeholder: tx('Paste or type the text, or choose a file') }] },
  { id: 'case', group: 'text', icon: 'case', name: tx('Change Case'), about: tx('Text in Title Case, UPPERCASE, lowercase, camelCase and more.'), local: true, files: 'none',
    words: 'case converter uppercase lowercase title case sentence case camel snake kebab pascal',
    fields: [{ id: 'text', type: 'paste', label: tx('Text'), placeholder: tx('Paste or type the text') }],
    opts: [{ id: 'to', type: 'choice', buttons: true, label: tx('Change to'), choices: [['title', tx('Title Case')], ['sentence', tx('Sentence case')], ['upper', tx('UPPERCASE')], ['lower', tx('lowercase')], ['camel', tx('camelCase')], ['pascal', tx('PascalCase')], ['snake', tx('snake_case')], ['kebab', tx('kebab-case')], ['constant', tx('CONSTANT_CASE')]], default: 'title' }] },
  { id: 'links', group: 'text', icon: 'link', name: tx('Clean Links'), about: tx('Links without the parts that only track where you came from.'), local: true, files: 'none',
    words: 'clean links tracking utm parameters remove url shorten fbclid',
    fields: [{ id: 'text', type: 'paste', label: tx('Links, or text with links in it'), placeholder: tx('https://example.com/page?utm_source=newsletter') }] },
  { id: 'qr', group: 'text', color: 'indigo', icon: 'qr', name: tx('Make a QR Code'), about: tx('A QR code for a link or some text, to show or save as a picture.'), local: true, files: 'none',
    words: 'qr code generator link barcode scan',
    fields: [{ id: 'text', type: 'paste', rows: 2, label: tx('Link or text'), placeholder: tx('https://example.com') }] },
  { id: 'qr-vault', group: 'text', color: 'indigo', icon: 'scan', name: tx('Scan and Save QR'), about: tx('Scan QR codes with your camera or from a photo, make Wi-Fi or link codes, and keep them offline on this device.'), local: true, files: 'none',
    words: 'qr scan scanner save vault wallet wifi barcode camera photo pass ticket card offline' },

  // ---------- Audio & Video ----------
  // Bridge AI's own Transcribe, here too (Meetings' dialog opens for it).
  { id: 'transcribe', group: 'media', icon: 'wave', name: tx('Transcribe a Recording'), about: tx('A transcript of audio or video, with who said what.'), takes: MEDIA, files: 'each', link: 'transcribe',
    words: 'transcribe transcript audio video recording speech to text subtitles captions', say: ['transcribe', 'transcribe this', 'transcribe it'] },

  // ---------- This computer ----------
  // Screens of their own (MachineTool.jsx; server/tools/machine.js), each once Jobs for Chief of Staff.
  { id: 'net-speed', group: 'computer', color: 'green', icon: 'wifi', name: tx('Network Speed'), about: tx('Download, upload and how quickly the connection answers, on a dial.'), files: 'none', screen: true,
    words: 'network speed test internet download upload latency responsiveness rpm wifi speedtest' },
  { id: 'space', group: 'computer', color: 'blue', icon: 'drive', name: tx('What\'s Using Space'), about: tx('What can go and how much comes back, the disk as one bar by kind, and its biggest folders.'), files: 'none', screen: true,
    words: 'storage explorer disk space usage big files large folders full free up clean up recommendations caches uninstall old apps',
    opts: [{ id: 'folder', type: 'folder', label: tx('Folder'), default: '' }] },
  // What's Using Space's Recommendations: a part of its screen (within), not a tool of its own.
  // downloads: Look in Downloads, pressed at the computer (macOS asks then). touches: it answers with
  // every path and app it found (Chief of Staff gets counts only), so AI apps and Terminal don't run it
  // unless you turn it on.
  { id: 'space-recs', group: 'computer', within: 'space', color: 'blue', icon: 'drive', name: tx('Recommendations'), about: tx('What can go from this computer, how much comes back, and whether it comes back by itself.'), files: 'none', screen: true,
    touches: tx('lists your apps and files'),
    words: 'storage recommendations clean up free space caches build files old apps uninstall',
    opts: [{ id: 'downloads', type: 'check', label: tx('Look in Downloads'), default: false }] },
  { id: 'battery', group: 'computer', color: 'green', icon: 'battery', name: tx('Battery Health'), about: tx('How much the battery holds compared with new, its condition and charge cycles.'), files: 'none', screen: true, needs: ['battery'],
    words: 'battery health cycle count condition capacity' },
  { id: 'disk-speed', group: 'computer', color: 'teal', icon: 'gauge', name: tx('Disk Speed'), about: tx('How fast a disk writes and reads, with a test file that\'s deleted after.'), files: 'none', screen: true,
    words: 'disk speed test read write ssd benchmark',
    opts: [
      { id: 'folder', type: 'folder', label: tx('Folder'), default: '' },
      { id: 'size', type: 'choice', label: tx('Test file'), choices: [['512', tx('512 MB')], ['1024', tx('1 GB')], ['2048', tx('2 GB')]], default: '1024' },
    ] },

  // ---------- Developer ----------
  // Worked out in the window (src/textkit.js); a file's on the computer (server/tools/local.js).
  { id: 'json', group: 'dev', icon: 'braces', name: tx('Format JSON'), about: tx('JSON checked, and laid out neatly or on one line. Where it isn\'t valid, it says where.'), local: true, takes: ['json'], files: 'each',
    words: 'json formatter pretty print validate minify beautify', say: ['format it', 'format this', 'format the json'],
    fields: [{ id: 'text', type: 'paste', label: tx('JSON'), placeholder: tx('Paste the JSON, or choose a file') }],
    opts: [
      { id: 'indent', type: 'choice', buttons: true, label: tx('Lay it out'), choices: [['2', tx('2 spaces')], ['4', tx('4 spaces')], ['tab', tx('Tabs')], ['0', tx('On one line')]], default: '2' },
      { id: 'sort', type: 'check', label: tx('Names in order, A to Z'), default: false },
    ] },
  { id: 'base64', group: 'dev', icon: 'binary', name: tx('Base64'), about: tx('Text as Base64, or Base64 back as text (or as the file it was).'), local: true, files: 'none',
    words: 'base64 encode decode',
    fields: [{ id: 'text', type: 'paste', label: tx('Text or Base64'), placeholder: tx('Paste or type it') }],
    opts: [
      { id: 'way', type: 'choice', buttons: true, label: tx('Turn it into'), choices: [['encode', tx('Base64')], ['decode', tx('Text again')]], default: 'encode' },
      { id: 'url', type: 'check', label: tx('For a web address (- and _, no =)'), default: false, when: { way: 'encode' } },
    ] },
  { id: 'hash', group: 'dev', icon: 'fingerprint', name: tx('Hash a File'), about: tx('A file\'s SHA-256, SHA-1 and MD5, to check it against the one you were given.'), local: true, reads: true, takes: ANY, files: 'each',
    words: 'hash generator sha256 sha-256 sha1 md5 checksum verify', say: ['hash it', 'checksum'],
    fields: [{ id: 'text', type: 'paste', rows: 3, label: tx('Text'), placeholder: tx('Choose a file, or paste some text') }] },
  { id: 'uuid', group: 'dev', icon: 'key', name: tx('New UUIDs'), about: tx('Random IDs, as many as you need.'), local: true, files: 'none',
    words: 'uuid guid generator random id',
    opts: [
      { id: 'n', type: 'number', label: tx('How many'), default: 5, min: 1, max: 1000 },
      { id: 'version', type: 'choice', buttons: true, label: tx('Kind'), choices: [['4', tx('Random (v4)')], ['7', tx('In time order (v7)')]], default: '4' },
      { id: 'upper', type: 'check', label: tx('In capitals'), default: false },
    ] },
  { id: 'timestamp', group: 'dev', icon: 'clock', name: tx('Convert a Timestamp'), about: tx('A Unix timestamp as a date and time, or a date as a timestamp.'), local: true, files: 'none',
    words: 'timestamp converter unix epoch date time iso utc',
    fields: [{ id: 'when', type: 'text', label: tx('Timestamp or date'), placeholder: tx('1796203800, or 2026-12-02 09:30 (empty: now)') }] },
  { id: 'diff', group: 'dev', icon: 'diff', name: tx('Compare Two Texts'), about: tx('What\'s different between two texts or two files, line by line.'), local: true, reads: true, takes: TEXTS, files: 'join', min: 2, max: 2,
    words: 'diff checker compare difference changes two files', say: ['compare them', 'compare these', 'diff them'],
    fields: [{ id: 'a', type: 'paste', label: tx('First'), placeholder: tx('Paste the first text') }, { id: 'b', type: 'paste', label: tx('Second'), placeholder: tx('Paste the second text') }],
    opts: [
      { id: 'space', type: 'check', label: tx('Ignore spaces'), default: false },
      { id: 'letters', type: 'check', label: tx('Ignore capitals'), default: false },
    ] },
  { id: 'regex', group: 'dev', icon: 'regex', name: tx('Test a Regex'), about: tx('A regular expression\'s matches in some text, highlighted.'), local: true, files: 'none',
    words: 'regex tester regular expression pattern match',
    fields: [
      { id: 'pattern', type: 'text', mono: true, label: tx('Pattern'), placeholder: tx('\\d{3}-\\d{4}') },
      { id: 'flags', type: 'text', mono: true, label: tx('Flags'), placeholder: 'gi', default: 'g' },
      { id: 'text', type: 'paste', label: tx('Text to test'), placeholder: tx('Paste some text to try it on') },
    ] },
  { id: 'unicode', group: 'dev', icon: 'type', name: tx('Inspect Characters'), about: tx('Each character\'s code point, and anything invisible or look-alike in the text.'), local: true, files: 'none',
    words: 'unicode inspector characters code points invisible hidden zero width homoglyph',
    fields: [{ id: 'text', type: 'paste', label: tx('Text'), placeholder: tx('Paste the text to look at') }] },
  { id: 'lorem', group: 'dev', icon: 'pilcrow', name: tx('Placeholder Text'), about: tx('Lorem ipsum, as many paragraphs as you need.'), local: true, files: 'none',
    words: 'lorem ipsum placeholder dummy filler text',
    opts: [
      { id: 'n', type: 'number', label: tx('Paragraphs'), default: 3, min: 1, max: 50 },
      { id: 'classic', type: 'check', label: tx('Start with “Lorem ipsum dolor sit amet”'), default: true },
    ] },
  { id: 'csv-json', group: 'dev', icon: 'table', name: tx('CSV ↔ JSON'), about: tx('A table as JSON, or JSON as a table.'), local: true, takes: ['csv', 'tsv', 'json'], files: 'each',
    words: 'csv json convert table data spreadsheet tsv', say: ['convert to json', 'convert to csv'],
    fields: [{ id: 'text', type: 'paste', label: tx('CSV or JSON'), placeholder: tx('Paste a table (CSV) or JSON, or choose a file') }],
    opts: [
      { id: 'header', type: 'check', label: tx('The first row names the columns'), default: true },
    ] },

  // ---------- Calculate ----------
  // One box for sums, units, dates and time zones, percentages, loans, grades and business sums, and
  // a small form for each of its calculators (shared/calc, drawn by Calculate.jsx): worked out in the
  // window as you type, on the computer and the phone alike, with no model and nothing sent (but
  // currency rates, fetched only when asked). Never a job for the computer: it takes no file.
  { id: 'calc', group: 'calc', icon: 'calculator', name: tx('Calculate and Convert'), about: tx('Sums, units, dates and time zones, percentages, loans, grades and business sums, worked out as you type.'), local: true, files: 'none',
    words: 'calculator calculate convert converter units unit conversion percent percentage maths math sum loan emi mortgage interest compound savings date days until age time zone hours gpa grade bmi tip discount margin markup gst vat mrr churn runway',
    fields: [{ id: 'text', type: 'text', label: tx('Sum or conversion'), placeholder: tx('15% of 2400, 3 ft in cm, 9am PT in London') }] },
  // ---------- Security ----------
  // Post-Quantum Check: a screen of its own (SecurityCheck.jsx; server/tools/security.js), run on
  // the computer, from it or from your phone, and only when a person starts it (person): it reaches
  // other computers, so never for an AI app, Terminal, Chief of Staff or another of your computers.
  // Its second tab, This Computer (SecurityLocal.jsx; server/tools/pqlocal.js), checks the computer
  // itself, and its fixes are made only in the computer's own window.
  { id: 'pq-check', group: 'security', icon: 'shield', name: tx('Post-Quantum Check'), about: tx('Whether a website and its sign-in, API, payment, mail and SSH servers take quantum-safe key exchange, and where this computer still doesn\'t.'), files: 'none', screen: true, person: true,
    words: 'post-quantum post quantum pq quantum safe harvest now decrypt later tls ssl https certificate ssh starttls mail mx ml-kem mlkem kyber x25519mlkem768 website security check scan this computer ssh config kexalgorithms curl git safari browser quantum guard',
    opts: [{ id: 'host', type: 'text', label: tx('Website, or a mail or SSH server'), placeholder: 'example.com', default: '' }] },
  // Password Generator: worked out in the window, on the computer and on the phone alike
  // (src/textkit.js password), and never a job for Chief of Staff or an agent: a password made for
  // you never reaches a model.
  { id: 'password', group: 'security', icon: 'password', name: tx('Password Generator'), about: tx('A strong password or passphrase, made on this device and kept nowhere.'), local: true, files: 'none',
    words: 'password generator passphrase random strong secure diceware passcode',
    opts: [
      { id: 'mode', type: 'choice', buttons: true, label: tx('Make'), choices: [['chars', tx('Random characters')], ['words', tx('Random words')]], default: 'chars' },
      { id: 'length', type: 'number', slider: true, label: tx('Length'), default: 18, min: 8, max: 64, when: { mode: 'chars' } },
      { id: 'numbers', type: 'check', label: tx('Numbers'), default: true, when: { mode: 'chars' } },
      { id: 'symbols', type: 'check', label: tx('Symbols'), default: true, when: { mode: 'chars' } },
      { id: 'plain', type: 'check', label: tx('No look-alikes (0 O 1 l)'), default: false, when: { mode: 'chars' } },
      { id: 'words', type: 'number', slider: true, label: tx('Words'), default: 6, min: 3, max: 12, when: { mode: 'words' } },
      { id: 'separator', type: 'choice', buttons: true, label: tx('Between them'), choices: [['-', tx('Dashes')], ['space', tx('Blank spaces')], ['.', tx('Dots')]], default: '-', when: { mode: 'words' } },
    ] },
]

// The jobs Chief of Staff does. about: what it will do, said on its form and its icon. fields: what
// its form asks, in order (folder: a folder on the computer, chosen or typed; paths: files or a
// folder, as picked; text: one line, its example as placeholder; paste: lines; choice: buttons);
// required: its button waits for it. prompt: what Chief of Staff is asked, in your words, each
// {field} as you gave it (a path in quotes); within: the words instead when the optional field is
// given. None: it starts at once. Each was one of MacToolbox's tools (words: their names too).
export const ASKS = [
  // Files
  { id: 'rename', group: 'files', icon: 'edit', name: tx('Rename Many Files'), words: 'batch rename bulk rename files numbering pattern',
    about: tx('Chief of Staff shows each file\'s new name, and renames them once you say OK. It keeps a list of the old names, so they can be put back.'),
    fields: [
      { id: 'folder', type: 'folder', label: tx('Folder'), required: true },
      { id: 'how', type: 'text', label: tx('How to name them'), placeholder: tx('Trip 001, Trip 002… in the order they were taken'), required: true },
    ],
    prompt: tx('Rename the files in {folder}: {how}. First show me each file\'s name now and its new name, and wait for my OK. Once I say OK, rename them (never over a file that\'s there already), and keep a list of the old and new names in your work folder, so you can put them back if I ask.') },
  { id: 'duplicates', group: 'files', icon: 'copy', name: tx('Find Duplicates'), words: 'find duplicates duplicate files same copies dedupe space',
    about: tx('Chief of Staff finds the files with the same contents, biggest first, and how much room the copies take. It never deletes anything.'),
    fields: [{ id: 'folder', type: 'folder', label: tx('Folder to look in'), required: true }],
    prompt: tx('Find the files in {folder} (and the folders in it) that are duplicates of each other, with the same contents, biggest first, and how much room the extra copies take. Don\'t delete or move anything.') },
  { id: 'zip', group: 'files', icon: 'archive', name: tx('Zip Files'), words: 'zip compress archive folder files',
    about: tx('Chief of Staff puts the files or a folder in one .zip, beside them. The originals stay as they are.'),
    fields: [{ id: 'files', type: 'paths', label: tx('Files or a folder'), required: true }],
    prompt: tx('Zip {files} into one .zip archive beside them, under a name that isn\'t taken yet, and tell me its name and size. Don\'t change or delete the originals.') },
  { id: 'unzip', group: 'files', icon: 'folder-open', name: tx('Unzip'), words: 'unzip extract archive open zip tar gz 7z rar',
    about: tx('Chief of Staff opens an archive into a new folder beside it, and says what was in it. The archive stays as it is.'),
    fields: [{ id: 'files', type: 'paths', label: tx('Archive'), takes: ARCHIVES, one: true, required: true }],
    prompt: tx('Unzip {files} into a new folder beside it, named for it (never over a folder that\'s there already), and tell me what was in it. Don\'t delete the archive.') },
  // This computer (What's Using Space, Battery Health, Disk Speed and Network Speed were jobs here
  // too: they're tools with screens of their own now, and asked for by their old names they open.)
  { id: 'eject', group: 'computer', icon: 'eject', name: tx('Eject All Disks'), words: 'eject all disks drives usb external unmount',
    about: tx('Chief of Staff lists the external disks, and ejects them once you say OK.'),
    prompt: tx('List the external disks connected to this computer (their names, sizes and anything that has a file open on them), then ask me before ejecting them. Once I say OK, eject them all, and tell me which ones went and why any couldn\'t.') },
  { id: 'login-items', group: 'computer', icon: 'power', name: tx('Login & Background Items'), words: 'login items startup apps background launch agents daemons start up',
    about: tx('Chief of Staff lists what starts when you log in, with what each one is. It changes nothing.'),
    prompt: tx('List the apps and background items that start when I log in to this computer, with what each one is. Don\'t change anything.') },
  { id: 'wifi', group: 'computer', icon: 'wifi', name: tx('Wi-Fi Password & QR'), words: 'wifi wi-fi password qr code share network join',
    about: tx('Chief of Staff makes a QR code for joining this Wi-Fi, saved in Downloads, without showing the password in the chat.'),
    prompt: tx('Make a QR code picture for joining the Wi-Fi network this computer is on, saved in my Downloads folder, without showing the password in our conversation.') },
]

// ---------- Matching files ----------
export const extOf = (name) => { const m = /\.([^./\\]+)$/.exec(String(name || '')); return m ? m[1].toLowerCase() : '' }
// Whether a tool takes these files (their names): each of a kind it takes, as many as it takes.
export function fits(tool, names, { takes = tool.takes } = {}) {
  if (tool.files === 'none') return names.length === 0
  if (!names.length) return true
  if (!takes) return false
  if (tool.files === 'one' && names.length > 1) return false
  if (tool.max && names.length > tool.max) return false
  return takes.includes('*') || names.every((n) => takes.includes(extOf(n)))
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
export const shows = (o, v) => !o.when || Object.entries(o.when).every(([k, want]) => (Array.isArray(want) ? want.includes(v[k]) : v[k] === want))
// A tool that runs at once, with no question: as it starts, its form needs nothing from you (a
// field it can do without, Rotate Pages' pages, is every page left empty; a password always asks).
// (A local tool opens its form, which works it out as you type, or, for one that only reads a file,
// as it opens; a tool with a screen opens it.)
const ASKS_FIRST = new Set(['password', 'language'])
export const atOnce = (tool) => { if (tool.local || tool.screen || tool.optionalFiles || tool.askFirst) return false; const v = defaults(tool); return !(tool.opts || []).some((o) => shows(o, v) && (ASKS_FIRST.has(o.type) || o.required || o.any)) }
// A local tool's fields as its form starts.
export const starts = (tool) => Object.fromEntries((tool.fields || []).map((f) => [f.id, f.default ?? '']))

// ---------- What's offered where you are ----------
// What the Tools page offers where you are, and so what every count of tools counts (Home's Tools
// tile and its groups, Home's Tools view, the Tools page's All and each category): cat, the
// computer's tools as it has them (GET /api/tools: one it can't run isn't there), less what needs
// someone at the computer when you aren't (here: Capture Text), then the jobs Chief of Staff does;
// mine, a phone's own tools (src/phonetools/catalog.js), first, the computer's same tool then not
// again; away, with no computer, what needs one. Only what's in a group the page shows. Each:
// { kind: 'tool', 'ask' or 'away', x, where: 'phone' for the phone's own }.
export function offered(cat, { mine = null, here = true, away = null } = {}) {
  const shown = new Set((cat?.groups || GROUPS).map((g) => g.id))
  const own = (mine || []).filter((x) => shown.has(x.group)).map((x) => ({ kind: 'tool', x, where: 'phone' }))
  const ids = new Set(own.map((r) => r.x.id))
  const fresh = (x) => shown.has(x.group) && !ids.has(x.id)
  if (!cat) return [...own, ...(away || []).filter(fresh).map((x) => ({ kind: 'away', x }))]
  const tools = (cat.tools || []).filter((x) => fresh(x) && (here || !(x.needs || []).includes('here')))
  return [...own, ...tools.map((x) => ({ kind: 'tool', x })), ...(cat.asks || []).filter((x) => shown.has(x.group)).map((x) => ({ kind: 'ask', x }))]
}

// ---------- AI apps and Terminal ----------
// Whether other AI apps (Bridge AI as an MCP Server's bridge_tool) and Terminal (`bridge-ai tool`)
// may run a tool: as you set its switch (toolsForApps in the settings, by id), else on, but for one
// that touches files besides making new ones (touches), which is off until you turn it on.
export const appsMay = (tool, set = {}) => (typeof set?.[tool.id] === 'boolean' ? set[tool.id] : !tool.touches)

// ---------- Kept work ----------
// The tools you used last keep what you left in their forms (server/tools/kept.js): its files, its
// options (never a password) and what you typed, for 7 days on the computer that runs them.
export const KEPT_DAYS = 7
// What's never kept, nor sent to be: a password, or an option named like a key or a password.
export const secret = (o) => o?.type === 'password' || /password|passphrase|secret|token|api[-_]?key|credential/i.test(String(o?.id ?? ''))
// What a tool's kept work is, for Recent on the Tools page (which words it): its first file and how
// many more, else how many lines were typed, or the start of one.
export function keptOf(w) {
  const files = (w?.files || []).map((f) => f.name).filter(Boolean)
  if (files.length) return { file: files[0], more: files.length - 1 }
  const typed = Object.values(w?.typed || {}).map(String).find((s) => s.trim()) || ''
  if (!typed) return {}
  const lines = typed.replace(/\n+$/, '').split('\n').length
  return lines > 1 ? { lines } : { text: typed.trim().slice(0, 40) }
}

// ---------- Jobs for Chief of Staff ----------
// Whether a job asks something first (its form), or starts at once.
export const asksFirst = (ask) => (ask.fields || []).length > 0
// The paths a field has: a folder's one, or the files picked.
const pathsOf = (v) => (Array.isArray(v) ? v : String(v ?? '').trim() ? [String(v).trim()] : []).map(String).filter(Boolean)
// A job's words for Chief of Staff, from its form: each {field} as it was given (a path in quotes,
// two as "a" and "b"). missing: the first field it needs that's empty (nothing is sent without it).
export function askText(ask, values = {}) {
  const quote = (p) => `"${p}"`
  const said = {}
  let missing = null
  for (const f of ask.fields || []) {
    const v = values[f.id]
    let x
    if (f.type === 'folder' || f.type === 'paths') {
      const ps = pathsOf(v)
      x = ps.length === 2 ? `${quote(ps[0])} and ${quote(ps[1])}` : ps.map(quote).join(', ')
    } else x = String(v ?? '').trim()
    if (!x && f.required && !missing) missing = f
    said[f.id] = x
  }
  // The words with the optional field given (within), or without it.
  const given = ask.within && (ask.fields || []).some((f) => !f.required && said[f.id])
  const text = (given ? ask.within : ask.prompt).replace(/\{(\w+)\}/g, (m, k) => (k in said ? said[k] : m))
  return { text, missing }
}

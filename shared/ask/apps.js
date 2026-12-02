// The app you ask from (Ask From Any App), as Bridge AI sorts it: what may be read from it, and,
// for the usage stats, what kind of app it is (never which app). By a Mac's bundle ID, else by the
// program's name (Windows' process, X11's window class). Plain functions, for the desktop app
// (desktop/askapp.js reads nothing from an app that's never read), the server (it counts the kind)
// and the page (it says why nothing came along).

// Never read, whatever you turn on: Messages; the apps where passwords and one-time codes are kept
// (password managers, authenticators, Keychain Access, and System Settings, which has Passwords on
// macOS 14 and before); and iPhone Mirroring (the phone's own screen). Nothing of theirs is asked
// for (not even the window's title), and their window is never pictured. By a Mac's bundle ID (or
// its start, ending in .), the program's name, or the page a browser shows (a browser's own
// passwords, a password manager's web vault). native/bridgekeys.swift has the same bundle IDs.
export const NEVER_BUNDLES = [
  'com.apple.MobileSMS', 'com.apple.iChat', 'com.apple.keychainaccess', 'com.apple.Passwords', 'com.apple.systempreferences', 'com.apple.Settings', 'com.apple.ScreenContinuity',
  'com.1password.', 'com.agilebits.', 'com.bitwarden.', 'com.lastpass.', 'com.dashlane.', 'org.keepassxc.', 'com.enpass.', 'me.proton.pass.', 'com.nordsec.', 'com.nordpass.',
  'com.keepersecurity.', 'com.callpod.', 'com.siber.', 'com.markmcguill.', 'com.hicknhacksoftware.', 'com.authy.', 'com.twilio.authy',
]
const NEVER_NAMES = /^(messages|1password|bitwarden|keepass(xc)?|lastpass|dashlane|enpass|proton ?pass|nordpass|keeper( password manager)?|roboform|strongbox|macpass|authy( desktop)?|keychain access|passwords|system settings|system preferences|iphone mirroring|seahorse|kwalletmanager5?)$/i
// A browser's own passwords, and the web vaults of password managers.
const NEVER_PAGES = /^(?:(?:chrome|edge|brave|vivaldi|opera|arc):\/\/(?:password-manager|settings\/(?:passwords|autofill)|wallet)|about:logins|https?:\/\/(?:[\w-]+\.)*(?:1password\.(?:com|ca|eu)|bitwarden\.(?:com|eu)|lastpass\.com|dashlane\.com|keeper\.io|keepersecurity\.(?:com|eu)|nordpass\.com|roboform\.com|enpass\.io|passwords\.google\.com)(?:[:/]|$)|https?:\/\/pass\.proton\.me(?:[:/]|$)|https?:\/\/myaccount\.google\.com\/(?:security|signinoptions))/i
// A browser's window titled as one of those (where its page isn't known: Windows, X11), by one part of
// its title ("Bitwarden Web vault - Google Chrome").
const NEVER_TITLES = /^(google password manager|password manager|passwords|bitwarden( web vault)?|1password|lastpass|dashlane|keeper( vault)?|nordpass|proton pass|roboform( everywhere)?|enpass|about:logins)$/i
const parts = (t) => t.split(/\s[-–—|·]\s/).map((x) => x.trim())

// Mail: off until you turn it on (Settings › Meetings & Voice › Ask From Any App), as what's open
// there is other people's words. Mail in a browser too, by its page or its window's title.
const MAIL_BUNDLES = new Set(['com.apple.mail', 'com.microsoft.Outlook', 'com.readdle.smartemail-Mac', 'it.bloop.airmail2', 'com.mimestream.Mimestream', 'org.mozilla.thunderbird', 'com.superhuman.electron', 'com.canarymail.mac'])
const MAIL_NAMES = /^(mail|outlook|olk|thunderbird|spark|airmail|mimestream|superhuman|evolution|geary|kmail)$/i
const MAIL_PAGES = /^https?:\/\/(?:mail\.google\.com|inbox\.google\.com|outlook\.(?:live|office|office365)\.com|(?:app\.)?hey\.com|mail\.proton\.me|mail\.yahoo\.com|(?:www\.)?fastmail\.com|app\.fastmail\.com|(?:www\.)?icloud\.com\/mail|mail\.zoho\.[a-z]+|mail\.aol\.com|superhuman\.com)(?:[:/]|$)/i
const MAIL_TITLES = /(?:^|\s[-–—|]\s)(?:Gmail|Outlook|Mail - [^-]+ - Outlook|HEY|Proton Mail|Yahoo Mail|Fastmail|iCloud Mail|Zoho Mail|Superhuman)\s*$|^(?:Inbox|Mail)\s[-–—|]\s.*\b(?:Gmail|Outlook|Proton Mail|HEY)\b/i

// The kinds counted: [kind, bundle IDs (or their start, ending in .), names].
const KINDS = [
  ['browser', ['com.apple.Safari', 'com.google.Chrome', 'org.mozilla.firefox', 'com.microsoft.edgemac', 'company.thebrowser.Browser', 'com.brave.Browser', 'com.operasoftware.Opera', 'com.vivaldi.Vivaldi', 'com.kagi.kagimacOS', 'org.chromium.Chromium', 'app.zen-browser.zen'], /^(safari|chrome|google-chrome|chromium|firefox|msedge|microsoft-edge|brave|brave-browser|opera|vivaldi|arc|zen)$/i],
  ['documents', ['com.apple.Preview', 'com.apple.iWork.', 'com.microsoft.Word', 'com.microsoft.Excel', 'com.microsoft.Powerpoint', 'com.adobe.Acrobat', 'com.adobe.Reader', 'com.apple.TextEdit', 'net.sourceforge.skim-app.skim', 'com.readdle.PDFExpert-Mac', 'org.libreoffice.script'], /^(winword|excel|powerpnt|acrobat|acrord32|sumatrapdf|evince|okular|libreoffice|soffice|soffice\.bin|textedit|notepad|gedit|preview)$/i],
  ['notes', ['com.apple.Notes', 'md.obsidian', 'notion.id', 'com.evernote.Evernote', 'net.shinyfrog.bear', 'com.agiletortoise.Drafts-OSX', 'com.microsoft.onenote.mac', 'com.logseq.logseq', 'net.cozic.joplin-desktop'], /^(obsidian|notion|evernote|onenote|joplin|logseq|bear|notes)$/i],
  ['mail', [...MAIL_BUNDLES], MAIL_NAMES],
  ['chat', ['com.tinyspeck.slackmacgap', 'com.microsoft.teams2', 'com.microsoft.teams', 'com.hnc.Discord', 'ru.keepcoder.Telegram', 'net.whatsapp.WhatsApp', 'desktop.WhatsApp', 'org.whispersystems.signal-desktop', 'us.zoom.xos'], /^(slack|teams|ms-teams|discord|telegram|whatsapp|signal|zoom)$/i],
  ['code', ['com.microsoft.VSCode', 'com.todesktop.230313mzl4w4u92', 'dev.zed.Zed', 'com.apple.dt.Xcode', 'com.jetbrains.', 'com.google.android.studio', 'com.apple.Terminal', 'com.googlecode.iterm2', 'dev.warp.Warp-Stable', 'com.mitchellh.ghostty', 'net.kovidgoyal.kitty', 'io.alacritty', 'com.sublimetext.', 'com.panic.Nova', 'com.github.wez.wezterm', 'dev.kiro.desktop', 'com.exafunction.windsurf'], /^(code|cursor|zed|xcode|idea64?|pycharm64?|webstorm64?|goland64?|rider64?|clion64?|studio64|terminal|iterm2|warp|ghostty|kitty|alacritty|konsole|gnome-terminal-server|xterm|sublime_text|windowsterminal|wt|powershell|pwsh|cmd|wezterm-gui|windsurf)$/i],
  ['files', ['com.apple.finder'], /^(explorer|nautilus|dolphin|thunar|nemo|pcmanfm|org\.gnome\.nautilus)$/i],
]
const bundleOf = (a) => (typeof a?.bundle === 'string' ? a.bundle : '')
// A program's name as it's matched: its window class's first word on X11, an .exe without it.
const nameOf = (a) => String(a?.name || a?.app || '').trim().replace(/\.exe$/i, '').split(/[\s"',]+/).filter(Boolean)[0] || ''
const fullName = (a) => String(a?.name || a?.app || '').trim().replace(/\.exe$/i, '')
const listed = (bundle, list) => !!bundle && list.some((b) => (b.endsWith('.') ? bundle.startsWith(b) : bundle === b))

const urlOf = (a) => (typeof a?.url === 'string' ? a.url.trim() : '')
const titleOf = (a) => (typeof a?.title === 'string' ? a.title.trim() : '')
// Never read: Messages, password managers and the rest above. a: { bundle, name (or app), url, title }.
export const never = (a) => listed(bundleOf(a), NEVER_BUNDLES) || NEVER_NAMES.test(fullName(a)) || NEVER_NAMES.test(nameOf(a)) || NEVER_PAGES.test(urlOf(a)) ||
  (!!titleOf(a) && kindOf({ bundle: bundleOf(a), name: fullName(a) }) === 'browser' && parts(titleOf(a)).some((x) => NEVER_TITLES.test(x)))
// Mail, an app or a page (its address, or a browser's window titled as one).
export const isMail = (a) => MAIL_BUNDLES.has(bundleOf(a)) || MAIL_NAMES.test(nameOf(a)) || MAIL_PAGES.test(urlOf(a)) || (kindOf({ bundle: bundleOf(a), name: fullName(a) }) === 'browser' && MAIL_TITLES.test(titleOf(a)))

// A terminal, where each line pasted runs as a command: Terminal, iTerm, Warp, Ghostty, kitty and the
// rest by a Mac's bundle ID, Windows' and X11's by the program's name (X11's window class: dictation's
// isTerminal says the same of xprop's line).
const TERMINAL_BUNDLES = ['com.apple.Terminal', 'com.googlecode.iterm2', 'dev.warp.', 'com.mitchellh.ghostty', 'net.kovidgoyal.kitty', 'io.alacritty', 'org.alacritty', 'com.github.wez.wezterm', 'co.zeit.hyper', 'com.raphaelamorim.rio', 'org.tabby', 'com.panic.Prompt']
const TERMINAL_NAMES = /^(terminal|iterm2?|warp|ghostty|kitty|alacritty|wezterm(-gui)?|hyper|tabby|rio|windowsterminal|wt|openconsole|conhost|cmd|powershell|pwsh|mintty|bash|wsl|gnome-terminal(-server)?|konsole|xterm|urxvt|rxvt|terminator|tilix|xfce4-terminal|foot|kgx|ptyxis|guake|yakuake|st|sakura|lxterminal|mate-terminal|qterminal|deepin-terminal)$/i
export const isTerminal = (a) => listed(bundleOf(a), TERMINAL_BUNDLES) || TERMINAL_NAMES.test(nameOf(a)) || TERMINAL_NAMES.test(fullName(a))

// What may be read from it: { ok: true }, or { ok: false, why: 'never' | 'mail' }. mail: Mail's
// switch is on.
export function readable(a, { mail = false } = {}) {
  if (!a) return { ok: true }
  if (never(a)) return { ok: false, why: 'never' }
  if (isMail(a) && !mail) return { ok: false, why: 'mail' }
  return { ok: true }
}

// Its kind, for the usage stats: browser, documents, notes, mail, chat, code, files or other;
// none with no app known (asked with nothing in front, or where it can't be told).
export const KIND_NAMES = ['browser', 'documents', 'notes', 'mail', 'chat', 'code', 'files', 'other', 'none']
export function kindOf(a) {
  const b = bundleOf(a)
  const n = nameOf(a)
  if (!b && !n) return 'none'
  for (const [kind, bundles, names] of KINDS) if (listed(b, bundles) || (n && names.test(n))) return kind
  return 'other'
}

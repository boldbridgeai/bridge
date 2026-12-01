// The app you ask from (Ask From Any App), as Bridge AI sorts it: what may be read from it, and,
// for the usage stats, what kind of app it is (never which app). By a Mac's bundle ID, else by the
// program's name (Windows' process, X11's window class). Plain functions, for the desktop app
// (desktop/askapp.js reads nothing from an app that's never read), the server (it counts the kind)
// and the page (it says why nothing came along).

// Never read, whatever you turn on: Messages, and where passwords are kept. Nothing of theirs is
// asked for (not even the window's title), and their window is never pictured.
const NEVER_BUNDLES = new Set([
  'com.apple.MobileSMS', 'com.apple.iChat', 'com.apple.keychainaccess', 'com.apple.Passwords',
  'com.1password.1password', 'com.agilebits.onepassword7', 'com.agilebits.onepassword-osx', 'com.bitwarden.desktop',
  'com.lastpass.LastPass', 'com.dashlane.dashlanephonefinal', 'org.keepassxc.keepassxc', 'com.enpass.Enpass',
])
const NEVER_NAMES = /^(messages|1password|bitwarden|keepass(xc)?|lastpass|dashlane|enpass|keychain access|passwords|seahorse|kwalletmanager5?)$/i

// Mail: off until you turn it on (Settings › Meetings & Voice › Ask From Any App), as what's open
// there is other people's words.
const MAIL_BUNDLES = new Set(['com.apple.mail', 'com.microsoft.Outlook', 'com.readdle.smartemail-Mac', 'it.bloop.airmail2', 'com.mimestream.Mimestream', 'org.mozilla.thunderbird', 'com.superhuman.electron', 'com.canarymail.mac'])
const MAIL_NAMES = /^(mail|outlook|olk|thunderbird|spark|airmail|mimestream|superhuman|evolution|geary|kmail)$/i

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

// Never read: Messages and password managers.
export const never = (a) => NEVER_BUNDLES.has(bundleOf(a)) || NEVER_NAMES.test(fullName(a)) || NEVER_NAMES.test(nameOf(a))
export const isMail = (a) => MAIL_BUNDLES.has(bundleOf(a)) || MAIL_NAMES.test(nameOf(a))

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

// A style for each app (Settings › Meetings & Voice › Dictation › A Style for Each App): what you say
// from another app is written for the app it goes into, the one in front when the key went down (a
// Mac's bundle ID, as desktop/dictation.js has it from Bridge AI Screen's helper; no new question
// asked). Three styles:
//   formal  Mail, Outlook, Pages, Word: with Tidy what I say, the model writes it in full sentences;
//           without, as before (a capital to start, a full stop to end).
//   casual  Slack, Messages, WhatsApp, Discord, Teams: with Tidy what I say, the model keeps it light;
//           with it or without, no full stop at the end.
//   exact   Terminal, iTerm, VS Code, Xcode, Cursor, JetBrains' IDEs: word for word. Never given to a
//           model, and nothing added: only the light cleanup's stripping ("um", a word said twice,
//           names spelled the way they're written), with no capital or full stop, as in Bridge AI's
//           own terminals (where nothing is ever reworded).
// Any other app has no style, and is written as before. dictation.styles: false turns it all off (as
// before everywhere); dictation.apps: your own, over the defaults here: [{ bundle, name, style }] for
// an app, or [{ id, style }] for one of the defaults (all the bundle IDs it goes by), with style
// 'none' for no style there. The same rules in the page (src/dictation/controller.js) and the
// server (server/dictation.js tidy), so both pick the same.
import { isTerminal } from '../ask/apps.js'

export const STYLES = ['formal', 'casual', 'exact']
export const MINE_MAX = 100

// The defaults: one entry for each app (or kind of app), with the bundle IDs it goes by. A bundle ID
// ending in * is all of that maker's (JetBrains' IDEs). Any other terminal Ask From Any App knows
// (shared/ask/apps.js isTerminal) is one of the other terminals too. Google Docs is a page in a
// browser, which can't be told from the browser itself without reading its window, so it isn't here.
export const DEFAULT_APPS = [
  ['mail', 'Mail', 'formal', ['com.apple.mail']],
  ['outlook', 'Outlook', 'formal', ['com.microsoft.Outlook']],
  ['pages', 'Pages', 'formal', ['com.apple.iWork.Pages']],
  ['word', 'Word', 'formal', ['com.microsoft.Word']],
  ['slack', 'Slack', 'casual', ['com.tinyspeck.slackmacgap']],
  ['messages', 'Messages', 'casual', ['com.apple.MobileSMS']],
  ['whatsapp', 'WhatsApp', 'casual', ['net.whatsapp.WhatsApp', 'desktop.WhatsApp']],
  ['discord', 'Discord', 'casual', ['com.hnc.Discord']],
  ['teams', 'Teams', 'casual', ['com.microsoft.teams2', 'com.microsoft.teams']],
  ['terminal', 'Terminal', 'exact', ['com.apple.Terminal']],
  ['iterm', 'iTerm', 'exact', ['com.googlecode.iterm2']],
  ['vscode', 'VS Code', 'exact', ['com.microsoft.VSCode', 'com.microsoft.VSCodeInsiders']],
  ['xcode', 'Xcode', 'exact', ['com.apple.dt.Xcode']],
  ['cursor', 'Cursor', 'exact', ['com.todesktop.230313mzl4w4u92']],
  ['jetbrains', 'JetBrains IDEs', 'exact', ['com.jetbrains.*', 'com.google.android.studio']],
  ['terminals', 'Other terminals and code editors', 'exact', ['dev.warp.Warp-Stable', 'com.mitchellh.ghostty', 'net.kovidgoyal.kitty', 'org.alacritty', 'io.alacritty', 'com.github.wez.wezterm', 'dev.zed.Zed', 'com.exafunction.windsurf', 'com.sublimetext.4']],
].map(([id, name, style, bundles]) => ({ id, name, style, bundles }))

const low = (s) => String(s ?? '').trim().toLowerCase()
const BUNDLE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
const bundleIs = (pattern, b) => { const p = low(pattern); return !!b && (p.endsWith('*') ? b.startsWith(p.slice(0, -1)) : b === p) }

// Yours, checked: one of the defaults by its id, or an app by its bundle ID (or, with none, its
// name), and one of the styles or none; the first for each wins.
export function mine(d) {
  const out = []
  const seen = new Set()
  for (const x of Array.isArray(d?.apps) ? d.apps : []) {
    if (!x || typeof x !== 'object') continue
    const style = [...STYLES, 'none'].includes(x.style) ? x.style : null
    const id = DEFAULT_APPS.some((e) => e.id === x.id) ? x.id : null
    const bundle = !id && BUNDLE.test(String(x.bundle || '')) ? String(x.bundle) : null
    const name = String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 80)
    const k = id ? `d:${id}` : bundle ? `b:${low(bundle)}` : `n:${low(name)}`
    if ((!id && !bundle && !name) || !style || seen.has(k)) continue
    seen.add(k)
    out.push(id ? { id, style } : { ...(bundle ? { bundle } : {}), name: name || bundle, style })
    if (out.length >= MINE_MAX) break
  }
  return out
}

// The default for an app ({ bundle, name }): by its bundle ID, or with none, by its name.
const OTHER_TERMINALS = DEFAULT_APPS.find((e) => e.id === 'terminals')
export function defaultFor(app) {
  const b = low(app?.bundle)
  const n = low(app?.name)
  const found = b ? DEFAULT_APPS.find((e) => e.bundles.some((p) => bundleIs(p, b))) : n ? DEFAULT_APPS.find((e) => low(e.name) === n) : null
  return found || (app && (b || n) && isTerminal({ bundle: app.bundle || '', name: app.name || '' }) ? OTHER_TERMINALS : null)
}
// One of yours for an app: by its bundle ID, else by its name; else for the default it falls under.
export function mineFor(app, d) {
  const b = low(app?.bundle), n = low(app?.name)
  const all = mine(d)
  const own = all.find((x) => !x.id && (x.bundle ? !!b && low(x.bundle) === b : !!n && low(x.name) === n))
  if (own) return own
  const def = defaultFor(app)
  return (def && all.find((x) => x.id === def.id)) || null
}

// The style for the app it goes into: 'formal', 'casual', 'exact', or null (none: as before). d: the
// dictation settings.
export function styleFor(app, d = {}) {
  if (d?.styles === false || !app || (!app.bundle && !app.name)) return null
  const own = mineFor(app, d)
  if (own) return own.style === 'none' ? null : own.style
  return defaultFor(app)?.style || null
}

// Casual: no full stop at the end (an ellipsis, a question or an exclamation stays).
export const casualEnd = (s) => String(s ?? '').replace(/(?<![.\s])\.(\s*)$/, '$1')

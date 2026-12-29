// Right-click in the desktop app (desktop/contextmenu.js), with a stand-in Electron: a misspelled
// word in a message box offers what the system's spelling suggests (one click puts it in) and Add
// to Dictionary, then Cut, Copy and Paste; a word with no suggestions says so; selected text and a
// link offer Copy and Copy Link; a right-click on nothing shows nothing; every window the app opens
// gets the menu; and Windows and Linux spell in the computer's languages. The menu bar's ⌘R (Ctrl+R
// on Windows and Linux): the window's page asked first, a sheet with focus taking it (Fill Right),
// and Reload when the page doesn't take it, doesn't answer in time or has gone, or the item was
// picked with the pointer. Also: every file the desktop app loads goes into the built app. And every
// way the app quits or relaunches says who started it, for a crash report (desktop/crashes.js
// ending): its own Quit (the menu's, ⌘Q, the menu bar's, Quit and Stop Agents) is yours, a relaunch
// names who asked, and anything else is the system's or an update's, said as the quit begins; a
// renderer or graphics process going away is written down only through the check that it wasn't
// part of the app ending (packed-start.mjs runs each way).
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { checks, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('desktop-menu')
const require = createRequire(import.meta.url)
const { attach, menuFor, pageFirst, editMenu } = require(path.join(ROOT, 'desktop', 'contextmenu.js'))

const did = []
const act = { replace: (w) => did.push(['replace', w]), learn: (w) => did.push(['learn', w]), copyLink: (u) => did.push(['link', u]) }
const labels = (items) => items.map((i) => i.label || i.role || i.type)
const editable = { isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: true, canSelectAll: true } }

// A misspelled word in a message box.
let m = menuFor({ ...editable, misspelledWord: 'recieve', dictionarySuggestions: ['receive', 'relieve'] }, act)
ok(labels(m).join(',') === 'receive,relieve,separator,Add to Dictionary,separator,cut,copy,paste,separator,selectAll', 'a misspelled word: its suggestions first, Add to Dictionary, then Cut, Copy, Paste and Select All', labels(m))
m[0].click()
m.find((i) => i.label === 'Add to Dictionary').click()
ok(JSON.stringify(did) === JSON.stringify([['replace', 'receive'], ['learn', 'recieve']]), 'a suggestion puts that word in; Add to Dictionary learns the word as typed', did)
m = menuFor({ ...editable, misspelledWord: 'x'.repeat(12), dictionarySuggestions: Array.from({ length: 9 }, (_, i) => `w${i}`) }, act)
ok(labels(m).filter((l) => /^w\d$/.test(l)).length === 6, 'at most six suggestions')
m = menuFor({ ...editable, misspelledWord: 'qzxv', dictionarySuggestions: [] }, act)
ok(m[0].label === 'No Spelling Suggestions' && m[0].enabled === false && labels(m).includes('Add to Dictionary'), 'no suggestions: says so, and still offers Add to Dictionary')

// A field with nothing misspelled: the editing items, enabled as the field allows.
m = menuFor({ isEditable: true, editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true } }, act)
ok(labels(m).join(',') === 'cut,copy,paste,separator,selectAll' && m[0].enabled === false && m[2].enabled === true, 'a field: Cut, Copy, Paste, Select All, greyed when there is nothing to cut or copy', m)

// Not a field.
ok(labels(menuFor({ selectionText: 'some words' }, act)).join(',') === 'copy', 'selected text: Copy')
m = menuFor({ linkURL: 'https://example.com/a' }, act)
m[0].click()
ok(labels(m).join(',') === 'Copy Link' && did.at(-1)?.[1] === 'https://example.com/a', 'a link: Copy Link copies it')
ok(menuFor({ linkURL: 'javascript:alert(1)' }, act).length === 0 && menuFor({}, act).length === 0 && menuFor({ selectionText: '   ' }, act).length === 0, 'nothing to offer (nothing selected, a script link): no menu at all')

// attach: every window gets it, a right-click pops it up and its items act on that window.
const listeners = {}
const app = { on: (ev, f) => { listeners[ev] = f }, getPreferredSystemLanguages: () => ['fr-CA', 'de-DE'], getLocale: () => 'fr-CA' }
const langs = { set: null }
const ses = { getSpellCheckerLanguages: () => [], availableSpellCheckerLanguages: ['en-US', 'fr', 'de-DE'], setSpellCheckerLanguages: (l) => { langs.set = l } }
const popped = []
const Menu = { buildFromTemplate: (items) => ({ popup: () => popped.push(items) }) }
const typed = []
const wc = { handlers: {}, on(ev, f) { this.handlers[ev] = f }, replaceMisspelling: (w) => typed.push(w), session: { addWordToSpellCheckerDictionary: (w) => typed.push(`+${w}`) } }
const plat = Object.getOwnPropertyDescriptor(process, 'platform')
Object.defineProperty(process, 'platform', { value: 'linux' })
try { attach({ app, Menu, clipboard: { writeText: () => {} }, session: { defaultSession: ses } }) } finally { Object.defineProperty(process, 'platform', plat) }
ok(JSON.stringify(langs.set) === JSON.stringify(['fr', 'de-DE']), 'Windows and Linux: spelling in the computer\'s languages that have a dictionary', langs.set)
listeners['web-contents-created']?.({}, wc)
wc.handlers['context-menu']?.({}, { ...editable, misspelledWord: 'teh', dictionarySuggestions: ['the'] })
ok(popped.length === 1 && popped[0][0].label === 'the', 'a window opened after: right-click shows the menu', popped)
popped[0][0].click()
popped[0].find((i) => i.label === 'Add to Dictionary').click()
ok(typed.join(',') === 'the,+teh', 'its items act on that window: the word replaced, or learnt', typed)
wc.handlers['context-menu']?.({}, {})
ok(popped.length === 1, 'a right-click on nothing: no menu')

// The menu bar's ⌘R: View › Reload, asking the window's page first. A stand-in window's page runs
// what it's asked against a page of its own (bridgeMenuKey as src/components/studio/sheetkeys.js
// has it, or none), answers late, or has gone.
const reloads = []
const reload = pageFirst({ label: 'Reload', accelerator: 'CmdOrCtrl+R' }, () => reloads.push(1), { ms: 60 })
const windowWith = (page, { late = false, gone = false, destroyed = false } = {}) => {
  const asked = []
  return {
    asked,
    webContents: {
      isDestroyed: () => destroyed,
      executeJavaScript: (js) => {
        asked.push(js)
        if (late) return new Promise(() => {})
        if (gone) return Promise.reject(new Error('Render frame was disposed'))
        return Promise.resolve(new Function('window', `return (${js})`)(page))
      },
    },
  }
}
const sheet = (took) => ({ bridgeMenuKey: (k) => { took.push(k); return k === 'CmdOrCtrl+R' } })
const mac = { triggeredByAccelerator: true, metaKey: true, ctrlKey: false }
const pc = { triggeredByAccelerator: true, metaKey: false, ctrlKey: true }
const press = async (w, event) => { const before = reloads.length; await reload.click(reload, w, event); return reloads.length > before }
ok(reload.label === 'Reload' && reload.accelerator === 'CmdOrCtrl+R' && typeof reload.click === 'function', 'View › Reload keeps its name and its key, ⌘R (Ctrl+R on Windows and Linux)', reload)
let took = []
let w = windowWith(sheet(took))
ok(!(await press(w, mac)) && took.join() === 'CmdOrCtrl+R' && w.asked.length === 1, '⌘R with a sheet\'s cells in focus: the page asked first takes it (Fill Right), and nothing reloads', { took, asked: w.asked })
took = []
w = windowWith(sheet(took))
ok(!(await press(w, pc)) && took.join() === 'CmdOrCtrl+R', 'Ctrl+R on Windows and Linux: the same', took)
ok(await press(windowWith({ bridgeMenuKey: () => false }), mac), '⌘R anywhere else (the page doesn\'t take it): Reload')
ok(await press(windowWith({}), mac), 'a page with nothing to take it (no sheet opened yet, another page): Reload')
ok(await press(windowWith({ bridgeMenuKey: () => 'yes' }), mac), 'an answer that isn\'t true: Reload')
const t0 = Date.now()
const hung = await press(windowWith(sheet([]), { late: true }), mac)
ok(hung && Date.now() - t0 < 1000, 'a page that doesn\'t answer (hung, or still loading): Reload, once its time is up', Date.now() - t0)
ok(await press(windowWith(sheet([]), { gone: true }), mac) && await press(windowWith(sheet([]), { destroyed: true }), mac) && await press(undefined, mac), 'a page that has gone, a window closed, or no window: Reload')
took = []
w = windowWith(sheet(took))
ok(await press(w, { triggeredByAccelerator: false, metaKey: false }) && await press(w, { triggeredByAccelerator: true, metaKey: false, ctrlKey: false }) && !took.length && !w.asked.length, 'Reload picked from the View menu, with the pointer or Enter there: Reload, the page not asked', w.asked)

// The desktop app's own files all go into the built app.
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'desktop', 'package.json'), 'utf8'))
const files = new Set(pkg.build.files)
const loaded = (f) => [...fs.readFileSync(path.join(ROOT, 'desktop', f), 'utf8').matchAll(/require\('\.\/([\w.-]+\.js)'\)/g)].map((x) => x[1])
// (What those load too, and so on: main.js and the windows' preloads, as the app starts them.)
const reach = new Set()
const walk = (f) => { if (reach.has(f)) return; reach.add(f); if (fs.existsSync(path.join(ROOT, 'desktop', f))) for (const x of loaded(f)) walk(x) }
for (const f of ['main.js', 'preload.js', 'tile-preload.js']) walk(f)
const missing = [...reach].filter((f) => !files.has(f))
ok(missing.length === 0 && reach.has('dictation.js'), 'every file main.js loads, and the files those load, is in the built app', missing)
const main = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8')
// Its menu bar: View › Reload is the item above.
ok(/contextMenu\.pageFirst\(\{ label: 'Reload', accelerator: 'CmdOrCtrl\+R' \}, \(\) => \{ meetHold\.first\('reload', \(\) => win\?\.webContents\.reload\(\)\)/.test(main) && (main.match(/accelerator: 'CmdOrCtrl\+R'/g) || []).length === 1, 'the app\'s View › Reload is that item, and nothing else in its menu has ⌘R')
// Edit › Undo and Redo: picked in the menu, the page takes them first (what was done in Bridge AI
// last: src/undo.js); by their keys the page has heard them already, so what's left is the text's.
{
  const edit = editMenu({ mac: true, ms: 60 })
  const [undo, redo] = edit.submenu
  const windowOf = (page) => { const did = []; return { did, webContents: { isDestroyed: () => false, undo: () => did.push('undo'), redo: () => did.push('redo'), executeJavaScript: (js) => (page ? Promise.resolve(new Function('window', `return (${js})`)(page)) : new Promise(() => {})) } } }
  const asked = []
  const takes = windowOf({ bridgeMenuUndo: (w) => { asked.push(w); return true } })
  await undo.click(null, takes, {}); await redo.click(null, takes, {})
  ok(asked.join() === 'undo,redo' && !takes.did.length, 'Edit › Undo and Redo, picked: the page takes back what was done there', [asked, takes.did])
  const typing = windowOf({ bridgeMenuUndo: () => false })
  await undo.click(null, typing, {}); await redo.click(null, typing, {})
  ok(typing.did.join() === 'undo,redo', 'while something is typed: the text\'s own', typing.did)
  const byKeys = windowOf({ bridgeMenuUndo: (w) => { asked.push(`key ${w}`); return true } })
  await undo.click(null, byKeys, { triggeredByAccelerator: true, metaKey: true })
  ok(byKeys.did.join() === 'undo' && !asked.some((x) => x.startsWith('key')), 'by ⌘Z: the page has had its turn, so it is the text\'s', byKeys.did)
  const old = windowOf({})
  const hung = windowOf(null)
  await undo.click(null, old, {}); await undo.click(null, hung, {}); await undo.click(null, undefined, {})
  ok(old.did.join() === 'undo' && hung.did.join() === 'undo', 'a page that knows nothing of it, or does not answer: the text\'s, as before')
  const roles = (o) => editMenu(o).submenu.map((x) => x.role || x.label || x.type).join()
  ok(edit.role === 'editMenu' && roles({ mac: true }) === 'Undo,Redo,separator,cut,copy,paste,pasteAndMatchStyle,delete,selectAll,separator,Speech' && roles({ mac: false }) === 'Undo,Redo,separator,cut,copy,paste,delete,separator,selectAll' && editMenu({ mac: false }).submenu[1].accelerator === 'CmdOrCtrl+Y', 'the rest of the menu is the system\'s own', [roles({ mac: true }), roles({ mac: false })])
}

const ready = main.slice(main.indexOf('app.whenReady()'))
ok(ready.indexOf('contextMenu.attach(') > 0 && ready.indexOf('contextMenu.attach(') < ready.indexOf('createWindow()'), 'the app sets the menu up before its first window opens')

// Who started the app's end (shared/crashcontext.js BY).
{
  const { BY } = await import('../../shared/crashcontext.js')
  const code = main.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')
  const appMenu = code.slice(code.indexOf('function buildMenu()'), code.indexOf('contextMenu.editMenu('))
  ok(!/role: 'quit'/.test(code) && /\{ label: process\.platform === 'win32' \? 'Exit' : IS_MAC \? `Quit \$\{app\.getName\(\)\}` : 'Quit', \.\.\.\(process\.platform === 'win32' \? \{\} : \{ accelerator: 'CmdOrCtrl\+Q' \}\), click: \(\) => quitAs\('you'\) \}/.test(appMenu) && (code.match(/CmdOrCtrl\+Q/g) || []).length === 1, 'the app menu\'s Quit is the app\'s own, which says it was you, named and keyed as the role was on each (⌘Q; Exit with no key on Windows, where it quits fully), and nothing else has the key')
  ok(/label: 'Quit and Stop Agents', click: \(\) => \{ meetHold\.first\('quit-all', \(\) => \{ quitSure = true; endAs\('quit', 'you'\);/.test(appMenu) && /\bquit: \(\) => quitAs\('you'\)/.test(code), 'Quit and Stop Agents, and the menu bar\'s Quit, say it was you too')
  const relaunches = [...code.matchAll(/relaunchApp\(([^)]*)\)/g)].map((m) => m[1]).filter((a) => a !== 'by')
  ok(relaunches.length >= 2 && relaunches.every((a) => BY.includes(a.replace(/^'|'$/g, ''))), 'every relaunch names who asked (Restart Bridge AI for permissions, another device)', relaunches)
  const restart = code.slice(code.indexOf("ipc.handle('bridge:restart'"), code.indexOf("ipc.handle('bridge:restart'") + 300)
  ok(/permsAt\(permsFlow\?\.kind, 'restart'\)\s*relaunchApp\('permissions'\)/.test(restart), 'Restart Bridge AI (to finish allowing something) is a relaunch for permissions, after what was asked', restart)
  const beforeQuit = code.slice(code.indexOf("app.on('before-quit'"), code.indexOf("app.on('before-quit'") + 700)
  ok(/quitting = true\s*endAs\('quit', updateInProgress\(\) \? 'update' : systemNow\(\) \? 'system' : 'os'\)/.test(beforeQuit), 'any other quit is said as it begins: an update\'s, the computer shutting down, or the system or a program asking', beforeQuit)
  ok(/if \(!quitting && !quitSure && recordingHere\(\) && !relaunching && !systemNow\(\) && !updateInProgress\(\)\) \{\s*e\.preventDefault\(\)\s*const by = endingAs\?\.by \|\| 'os'\s*meetHold\.first\('quit', \(\) => \{ quitSure = true; quitAs\(by\) \}\)\.then\(\(r\) => \{ if \(r !== true\) notEnding\(\) \}/.test(beforeQuit), 'a quit while a meeting records is asked about first, then said as who began it; kept recording, it isn\'t ending')
  const notes = [...code.matchAll(/crashes\.note\(/g)].length
  const settled = code.slice(code.indexOf('async function noteSettled('), code.indexOf('async function noteSettled(') + 1400)
  ok(notes === 3 && /if \(c\) noteSettled\(c, d\)/.test(code.slice(code.indexOf("app.on('child-process-gone'"))) && /if \(appEnding\(\) \|\| d\?\.reason === 'clean-exit'\) return\s*const c = crashes\.fromWindowGone\(d\)\s*if \(c\) noteSettled\(c, d, self\.webContents\)/.test(code), 'the window\'s renderer and the graphics process going away are written down only through noteSettled; the server\'s end as before', notes)
  ok(/await crashes\.note\(\{ \.\.\.c, id, context, settling: true \}, opts\)[\s\S]*crashes\.settle\([\s\S]*if \(!s\) return crashes\.drop\(id, opts\)[\s\S]*crashes\.note\(\{ \.\.\.c, id, context:/.test(settled) && /loaded: wc \? \(\) => loadedSince\(wc, at\)/.test(settled), 'noteSettled writes it down at once as settling, then makes sure of it or takes it back; a window\'s came back only when its own page loaded again', settled.slice(0, 300))
  const ready2 = code.slice(code.indexOf('app.whenReady()'))
  const startSrv = code.slice(code.indexOf('async function startServer('), code.indexOf('async function startServer(') + 700)
  ok(/leftOverDone = crashes\.leftOver\(typeof startedAs\.started !== 'object'/.test(ready2) && ready2.indexOf('crashes.leftOver(') < ready2.indexOf('await checkRoot()') && /return null\n\s+\}\n\s+await leftOverDone\n/.test(startSrv), 'as it starts, a crash left settling is kept when the last run ended without a word, and no server starts before that\'s done', startSrv.slice(0, 400))
  ok(/function appEnding\(\) \{ return quitting \|\| relaunching \|\| systemNow\(\) \}/.test(code) && !/function appEnding[^\n]*updateInProgress/.test(code), 'ending is quitting, relaunching or a shutdown heard of in the last minute: not an update under way (its installer quits the app with a signal)')
  ok(/function systemNow\(\) \{\s*if \(systemGoing && !quitting && Date\.now\(\) - systemGoingAt >= SYSTEM_MS\)/.test(code) && /const SYSTEM_MS = 60_000/.test(code) && /function shuttingDown\(\) \{\s*systemGoing = true\s*systemGoingAt = Date\.now\(\)\s*endAs\('quit', 'system'\)/.test(code), 'a shutdown, restart or logout heard of (Windows too) is the run ending, for a minute: called off after that')
  ok(/wc\.on\('will-prevent-unload', \(\) => \{ if \(quitting\) setImmediate\(quitCalledOff\) \}\)/.test(code) && /quitWatch = setTimeout\(quitCalledOff, QUIT_MS\)/.test(code) && /app\.on\('will-quit', \(\) => \{ clearTimeout\(quitWatch\);/.test(code) && /function quitCalledOff\(\) \{[\s\S]{0,200}quitting = false\s*quitTold = false\s*quitSure = false\s*relaunching = false\s*notEnding\(\)/.test(code), 'a quit a page calls off (unsaved changes), or one that hasn\'t closed the app 15 s on: not quitting, relaunching or ending after all')
}

process.exit(done().fail ? 1 : 0)

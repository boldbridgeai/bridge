// Bridge AI Sync: your Bridge AI meetings (and dictations, if you like) as notes in this vault, kept
// up to date as they're made. Obsidian's side of it: the vault (vault()), when it syncs (when
// Obsidian starts, every few minutes, when you come back to it, and Sync now), the status bar, the
// commands and Settings. What a sync does is engine.js; Bridge AI is reached through client.js.
//
// Desktop only (manifest.json): it reads one file in Bridge AI's data folder and talks to Bridge AI
// on 127.0.0.1, through Node. Your phone gets the notes through the vault's own sync.
import { Plugin, Notice, PluginSettingTab, Setting, TFile, TFolder, FileSystemAdapter, AbstractInputSuggest, normalizePath } from 'obsidian'
import fs from 'fs'
import { sync, take, moveNotes, layoutOf, folderFor, notePath, vaultPath, onlyOurs, DEFAULTS } from './engine.js'
import { client, DATA } from './client.js'

const DAY = 864e5
// What a sync sent back to Bridge AI's project memory, in a few words.
const memorySaid = (m) => {
  if (!m) return ''
  const sent = (m.proposed || 0) + (m.ticked || 0)
  const out = sent ? `${sent} ${sent === 1 ? 'change' : 'changes'} to your memory sent to Bridge AI, to keep or drop there.` : ''
  const no = (m.refused || []).length
  return [out, no ? `${no} not taken: ${m.refused[0].why}` : ''].filter(Boolean).join(' ')
}
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '')

export default class BridgeAISync extends Plugin {
  async onload() {
    const saved = (await this.loadData()) || {}
    // (New here: subfolders and file names picked in this plugin's settings, which start as Bridge
    // AI's do. A vault it synced before 0.3.0 keeps them as Bridge AI has them.)
    this.settings = { ...DEFAULTS, own: !saved.settings, ...(saved.settings || {}) }
    this.state = saved.state || {}
    this.last = saved.last || null // { at, ok, error, wrote, updated, held: [paths], marked, failed: [], dictations }
    this.running = null
    this.bar = this.addStatusBarItem()
    this.bar.addClass('mod-clickable')
    this.registerDomEvent(this.bar, 'click', () => new Notice(this.said(), 8000))
    this.showStatus()
    this.addRibbonIcon('refresh-cw', 'Sync with Bridge AI', () => this.run({ asked: true }))
    this.addCommand({ id: 'sync-now', name: 'Sync now', callback: () => this.run({ asked: true }) })
    this.addCommand({ id: 'sync-every-note', name: 'Check every note again', callback: () => this.run({ asked: true, full: true }) })
    this.addCommand({
      id: 'take-bridge-ai-version', name: 'Take Bridge AI\'s version of this note',
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile()
        const front = f && this.app.metadataCache.getFileCache(f)?.frontmatter
        if (!front || String(front.source) !== 'bridge-ai' || front.bridge_kept) return false
        if (!checking) this.takeVersion(f.path)
        return true
      },
    })
    // Obsidian's command line (1.12.2 and later): `obsidian bridge-ai-sync:sync` syncs and says how
    // it went, `obsidian bridge-ai-sync:status` says how the last sync went. So an agent can sync
    // before it reads the notes. An older Obsidian has none of this, and goes without.
    if (typeof this.registerCliHandler === 'function') {
      this.registerCliHandler('bridge-ai-sync:sync', 'Sync with Bridge AI now, and say how it went', { full: { description: 'Check every note again' } }, async (p) => { await this.run({ full: p.full === 'true' }); return this.said() })
      this.registerCliHandler('bridge-ai-sync:status', 'How the last sync with Bridge AI went', null, () => this.said())
    }
    this.addSettingTab(new SyncSettings(this.app, this))
    this.app.workspace.onLayoutReady(() => {
      if (this.settings.onStart) this.run()
      this.registerDomEvent(window, 'focus', () => { if (this.settings.onFocus && Date.now() - (Date.parse(this.last?.at || '') || 0) > 60_000) this.run() })
    })
    this.timer()
  }

  timer() {
    if (this.tick) window.clearInterval(this.tick)
    this.tick = null
    const min = Number(this.settings.minutes)
    if (min > 0) this.tick = this.registerInterval(window.setInterval(() => this.run(), Math.max(1, min) * 60_000))
  }
  async saveAll() { await this.saveData({ settings: this.settings, state: this.state, last: this.last }) }

  // The vault as the engine uses it.
  vault() {
    const { vault, metadataCache, fileManager, workspace } = this.app
    // (Links between notes and to pictures are written by the engine, from the vault's root, so a
    // note reads the same whichever notes are in the vault.)
    const file = (p) => { const f = vault.getAbstractFileByPath(normalizePath(p)); return f instanceof TFile ? f : null }
    const folder = async (p) => {
      const parts = normalizePath(p).split('/').slice(0, -1)
      for (let i = 1; i <= parts.length; i++) {
        const d = parts.slice(0, i).join('/')
        if (d && !(vault.getAbstractFileByPath(d) instanceof TFolder)) await vault.createFolder(d).catch(() => {})
      }
    }
    // The notes something of yours links to (another note, a canvas, your text in one of Bridge AI's),
    // as they are before a move: Obsidian moves those, and says so for each; the rest move quietly.
    let linked = null
    const yours = async () => {
      const out = new Set()
      for (const [src, to] of Object.entries(metadataCache.resolvedLinks)) {
        const f = file(src)
        const ours = f && String(metadataCache.getFileCache(f)?.frontmatter?.source) === 'bridge-ai' && onlyOurs(await vault.cachedRead(f))
        if (!ours) for (const p of Object.keys(to)) out.add(p)
      }
      return out
    }
    return {
      list: async () => vault.getMarkdownFiles().map((f) => ({ path: f.path, front: metadataCache.getFileCache(f)?.frontmatter || null })).filter((n) => n.front && String(n.front.source) === 'bridge-ai'),
      read: async (p) => { const f = file(p); return f ? vault.read(f) : null },
      write: async (p, text) => { const f = file(p); if (f) await vault.process(f, () => text); else { await folder(p); await vault.create(normalizePath(p), text) } },
      exists: async (p) => !!vault.getAbstractFileByPath(normalizePath(p)) || vault.adapter.exists(normalizePath(p)),
      rename: async (from, to, { quiet = false } = {}) => {
        const f = file(from)
        if (!f) return
        if (quiet) linked ||= await yours()
        await folder(to)
        if (quiet && !linked.has(f.path)) await vault.rename(f, normalizePath(to)); else await fileManager.renameFile(f, normalizePath(to))
      },
      writeBinary: async (p, bytes) => {
        const data = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
        const f = file(p)
        if (f) await vault.modifyBinary(f, data); else { await folder(p); await vault.createBinary(normalizePath(p), data) }
      },
      // Folders a move left empty, and the ones over them, gone; never the folders picked in Settings.
      // (Through Node: its rmdir refuses a folder with anything in it, a hidden file too, where
      // Obsidian's own takes what's in it as well or removes none.)
      tidy: async (dirs) => {
        if (!(vault.adapter instanceof FileSystemAdapter)) return
        const keep = new Set(['note', 'transcript', 'dictations', 'memory'].map((k) => folderFor(this.settings, k)))
        for (const dir of dirs.sort((a, b) => b.length - a.length)) {
          for (let d = dir; d && !keep.has(d); d = d.split('/').slice(0, -1).join('/')) {
            try { await fs.promises.rmdir(vault.adapter.getFullPath(normalizePath(d))) } catch (e) { if (e.code !== 'ENOENT') break }
          }
        }
      },
      attachment: (name, from) => fileManager.getAvailablePathForAttachment(name, from),
      // The note you have open in front of you: left for the next sync, so nothing you're typing is lost.
      busy: (p) => workspace.getActiveFile()?.path === normalizePath(p),
    }
  }
  vaultPath() { const a = this.app.vault.adapter; return a instanceof FileSystemAdapter ? a.getBasePath() : null }

  // One sync at a time. asked: you asked (a notice says how it went); otherwise the status bar does.
  run({ asked = false, full = false, move = false } = {}) {
    if (this.running) { if (asked) new Notice('Bridge AI Sync is syncing already.'); return this.running }
    this.running = this.syncOnce({ asked, full, move }).finally(() => { this.running = null })
    return this.running
  }
  async syncOnce({ asked, full, move }) {
    this.bar.setText('Bridge AI: syncing…')
    let bridge = null
    let r = null
    try {
      bridge = client(this.settings.dataFolder)
      // Once a day, every note looked at again, for what changed in Bridge AI without changing a
      // meeting (names fixed in Memory).
      const every = full || Date.now() - (Date.parse(this.state.full || '') || 0) > DAY
      const args = { client: bridge, vault: this.vault(), state: this.state, settings: { ...this.settings } }
      r = move ? await moveNotes(args) : await sync({ ...args, full: every })
      if (every) this.state.full = new Date().toISOString()
      this.last = { at: new Date().toISOString(), ok: !r.failed.length, error: r.failed.length ? `${r.failed[0].title}: ${r.failed[0].why}` : null, wrote: r.wrote, updated: r.updated, ...(move ? { moved: r.moved } : {}), held: r.held, marked: r.marked, failed: r.failed.slice(0, 20), dictations: r.dictations, memory: r.memory ? { wrote: r.memory.wrote || 0, proposed: r.memory.proposed || 0, ticked: r.memory.ticked || 0, refused: (r.memory.refused || []).slice(0, 10), off: !!r.memory.off } : null }
      // (The first time your memory is copied here, said once: where it is, and that it goes where
      // this vault syncs.)
      if (r.memory?.notice) { this.last.notice = r.memory.notice; new Notice(r.memory.notice, 12000) }
    } catch (e) {
      this.last = { ...(this.last || {}), moved: undefined, at: new Date().toISOString(), ok: false, error: e.message, kind: e.kind || null, wrote: 0, updated: 0, failed: [] }
    }
    // Bridge AI is told how it went (it shows it in its Settings and, while this vault gets your
    // meetings from here, leaves saving them here to this plugin).
    if (bridge) {
      const back = await bridge.report({ ok: this.last.ok, error: this.last.error, wrote: this.last.wrote, updated: this.last.updated, held: (this.last.held || []).length, marked: this.last.marked || 0, memory: this.last.memory?.wrote || 0, vault: this.vaultPath(), folder: this.settings.folder, layout: layoutOf(this.settings), version: this.manifest.version }).catch(() => null)
      if (back) this.last.sameVault = !!back.sameVault
    }
    await this.saveAll()
    this.showStatus()
    this.settingsTab?.refresh?.()
    if (asked) new Notice(this.said(), 6000)
  }

  // The status bar: when it last synced, what's waiting for you, or that it didn't work.
  showStatus() {
    const l = this.last
    if (!l) return this.bar.setText('Bridge AI: not synced yet')
    if (!l.ok) return this.bar.setText('Bridge AI: sync failed')
    const held = (l.held || []).length
    this.bar.setText(held ? `Bridge AI: ${held} ${held === 1 ? 'note waits' : 'notes wait'} for you` : `Bridge AI: synced ${new Date(l.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`)
  }
  said() {
    const l = this.last
    if (!l) return 'Bridge AI Sync hasn\'t synced yet.'
    if (!l.ok) return `Bridge AI Sync didn't work (${when(l.at)}): ${l.error}`
    const n = (l.wrote || 0) + (l.updated || 0)
    const held = (l.held || []).length
    const moved = l.moved == null ? '' : l.moved ? `${l.moved} ${l.moved === 1 ? 'note' : 'notes'} moved.` : 'Every note was already in its place.'
    return [`Synced with Bridge AI ${when(l.at)}.`, moved, n ? `${n} ${n === 1 ? 'note' : 'notes'} written or updated.` : 'Everything was up to date.',
      held ? `${held} ${held === 1 ? 'note was' : 'notes were'} left as you changed ${held === 1 ? 'it' : 'them'}: use "Take Bridge AI's version" on one to update it (yours is kept beside it).` : '',
      memorySaid(l.memory), l.notice || ''].filter(Boolean).join(' ')
  }

  async takeVersion(path) {
    try {
      const copy = await take({ client: client(this.settings.dataFolder), vault: this.vault(), state: this.state, settings: this.settings, file: path })
      if (this.last?.held) this.last.held = this.last.held.filter((p) => p !== path)
      await this.saveAll()
      this.showStatus()
      this.settingsTab?.refresh?.()
      new Notice(copy ? `Bridge AI's version is in. Yours is kept beside it, in ${copy}.` : 'Bridge AI\'s version is in.', 6000)
    } catch (e) { new Notice(`Couldn't take Bridge AI's version: ${e.message}`, 8000) }
  }
}

// The vault's folders, offered as you type one.
class FolderSuggest extends AbstractInputSuggest {
  constructor(app, input, pick) { super(app, input); this.pick = pick }
  getSuggestions(q) {
    const words = q.toLowerCase()
    return this.app.vault.getAllLoadedFiles().filter((f) => f instanceof TFolder && f.path && f.path !== '/' && f.path.toLowerCase().includes(words)).map((f) => f.path).sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, 30)
  }
  renderSuggestion(path, el) { el.setText(path) }
  selectSuggestion(path) { this.pick(path); this.close() }
}

const FOLDERS = 'Variables: {year} {month} {day} {quarter}. Leave it empty for none.'
const NAMES = 'Variables: {title} {date} {time} {year} {month} {day} {quarter}.'
class SyncSettings extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; plugin.settingsTab = this; this.typed = new Map(); this.hints = [] }
  refresh() { if (this.containerEl.isConnected && !this.typed.size && !this.containerEl.contains(activeDocument.activeElement?.closest?.('input'))) this.display() }
  hide() { this.commit() }
  // What's typed in a folder or a name counts once you leave the field (or close Settings), so a
  // sync in between never writes into half a name.
  async commit() {
    if (!this.typed.size) return
    for (const [k, set] of this.typed) set(this.plugin.settings, k)
    this.typed.clear()
    await this.plugin.saveAll()
  }
  // A field for a folder (offered from the vault's own) or for a pattern.
  field(el, key, { name, desc, placeholder, folder = false, empty = '' }) {
    const s = this.plugin.settings
    const setting = new Setting(el).setName(name).setDesc(desc)
    setting.addText((t) => {
      t.setPlaceholder(placeholder).setValue(s[key])
      const typed = (v) => { this.typed.set(key, (to) => { to[key] = (folder ? vaultPath(v) : v.trim()) || empty }); this.example() }
      t.onChange(typed)
      t.inputEl.addEventListener('blur', async () => { if (this.typed.has(key)) { await this.commit(); t.setValue(s[key]); this.example() } })
      if (key === 'dictationsFolder' || key === 'memoryFolder') this.hints.push([t, key.replace('Folder', '')])
      if (folder) new FolderSuggest(this.app, t.inputEl, (path) => { t.setValue(path); typed(path); this.commit() })
    })
    return setting
  }
  // Where today's meeting would go, with what's in the fields now.
  example() {
    const s = { ...this.plugin.settings }
    for (const [k, set] of this.typed) set(s, k)
    for (const [t, kind] of this.hints) t.setPlaceholder(folderFor({ ...s, [`${kind}Folder`]: '' }, kind))
    if (!this.exampleEl) return
    const l = layoutOf(s)
    const x = { title: 'Weekly sync', startedAt: Date.now() }
    const lines = ['note', 'transcript'].filter((k) => l.what === 'both' || l.what === k).map((k) => (l.own ? notePath(l, k, x) : `${folderFor(l, k)}/…`))
    this.exampleEl.setText(`${l.own ? 'A meeting today called Weekly sync goes in' : 'Notes go in'} ${[...new Set(lines)].join(' and ')}`)
  }
  display() {
    this.commit()
    const p = this.plugin
    const s = p.settings
    const el = this.containerEl
    el.empty()
    this.hints = []
    const save = async () => { await p.saveAll() }
    // How it's going, first: when it last synced, or why it didn't.
    const l = p.last
    const status = new Setting(el).setName('Last sync').setDesc(p.said())
    status.addButton((b) => b.setButtonText('Sync now').setCta().onClick(async () => { b.setDisabled(true); await p.run({ asked: true }); this.display() }))
    if (l && !l.ok && l.kind === 'off') el.createEl('p', { cls: 'setting-item-description', text: 'Bridge AI Sync needs Bridge AI on this computer, with Bridge AI Sync for Obsidian turned on in its Settings (Meetings & Voice › Meetings).' })
    if (l?.sameVault) el.createEl('p', { cls: 'setting-item-description', text: 'Bridge AI also saves your meetings as Markdown in this vault. While this plugin syncs, Bridge AI leaves saving them here to it, and notes it saved before are kept up to date here, not written twice. To stop Bridge AI saving them for good, turn off Save every meeting as Markdown in its Settings.' })
    for (const path of (l?.held || []).slice(0, 10)) {
      new Setting(el).setName(path).setDesc('You changed Bridge AI\'s part of this note, so it wasn\'t updated.')
        .addButton((b) => b.setButtonText('Open').onClick(() => p.app.workspace.openLinkText(path, '', false)))
        .addButton((b) => b.setButtonText('Take Bridge AI\'s version').onClick(async () => { await p.takeVersion(path); this.display() }))
    }
    for (const f of (l?.failed || []).slice(0, 5)) el.createEl('p', { cls: 'setting-item-description mod-warning', text: `${f.title}: ${f.why}` })

    // Where notes go: a folder each, and the subfolders and file names.
    new Setting(el).setName('Where notes go').setHeading()
    new Setting(el).setName('Subfolders and file names').setDesc(s.own ? 'Picked below, for this vault.' : 'As in Bridge AI: Settings › Meetings & Voice › Meetings › Save notes as Markdown. Choose Set here to pick them for this vault.')
      .addDropdown((d) => d.addOptions({ here: 'Set here', bridge: 'Same as in Bridge AI' }).setValue(s.own ? 'here' : 'bridge').onChange(async (v) => { s.own = v === 'here'; await save(); this.display() }))
    new Setting(el).setName('Notes to write').setDesc('For each meeting. Notes already here stay.')
      .addDropdown((d) => d.addOptions({ both: 'Meeting notes and transcripts', note: 'Meeting notes only', transcript: 'Transcripts only' }).setValue(s.what).onChange(async (v) => { s.what = v; await save(); this.display() }))
    new Setting(el).setName('Meeting notes').setHeading()
    this.field(el, 'folder', { name: 'Folder', desc: 'The vault folder where meeting notes go.', placeholder: DEFAULTS.folder, folder: true, empty: DEFAULTS.folder })
    if (s.own) {
      this.field(el, 'noteSub', { name: 'Subfolders', desc: FOLDERS, placeholder: 'None' })
      this.field(el, 'noteName', { name: 'File name', desc: NAMES, placeholder: DEFAULTS.noteName, empty: DEFAULTS.noteName })
    }
    new Setting(el).setName('Transcripts').setHeading()
    this.field(el, 'transcriptFolder', { name: 'Folder', desc: 'The vault folder where transcripts go. Leave it empty to keep them with the meeting notes.', placeholder: 'With the meeting notes', folder: true })
    if (s.own) {
      this.field(el, 'transcriptSub', { name: 'Subfolders', desc: FOLDERS, placeholder: 'None' })
      this.field(el, 'transcriptName', { name: 'File name', desc: NAMES, placeholder: DEFAULTS.transcriptName, empty: DEFAULTS.transcriptName })
    }
    this.exampleEl = el.createEl('p', { cls: 'setting-item-description' })
    this.example()
    new Setting(el).setName('Move the notes already here').setDesc('A change above is for new notes. This moves the ones this plugin wrote to match, with links to them kept. Notes you moved yourself stay where you put them. If Obsidian asks about updating links, choose to always update.')
      .addButton((b) => b.setButtonText('Move notes').onClick(async () => { b.setDisabled(true); await this.commit(); await p.run({ asked: true, move: true }); this.display() }))

    new Setting(el).setName('More to sync').setHeading()
    new Setting(el).setName('Pictures from the screen').setDesc('Saved where Obsidian puts attachments, and shown in the note.')
      .addToggle((t) => t.setValue(s.pictures).onChange(async (v) => { s.pictures = v; await save() }))
    new Setting(el).setName('Dictations').setDesc(l?.dictations === false ? 'Bridge AI doesn\'t share your dictations with this plugin. To have them, turn on Your dictations too under Bridge AI Sync for Obsidian in Bridge AI\'s Settings.' : 'A note a day.')
      .addToggle((t) => t.setValue(s.dictations).onChange(async (v) => { s.dictations = v; await save(); this.display() }))
    if (s.dictations && l?.dictations !== false) this.field(el, 'dictationsFolder', { name: 'Dictations folder', desc: 'Leave it empty for a Dictations folder with the meeting notes.', placeholder: folderFor({ ...s, dictationsFolder: '' }, 'dictations'), folder: true })
    // (Only where there's memory to copy: an older Bridge AI has none, and it can be off there.)
    if (l?.memory && !l.memory.off) this.field(el, 'memoryFolder', { name: 'Project memory folder', desc: 'Leave it empty for a Memory folder with the meeting notes.', placeholder: folderFor({ ...s, memoryFolder: '' }, 'memory'), folder: true })

    new Setting(el).setName('When it syncs').setHeading()
    new Setting(el).setName('Sync every').setDesc('Minutes between syncs. Only when asked: when Obsidian starts, when you come back to it, and Sync now.')
      .addDropdown((d) => d.addOptions({ 0: 'Only when asked', 1: '1 minute', 5: '5 minutes', 15: '15 minutes', 60: '1 hour' }).setValue(String(s.minutes)).onChange(async (v) => { s.minutes = Number(v); await save(); p.timer() }))
    new Setting(el).setName('Sync when Obsidian starts').addToggle((t) => t.setValue(s.onStart).onChange(async (v) => { s.onStart = v; await save() }))
    new Setting(el).setName('Sync when you come back to Obsidian').addToggle((t) => t.setValue(s.onFocus).onChange(async (v) => { s.onFocus = v; await save() }))
    new Setting(el).setName('Your edits').setHeading()
    el.createEl('p', { cls: 'setting-item-description', text: 'What you write or tick in meeting notes stays in Obsidian. Write outside the lines marked bridge-ai and nothing you write is touched. A note whose Bridge AI part you changed waits for you, and taking Bridge AI\'s version keeps yours beside it. No note is ever deleted: a meeting deleted in Bridge AI leaves its note, marked.' })
    if (l?.memory && !l.memory.off) el.createEl('p', { cls: 'setting-item-description', text: 'Your project memory is here too. A change you make in a memory note\'s Bridge AI part, or an open item you tick (on a project\'s page or in a meeting\'s note), goes back to Bridge AI once, as a proposal you keep or drop there. A new note you make here isn\'t read.' })
    new Setting(el).setName('Advanced').setHeading()
    new Setting(el).setName('Bridge AI\'s data folder').setDesc(`Only if Bridge AI keeps its data somewhere else (BRIDGE_HOME). The plugin reads obsidian-sync.json there, and nothing else. Empty: ${DATA}.`)
      .addText((t) => t.setPlaceholder(DATA).setValue(s.dataFolder).onChange(async (v) => { s.dataFolder = v.trim(); await save() }))
  }
}

# Bridge AI Sync

Your [Bridge AI](https://boldbridge.ai) meetings in your Obsidian vault: the summary with its decisions and action items, your own notes, the transcript, pictures from the screen, and (if you like) your dictations, a note a day. With Bridge AI 3.31 or later, your projects' memory too: the notes you kept, with people and decisions. New and changed meetings arrive as they're made, and nothing you write in a note is ever lost.

Desktop only (macOS, Windows and Linux), with Bridge AI on the same computer.

## Install

1. In Bridge AI, turn on **Settings › Meetings & Voice › Meetings › Bridge AI Sync for Obsidian**. Turn on **Your dictations too** there if you want them.
2. In Obsidian, open **Settings › Community plugins › Browse**, search for **Bridge AI Sync**, install it and turn it on.

Two other ways to add it:
- **By hand:** from the [latest release](https://github.com/boldbridgeai/bridge-ai-sync/releases/latest), download `main.js` and `manifest.json` into a folder named `bridge-ai-sync` in your vault's `.obsidian/plugins/` folder (make the folders if they aren't there). In Obsidian, open **Settings › Community plugins**, turn community plugins on if they're off, and turn on **Bridge AI Sync** (choose the refresh button if it isn't listed yet).
- **With BRAT:** install the BRAT plugin from Community plugins, choose **Add beta plugin**, enter `boldbridgeai/bridge-ai-sync`, then turn on **Bridge AI Sync**. BRAT keeps it up to date.

That's all: it finds Bridge AI by itself and syncs when Obsidian starts, every 5 minutes, when you come back to Obsidian, and when you choose **Sync now** (the ribbon's sync button, or the command). The status bar says when it last synced; click it to see what it did, or why it didn't.

With Obsidian's command line (Obsidian 1.12.2 or later), `obsidian bridge-ai-sync:sync` syncs and says how it went, and `obsidian bridge-ai-sync:status` says how the last sync went: handy for an agent that's about to read your meeting notes.

## What you get

- **A note for each meeting, and its transcript**, linked to each other, in the folders and under the names you pick ([below](#where-notes-go)).
- **Properties**: the meeting's id, title, date, length, kind, who was invited, `people` and `projects` as `[[links]]` (so each person's note gathers their meetings), and `tags`.
- **Action items as tasks** (`- [ ] Priya: send the deck`), ticked where you ticked them in Bridge AI.
- **Pictures from the screen**, saved where Obsidian puts your attachments.
- **Dictations**, a note a day in a `Dictations` folder (or one you pick), each with its time and the app or agent it went to.
- **Project memory** (Bridge AI 3.31 or later), in a `Memory` folder (or one you pick): a page for each project with its open items as tasks, a note for each memory note you kept, a note for each person and organization, and `Decisions.base`, a table of your decisions. Only notes you kept, never what still waits for your answer in Bridge AI. To leave it out, turn off **Memory in your vault** under Bridge AI Sync for Obsidian in Bridge AI's Settings.

## Where notes go

In this plugin's settings, for meeting notes and for transcripts:

| | Meeting notes, to start with | Transcripts, to start with |
|---|---|---|
| **Folder** | `Bridge AI` | with the meeting notes |
| **Subfolders** | `{year}/{month}/{day}` | `{year}/{month}/{day}` |
| **File name** | `{title}-summary` | `{title}-transcript` |

- **Variables:** `{year}` `{month}` `{day}` `{quarter}`, and in file names `{title}` `{date}` `{time}` too. Leave Subfolders empty for none.
- **Subfolders and file names** can also be **Same as in Bridge AI**, which uses its **Save notes as Markdown** settings. A vault that synced before 0.3.0 starts with that; choose **Set here** to pick them for the vault.
- **Notes to write:** meeting notes and transcripts, or only one of them.
- **Dictations** and **project memory** each have a folder too.
- **Notes already in the vault** stay where they are when you change any of this. **Move notes** moves the ones this plugin wrote to match, with links to them kept, and removes the folders that leaves empty. Notes you moved yourself stay where you put them.
- **A name that's taken** (two meetings with one name on one day, or a file of yours) is never written over: the new note is `… 2`.

## Your edits

- Bridge AI's part of a note sits between `%% bridge-ai %%` and `%% /bridge-ai %%` (comments, hidden when you read the note). **Write above or below them and nothing you write is ever touched.** Properties you add stay too, and tags you add are kept beside Bridge AI's.
- **Tick a task** and it stays ticked when the meeting changes.
- **Change Bridge AI's part** and that note isn't updated any more: it's marked `bridge_update: waiting` and the status bar says so. Run **Take Bridge AI's version of this note** (or the button in this plugin's settings) when you want the update: your version is kept beside it first, as `… (your edits).md`. Neither is lost.
- **Move or rename a note** and it's updated where you put it, never written twice. A note still where the plugin put it moves when the meeting's name or date changes, with links to it kept.
- **A meeting deleted in Bridge AI** leaves its notes where they are, marked `bridge_deleted` (or `bridge_merged` when it was merged into another). This plugin never deletes a note.
- **What you write in a meeting's or a day's note stays in Obsidian.** The one exception is an action item you tick, below.
- **Changes to your project memory go back to Bridge AI, as proposals.** Change Bridge AI's part of a memory note, or tick an open item on a project's page or an action item in a meeting's note, and it's sent once to Bridge AI on this computer, where you keep it or drop it. Nothing in Bridge AI changes until you do. A new note you make in the memory folder isn't read. With **Memory in your vault** off, nothing goes back.

If Bridge AI also saves meetings as Markdown into this vault, this plugin takes those notes over (found by their `meeting_id`, not written again) and Bridge AI leaves saving there to it.

## What it reads and where it connects

- **One file outside your vault:** `obsidian-sync.json` in Bridge AI's data folder (`~/.bridge-ai`, or the folder set under **Bridge AI's data folder**). Bridge AI writes it, readable by you only, when you turn Bridge AI Sync on: Bridge AI's address on this computer and a key that can read your meetings' notes, your dictations if you share them and your kept project memory, propose changes to that memory, and say how a sync went. It can do nothing else in Bridge AI. It's read again for each sync and **never stored in your vault**, so a vault you sync or push to git never holds it. Turn Bridge AI Sync off in Bridge AI and the file and the key are gone.
- **Only `127.0.0.1`.** It talks to Bridge AI on this computer and to nothing else: no other network requests, no telemetry. An address anywhere else in that file is refused before anything is sent.
- **Only this vault.** It writes notes and pictures into the folders you pick and Obsidian's attachment folder. Its own settings and what it last wrote of each meeting (no notes, no key) are in this plugin's `data.json`.

Bridge AI counts, without any of their content, how many syncs worked or didn't and how many notes they wrote, in its weekly usage stats, which you can turn off in Bridge AI.

## When it doesn't sync

It says why, in the status bar (click it) and in this plugin's settings:

- **Bridge AI isn't running on this computer:** open it, and your notes sync again by themselves.
- **Bridge AI Sync isn't turned on in Bridge AI:** turn it on in Bridge AI's Settings, as in step 1.
- **Bridge AI didn't take the plugin's key:** turn Bridge AI Sync off and on again in Bridge AI.
- **This Bridge AI doesn't have Bridge AI Sync yet:** update Bridge AI.
- A meeting that couldn't be written is named, with why, and the rest still sync.

## Building it

This plugin lives in the [Bridge AI repository](https://github.com/boldbridgeai/bridge) (`obsidian-plugin/`), beside the code it shares with Bridge AI's own Markdown export (`shared/notesync.js`).

```bash
npm ci
npm run build     # main.js
npm run dev       # built again on each change
```

Copy `main.js` and `manifest.json` into `<your vault>/.obsidian/plugins/bridge-ai-sync/` to try a build. Its tests run with Bridge AI's: `npm test -- obsidian-sync` in the repository's root.

To release: `npm version <x.y.z>` here updates `manifest.json` and `versions.json`; `node scripts/standalone.mjs <folder>` writes the plugin's own repository (the one Obsidian's plugin list reads), where pushing the tag `<x.y.z>` builds and publishes the release.

Apache-2.0.

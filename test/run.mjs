#!/usr/bin/env node
// Runs Bridge AI's tests: npm test (the ones for what you changed), npm test -- --all, or by name.
//   node test/run.mjs                       the tests for the files changed since the last commit
//   node test/run.mjs --base origin/main    ... and the ones changed since origin/main
//   node test/run.mjs --all                 every test
//   node test/run.mjs --list [--base X]     which tests would run, as JSON ({ names, browser }),
//                                           running none (CI asks before it sets anything up)
//   node test/run.mjs meetings-ui app-ui    just these
//   --lanes N     how many at once (default 3; each has its own server and port)
//   --browser webkit|chromium|both          which engine the app's tests run in (default chromium)
//   --no-retry    report a failure straight away instead of running it once more on its own
//   --browser-only   only the tests that run in a browser (CI's WebKit machines, and Linux's in
//                    Chromium)
//   --no-browser     only the tests that run in no browser (CI's macOS machine for them)
//   --clean       only end what an earlier run that was itself killed left running (each run does
//                 this first; lib/leftovers.mjs), and say so
//   --shard I/N   the I-th of N shares of those tests, each about as long (CI splits them across
//                 machines)
// The app is built first when its source is newer than the build. A test that fails, then passes
// on its own, is reported as flaky rather than failed. A test named in test/quarantine.json (one
// that fails now and then for reasons not yet fixed, with the board item fixing it) is reported when
// it fails, and doesn't fail the run: a flaky test never holds a release. Logs and pictures go in
// test/.out.
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ROOT, OUT, stopTree } from './lib/harness.mjs'
import { runnerChange, shareOf, pick as pickFor } from './lib/scope.mjs'
import { startRun, sweep, tally, computer, programs } from './lib/leftovers.mjs'

// Each test, what it needs built, and the files it covers (a change to one of them runs it).
// uses: for a test that opens much of the app, the files it opens; it covers them and every file
// they import (as the build bundles them), not all of src/. alone: it measures how quick things
// are, so it runs with no other test beside it.
const SUITES = [
  { name: 'server', build: null, covers: [/^server\//, /^shared\//, /^desktop\/stage\.js$/, /^src\/(models|recommended|tools|textkit)\.js$/, /^scripts\/(start|cli)\.js$/] },
  // The release's smoke test of each built app (scripts/smoke.js), against this checkout's server.
  { name: 'smoke', build: 'dist', covers: [/^scripts\/(smoke\.js|smokevoice\.mjs|tinyvoice\.mjs)$/, /^server\/(index|apiauth|apitoken|guard|setup|attach|terminal|tts-worker)\.js$/] },
  { name: 'relay-signin', build: null, covers: [/^server\/(relay|agents|nodejs|paths)\.js$/] },
  // From an issue to merged (server/issues.js): issues, an agent on one, Fix the checks, review
  // comments back to the agent, a reply and a merge, with a stand-in GitHub CLI; and the view on a
  // computer and a phone.
  { name: 'issues-api', build: null, minutes: 6, covers: [/^server\/(issues|pr|worktrees|machines|index)\.js$/, /^test\/stand-ins\/(gh|claude)\.cjs$/] },
  // Conductor's setup, as it is (server/conductor.js): its files, the OK, setup, Run and archive with
  // stand-in scripts, the variables and ports, refusals, and its worktrees as spaces; and the app's side.
  // Bridge AI's own git never runs what a repository's settings name (server/gitsafe.js): every place
  // it runs git by itself, with repositories whose settings name a program for each way git runs one,
  // and the Changes tab saying what it didn't read and why.
  { name: 'git-safe', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(gitsafe|gitready|places|files|worktrees|conductor|dictation|handoff|mentions|boards|issues|pr|botchanges|botwrite)\.js$/, /^src\/components\/Files\.jsx$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'conductor', build: null, minutes: 4, covers: [/^server\/(conductor|worktrees|botenv|index)\.js$/, /^server\/runtime\/spawn\.js$/, /^test\/stand-ins\/claude\.cjs$/] },
  // Subagents on your other agents (server/multisubagent.js, subagentmcp.js), from the security review
  // of #506: what's approved in advance and what waits for a person, git in a copy, which agents can
  // be workers, the lineup and each attachment's key, apply, cleanup, Stop and limits, the MCP
  // server's instructions and tools; with the stand-in Claude Code. And the app's side and the
  // routes held to a person (multi-subagents-ui).
  { name: 'multi-subagents', build: null, covers: [/^server\/(multisubagent|agentcopy|agentlimits|subagentmcp|agents|gitsafe|apiauth|usagelog|search|paths)\.js$/, /^server\/runtime\/builtin\.js$/, /^test\/stand-ins\/(claude|codex)\.cjs$/] },
  { name: 'multi-subagents-ui', build: 'dist', browser: true, minutes: 9, covers: [/^server\/(multisubagent|subagentmcp|index|apiauth)\.js$/, /^src\/components\/(Subagents|SubagentModelsPicker|ModelChip|Console|Home|NewAgent)\.jsx$/, /^src\/components\/picker\/(ChatOpen|ModelSelect|ModelPicker)\.jsx$/, /^src\/components\/subagents\.css$/, /^src\/styles\.css$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'conductor-ui', build: 'dist', browser: true, minutes: 4, covers: [/^server\/conductor\.js$/, /^src\/components\/(Conductor|Preview|Home|NewAgent|Rail|Console)\.jsx$/, /^src\/components\/conductor\.css$/, /^src\/App\.jsx$/] },
  { name: 'issues-ui', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(issues|pr|worktrees)\.js$/, /^src\/components\/(Issues|Board|Files|Icon)\.jsx$/, /^src\/components\/issues\.css$/, /^src\/(App|lazy)\.jsx$/, /^src\/(pwa|issuesLink)\.js$/, /^test\/stand-ins\/gh\.cjs$/] },
  { name: 'meetings-api', build: null, covers: [/^server\/(meetings|meetwork|meetmemory|speech|calendar|doctext|index|pr|chieftasks|worktrees)\.js$/, /^shared\/projectspace\.js$/, /^test\/lib\/askers\.mjs$/] },
  // A meeting stopped by a full disk stays stopped, said once, until there's room (no browser).
  { name: 'meeting-disk-full', build: null, covers: [/^server\/(meetings|diskroom)\.js$/, /^test\/stand-ins\/disk\.mjs$/] },
  { name: 'studio', build: 'dist', browser: true, covers: [/^server\/(studio|studioapps|files|office|index|frames|builtpage)\.js$/, /^src\/frameurl\.js$/, /^src\/components\/studio\//, /^src\/components\/files\/(Explorer|Sidebar|fsapi)\.jsx?$/, /^src\/(App|lazy)\.jsx$/, /^src\/components\/(Files|Rail)\.jsx$/] },
  // The desktop app's gate in real Electron: what answers at its address, its aliases, WebSockets, a frame sending the page away.
  { name: 'app-gate', build: null, minutes: 2, covers: [/^native\/bridgelauncher\.c$/, /^desktop\/(main|serverkeep|servergate|startgate|rootlist|codesig|serverflags|after-pack|launcher|notarize-app|floatshare|stage|senders|windowauth|apitoken|preload|cacerts)\.js$/, /^server\/(lockdown|netcerts|whoelse|ccusage|signhelper|appkeys|paths|fixes|updates)\.js$/, /^server\/runtime\/(hostlink|spawn)\.js$/, /^install\.(sh|ps1)$/, /^desktop\/package\.json$/, /^test\/stand-ins\/gate-windows\.cjs$/, /^src\/components\/Preview\.jsx$/] },
  // The desktop app's server, one at a time and its page back, whatever dies when (no Electron, no browser).
  { name: 'server-keep', build: null, minutes: 3, covers: [/^desktop\/(serverkeep|main|servergate|ownline|apitoken|windowauth|splash|crashes|rootlist|serverflags)\.js$/, /^test\/stand-ins\/(kept-server|packed-main|squat)\.cjs$/] },
  { name: 'sign-security', build: null, minutes: 3, covers: [/^server\/(signing|signstore|signauth|signphone|signhelper|windowkey|appkeys|relayproof|relay|inbox|studio|backup|index|push|apiauth|apitoken)\.js$/, /^native\/bridgesign\.(swift|plist)$/, /^scripts\/calltap\.js$/, /^desktop\/(main|serverkeep|windowauth|serverflags|servergate|ownline|apitoken|senders|screenpick)\.js$/, /^test\/stand-ins\/(bridgesign\.cjs|relay\.mjs)$/, /^test\/lib\/linkclient\.mjs$/] },
  { name: 'studio-place', build: 'dist', browser: true, covers: [/^src\/components\/(Solo\.jsx|windows\.js)$/, /^src\/App\.jsx$/, /^src\/components\/studio\/(place|focus)\.js$/, /^src\/components\/studio\/(Studio|pdf\/PdfView)\.jsx$/, /^src\/components\/studio\/editors\//] },
  { name: 'studio-pdf', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(signing|signstore|signauth|signphone|signhelper|windowkey|appkeys|studio|files|index|push|apiauth|backup)\.js$/, /^desktop\/windowauth\.js$/, /^shared\/(signmarks|places)\.js$/, /^src\/components\/studio\/(pdf\/|Studio\.jsx$|focus\.js$)/, /^src\/components\/settings\/(About|Studio|BackUp)\.jsx$/, /^src\/(trials|pwa|api)\.js$/, /^src\/components\/Icon\.jsx$/, /^native\/bridgesign\.(swift|plist)$/, /^scripts\/calltap\.js$/, /^test\/stand-ins\/(model\.mjs|bridgesign\.cjs|relay\.mjs)$/] },
  { name: 'studio-docs', build: 'dist', browser: true, covers: [/^server\/(studio|studiofound|studioapps|files|index|chatmodels)\.js$/, /^src\/components\/studio\/(Studio|HomeFiles|ooxml|wordschema|docview|doctools|search|keys|files|focus)\.jsx?$/, /^src\/components\/studio\/(doc|home|studio)\.css$/, /^src\/components\/studio\/editors\/DocEditor\.jsx$/, /^src\/components\/files\/(Explorer|Sidebar|fsapi)\.jsx?$/, /^test\/lib\/wordfile\.mjs$/] },
  { name: 'studio-comments', build: 'dist', browser: true, covers: [/^server\/(studio|index|commentassist)\.js$/, /^src\/components\/studio\/(ooxml|wordschema|docview|doctools|wordcomments|doccomments|sheetcomments|deckcomments|xlsxbook|pptxdoc)\.jsx?$/, /^src\/components\/studio\/(doc|threads)\.css$/, /^src\/components\/studio\/editors\/(DocEditor|SheetEditor|SlidesEditor)\.jsx$/, /^src\/trials\.js$/, /^test\/lib\/(wordfile|sheetfile|deckfile)\.mjs$/, /^test\/stand-ins\/model\.mjs$/] },
  { name: 'studio-writing', build: 'dist', browser: true, covers: [/^server\/studio\.js$/, /^src\/components\/studio\/(Studio|ooxml|wordschema|docview|doctools|search|keys|files|paste|docx|focus)\.jsx?$/, /^src\/components\/studio\/doc\.css$/, /^src\/components\/studio\/editors\/DocEditor\.jsx$/, /^test\/lib\/wordfile\.mjs$/] },
  { name: 'studio-xlsx', build: null, covers: [/^src\/components\/studio\/(xlsxbook|xlsx)\.js$/, /^test\/lib\/sheetfile\.mjs$/] },
  { name: 'studio-sheets', build: 'dist', browser: true, covers: [/^src\/components\/studio\/(xlsx|csv|sheetkeys|sheetcells|focus)\.js$/, /^src\/components\/studio\/(sheetchart\.jsx|sheet\.css|editors\/SheetEditor\.jsx)$/, /^src\/App\.jsx$/] },
  { name: 'studio-deck', build: 'dist', browser: true, covers: [/^server\/(studio|index)\.js$/, /^src\/components\/studio\/(deck\.js|deck\.css|pptx\.js|pptxdoc\.js|pptxdraw\.js|pptxtext\.js|packs\.jsx|doctools\.jsx|doc\.css|Studio\.jsx|focus\.js)$/, /^src\/components\/studio\/editors\/(Deck|Slides)/, /^test\/lib\/deckfile\.mjs$/, /^test\/stand-ins\/model\.mjs$/] },
  { name: 'studio-big', build: 'dist', browser: true, covers: [/^server\/(studio|studioparts|zip|explorer|files|index)\.js$/, /^shared\/(imagesize|lockfile)\.js$/, /^src\/components\/studio\/(Studio\.jsx|files\.js|pptxdoc\.js|pptxdraw\.js|ooxml\.js|wordschema\.js|pdf\/pdfjs\.js|pdf\/PdfView\.jsx)$/, /^src\/components\/studio\/editors\/(Slides|Doc)Editor\.jsx$/, /^src\/components\/files\/(names|views)\.jsx$/, /^test\/lib\/(bigdeck|deckfile)\.mjs$/] },
  { name: 'studio-gone', build: 'dist', browser: true, covers: [/^server\/(studio|studioparts|files|index)\.js$/, /^src\/components\/studio\/(Studio\.jsx|files\.js|studio\.css)$/, /^test\/lib\/bigdeck\.mjs$/] },
  { name: 'studio-unsaved', build: 'dist', browser: true, minutes: 6, covers: [/^server\/(studio|index)\.js$/, /^src\/busy\.js$/, /^src\/components\/studio\/(Studio\.jsx|files\.js|kept\.js)$/, /^src\/components\/studio\/editors\//, /^src\/components\/Files\.jsx$/, /^src\/components\/whiteboard\/Whiteboard\.jsx$/] },
  { name: 'studio-deck-looks', build: 'dist', browser: true, covers: [/^src\/components\/studio\/(deck\.js|deck\.css|pptx\.js|pptxdoc\.js|pptxdraw\.js|Studio\.jsx)$/, /^src\/components\/studio\/editors\/(Deck|Slides)/, /^test\/lib\/bgdecks\.mjs$/] },
  // Your notes in Obsidian: Save's notes settled without losing your edits, dictations a note a day,
  // and Bridge AI Sync (its key, its routes and the plugin's own sync), in folders standing in for vaults.
  { name: 'obsidian-sync', build: null, covers: [/^server\/(meetings|dictnotes|dictations|obsidian|memvault|apiauth|meetwork|index)\.js$/, /^shared\/(notesync|places)\.js$/, /^obsidian-plugin\//] },
  { name: 'meetings-limit', build: null, covers: [/^server\/(meetings|consult|accounts|chatmodels)\.js$/, /^shared\/(limitreset|router)\.js$/, /^test\/stand-ins\/claude\.cjs$/] },
  // A long meeting stays light: alone, as perf, since it measures.
  { name: 'meeting-long', build: 'dist', browser: true, alone: true, covers: [/^server\/(meetings|voices|livewords|strain|perf)\.js$/, /^src\/components\/meetings\/(Meetings|recording|FloatCard|recorder|meetingpoll)\.jsx?$/, /^src\/components\/meetings\/meetings\.css$/, /^shared\/listdelta\.js$/, /^desktop\/strain\.js$/] },
  // (Its last part, left open all day: idle, with no window and no agent working, it wakes and uses next
  // to nothing; and models let go of their memory after the idle time.)
  { name: 'perf', build: 'dist', browser: true, alone: true, covers: [/^server\//, /^desktop\/(main|footprint)\.js$/, /^test\/stand-ins\/(wakes\.mjs|llama-server\.mjs|sherpa\.cjs)$/], uses: ['src/main.jsx', 'src/components/Terminal.jsx', 'src/components/Terminals.jsx', 'src/components/ShellTab.jsx'] },
  // What Bridge AI uses of this computer (Settings › About & Updates), models letting go when idle,
  // less on battery, and the desktop app's side of it with Electron stood in for.
  { name: 'what-uses', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(footprint|letgo|power|llm|asr|asr-worker|voicespeak|speech|voice|chatagent|counts|meetings|calls|index)\.js$/, /^desktop\/(footprint|main)\.js$/, /^src\/components\/settings\/(Uses\.jsx|uses\.css|About\.jsx|General\.jsx)$/, /^src\/components\/(ModelLoading\.jsx|modelLoading\.css|Icon\.jsx)$/, /^src\/(api|App)\.jsx?$/, /^src\/dictation\/(controller\.js|Pill\.jsx|Hud\.jsx)$/, /^test\/stand-ins\/(llama-server\.mjs|sherpa\.cjs)$/] },
  // Light as load comes in (more agents, at work, more windows, a phone): alone, as perf, since it measures.
  { name: 'perf-load', build: 'dist', browser: true, alone: true, minutes: 10, covers: [/^server\/(transcripts|perf|agentmap|subagents|home|logread|index)\.js$/, /^server\/runtime\/(builtin|ptyhost|hostlink|screen)\.js$/, /^src\/(App\.jsx|api\.js|styles\.css)$/, /^src\/components\/(Console|Board|Rail|NeedsHome|NeedsYou|AgentMap|Icon|TabStrip)\.jsx$/, /^src\/components\/(needshome|needsyou|agentmap|tabstrip)\.css$/, /^test\/stand-ins\/(load|claude)\.cjs$/, /^test\/stand-ins\/relay\.mjs$/] },
  { name: 'meeting-choice', build: 'dist', browser: true, covers: [/^shared\/capture\.js$/, /^server\/(calls|callevent|index)\.js$/, /^src\/components\/meetings\/(choice|recording|FloatCard|Meetings)\.jsx$/, /^src\/components\/settings\/Meetings\.jsx$/, /^desktop\/(main|menubar)\.js$/] },
  { name: 'call-event', build: 'dist', browser: true, covers: [/^server\/(callevent|calls|calendar|meetings|index)\.js$/, /^src\/components\/(Console|Agenda|CalendarView)\.jsx$/, /^src\/components\/meetings\/(Meetings|recording|FloatCard|cardparts)\.jsx$/, /^src\/components\/meetings\/callevent\.js$/, /^server\/runtime\/builtin\.js$/, /^native\/callwatch\.swift$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'calendar', build: 'dist', browser: true, covers: [/^server\/(calendar|meetprep|meetwork|meetinsights|mail|home|chieftasks|openin|index)\.js$/, /^src\/components\/(CalendarView|Agenda|NeedsHome|Dock)\.jsx$/, /^src\/components\/openin\.js$/, /^test\/stand-ins\/mailbox\.mjs$/, /^src\/components\/meetings\/(prep|FloatCard|invite)\.(jsx|css)$/, /^src\/components\/memory\/open\.js$/, /^src\/styles\.css$/, /^src\/i18n\/[\w-]+\.json$/, /^native\/bridgecal\.swift$/, /^test\/stand-ins\/model\.mjs$/] },
  { name: 'memory', build: 'dist', browser: true, covers: [/^server\/(meetmemory|memoryview|meetings|meetinsights|dictations|dictation|chief|index)\.js$/, /^src\/components\/memory\//, /^src\/components\/meetings\/(tools|Meetings)\.jsx$/, /^src\/components\/dictations\/(Dictations|shared)\.jsx$/, /^src\/components\/dictations\/dictations\.css$/, /^src\/components\/settings\/Meetings\.jsx$/, /^src\/components\/(Rail|Settings)\.jsx$/, /^src\/(trials|App|lazy)\.jsx?$/, /^chief\/INSTRUCTIONS\.md$/, /^test\/stand-ins\/model\.mjs$/] },
  // Bridge AI's manual: up to date with README.md and the words in Settings (the check a release runs
  // too), and inside the app for Chief of Staff and your agents (agents-manual-ui: Help, and Memory's
  // Pointers; bots-pointers: what a bot is given).
  { name: 'manual', build: null, covers: [/^shared\/(manual\.md|manualparse\.js|places\.js)$/, /^scripts\/(manual|release)\.js$/, /^README\.md$/, /^src\/components\/Settings\.jsx$/, /^src\/components\/settings\/search\.js$/, /^src\/trials\.js$/, /^server\/(manual|agentnote|pointers|chief|index)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^chief\/(INSTRUCTIONS\.md|bin\/bridge)$/, /^test\/stand-ins\/helper-claude\.cjs$/] },
  // What "that" means: the list, what agents add and read.
  { name: 'pointers', build: null, covers: [/^server\/(pointers|index)\.js$/, /^chief\/bin\/bridge$/] },
  { name: 'agent-memory', build: null, covers: [/^server\/(agentmemory|agentnote|apiauth|apitoken|projmemory|transcripts|index)\.js$/, /^server\/agentcli\.mjs$/, /^server\/runtime\/(builtin|herdr|origin)\.js$/, /^server\/skills\//, /^test\/stand-ins\/helper-claude\.cjs$/] },
  { name: 'project-memory', build: null, covers: [/^server\/(projmemory|projects|meetmemory|apiauth|backup|pointers|meetitems|botattach|index)\.js$/] },
  { name: 'meeting-memory', build: 'dist', browser: true, covers: [/^server\/(projmemory|meetings|meetwork|projects|index)\.js$/, /^src\/components\/meetings\/(Meetings|recording)\.jsx$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/components\/memory\/open\.js$/, /^test\/stand-ins\/model\.mjs$/] },
  // Project memory on the page and the phone: To Keep, a project's notes, Used N memories, Needs You.
  { name: 'memory-projects', build: 'dist', browser: true, minutes: 5, covers: [/^server\/(projmemory|memoryview|memtidy|needsyou|chatagent|projects|apiauth|windowkey|index)\.js$/, /^src\/components\/memory\//, /^src\/components\/(NeedsYou|Console|Rail)\.jsx$/, /^src\/components\/needsyou\.css$/, /^src\/api\.js$/, /^test\/lib\/harness\.mjs$/] },
  { name: 'memory-tidy', build: null, covers: [/^server\/(memtidy|projmemory|meetings|power|index)\.js$/, /^test\/stand-ins\/(model|clock)\.mjs$/] },
  { name: 'bots-pointers', build: null, minutes: 8, covers: [/^server\/(pointers|manual|frontdesk|agentnote|delegate)\.js$/, /^shared\/(manual\.md|manualparse\.js)$/, /^test\/stand-ins\/helper-claude\.cjs$/, /^test\/lib\/bots\.mjs$/] },
  // Long sessions tidied while you're idle: Chief of Staff's, a helper's, a bot's.
  { name: 'session-tidy', build: null, minutes: 8, covers: [/^server\/(compact|notify|delegate|frontdesk|promptsafe|transcripts|index)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^test\/stand-ins\/helper-claude\.cjs$/, /^test\/lib\/bots\.mjs$/] },
  { name: 'agents-manual-ui', build: 'dist', browser: true, covers: [/^src\/components\/(Manual|Palette|PhoneTabs|Icon)\.jsx$/, /^src\/components\/(manual\.css|manualData\.js)$/, /^src\/components\/memory\//, /^shared\/(manual\.md|manualparse\.js)$/, /^server\/pointers\.js$/, /^src\/components\/settings\/General\.jsx$/, /^src\/markdown\.js$/] },
  { name: 'meeting-insights', build: 'dist', browser: true, covers: [/^server\/(meetinsights|meetings|meetwork|meetmemory|voices|calendar|index)\.js$/, /^src\/components\/meetings\/(insights|people|tools|Meetings)\.jsx$/, /^src\/components\/insights\/(Insights\.jsx|parts\.jsx|insights\.css)$/, /^native\/bridgecal\.swift$/, /^src\/components\/settings\/About\.jsx$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/(trials|App)\.jsx?$/] },
  { name: 'meetings-ui', build: 'dist', browser: true, covers: [/^src\/components\/meetings\//, /^src\/components\/(Rail|Icon|FileExtras|layout)\.jsx$/, /^src\/(api|App|appearance)\.jsx?$/, /^server\/(meetings|meetwork|calendar|calls|index)\.js$/] },
  { name: 'meetings-screen', build: 'dist', browser: true, covers: [/^src\/components\/meetings\//, /^src\/(api|App)\.jsx?$/, /^server\/(meetings|calls|index)\.js$/] },
  { name: 'meetings-edges', build: 'dist', browser: true, covers: [/^src\/components\/meetings\/(recording|Meetings|merge|notesaver)\.jsx?$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/api\.js$/, /^server\/(meetings|speech)\.js$/, /^shared\/notesmerge\.js$/] },
  { name: 'undo', build: 'dist', browser: true, minutes: 6, covers: [/^server\/(trash|meetings|meetvideo|meetsmart|index)\.js$/, /^src\/(undo\.js|settled\.(jsx|css))$/, /^src\/components\/trash\//, /^src\/components\/meetings\/(undoing|actions|bulk|merge|Meetings|RailMeetings|player|context)\.jsx?$/, /^src\/components\/(Settings|Palette)\.jsx$/, /^test\/stand-ins\/clock\.mjs$/] },
  { name: 'link-path', minutes: 2, covers: [/^server\/(holding|files|places|meetings|index)\.js$/, /^server\/tools\/docpdf\.js$/] },
  { name: 'undo-rest', build: 'dist', browser: true, minutes: 5, covers: [/^server\/(trash|undoonce|ideas|prompts|routines|widgets|home|studio|boards|dictations|pointers|remindme|bots|botmemory|projmemory|meetmemory|places|market|archive|queue|needsyou|index)\.js$/, /^src\/(undo|undoable)\.js$/, /^src\/settled\.jsx$/, /^src\/components\/trash\//] },
  { name: 'undo-memory', build: 'dist', browser: true, minutes: 5, covers: [/^server\/(trash|undoonce|meetmemory|projmemory|memtidy|botmemory|frontdesk|index)\.js$/, /^src\/(undo|undoable)\.js$/, /^src\/components\/(trash|memory)\//, /^test\/lib\/bots\.mjs$/] },
  { name: 'scroll-ui', build: 'dist', browser: true, covers: [/^src\/styles\.css$/, /^src\/scrolling\.js$/, /^src\/main\.jsx$/, /^src\/components\/meetings\/meetings\.css$/] },
  { name: 'rail-ui', build: 'dist', browser: true, covers: [/^src\/components\/(Rail|Palette|Tour|Console)\.jsx$/, /^src\/components\/meetings\/(RailMeetings|bulk)\.jsx$/, /^src\/App\.jsx$/, /^src\/styles\.css$/, /^server\/(meetings|threads)\.js$/] },
  // Look and feel your way: an accent of any color, a wallpaper behind the frame, theme files and the
  // terminal's font and size. look-file: the colors and files, every case, with no browser; look-ui:
  // the same in the app, readable as drawn, idle with a wallpaper, and the font in every terminal.
  { name: 'look-file', build: null, covers: [/^src\/(colors|themeFile|termFont|appearance|wallpaper)\.js$/, /^src\/components\/(Terminal|LiveShell|HerdrView|ShellTab|Terminals)\.jsx$/, /^shared\/telemetry-schema\.json$/, /^server\/counts\.js$/] },
  { name: 'look-ui', build: 'dist', browser: true, minutes: 8, covers: [/^src\/(appearance|colors|themeFile|termFont|wallpaper|download|counts)\.js$/, /^src\/main\.jsx$/, /^src\/components\/(Appearance|Terminal|LiveShell|HerdrView|ShellTab|Terminals)\.jsx$/, /^src\/components\/settings\/(Advanced\.jsx|search\.js)$/, /^src\/styles\.css$/, /^desktop\/(look|preload)\.js$/, /^test\/lib\/bgdecks\.mjs$/, /^test\/stand-ins\/long-output\.cjs$/] },
  // What's yours alone to turn on, looked for in the whole file and in one setting alike.
  { name: 'settings-kept', build: null, covers: [/^server\/(settings|index|paths|reserved|backup)\.js$/] },
  { name: 'settings-ui', build: 'dist', browser: true, covers: [/^src\/enter\.js$/, /^src\/components\/EnterHint\.jsx$/, /^src\/components\/settings\//, /^src\/components\/(Settings|Appearance|Palette|Machines)\.jsx$/, /^src\/(dictation|voice)\/[\w.]+\.css$/, /^src\/styles\.css$/] },
  { name: 'app-ui', build: 'dist', browser: true, minutes: 8, covers: [/^index\.html$/, /^public\//, /^vite\.config\.js$/, /^server\/(index|attach|terminal|settings)\.js$/, /^server\/runtime\//], uses: ['src/main.jsx', 'src/components/Settings.jsx', 'src/components/Terminal.jsx', 'src/components/Terminals.jsx', 'src/components/ShellTab.jsx', 'src/components/meetings/Meetings.jsx'] },
  // Every button and link you can see on the main views (Home, an agent's Chat, Terminal and Files,
  // Studio at a list and at a folder, Meetings, Calendar, the top bar and its menus, the sidebar, the tabs and the
  // board), and in Settings' sections (a test of their own), pressed in the desktop app and in a
  // browser: each has to do something.
  // (12 minutes: on main it took 422–433 s in WebKit on GitHub's runners, about 90% of the 480 s it had.)
  { name: 'dead-clicks', build: 'dist', browser: true, minutes: 12, covers: [/^desktop\/(senders|preload|main)\.js$/, /^server\/(index|explorer|files)\.js$/], uses: ['src/main.jsx', 'src/components/Terminal.jsx', 'src/components/Terminals.jsx', 'src/components/ShellTab.jsx', 'src/components/Files.jsx', 'src/components/studio/Studio.jsx', 'src/components/meetings/Meetings.jsx', 'src/components/bots/BotPage.jsx', 'src/components/CalendarView.jsx'] },
  // (It presses what's in Settings' sections only, .modal.settings .st-body: the rest of the page is dead-clicks'.)
  { name: 'stuck', browser: true, minutes: 1, covers: [/^test\/lib\/stuck\.mjs$/] },
  { name: 'dead-clicks-settings', build: 'dist', browser: true, minutes: 8, covers: [/^desktop\/(senders|preload|main)\.js$/, /^server\/(index|explorer|files)\.js$/, /^test\/suites\/dead-clicks\.mjs$/], uses: ['src/components/Settings.jsx'] },
  { name: 'back-forward', build: 'dist', browser: true, covers: [/^src\/backForward\.js$/, /^src\/components\/(BackForward|Console|Settings|files\/Explorer|meetings\/Meetings)\.jsx$/, /^src\/components\/backforward\.css$/, /^src\/(App\.jsx|pwa\.js|trials\.js)$/, /^server\/(index|paths)\.js$/, /^config\.example\.json$/, /^desktop\/main\.js$/] },
  { name: 'tab-strip', build: 'dist', browser: true, covers: [/^src\/components\/(TabStrip|Rail|Icon|NewAgent)\.jsx$/, /^src\/components\/tabstrip\.css$/, /^src\/(App\.jsx|styles\.css|trials\.js)$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'recommended-settings', build: 'dist', browser: true, covers: [/^src\/enter\.js$/, /^src\/components\/EnterHint\.jsx$/, /^src\/recommended\.js$/, /^src\/components\/(Recommended|Home|NewAgent|ModelChip|Onboarding)\.jsx$/, /^src\/components\/settings\/Agents\.jsx$/, /^src\/components\/recommended\.css$/, /^server\/(index|accounts|agents)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^chief\/bin\/bridge$/, /^src\/trials\.js$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'field-failures', build: 'dist', browser: true, covers: [/^shared\/(failures|crashreport|problemreport)\.js$/, /^server\/(failures|crashes|counts)\.js$/, /^desktop\/crashes\.js$/, /^src\/api\.js$/, /^src\/components\/(ReportThis\.jsx|crashReport\.css|NewAgent\.jsx)$/, /^shared\/telemetry-schema\.json$/] },
  // What a crash report carries of the server's log and its error, sent by itself: nothing of yours
  // (a moved data folder, a backup folder, a bot, a file's name, the error's words), with no browser.
  { name: 'crash-words', build: 'dist', covers: [/^server\/(crashes|failures|paths|backupfolder|meetings|meetitems|delegate|granola|index|bots|bottemplates|machines|inbox|frontdesk|signing)\.js$/, /^server\/runtime\/builtin\.js$/, /^shared\/(crashreport|private)\.js$/, /^counts\/worker\.js$/] },
  { name: 'crash-report', build: 'dist', browser: true, covers: [/^src\/components\/settings\/CrashReports\.jsx$/, /^shared\/(crashreport|private)\.js$/, /^server\/crashes\.js$/, /^desktop\/crashes\.js$/, /^src\/components\/(CrashReport|ErrorBoundary)\.jsx$/, /^src\/components\/crashReport\.css$/, /^scripts\/check-private\.js$/] },
  { name: 'chat-background', build: 'dist', browser: true, covers: [/^server\/(subagents|logread|transcripts|usage|index)\.js$/, /^server\/runtime\//, /^src\/components\/(Subagents|Console)\.jsx$/, /^src\/styles\.css$/] },
  { name: 'busy-agent', build: 'dist', browser: true, covers: [/^server\/(queue|subagents|agentmap|transcripts|promptsafe|index)\.js$/, /^src\/(sendbox|api|App)\.jsx?$/, /^src\/components\/(Console|Composer|Board|AgentMap|Subagents|Rail|NeedsYou|NeedsHome)\.jsx$/, /^src\/components\/dictations\//, /^src\/(dictation|voice)\//, /^src\/components\/agentmap\.css$/, /^src\/styles\.css$/, /^test\/stand-ins\/claude\.cjs$/, /^test\/lib\/busy\.mjs$/] },
  { name: 'chat-polish', build: 'dist', browser: true, covers: [/^src\/steps\.js$/, /^server\/(edits|transcripts|otherlogs)\.js$/, /^src\/components\/(Console|Question|Terminal|Composer)\.jsx$/, /^src\/styles\.css$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'agent-send', build: 'dist', browser: true, covers: [/^src\/enter\.js$/, /^src\/components\/EnterHint\.jsx$/, /^server\/(promptsafe|queue|agents|rewind)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^src\/(sendbox|api)\.js$/, /^src\/components\/(Console|Composer)\.jsx$/, /^test\/stand-ins\/codex\.cjs$/] },
  // Every built-in agent CLI and one of your own, the same way: delivery, Chat (its log or its
  // terminal), Send while it works, Send now, Antigravity CLI's status, and @screen in the menu.
  { name: 'agent-parity', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(agents|groks|promptsafe|queue|termchat|otherlogs|transcripts|screenuse|remote|remoteinput|index)\.js$/, /^server\/runtime\/(builtin|spawn)\.js$/, /^shared\/ownagents\.js$/, /^src\/(sendbox|enter)\.js$/, /^src\/components\/(Console|Composer|ScreenUse)\.jsx$/, /^src\/styles\.css$/, /^test\/stand-ins\/(agent-tui|claude|codex)\.cjs$/] },
  // Chat from each agent's own log as its CLI's current version writes it (Codex 0.174's found among
  // others made meanwhile, rewound, packed), and never a silent blank: its terminal and why instead.
  { name: 'chat-logs', build: 'dist', browser: true, covers: [/^server\/(transcripts|otherlogs|termchat|rewind|whosechat|chatlag|index)\.js$/, /^server\/runtime\/builtin\.js$/, /^src\/components\/Console\.jsx$/, /^src\/styles\.css$/, /^test\/stand-ins\/codex\.cjs$/] },
  // Codex and Antigravity CLI as they are now, beside Claude Code: Codex's code mode and errors,
  // Antigravity CLI's /clear, idle and errors, their commands, questions and what they're told.
  { name: 'cli-parity', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(transcripts|codexcode|edits|insights|otherlogs|whosechat|commands|agents|agentnote|screentools|cuagent|signins|agychat|providers|screenuse|needsyou|index)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^shared\/(newchat|router)\.js$/, /^src\/steps\.js$/, /^src\/components\/(Console|Question|ScreenUse|SpaceAccounts)\.jsx$/, /^src\/components\/questionParse\.js$/, /^test\/stand-ins\/(agent-tui|codex)\.cjs$/] },
  // Each agent's Chat its own conversation, and all of it: two in one folder, /clear and /new, a
  // dropped connection, a message not taken in yet.
  { name: 'chat-right', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(whosechat|transcripts|termchat|queue|promptsafe|index)\.js$/, /^server\/runtime\/builtin\.js$/, /^shared\/newchat\.js$/, /^src\/(sendbox|api)\.js$/, /^src\/components\/Console\.jsx$/, /^test\/stand-ins\/(claude|codex)\.cjs$/] },
  // The rules a log is told to be an agent's by, case by case, with no server.
  { name: 'cli-versions', build: null, covers: [/^scripts\/chatlogs/, /^server\/(transcripts|otherlogs|codexcode|whosechat|agychat|edits|agents)\.js$/, /^test\/lib\/(clilogs|logreads)\.mjs$/, /^test\/stand-ins\/chat-cli\.mjs$/, /^\.github\/workflows\/cli-versions\.yml$/] },
  { name: 'whose-chat', build: null, covers: [/^server\/(whosechat|transcripts)\.js$/, /^server\/runtime\/(spawn|herdr[\w-]*)\.js$/, /^shared\/(newchat|plaintext)\.js$/] },
  // Bridge AI restarted while its agents take longer to reopen than it waits for them: their tabs, a
  // split, what was being written and what's sent meanwhile, on a window and a phone; and one that can't be.
  { name: 'settled', build: null, minutes: 5, covers: [/^shared\/asksyou\.js$/, /^src\/earlier\.js$/, /^server\/(settled|routines|delegate|pr|needsyou|agentmap|cloud|index)\.js$/, /^server\/runtime\/(builtin|index)\.js$/, /^test\/stand-ins\/(claude|gh)\.cjs$/] },
  { name: 'settled-ui', build: 'dist', browser: true, minutes: 6, covers: [/^server\/(settled|agentmap|machines|index)\.js$/, /^src\/(settled\.(jsx|css)|earlier\.js|readit\.js|App\.jsx)$/, /^src\/components\/(Rail|Board|Machines|Console|settings\/General)\.jsx$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'agents-reopen', build: 'dist', browser: true, minutes: 8, covers: [/^server\/runtime\/(builtin|index)\.js$/, /^server\/(queue|index|needsyou|notify)\.js$/, /^src\/App\.jsx$/, /^src\/components\/(Reopening|NeedsYou|Console|ShellTab|Rail|TabStrip|Board|AgentMap)\.jsx$/, /^test\/stand-ins\/slow-folder\.mjs$/] },
  { name: 'message-held', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(asking|promptsafe|queue|agents|askread|index)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^src\/components\/(Console\.jsx|questionParse\.js)$/] },
  { name: 'busy-queue', build: 'dist', browser: true, covers: [/^src\/enter\.js$/, /^src\/components\/EnterHint\.jsx$/, /^server\/(queue|notsent|handoff|find|subagents|agentmap|transcripts|promptsafe|index)\.js$/, /^src\/(sendbox|api|App)\.jsx?$/, /^src\/components\/(Console|Composer|StartBox|History|Board|AgentMap|Subagents|Rail|NeedsYou|NeedsHome)\.jsx$/, /^src\/components\/dictations\//, /^src\/(dictation|voice)\//, /^src\/components\/agentmap\.css$/, /^src\/styles\.css$/, /^test\/stand-ins\/(claude\.cjs|notes\.mjs)$/, /^test\/lib\/busy\.mjs$/] },
  { name: 'no-prompts', build: null, covers: [/^server\/projects\.js$/, /^scripts\/tcc-sim\.mjs$/] },
  { name: 'agents-found', build: null, covers: [/^server\/agents\.js$/, /^scripts\/tcc-sim\.mjs$/] },
  // Any agent CLI by name (Your Own Agents) and the built-in ones added with it.
  { name: 'agents-own', build: null, covers: [/^shared\/ownagents\.js$/, /^server\/(agents|labs|models|backup)\.js$/, /^server\/runtime\/(builtin|spawn)\.js$/, /^shared\/(plaintext|aiproviders)\.js$/] },
  { name: 'agents-own-ui', build: 'dist', browser: true, covers: [/^shared\/ownagents\.js$/, /^src\/components\/settings\/(OwnAgents\.jsx|ownagents\.css|Agents\.jsx|agentMark\.jsx|ProviderIcon\.jsx|BackUp\.jsx|search\.js)$/, /^src\/components\/NewAgent\.jsx$/] },
  { name: 'provider-contracts', build: null, covers: [/^shared\/(model-catalog|open-models)\.json$/, /^shared\/model-catalog\.js$/, /^scripts\/(sync-models|openmodels)\.mjs$/, /^\.github\/workflows\/models-catalog\.yml$/, /^server\/(agents|providers|consult|chatmodels|livemodels|prices|speech)\.js$/, /^src\/components\/settings\/providerCatalog\.js$/] },
  // Antigravity CLI's Chat beside Claude Code's, from the same conversation in each one's log.
  { name: 'agy-chat', build: 'dist', browser: true, covers: [/^server\/(otherlogs|termchat|transcripts|subagents)\.js$/, /^server\/runtime\/builtin\.js$/, /^src\/components\/(Console|Question)\.jsx$/, /^src\/components\/questionParse\.js$/, /^src\/styles\.css$/, /^test\/lib\/agyfixtures\.mjs$/] },
  // Antigravity CLI asking less (Edit freely in its sandbox, asking only before what leaves it) and
  // answered in a tap: its prompts as one card, in Chat and from the phone, and Continue when it
  // asks whether to carry on.
  { name: 'agy-auto', build: 'dist', browser: true, covers: [/^server\/(agents|notify|needsyou|promptsafe|inbox|index)\.js$/, /^server\/runtime\/builtin\.js$/, /^src\/components\/(Console|Question|Home|NeedsYou)\.jsx$/, /^src\/components\/questionParse\.js$/, /^src\/styles\.css$/, /^test\/stand-ins\/agent-tui\.cjs$/, /^test\/lib\/agyfixtures\.mjs$/] },
  { name: 'antigravity', build: 'dist', browser: true, covers: [/^src\/components\/picker\//, /^shared\/model-catalog\.(json|js)$/, /^server\/(agents|commands|feeds|providers|consult|chatmodels|livemodels|prices|speech|handoff|models|otherlogs|transcripts|agenttokens|subagents|notify|needsyou|index)\.js$/, /^server\/runtime\/(builtin|spawn)\.js$/, /^src\/(termReadable|termFont)\.js$/, /^src\/components\/(AccountMenu|StatusMenu|Usage|Trackers|ModelChip|Handoff|NewAgent|Home|Recommended|SignIn|Console|Composer|Terminal|LiveShell|Subagents|Question|Terminals)\.jsx$/, /^src\/components\/questionParse\.js$/, /^src\/components\/handoff\.css$/, /^src\/components\/settings\/(General|providerCatalog)\.jsx?$/, /^src\/(App\.jsx|styles\.css)$/] },
  { name: 'resume-work', build: null, covers: [/^server\/runtime\/builtin\.js$/, /^server\/(queue|index)\.js$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'find-in-pane', build: 'dist', browser: true, covers: [/^src\/(find|termFind)\.js$/, /^src\/components\/(FindBar|Console|Terminal|LiveShell|ShellTab)\.jsx$/, /^src\/components\/studio\/keys\.js$/, /^src\/styles\.css$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'terminal-app', build: 'dist', browser: true, covers: [/^server\/(terminal|attach)\.js$/, /^scripts\/cli\.js$/, /^src\/components\/(Console|settings\/General)\.jsx$/, /^test\/stand-ins\/long-output\.cjs$/] },
  { name: 'terminal-scroll', build: 'dist', browser: true, covers: [/^src\/components\/(Terminal|LiveShell)\.jsx$/, /^src\/termTouch\.js$/, /^server\/runtime\/(builtin|screen|ptyhost)\.js$/, /^test\/stand-ins\/long-output\.cjs$/] },
  { name: 'terminal-gpu', build: 'dist', browser: true, covers: [/^src\/termGpu\.js$/, /^src\/components\/(Terminal|LiveShell|ShellTab|HerdrView)\.jsx$/, /^test\/stand-ins\/long-output\.cjs$/] },
  { name: 'ship', build: null, covers: [/^scripts\/(ship|nightly|release)\.js$/, /^\.github\/workflows\/release\.yml$/] },
  // What a test starts ended with it, however it ends, what a killed run left ended by the next, and
  // a browser that can't start said once (lib/leftovers.mjs).
  { name: 'leftovers', build: null, minutes: 6, covers: [/^test\/lib\/(leftovers|browserstarts)\.mjs$/, /^test\/run\.mjs$/, /^server\/runtime\/(ptyhost|hostlink)\.js$/] },
  { name: 'test-scope', build: null, covers: [/^\.github\/workflows\/(test|release|nightly)\.yml$/, /^scripts\/nightly\.js$/, /^test\/run\.mjs$/] },
  // Releases started and moved on from GitHub itself (the admin view's buttons only start these).
  // Fresh install's first hour (scripts/firsthour.mjs) against this checkout's server, as the
  // workflow runs it against the app installed on a clean machine; the Mac helpers built for the
  // oldest macOS the app runs on.
  { name: 'first-hour', build: null, minutes: 3, covers: [/^scripts\/(firsthour|calltap)\.m?js$/, /^native\/calltap\.swift$/, /^desktop\/package\.json$/, /^\.github\/workflows\/fresh-install\.yml$/, /^server\/(index|voice|speech|asr|asr-worker|agents|letgo)\.js$/, /^test\/stand-ins\/(claude|sherpa|open)\.cjs$/] },
  { name: 'release-controls', build: null, covers: [/^\.github\/workflows\/(rollout|release-start|release|docker|fresh-install|test|models-catalog)\.yml$/, /^scripts\/(release|rollout|check-private)\.js$/, /^shared\/(rollout|private)\.js$/, /^\.githooks\/pre-push$/] },
  { name: 'nightly', build: 'dist', browser: true, covers: [/^scripts\/nightly\.js$/, /^shared\/(version|autoupdate)\.js$/, /^server\/updates\.js$/, /^src\/components\/settings\/About\.jsx$/, /^counts\/worker\.js$/, /^\.github\/workflows\/(nightly|release)\.yml$/, /^test\/fixtures\/nightly-(commits|pulls)\.json$/] },
  // With the update card in the top bar (UpdateChip.jsx), made from each channel's notes.
  { name: 'update-channel', build: 'dist', browser: true, covers: [/^server\/(updates|earlyaccess|settings)\.js$/, /^src\/components\/settings\/(About|search)\.jsx?$/, /^src\/earlyLink\.js$/, /^scripts\/(cli|nightly|release)\.js$/, /^shared\/(version|rollout)\.js$/, /^CHANGELOG\.md$/, /^package\.json$/, /^src\/components\/(UpdateChip|TopNotes)\.jsx$/, /^src\/components\/status\.css$/, /^src\/styles\.css$/, /^src\/i18n\/[\w-]+\.json$/, /^test\/fixtures\/nightly-commits\.json$/] },
  { name: 'model-names', build: null, covers: [/^server\/(models|transcripts)\.js$/, /^src\/models\.js$/] },
  { name: 'model-sync-ui', build: 'dist', browser: true, covers: [/^src\/components\/picker\//, /^server\/(models|transcripts|agents|commands)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^src\/recommended\.js$/, /^src\/components\/(ModelChip|Recommended|Console|Composer)\.jsx$/, /^src\/components\/modellevels\.css$/, /^test\/stand-ins\/(claude|codex|agent-tui)\.cjs$/] },
  { name: 'one-picker', build: 'dist', browser: true, minutes: 4, covers: [/^src\/components\/picker\//, /^src\/(models|recommended)\.js$/, /^src\/components\/(Home|NewAgent|ModelChip|AddAccount|AgentSetup|AccountMenu)\.jsx$/, /^src\/components\/settings\/General\.jsx$/, /^server\/(models|chatmodels|accounts|config)\.js$/, /^test\/lib\/picker\.mjs$/] },
  { name: 'model-sync-safety', build: null, covers: [/^server\/(models|promptsafe|queue|drafts)\.js$/, /^src\/components\/Console\.jsx$/, /^src\/components\/ModelChip\.jsx$/, /^test\/lib\/faketerms\.mjs$/] },
  { name: 'model-sync', build: null, covers: [/^server\/(models|transcripts|agents)\.js$/, /^src\/recommended\.js$/, /^src\/components\/(ModelChip|Recommended)\.jsx$/] },
  { name: 'space-accounts', build: 'dist', browser: true, covers: [/^server\/(spaceaccounts|accounts|index|autohandoff)\.js$/, /^server\/runtime\//, /^src\/components\/(SpaceAccounts|Rail|Board|NewAgent|AddAccount)\.jsx$/, /^src\/components\/spaceAccounts\.css$/] },
  { name: 'sign-in-ended', build: 'dist', browser: true, covers: [/^server\/(signins|accounts|transcripts|feeds|needsyou|queue|consult)\.js$/, /^src\/components\/(SpaceAccounts|AddAccount|SignInSheet|Solo|Rail|NeedsYou)\.jsx$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'new-agent-ui', build: 'dist', browser: true, covers: [/^src\/components\/(Rail|Home|NewAgent|Board|StartBox|Composer)\.jsx$/, /^src\/(App\.jsx|known\.js|ownbranch\.js|styles\.css)$/, /^server\/worktrees\.js$/] },
  { name: 'chat-account', build: 'dist', browser: true, covers: [/^src\/components\/(ModelChip|AccountMenu|Console|Handoff|Composer|History)\.jsx$/, /^src\/App\.jsx$/, /^server\/(accounts|models|handoff|index|transcripts|queue|archive)\.js$/, /^test\/stand-ins\/codex\.cjs$/] },
  { name: 'move-folder', build: 'dist', browser: true, minutes: 7, covers: [/^server\/(movefolder|models|transcripts|search|places|agents|index)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^src\/components\/(MoveFolder|Console|Rail|TabStrip)\.jsx$/, /^test\/stand-ins\/(claude|codex)\.cjs$/] },
  { name: 'usage-accounts', build: 'dist', browser: true, covers: [/^src\/components\/(UsageNow|UsageUnread)\.jsx$/, /^test\/stand-ins\/ccusage\.mjs$/, /^server\/(ccusage|usagesplit|usage|usagestats|insights|accounts|consult|logread|prices)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^src\/components\/(Usage|UsageStats|AccountMenu|StatusMenu|NewAgent|Routines)\.jsx$/, /^src\/components\/insights\/parts\.jsx$/, /^src\/components\/settings\/Providers\.jsx$/, /^src\/components\/needshome\.css$/, /^src\/styles\.css$/] },
  { name: 'insights-ui', build: 'dist', browser: true, covers: [/^server\/(insights|made)\.js$/, /^shared\/fresh\.js$/, /^src\/components\/insights\//, /^src\/components\/(Rail|Dock|NeedsHome)\.jsx$/, /^src\/components\/settings\/Notifications\.jsx$/, /^src\/components\/tiles\/tiles\.js$/, /^shared\/homelayout\.js$/, /^src\/(App|lazy)\.jsx$/, /^src\/pwa\.js$/, /^desktop\/main\.js$/] },
  // Insights › You: your own time, the numbers, the weeks, the suggestions and who may read any of it; then the page.
  { name: 'my-time', build: null, covers: [/^server\/(made|mytime|mynumbers|myweeks|mycoach|insightsyou|insights|report|machines|memoryview|meetmemory)\.js$/] },
  { name: 'open-file', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(openfile|apiauth|machinepages|machines|index)\.js$/, /^desktop\/(main|senders)\.js$/] },
  { name: 'lean-runs', build: null, covers: [/^server\/(consult|chatmodels)\.js$/] },
  { name: 'insights-ready', build: null, covers: [/^shared\/fresh\.js$/, /^server\/(kept|made|insights|ccusage|usagestats|usage|myweeks|insightsyou)\.js$/] },
  { name: 'insights-you', build: 'dist', browser: true, minutes: 6, covers: [/^shared\/fresh\.js$/, /^server\/(made|mytime|mynumbers|myweeks|mycoach|insightsyou)\.js$/, /^src\/components\/insights\//, /^src\/components\/meetings\/insights\.jsx$/, /^src\/components\/(UsageNow|UsageStats|UsageEverywhere|Dock|Trackers)\.jsx$/, /^src\/(activeTime|pwa)\.js$/, /^src\/App\.jsx$/] },
  // What Insights tells you: its rules one at a time; five people's months, as they'd see them; every button pressed to its end.
  { name: 'insights-rules', build: null, covers: [/^server\/(findings|findread|written|insights|accounts|usagesplit)\.js$/, /^scripts\/insights-why\.mjs$/] },
  { name: 'insights-private', build: null, covers: [/^server\/(findings|findread|report|reportask|insights|insightsyou|counts|crashes|mytime)\.js$/, /^scripts\/insights-why\.mjs$/] },
  { name: 'insights-report', build: null, minutes: 4, covers: [/^server\/(report|reportask|reportcheck|insightsyou|insights|findread|written|chatmodels|consult)\.js$/, /^test\/lib\/(reportmodel|histories)\.mjs$/] },
  { name: 'insights-guard', build: null, minutes: 10, covers: [/^server\/(report|reportask|reportcheck|reportabout|secrets|findread|insights|insightsyou|botattach|mcp|chatmodels|consult)\.js$/, /^test\/lib\/reportmodel\.mjs$/] },
  { name: 'insights-sides', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(sides|report|insightsyou|accounts|spaceaccounts)\.js$/, /^src\/components\/insights\/(Report|Write|Overview|Insights)\.jsx$/, /^src\/components\/insights\/(side\.js|report\.css)$/, /^test\/lib\/reportmodel\.mjs$/] },
  { name: 'insights-write', build: 'dist', browser: true, minutes: 5, covers: [/^server\/(report|reportask|reportcheck|insightsyou)\.js$/, /^src\/components\/insights\/(Report|Write|Overview|Findings)\.jsx$/, /^src\/components\/insights\/(report\.js|says\.js|report\.css)$/, /^src\/components\/picker\/ModelSelect\.jsx$/, /^test\/lib\/(reportmodel|histories)\.mjs$/] },
  { name: 'insights-theme', build: 'dist', browser: true, minutes: 3, covers: [/^src\/components\/insights\//, /^src\/components\/(UsageStats|UsageEverywhere)\.jsx$/, /^src\/(appearance|colors)\.js$/, /^src\/styles\.css$/] },
  { name: 'usage-page', build: 'dist', browser: true, minutes: 4, covers: [/^src\/components\/(UsageStats|UsageUnread)\.jsx$/, /^src\/components\/insights\/(YearMap\.jsx|parts\.jsx|insights\.css)$/, /^server\/(usagestats|ccusage|usagesplit)\.js$/, /^src\/styles\.css$/] },
  { name: 'insights-load', build: 'dist', browser: true, alone: true, minutes: 5, covers: [/^server\/(findings|insights|insightsyou|usagestats)\.js$/] },
  { name: 'insights-findings', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(findings|findread|written|insights|insightsyou|meetinsights|myweeks|usagestats)\.js$/, /^shared\/fresh\.js$/, /^src\/components\/insights\//, /^src\/components\/meetings\/insights\.jsx$/, /^src\/components\/UsageStats\.jsx$/, /^test\/lib\/histories\.mjs$/] },
  { name: 'insights-do', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(findings|insightsyou|projmemory|agentnote|meetwork|routines)\.js$/, /^src\/components\/insights\/(Findings\.jsx|Report\.jsx|report\.js|says\.js|evidence\.jsx|findings\.css|report\.css)$/, /^src\/components\/meetings\/work\.jsx$/, /^src\/components\/(Routines|NewAgent)\.jsx$/, /^src\/components\/routineDraft\.js$/, /^test\/lib\/histories\.mjs$/] },
  { name: 'usage-everywhere', build: 'dist', browser: true, covers: [/^test\/stand-ins\/ccusage\.mjs$/, /^server\/(ccusage|usagelog|usageall|agenttokens|prices|otherlogs|usagestats|chatmodels|consult|meetings|boards|dictation|insights|pr|chatagent|llm)\.js$/, /^src\/components\/(UsageEverywhere|UsageUnread|UsageStats|Usage|Trackers)\.jsx$/, /^src\/components\/insights\/(Insights\.jsx|parts\.jsx|insights\.css)$/, /^src\/trials\.js$/, /^test\/stand-ins\/(claude\.cjs|local-model\.mjs|llama-server\.mjs)$/] },
  { name: 'accounts-ui', build: 'dist', browser: true, covers: [/^src\/components\/(AccountMenu|Usage|UsageStats|Trackers|Dock|ModelChip|AddAccount)\.jsx$/, /^src\/components\/settings\/(Providers\.jsx|providers\.css)$/, /^src\/App\.jsx$/, /^src\/styles\.css$/, /^server\/(accounts|feeds)\.js$/] },
  { name: 'i18n-ui', build: 'dist', browser: true, covers: [/^src\/i18n\//, /^scripts\/i18n\.js$/], uses: ['src/main.jsx', 'src/components/Settings.jsx'] },
  { name: 'needs-you', build: 'dist', browser: true, minutes: 10, covers: [/^server\/(needsyou|notify|askread|machines|index|engaged|cloud)\.js$/, /^shared\/(focus|unseen|cloud\/(claude|jules|follow))\.js$/, /^src\/components\/(NeedsYou|Question|Machines|AllOf|CloudConsole)\.jsx$/, /^src\/components\/(needsyou\.css|allof\.css|questionParse\.js)$/, /^src\/(App\.jsx|pwa\.js)$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'home', build: 'dist', browser: true, covers: [/^server\/(home|needsyou|chieftasks|machines|boards|meetwork|index|engaged)\.js$/, /^shared\/(focus|homelayout|projectspace)\.js$/, /^src\/components\/(NeedsHome|NeedsYou|Rail|AgentMap)\.jsx$/, /^src\/components\/tiles\//, /^src\/components\/needshome\.css$/, /^src\/(App\.jsx|trials\.js)$/, /^test\/stand-ins\/(claude\.cjs|relay\.mjs)$/] },
  // Home's tiles (shared/homelayout.js, tiles/Grid.jsx): the layout with no server (defaults, a kept
  // one made whole, one from before tiles carried over, tiles adding themselves once, the grid's
  // columns); then drag, resize, the keyboard, hide and add in the app, packed densely, at five widths,
  // kept per computer and per phone; and the sidebar's pins.
  { name: 'quick-open', build: 'dist', browser: true, covers: [/^src\/components\/(Rail|TabStrip|Board|Home|NewAgent|Console)\.jsx$/, /^src\/(App\.jsx|finder\.js|styles\.css)$/, /^server\/queue\.js$/] },
  { name: 'git-cost', build: 'dist', browser: true, minutes: 3, covers: [/^server\/(places|gitsafe|perf)\.js$/, /^src\/folders\.js$/, /^src\/components\/(Rail|Console|ShellTab|Files)\.jsx$/] },
  { name: 'right-side', build: 'dist', browser: true, minutes: 4, covers: [/^src\/components\/(Beside|Console|ShellTab|Dock|Agenda|Files|Tour|NeedsHome)\.jsx$/, /^src\/components\/(room|besideStore|today)\.js$/, /^src\/components\/beside\.css$/, /^src\/App\.jsx$/, /^server\/places\.js$/] },
  { name: 'frame-keys', build: 'dist', browser: true, minutes: 2, covers: [/^src\/frameKeys\.js$/, /^src\/components\/(PageFrame|Preview|Beside|Console|Files|FileExtras)\.jsx$/, /^src\/components\/besideStore\.js$/] },
  { name: 'fewer-buttons', build: 'dist', browser: true, covers: [/^src\/screenActions\.js$/, /^src\/components\/(Console|Composer|Board|Palette|NeedsHome|Rail)\.jsx$/, /^src\/components\/meetings\/(Meetings|TranscribeFiles)\.jsx$/, /^src\/components\/(needshome|meetings\/meetings)\.css$/, /^src\/App\.jsx$/, /^src\/styles\.css$/] },
  { name: 'home-tiles', build: 'dist', browser: true, minutes: 6, covers: [/^shared\/homelayout\.js$/, /^server\/(home|index)\.js$/, /^src\/components\/tiles\/(Grid|tiles|parts)\.jsx?$/, /^src\/components\/tiles\/home\.css$/, /^src\/components\/(NeedsHome|Rail|Home)\.jsx$/, /^src\/App\.jsx$/] },
  // Widgets you make (shared/widgets.js, server/widgets.js, tiles/Widgets.jsx): the schema fuzzed, made
  // from a sentence with a stand-in model, read through a stand-in gh, each failure said, an Agent
  // widget's routine, a Button that asks; Make Your Own in the app.
  { name: 'home-widgets', build: 'dist', browser: true, minutes: 6, covers: [/^shared\/widgets\.js$/, /^server\/(widgets|routines|issues|botmcp|index)\.js$/, /^src\/components\/tiles\/(Widgets\.jsx|plain\.js)$/, /^test\/stand-ins\/(model\.mjs|gh\.cjs)$/] },
  // The Now tile (shared/now.js): each of the four, the order between them, in the app.
  { name: 'focus-mode', build: 'dist', browser: true, minutes: 4, covers: [/^src\/(focusmode\.js|pins\.js)$/, /^src\/components\/(FocusButton|NeedsHome|Rail|Dock|StatusMenu|Agenda)\.jsx$/, /^src\/components\/focus\.css$/, /^desktop\/menubar\.js$/, /^server\/(index|machines)\.js$/, /^src\/App\.jsx$/] },
  { name: 'home-now', build: 'dist', browser: true, minutes: 4, covers: [/^shared\/now\.js$/, /^server\/(index|meetings)\.js$/, /^src\/components\/tiles\/parts\.jsx$/] },
  // Appearance's Home's Tiles (solid or glass, the veil's contrast over each wallpaper in light and
  // dark) and Density's columns; Your Features gone, its switches in tiles' menus and their places.
  { name: 'appearance-home', build: 'dist', browser: true, minutes: 5, covers: [/^src\/(appearance|colors|wallpaper)\.js$/, /^src\/components\/(Appearance|Settings)\.jsx$/, /^src\/components\/settings\/(You|Agents|search)\.jsx?$/, /^shared\/places\.js$/, /^src\/components\/tiles\/home\.css$/] },
  // Home on the phone, in WebKit as the iPhone app: two across, press and hold, resize, the top, the
  // tab bar's count and recording dot, the last tile clear of the bar, solid with Reduce Transparency,
  // and the owner's phone checks (plain text, field sizes, no pill on what wraps, nothing cut at 320).
  { name: 'home-phone', build: 'dist', browser: true, minutes: 5, covers: [/^src\/components\/tiles\//, /^src\/components\/(NeedsHome|PhoneTabs)\.jsx$/, /^src\/components\/phonetabs\.css$/, /^src\/App\.jsx$/] },
  // Agents on the phone (Board.jsx): the Spaces bar (a new space made there), Group (Status, Space,
  // None) and Sort (Needs you, Recent, Name, Space), and the device switcher's caret and menu, at 390
  // and 320 px.
  { name: 'phone-spaces-sort', build: 'dist', browser: true, minutes: 4, covers: [/^src\/components\/(Board|Machines)\.jsx$/, /^src\/components\/board-mobile\.css$/] },
  { name: 'empty-states-ui', build: 'dist', browser: true, minutes: 5, covers: [/^src\/components\/(layout|AgentMap|Board|Issues|NeedsHome|NeedsYou)\.jsx$/, /^src\/components\/meetings\/(Meetings|todos)\.jsx$/, /^src\/components\/memory\/Memory\.jsx$/, /^src\/components\/tools\/ToolsPage\.jsx$/, /^src\/components\/studio\/(HomeFiles|Studio)\.jsx$/] },
  { name: 'agent-map', build: 'dist', browser: true, covers: [/^server\/(agentmap|machines|needsyou|subagents|index)\.js$/, /^shared\/cloud\/follow\.js$/, /^src\/components\/(AgentMap|Machines|Board)\.jsx$/, /^src\/components\/agentmap\.css$/, /^src\/App\.jsx$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'devices-ui', build: 'dist', browser: true, covers: [/^src\/components\/(Machines|OnboardingPhone)\.jsx$/, /^src\/components\/settings\/(Relay|Phone)\.jsx$/, /^server\/(machines|relay)\.js$/, /^test\/stand-ins\/relay\.mjs$/] },
  // How long the phone takes to open Bridge AI and get back to it: alone, as perf, so what it measures
  // is the phone page, the link and the computer, not a test beside it busy with a browser of its own.
  // The phone page paired once, reaching every linked computer through its own relay (and the iPhone app stood in for).
  { name: 'phone-every-computer', build: 'dist', browser: true, minutes: 6, covers: [/^relay\/web\/(shell|offline|link)\.js$/, /^server\/(machines|relay|remote|index)\.js$/, /^src\/components\/(Machines|App)\.jsx$/, /^src\/components\/settings\/Relay\.jsx$/, /^src\/(api|App|moved)\.jsx?$/, /^test\/stand-ins\/(relay\.mjs|claude\.cjs)$/] },
  { name: 'phone-link', build: 'dist', browser: true, alone: true, covers: [/^relay\//, /^server\/relay\.js$/, /^test\/stand-ins\/relay\.mjs$/] },
  // What you do on a phone over a slow link (550 ms, 2 Mbit/s, a little loss), timed: alone, as phone-link.
  { name: 'slow-link', build: 'dist', browser: true, alone: true, covers: [/^relay\/web\/(link|shell|sw)\.js$/, /^server\/(relay|index|attach)\.js$/, /^src\/(api|sendbox)\.js$/, /^src\/components\/(Terminal|Console|Composer|NeedsYou|Machines)\.jsx$/, /^test\/stand-ins\/(relay\.mjs|claude\.cjs)$/] },
  { name: 'mail', build: null, covers: [/^server\/(mail|mailparse|openin)\.js$/, /^test\/stand-ins\/mailbox\.mjs$/] },
  { name: 'mail-ui', build: 'dist', browser: true, covers: [/^src\/components\/(MailView|Inbox|Dock|Settings|Palette|Agenda)\.jsx$/, /^src\/components\/mail\//, /^src\/components\/settings\/Mail\.jsx$/, /^src\/components\/(today|openin)\.js$/, /^src\/App\.jsx$/, /^server\/(mail|mailparse|mailassist|freetimes|openin|index)\.js$/, /^test\/stand-ins\/(model|mailbox)\.mjs$/] },
  { name: 'mail-assist', build: null, covers: [/^server\/(mail|mailparse|mailassist|freetimes|calendar|usagelog|openin)\.js$/, /^test\/stand-ins\/(model|mailbox)\.mjs$/] },
  { name: 'updates', build: 'dist', browser: true, covers: [/^server\/(updates|machine|earlyaccess)\.js$/, /^install\.(sh|ps1)$/, /^scripts\/(release|rollout)\.js$/, /^shared\/(version|rollout)\.js$/, /^src\/earlyLink\.js$/, /^desktop\/package\.json$/, /^src\/components\/(UpdateChip|TopNotes|StatusMenu)\.jsx$/, /^src\/components\/settings\/About\.jsx$/, /^shared\/autoupdate\.js$/, /^src\/busy\.js$/, /^desktop\/(main|preload)\.js$/, /^test\/stand-ins\/installer\.cjs$/] },
  { name: 'screen-watch', build: null, covers: [/^src\/components\/meetings\/(changes|screen)\.js$/, /^desktop\/(screenpick|callshot|main|preload|package)\.js(on)?$/] },
  { name: 'meeting-video', build: 'dist', browser: true, covers: [/^server\/(meetvideo|meetings|machine|strain|index)\.js$/, /^shared\/screensizes\.js$/, /^src\/components\/meetings\/(videorec|recorder|screen)\.js$/, /^src\/components\/meetings\/(video|player|recording|allowcall|Meetings)\.jsx$/, /^src\/components\/meetings\/(meetings\.css|actions\.jsx)$/, /^desktop\/main\.js$/, /^test\/lib\/askers\.mjs$/] },
  // Reduce Size (server/meetshrink.js, reduce.jsx): a video made smaller in its place, with the
  // encoders stood in for; who may, never losing it, Cancel, Reduce all, avconvert, a paired phone.
  { name: 'meeting-video-reduce', build: 'dist', browser: true, minutes: 6, covers: [/^server\/(meetshrink|meetvideo|diskroom|index)\.js$/, /^shared\/screensizes\.js$/, /^src\/components\/meetings\/(reduce|player|video|Meetings)\.jsx$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/components\/settings\/Meetings\.jsx$/, /^test\/stand-ins\/(video-encoder\.cjs|relay\.mjs)$/, /^test\/fixtures\/clip\.mp4$/] },
  { name: 'meeting-export', build: 'dist', browser: true, covers: [/^src\/components\/meetings\/(exporting\.js|actions\.jsx|Meetings\.jsx|RailMeetings\.jsx)$/, /^src\/download\.js$/, /^src\/components\/studio\/(docx|docpdf)\.js$/, /^src\/markdown\.js$/, /^server\/(meetings|index)\.js$/, /^test\/lib\/docxcheck\.mjs$/] },
  // Several meetings selected together: Export… as one document (PDF, Word, Markdown, Studio) and Send
  // to Chief of Staff, at a desk and on a phone through a relay.
  { name: 'meetings-export-zip', build: 'dist', browser: true, minutes: 7, covers: [/^server\/(meetexport|zipout|zip|meetsmart|meetshrink|meetsound|meetvideo|meetings|index)\.js$/, /^shared\/(meetseries|meetdoc|meetdocx|passit)\.js$/, /^server\/tools\/docpdf\.js$/, /^src\/components\/meetings\/(exportall|exporting|bulk|actions|several|Meetings|RailMeetings)\.jsx?$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/share\/(out\.js|ShareOut\.jsx)$/, /^test\/stand-ins\/(video-encoder\.cjs|model\.mjs|relay\.mjs)$/, /^test\/fixtures\/clip\.mp4$/, /^test\/lib\/docxcheck\.mjs$/] },
  // A daily scrum as people have them: long names, notes, a board and suggestions, on each screen.
  { name: 'meeting-scrum', build: 'dist', browser: true, minutes: 3, covers: [/^server\/(meetings|meetboard|chatmodels)\.js$/, /^src\/components\/meetings\/(Meetings|FloatCard|assist|board|choice|context|smart|recording|work)\.jsx?$/, /^src\/components\/meetings\/(meetings|smart)\.css$/] },
  { name: 'meeting-smart', build: 'dist', browser: true, minutes: 5, covers: [/^server\/(meetsmart|meetings|index)\.js$/, /^shared\/(meetdoc|meetdocx)\.js$/, /^src\/components\/meetings\/(smart|exporting|Meetings|bulk)\.(jsx?|css)$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/components\/studio\/docpdf\.js$/, /^test\/stand-ins\/model\.mjs$/, /^test\/lib\/docxcheck\.mjs$/] },
  { name: 'meetings-several', build: 'dist', browser: true, minutes: 6, covers: [/^src\/components\/meetings\/(several|bulk|exporting|actions|Meetings|RailMeetings)\.jsx?$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/components\/studio\/(docx|docpdf)\.js$/, /^src\/share\/(out\.js|ShareOut\.jsx)$/, /^src\/components\/Composer\.jsx$/, /^server\/(meetings|index)\.js$/, /^test\/stand-ins\/(relay\.mjs|helper-claude\.cjs)$/] },
  { name: 'meeting-crop', build: 'dist', browser: true, covers: [/^src\/components\/meetings\/(crop\.js|cropping\.jsx|screen\.js|recording\.jsx|Meetings\.jsx)$/, /^src\/components\/settings\/Meetings\.jsx$/, /^server\/(meetings|index)\.js$/, /^test\/lib\/callwindows\.mjs$/] },
  { name: 'review-pairing', build: null, covers: [/^server\/relay\.js$/, /^scripts\/cli\.js$/, /^relay\//, /^test\/stand-ins\/relay\.mjs$/] },
  // Remote Screen and Preview: another computer's screen and its agents' apps, end to end through the relay stand-in.
  { name: 'remote-screen', build: 'dist', browser: true, minutes: 10, covers: [/^server\/(remote|remoteinput|letin|screentell|notify|push|devpreview|servers|machines|machinepages|relay|index)\.js$/, /^shared\/remote\.js$/, /^src\/components\/remote\//, /^src\/components\/(Preview|Machines|RemoteAgent)\.jsx$/, /^src\/(api|App|main)\.jsx?$/, /^desktop\/remote\.js$/, /^test\/stand-ins\/relay\.mjs$/, /^test\/lib\/linkclient\.mjs$/] },
  // What a security review of remote access found, each kept found: Tailscale's headers, the lockout, the device list, what a device is told, previews.
  { name: 'remote-security', build: 'dist', browser: true, covers: [/^desktop\/controlask\.js$/, /^src\/components\/remote\/ControlQuestion\.jsx$/, /^server\/(remote|letin|screentell|devpreview|servers|machines|machinepages|apiauth|guard|phone|relay|push|transfers|inbox|attach|index)\.js$/, /^server\/runtime\/builtin\.js$/, /^shared\/remote\.js$/, /^desktop\/remote\.js$/, /^src\/components\/remote\/(NotLetIn|Settings)\.jsx$/, /^src\/components\/(NeedsYou|Machines)\.jsx$/, /^src\/components\/settings\/About\.jsx$/, /^src\/(api|main)\.jsx?$/, /^relay\/web\//, /^test\/stand-ins\/relay\.mjs$/, /^test\/lib\/linkclient\.mjs$/] },
  // Pass It: words, links, pictures and files between your devices, end to end through two relays; a
  // password manager's copies never passed; limits; only your own devices; Copy Here, Paste There.
  { name: 'pass-it', build: null, minutes: 3, covers: [/^server\/(passit|clipboard|machines|relay|relayproof|letin|remote|index)\.js$/, /^shared\/passit\.js$/, /^native\/bridgeclip\.swift$/, /^scripts\/calltap\.js$/, /^relay\/web\/link\.js$/, /^test\/stand-ins\/relay\.mjs$/, /^test\/lib\/linkclient\.mjs$/] },
  // Pass It's screens: Settings › Devices & Access › Pass It on the computer and on a phone paired
  // through the relay, and the phone apps' clipboard (stood in for), in both browsers.
  { name: 'pass-it-ui', build: 'dist', browser: true, minutes: 4, covers: [/^src\/components\/settings\/(PassIt\.jsx|passit\.css|search\.js)$/, /^src\/(passit|copy|download)\.js$/, /^src\/components\/Settings\.jsx$/, /^server\/(passit|clipboard)\.js$/, /^shared\/(passit|places)\.js$/, /^test\/stand-ins\/relay\.mjs$/] },
  // Finding a thread by what it was about, on one computer (server/find.js): who may ask, too.
  { name: 'find', build: null, covers: [/^server\/(find|search|otherlogs|agenttokens|archive|frontdesk|botruns|delegate|apiauth)\.js$/, /^shared\/(findwords|findclean)\.js$/, /^test\/lib\/findlogs\.mjs$/] },
  // The Chief of Staff finding one, here and on linked computers, and resuming it.
  { name: 'find-chief', build: null, covers: [/^server\/(find|machines)\.js$/, /^chief\//, /^test\/lib\/findlogs\.mjs$/] },
  { name: 'devices', build: null, covers: [/^server\/(machines|relay|index)\.js$/, /^relay\//, /^test\/stand-ins\/relay\.mjs$/] },
  // Another of your computers that can't reach this one: said as it is, and back by itself where it can.
  { name: 'devices-reach', build: null, covers: [/^server\/(machines|relay|letin|remote|index)\.js$/, /^relay\/web\/link\.js$/, /^test\/stand-ins\/relay\.mjs$/, /^test\/lib\/linkclient\.mjs$/] },
  // A phone paired with one computer, on your others through their own relays: what each computer decides.
  { name: 'phone-handoff', build: null, minutes: 4, covers: [/^server\/(machines|relay|remote|letin|notify|push|index)\.js$/, /^relay\/web\/link\.js$/, /^shared\/telemetry-schema\.json$/, /^test\/stand-ins\/(relay\.mjs|claude\.cjs)$/, /^test\/lib\/linkclient\.mjs$/] },
  { name: 'phone-handoff-security', build: null, minutes: 8, covers: [/^server\/(machines|relay|remote|letin|relayproof|index)\.js$/, /^relay\/web\/link\.js$/, /^test\/stand-ins\/relay\.mjs$/, /^test\/lib\/linkclient\.mjs$/] },
  // Who keeps a phone, allows a computer or links one: you, never a program with the key or a browser tab.
  { name: 'device-kept', build: null, covers: [/^server\/(index|account|terminalcode|machines|relay|relayproof|remote|screenpilot|windowkey)\.js$/, /^relay\/web\/link\.js$/, /^scripts\/(cli|localapi)\.js$/, /^test\/stand-ins\/relay\.mjs$/, /^test\/lib\/linkclient\.mjs$/] },
  { name: 'device-kept-ui', build: 'dist', browser: true, covers: [/^src\/relayapi\.js$/, /^src\/components\/Machines\.jsx$/, /^src\/components\/settings\/Relay\.jsx$/, /^server\/relay\.js$/, /^test\/stand-ins\/relay\.mjs$/] },
  // What changes who may connect or link, only from the computer itself: never through another's /m/ proxy.
  { name: 'computer-only-routes', build: null, covers: [/^server\/(index|machines|machinepages|relay|relayproof|remote|screentell|backup|account|letin|issues)\.js$/, /^relay\/web\/link\.js$/, /^test\/stand-ins\/(relay|accounts)\.mjs$/, /^test\/lib\/linkclient\.mjs$/] },
  // Setting an agent up from its row, what goes wrong, and where the first run's old questions went.
  { name: 'agent-setup', build: 'dist', browser: true, covers: [/^server\/groks\.js$/, /^test\/lib\/groks\.mjs$/, /^src\/(agentSetup|lazy)\.jsx?$/, /^src\/components\/(AgentSetup|Onboarding|SignIn|SignInSheet|LiveShell)\.jsx$/, /^src\/components\/agentSetup\.css$/, /^src\/components\/settings\/(Agents|You|Relay)\.jsx$/, /^src\/components\/meetings\/obsidianoffer\.jsx$/, /^server\/(index|agentsetup|firstrun|accounts|providers|nodejs|obsidian|relay)\.js$/, /^test\/stand-ins\/(installer|claude|codex)\.cjs$/, /^test\/stand-ins\/relay\.mjs$/] },
  { name: 'setup-safe', build: null, covers: [/^server\/(index|agentsetup|setuptabs|signincode|firstrun|nodejs)\.js$/, /^server\/runtime\/(index|builtin)\.js$/, /^test\/stand-ins\/(installer|claude)\.cjs$/, /^test\/stand-ins\/disk\.mjs$/] },
  { name: 'setup-all', build: 'dist', browser: true, covers: [/^src\/components\/(SetupAll|SetupChip|PermissionFix|LiveShell)\.jsx$/, /^src\/components\/settings\/Agents\.jsx$/, /^src\/(setupPlan|App)\.jsx?$/, /^server\/(index|speech|voice|fixes|nodejs|gitready)\.js$/, /^scripts\/setup-mac\.sh$/, /^test\/stand-ins\/(installer|xcode-select)\.cjs$/] },
  { name: 'setup-mac', build: null, covers: [/^scripts\/setup-mac\.sh$/, /^test\/stand-ins\/xcode-select\.cjs$/] },
  // An agent's first-run screens, answered by themselves, and a permission question never taken for one.
  { name: 'first-run', build: 'dist', browser: true, minutes: 3, covers: [/^server\/(firstrun|delegate)\.js$/, /^server\/runtime\/builtin\.js$/, /^src\/components\/(FirstRun\.jsx|questionParse\.js)$/] },
  { name: 'new-install', build: 'dist', browser: true, minutes: 8, covers: [/^src\/components\/(Onboarding|AgentSetup|SignIn|FirstRun|Home|NewAgent|ModelChip|Console|SetupChip)\.jsx$/, /^src\/components\/settings\/Providers\.jsx$/, /^src\/(App|api|agentSetup)\.jsx?$/, /^server\/(index|agentsetup|agents|accounts|firstrun|nodejs|providers|chatagent|chatmodels|places|projects|gitready)\.js$/] },
  { name: 'usage-counts', build: 'dist', browser: true, covers: [/^desktop\/menubar\.js$/, /^server\/(system|boards)\.js$/, /^src\/components\/crashReport\.css$/, /^src\/components\/StatsNotice\.jsx$/, /^src\/activeTime\.js$/, /^src\/main\.jsx$/, /^server\/counts\.js$/, /^shared\/telemetry-schema\.json$/, /^src\/components\/settings\/(UsageCounts\.jsx|counts\.css|About\.jsx)$/, /^server\/(index|agents)\.js$/] },
  { name: 'phone-parity', build: 'dist', browser: true, covers: [/^src\/App\.jsx$/, /^src\/components\/(PhoneTabs|Palette|Settings|Rail|Home|NeedsHome|Dock)\.jsx$/, /^src\/components\/phonetabs\.css$/, /^src\/styles\.css$/] },
  // The phone's tabs: one row that scrolls sideways with every place in it, each shown in its body.
  { name: 'phone-tabs', build: 'dist', browser: true, covers: [/^src\/components\/(PhoneTabs|Settings|Manual|History|NeedsYou|Icon)\.jsx$/, /^src\/components\/(phonetabs|needsyou|manual)\.css$/, /^src\/(App\.jsx|phoneBack\.js|appearance\.js|styles\.css)$/, /^src\/components\/bots\/bots\.js$/] },
  // How things are drawn on a phone with long content: every excerpt of a reply as plain words, Home's
  // menus at the row's size, every tab's body clear of the tabs, Chat's long notices and the tray's head.
  { name: 'phone-formatting', build: 'dist', browser: true, covers: [/^shared\/(excerpt|cloud\/follow)\.js$/, /^server\/(transcripts|needsyou|agentmap|previews)\.js$/, /^src\/components\/(NeedsHome|NeedsYou|Board|AgentMap|Rail|History|Routines|ChiefTasks|Subagents|Console|CloudConsole|PhoneTabs|Usage)\.jsx$/, /^src\/components\/(needshome|needsyou|phonetabs)\.css$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/(App\.jsx|styles\.css)$/, /^test\/stand-ins\/claude\.cjs$/] },
  // Long names on a phone: every screen that shows one, within the screen, a name cut short ending in "…".
  { name: 'phone-long-names', build: 'dist', browser: true, minutes: 4, covers: [/^src\/styles\.css$/, /^src\/components\/(NeedsHome|Board|Machines)\.jsx$/, /^src\/components\/(needshome|board-mobile)\.css$/, /^src\/components\/meetings\/(meetings\.css|people\.jsx)$/] },
  // Back on a phone through the phone page: the apps' own Back, and the page loaded again (switching computers) never leaving Bridge AI's frame blank.
  { name: 'phone-back', build: 'dist', browser: true, covers: [/^src\/(phoneBack|App)\.jsx?$/, /^relay\/web\/(shell|index)\./, /^test\/stand-ins\/relay\.mjs$/] },
  { name: 'phone-fresh', build: 'dist', browser: true, covers: [/^src\/(fresh|App|api)\.jsx?$/, /^src\/components\/TopNotes\.jsx$/, /^relay\/web\//, /^server\/index\.js$/, /^test\/stand-ins\/relay\.mjs$/] },
  // The phone page's service worker not getting there: Bridge AI opens with one that's active, or the page says why, with Try again.
  { name: 'phone-worker', build: 'dist', browser: true, covers: [/^relay\/web\/(shell|sw|index)\./, /^relay\/build\.js$/, /^test\/stand-ins\/relay\.mjs$/] },
  { name: 'phone-meetings', build: 'dist', browser: true, covers: [/^src\/components\/meetings\//, /^src\/(App|api)\.jsx?$/, /^src\/styles\.css$/, /^server\/(meetings|speech|index)\.js$/] },
  { name: 'phone-clear', build: 'dist', browser: true, covers: [/^src\/components\/(Icon|Console|PhoneTabs|Composer)\.jsx$/, /^src\/(styles|dictation\/dictation)\.css$/, /^src\/App\.jsx$/] },
  { name: 'phone-composer', build: 'dist', browser: true, covers: [/^src\/enter\.js$/, /^src\/components\/EnterHint\.jsx$/, /^src\/components\/(Composer|ModelChip|Console|Handoff|Rail)\.jsx$/, /^src\/styles\.css$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'mention-meetings', build: 'dist', browser: true, covers: [/^src\/components\/Composer\.jsx$/, /^src\/styles\.css$/, /^server\/(meetings|machines|index)\.js$/, /^shared\/mentions\.js$/, /^test\/stand-ins\/(relay|older-meetings)\.mjs$/, /^test\/stand-ins\/claude\.cjs$/] },
  // Several meetings and files ticked in the @ list at once, at a desk and on a phone.
  { name: 'mention-multi', build: 'dist', browser: true, covers: [/^src\/components\/Composer\.jsx$/, /^src\/styles\.css$/, /^server\/(meetings|mentions)\.js$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'mention-mail', build: 'dist', browser: true, covers: [/^src\/components\/Composer\.jsx$/, /^src\/styles\.css$/, /^server\/(mail|mailparse|machines|index)\.js$/, /^test\/stand-ins\/(relay|mailbox)\.mjs$/, /^test\/stand-ins\/claude\.cjs$/] },
  // @screen: an agent given this computer's screen for a task (screenuse.js and what it uses).
  { name: 'screen-use', build: 'dist', browser: true, minutes: 9, covers: [/^server\/(screenuse|screentools|screenmcp|remote|remoteinput|screentell|apiauth|queue|windowkey|relayproof|cuagent|search|insights|index)\.js$/, /^server\/runtime\/builtin\.js$/, /^shared\/remote\.js$/, /^src\/components\/(ScreenUse|Composer|Console|Machines)\.jsx$/, /^src\/components\/remote\/(Capture|Here|ScreenView)\.jsx$/, /^src\/components\/remote\/remote\.css$/, /^src\/(pwa\.js|styles\.css)$/, /^desktop\/(main|preload)\.js$/, /^test\/stand-ins\/(relay\.mjs|claude\.cjs)$/, /^test\/lib\/linkclient\.mjs$/] },
  // Computer Use found and set up without the manual: its ways in (the sidebar, a phone's More, ⌘K,
  // Settings, its key held or tapped), one setup ticking by itself (the wrong app said), Remote Screen
  // and Preview for other devices only, what it says when it can't start, Settings search.
  { name: 'computer-use', build: 'dist', browser: true, minutes: 6, covers: [/^src\/components\/(ScreenPilot|ComputerUseSetup|PermissionsPanel|ScreenHandover|ScreenUse|Rail|PhoneTabs|Palette|Icon)\.jsx$/, /^src\/computerUseKey\.js$/, /^src\/components\/settings\/(You|Permissions)\.jsx$/, /^desktop\/(macmode|main)\.js$/, /^src\/components\/remote\/(ScreenView|Settings|remote)\.jsx?$/, /^src\/components\/settings\/search\.js$/, /^src\/(App\.jsx|permissions\.js)$/, /^server\/(screenpilot|remote|remoteinput|calls|applimits)\.js$/, /^src\/styles\.css$/] },
  // Screen Pilot and @screen's computer tool (screenpilot.js, screenexec.js), the companion and what
  // the screen's pictures leave out (desktop/remote.js, bridgecapture --exclude), Antigravity CLI's tools.
  { name: 'screen-pilot', build: null, minutes: 2, covers: [/^shared\/screenpilot\.js$/, /^server\/(screenpilot|screenexec|screentools|screenmcp|screenuse|applimits|signstore|cuagent)\.js$/, /^src\/components\/ScreenPilot\.jsx$/, /^desktop\/remote\.js$/, /^native\/bridgecapture\.swift$/, /^scripts\/calltap\.js$/] },
  { name: 'phone-tools', build: ['dist-tools', 'dist'], browser: true, minutes: 6, covers: [/^src\/phonetools\//, /^src\/(textkit|tools|calc|effwords|counts|download)\.js$/, /^src\/components\/tools\/(ToolsPage|ToolHost|Instant|fields|Calculate|CalcHost|JobTray)\.jsx$/, /^src\/components\/tools\/toolsapi\.js$/, /^shared\/calc\//, /^src\/components\/tools\/tools\.css$/, /^src\/components\/Icon\.jsx$/, /^shared\/pdfpages\.js$/, /^relay\/web\/(shell\.js|index\.html)$/, /^vite\.config\.js$/] },
  { name: 'first-load', build: 'dist', browser: true, covers: [/^index\.html$/, /^src\/main\.jsx$/, /^shared\/firstload\.js$/, /^server\/builtpage\.js$/] },
  { name: 'steady-click', build: 'dist', browser: true, covers: [/^src\/(steadyclick\.js|main\.jsx)$/, /^src\/components\/Rail\.jsx$/] },
  { name: 'quiet-links', build: 'dist', browser: true, minutes: 2, covers: [/^src\/(pulse|api)\.js$/, /^server\/index\.js$/] },
  { name: 'lazy-retry', build: 'dist', browser: true, minutes: 5, covers: [/^src\/(lazyRetry\.js|lazy\.jsx|App\.jsx|api\.js)$/, /^src\/components\/tools\/(CalcHost|ToolHost|ToolsPage|Calculate)\.jsx$/, /^src\/components\/meetings\/transcribehost\.jsx$/, /^src\/components\/studio\/(Studio|pdf\/PdfView)\.jsx$/, /^src\/phonetools\/PhoneHost\.jsx$/, /^relay\/web\/(shell|sw)\.js$/] },
  { name: 'demo-ui', build: 'dist-demo', browser: true, covers: [/^src\/demo\//, /^src\/standalone\//, /^src\/components\/meetings\//, /^src\/(App|api)\.jsx?$/, /^src\/chatmd\.js$/, /^src\/components\/(AiConsent|NeedsHome|NeedsYou|Console)\.jsx$/, /^src\/components\/(needshome|needsyou)\.css$/, /^src\/components\/tools\/ToolsPage\.jsx$/, /^vite\.config\.js$/] },
  // What an agent's reply is made of, as Chat draws it: lists, nested, numbered, and what only looks like one.
  { name: 'chat-markdown', build: null, covers: [/^src\/chatmd\.js$/, /^src\/components\/Console\.jsx$/] },
  // Your OK on a phone before what you send goes to an AI provider: every route that sends refused
  // until it's allowed, the sheet on the phone page and in the demo (built by the test when it's
  // older than its source), Settings' list, the computer's window never asked.
  { name: 'ai-consent', build: 'dist', browser: true, minutes: 10, covers: [/^server\/(aiconsent|chatmodels|consult|speech|modellist|meetprep|pr|botsetup|inbox|settings|insights|meetitems|frontdesk|index|counts)\.js$/, /^shared\/(aiproviders|places)\.js$/, /^src\/(aiconsent|api|counts|App)\.jsx?$/, /^src\/components\/(AiConsent\.jsx|aiconsent\.css|Console\.jsx|NeedsYou\.jsx|Settings\.jsx|NewCloudAgent\.jsx|CloudHome\.jsx)$/, /^src\/components\/settings\/(AiProviders|Phone|About|search)\.jsx?$/, /^src\/components\/files\/Assist\.jsx$/, /^src\/(standalone|demo|cloud)\//, /^PRIVACY\.md$/, /^test\/stand-ins\/(claude\.cjs|model\.mjs|relay\.mjs)$/, /^test\/lib\/linkclient\.mjs$/] },
  { name: 'herdr', build: null, covers: [/^server\/runtime\/(herdr[\w-]*|index)\.js$/, /^server\/(index|agents|chatagent)\.js$/] },
  { name: 'saves', build: null, covers: [/^server\/paths\.js$/] },
  // Bridge AI Screen, the helper app that alone holds Screen Recording, Accessibility and Input
  // Monitoring on a Mac (so agents, which run as Bridge AI's, never do): its words and what it
  // refuses, the server's pipe through the app, the real helper built here (a test build and a release
  // build), the screen as pictures through it, Bridge AI's own permissions taken off, and the built
  // app's helper (after-pack, sign, stage, smoke, release). Its two builds of the helper with swiftc
  // take most of its time: about 2.5 minutes on CI's Mac alone, over 3 beside other tests there
  // (#492), and 4 to 4.5 on a busy computer.
  { name: 'screen-helper', build: null, minutes: 6, covers: [/^native\/(bridgescreen|bridgecapture|bridgekeys|callwatch)\.(swift|plist)$/, /^desktop\/(screenhelper|owngrants|appstate|serverflags|heldroot|controlask|floatfit|tile|remote|screenpick|permissions|dictation|after-pack|sign|stage|main|preload|tile-preload)\.js$/, /^src\/components\/meetings\/callevent\.js$/, /^desktop\/entitlements\.screen\.mac\.plist$/, /^desktop\/package\.json$/, /^server\/(screenhelper|calls|remoteinput|lockdown|paths|builtpage|files)\.js$/, /^server\/tools\/(index|text)\.js$/, /^scripts\/(calltap|smoke)\.js$/, /^\.github\/workflows\/release\.yml$/, /^test\/stand-ins\/bridgescreen\.cjs$/] },
  { name: 'screen-video', build: null, browser: true, minutes: 2, covers: [/^native\/bridgecapture\.swift$/, /^src\/components\/remote\/(helperStream\.js|Capture\.jsx)$/, /^desktop\/remote\.js$/, /^scripts\/calltap\.js$/] },
  { name: 'desktop-menu', build: null, covers: [/^desktop\/(contextmenu|main)\.js$/, /^desktop\/package\.json$/] },
  { name: 'packed-start', build: null, covers: [/^desktop\/[\w-]+\.js$/, /^desktop\/package\.json$/, /^test\/stand-ins\/packed-main\.cjs$/] },
  { name: 'float-window', build: null, covers: [/^desktop\/(floatfit|floatshare|main)\.js$/] },
  // Every window whole on a screen, as it opens and as the screens change (desktop/onscreen.js); the
  // pages the app shows itself, with nothing from its own copy on them (desktop/splash.js).
  { name: 'window-onscreen', build: null, covers: [/^desktop\/(onscreen|splash|main|askapp|dictation|remote)\.js$/, /^desktop\/package\.json$/, /^public\/mark\.svg$/] },
  // Every route that answers, allows, sends or approves for you waits while an agent has the screen.
  { name: 'agent-hold', build: null, covers: [/^server\/.*\.js$/, /^shared\/cloud\/.*\.js$/] },
  { name: 'class-names', build: null, covers: [/^src\/.*\.(jsx?|css)$/] },
  // Each file the app's main process loads is in the packed app.
  { name: 'packed', build: null, covers: [/^desktop\/[^/]+\.(js|json|html)$/] },
  // Enter in a message box: the rule (src/enter.js), and that every box that sends on Enter takes it from there.
  { name: 'smart-enter', build: null, covers: [/^src\/enter\.js$/, /^src\/components\/.*\.jsx$/] },
  { name: 'float-card-window', build: 'dist', covers: [/^desktop\/(floatfit|floatshare|main|preload|package)\.js(on)?$/, /^src\/components\/meetings\/(FloatCard|prep|recording|assist)\.jsx$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/i18n\//, /^src\/styles\.css$/, /^test\/stand-ins\/float-window\.cjs$/] },
  // Bridge AI in the menu bar all day, in real Electron with a stand-in Tray (nothing shows in this computer's menu bar).
  { name: 'smart-card', build: 'dist', browser: true, minutes: 10, covers: [/^desktop\/(card|menubar|main|preload|screenshot|floatfit|render-icons)\.js$/, /^desktop\/package\.json$/, /^desktop\/tray\//, /^server\/(needsyou|notify)\.js$/, /^shared\/(focus|excerpt|agentname|firstload|unseen)\.js$/, /^src\/card\//, /^src\/components\/(NeedsYou|StatusMenu)\.jsx$/, /^src\/components\/(questionParse\.js|AllOf\.jsx)$/, /^src\/(App|main|lazy)\.jsx$/, /^src\/(api|windowEvents)\.js$/, /^src\/voice\/Talk\.jsx$/, /^test\/lib\/smartcard\.mjs$/, /^test\/stand-ins\/menubar-app\.cjs$/] },
  { name: 'menu-bar', build: 'dist', covers: [/^desktop\/(menubar|main|preload|floatshare|render-icons)\.js$/, /^desktop\/package\.json$/, /^desktop\/tray\//, /^server\/(calendar|meetprep|counts)\.js$/, /^src\/components\/settings\/You\.jsx$/, /^src\/components\/meetings\/recording\.jsx$/, /^src\/(main\.jsx|windowEvents\.js)$/, /^shared\/(telemetry-schema\.json|focus\.js)$/, /^test\/stand-ins\/menubar-(app|opened)\.cjs$/] },
  { name: 'room-voices', build: null, covers: [/^server\/(voices|speech|asr|asr-worker|machine|meetings)\.js$/, /^test\/stand-ins\/(sherpa\.cjs|model\.mjs)$/] },
  { name: 'builtin-model', build: 'dist', browser: true, covers: [/^server\/(llm|localfetch|modelfit|gguf|chatmodels|consult|meetings|machine|index)\.js$/, /^src\/components\/settings\/(Providers|Dictation)\.jsx$/, /^scripts\/llama\.js$/, /^test\/stand-ins\/llama-server\.mjs$/] },
  { name: 'open-models', build: 'dist', browser: true, covers: [/^scripts\/(newmodels|openmodels)\.mjs$/, /^shared\/open-models\.json$/, /^server\/(llm|modelfit|gguf|hfhub|machine|chatmodels|index)\.js$/, /^src\/components\/models\//, /^src\/components\/settings\/Providers\.jsx$/, /^src\/components\/(Rail|PhoneTabs)\.jsx$/, /^test\/stand-ins\/(huggingface|llama-server)\.mjs$/] },
  // Claude Code, Codex and OpenCode on a model on this computer: the way to it (who can't reach it),
  // what each is started with, one model at a time; and what it looks like.
  { name: 'local-agents', build: null, minutes: 5, covers: [/^server\/(localagents|localgate|localhome|localfetch|llm|modelfit|agents|accounts|handoff|usagelog|transcripts|index)\.js$/, /^server\/runtime\/(builtin|spawn|ptyhost|hostlink)\.js$/, /^test\/stand-ins\/(local-agent\.cjs|llama-(server|agents)\.mjs)$/, /^test\/lib\/localagents\.mjs$/] },
  { name: 'local-chat', build: null, minutes: 3, covers: [/^server\/(localchat|localfetch|localgate|localhome|llm|chatmodels|chatagent|index)\.js$/, /^test\/stand-ins\/llama-/] },
  { name: 'local-switch', build: 'dist', browser: true, minutes: 3, covers: [/^server\/(models|handoff|localchat|localgate|localagents|llm|chatagent|chatmodels)\.js$/, /^src\/components\/(ModelChip|Handoff)\.jsx$/, /^src\/components\/picker\//, /^test\/stand-ins\/(llama-|local-agent)/] },
  { name: 'local-agents-ui', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(localagents|localgate|localhome|llm|handoff)\.js$/, /^src\/components\/(models|picker)\//, /^src\/components\/(NewAgent|Home|Handoff|ModelChip|Console)\.jsx$/, /^test\/stand-ins\/(local-agent\.cjs|llama-(server|agents)\.mjs)$/, /^test\/lib\/(localagents|picker)\.mjs$/] },
  { name: 'local-agents-security', build: null, covers: [/^server\/(localagents|localgate|localhome|localfetch|llm|talk|signins|accounts|promptsafe)\.js$/, /^test\/stand-ins\/(local-agent\.cjs|llama-(server|agents)\.mjs)$/, /^test\/lib\/localagents\.mjs$/] },
  { name: 'local-agents-memory', build: 'dist', browser: true, minutes: 3, covers: [/^server\/(localagents|llm|modelfit)\.js$/, /^src\/components\/models\//, /^src\/components\/(NewAgent|Home|Handoff)\.jsx$/] },
  { name: 'local-models', build: null, covers: [/^server\/(chatmodels|consult|meetings|insights|pr|providers|index)\.js$/, /^test\/stand-ins\/local-model\.mjs$/] },
  { name: 'model-lists', build: 'dist', browser: true, covers: [/^server\/(livemodels|chatmodels|consult|modellist|providers|meetings|agents|commands|prices|index)\.js$/, /^src\/components\/settings\/Providers\.jsx$/] },
  { name: 'model-jobs', build: 'dist', browser: true, covers: [/^server\/(modeljobs|modellist|botanswer|chatmodels|usagelog|meetings|meetprep|boards|signing|mailassist|pr|index)\.js$/, /^src\/components\/settings\/(Providers\.jsx|providers\.css|search\.js)$/, /^test\/stand-ins\/(model|local-model)\.mjs$/] },
  // Auto in Bridge AI's own chat (chatagent.js, router.js autoOrder): its order, failing over at a
  // limit and with no connection, the label under each reply, no model at all; on a computer and a phone.
  { name: 'chat-auto', build: 'dist', browser: true, covers: [/^src\/components\/picker\//, /^shared\/router\.js$/, /^server\/(chatagent|chatmodels|models|modellist|transcripts|index)\.js$/, /^src\/components\/(ModelChip|Home|NewAgent|Console)\.jsx$/, /^src\/styles\.css$/, /^test\/stand-ins\/(model|local-model)\.mjs$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'model-router', build: 'dist', browser: true, covers: [/^shared\/router\.js$/, /^server\/(autohandoff|modeljobs|modellist|meetings|handoff|transcripts|needsyou|fileinsights|backup|tools\/index|index)\.js$/, /^src\/components\/settings\/(ModelRouter\.jsx|Providers\.jsx|providers\.css|search\.js)$/, /^src\/components\/SetupAll\.jsx$/, /^test\/stand-ins\/(model|local-model|claude|codex)\.m?c?js$/] },
  { name: 'speech', build: null, covers: [/^server\/(speech|voice|asr|asr-worker|machine|meetmemory|meetings)\.js$/, /^test\/stand-ins\/(sherpa|whisper-cli)\.cjs$/] },
  // The speech engine that can't start or can't run: each cause said in words, no loop, a damaged model
  // set aside and downloaded again, and the list of the app's files a cleaner took (lockdown.js).
  { name: 'hunt', build: 'dist', browser: true, covers: [/^scripts\/hunt\.mjs$/] },
  { name: 'speech-start', build: null, covers: [/^server\/(speech|voice|asr|asr-worker|stderr|lockdown|paths|machine)\.js$/, /^test\/stand-ins\/(sherpa\.cjs|electron-node\.mjs|own-node\.mjs)$/] },
  // A week of use: the server started as the built app starts it, then aged as a computer ages it (asleep
  // overnight, the network down and behind a proxy, the disk full, a model's files damaged, the cleaner
  // of temporary files, the clock moved), with dictation, a meeting, an agent, Computer Use and the
  // update check used after each. A nightly's and a beta's tests have it whatever changed (test.yml).
  { name: 'week-of-use', build: null, minutes: 6, covers: [/^server\/(lockdown|paths|asr|asr-worker|stderr|speech|voice|meetings|meetsound|diskroom|updates|remote|screenpilot|modellist|appkeys|windowkey)\.js$/, /^server\/runtime\/(builtin|hostlink|ptyhost|hostid|spawn)\.js$/, /^desktop\/(serverflags|rootlist|stage)\.js$/, /^test\/stand-ins\/(clock|clock-files|disk|electron-node|no-github)\.mjs$/, /^test\/stand-ins\/(sherpa|claude|calltap|installer)\.cjs$/] },
  // The terminal host's socket in the temporary folder (a data folder at a long path): kept, listened on
  // again when a cleaner takes it, the same host reached by the next server; host.json's pid checked by
  // its start time, a host that can't be reached stopped with its agents, never a link followed.
  { name: 'host-socket', build: null, covers: [/^server\/runtime\/(hostlink|ptyhost|hostid)\.js$/] },
  // Bridge AI's tools (server/tools/, src/tools.js): each one's function on real files, every way in,
  // the launcher (⌘K and the Tools page), and the failures that say why. tools-mac: the Mac's own
  // helper (native/bridgetools), built and run on real files.
  { name: 'tools', build: null, covers: [/^server\/tools\//, /^src\/tools\.js$/, /^shared\/pdfpages\.js$/, /^server\/(files|explorer|counts|usagelog)\.js$/, /^shared\/telemetry-schema\.json$/, /^test\/lib\/toolfiles\.mjs$/, /^test\/fixtures\/locked-rc4\.pdf$/] },
  // Scan and Save QR (QrVaultTool.jsx, qrVaultStore.js): what a code holds read safely (Wi-Fi, links,
  // contacts; never a javascript: link), codes read from photos, Wi-Fi and link codes made, and the
  // vault kept on the device only, on a phone.
  { name: 'qr-vault', build: 'dist', browser: true, minutes: 3, covers: [/^src\/components\/tools\/(QrVaultTool\.jsx|qrVaultStore\.js|qr-vault\.css|Instant\.jsx)$/] },
  { name: 'tools-pdf-pack', build: null, covers: [/^server\/tools\/(pdf|pdfforms|docpdf|pdfextra|pdfunder|pictures|text|index|why)\.js$/, /^src\/tools\.js$/, /^server\/(mcptools|mcpdefs|office|index)\.js$/, /^shared\/telemetry-schema\.json$/, /^PRIVACY\.md$/, /^test\/lib\/toolfiles\.mjs$/] },
  { name: 'tools-text', build: null, covers: [/^server\/tools\/(text|index|why)\.js$/, /^src\/tools\.js$/, /^server\/(voicespeak|voicesound|doctext|chatmodels|modeljobs|usagelog)\.js$/, /^test\/stand-ins\/(bridgetools\.cjs|model\.mjs)$/, /^test\/lib\/toolfiles\.mjs$/] },
  // The local tools (src/textkit.js): the rules themselves, on odd input, and on files on the computer.
  { name: 'tools-local', build: null, covers: [/^src\/(textkit|tools)\.js$/, /^server\/tools\/(local|index)\.js$/, /^server\/(doctext|counts)\.js$/, /^shared\/telemetry-schema\.json$/, /^chief\/INSTRUCTIONS\.md$/, /^test\/lib\/toolfiles\.mjs$/] },
  // Calculate and Convert's engine (shared/calc): every calculator against answers worked out another way, with no browser.
  { name: 'calc', build: null, covers: [/^shared\/calc\//] },
  // ...in the app: ⌘K as you type, the Tools page's box, chips and forms, currency only when asked (a stand-in bank), the phone.
  { name: 'calc-ui', build: 'dist', browser: true, minutes: 5, covers: [/^shared\/calc\//, /^src\/components\/tools\/(Calculate\.jsx|calc\.css|ToolDialog\.jsx|ToolsPage\.jsx|toolsapi\.js)$/, /^src\/components\/(Palette|Icon)\.jsx$/, /^src\/(tools|copy|counts)\.js$/, /^server\/rates\.js$/] },
  { name: 'tools-mac', build: null, minutes: 6, covers: [/^native\/bridgetools\.swift$/, /^scripts\/calltap\.js$/, /^server\/tools\/(pdf|pdfextra|pictures|text|index)\.js$/, /^test\/lib\/toolfiles\.mjs$/] },
  // Bridge AI on a Mac beyond its own windows (server/macapp.js, Settings › You › On This Mac): which
  // app opens PDFs, with stand-ins for macOS; a PDF from Finder or the Dock in Studio; PDF to Pictures
  // and Crop PDF on a Mac's helper; Quick Actions in Finder (server/quickactions.js), in a Services
  // folder of the test's own, each run as Finder runs it; the Tools key and the menu bar only
  // (desktop/macmode.js, Electron stood in for); in the window, a browser tab and a phone.
  { name: 'mac-native', build: 'dist', browser: true, minutes: 6, covers: [/^server\/(macapp|quickactions)\.js$/, /^desktop\/(toolprogress|macmode)\.js$/, /^server\/tools\/(pdfextra|index)\.js$/, /^native\/bridgetools\.swift$/, /^test\/stand-ins\/bridgetools\.cjs$/, /^src\/components\/settings\/(You\.jsx|settings\.css|search\.js)$/, /^src\/components\/tools\/ToolHost\.jsx$/, /^desktop\/main\.js$/, /^shared\/telemetry-schema\.json$/] },
  { name: 'tools-doors', build: null, covers: [/^server\/tools\/index\.js$/, /^server\/(mcptools|mcpdefs|places|explorer|index)\.js$/, /^chief\/(bin\/bridge|INSTRUCTIONS\.md)$/, /^src\/tools\.js$/] },
  // Tools that keep your work (kept.js), long jobs (awake.js, the Dock: desktop/toolprogress.js and the
  // menu bar), the switch for each tool AI apps and Terminal may run, and `bridge-ai tool`.
  { name: 'tools-keep', build: null, minutes: 3, covers: [/^server\/tools\/(index|kept)\.js$/, /^server\/(awake|mcptools|mcp|notify|relay|index)\.js$/, /^scripts\/(cli|localapi)\.js$/, /^src\/tools\.js$/, /^desktop\/(toolprogress|menubar)\.js$/] },
  // ...and in the app: the form as you left it, Running and Recent, Home, a job that keeps going with
  // the window closed, the phone, Settings' switches and the wider form.
  { name: 'tools-keep-ui', build: 'dist', browser: true, minutes: 4, covers: [/^server\/tools\/(index|kept)\.js$/, /^src\/components\/tools\//, /^src\/components\/tiles\/(parts\.jsx|home\.css)$/, /^src\/components\/settings\/(You|BridgeServer|search)\.jsx?$/, /^src\/components\/settings\/(mcp|settings)\.css$/, /^src\/(tools|pwa)\.js$/] },
  // This computer's readings, the tools with screens of their own (server/tools/machine.js): what
  // each reads (networkQuality, a battery's reports, dd), a folder measured, the tiny disk test, with
  // stand-ins for the network test and the battery; and their screens, on a computer and a phone.
  { name: 'tools-screens', build: null, covers: [/^server\/tools\/(machine|why)\.js$/, /^test\/stand-ins\/(networkquality\.cjs|battery-report\.cjs|speedtest\.mjs)$/, /^test\/fixtures\/machine\//] },
  // What's Using Space's Recommendations (server/tools/space.js): what it finds and its maths, where
  // it can't run, and the Trash (only what was found and shown), on a made-up home with stand-ins.
  { name: 'tools-space', build: null, covers: [/^server\/tools\/(space|machine|why)\.js$/, /^server\/files\.js$/, /^test\/stand-ins\/(trash|mdls|mdfind|docker|battery-report)\.cjs$/, /^test\/fixtures\/machine\/docker-df\.txt$/] },
  // Who may move them from another of your computers, linked, and through Tailscale (no browser).
  { name: 'tools-space-across', build: null, minutes: 3, covers: [/^server\/tools\/(space|index)\.js$/, /^server\/(windowkey|relayproof|guard|machines|index)\.js$/] },
  { name: 'tools-space-ui', build: 'dist', browser: true, minutes: 5, covers: [/^src\/components\/tools\/(SpaceRecs|MachineTool|ToolHost)\.jsx$/, /^src\/components\/tools\/tools\.css$/, /^src\/components\/tiles\/(parts\.jsx|home\.css)$/, /^server\/tools\/(space|index)\.js$/, /^server\/(files|windowkey|relayproof|index)\.js$/, /^test\/stand-ins\/(trash|mdls|mdfind|docker)\.cjs$/] },
  { name: 'tools-screens-ui', build: 'dist', browser: true, minutes: 4, covers: [/^src\/components\/tools\/(MachineTool|ToolHost|ToolsPage|toolsapi|fields|JobTray)\.jsx?$/, /^src\/components\/tools\/tools\.css$/, /^src\/tools\.js$/, /^src\/components\/Palette\.jsx$/, /^server\/tools\/(machine|index)\.js$/, /^server\/(explorer|projects)\.js$/, /^test\/stand-ins\/(networkquality\.cjs|battery-report\.cjs|speedtest\.mjs|open\.cjs|mdls\.cjs)$/, /^test\/fixtures\/machine\//] },
  { name: 'tools-pq', build: null, covers: [/^server\/tools\/(security|securityhello|webget|index|why)\.js$/, /^server\/(windowkey|apiauth|index)\.js$/, /^src\/tools\.js$/, /^test\/stand-ins\/pq-servers\.mjs$/] },
  { name: 'tools-pq-ui', build: 'dist', browser: true, minutes: 4, covers: [/^src\/components\/tools\/(SecurityCheck|ToolHost|ToolsPage|MachineTool|Instant|fields|JobTray|toolsapi)\.jsx?$/, /^src\/components\/tools\/tools\.css$/, /^src\/(tools|lazy|textkit)\.jsx?$/, /^server\/tools\/(security|securityhello|index)\.js$/, /^server\/(windowkey|relayproof|clipboard|index)\.js$/, /^shared\/passit\.js$/, /^test\/stand-ins\/pq-servers\.mjs$/] },
  // Post-Quantum Check's This Computer (server/tools/pqlocal.js): each check and fix with stand-ins for
  // the system's programs, who may, and after an update; and its screen, Needs You's card and the phone.
  { name: 'tools-pq-local', build: null, minutes: 2, covers: [/^server\/tools\/(pqlocal|security|why)\.js$/, /^server\/(windowkey|apiauth|index|home)\.js$/, /^test\/stand-ins\/(pq-local\.cjs|pq-servers\.mjs)$/] },
  { name: 'tools-pq-local-ui', build: 'dist', browser: true, minutes: 4, covers: [/^src\/components\/tools\/(SecurityLocal|SecurityCheck|ToolHost|MachineTool)\.jsx$/, /^src\/components\/tools\/tools\.css$/, /^src\/components\/(NeedsYou|NeedsHome)\.jsx$/, /^src\/(tools|lazy)\.jsx?$/, /^server\/tools\/pqlocal\.js$/, /^server\/(windowkey|relayproof|index)\.js$/, /^test\/stand-ins\/pq-local\.cjs$/] },
  { name: 'tools-ui', build: 'dist', browser: true, minutes: 6, covers: [/^src\/components\/tools\//, /^src\/tools\.js$/, /^src\/components\/(Palette|Rail|FileExtras|Files|Composer|Icon)\.jsx$/, /^src\/components\/files\/(Explorer|views)\.jsx$/, /^src\/components\/studio\/(Studio|HomeFiles)\.jsx$/, /^src\/components\/settings\/Features\.jsx$/, /^src\/App\.jsx$/, /^server\/tools\//, /^test\/stand-ins\/bridgetools\.cjs$/, /^test\/lib\/toolfiles\.mjs$/] },
  // Screenshot Studio: a scrolling page joined, the frame's sizes, Blur and Redact as an attacker reads
  // them, a PNG with nothing else in it, the desktop app's part (Bridge AI Screen and Electron stood
  // in for) and bridgecapture shot's test build; then the studio in the app, on a computer and a phone.
  { name: 'screenshot', build: null, minutes: 2, covers: [/^src\/components\/tools\/shotkit\.js$/, /^desktop\/(screenshot|main|preload|senders|screenhelper|package)\.js(on)?$/, /^native\/bridgecapture\.swift$/, /^scripts\/calltap\.js$/] },
  { name: 'screenshot-ui', build: 'dist', browser: true, minutes: 5, covers: [/^src\/components\/tools\/(ScreenshotStudio|ShotBar|ToolHost|ToolsPage|shotkit|shotdraw|screenshot)\.(jsx?|css)$/, /^src\/tools\.js$/, /^src\/(lazy|main)\.jsx$/, /^src\/(wallpaper|download|counts)\.js$/, /^server\/tools\/index\.js$/] },
  { name: 'transcribe-files', build: null, covers: [/^server\/(meetfiles|audiofile|meetings|speech|asr|asr-worker|voices|machine|index)\.js$/, /^shared\/telemetry-schema\.json$/, /^test\/stand-ins\/(afconvert|sherpa)\.cjs$/, /^test\/lib\/harness\.mjs$/] },
  { name: 'transcribe-files-ui', build: 'dist', browser: true, covers: [/^src\/components\/meetings\/(TranscribeFiles|transcribehost|Meetings|exporting|tools)\.jsx?$/, /^src\/components\/meetings\/(transcribefiles|exporting)\.js$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/(App|download|api)\.jsx?$/, /^src\/styles\.css$/, /^server\/(meetfiles|audiofile|meetings|index)\.js$/, /^test\/stand-ins\/(afconvert|sherpa)\.cjs$/, /^test\/fixtures\/tone\.ogg$/] },
  { name: 'voice-ui', build: 'dist', browser: true, covers: [/^src\/components\/settings\/(Voice|Meetings)\.jsx$/, /^src\/components\/(Composer|Settings)\.jsx$/, /^src\/audio\//, /^server\/(speech|voice|asr|asr-worker|machine|index)\.js$/, /^test\/stand-ins\/(sherpa|whisper-cli)\.cjs$/] },
  { name: 'dictation', build: null, covers: [/^shared\/dictation\//, /^desktop\/(dictation|keyhear|preload)\.js$/, /^desktop\/package(-lock)?\.json$/, /^install\.sh$/, /^native\/bridgekeys\.swift$/, /^scripts\/calltap\.js$/, /^server\/(dictation|meetmemory|index)\.js$/] },
  // Ask From Any App: who an ask is for, the desktop app's side with a Mac simulated, the helper's
  // context, the server's routes and reminders.
  { name: 'ask', build: null, covers: [/^shared\/ask\//, /^desktop\/(askapp|dictation|permissions)\.js$/, /^server\/(askapp|remindme|agentnote|insights)\.js$/, /^server\/runtime\/spawn\.js$/, /^shared\/plaintext\.js$/, /^native\/bridgekeys\.swift$/, /^scripts\/calltap\.js$/, /^test\/stand-ins\/bridgekeys\.cjs$/, /^chief\/INSTRUCTIONS\.md$/, /^shared\/telemetry-schema\.json$/] },
  // Its window (?anywhere=1) and its place in Settings, in a browser, the desktop app stood in for.
  { name: 'ask-ui', build: 'dist', browser: true, covers: [/^src\/ask\//, /^src\/components\/settings\/(AskAnywhere|Beta)\.jsx$/, /^server\/(askapp|remindme)\.js$/, /^shared\/ask\//, /^src\/dictation\/(controller\.js|Pill\.jsx|dictation\.css)$/, /^src\/(trials|main)\.jsx?$/, /^shared\/places\.js$/] },
  // ...and in a real window of the desktop app's (Electron), the Mac's helper stood in for.
  { name: 'ask-window', build: 'dist', covers: [/^desktop\/(askapp|preload|dictation|floatfit)\.js$/, /^src\/ask\//, /^test\/stand-ins\/(ask-window|bridgekeys)\.cjs$/, /^server\/(askapp|remindme)\.js$/] },
  { name: 'dictation-ui', build: 'dist', browser: true, covers: [/^src\/(dictation|audio)\//, /^shared\/dictation\//, /^src\/components\/(PermissionsSheet|Composer|Terminal|LiveShell|Settings|Solo)\.jsx$/, /^src\/components\/settings\/(Voice|Dictation)\.jsx$/, /^src\/(App|main|api)\.jsx?$/, /^server\/(dictation|index)\.js$/] },
  { name: 'dictation-devices', build: 'dist', browser: true, covers: [/^src\/dictation\//, /^src\/components\/(RemoteAgent|Solo|Composer)\.jsx$/, /^src\/(App|api|passed)\.jsx?$/, /^server\/(machines|machinepages|relay)\.js$/] },
  { name: 'mcp-server', build: 'dist', browser: true, covers: [/^server\/(mcpproto|mcpdefs|mcptools|outside|mcp|boards|places|files|studio|apiauth|index)\.js$/, /^scripts\/(cli|mcp|localapi)\.js$/, /^src\/components\/settings\/(BridgeServer|Mcp)\.jsx$/, /^src\/components\/settings\/mcp\.css$/, /^src\/components\/(NeedsYou\.jsx|needsyou\.css)$/, /^src\/trials\.js$/] },
  { name: 'api-key', build: 'dist', browser: true, covers: [/^server\/(apiauth|apitoken|guard|chief|relay|inbox|index|frames)\.js$/, /^src\/frameurl\.js$/, /^desktop\/(apitoken|main|preload)\.js$/, /^scripts\/cli\.js$/, /^chief\/bin\/bridge$/, /^src\/components\/Files\.jsx$/, /^test\/stand-ins\/desktop-windows\.cjs$/] },
  { name: 'device-isolation', build: 'dist', browser: true, covers: [/^desktop\/(senders|main|preload|dictation)\.js$/, /^server\/(machinepages|guard|machines|index)\.js$/, /^src\/(api|passed)\.js$/, /^src\/components\/(RemoteAgent|Machines)\.jsx$/, /^src\/dictation\/controller\.js$/] },
  { name: 'office-in-studio', build: 'dist', browser: true, covers: [/^server\/(filelinks|files|studio)\.js$/, /^src\/App\.jsx$/, /^src\/components\/(FileLinks|Console|Files|FileExtras|ChiefTasks)\.jsx$/, /^src\/components\/files\/fsapi\.js$/, /^src\/components\/studio\/Studio\.jsx$/, /^test\/stand-ins\/claude\.cjs$/] },
  { name: 'chat-files', build: 'dist', browser: true, covers: [/^server\/(filelinks|transcripts|files|explorer|index)\.js$/, /^src\/components\/(FileLinks|Console|Files|Lightbox)\.jsx$/, /^src\/styles\.css$/, /^test\/stand-ins\/claude\.cjs$/, /^scripts\/tcc-sim\.mjs$/] },
  // Finding a thread from ⌘K, the phone's Search and Agents, and History, on every linked computer.
  { name: 'find-ui', build: 'dist', browser: true, minutes: 6, covers: [/^src\/(finder|mine)\.js$/, /^src\/components\/(Palette|History|FoundThread|AgentFind|Board)\.jsx$/, /^src\/components\/found\.css$/, /^shared\/(findwords|findclean)\.js$/, /^server\/(find|findmine|machines|machinepages|letin)\.js$/, /^test\/lib\/findlogs\.mjs$/] },
  // A window showing another of your computers, left alone and come back to: live again by itself.
  { name: 'machine-window', build: 'dist', browser: true, minutes: 12, covers: [/^server\/(machines|machinepages|relay)\.js$/, /^relay\/web\/link\.js$/, /^src\/api\.js$/, /^src\/components\/Machines\.jsx$/, /^desktop\/main\.js$/, /^test\/stand-ins\/relay\.mjs$/] },
  { name: 'remote-files', build: 'dist', browser: true, covers: [/^src\/components\/(Files|FileMedia|FileExtras)\.jsx$/, /^server\/(files|machines|relay|index)\.js$/, /^relay\/web\//, /^test\/fixtures\//] },
  { name: 'files-ui', build: 'dist', browser: true, minutes: 8, covers: [/^src\/components\/files\//, /^test\/lib\/disks\.mjs$/, /^server\/(disks|explorer|files|transfers|projects|index)\.js$/, /^src\/components\/(Files|FileMedia|FileExtras|Rail|Icon)\.jsx$/, /^src\/components\/studio\/pdf\/pdfjs\.js$/, /^src\/components\/studio\/(Studio|HomeFiles)\.jsx$/, /^src\/components\/studio\/(studio|home)\.css$/, /^src\/(App|lazy)\.jsx$/, /^src\/trials\.js$/, /^scripts\/tcc-sim\.mjs$/] },
  { name: 'files-video', build: 'dist', browser: true, covers: [/^src\/components\/(FileMedia\.jsx|mediaplace\.js|files\/QuickLook\.jsx|meetings\/player\.jsx)$/, /^test\/fixtures\/clip-8s\.mp4$/] },
  { name: 'share-receive', build: null, covers: [/^server\/(transfers|relay)\.js$/, /^desktop\/inboxnote\.js$/, /^test\/lib\/linkclient\.mjs$/] },
  { name: 'meet-sound', build: null, covers: [/^server\/(meetsound|meetings|diskroom)\.js$/] },
  { name: 'phone-share-out', build: 'dist', browser: true, minutes: 6, covers: [/^src\/share\/(out\.js|ShareOut\.jsx|shareout\.css)$/, /^src\/components\/meetings\/(share\.jsx|exporting\.js|Meetings\.jsx|actions\.jsx)$/, /^src\/components\/studio\/(share\.jsx|Studio\.jsx)$/, /^src\/components\/files\/(Explorer|QuickLook)\.jsx$/, /^src\/components\/tools\/ToolDialog\.jsx$/, /^src\/(download|counts)\.js$/, /^server\/(meetsound|meetvideo|index|counts)\.js$/, /^relay\/web\/shell\.js$/, /^mobile\/android\/app\/src\/main\/java\/dev\/bridgeai\/phone\/PhoneTools\.kt$/] },
  { name: 'phone-share', build: 'dist', browser: true, minutes: 5, covers: [/^src\/share\//, /^src\/components\/(Transfers|tools\/toolsapi)\.jsx?$/, /^relay\/web\/(shell\.js|index\.html)$/, /^server\/transfers\.js$/, /^src\/App\.jsx$/] },
  { name: 'files-across', build: 'dist', browser: true, covers: [/^server\/(transfers|files|places|machines|notify|index)\.js$/, /^src\/components\/(Transfers|Files|FileExtras|FileMedia)\.jsx$/, /^src\/components\/transfers\.css$/, /^src\/(pwa|App)\.jsx?$/, /^shared\/media\.js$/, /^scripts\/tcc-sim\.mjs$/, /^desktop\/(main|preload)\.js$/] },
  { name: 'files-assist', build: 'dist', browser: true, covers: [/^server\/(fileinsights|files|places|projects|index)\.js$/, /^src\/components\/files\//, /^src\/components\/(Files|FileExtras)\.jsx$/, /^src\/trials\.js$/, /^scripts\/tcc-sim\.mjs$/, /^test\/stand-ins\/(model|llama-server)\.mjs$/] },
  // AI File Map (v1): local async indexer, text extraction, entity/meeting links, CLI/Chief/MCP, and UI.
  { name: 'filemap', build: 'dist', browser: true, minutes: 6, covers: [/^server\/filemap\//, /^server\/(index|mcptools|mcpdefs|meetmemory|meetings|explorer)\.js$/, /^scripts\/cli\.js$/, /^chief\/(bin\/bridge|INSTRUCTIONS\.md)$/, /^src\/components\/(FileMapPanel|FileMapRelated|Palette)\.jsx$/, /^src\/components\/filemap\.css$/, /^src\/components\/meetings\/Meetings\.jsx$/, /^src\/components\/studio\/Studio\.jsx$/, /^src\/App\.jsx$/] },
  { name: 'dictation-cleanup', build: 'dist', browser: true, covers: [/^server\/(dictation|dictations|llm|chatmodels|index)\.js$/, /^src\/dictation\//, /^src\/components\/dictations\//, /^src\/components\/settings\/Dictation\.jsx$/, /^src\/trials\.js$/] },
  // A style for each app (Formal, Casual, Exact) and snippets with the dictionary: the rules, the
  // server, the dictation window, Settings (and a phone's), and Back Up & Move carrying them.
  { name: 'dictation-styles', build: 'dist', browser: true, minutes: 6, covers: [/^shared\/dictation\/(styles|snippets|clean)\.js$/, /^shared\/ask\/apps\.js$/, /^server\/(dictation|dictations|meetmemory|backup|index)\.js$/, /^src\/dictation\/(controller\.js|Hud\.jsx|dictation\.css)$/, /^src\/components\/settings\/(Dictation|DictationWords|BackUp)\.jsx$/, /^shared\/places\.js$/, /^test\/stand-ins\/llama-server\.mjs$/] },
  { name: 'routines', build: null, covers: [/^server\/(routines|cmdhistory|index|notify)\.js$/, /^shared\/schedule\.js$/, /^test\/stand-ins\/(claude\.cjs|clock\.mjs)$/] },
  { name: 'routines-ui', build: 'dist', browser: true, covers: [/^src\/components\/(Routines|CommandHistory|History|Console|Palette|Dock|Trackers|Home|NewAgent|ChiefTasks|NeedsYou|NeedsHome)\.jsx$/, /^src\/components\/routineDraft\.js$/, /^src\/components\/settings\/(General|About)\.jsx$/, /^src\/(App\.jsx|trials\.js|sendbox\.js)$/, /^src\/styles\.css$/, /^shared\/schedule\.js$/, /^server\/(routines|cmdhistory|index)\.js$/] },
  { name: 'dictation-history', build: 'dist', browser: true, covers: [/^src\/dictation\//, /^src\/components\/dictations\//, /^src\/components\/settings\/Dictation\.jsx$/, /^src\/components\/Rail\.jsx$/, /^src\/(App|lazy)\.jsx$/, /^server\/(dictations|index)\.js$/] },
  { name: 'live-words', build: 'dist', browser: true, covers: [/^server\/(livewords|speech|asr|asr-worker|meetings|strain)\.js$/, /^src\/dictation\//, /^src\/audio\//, /^src\/components\/(Composer)\.jsx$/, /^src\/components\/meetings\/(Meetings|FloatCard)\.jsx$/, /^src\/components\/settings\/Dictation\.jsx$/, /^test\/stand-ins\/sherpa\.cjs$/] },
  // The Chief of Staff's playbook and ledger, whoever writes there.
  { name: 'chief-playbook', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(agentmemory|madeagain|projmemory|transcripts|chief|index)\.js$/, /^server\/runtime\/(origin|builtin|herdr)\.js$/, /^chief\//, /^src\/components\/memory\/ToKeep\.jsx$/, /^test\/stand-ins\/helper-claude\.cjs$/] },
  { name: 'chief-playbook-yours', build: 'dist', browser: true, minutes: 6, covers: [/^server\/(ideas|chieftasks|agentmemory|madeagain|projmemory|transcripts|chief|queue|windowkey|studio|files|index)\.js$/, /^server\/runtime\/(origin|builtin|herdr)\.js$/, /^shared\/(appplaces|chieftold)\.js$/, /^desktop\/main\.js$/, /^src\/components\/(OpenInApp|memory\/ToKeep)\.jsx$/, /^test\/stand-ins\/helper-claude\.cjs$/] },
  { name: 'playbook-saves', build: null, covers: [/^server\/(agentmemory|projmemory|paths)\.js$/, /^server\/runtime\/origin\.js$/] },
  { name: 'playbook-update', build: null, minutes: 2, covers: [/^server\/(agentmemory|chief|index)\.js$/, /^test\/fixtures\/chief-/, /^test\/stand-ins\/helper-claude\.cjs$/] },
  { name: 'to-keep-through', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(agentmemory|projmemory|notify|push|chief|index)\.js$/, /^server\/runtime\/origin\.js$/, /^src\/components\/memory\//, /^src\/pwa\.js$/, /^test\/stand-ins\/helper-claude\.cjs$/] },
  // (15 minutes: it took 664–680 s of the 720 it had, on GitHub's Linux and Macs.)
  { name: 'chief-turns', build: 'dist', browser: true, minutes: 15, covers: [/^server\/(agentmemory|transcripts|chieftasks|queue|index)\.js$/, /^server\/runtime\/(origin|builtin)\.js$/, /^shared\/chieftold\.js$/, /^src\/components\/Console\.jsx$/, /^test\/stand-ins\/helper-claude\.cjs$/, /^test\/lib\/rewinding\.mjs$/] },
  { name: 'chief-box', build: null, minutes: 5, covers: [/^server\/(agentmemory|promptsafe|attach|chief|index)\.js$/, /^server\/runtime\/(origin|builtin)\.js$/, /^shared\/chieftold\.js$/, /^test\/stand-ins\/helper-claude\.cjs$/] },
  { name: 'said-by-you', build: null, minutes: 4, covers: [/^server\/(index|machines|relay|attach|backup|agentmemory|frontdesk|botsessions|botsetup|windowkey|settings)\.js$/, /^server\/runtime\/origin\.js$/, /^shared\/chieftold\.js$/, /^test\/lib\/(bots|linkclient)\.mjs$/, /^test\/stand-ins\/(helper-claude\.cjs|relay\.mjs|slack\.mjs)$/] },
  { name: 'in-a-tab', build: 'dist', browser: true, minutes: 3, covers: [/^server\/(index|terminalcode|windowkey|botsetup|bots)\.js$/, /^shared\/appplaces\.js$/, /^src\/(terminalcode|api)\.js$/, /^src\/components\/(OpenInApp|TerminalCode|Machines)\.jsx$/, /^src\/components\/aiconsent\.css$/, /^src\/components\/bots\//] },
  { name: 'chief-delegate', build: 'dist', browser: true, covers: [/^server\/(delegate|chieftasks|chief|threads|queue|agentmap|index)\.js$/, /^chief\//, /^src\/components\/(ChiefTasks|Console|Rail)\.jsx$/, /^src\/components\/settings\/General\.jsx$/, /^src\/(App\.jsx|styles\.css)$/, /^test\/stand-ins\/helper-claude\.cjs$/] },
  { name: 'meeting-handoff', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(meetitems|meetwork|meetings|delegate|chieftasks|chief|threads|queue|projects|places|index)\.js$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^chief\//, /^src\/components\/meetings\/(work|handon|Meetings|meetings)\.(jsx|js|css)$/, /^src\/components\/(ChiefTasks|Settings)\.jsx$/, /^src\/components\/settings\/(General\.jsx|settings\.css|search\.js)$/, /^src\/styles\.css$/, /^test\/stand-ins\/(helper-claude\.cjs|model\.mjs)$/] },
  // Your meeting notes, what Granola does that was left (meetnotes.js): notes before a meeting on its
  // calendar entry, your templates, your notes filled in from the transcript, History, and the
  // follow-up email in your voice, on a computer and a phone.
  // Granola, what's left: your Granola history brought in through its MCP server (a stand-in Granola),
  // and a meeting never lost to a crash, sleep or a full disk.
  { name: 'granola-import', build: 'dist', browser: true, minutes: 5, covers: [/^server\/(granola|meetings|signstore|index)\.js$/, /^src\/components\/meetings\/(granola|Meetings|meetings)\.(jsx|css)$/, /^test\/stand-ins\/(granola\.mjs|open\.cjs)$/] },
  { name: 'web-pictures', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(webpics|builtpage|studio|index)\.js$/, /^server\/tools\/webget\.js$/, /^shared\/(unpictured|deckdraw)\.js$/, /^src\/(markdown|webpics)\.js$/, /^src\/components\/(Files\.jsx|meetings\/(ask|work|Meetings)\.jsx|studio\/deck\.js|studio\/editors\/(Doc|Deck)Editor\.jsx)$/] },
  { name: 'meeting-safe', build: 'dist', browser: true, minutes: 5, covers: [/^server\/(meetings|diskroom|index|calls)\.js$/, /^desktop\/(meetpower|main)\.js$/, /^src\/components\/meetings\/(recording|Meetings|FloatCard|recorder|meetings)\.(jsx?|css)$/, /^test\/lib\/harness\.mjs$/] },
  // What would cut a meeting short asks first: an update, a reload, a quit, a restart or a window
  // closed while it records, from the window that records and from another device.
  { name: 'meeting-first', build: 'dist', browser: true, minutes: 5, covers: [/^server\/(updates|remote|index)\.js$/, /^desktop\/(meethold|main|preload)\.js$/, /^src\/components\/meetings\/(first|recording)\.(jsx|css)$/, /^src\/components\/(UpdateChip|TopNotes|RestartChip|ErrorBoundary|PermissionFix)\.jsx$/, /^src\/components\/settings\/About\.jsx$/, /^src\/(fresh|permissions)\.js$/] },
  // What the server's log says of a meeting (its last lines go with a crash report): its id, never its
  // title, through a crash, sleep and a full disk.
  { name: 'meeting-log', build: null, covers: [/^server\/(meetings|diskroom|failures)\.js$/, /^test\/stand-ins\/(disk|clock)\.mjs$/] },
  { name: 'meeting-notes', build: 'dist', browser: true, minutes: 6, covers: [/^server\/(meetnotes|meetings|meetprep|mailassist|calendar|index)\.js$/, /^src\/components\/meetings\/(mynotes|early|followup|Meetings|meetings)\.(jsx|css)$/, /^src\/components\/(CalendarView|AiAssist)\.jsx$/, /^src\/components\/settings\/Meetings\.jsx$/, /^test\/stand-ins\/model\.mjs$/] },
  { name: 'meeting-tags', build: 'dist', browser: true, covers: [/^server\/(meetings|meetmemory|calendar|index)\.js$/, /^src\/components\/meetings\/(tags|Meetings)\.jsx$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/components\/Icon\.jsx$/, /^src\/demo\/backend\.js$/, /^test\/stand-ins\/model\.mjs$/] },
  // Your own to-dos and Apple Reminders (todos.js, reminders.js), with a stand-in for its helper:
  // asked once, macOS asked then (never at setup), ticked in both places, deleted there, by
  // themselves after a yes, from a phone, the day planned between meetings, Settings, Chief of
  // Staff's bridge todos, and nothing of it where there's no Reminders. The helper itself built.
  { name: 'reminders', build: 'dist', browser: true, minutes: 6, covers: [/^server\/(todos|reminders|fixes|meetwork|freetimes|home|index)\.js$/, /^native\/bridgereminders\.swift$/, /^scripts\/calltap\.js$/, /^src\/components\/meetings\/(reminders|todos|work|Meetings|mynotes)\.(jsx|css)$/, /^src\/components\/settings\/(Meetings\.jsx|search\.js)$/, /^src\/(permissions\.js|components\/PermissionFix\.jsx)$/, /^test\/stand-ins\/bridgereminders\.cjs$/, /^chief\/(bin\/bridge|INSTRUCTIONS\.md)$/] },
  { name: 'slack-bot', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(frontdesk|slackbot|bots|trace|delegate|chieftasks|agents|accounts|places|needsyou|notify|index)\.js$/, /^chief\/bin\/bridge$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^src\/components\/(Settings|NeedsYou|NeedsHome)\.jsx$/, /^src\/components\/needsyou\.css$/, /^src\/trials\.js$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs)$/] },
  // Bots' record (trace.js): each event written, Activity's conversations and timelines, search,
  // export, the chain checked and a changed line caught, how long it's kept.
  { name: 'bots-activity', build: 'dist', browser: true, covers: [/^server\/(frontdesk|slackbot|bots|trace|index)\.js$/, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs)$/] },
  // Bots, Phase 2: approvals in your Slack DM, memory, commands, limits and pause, the public-channel
  // check, !forget me.
  { name: 'bots-approvals', build: 'dist', browser: true, minutes: 10, covers: [/^server\/(frontdesk|slackbot|bots|botmemory|trace|delegate|agents|index)\.js$/, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^src\/components\/NeedsYou\.jsx$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // !forget me and a bot's activity history deleted: every file of Bridge AI's folder searched after.
  { name: 'bots-forget-busy', build: null, minutes: 11, covers: [/^server\/(frontdesk|botforget|botwhose|botsessions|trace|delegate|termchat|archive|index)\.js$/, /^server\/runtime\/builtin\.js$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs|codex\.cjs|pane-numbers\.mjs)$/, /^test\/lib\/(bots|forget)\.mjs$/] },
  { name: 'bots-forget-copies', build: null, minutes: 9, covers: [/^server\/(frontdesk|botforget|botwhose|botmemory|botcontext|pointers|trace|delegate|termchat|archive|chieftasks|trash|index)\.js$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs|codex\.cjs)$/, /^test\/lib\/(bots|forget)\.mjs$/] },
  { name: 'bots-forget-whose', build: null, covers: [/^server\/(frontdesk|botforget|botwhose|botnames|botmemory|botcontext|pointers|connector|connhub|trace|trash)\.js$/] },
  { name: 'bots-forget', build: 'dist', browser: true, covers: [/^server\/(frontdesk|botforget|botwhose|botmemory|botcontext|trace|delegate|termchat|archive|trash|index)\.js$/, /^src\/components\/settings\/Bots\.jsx$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs|codex\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // Bots' changes: an edit in its own copy of the repository, a draft pull request by Bridge AI.
  { name: 'bots-changes', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(frontdesk|botchanges|bots|agents|delegate|index)\.js$/, /^server\/runtime\/builtin\.js$/, /^src\/components\/NeedsYou\.jsx$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs|gh\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // Bots, Phase 3: Slack's status and Stop, streaming, /<name>, the shortcut, the Home tab, files in
  // and out, Try It, the templates, the brief in a file (Windows).
  { name: 'bots-native', build: 'dist', browser: true, minutes: 10, covers: [/^server\/(frontdesk|slackbot|bots|bottemplates|trace|index|firstrun|delegate)\.js$/, /^server\/runtime\/builtin\.js$/, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // Bots, Phase 4: export and import (into a server as the Docker image runs it), the health check,
  // scheduled posts, answering without a mention, catching up oldest first.
  { name: 'bots-always-on', build: 'dist', browser: true, minutes: 10, covers: [/^server\/(frontdesk|slackbot|bots|botmemory|routines|index)\.js$/, /^scripts\/(cli|health)\.js$/, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^src\/components\/Routines\.jsx$/, /^Dockerfile$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // Bots in Discord and Teams, each client on its own against its stand-in: who asked, what's
  // heard, replies, rate limits, reconnecting and resuming (Discord), every token checked (Teams).
  { name: 'discord-client', build: null, covers: [/^server\/(discordbot|connector)\.js$/, /^test\/stand-ins\/discord\.mjs$/] },
  { name: 'teams-client', build: null, covers: [/^server\/(teamsbot|teamsapp|connector)\.js$/, /^test\/stand-ins\/teams\.mjs$/] },
  // Test this connection and linking you there by a code (server/conncheck.js).
  { name: 'conn-check', build: null, covers: [/^server\/(conncheck|connections|connhub|connector|slackbot|discordbot|teamsbot|frontdesk|bots|index)\.js$/, /^test\/stand-ins\/(slack|discord|helper-claude)\.(mjs|cjs)$/] },
  // Bots in Discord and Teams, end to end: set up in Settings › Bots › Where It Answers, questions
  // answered, who's refused, commands, memory, limits, pause, a change, the record naming each.
  { name: 'discord-bot', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(frontdesk|discordbot|connector|bots|botmemory|botchanges|trace|index)\.js$/, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^test\/stand-ins\/(discord\.mjs|helper-claude\.cjs|gh\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // Setting up a bot the first time: where to start, then a checklist for Slack, Discord and Teams
  // that ticks itself as each is connected, asked and answered, and folds away once done.
  { name: 'bots-guide', build: 'dist', browser: true, minutes: 6, covers: [/^src\/components\/settings\/(Bots|About)\.jsx$/, /^src\/components\/settings\/bots\.css$/, /^src\/trials\.js$/, /^server\/(frontdesk|index)\.js$/, /^test\/stand-ins\/(slack|discord|teams)\.mjs$/] },
  { name: 'teams-bot', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(frontdesk|teamsbot|teamsapp|connector|bots|botmemory|trace|index)\.js$/, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^test\/stand-ins\/(teams\.mjs|helper-claude\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // Bots from your phone and your other computers: each change through the relay and another
  // computer's link, the folder and file pickers, downloads, links out, the record naming the device
  // each change came from, and the phone's layout.
  { name: 'bots-remote', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(frontdesk|bots|trace|explorer|relay|index)\.js$/, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^src\/(api|download)\.js$/, /^src\/components\/files\/fsapi\.js$/, /^relay\/web\//, /^test\/lib\/(bots|linkclient)\.mjs$/, /^test\/stand-ins\/(slack|discord|teams|relay|helper-claude)\.(mjs|cjs)$/] },
  // Bots in the sidebar, on a page of their own, and set up by saying what they're for: AI Assist's
  // chat (with a stand-in model), the Chief of Staff's drafts, their MCP servers, Try It as it goes.
  { name: 'bots-connections', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(connections|connhub|connector|slackbot|discordbot|teamsbot|frontdesk|botsetup|bots|index)\.js$/, /^src\/components\/bots\//, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^test\/stand-ins\/(slack|discord|teams|model)\.mjs$/, /^test\/stand-ins\/helper-claude\.cjs$/, /^test\/lib\/bots\.mjs$/] },
  { name: 'bots-setup', build: 'dist', browser: true, minutes: 8, covers: [/^src\/enter\.js$/, /^src\/components\/EnterHint\.jsx$/, /^server\/(frontdesk|bots|botsetup|botmcp|mcp|agents|index|firstrun|delegate)\.js$/, /^server\/runtime\/builtin\.js$/, /^src\/components\/bots\//, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^src\/components\/(Rail|AiAssist)\.jsx$/, /^src\/(App|lazy)\.jsx$/, /^chief\/(bin\/bridge|INSTRUCTIONS\.md)$/, /^test\/stand-ins\/(slack|model|mcp-server)\.mjs$/, /^test\/stand-ins\/(bot-claude|helper-claude)\.cjs$/, /^test\/lib\/bots\.mjs$/] },
  // Bots per use case: each bot's Access on its page, starting points (Hiring, Marketing), a shared
  // connection's Routing with Try a Message (a dry run: nothing kept, nothing run), the overview.
  { name: 'bots-write', build: 'dist', browser: true, minutes: 12, covers: [/^server\/(botwrite|botguard|filesmcp|botmcp|frontdesk|slackbot|connhub|bots|agents|delegate|index)\.(js|mjs)$/, /^src\/components\/bots\//, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^src\/components\/(NeedsYou\.jsx|needsyou\.css)$/, /^test\/stand-ins\/(slack\.mjs|model\.mjs|helper-claude\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  { name: 'bots-sessions', build: null, minutes: 10, covers: [/^server\/(botsessions|frontdesk|delegate|agents|botmcp|botguard|sessionmcp|botwrite|bots|index)\.(js|mjs)$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  { name: 'bots-full', build: null, minutes: 8, covers: [/^server\/(botsessions|frontdesk|delegate|agents|botmcp|botguard|botundo|sessionmcp|botwrite|botchanges|botattach|shares|slackbot|connhub|bots|index)\.(js|mjs)$/, /^server\/runtime\/(builtin|herdr)\.js$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs|relay\.mjs)$/, /^test\/lib\/(bots|harness)\.mjs$/] },
  { name: 'bots-push', build: null, minutes: 8, covers: [/^server\/(botsessions|frontdesk|botchanges|botguard|sessionmcp|botmcp|bots|agents|index)\.(js|mjs)$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs|gh\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  { name: 'bots-chief', build: null, minutes: 8, covers: [/^server\/(botsessions|frontdesk|sessionmcp|botmcp|connections|connhub|bots|index)\.js$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // Bots as the owner meets it: one row in the sidebar, Connections, Bots and Sessions, a bot's
  // Overview and Settings (Basic and Advanced), a session's Thread and Live, against the server's
  // own sessions, checks and links (only what's hard to bring about stood in for in the page).
  { name: 'bots-ui', build: 'dist', browser: true, minutes: 12, covers: [/^src\/components\/bots\//, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^src\/components\/(NeedsYou|Console|Rail)\.jsx$/, /^src\/(App|lazy)\.jsx$/, /^server\/(connections|connhub|conncheck|connector|slackbot|botsessions|sessionmcp|frontdesk|delegate|botwrite|bots|index)\.(js|mjs)$/, /^test\/stand-ins\/(slack\.mjs|helper-claude\.cjs)$/, /^test\/lib\/bots\.mjs$/] },
  // One Slack app for all your bots, from every place a bot that isn't reached is looked at (the
  // owner's case: a bot's own app beside specialists that aren't reached), on a computer and a phone.
  { name: 'bots-one-app', build: 'dist', browser: true, covers: [/^src\/components\/bots\/(ConnectionCard|Connections|BotChat|bots)\.jsx?$/, /^src\/components\/settings\/Bots\.jsx$/, /^server\/(connections|connhub|bots|index)\.js$/, /^test\/stand-ins\/slack\.mjs$/, /^test\/lib\/bots\.mjs$/] },
  { name: 'bots-routing', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(connections|connhub|bots|bottemplates|frontdesk|index)\.js$/, /^src\/components\/bots\//, /^src\/components\/settings\/(Bots\.jsx|bots\.css)$/, /^src\/App\.jsx$/, /^test\/stand-ins\/(slack|model)\.mjs$/, /^test\/stand-ins\/helper-claude\.cjs$/, /^test\/lib\/bots\.mjs$/] },
  // Files a bot makes: its run's outbox, sent with its answer (Slack's upload API, Discord's
  // attachments, Teams' reply saying it can't), what's refused, and its Activity's files with Open
  // and Send to….
  { name: 'bots-files', build: 'dist', browser: true, minutes: 8, covers: [/^server\/(botfiles|frontdesk|botanswer|agents|slackbot|discordbot|teamsbot|connector|connhub|trace|index)\.js$/, /^src\/components\/bots\/(BotFiles\.jsx|botfiles\.css)$/, /^src\/components\/settings\/Bots\.jsx$/, /^src\/components\/Transfers\.jsx$/, /^test\/stand-ins\/(slack|discord|teams)\.mjs$/, /^test\/stand-ins\/(helper-claude|open)\.cjs$/, /^test\/lib\/bots\.mjs$/] },
  // Back Up & Move: a backup sealed with a passphrase (round trip, a wrong one, nothing in the clear),
  // restored with its connections paused; a Move between two linked computers (from a paired phone),
  // the one it came from paused once it's applied (and, unreachable, nothing started till it is); a
  // bot's file sent on from its Activity.
  { name: 'backup-move', build: 'dist', browser: true, minutes: 10, covers: [/^server\/(backup|botfiles|connections|connhub|routines|mcp|machines|transfers|index)\.js$/, /^src\/components\/settings\/(BackUp\.jsx|backup\.css)$/, /^src\/components\/bots\/BotFiles\.jsx$/, /^src\/components\/Settings\.jsx$/, /^test\/stand-ins\/(slack|relay)\.mjs$/, /^test\/stand-ins\/helper-claude\.cjs$/, /^test\/lib\/(bots|linkclient)\.mjs$/] },
  // Back Up to a Folder and Restore From a Folder: meetings, recordings and dictations to a stand-in
  // drive, full and incremental, the last N kept, on a schedule (its clock moved on), a full disk and
  // the drive unplugged; restored onto a fresh kit, never over what's newer there.
  { name: 'backup-folder', build: 'dist', browser: true, minutes: 6, covers: [/^test\/lib\/disks\.mjs$/, /^server\/(disks|backupfolder|dictations|meetmemory)\.js$/, /^src\/components\/settings\/(BackUp|BackUpFolder)\.jsx$/, /^src\/components\/settings\/backup\.css$/, /^shared\/telemetry-schema\.json$/, /^test\/stand-ins\/clock\.mjs$/] },
  { name: 'voice-chief', build: 'dist', browser: true, covers: [/^src\/voice\//, /^src\/dictation\//, /^src\/components\/Console\.jsx$/, /^src\/components\/settings\/Voice\.jsx$/, /^server\/(voicespeak|voicesound|tts-worker|speech|chief|index)\.js$/, /^chief\//, /^test\/stand-ins\/(phonon\.mjs|sherpa\.cjs)$/] },
  // The voice that sounds like a person: its real program loading, what it's given, its sound as it's made, and moving to it.
  { name: 'voice-human', build: 'dist', browser: true, minutes: 4, covers: [/^src\/voice\/(speak|player|exchange|levels|shape|Shape|TalkFace|talkface|MiniTalk|view|card|SpokenAnswers|better|BetterVoice|SampleButton|samples\/.*)/, /^desktop\/(talkcard|serverflags)\.js$/, /^scripts\/(smokevoice|tinyvoice)\.mjs$/, /^shared\/talk\/ear\.js$/, /^server\/(voicespeak|voicesound|tts-worker|speech|index)\.js$/, /^test\/stand-ins\/(phonon\.mjs|sherpa\.cjs)$/, /^package(-lock)?\.json$/] },
  // A conversation with the Chief of Staff: someone talking and the voice made in code, no model.
  { name: 'talk-converse', build: 'dist', browser: true, alone: true, minutes: 40, covers: [/^src\/voice\//, /^src\/audio\//, /^src\/dictation\/controller\.js$/, /^server\/(talk|talkquick|index)\.js$/, /^desktop\/(talkcard|floatfit|main)\.js$/, /^src\/components\/meetings\/meetings\.css$/, /^src\/App\.jsx$/, /^test\/stand-ins\/(helper|talk)-claude\.cjs$/, /^test\/lib\/talksound\.mjs$/] },
  // Talk to Chief of Staff: the snapshot and held sends (server/talk.js), the card, the key, the
  // phone's Chief tab through the relay, and the desktop app's key (talkkey.js, keyhear.js).
  { name: 'talk-chief', build: 'dist', browser: true, minutes: 9, covers: [/^src\/voice\//, /^src\/dictation\//, /^server\/(talk|delegate|askapp|queue|index)\.js$/, /^server\/runtime\/origin\.js$/, /^src\/components\/(PhoneTabs|NeedsHome|Console)\.jsx$/, /^src\/components\/settings\/(Voice|KeyPicker|search)\.jsx?$/, /^src\/App\.jsx$/, /^desktop\/(talkkey|keyhear|macmode|main)\.js$/, /^shared\/dictation\/keys\.js$/, /^test\/stand-ins\/bridgekeys\.cjs$/, /^chief\//, /^test\/stand-ins\/helper-claude\.cjs$/] },
  { name: 'permissions', build: 'dist', browser: true, covers: [/^src\/permissions\.js$/, /^src\/components\/(PermissionFix|PermissionsPanel|PermissionsSheet|RestartChip|UpdateChip|ScreenHandover)\.jsx$/, /^src\/lazy\.jsx$/, /^src\/components\/settings\/(Permissions|General|About|where)\.jsx?$/, /^desktop\/(permissions|tile|main|preload|tile-preload)\.js$/, /^native\/calltap\.swift$/, /^server\/(fixes|updates)\.js$/, /^scripts\/tcc-sim\.mjs$/] },
  { name: 'whiteboard', build: 'dist', browser: true, covers: [/^src\/enter\.js$/, /^src\/components\/EnterHint\.jsx$/, /^src\/components\/whiteboard\//, /^shared\/whiteboard\//, /^src\/components\/(Files|Console|Rail|Icon)\.jsx$/, /^src\/(App|lazy)\.jsx$/, /^server\/(boards|index)\.js$/, /^chief\/bin\/bridge$/, /^scripts\/whiteboard-assets\.js$/, /^vite\.config\.js$/] },
  { name: 'whiteboard-v2', build: 'dist', browser: true, covers: [/^src\/components\/whiteboard\//, /^shared\/whiteboard\//, /^src\/App\.jsx$/, /^src\/components\/settings\/About\.jsx$/, /^server\/(boards|chatmodels|index)\.js$/, /^chief\/bin\/bridge$/, /^scripts\/(whiteboard-assets|board-icons)\.js$/] },
  { name: 'ios-app', build: null, covers: [/^mobile\/ios\//, /^scripts\/ios-release\.js$/, /^relay\/web\/index\.html$/, /^PRIVACY\.md$/, /^src\/components\/Settings\.jsx$/, /^src\/components\/settings\/Relay\.jsx$/] },
  { name: 'phone-apps', build: null, browser: true, covers: [/^mobile\/(android\/app|ios)\//, /^relay\/(build|worker)\.js$/, /^relay\/web\/shell\.js$/, /^relay\/wrangler\.hosted\.toml$/, /^src\/(App|api)\.jsx?$/, /^src\/demo\/DemoBar\.jsx$/, /^src\/components\/meetings\/recording\.jsx$/] },
  { name: 'relay-pagecheck', build: null, covers: [/^server\/(relaycheck|relay)\.js$/, /^relay\/(build|worker)\.js$/, /^relay\/web\//] },
  { name: 'android-key', build: null, covers: [/^scripts\/(android-key\.sh|release\.js)$/, /^\.github\/workflows\/(android|android-apk|release|test)\.yml$/, /^mobile\/android\/(PLAY\.md|play\/)/, /^src\/components\/settings\/Relay\.jsx$/] },
  { name: 'site', build: null, browser: true, covers: [/^site\//, /^\.github\/workflows\/android\.yml$/, /^README\.md$/] },
  { name: 'ios-push', build: null, covers: [/^mobile\/ios\//, /^push\/(worker\.js|wrangler\.toml)$/, /^relay\/(worker\.js|web\/link\.js)$/, /^server\/(webpush|relay)\.js$/, /^src\/pwa\.js$/, /^test\/fixtures\/push-/] },
  { name: 'ios-watch', build: null, covers: [/^mobile\/ios\//, /^server\/(talk|needsyou|voice|relay)\.js$/, /^shared\/talk\/ear\.js$/, /^relay\/web\/link\.js$/, /^test\/fixtures\/watch-/] },
  { name: 'android-push', build: null, covers: [/^mobile\/android\//, /^\.github\/workflows\/android\.yml$/, /^push\/(worker\.js|README\.md)$/, /^relay\/web\/shell\.js$/, /^src\/pwa\.js$/, /^test\/fixtures\/push-/] },
  { name: 'app-push', build: 'dist', browser: true, covers: [/^src\/(pwa|main|download)\.jsx?$/, /^src\/components\/settings\/Notifications\.jsx$/, /^relay\/web\/shell\.js$/, /^server\/(push|notify)\.js$/] },
  { name: 'push-service', build: null, covers: [/^push\//, /^server\/(push|webpush)\.js$/, /^test\/fixtures\/push-vectors\.json$/] },
  { name: 'counts-server', build: null, covers: [/^counts\//, /^shared\/(telemetry-schema\.json|crashreport\.js|private\.js|problemreport\.js|failures\.js|appmap\.json)$/, /^scripts\/appmap\.mjs$/, /^server\/(counts|crashes)\.js$/, /^PRIVACY\.md$/, /^src\/components\/settings\/UsageCounts\.jsx$/] },
  { name: 'relay-hosted', build: null, covers: [/^relay\/(worker|build)\.js$/, /^relay\/(HOSTED\.md|wrangler\.hosted\.toml)$/, /^server\/(hosted|account)\.js$/, /^(PRIVACY|TERMS)\.md$/] },
  { name: 'share-links', build: 'dist', browser: true, covers: [/^server\/(shares|localfetch|relay|relaycheck|account|devpreview|servers|files|office|index)\.js$/, /^shared\/(shares|remote)\.js$/, /^relay\//, /^account\/(worker\.js|API\.md)$/, /^src\/components\/(Share|Files|FileExtras|Preview|Settings)\.jsx$/, /^src\/components\/share\.css$/, /^src\/components\/settings\/(Sharing|search|Beta)\.jsx?$/, /^src\/components\/(studio\/Studio|files\/Explorer)\.jsx$/, /^src\/(pwa|trials)\.js$/, /^test\/stand-ins\/(relay|hosted-relay|accounts|cloudflare)\.mjs$/, /^test\/lib\/(viewer|linkclient)\.mjs$/] },
  { name: 'relay-move', build: 'dist', browser: true, covers: [/^server\/(relay|machines|index)\.js$/, /^relay\/web\//, /^src\/(moved|fresh|App)\.jsx?$/, /^src\/components\/settings\/(Relay|Account)\.jsx$/, /^test\/stand-ins\/(relay|hosted-relay|accounts|no-localhost-names)\.mjs$/] },
  // Bridge AI's relay to your own Cloudflare, with a Cloudflare stand-in (deployWith), a phone and a linked computer.
  { name: 'relay-move-cf', build: null, covers: [/^server\/(relay|machines)\.js$/, /^test\/stand-ins\/(cloudflare|relay|hosted-relay|accounts|no-localhost-names)\.mjs$/] },
  { name: 'relay-hosted-ui', build: 'dist', browser: true, covers: [/^relay\/worker\.js$/, /^server\/(relay|relaycheck|hosted|account)\.js$/, /^scripts\/cli\.js$/, /^src\/components\/(Onboarding|OnboardingPhone)\.jsx$/, /^src\/components\/settings\/(Relay|Phone|Account|NetworkCerts)\.jsx$/, /^test\/stand-ins\/(hosted-relay|accounts|no-localhost-names)\.mjs$/] },
  { name: 'account-service', build: null, covers: [/^account\//, /^server\/(account|earlyaccess)\.js$/, /^(PRIVACY|TERMS)\.md$/, /^test\/lib\/workers\.mjs$/, /^test\/stand-ins\/cloudflare-workers\.mjs$/] },
  { name: 'account-ui', build: 'dist', browser: true, covers: [/^account\/worker\.js$/, /^server\/(account|machines|relay|updates|earlyaccess|index)\.js$/, /^src\/components\/settings\/(Account|Relay|About)\.jsx$/, /^src\/components\/settings\/account\.css$/, /^src\/components\/(Settings|Usage)\.jsx$/, /^test\/stand-ins\/(accounts|relay)\.mjs$/] },
  { name: 'privacy-hosts', build: null, covers: [/^server\//, /^desktop\//, /^shared\//, /^PRIVACY\.md$/] },
  // Markets and News with a stand-in for every source (stand-ins/feeds.mjs).
  { name: 'markets-api', build: null, minutes: 3, covers: [/^server\/(keptfeed|market|news|macro|feeds|index)\.js$/, /^test\/stand-ins\/feeds\.mjs$/] },
  { name: 'markets-ui', build: 'dist', browser: true, minutes: 4, covers: [/^server\/(keptfeed|market|news|macro|feeds)\.js$/, /^src\/components\/(Markets|MarketsView|FeedNote|Trackers|Dock)\.jsx$/, /^src\/styles\.css$/, /^test\/stand-ins\/feeds\.mjs$/] },
]
// The core files. A change to one of these runs everything: the packages (unless it's only the
// version, a release's) and what picks the tests (lib/scope.mjs).
const EVERYTHING = [/^package(-lock)?\.json$/, /^test\/lib\/scope\.mjs$/]
// A change to one of these runs every test that opens the app (one built, or in a browser), and
// what covers or uses it: what every page of the app loads first and every view goes through, and
// what the app is built from.
const THE_APP = [/^src\/(App|main|lazy)\.jsx$/, /^src\/(api|i18n\/index)\.js$/, /^index\.html$/, /^vite\.config\.js$/]
// Three more are core in their shared parts only (lib/scope.mjs), each by what a change touches in
// it: server/index.js and the harness (test/lib/harness.mjs) by their statements, so a change to one
// route or one helper runs the tests for that and one to what every request or every test goes
// through runs everything; src/styles.css by its rules, so a rule for .update-pop runs the tests of
// the files that show it and one for body or :root's colours every test that opens the app.
// A change to this file runs the suites whose entry above changed, or everything when more did. The
// rest of what a change picks is in lib/scope.mjs (pick): each test's covers and uses, and the tests
// that name a file under test/.

const args = process.argv.slice(2)
const flag = (n) => args.includes(n)
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d }
const lanes = Math.max(1, Number(opt('--lanes', 3)))
const engines = { both: ['chromium', 'webkit'], webkit: ['webkit'] }[opt('--browser', 'chromium')] || ['chromium']
const named = args.filter((a, i) => !a.startsWith('--') && !['--lanes', '--browser', '--base', '--shard'].includes(args[i - 1]))
if (flag('--clean')) {
  const left = sweep()
  console.log(left.length ? `Ended ${left.length} left running by earlier tests: ${tally(left)}` : 'Nothing left running by earlier tests.')
  process.exit(0)
}
const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean) } catch { return [] } }
const shard = opt('--shard')?.match(/^(\d+)\/(\d+)$/)?.slice(1).map(Number)
if (flag('--shard') && !(shard && shard[0] >= 1 && shard[0] <= shard[1])) { console.error('--shard takes I/N, such as 1/2'); process.exit(2) }

// (Made-up suites instead, for the test of how suites are run: a JSON file of [{ name, file, minutes, browser }].)
if (process.env.BRIDGE_TEST_SUITES) SUITES.splice(0, Infinity, ...JSON.parse(fs.readFileSync(process.env.BRIDGE_TEST_SUITES, 'utf8')))

let pick
if (flag('--all')) pick = SUITES
else if (named.length) {
  const bad = named.filter((n) => !SUITES.some((s) => s.name === n))
  if (bad.length) { console.error(`No test called ${bad.join(', ')}. There are: ${SUITES.map((s) => s.name).join(', ')}`); process.exit(2) }
  pick = SUITES.filter((s) => named.includes(s.name))
} else {
  const base = opt('--base')
  const changed = [...new Set([...git('diff', '--name-only', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard'), ...(base ? git('diff', '--name-only', `${base}...HEAD`) : [])])].map((f) => f.replace(/\\/g, '/'))
  // Only "version" lines changed in it, since the base (or the last commit) and in the working tree.
  const from = base ? git('merge-base', base, 'HEAD')[0] : 'HEAD'
  const versionOnly = (f) => /^package(-lock)?\.json$/.test(f) && !!from && git('diff', '-U0', from, '--', f).filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l)).every((l) => /^[+-]\s*"version": "[^"]*",?$/.test(l))
  // This file: as it was there (none when it wasn't, or git can't say: every test), and as it is now.
  const runner = !changed.includes('test/run.mjs') ? [] : (() => {
    const was = from ? (() => { try { return execFileSync('git', ['show', `${from}:test/run.mjs`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }) } catch { return null } })() : null
    return was == null ? null : runnerChange(was, fs.readFileSync(path.join(ROOT, 'test', 'run.mjs'), 'utf8'))
  })()
  // server/index.js, the harness and styles.css as they were there and are now, and git's diff of
  // each (lib/scope.mjs reads which of their statements or rules changed; one not there, or git
  // can't say: every test, or every test that opens the app).
  const texts = {}
  for (const f of ['server/index.js', 'test/lib/harness.mjs', 'src/styles.css']) {
    const now = (() => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8') } catch { return null } })()
    texts[f] = { after: now }
    if (!changed.includes(f) || !from) continue
    try { texts[f].before = execFileSync('git', ['show', `${from}:${f}`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'ignore'] }) } catch { texts[f].before = null }
    texts[f].diff = git('diff', '-U0', from, '--', f).join('\n')
  }
  pick = pickFor({ suites: SUITES, changed, core: EVERYTHING, app: THE_APP, runner, root: ROOT, versionOnly, texts })
  if (!flag('--list')) {
    console.log(changed.length ? `Changed: ${changed.length} file${changed.length === 1 ? '' : 's'}` : 'Nothing changed since the last commit.')
    if (!pick.length) { console.log('No test covers these changes. node test/run.mjs --all runs every test.'); process.exit(0) }
  }
}
if (flag('--browser-only')) pick = pick.filter((s) => s.browser)
if (flag('--no-browser')) pick = pick.filter((s) => !s.browser)
if (shard) pick = shareOf(pick, shard[0], shard[1])
if (!pick.length && !flag('--list')) { console.log(`None of these tests is ${shard ? 'in this share' : flag('--no-browser') ? 'in no browser' : 'in a browser'}.`); process.exit(0) }
if (flag('--list')) {
  console.log(JSON.stringify({ names: pick.map((s) => s.name), browser: pick.some((s) => s.browser) }))
  process.exit(0)
}

// The app's build, when its source is newer (or it isn't there). The source includes what the build
// reads outside src (shared/, the whiteboard's build step) and the packages installed: a build made
// before `npm ci` can be missing a package, which Vite reports and still writes a page for.
const newest = (dirs) => { let t = 0; const walk = (p) => { let st; try { st = fs.statSync(p) } catch { return } if (st.isDirectory()) { for (const f of fs.readdirSync(p)) walk(path.join(p, f)) } else t = Math.max(t, st.mtimeMs) }; for (const d of dirs) walk(path.join(ROOT, d)); return t }
for (const out of [...new Set(pick.flatMap((s) => [].concat(s.build || [])))]) {
  const built = (() => { try { return fs.statSync(path.join(ROOT, out, 'index.html')).mtimeMs } catch { return 0 } })()
  if (newest(['src', 'public', 'shared', 'index.html', 'vite.config.js', 'scripts/whiteboard-assets.js', 'package-lock.json', 'node_modules/.package-lock.json']) > built) {
    console.log(`Building ${out} (the source is newer)…`)
    // (dist-demo: npm run demo:build; dist-tools: tools:build.)
    const script = out === 'dist' ? 'build' : `${out.replace(/^dist-/, '')}:build`
    const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', script], { cwd: ROOT, stdio: 'ignore', shell: process.platform === 'win32' })
    if (r.status !== 0) { console.error(`npm run ${script} failed`); process.exit(1) }
  }
}

const jobs = pick.flatMap((s) => (s.browser ? engines.map((e) => ({ ...s, engine: e, label: e === 'chromium' ? s.name : `${s.name} (${e})` })) : [{ ...s, label: s.name }]))
fs.mkdirSync(path.join(OUT, 'logs'), { recursive: true })

// What the suites start is ended as each ends, and all of it if this run is stopped (GitHub cancels a
// job with SIGINT, then SIGTERM 7.5 s later, then SIGKILL). One that's killed outright leaves its
// record for the next run, which ends it first (lib/leftovers.mjs).
const before = sweep()
const run = startRun()
const going = new Map() // the suites running: ChildProcess -> what it started
const look = setInterval(() => { if (going.size) { const all = programs(); for (const [p, t] of going) t.look(p.pid, all) } }, 1000)
look.unref()
const track = (p) => { const t = run?.track(); if (t) { t.look(p.pid); going.set(p, t) } return t }
const untrack = (p, o) => { const t = going.get(p); going.delete(p); return t ? t.end(o) : [] }
process.on('exit', () => { for (const p of [...going.keys()]) untrack(p, { grace: 0, ask: 1000 }); run?.close() })
for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(sig, () => { console.log(`Stopped by ${sig}`); process.exit(code) })

console.log(`This computer: ${computer()}${before.length ? `. Ended ${before.length} left running by earlier tests: ${tally(before)}` : ''}`)

// A browser that can't be started (a computer out of memory, one not installed) fails every suite that
// opens it, each after Playwright's three minutes. So it's tried first, and again when a suite says it
// couldn't start its own: when it doesn't start twice running, the run stops there and says so, once.
const tryBrowser = (engine) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, 'test', 'lib', 'browserstarts.mjs'), engine], { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
  track(p)
  let said = ''
  p.stdout.on('data', (d) => { said += d })
  const limit = setTimeout(() => { said ||= 'it didn\'t answer in 90 seconds'; p.kill('SIGKILL') }, 90_000)
  p.on('close', (code) => { clearTimeout(limit); untrack(p); resolve(code === 0 ? null : said.trim() || `exit code ${code}`) })
})
const trying = new Map()
const checkBrowser = (engine) => {
  if (!trying.has(engine)) trying.set(engine, (async () => {
    const why = await tryBrowser(engine) && await tryBrowser(engine)
    if (!why) return trying.delete(engine)
    const name = engine === 'webkit' ? 'WebKit' : 'Chromium'
    console.log(`${process.env.GITHUB_ACTIONS ? '::error::' : ''}${name} can't be started on this computer (${why}), so the tests stopped here: ${results.length} of ${jobs.length} had run. It's the computer, not the change: ${computer()}`)
    process.exit(1)
  })())
  return trying.get(engine)
}

const runOne = (j, attempt) => new Promise((resolve) => {
  const t0 = Date.now()
  const log = path.join(OUT, 'logs', `${j.label.replace(/[^\w-]+/g, '-')}${attempt > 1 ? '-retry' : ''}.log`)
  // Opened to add to, so what's added here (that it was stopped) isn't written over by the suite.
  fs.writeFileSync(log, '')
  const out = fs.openSync(log, 'a')
  const its = run?.track()
  const p = spawn(process.execPath, [j.file || path.join(ROOT, 'test', 'suites', `${j.name}.mjs`)], { cwd: ROOT, env: { ...process.env, BRIDGE_TEST_BROWSER: j.engine || '', BRIDGE_TEST_RECORD: its ? `${process.pid}:${its.file}` : '' }, stdio: ['ignore', out, out] })
  fs.closeSync(out)
  if (its) { its.look(p.pid); going.set(p, its) }
  // Too long: stopped with everything it started (its server, its browser). Playwright catches a
  // plain stop to close its browser first, and a test stuck waiting would then never end.
  // Five minutes, or a suite's own (minutes). dead-clicks, which presses every button on every view in
  // two shapes at once, took longer than five on CI's macOS WebKit runner, so Settings' sections are a
  // test of their own (dead-clicks-settings) and each half has the five; with Studio's home and
  // Account & Devices (3.20) the main views took 270 to 300 s there, so they have eight; files-ui too,
  // since it pictures the icons, the list and groups in light and dark, on a computer and a phone;
  // and Settings' sections, nine of them from 3.22, 273 s to past 300 there.
  const mins = j.minutes || 5
  const limit = setTimeout(() => { fs.appendFileSync(log, `\nFAIL took more than ${mins} minutes, so it was stopped\n`); if (its) { its.look(p.pid); its.end({ grace: 0 }) } else stopTree(p) }, mins * 60_000)
  p.on('exit', (code, signal) => {
    clearTimeout(limit)
    const left = untrack(p)
    if (left.length) { fs.appendFileSync(log, `\nEnded what it left running: ${tally(left)}\n`); endedAfter.push(...left) }
    const text = fs.readFileSync(log, 'utf8')
    // One that ended with nothing to say: how it ended (stopped from outside, a crash, Windows'
    // 3221225786 for a console that went away), so the next one says what happened.
    const how = signal ? `stopped by ${signal}` : `exit code ${code}`
    const last = text.trim().split('\n').reverse().find((l) => /: \d+ passed, \d+ failed/.test(l)) || (text.trim() ? `(no result, ${how}: see the log)` : `(no output at all, ${how})`)
    // A crash says where in the test it was (from its stack), and a page that crashed says so: a
    // flaky one's line is what's read first.
    const lines = text.split('\n')
    const fails = lines.flatMap((l, i) => {
      if (l.startsWith('the page crashed')) return [`FAIL ${l}`]
      if (!l.startsWith('FAIL ')) return []
      const at = /^FAIL ([\w-]+ )?crashed: /.test(l) && lines.slice(i + 1, i + 40).join('\n').match(/test[\\/]suites[\\/]([\w-]+\.mjs:\d+)/)?.[1]
      return [at ? l.replace(/crashed: /, `crashed at ${at}: `) : l]
    })
    // (A test that says one of its checks failed has failed, however it ended: desktop-menu once
    // ended without an error, and its check of the files the built app has read as ok.)
    const saidFailed = /: \d+ passed, [1-9]\d* failed/.test(last)
    resolve({ ok: code === 0 && !saidFailed, ms: Date.now() - t0, line: last.replace(/^[\w-]+: /, ''), fails, log })
  })
})

const results = []
const endedAfter = [] // what suites left running
for (const e of new Set(jobs.map((j) => j.engine).filter(Boolean))) await checkBrowser(e)

console.log(`Running ${jobs.map((j) => j.label).join(', ')} (${Math.min(lanes, jobs.length)} at once)`)
const t0 = Date.now()
const queue = [...jobs]
// A test that runs alone waits for the others running to end, and none starts beside it.
// (Looked at and counted in one go, so two can't both see nothing running.)
let running = 0
let alone = 0 // waiting to run alone, or running so
const wait = () => new Promise((r) => setTimeout(r, 200))
await Promise.all(Array.from({ length: Math.min(lanes, jobs.length) }, async () => {
  for (let j = queue.shift(); j; j = queue.shift()) {
    if (j.alone) alone++
    while (j.alone ? running > 0 : alone > 0) await wait()
    running++
    let r = await runOne(j, 1)
    if (!r.ok && j.engine && /browserType\.launch: /.test(fs.readFileSync(r.log, 'utf8'))) await checkBrowser(j.engine)
    if (!r.ok && !flag('--no-retry')) {
      const again = await runOne(j, 2)
      if (again.ok) r = { ...again, flaky: r }
      else r = { ...again, first: r }
    }
    running--
    if (j.alone) alone--
    results.push({ j, r })
    console.log(`${r.ok ? (r.flaky ? 'FLAKY' : 'ok   ') : 'FAIL '} ${j.label}: ${r.line} (${Math.round(r.ms / 1000)} s)${r.flaky ? `: failed once (${(r.flaky.fails.length ? r.flaky.fails.slice(0, 2).join('; ') : r.flaky.line).slice(0, 200)}), passed on its own` : ''}`)
    if (!r.ok) for (const f of r.fails.slice(0, 8)) console.log(`        ${f.slice(0, 300)}`)
    // CI keeps the logs of a run that failed, not of one that passed when tried again: the end of
    // the try that failed is in the job's log instead, folded, with what a crash printed (its stack,
    // its servers' last words).
    // (One that failed twice too: read there without fetching the run's files.)
    if (!r.ok && process.env.GITHUB_ACTIONS && r.log) { try { console.log(`::group::${j.label}: the end of its log\n${fs.readFileSync(r.log, 'utf8').slice(-8000)}\n::endgroup::`) } catch { /* it left no log */ } }
    if (r.flaky && process.env.GITHUB_ACTIONS) console.log(`::group::${j.label}: the end of the try that failed\n${fs.readFileSync(r.flaky.log, 'utf8').slice(-8000)}\n::endgroup::`)
  }
}))
// A quarantined test that failed is said, on GitHub as a warning, and not counted as failed.
const quarantine = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'quarantine.json'), 'utf8')) } catch { return {} } })()
const held = results.filter((x) => !x.r.ok && quarantine[x.j.name])
for (const { j } of held) {
  const why = `${j.label} failed, and is in test/quarantine.json (${quarantine[j.name].item || 'no item'}): reported, not counted`
  console.log(process.env.GITHUB_ACTIONS ? `::warning::${why}` : `QUARANTINED ${why}`)
}
const failed = results.filter((x) => !x.r.ok && !quarantine[x.j.name])
console.log(`\n${failed.length ? `${failed.length} of ${results.length} failed` : `All ${results.length - held.length} passed${held.length ? `; ${held.length} quarantined failed` : ''}`} in ${Math.round((Date.now() - t0) / 1000)} s on ${os.platform()}. Logs: ${path.relative(ROOT, path.join(OUT, 'logs'))}`)
if (endedAfter.length) console.log(`Ended ${endedAfter.length} programs that tests left running (each one's log says which): ${tally(endedAfter)}`)
process.exit(failed.length ? 1 : 0)

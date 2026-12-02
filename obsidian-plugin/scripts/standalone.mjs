#!/usr/bin/env node
// Bridge AI Sync as a repository of its own, the way Obsidian's plugin list reads one (manifest.json
// at its root, a release per version): this folder, with the note settling it shares with Bridge
// AI (shared/notesync.js) beside it and the licence, into a checkout of that repository.
//   node scripts/standalone.mjs ../../bridge-ai-sync     (from obsidian-plugin/)
// Only the files listed are written, over what's there; nothing else in that folder is touched.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = path.resolve(HERE, '..')
const to = process.argv[2] && path.resolve(process.argv[2])
if (!to) { console.error('Say where: node scripts/standalone.mjs <the plugin repository\'s folder>'); process.exit(1) }
if (to === HERE || to.startsWith(HERE + path.sep) || to === ROOT) { console.error('That\'s this repository. Give the plugin repository\'s own folder.'); process.exit(1) }

const FILES = ['manifest.json', 'versions.json', 'package.json', 'package-lock.json', 'esbuild.config.mjs', 'version-bump.mjs', 'README.md', '.gitignore', '.github/workflows/release.yml', 'src/main.js', 'src/engine.js', 'src/client.js']
fs.mkdirSync(to, { recursive: true })
for (const f of FILES) {
  fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true })
  fs.copyFileSync(path.join(HERE, f), path.join(to, f))
}
fs.mkdirSync(path.join(to, 'shared'), { recursive: true })
fs.copyFileSync(path.join(ROOT, 'shared', 'notesync.js'), path.join(to, 'shared', 'notesync.js'))
fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(to, 'LICENSE'))
// Its one import from the bridge repository, from where it is there.
const engine = path.join(to, 'src', 'engine.js')
const text = fs.readFileSync(engine, 'utf8')
if (!text.includes("'../../shared/notesync.js'")) { console.error('src/engine.js no longer imports ../../shared/notesync.js: update this script.'); process.exit(1) }
fs.writeFileSync(engine, text.replace("'../../shared/notesync.js'", "'../shared/notesync.js'"))
console.log(`Written to ${to}: ${FILES.length + 2} files. There: npm ci && npm run build, then commit, tag the version (no v) and push the tag.`)

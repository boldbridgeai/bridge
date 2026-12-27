#!/usr/bin/env node
// Chat against a version of Claude Code, Codex, Antigravity CLI (agy) or Grok Build (grok): whether it
// still reads what that version writes, found out by us rather than by the people it goes wrong for (.github/workflows/cli-versions.yml).
//
//   node scripts/chatlogs.mjs check <folder> [<cli>] [--json]
//        Holds a folder of logs against what Chat knows (chatlogs/known.js), and reads it with Chat's
//        own readers (chatlogs/compare.mjs). The folder is one `drive` made; or, with which CLI wrote
//        it, any home's, for the shapes alone. Says shapes and counts, never what's in the logs. Ends
//        with 1 when Chat would miss something, or not everything could be tried.
//   node scripts/chatlogs.mjs drive <cli> <where> <folder>
//        Takes the one in <where> (npm's, or download's) through a short made-up conversation, in a home made for
//        it in <folder>, against a stand-in model on 127.0.0.1 (chatlogs/drive.mjs). Only on GitHub's
//        Linux machines, without a network.
//   node scripts/chatlogs.mjs version <cli> [<version>] [--any-age]
//        Which version to try: the one asked for, or the newest that's been out for 14 days
//        (chatlogs/version.mjs). Antigravity CLI's is always the newest.
//   node scripts/chatlogs.mjs download <folder>
//        Antigravity CLI's program into <folder>, held against the SHA-512 in Google's list. The others
//        are npm's to install.
//
// <cli>: claude, codex, agy or grok.
import fs from 'node:fs'
import path from 'node:path'

const [what, ...rest] = process.argv.slice(2)
const flag = (n) => { const i = rest.indexOf(n); if (i < 0) return false; rest.splice(i, 1); return true }
const usage = () => { console.error('Usage: node scripts/chatlogs.mjs check <folder> [<cli>] [--json] | drive <cli> <where> <folder> | version <cli> [<version>] [--any-age] | download <folder>   (<cli>: claude, codex, agy or grok)'); process.exit(2) }

try {
  if (what === 'check') {
    const json = flag('--json')
    const [folder, kind] = rest
    if (!folder) usage()
    const { compare, report } = await import('./chatlogs/compare.mjs')
    const r = await compare({ folder: path.resolve(folder), kind: kind || null })
    process.stdout.write(json ? `${JSON.stringify(r, null, 1)}\n` : `${report(r)}\n`)
    process.exitCode = r.miss.length || r.untried.length ? 1 : 0
  } else if (what === 'drive') {
    const [kind, where, folder] = rest
    if (!folder) usage()
    const { drive } = await import('./chatlogs/drive.mjs')
    const { installedIn } = await import('./chatlogs/version.mjs')
    // Its screen when a step didn't go through: made-up words, and nothing in it that the log it's
    // printed to would take for an instruction (GitHub's ::commands:: and ##[commands]).
    const tame = (l) => l.replace(/[^\x20-\x7e]/g, ' ').replace(/::/g, ': :').replace(/##\[/g, '## [').trimEnd()
    const look = (step, lines) => console.log([`its screen at "${step}":`, ...lines.slice(-30).map((l) => `  | ${tame(l)}`)].join('\n'))
    await drive({ kind, ...installedIn(kind, path.resolve(where)), folder: path.resolve(folder), look })
    process.exit(0) // (a terminal's own threads can hold it open)
  } else if (what === 'version') {
    const anyAge = flag('--any-age')
    const [kind, asked] = rest
    if (!kind) usage()
    const { pickVersion } = await import('./chatlogs/version.mjs')
    const v = await pickVersion({ kind, asked: asked || null, anyAge })
    console.log(v.since ? `${v.package} ${v.version}, out since ${v.since} (${v.days} days)` : `${v.package} ${v.version}, the newest (Google doesn't say since when)`)
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `package=${v.package}\nversion=${v.version}\nsince=${v.since || ''}\n`)
  } else if (what === 'download') {
    const [folder] = rest
    if (!folder) usage()
    const { download } = await import('./chatlogs/version.mjs')
    const v = await download(path.resolve(folder))
    console.log(`Antigravity CLI ${v.version}, the newest${v.filed ? ` (its file is from ${v.filed})` : ''}: its SHA-512 is the one Google's list gives`)
  } else usage()
} catch (e) {
  console.error(e.message)
  process.exit(1)
}

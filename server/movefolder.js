// An agent's conversation, taken along when it moves to another folder (Move to another folder…,
// index.js). Claude Code keeps each folder's conversations apart: <its config folder>/projects/<the
// folder's real path, every character but a letter or digit a "-">/<session>.jsonl, with a folder of
// the same name beside it for its subagents' logs and long tool results; and --resume looks only in
// the one for the folder it's started in. So the log and that folder are copied into the new
// folder's, as Claude Code moves them itself when it changes folder (relocateSessionTranscript, in
// 2.1.311), with the line it ends them with then ({ type: 'relocated', relocatedCwd }), which says
// where the conversation is now. Copied, never moved: the original stays as it was, for the folder it
// was in. A copy already where this one goes (from an earlier move there) is set aside beside it, as
// Claude Code sets one aside (<name>.superseded-<time>), never deleted.
// A path whose name would be longer than 200 characters gets a hash of its own, as Claude Code's own
// does (it finds such a folder by its start and that last line, as its hash differs by runtime).
import fs from 'node:fs'
import path from 'node:path'
import { locate, forget } from './transcripts.js'

const LONG = 200
export function claudeSlug(dir) {
  const s = String(dir).replace(/[^a-zA-Z0-9]/g, '-')
  if (s.length <= LONG) return s
  let h = 0
  for (let i = 0; i < dir.length; i++) h = ((h << 5) - h + dir.charCodeAt(i)) | 0
  return `${s.slice(0, LONG)}-${Math.abs(h).toString(36)}`
}

// Claude Code's conversation sessionId, from the folder it's in (from) to the folder it goes on in
// (to, which is there). { none } when it has none yet (nothing to take), { same } when both folders'
// conversations are kept in one place, else { copied: the new log }. Throws, saying why, when it
// can't be copied, before anything else has changed.
export async function carryClaude({ sessionId, from, to }) {
  forget('claude', sessionId)
  const src = locate('claude', sessionId, from)
  if (!src) return { none: true }
  // (As a program started there sees it, which is what Claude Code goes by: the system's real path,
  // a link followed and each name as it's written on the disk, ~/code for a ~/Code typed on a Mac.)
  const real = (await fs.promises.realpath(to)).normalize('NFC')
  const dir = path.join(path.dirname(path.dirname(src)), claudeSlug(real))
  const dst = path.join(dir, `${sessionId}.jsonl`)
  if (dst === src) return { same: true }
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 })
  // Written whole under another name first, so Claude Code never finds half a log there.
  const part = `${dst}.${process.pid}.part`
  try {
    await fs.promises.copyFile(src, part)
    const end = await lastByte(part)
    await fs.promises.appendFile(part, `${end != null && end !== 0x0a ? '\n' : ''}${JSON.stringify({ type: 'relocated', sessionId, relocatedCwd: real })}\n`)
    const aside = `superseded-${Date.now()}`
    for (const p of [dst, dst.slice(0, -'.jsonl'.length)]) await fs.promises.rename(p, `${p}.${aside}`).catch((e) => { if (e.code !== 'ENOENT') throw e })
    await fs.promises.rename(part, dst)
  } catch (e) {
    await fs.promises.rm(part, { force: true }).catch(() => {})
    throw e
  }
  // Its subagents' logs and long tool results, as they are (links stay links).
  const own = src.slice(0, -'.jsonl'.length)
  if ((await fs.promises.stat(own).catch(() => null))?.isDirectory()) await fs.promises.cp(own, dst.slice(0, -'.jsonl'.length), { recursive: true, verbatimSymlinks: true, force: false, errorOnExist: false })
  forget('claude', sessionId)
  return { copied: dst }
}

async function lastByte(file) {
  const fh = await fs.promises.open(file, 'r')
  try {
    const { size } = await fh.stat()
    if (!size) return null
    const b = Buffer.alloc(1)
    await fh.read(b, 0, 1, size - 1)
    return b[0]
  } finally { await fh.close() }
}

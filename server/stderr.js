// What a process of the server's own (the speech engine, the natural voice) wrote as it stopped, made
// into something to read. Node ends what it writes for an error nothing caught with its own version
// ("Node.js v24.22.3"), so that line said nothing of why: the error is the line to show, never Node's
// last one or the line of code it points at.
import os from 'node:os'

// What it wrote, kept to KEEP characters: the start (where Node writes the error and where it was)
// and the end (what came last), with "…" between.
const KEEP = 4000
export function grow(kept, chunk) {
  const t = kept + chunk
  return t.length <= KEEP ? t : `${t.slice(0, KEEP / 2)}\n…\n${t.slice(-KEEP / 2)}`
}

// Lines that only frame the error: Node's version, the code it points at and its caret, the
// error's fields, and where it came from (frames, kept apart).
const FRAME = /^\s+at\s/
const noise = (l) => {
  const t = l.trim()
  return !t || t === '…' || /^Node\.js v\d/.test(t) || /^\^+$/.test(t) || FRAME.test(l) || /^(node:[\w/]+|file:\S+|data:\S+|\S+\.(c|m)?js):\d+$/.test(t) ||
    /^throw\b/.test(t) || /triggerUncaughtException/.test(t) || /^[{}]$/.test(t) || /^\w+: .*,$/.test(t) || /^\(Use `.* --trace-/.test(t)
}
// The line that says why: an error's own line (TypeError: …, Error: …), else what native code said
// as it stopped (a library that didn't load, an exception, memory), else the first that isn't
// framing. And its first few frames, for the log. { line, frames }: line null when it said nothing.
const NATIVE = /dyld|Library not loaded|image not found|libc\+\+abi|terminate called|what\(\):|Assertion|Segmentation|bad_alloc|out of memory|GLIBC_|\.(so|dll|dylib|node)\b|Protobuf|Load model/i
export function meaning(text) {
  const lines = String(text || '').split(/\r?\n/)
  const own = lines.find((l) => /^\s*(Uncaught\s+)?[A-Z]?\w*(Error|Exception)\b[^:]{0,40}:/.test(l))
  const native = lines.find((l) => !noise(l) && NATIVE.test(l))
  const said = own || native || lines.find((l) => !noise(l)) || null
  // ("Error: ENOENT: …" reads as "ENOENT: …": a plain Error's name says nothing.)
  const line = said ? said.trim().replace(/^Uncaught\s+/, '').replace(/^Error:\s+/, '').slice(0, 300) : null
  return { line, frames: lines.filter((l) => FRAME.test(l)).slice(0, 3).map((l) => l.trim().slice(0, 200)) }
}

// For the server's log, once for each stop: what it wrote, kept short, your home folder as ~, and
// without the names it was told to listen for (sherpa-onnx writes one it can't spell with its
// pieces). Never anything heard: neither process writes what it hears or says.
export function forLog(text) {
  const home = os.homedir()
  let left = 0
  const lines = String(text || '').split(/\r?\n/).filter((l) => {
    if (/hotword|Cannot find ID for token|at line:/i.test(l)) { left++; return false }
    return true
  }).map((l) => (home && home.length > 1 ? l.split(home).join('~') : l))
  while (lines.length && !lines.at(-1).trim()) lines.pop()
  return `${lines.map((l) => `  ${l}`).join('\n')}${left ? `\n  (${left} line${left === 1 ? '' : 's'} about names to listen for left out)` : ''}`
}

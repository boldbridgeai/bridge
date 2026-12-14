// A meeting's document as a PDF, made off the server's own thread (meetexport.js pdfOf): laying out
// the pages of a long transcript takes the best part of a second, which would hold up the rest of
// Bridge AI beside it. Its pictures are read from the meeting's own folder and no further
// (tools/docpdf.js keeps them in it); one it couldn't read is counted as lost.
import fs from 'node:fs'
import path from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import { markdownToBlocks, renderBlocksToPdf } from './tools/docpdf.js'

try {
  const { md, dir, title } = workerData
  const blocks = markdownToBlocks(md)
  const lost = blocks.filter((b) => b.type === 'image' && !(dir && /^captures\/[\w.-]{1,200}$/.test(b.src) && fs.existsSync(path.join(dir, b.src)))).length
  const r = await renderBlocksToPdf(blocks, { title, baseDir: dir })
  const data = r.bytes instanceof Uint8Array ? r.bytes : new Uint8Array(r.bytes)
  parentPort.postMessage({ data, lost }, [data.buffer])
} catch (e) { parentPort.postMessage({ error: e.message }) }

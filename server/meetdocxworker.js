// A meeting's documents made off the server's own thread (meetsmart.js inWorker), two at most at a
// time: reading Markdown (marked can take seconds on text made to be slow) and writing a Word file
// (a transcript of hundreds of screenshots takes seconds and packs every picture) would otherwise
// hold up the rest of Bridge AI. One task each, in workerData; what it made goes back, a Word file
// handed over rather than copied.
//   { type: 'clean', md, all, most } -> { markdown, pics } (shared/meetdoc.js cleanSmart)
//   { type: 'nodes', kind: 'smart', smart, alone } | { kind: 'meeting', r } | { kind: 'transcript',
//     head, timeline } | { kind: 'markdown', md, title } -> the document's nodes, its pictures by
//     their files, to be read in
//   { type: 'docx', nodes, o } -> the .docx's bytes (shared/meetdocx.js)
import { parentPort, workerData } from 'node:worker_threads'
import { cleanSmart, smartNodes, meetingNodes, fromMarkdown, timelineNodes, withoutAnchors } from '../shared/meetdoc.js'

const t = workerData
try {
  if (t.type === 'clean') parentPort.postMessage({ out: cleanSmart(t.md, t.all || [], { most: t.most ?? 8 }) })
  else if (t.type === 'nodes') {
    const nodes = t.kind === 'smart' ? smartNodes(t.smart) : t.kind === 'meeting' ? meetingNodes(t.r, { transcript: false }) : t.kind === 'markdown' ? fromMarkdown(t.md, { title: !!t.title })
      : [...fromMarkdown(t.head, { title: true }), ...(t.timeline?.length ? [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: t.timeline.some((l) => l.kind === 'said') ? 'Transcript' : 'From the screen' }] }, ...timelineNodes(t.timeline, { level: 2 })] : [{ type: 'paragraph', content: [{ type: 'text', text: 'Nothing was transcribed.' }] }])]
    parentPort.postMessage({ out: t.alone ? withoutAnchors(nodes) : nodes })
  } else if (t.type === 'docx') {
    const { meetDocx } = await import('../shared/meetdocx.js')
    const data = await meetDocx(t.nodes, t.o)
    parentPort.postMessage({ out: data }, [data.buffer])
  } else parentPort.postMessage({ error: 'What should it make?' })
} catch (e) { parentPort.postMessage({ error: e.message }) }

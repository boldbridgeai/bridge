// A meeting's Word file made off the server's own thread (meetsmart.js word): shared/meetdocx.js
// writing a transcript of hundreds of screenshots takes seconds of work and packs every picture,
// which would hold up the rest of Bridge AI if it ran beside it. The document's nodes come in with
// their pictures' bytes handed over, not copied; the file goes back the same way.
import { parentPort, workerData } from 'node:worker_threads'
import { meetDocx } from '../shared/meetdocx.js'

try {
  const data = await meetDocx(workerData.nodes, workerData.o)
  parentPort.postMessage({ data }, [data.buffer])
} catch (e) { parentPort.postMessage({ error: e.message }) }

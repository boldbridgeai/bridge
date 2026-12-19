// The built app's server stood in for, as far as the speech engine goes: started on "Electron's Node"
// (electron-node.mjs) with lockdown.js first and the list of the app's files on a pipe of its own, as
// desktop/main.js starts the server, then server/asr.js, which starts the engine's process on that
// Node with lockdown.js too. Asked on stdin, a line of JSON each: { do: 'probe' | 'hear' | 'stop' };
// answers on stdout, a line of JSON each, with the kept list's path as it is then (list).
// BRIDGE_TEST_MODEL: the model to hear with, as speech.js gives it to asr.js.
import readline from 'node:readline'
import * as asr from '../../server/asr.js'

const model = JSON.parse(process.env.BRIDGE_TEST_MODEL || '{}')
const say = (o) => process.stdout.write(`${JSON.stringify({ ...o, list: process.env.BRIDGE_ROOT_LIST || null })}\n`)
readline.createInterface({ input: process.stdin }).on('line', async (line) => {
  const ask = JSON.parse(line)
  try {
    if (ask.do === 'probe') say(await asr.probe())
    else if (ask.do === 'hear') say({ text: (await asr.recognize(model, new Int16Array(16000))).text })
    else if (ask.do === 'stop') { asr.stop(); say({ stopped: true }) }
  } catch (e) { say({ error: e.message, kind: e.kind || null }) }
})
say({ up: true, locked: !!globalThis[Symbol.for('bridge-ai.server-lockdown')] })

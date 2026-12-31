// What a test's server tells you, as a phone's notifications would (node --import this): BRIDGE_TEST_TOLD names a
// file, which gets each notification it sends as a line of JSON.
import fs from 'node:fs'

const FILE = process.env.BRIDGE_TEST_TOLD
if (FILE && /[\\/]server[\\/]index\.js$/.test(process.argv[1] || '')) {
  const { use } = await import('../../server/notify.js')
  use({ name: 'test', ready: () => true, send: ({ kind, title, body, url, paneId }) => { fs.appendFileSync(FILE, `${JSON.stringify({ kind, title, body, url, paneId })}\n`); return {} } })
}

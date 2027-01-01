// Writes down each notification a kit's server sends (server/notify.js), a line of JSON each, in
// BRIDGE_TEST_NOTES: a channel beside the app's own. Loaded into the server by a suite (NODE_OPTIONS).
import fs from 'node:fs'

const file = process.env.BRIDGE_TEST_NOTES
// (The server alone, once it's up: not the programs it starts, which have the same options.)
if (file && /server[\\/]index\.js$/.test(process.argv[1] || '')) {
  const notify = await import(new URL('../../server/notify.js', import.meta.url).href)
  notify.use({ name: 'notes', ready: () => true, send: async (note) => { fs.appendFileSync(file, `${JSON.stringify(note)}\n`) } })
}

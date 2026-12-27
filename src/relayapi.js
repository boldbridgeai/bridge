// This computer's relay, as Settings asks for it (/api/relay and what's under it). A code to pair a
// device with is told only to whoever asked for it (server/relay.js status): the app's own window, or
// this page by the word that came with its code, said again each time it looks.
import { api } from './api.js'

let asked = null
export async function relayApi(path = '/relay', opts) {
  const r = await api(asked ? `${path}?asked=${encodeURIComponent(asked)}` : path, opts)
  if (r?.pairing?.asked) asked = r.pairing.asked
  return r
}

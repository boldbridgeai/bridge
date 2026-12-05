import { api } from '../../api.js'

// The server's answer for which meeting a call is (on app, or the call on now). In the Mac app the
// server reads the call app's window titles for it only once this window has told the app it's
// asking (bridgeApp.callLook: desktop/main.js lets it for 20 seconds).
export async function callEvent(app) {
  await Promise.resolve(window.bridgeApp?.callLook?.(app || null)).catch(() => {})
  return api(`/calls/event${app ? `?app=${encodeURIComponent(app)}` : ''}`)
}

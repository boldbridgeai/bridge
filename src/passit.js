// Pass It's side of the app (server/passit.js; Settings › Devices & Access › Pass It): what it
// passes, and the phone's own clipboard, read only on a tap.
import { apiUrl } from './api.js'
import { iosApp, androidApp } from './download.js'
import { t } from './i18n/index.js'
import { withheld, WITHHELD_WORDS, kindOfText } from '../shared/passit.js'

// A picture or a file, as it is, to a device of yours (to: its id, or 'here').
export async function passFile(to, file, { kind = null } = {}) {
  const k = kind || (/^image\/(png|jpeg|gif|webp|heic|heif)$/.test(file.type) ? 'image' : 'file')
  const q = new URLSearchParams({ to, kind: k, name: file.name || (k === 'image' ? 'Picture.png' : 'File'), type: file.type || 'application/octet-stream' })
  const res = await fetch(apiUrl(`/passit/send?${q}`), { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(j.error || t('It didn\'t go. Try again.')), { code: j.code })
  return j
}

// Whether this phone's app can read its clipboard when you tap (the iPhone and Android apps; a phone's
// browser has the box to paste into instead).
export const phoneCanRead = () => !!iosApp || (androidApp && typeof window.bridgeAndroid?.clip === 'function')

// The phone's clipboard, read once, on a tap: the app looks at a password manager's marks first (the
// iPhone's pasteboard types, Android's EXTRA_IS_SENSITIVE) and hands nothing over past them; they're
// checked here again. { kind, text } or { kind: 'image', blob }, or { said } when nothing goes.
export function readPhoneClip() {
  return new Promise((resolve) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let timer
    const off = () => { clearTimeout(timer); window.removeEventListener('bridge-clipboard', on) }
    const on = (e) => {
      const d = e.detail || {}
      if (d.id !== id) return
      off()
      resolve(settle(d))
    }
    window.addEventListener('bridge-clipboard', on)
    timer = setTimeout(() => { off(); resolve({ said: t('The app didn\'t answer. Update it, then try again.') }) }, 30000)
    try {
      if (iosApp) iosApp.post({ type: 'clipboard', id })
      else window.bridgeAndroid.clip(id)
    } catch { off(); resolve({ said: t('This app can\'t read the clipboard yet. Paste into the box instead.') }) }
  })
}
function settle(d) {
  const why = d.withheld || withheld({ os: d.os, types: d.types, sensitive: d.sensitive })
  if (why) return { said: t(WITHHELD_WORDS[why] || WITHHELD_WORDS.concealed) }
  if (d.error) return { said: String(d.error) }
  if (d.kind === 'image' && typeof d.data === 'string') {
    try {
      const bytes = Uint8Array.from(atob(d.data), (c) => c.charCodeAt(0))
      return { kind: 'image', blob: new Blob([bytes], { type: d.type || 'image/png' }) }
    } catch { return { said: t('That picture couldn\'t be read.') } }
  }
  const text = typeof d.text === 'string' ? d.text : ''
  if (!text.trim()) return { said: t('There\'s nothing on this phone\'s clipboard. Copy something first.') }
  return { kind: kindOfText(text), text }
}

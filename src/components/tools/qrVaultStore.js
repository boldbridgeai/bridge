// Offline QR payload parsing, Wi-Fi QR formatting, and on-device Saved QR Vault storage.
// Everything stays strictly on this device in localStorage; nothing is ever uploaded.

export const QR_VAULT_KEY = 'bridge-qr-vault-v1'
const MAX_ITEMS = 200

function unescapeWifi(s) {
  return String(s || '').replace(/\\([\\;,:"])/g, '$1')
}

function escapeWifi(s) {
  return String(s || '').replace(/([\\;,:"])/g, '\\$1')
}

export function buildWifiPayload({ ssid = '', password = '', auth = 'WPA', hidden = false }) {
  const s = ssid.trim()
  if (!s) return ''
  const t = auth === 'nopass' ? 'nopass' : auth === 'WEP' ? 'WEP' : 'WPA'
  const parts = [`T:${t}`, `S:${escapeWifi(s)}`]
  if (t !== 'nopass' && password) parts.push(`P:${escapeWifi(password)}`)
  if (hidden) parts.push('H:true')
  return `WIFI:${parts.join(';')};;`
}

// Parse a scanned or typed QR string into a structured, safe representation.
export function parseQrPayload(raw) {
  const text = String(raw || '').trim()
  if (!text) return { kind: 'text', label: '', summary: '', text: '', fields: [], safeUrl: null }

  // 1. Wi-Fi (WIFI:T:WPA;S:MyNet;P:secret;H:false;;)
  if (/^WIFI:/i.test(text)) {
    const body = text.slice(5)
    const get = (k) => {
      const m = body.match(new RegExp(`(?:^|;)${k}:((?:\\\\.|[^;])*)`, 'i'))
      return m ? unescapeWifi(m[1]) : ''
    }
    const ssid = get('S')
    const password = get('P')
    const auth = get('T') || (password ? 'WPA' : 'nopass')
    const hidden = /^true$/i.test(get('H'))
    const fields = [
      ssid && { k: 'Network', v: ssid },
      { k: 'Security', v: auth === 'nopass' ? 'Open' : auth },
      password && { k: 'Password', v: password, secret: true },
      hidden && { k: 'Hidden', v: 'Yes' },
    ].filter(Boolean)
    return {
      kind: 'wifi',
      label: ssid ? `${ssid} Wi-Fi` : 'Wi-Fi network',
      summary: ssid || text,
      text,
      fields,
      safeUrl: null,
    }
  }

  // 2. HTTP / HTTPS link (strictly disallow javascript:, data:, file:, etc. from clickable open)
  if (/^https?:\/\/\S+$/i.test(text)) {
    try {
      const u = new URL(text)
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        const host = u.hostname.replace(/^www\./, '')
        return {
          kind: 'url',
          label: host,
          summary: text,
          text,
          fields: [{ k: 'Website', v: u.hostname }, u.pathname && u.pathname !== '/' && { k: 'Path', v: u.pathname }].filter(Boolean),
          safeUrl: u.href,
        }
      }
    } catch { /* fall through */ }
  }

  // 3. vCard / MECARD contact
  if (/^BEGIN:VCARD/i.test(text) || /^MECARD:/i.test(text)) {
    const isMe = /^MECARD:/i.test(text)
    const fn = isMe
      ? (text.match(/(?:^|;)N:([^;]+)/i)?.[1] || '').replace(/,/g, ' ').trim()
      : (text.match(/^FN(?:;[^:]*)?:(.+)$/im)?.[1] || text.match(/^N(?:;[^:]*)?:(.+)$/im)?.[1]?.replace(/;/g, ' ') || '').trim()
    const tel = isMe
      ? (text.match(/(?:^|;)TEL:([^;]+)/i)?.[1] || '').trim()
      : (text.match(/^TEL(?:;[^:]*)?:(.+)$/im)?.[1] || '').trim()
    const email = isMe
      ? (text.match(/(?:^|;)EMAIL:([^;]+)/i)?.[1] || '').trim()
      : (text.match(/^EMAIL(?:;[^:]*)?:(.+)$/im)?.[1] || '').trim()
    const org = isMe
      ? ''
      : (text.match(/^ORG(?:;[^:]*)?:(.+)$/im)?.[1] || '').replace(/;/g, ' ').trim()
    const fields = [
      fn && { k: 'Name', v: fn },
      org && { k: 'Organization', v: org },
      tel && { k: 'Phone', v: tel },
      email && { k: 'Email', v: email },
    ].filter(Boolean)
    return {
      kind: 'contact',
      label: fn || 'Contact card',
      summary: [fn, tel || email].filter(Boolean).join(' · ') || text.slice(0, 60),
      text,
      fields,
      safeUrl: null,
    }
  }

  // 4. Email / Phone
  if (/^mailto:(.+)/i.test(text)) {
    const addr = text.replace(/^mailto:/i, '').split('?')[0]
    return { kind: 'email', label: addr || 'Email', summary: addr || text, text, fields: [{ k: 'Email', v: addr }], safeUrl: null }
  }
  if (/^tel:(.+)/i.test(text)) {
    const num = text.replace(/^tel:/i, '')
    return { kind: 'phone', label: num || 'Phone number', summary: num || text, text, fields: [{ k: 'Phone', v: num }], safeUrl: null }
  }

  // 5. Default plain text / code / pass
  const firstLine = text.split(/\r?\n/)[0].trim()
  return {
    kind: 'text',
    label: firstLine.slice(0, 42) || 'Saved QR',
    summary: firstLine.slice(0, 80),
    text,
    fields: [],
    safeUrl: null,
  }
}

export function loadQrVault() {
  try {
    const raw = localStorage.getItem(QR_VAULT_KEY)
    const arr = JSON.parse(raw || '[]')
    if (!Array.isArray(arr)) return []
    return arr.filter((x) => x && typeof x.id === 'string' && typeof x.text === 'string')
  } catch {
    return []
  }
}

function writeQrVault(items) {
  try {
    localStorage.setItem(QR_VAULT_KEY, JSON.stringify(items.slice(0, MAX_ITEMS)))
  } catch { /* quota or disabled storage */ }
  return items
}

export function saveQrItem({ text, label = '', pinned = false, source = 'scan' }) {
  const clean = String(text || '').trim()
  if (!clean) return { items: loadQrVault(), item: null }
  const parsed = parseQrPayload(clean)
  const items = loadQrVault()
  const now = Date.now()
  const existing = items.find((x) => x.text === clean)
  if (existing) {
    const updated = {
      ...existing,
      label: label.trim() || existing.label || parsed.label,
      kind: parsed.kind,
      pinned: pinned || existing.pinned,
      updatedAt: now,
    }
    const next = [updated, ...items.filter((x) => x.id !== existing.id)]
    return { items: writeQrVault(next), item: updated, duplicate: true }
  }
  const item = {
    id: `qr_${now}_${Math.random().toString(36).slice(2, 7)}`,
    label: label.trim() || parsed.label || 'Saved QR',
    text: clean,
    kind: parsed.kind,
    pinned: !!pinned,
    source,
    createdAt: now,
    updatedAt: now,
  }
  return { items: writeQrVault([item, ...items]), item, duplicate: false }
}

export function deleteQrItem(id) {
  return writeQrVault(loadQrVault().filter((x) => x.id !== id))
}

export function togglePinQrItem(id) {
  const items = loadQrVault().map((x) => (x.id === id ? { ...x, pinned: !x.pinned, updatedAt: Date.now() } : x))
  return writeQrVault(items)
}

export function renameQrItem(id, label) {
  const clean = String(label || '').trim()
  if (!clean) return loadQrVault()
  const items = loadQrVault().map((x) => (x.id === id ? { ...x, label: clean.slice(0, 80), updatedAt: Date.now() } : x))
  return writeQrVault(items)
}

export function sortQrVault(items, query = '') {
  const q = String(query || '').trim().toLowerCase()
  const filtered = q
    ? items.filter((x) => x.label.toLowerCase().includes(q) || x.text.toLowerCase().includes(q) || (x.kind || '').toLowerCase().includes(q))
    : items.slice()
  return filtered.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0))
}

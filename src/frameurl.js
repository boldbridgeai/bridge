import { useEffect, useState } from 'react'
import { apiOn } from './api.js'

// The address to show html at in a sandboxed frame (server/frames.js), on the computer whose pages
// these are (base: '' or /m/<id>). Never srcdoc: a frame made from the page's own text takes the
// page's script policy, which stops the scripts a preview is meant to run. null until it's there.
export function useFrameUrl(html, base = '') {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    if (html == null) return undefined
    let live = true
    const machine = /^\/m\/([^/]+)$/.exec(base || '')?.[1] || null
    apiOn(machine, '/frames', { method: 'POST', body: { html } }).then((r) => { if (live && typeof r?.url === 'string') setUrl(`${base || ''}${r.url}`) }, () => {})
    return () => { live = false }
  }, [html, base])
  return html == null ? null : url
}

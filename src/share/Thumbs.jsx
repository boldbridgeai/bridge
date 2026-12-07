// The pictures shared, small, and an icon for anything else (a few at most): the sheet that asks
// where they go (SharedSheet.jsx), and the one for the phone's own tools (OnPhone.jsx).
import { useEffect, useState } from 'react'
import Icon from '../components/Icon.jsx'

const IMAGE = /^image\/(jpeg|png|gif|webp|heic|heif|avif|bmp)$/
const PICTURE_MAX = 15 * 1024 * 1024 // a thumbnail is read whole: not of a bigger one

export default function Thumbs({ things }) {
  const [urls, setUrls] = useState({})
  const few = things.slice(0, 4)
  useEffect(() => {
    let live = true
    const made = []
    for (const f of few) {
      if (!IMAGE.test(f.type || '') || f.size > PICTURE_MAX) continue
      ;(f.blob ? f.blob() : Promise.resolve(f)).then((b) => { if (!live) return; const u = URL.createObjectURL(b); made.push(u); setUrls((x) => ({ ...x, [f.name]: u })) }, () => {})
    }
    return () => { live = false; for (const u of made) URL.revokeObjectURL(u) }
  }, [things]) // eslint-disable-line react-hooks/exhaustive-deps
  const more = things.length - few.length
  return (
    <div className="sh-thumbs" aria-hidden="true">
      {few.map((f, i) => (urls[f.name]
        ? <img key={i} src={urls[f.name]} alt="" onError={() => setUrls((x) => ({ ...x, [f.name]: null }))} />
        : <span key={i} className="sh-thumb"><Icon name={/^image\//.test(f.type || '') ? 'image' : /pdf$/.test(f.type || '') ? 'file' : f.words ? (f.words.some((w) => w.kind === 'link') ? 'link' : 'type') : 'doc'} size={18} /></span>))}
      {more > 0 && <span className="sh-thumb sh-more-n">+{more}</span>}
    </div>
  )
}

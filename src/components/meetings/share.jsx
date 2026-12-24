// Share a meeting from a phone (⋯ › Share…): its notes as PDF or Word (made on the phone, in the
// meeting's order: exporting.js), its recording's sound as one file (server/meetsound.js) and each
// video of the screen, each with its size, to the phone's share sheet (src/share/out.js, ShareOut.jsx).
// While it records, its sound and video wait until it stops.
import { useEffect, useState } from 'react'
import { api, apiUrl } from '../../api.js'
import { t } from '../../i18n/index.js'
import ShareOut from '../../share/ShareOut.jsx'
import { mb } from '../../share/out.js'
import { makeExport, keepExport, leftOut } from './exporting.js'
import { length } from './recording.jsx'

// (A file's name stays English, as what's saved to a file does.)
const fileName = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 120) || 'Meeting'

export default function ShareMeeting({ id, title, onClose }) {
  const [info, setInfo] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { api(`/meetings/${encodeURIComponent(id)}/share`).then(setInfo, (e) => setError(e.message)) }, [id])
  const e = encodeURIComponent(id)
  const name = fileName(info?.title || title)
  const notes = (format) => ({
    what: 'meeting', name: `${info.notes.name || name}.${format}`, type: format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    make: async () => { const r = await makeExport(id, format); return { data: r.data, note: leftOut(r) || null } },
    // (An iPhone app from before its own tools takes it from the computer, kept there first, as Save as PDF does.)
    keep: async () => { const x = await makeExport(id, format); return (await keepExport(id, format, x.data, { rev: x.rev })).url },
  })
  const pics = (n) => (!n ? '' : n === 1 ? ` · ${t('{n} picture', { n })}` : ` · ${t('{n} pictures', { n })}`)
  const items = !info ? [] : [
    { key: 'pdf', icon: 'file', label: t('Notes as PDF'), sub: t('About {size}', { size: mb(info.notes.pdf) }) + pics(info.notes.pictures), size: info.notes.pdf, item: notes('pdf') },
    { key: 'docx', icon: 'doc', label: t('Notes as Word'), sub: t('About {size}', { size: mb(info.notes.docx) }) + pics(info.notes.pictures), size: info.notes.docx, item: notes('docx') },
    info.sound && {
      key: 'sound', icon: 'volume', label: t("The recording's sound"),
      sub: `${info.sound.exact ? mb(info.sound.size) : t('About {size}', { size: mb(info.sound.size) })} · ${length(info.sound.seconds)}`,
      why: info.recording ? t('Once it stops recording.') : info.sound.why || null,
      size: info.sound.size,
      item: { what: 'meeting', name: `${name}.${info.sound.ext}`, type: info.sound.type, size: info.sound.size, url: apiUrl(`/meetings/${e}/sound/file`) },
    },
    ...info.videos.map((v, i) => ({
      key: `video-${v.id}`, icon: 'video', label: info.videos.length > 1 ? t('The screen video {n}', { n: i + 1 }) : t('The screen video'),
      sub: `${mb(v.bytes)} · ${length(v.seconds)}`, size: v.bytes, warn: true,
      item: { what: 'meeting', name: `${name} - screen${info.videos.length > 1 ? ` ${i + 1}` : ''}.${v.ext}`, type: v.type || 'video/mp4', size: v.bytes, url: apiUrl(`/meetings/${e}/videos/${encodeURIComponent(v.id)}`) },
    })),
  ].filter(Boolean)
  const note = info && info.recording ? t('It\'s still recording: its sound and video can be shared once it stops.') : null
  return <ShareOut title={t('Share {title}', { title: info?.title || title })} items={items} note={note} loading={!info && !error} error={error} onClose={onClose} />
}

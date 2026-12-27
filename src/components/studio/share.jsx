// Share a Studio document from a phone (its header's Share…), to the phone's share sheet
// (src/share/out.js, ShareOut.jsx). A document as PDF, made on the phone from the page as it shows
// (docpdf.js, as a meeting's notes are: its pictures in it), as Word (a Word document as it's saved;
// a Markdown one made a Word file with docx.js, as its Word copy is) and as Markdown (a Markdown one
// as it is; a Word one as its Markdown copy is made, its pictures left out and said). Anything else
// (a sheet, a deck, a PDF, a page) as the file it is.
import ShareOut from '../../share/ShareOut.jsx'
import { typeOf, mb } from '../../share/out.js'
import { rawUrl } from './files.js'
import { picture, leftOut } from '../meetings/exporting.js'
import { isWebPicture, webPicture } from '../../webpics.js'
import { t } from '../../i18n/index.js'

// The page as it shows, as the document Studio's PDF and Word writers take (Tiptap JSON), each of its
// pictures in it. lost: pictures that couldn't be read, left out.
async function docOf(view) {
  const [{ generateJSON }, { default: StarterKit }, { default: ImageNode }, { TaskList, TaskItem }, { Table, TableRow, TableCell, TableHeader }, { clean }] = await Promise.all([
    import('@tiptap/core'), import('@tiptap/starter-kit'), import('@tiptap/extension-image'), import('@tiptap/extension-list'), import('@tiptap/extension-table'), import('../../markdown.js'),
  ])
  if (!view) throw new Error(t("It's still opening. Try again in a moment."))
  const dom = view.cloneNode(true)
  // (What's only on screen: page breaks drawn, handles, a tracked deletion's words, a comment's marks.)
  for (const x of dom.querySelectorAll('.sd-pb, .sd-pb-top, .sd-pb-end, tr.sd-pb-row, [data-resize-handle], .ProseMirror-separator, del.sd-rev, .sd-x:not(.sd-x-fld), .sd-pbr, .sd-xbl-label')) x.remove()
  // (One from the web is shown as it came here, a blob: address: its own again, then fetched below.)
  for (const x of dom.querySelectorAll('img[data-web]')) x.setAttribute('src', x.getAttribute('data-web'))
  const doc = generateJSON(clean(dom.innerHTML), [StarterKit, ImageNode, TaskList, TaskItem, Table, TableRow, TableCell, TableHeader])
  const pics = []
  const walk = (n) => { if (n.type === 'image') pics.push(n); for (const k of n.content || []) walk(k) }
  walk(doc)
  let lost = 0
  for (const n of pics) {
    try { Object.assign(n.attrs, await picture(isWebPicture(n.attrs.src) ? await webPicture(n.attrs.src) : n.attrs.src)) } catch { n.lost = true; lost++ }
  }
  const prune = (n) => { if (n.content) n.content = n.content.filter((k) => !k.lost).map(prune); return n }
  return { doc: prune(doc), lost }
}

// file: { root, path, name, ext, kind, size }; handle: the editor's (a document's has share:
// DocEditor.jsx), read as something's made; dirty: changes still being saved (what's saved is shared
// as the file; what's made, as it shows).
export default function ShareStudio({ file, handle, dirty, onClose }) {
  const base = file.name.replace(/\.[^.]+$/, '')
  const ext = String(file.ext || '').toLowerCase()
  const md = ext === '.md' || ext === '.markdown'
  const doc = file.kind === 'doc' && (md || ext === '.docx')
  const ed = () => handle.current?.share || (() => { throw new Error(t("It's still opening. Try again in a moment.")) })()
  const share = { view: () => ed().view(), markdown: () => ed().markdown() }
  const asIs = { what: 'studio', name: file.name, type: typeOf(file.name), size: file.size, url: rawUrl(file) }
  const pdf = { what: 'studio', name: `${base}.pdf`, type: 'application/pdf', make: async () => {
    const { doc, lost } = await docOf(share.view())
    const { data, pictured } = await (await import('./docpdf.js')).pdfOf(doc, { title: base })
    return { data, note: leftOut({ lost, pictured }) || null }
  } }
  const word = md
    ? { what: 'studio', name: `${base}.docx`, type: typeOf('x.docx'), make: async () => { const { doc, lost } = await docOf(share.view()); return { data: await (await import('./docx.js')).docxOf(doc), note: leftOut({ lost }) || null } } }
    : asIs
  const markdown = md
    ? { what: 'studio', name: file.name, type: 'text/markdown', make: async () => ({ data: new TextEncoder().encode((await share.markdown()).text) }) }
    : { what: 'studio', name: `${base}.md`, type: 'text/markdown', make: async () => {
      const { text, left } = await share.markdown()
      return { data: new TextEncoder().encode(`${text.trim()}\n`), note: left === 1 ? t("Its picture isn't in the Markdown: a Markdown file sent on its own can't carry one.") : left ? t("Its {n} pictures aren't in the Markdown: a Markdown file sent on its own can't carry them.", { n: left }) : null }
    } }
  const items = doc ? [
    { key: 'pdf', icon: 'file', label: t('As PDF'), sub: t('Made on this phone'), item: pdf },
    { key: 'docx', icon: 'doc', label: t('As Word'), sub: md ? t('Made on this phone') : mb(file.size || 0), size: md ? 0 : file.size, item: word },
    { key: 'md', icon: 'code', label: t('As Markdown'), sub: md ? mb(file.size || 0) : t('Made on this phone'), size: md ? file.size : 0, item: markdown },
  ] : [
    { key: 'file', icon: 'file', label: file.name, sub: mb(file.size || 0), size: file.size, item: asIs },
  ]
  const note = dirty ? t('Changes still being saved are in what\'s made on this phone; the file as it is shares what\'s saved.') : null
  return <ShareOut title={t('Share {name}', { name: file.name })} items={items} note={note} auto={!doc} onClose={onClose} />
}

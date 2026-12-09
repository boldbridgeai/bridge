// A Word file checked as strictly as Word reads one, for its pictures most of all (neither
// python-docx nor LibreOffice is on every computer the tests run on, so it's done here, by the
// rules they and Word go by). problems(buf) is every rule it breaks, in words ([] when none);
// pictures(buf) is each picture in the document, in order: { name, alt, cx, cy, kind, w, h }.
//   - The package: [Content_Types].xml says what each part is (a Default for each picture's
//     extension: image/png or image/jpeg); _rels/.rels names the document; each relationship has
//     its own Id, and each picture's points at a part that's there, under word/media/.
//   - Every part's XML well formed, with each prefix it uses declared (a strict parser of its own:
//     nesting, quoting, one of each attribute, entities, one root).
//   - A picture as Word puts one in line: w:drawing inside a run (w:r) inside a paragraph (w:p, or a
//     hyperlink in one); wp:inline holding wp:extent, wp:effectExtent?, wp:docPr, wp:cNvGraphicFramePr?
//     and a:graphic in that order; its extent in EMUs, more than nothing and no wider than the
//     page's text; wp:docPr with an id of its own across the document and a name; a:graphicData of a
//     picture holding pic:pic (nvPicPr with cNvPr and cNvPicPr, blipFill with a:blip r:embed, spPr
//     with a:xfrm whose a:ext is the extent and a:prstGeom); its picture's relationship an image's.
//   - Each picture's bytes a PNG or a JPEG (what Word shows in line on every computer), as its
//     extension and content type say, with a width and height.
//   - A paragraph's properties (w:pPr) first in it, a run's (w:rPr) first in it.
import JSZip from 'jszip'

const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  wp: 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  pic: 'http://schemas.openxmlformats.org/drawingml/2006/picture',
}
const IMAGE_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
const DOC_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument'

// XML into elements: { name, prefix, local, ns, attrs: {name: value}, kids, parent }, or a throw
// saying where it isn't well formed.
export function parseXml(text, part = 'xml') {
  const at = (i) => `${part} at ${i}: `
  let i = 0
  const s = String(text)
  if (s.charCodeAt(0) === 0xfeff) i = 1
  const root = { name: '#document', kids: [], scope: { xml: 'http://www.w3.org/XML/1998/namespace' } }
  let cur = root
  let roots = 0
  const ENT = /&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);/y
  const checkText = (t, from) => {
    for (let k = 0; k < t.length; k++) {
      if (t[k] === '<') throw new Error(`${at(from + k)}"<" in text`)
      if (t[k] === '&') { ENT.lastIndex = k; if (!ENT.test(t)) throw new Error(`${at(from + k)}a bare "&"`) }
    }
  }
  while (i < s.length) {
    if (s.startsWith('<?', i)) { const e = s.indexOf('?>', i); if (e < 0) throw new Error(`${at(i)}an unclosed <?`); i = e + 2; continue }
    if (s.startsWith('<!--', i)) { const e = s.indexOf('-->', i); if (e < 0) throw new Error(`${at(i)}an unclosed comment`); i = e + 3; continue }
    if (s.startsWith('<![CDATA[', i)) { const e = s.indexOf(']]>', i); if (e < 0 || cur === root) throw new Error(`${at(i)}CDATA out of place`); i = e + 3; continue }
    if (s.startsWith('<!', i)) throw new Error(`${at(i)}a DTD (Word's parts have none)`)
    if (s.startsWith('</', i)) {
      const m = /^<\/([\w.:-]+)\s*>/.exec(s.slice(i, i + 300))
      if (!m) throw new Error(`${at(i)}a bad end tag`)
      if (m[1] !== cur.name) throw new Error(`${at(i)}</${m[1]}> closes <${cur.name}>`)
      cur = cur.parent
      i += m[0].length
      continue
    }
    if (s[i] === '<') {
      const m = /^<([\w.:-]+)/.exec(s.slice(i, i + 300))
      if (!m) throw new Error(`${at(i)}a bad start tag`)
      let j = i + m[0].length
      const attrs = {}
      for (;;) {
        const sp = /^\s*/.exec(s.slice(j, j + 200))[0].length
        j += sp
        if (s.startsWith('/>', j) || s[j] === '>') break
        if (!sp) throw new Error(`${at(j)}no space before an attribute in <${m[1]}>`)
        const a = /^([\w.:-]+)\s*=\s*(["'])/.exec(s.slice(j, j + 300))
        if (!a) throw new Error(`${at(j)}a bad attribute in <${m[1]}>`)
        const end = s.indexOf(a[2], j + a[0].length)
        if (end < 0) throw new Error(`${at(j)}an unclosed attribute in <${m[1]}>`)
        const v = s.slice(j + a[0].length, end)
        checkText(v, j + a[0].length)
        if (Object.hasOwn(attrs, a[1])) throw new Error(`${at(j)}${a[1]} twice in <${m[1]}>`)
        attrs[a[1]] = v.replace(/&(amp|lt|gt|quot|apos);/g, (x, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[e])
        j = end + 1
      }
      if (cur === root && ++roots > 1) throw new Error(`${at(i)}a second root`)
      const scope = { ...cur.scope }
      for (const [k, v] of Object.entries(attrs)) { if (k === 'xmlns') scope[''] = v; else if (k.startsWith('xmlns:')) scope[k.slice(6)] = v }
      const [prefix, local] = m[1].includes(':') ? m[1].split(':') : ['', m[1]]
      if (prefix && !scope[prefix]) throw new Error(`${at(i)}the prefix ${prefix}: isn't declared (<${m[1]}>)`)
      for (const k of Object.keys(attrs)) { const p = k.includes(':') ? k.split(':')[0] : ''; if (p && p !== 'xmlns' && !scope[p]) throw new Error(`${at(i)}the prefix ${p}: isn't declared (${k} in <${m[1]}>)`) }
      const el = { name: m[1], prefix, local, ns: scope[prefix] || '', attrs, kids: [], parent: cur, scope }
      cur.kids.push(el)
      if (s.startsWith('/>', j)) { i = j + 2; continue }
      cur = el
      i = j + 1
      continue
    }
    const e = s.indexOf('<', i)
    const t = s.slice(i, e < 0 ? s.length : e)
    if (cur === root ? t.trim() : false) throw new Error(`${at(i)}text outside the root`)
    checkText(t, i)
    i = e < 0 ? s.length : e
  }
  if (cur !== root) throw new Error(`${part}: <${cur.name}> isn't closed`)
  if (!roots) throw new Error(`${part}: no root`)
  return root.kids[0]
}
const is = (el, prefix, local) => el && el.ns === NS[prefix] && el.local === local
const kidsOf = (el) => el?.kids || []
const kid = (el, prefix, local) => kidsOf(el).find((k) => is(k, prefix, local))
const all = (el, prefix, local, out = []) => { for (const k of kidsOf(el)) { if (is(k, prefix, local)) out.push(k); all(k, prefix, local, out) } return out }
const attr = (el, prefix, local) => { if (!el) return undefined; for (const [k, v] of Object.entries(el.attrs)) { const [p, l] = k.includes(':') ? k.split(':') : ['', k]; if (l === local && (prefix ? el.scope[p] === NS[prefix] : !p)) return v } return undefined }

// A picture's format and size, by its bytes: { kind: 'png' | 'jpeg', w, h }, or null.
export function pictureOf(b) {
  b = Buffer.from(b)
  if (b.length > 24 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && b.toString('latin1', 12, 16) === 'IHDR') return { kind: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null
      const mk = b[i + 1]
      if (mk === 0xd8 || (mk >= 0xd0 && mk <= 0xd7) || mk === 0x01 || mk === 0xff) { i += mk === 0xff ? 1 : 2; continue }
      const len = b.readUInt16BE(i + 2)
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(mk)) return { kind: 'jpeg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) }
      i += 2 + len
    }
  }
  return null
}

// The parts, read: { zip, xml(part) -> element, problems }.
async function open(buf) {
  const zip = await JSZip.loadAsync(buf)
  const out = []
  const cache = new Map()
  const xml = async (part) => {
    if (cache.has(part)) return cache.get(part)
    let el = null
    const f = zip.file(part)
    if (!f) out.push(`${part} isn't in the package`)
    else try { el = parseXml(await f.async('string'), part) } catch (e) { out.push(`not well formed: ${e.message}`) }
    cache.set(part, el)
    return el
  }
  return { zip, xml, out }
}

export async function problems(buf) {
  const { zip, xml, out } = await open(buf)
  // Every XML part well formed.
  for (const name of Object.keys(zip.files)) if (!zip.files[name].dir && /\.(xml|rels)$/.test(name)) await xml(name)
  // What each part is.
  const types = await xml('[Content_Types].xml')
  const defaults = Object.fromEntries(kidsOf(types).filter((k) => k.local === 'Default').map((k) => [String(k.attrs.Extension).toLowerCase(), k.attrs.ContentType]))
  const overrides = Object.fromEntries(kidsOf(types).filter((k) => k.local === 'Override').map((k) => [k.attrs.PartName, k.attrs.ContentType]))
  const rootRels = await xml('_rels/.rels')
  const main = kidsOf(rootRels).find((k) => k.attrs.Type === DOC_REL)?.attrs.Target?.replace(/^\//, '')
  if (main !== 'word/document.xml') out.push(`_rels/.rels names ${main || 'no document'}, not word/document.xml`)
  if (!/wordprocessingml\.document\.main\+xml$/.test(overrides['/word/document.xml'] || '')) out.push('[Content_Types].xml doesn\'t say word/document.xml is a Word document')
  // The document's relationships.
  const rels = await xml('word/_rels/document.xml.rels')
  const byId = {}
  for (const r of kidsOf(rels)) {
    if (byId[r.attrs.Id]) out.push(`relationship ${r.attrs.Id} twice`)
    byId[r.attrs.Id] = r
    if (r.attrs.TargetMode === 'External') continue
    const target = String(r.attrs.Target || '').startsWith('/') ? r.attrs.Target.slice(1) : `word/${r.attrs.Target}`
    if (!zip.file(target)) out.push(`relationship ${r.attrs.Id} points at ${target}, which isn't there`)
    if (r.attrs.Type === IMAGE_REL && !/^word\/media\/[^/]+$/.test(target)) out.push(`picture ${r.attrs.Id} isn't under word/media/: ${target}`)
  }
  // Each picture's bytes, as its name and content type say.
  for (const name of Object.keys(zip.files).filter((f) => f.startsWith('word/media/') && !zip.files[f].dir)) {
    const ext = name.split('.').pop().toLowerCase()
    const type = overrides[`/${name}`] || defaults[ext]
    const got = pictureOf(await zip.file(name).async('nodebuffer'))
    if (!got) out.push(`${name} isn't a PNG or a JPEG`)
    else {
      if ((got.kind === 'png') !== (ext === 'png') || (got.kind === 'jpeg') !== ['jpg', 'jpeg'].includes(ext)) out.push(`${name} is a ${got.kind.toUpperCase()} named .${ext}`)
      if (type !== `image/${got.kind}`) out.push(`${name}'s content type is ${type || 'missing'}, not image/${got.kind}`)
      if (!(got.w > 0 && got.h > 0)) out.push(`${name} has no size`)
    }
  }
  const doc = await xml('word/document.xml')
  if (!doc) return out
  const body = kid(doc, 'w', 'body')
  // The page's text width, in EMUs (twips × 635).
  const sect = kid(body, 'w', 'sectPr')
  const pgW = Number(attr(kid(sect, 'w', 'pgSz'), 'w', 'w')) || 11906
  const mar = kid(sect, 'w', 'pgMar')
  const textW = (pgW - (Number(attr(mar, 'w', 'left')) || 0) - (Number(attr(mar, 'w', 'right')) || 0)) * 635
  for (const p of all(doc, 'w', 'p')) if (kidsOf(p).findIndex((k) => is(k, 'w', 'pPr')) > 0) out.push('a paragraph\'s w:pPr isn\'t first in it')
  for (const r of all(doc, 'w', 'r')) if (kidsOf(r).findIndex((k) => is(k, 'w', 'rPr')) > 0) out.push('a run\'s w:rPr isn\'t first in it')
  const ids = new Map()
  for (const [n, d] of all(doc, 'w', 'drawing').entries()) {
    const say = (x) => out.push(`picture ${n + 1}: ${x}`)
    const run = d.parent
    if (!is(run, 'w', 'r')) { say(`w:drawing is in ${run?.name}, not a run (w:r)`); continue }
    let up = run.parent
    while (up && (is(up, 'w', 'hyperlink') || is(up, 'w', 'ins') || is(up, 'w', 'smartTag'))) up = up.parent
    if (!is(up, 'w', 'p')) say(`its run is in ${up?.name}, not a paragraph (w:p)`)
    const holds = kidsOf(d)
    if (holds.length !== 1 || !(is(holds[0], 'wp', 'inline') || is(holds[0], 'wp', 'anchor'))) { say('w:drawing doesn\'t hold one wp:inline'); continue }
    const inl = holds[0]
    if (is(inl, 'wp', 'inline')) {
      const order = kidsOf(inl).map((k) => k.name)
      const want = ['wp:extent', 'wp:effectExtent', 'wp:docPr', 'wp:cNvGraphicFramePr', 'a:graphic']
      let w = 0
      for (const k of kidsOf(inl)) { const i = want.findIndex((x, j) => j >= w && is(k, x.split(':')[0], x.split(':')[1])); if (i < 0) { say(`wp:inline's parts aren't in Word's order: ${order.join(' ')}`); break } w = i + 1 }
      for (const need of ['wp:extent', 'wp:docPr', 'a:graphic']) if (!kid(inl, ...need.split(':'))) say(`wp:inline has no ${need}`)
    }
    const ext = kid(inl, 'wp', 'extent')
    const cx = Number(attr(ext, '', 'cx')), cy = Number(attr(ext, '', 'cy'))
    if (!(Number.isInteger(cx) && Number.isInteger(cy) && cx > 0 && cy > 0)) say(`wp:extent isn't a size in EMUs: ${attr(ext, '', 'cx')} × ${attr(ext, '', 'cy')}`)
    else if (cx > textW + 635) say(`wider than the page's text: ${cx} EMUs, the page ${textW}`)
    const docPr = kid(inl, 'wp', 'docPr')
    const id = attr(docPr, '', 'id')
    if (!/^\d+$/.test(id || '') || Number(id) < 1) say(`wp:docPr's id isn't a number of its own: ${id}`)
    else if (ids.has(id)) say(`wp:docPr id ${id} is picture ${ids.get(id)}'s too`)
    else ids.set(id, n + 1)
    if (!attr(docPr, '', 'name')) say('wp:docPr has no name')
    const gd = kid(kid(inl, 'a', 'graphic'), 'a', 'graphicData')
    if (attr(gd, '', 'uri') !== NS.pic) { say(`a:graphicData isn't a picture's: ${attr(gd, '', 'uri')}`); continue }
    const pic = kid(gd, 'pic', 'pic')
    const order = kidsOf(pic).map((k) => k.name).join(' ')
    if (order !== 'pic:nvPicPr pic:blipFill pic:spPr') say(`pic:pic holds ${order}, not pic:nvPicPr pic:blipFill pic:spPr`)
    const nv = kid(pic, 'pic', 'nvPicPr')
    if (!kid(nv, 'pic', 'cNvPr') || !kid(nv, 'pic', 'cNvPicPr') || attr(kid(nv, 'pic', 'cNvPr'), '', 'id') == null || attr(kid(nv, 'pic', 'cNvPr'), '', 'name') == null) say('pic:nvPicPr lacks pic:cNvPr (with an id and a name) or pic:cNvPicPr')
    const blip = kid(kid(pic, 'pic', 'blipFill'), 'a', 'blip')
    const rid = attr(blip, 'r', 'embed')
    if (!rid) say('a:blip has no r:embed')
    else if (!byId[rid]) say(`r:embed ${rid} isn't one of the document's relationships`)
    else if (byId[rid].attrs.Type !== IMAGE_REL) say(`r:embed ${rid} isn't a picture's relationship`)
    const sp = kid(pic, 'pic', 'spPr')
    const spOrder = kidsOf(sp).map((k) => k.local)
    const SP = ['xfrm', 'custGeom', 'prstGeom', 'noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill', 'ln', 'effectLst', 'effectDag', 'scene3d', 'sp3d', 'extLst']
    if (spOrder.some((k, j) => SP.indexOf(k) < 0 || (j && SP.indexOf(k) <= SP.indexOf(spOrder[j - 1])))) say(`pic:spPr's parts aren't in the schema's order: ${spOrder.join(' ')}`)
    const xext = kid(kid(sp, 'a', 'xfrm'), 'a', 'ext')
    if (Number(attr(xext, '', 'cx')) !== cx || Number(attr(xext, '', 'cy')) !== cy) say(`a:xfrm's size (${attr(xext, '', 'cx')} × ${attr(xext, '', 'cy')}) isn't its extent's`)
    if (!kid(sp, 'a', 'prstGeom')) say('pic:spPr has no a:prstGeom')
  }
  return out
}

// Each picture in the document, in order, with what Word shows of it: { name, alt, cx, cy, kind, w,
// h } (kind, w, h: its bytes' format and size, null when they aren't a PNG or JPEG).
export async function pictures(buf) {
  const { zip, xml } = await open(buf)
  const doc = await xml('word/document.xml')
  const rels = await xml('word/_rels/document.xml.rels')
  const byId = Object.fromEntries(kidsOf(rels).map((r) => [r.attrs.Id, r.attrs.Target]))
  const out = []
  for (const d of all(doc, 'w', 'drawing')) {
    const docPr = all(d, 'wp', 'docPr')[0]
    const ext = all(d, 'wp', 'extent')[0]
    const rid = attr(all(d, 'a', 'blip')[0], 'r', 'embed')
    const f = byId[rid] && zip.file(`word/${byId[rid]}`)
    const got = f ? pictureOf(await f.async('nodebuffer')) : null
    out.push({ name: attr(docPr, '', 'name') || '', alt: attr(docPr, '', 'descr') || '', cx: Number(attr(ext, '', 'cx')), cy: Number(attr(ext, '', 'cy')), kind: got?.kind || null, w: got?.w || null, h: got?.h || null })
  }
  return out
}

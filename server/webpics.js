// Pictures from the web that a file you open names: a README's in Files, a Markdown document's or
// deck's in Studio. The page itself may load a picture from Bridge AI alone (builtpage.js, img-src),
// so text a model or a meeting wrote can't have it ask another server for one, which would tell that
// server it was read. For a file you open, the page asks here instead (src/webpics.js): the picture is
// fetched from this computer, never from this computer or your network (tools/webget.js), with
// nothing that says who asks, and only a picture is handed back.
import { get } from './tools/webget.js'

const TYPE = /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml|x-icon|vnd\.microsoft\.icon)(?=\s*(;|$))/i
const MOST = 15e6
const no = (message, status) => Object.assign(new Error(message), { status })

// { type, body }, or throws saying why not. BRIDGE_PICTURES_URL: a stand-in for the web, in tests.
export async function picture(address, { standIn = process.env.BRIDGE_PICTURES_URL || null, ...o } = {}) {
  let u
  try { u = new URL(String(address || '')) } catch { throw no('That isn\'t a web address', 400) }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || u.username || u.password || u.href.length > 4000) throw no('That isn\'t a web address', 400)
  let r
  try {
    r = standIn ? await get(`${standIn}/?u=${encodeURIComponent(u.href)}`, { nearOk: new URL(standIn).origin, most: MOST, timeout: 12_000 })
      : await get(u.href, { most: MOST, timeout: 12_000, accept: 'image/*', ...o })
  } catch (e) { throw no(e.code === 'near' ? e.message : `${u.host} didn't give that picture`, e.code === 'near' ? 403 : 502) }
  const type = r.status === 200 && TYPE.exec(r.type)?.[0].toLowerCase()
  if (!type) throw no(`${u.host} didn't give that picture`, 502)
  return { type, body: r.body }
}

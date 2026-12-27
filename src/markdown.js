import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { isWebPicture } from './webpics.js'
import { t } from './i18n/index.js'

// Markdown from outside the app (a repo's README, a model's answer or summary of a meeting) as HTML,
// cleaned: no script, no styles, forms or buttons that could dress up as the app or ask for a key,
// and links only to the web, mail or a place in the page or repo. Web and mail links open outside
// the app.
const outside = (node) => {
  if (node.tagName === 'A' && /^(https?:|mailto:)/i.test(node.getAttribute('href') || '')) {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noreferrer')
  }
}
DOMPurify.addHook('afterSanitizeAttributes', outside)
const CLEAN = {
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option'],
  FORBID_ATTR: ['style'],
  // DOMPurify's own, less ftp:, tel:, sms: and other apps' links: web, mail, or relative.
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
}

export const clean = (html) => DOMPurify.sanitize(html, CLEAN)

// What a model or a meeting wrote (a summary, an answer) loads nothing: a picture on the web would tell
// its server the text was read, and could carry words of it in its address. Each picture, video or
// sound it names, however it's written (![…](…), by reference, as HTML), is its words instead, a link
// to it when it's on the web, which opens only if you follow it. Only a picture that's all in the text
// (data:) is shown. Plain HTML alone is let through (no SVG, which can load pictures of its own).
const SEALED = { ...CLEAN, USE_PROFILES: { html: true }, FORBID_TAGS: [...CLEAN.FORBID_TAGS, 'picture', 'source', 'video', 'audio', 'track'], FORBID_ATTR: [...CLEAN.FORBID_ATTR, 'srcset', 'sizes', 'poster', 'background'] }
const INSIDE = /^data:image\//i
const sealed = DOMPurify(window)
sealed.addHook('afterSanitizeAttributes', (node) => {
  outside(node)
  if (node.tagName === 'IMG' && !INSIDE.test(node.getAttribute('src') || '')) node.removeAttribute('src')
})
// (Read in a document that loads nothing, and cleaned after, so what's changed here is cleaned too.)
const parsed = (html) => new DOMParser().parseFromString(html, 'text/html')
const nameIn = (src) => { try { return decodeURIComponent(new URL(src, 'https://x.invalid/').pathname.split('/').pop()) } catch { return '' } }
function wordsOf(el, src) {
  const said = el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('aria-label') || (el.localName === 'svg' ? el.querySelector('title')?.textContent : '') || nameIn(src)
  return String(said || '').replace(/\s+/g, ' ').trim().slice(0, 200) || (el.localName === 'video' ? t('Video') : el.localName === 'audio' ? t('Audio') : t('Picture'))
}
// A picture's words in its place, a link to it when it's on the web and not in a link already.
export function leaveOut(el, src, why) {
  const web = isWebPicture(src) && !el.closest('a[href]')
  const words = el.ownerDocument.createElement(web ? 'a' : 'span')
  words.className = 'md-left-out'
  words.textContent = wordsOf(el, src)
  if (web) for (const [k, v] of Object.entries({ href: src.replace(/^\/\//, 'https://'), title: why, target: '_blank', rel: 'noreferrer' })) words.setAttribute(k, v)
  el.replaceWith(words)
}
function withoutPictures(html) {
  const doc = parsed(html)
  for (const el of doc.querySelectorAll('img, video, audio, svg')) {
    const src = (el.getAttribute('src') || (el.localName === 'img' ? el.getAttribute('srcset') : el.querySelector('source')?.getAttribute('src')) || '').trim().split(/\s/)[0]
    if (el.localName === 'img' && INSIDE.test(src)) continue
    leaveOut(el, src, t("Pictures from the web aren't loaded here. The link opens it in your browser."))
  }
  return doc.body.innerHTML
}
// A file you opened: a picture on the web is an <img data-web> with no address to load, for the page to
// ask for (webpics.js). One of several (<picture>, a README's light and dark) is the one for this look.
function withWebPictures(html) {
  const doc = parsed(html)
  for (const el of doc.querySelectorAll('picture')) {
    const img = el.querySelector('img')
    if (!img) continue
    const fits = [...el.querySelectorAll('source')].find((x) => x.getAttribute('srcset') && (!x.media || window.matchMedia(x.media).matches))
    if (fits) { img.setAttribute('src', fits.getAttribute('srcset').trim().split(/[\s,]/)[0]); img.removeAttribute('srcset') }
    el.replaceWith(img)
  }
  for (const img of doc.querySelectorAll('img')) {
    if (img.getAttribute('src')) img.removeAttribute('srcset')
    const src = img.getAttribute('src') || ''
    if (isWebPicture(src)) { img.removeAttribute('src'); img.setAttribute('data-web', src) }
  }
  return doc.body.innerHTML
}
// yours: a file you opened, whose pictures are shown; anything else's aren't.
export const markdownHtml = (s, { yours = false } = {}) => {
  const html = marked.parse(String(s || ''), { gfm: true, breaks: false })
  return yours ? clean(withWebPictures(html)) : sealed.sanitize(withoutPictures(html), SEALED)
}

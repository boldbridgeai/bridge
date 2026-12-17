// Headlines by section from public RSS/Atom feeds and Hacker News (Algolia API). No keys.
// Override the sections in config.local.json under "news": { "sections": [{ id, label, feeds: [{ name, url }] }] }.
// Kept between asks and restarts (keptfeed.js): a feed that doesn't answer keeps the headlines it had
// and is named as unreachable; none waits longer than 8 seconds.
import { fetchText, kept, say, secs } from './keptfeed.js'

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const TIMEOUT = 8000

export const DEFAULT_SECTIONS = [
  { id: 'tech', label: 'Technology & AI', feeds: [
    { name: 'Hacker News', url: 'hn:front_page' },
    { name: 'TechCrunch AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
    { name: 'Simon Willison', url: 'https://simonwillison.net/atom/everything/' },
    { name: 'CNBC Tech', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=19854910' },
    { name: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index' },
    { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
  ] },
  { id: 'markets', label: 'Markets & economy', feeds: [
    { name: 'CNBC', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114' },
    { name: 'MarketWatch', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
  ] },
  { id: 'energy', label: 'Energy & industry', feeds: [
    { name: 'Utility Dive', url: 'https://www.utilitydive.com/feeds/news/' },
    { name: 'Canary Media', url: 'https://www.canarymedia.com/rss.rss' },
  ] },
]

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' }
const clean = (s) => String(s || '')
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&(\w+);/g, (m, n) => ENT[n] ?? m)
  .replace(/\s+/g, ' ').trim()

const tag = (xml, name) => (new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml) || [])[1]
// A headline's link is shown as a link: web pages only, never javascript:, file: or another app's.
const web = (u) => { try { return /^https?:$/.test(new URL(u).protocol) ? u : null } catch { return null } }

function parseFeed(xml, source) {
  const items = []
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/g) || []
  for (const b of blocks.slice(0, 25)) {
    const link = web(clean(tag(b, 'link')) || (/<link[^>]*href="([^"]+)"/.exec(b) || [])[1])
    const date = clean(tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date'))
    const t = Date.parse(date)
    items.push({
      title: clean(tag(b, 'title')),
      link,
      source,
      published: Number.isFinite(t) ? new Date(t).toISOString() : null,
      summary: clean(tag(b, 'description') || tag(b, 'summary') || '').slice(0, 220) || null,
    })
  }
  return items.filter((i) => i.title && i.link)
}

async function hn(tagName, source) {
  const d = JSON.parse(await fetchText(`https://hn.algolia.com/api/v1/search?tags=${tagName}&hitsPerPage=25`, { timeout: TIMEOUT }))
  return (d.hits || []).map((h) => ({
    title: h.title, link: web(h.url) || `https://news.ycombinator.com/item?id=${h.objectID}`, source,
    published: h.created_at, summary: null, points: h.points, comments: h.num_comments,
    discussion: `https://news.ycombinator.com/item?id=${h.objectID}`,
  }))
}

async function fetchFeed(f) {
  if (f.url.startsWith('hn:')) return hn(f.url.slice(3), f.name)
  return parseFeed(await fetchText(f.url, { timeout: TIMEOUT, headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, text/xml' } }), f.name)
}

// What's kept: each feed's last headlines, by its address. A section shows its feeds' headlines;
// failed: the feeds that didn't answer this time (theirs are the last ones they gave).
export function makeNews(cfg) {
  const sections = () => cfg.news?.sections || DEFAULT_SECTIONS
  const load = async (prev) => {
    const feeds = [...new Map(sections().flatMap((s) => s.feeds).map((f) => [f.url, f])).values()]
    const t0 = Date.now()
    const results = await Promise.allSettled(feeds.map(fetchFeed))
    const byFeed = {}
    const failed = []
    feeds.forEach((f, i) => {
      const r = results[i]
      if (r.status === 'fulfilled') byFeed[f.url] = r.value
      else {
        failed.push(`${f.name}: ${r.reason?.message || r.reason}`)
        if (prev?.byFeed?.[f.url]) byFeed[f.url] = prev.byFeed[f.url]
      }
    })
    if (feeds.length && failed.length === feeds.length) throw new Error(`no news feed answered: ${failed.slice(0, 3).join('; ')}`)
    if (failed.length) say('News', `${failed.length} of ${feeds.length} feeds didn't answer (${secs(Date.now() - t0)}): ${failed.join('; ')}`)
    return { byFeed, failed: feeds.filter((_, i) => results[i].status === 'rejected').map((f) => f.url) }
  }
  const view = (v) => ({
    sections: sections().map((s) => {
      const seen = new Set()
      const items = s.feeds.flatMap((f) => v.byFeed?.[f.url] || [])
        .filter((i) => { const k = i.title.toLowerCase().slice(0, 60); if (seen.has(k)) return false; seen.add(k); return true })
        .sort((a, b) => (b.published || '').localeCompare(a.published || ''))
        .slice(0, 60)
      return { id: s.id, label: s.label, sources: s.feeds.map((f) => f.name), failed: s.feeds.filter((f) => v.failed?.includes(f.url) || !v.byFeed?.[f.url]).map((f) => f.name), items }
    }),
  })
  // Fresh while every feed configured has been asked (a section added in settings is asked for).
  const fresh = (v) => sections().every((s) => s.feeds.every((f) => v.byFeed?.[f.url] || v.failed?.includes(f.url)))
  return kept('news', { ttl: 20 * 60 * 1000, load, view, fresh, source: 'the news feeds', area: 'News', cold: 5000 })
}

// The road between a page and Bridge AI, as a phone's is: slow, cut off, or gone silent. The page opens road.url
// instead of the kit's.
//   road.delay    ms each way, for everything on it
//   road.cut()    every connection ends, and new ones are refused, until road.back()
//   road.quiet()  nothing gets through either way, and nobody's told: as when a phone loses its network
//   road.seen     bytes and requests from the page, for counting trips
import net from 'node:net'

export async function makeRoad(url, { delay = 0 } = {}) {
  const to = new URL(url)
  const open = new Set()
  const road = { delay, mode: 'open', trips: [] }
  const server = net.createServer((a) => {
    if (road.mode === 'cut') { a.destroy(); return }
    const b = net.connect(Number(to.port), to.hostname)
    const pair = [a, b]
    pair.lost = false // some of what was on it never got there: it can't go on
    open.add(pair)
    const over = () => { open.delete(pair); a.destroy(); b.destroy() }
    for (const [from, other, page] of [[a, b, true], [b, a, false]]) {
      from.setNoDelay(true)
      from.on('error', over)
      from.on('data', (d) => {
        if (page && /^(GET|POST|PUT|PATCH|DELETE) /.test(d.toString('latin1', 0, 8))) road.trips.push({ at: Date.now(), what: d.toString('latin1', 0, 200).split('\r\n')[0] })
        const pass = () => { if (road.mode === 'quiet' || pair.lost) pair.lost = true; else if (!other.destroyed) other.write(d) }
        if (road.delay) setTimeout(pass, road.delay); else pass()
      })
      from.on('close', () => { if (road.mode !== 'quiet') setTimeout(over, road.delay) })
    }
  })
  await new Promise((r) => { server.listen(0, '127.0.0.1', r) })
  const cut = () => { for (const p of open) { p[0].destroy(); p[1].destroy() } open.clear() }
  return Object.assign(road, {
    url: `http://${to.hostname}:${server.address().port}`,
    cut() { road.mode = 'cut'; cut() },
    quiet() { road.mode = 'quiet' },
    back() { if (road.mode === 'quiet') for (const p of [...open]) if (p.lost) { p[0].destroy(); p[1].destroy(); open.delete(p) } road.mode = 'open' },
    close() { cut(); server.close() },
  })
}

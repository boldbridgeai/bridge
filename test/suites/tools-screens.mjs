// This computer's readings, the tools with screens of their own (server/tools/machine.js), with no
// browser and nothing real measured but a tiny disk test in a folder of the test's own: never the
// network, never a computer's own battery, never a folder of anyone's.
//   Network Speed: the Mac's networkQuality JSON read (-c: in parallel, with -s one each way, an
//   error, something else), responsiveness in words as the IETF's draft has it; run with a stand-in
//   for networkQuality (stand-ins/networkquality.cjs: its JSON, how far it's got by the time, Stop)
//   and for Cloudflare's speed test (stand-ins/speedtest.mjs: __down and __up, live speeds as it
//   goes, upload and download, a refusal said, Stop), each kept for Test Again and the phone.
//   Whether calls will be smooth (upload, download, delay and jitter against what a video call
//   needs, and responsiveness), the jitter worked out, and how quickly the relay answers (a stand-in
//   relay's health check; none set up; one that doesn't answer).
//   Battery Health: a Mac's report (an Apple silicon Mac's, an Intel Mac's with its battery's own
//   numbers from ioreg, a Mac with no battery), Windows' powercfg report and Linux's
//   /sys/class/power_supply, read from fixtures; and a battery found or not (hidden without one). On
//   a Mac, the charger's watts, the apps using the most power (top's, added up by app, never the
//   system's own) and the accessories' batteries (Bluetooth's report and the registry's, each once
//   by its Bluetooth address: a keyboard renamed; a level said as Combined); from the battery's
//   registry, its temperature and draining while plugged in (its current printed unsigned), and
//   what to do about the charger (draining, or a slow one it isn't charging on), said in a line.
//   Disk Speed: how fast for its kind of drive (the computer's own or external; the write alone
//   when the read may be from memory); dd's own words (a Mac's and Linux's) read; a 4 MB test in a folder of the test's,
//   its file gone after; Stop midway, its file gone too; a disk that's nearly full refused, with
//   nothing written; a folder that isn't there, or holds keys, refused.
//   What's Using Space: a made folder measured by kind (a file with two names once, links not
//   followed, an app's insides as Apps, node_modules as Developer), its biggest folders; the
//   folders macOS asks about, Library, apps' private data, the Photos library, a cloud drive and a
//   folder of keys left alone and named, each measured once it's the one picked; from a phone, a
//   folder macOS asks about refused; Stop midway; the bar never more than the disk's used.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { checks, OUT, TEST } from '../lib/harness.mjs'
import { startSpeedtest } from '../stand-ins/speedtest.mjs'

const { ok, skip, done } = checks('tools-screens')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const m = await import('../../server/tools/machine.js')
const FX = path.join(TEST, 'fixtures', 'machine')
const fx = (f) => fs.readFileSync(path.join(FX, f), 'utf8')
const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'

// A folder of the test's own, and where what's found is kept.
const DIR = path.join(OUT, 'tools-screens')
fs.rmSync(DIR, { recursive: true, force: true })
fs.mkdirSync(DIR, { recursive: true })
const KEPT = path.join(DIR, 'tools-kept.json')
m.configure({ kept: () => KEPT })

// What a tool's function is given (as server/tools/index.js gives it), for one run: what it said as
// it went (seen), what it found (data, text), and Stop (abort).
function ctx(opts = {}, { here = true } = {}) {
  const ctl = new AbortController()
  const seen = []
  const c = {
    opts, here, signal: ctl.signal, seen, ctl, fraction: null, out: null, said: null,
    check: () => { if (ctl.signal.aborted) throw Object.assign(new Error('Stopped.'), { said: true }) },
    progress: (f) => { c.fraction = f },
    data: (x) => { c.out = x; seen.push(x) },
    text: (s) => { c.said = s },
    tmp: async () => { const d = fs.mkdtempSync(path.join(DIR, 'tmp-')); return d },
    run: (bin, args, { okCodes = [0] } = {}) => new Promise((resolve, reject) => {
      const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
      let out = '', err = ''
      const stop = () => p.kill()
      ctl.signal.addEventListener('abort', stop, { once: true })
      p.stdout.on('data', (b) => { out += b })
      p.stderr.on('data', (b) => { err += b })
      p.on('error', reject)
      p.on('close', (code) => {
        ctl.signal.removeEventListener('abort', stop)
        if (ctl.signal.aborted) return reject(Object.assign(new Error('Stopped.'), { said: true }))
        return okCodes.includes(code) ? resolve(out) : reject(new Error(err.trim() || `exit ${code}`))
      })
    }),
  }
  return c
}
const env = (vars, fn) => async () => {
  const was = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  for (const [k, v] of Object.entries(vars)) { if (v == null) delete process.env[k]; else process.env[k] = v }
  try { return await fn() } finally { for (const [k, v] of Object.entries(was)) { if (v == null) delete process.env[k]; else process.env[k] = v } }
}
const fails = async (p) => { try { await p; return null } catch (e) { return e } }

// ---------- Network Speed ----------
await part('networkQuality\'s JSON', async () => {
  const a = m.parseNetworkQuality(fx('nq-parallel.json'))
  ok(a.via === 'apple' && a.down === 412.3 && a.up === 38.1 && a.rpm === 1240 && a.latency === 21.3 && a.iface === 'en0', 'in parallel: download and upload in Mbps (from bits a second), responsiveness in RPM, idle latency (base_rtt) in ms, the interface', a)
  const s = m.parseNetworkQuality(`networkQuality starting…\n${fx('nq-sequential.json')}`)
  ok(s.down === 2.4 && s.up === 0.8 && s.rpm === 401 && s.latency === 34.9, 'with -s, responsiveness one each way: their mean; a line before its JSON passed over', s)
  const e = m.parseNetworkQuality(fx('nq-error.json'))
  ok(e.error?.code === -1009 && e.error.domain === 'NSURLErrorDomain', 'one that couldn\'t finish: its error', e)
  ok(m.parseNetworkQuality('') === null && m.parseNetworkQuality('Downlink: capacity 12 Mbps') === null && m.parseNetworkQuality('{"os_version":"x"}') === null, 'anything else: nothing read from it')
  ok([[6000, 'Excellent'], [5999, 'Good'], [1000, 'Good'], [999, 'Fair'], [301, 'Fair'], [300, 'Poor'], [12, 'Poor']].every(([r, w]) => m.rpmWord(r) === w) && m.rpmWord(null) === null, 'responsiveness in words, as draft-ietf-ippm-responsiveness has it: 300 RPM or less poor, from 1000 good, from 6000 excellent')
  ok(m.netLine(a) === 'Download 412.3 Mbps, upload 38.1 Mbps, responsiveness Good (1,240 RPM), idle latency 21.3 ms.', 'said in a line (for Chief of Staff, `bridge tool run net-speed`)', m.netLine(a))
})

const NQ = path.join(TEST, 'stand-ins', 'networkquality.cjs')
const nqLog = path.join(DIR, 'networkquality.log')
await part('Network Speed on a Mac (networkQuality stood in for)', env({ BRIDGE_NETWORKQUALITY: NQ, BRIDGE_TEST_NQ: path.join(FX, 'nq-parallel.json'), BRIDGE_TEST_NQ_MS: '1300', BRIDGE_TEST_NQ_LOG: nqLog }, async () => {
  fs.rmSync(nqLog, { force: true })
  m.forgetKept()
  ok(m.netVia() === 'apple', 'the Mac\'s own test where it\'s there')
  const c = ctx()
  await m.netSpeed(c)
  ok(c.out.down === 412.3 && c.out.rpm === 1240 && c.out.via === 'apple' && /^Download 412\.3 Mbps/.test(c.said), 'its numbers, and a line saying them', c.out)
  ok(c.seen.some((x) => x.phase === 'testing' && x.seconds >= 0) && c.fraction != null, 'how far it\'s got as it goes (by the time it usually takes): the dial moves', c.seen.slice(0, 3))
  ok(fs.readFileSync(nqLog, 'utf8').trim() === '-c', 'run once, as networkQuality -c (its JSON)', fs.readFileSync(nqLog, 'utf8'))
  const k = JSON.parse(fs.readFileSync(KEPT, 'utf8'))
  ok(k['net-speed']?.[0]?.down === 412.3 && k['net-speed'][0].at, 'kept on the computer, for Test Again and the phone')
  // Its error said, in its words.
  process.env.BRIDGE_TEST_NQ = path.join(FX, 'nq-error.json')
  const e = await fails(m.netSpeed(ctx()))
  ok(e?.said && /couldn't finish \(NSURLErrorDomain -1009\)/.test(e.message) && /online/.test(e.fix), 'one that couldn\'t finish: why, and what to do', e?.message)
  // Stopped midway: at once.
  process.env.BRIDGE_TEST_NQ_MS = '8000'
  const c2 = ctx()
  const t0 = Date.now()
  setTimeout(() => c2.ctl.abort(), 400)
  const s = await fails(m.netSpeed(c2))
  ok(s && /Stopped/.test(s.message) && Date.now() - t0 < 4000, 'Stop: it stops at once', { ms: Date.now() - t0, e: s?.message })
  ok(m.keptOf('net-speed').length === 1, 'only what finished is kept')
}))

await part('Network Speed elsewhere (Cloudflare\'s speed test stood in for)', async () => {
  const st = await startSpeedtest({ rate: 40e6 })
  try {
    await env({ BRIDGE_NETWORKQUALITY: 'none', BRIDGE_SPEEDTEST_URL: st.url }, async () => {
      ok(m.netVia() === 'cloudflare', 'Cloudflare\'s test where the Mac\'s isn\'t (or on Windows and Linux)')
      const c = ctx()
      await m.netSpeed(c, { budget: { down: 1500, up: 1200 } })
      const r = c.out
      ok(r.via === 'cloudflare' && r.down > 50 && r.down < 2000 && r.up > 5 && r.rpm > 0 && r.latency > 0, 'download, upload, responsiveness and idle latency measured', r)
      ok(st.hits.ping >= 8 && st.hits.down >= 2 && st.hits.up >= 2, 'its own endpoints only: __down?bytes=0 for latency, __down and __up for the speeds', st.hits)
      const live = c.seen.filter((x) => x.phase === 'download' && x.now > 0)
      ok(live.length >= 2 && c.seen.some((x) => x.phase === 'upload' && x.now > 0) && c.seen.some((x) => x.phase === 'latency'), 'live as it goes: latency, then the download\'s speed now, then the upload\'s (the dial)', live.slice(0, 3).map((x) => x.now))
      ok(m.keptOf('net-speed')[0].via === 'cloudflare' && m.keptOf('net-speed').length === 2, 'kept beside the earlier run')
      // Stopped midway.
      st.set({ rate: 2e6 })
      const c2 = ctx()
      setTimeout(() => c2.ctl.abort(), 700)
      const t0 = Date.now()
      const s = await fails(m.netSpeed(c2, { budget: { down: 6000, up: 6000 } }))
      ok(s && /Stopped/.test(s.message) && Date.now() - t0 < 4000, 'Stop: it stops at once', { ms: Date.now() - t0, e: s?.message })
      // Refused.
      st.set({ fail: true })
      const e = await fails(m.netSpeed(ctx(), { budget: { down: 800, up: 800 } }))
      ok(e?.said && /couldn't reach Cloudflare's speed test \(it answered 503\)/.test(e.message) && /online/.test(e.fix), 'refused: said, with what to do', e?.message)
    })()
  } finally { await st.stop() }
})

await part('will calls be smooth, and the relay', async () => {
  ok(m.parseNetworkQuality(fx('nq-parallel.json')).jitter === 1.5 && m.jitterOf([20, 20]) === null && m.jitterOf([10, 30, 10, 30]) === 20, 'jitter: how much the time to answer moves from one request to the next (the Mac\'s idle requests), the mean of the differences', m.parseNetworkQuality(fx('nq-parallel.json')))
  const c = (x) => m.callsOf({ down: 400, up: 40, latency: 20, jitter: 2, rpm: 1200, ...x })
  ok(c({}).level === 'smooth' && !c({}).why.length, 'plenty each way, quick and steady: smooth')
  ok(c({ up: 2.4 }).level === 'may' && c({ up: 2.4 }).why.join() === 'upload' && c({ up: 1.2 }).level === 'poor' && c({ down: 2 }).why.join() === 'download', 'under the 3 Mbps a video call sends: may stutter; under 1.5: will struggle', [c({ up: 2.4 }), c({ up: 1.2 })])
  ok(c({ latency: 140 }).level === 'may' && c({ latency: 300 }).level === 'poor' && c({ jitter: 45 }).level === 'may' && c({ jitter: 80 }).level === 'poor' && c({ rpm: 250 }).why.join() === 'busy' && c({ rpm: 250 }).level === 'may', 'over 100 ms to answer, or jitter over 30 ms: may stutter (250 ms and 60 ms: will struggle); poor responsiveness: stutters when the connection is busy')
  ok(c({ up: 1, latency: 140 }).why.join() === 'upload,latency' && m.callsOf({ latency: 20 }) === null, 'the worst reason first; nothing measured each way: nothing said')
  ok(m.callsLine(c({ up: 1 })) === 'Calls will struggle: the upload is under what a video call sends.' && m.callsLine(c({})) === 'Calls will be smooth.', 'said in a line')
  // The relay: a stand-in health check, timed.
  let hits = 0
  const relay = http.createServer((q, r) => { if (q.url === '/_relay/health') { hits++; setTimeout(() => r.end('{"ok":true}'), 15) } else { r.statusCode = 404; r.end() } })
  await new Promise((ok) => relay.listen(0, '127.0.0.1', ok))
  try {
    m.configure({ relay: () => `http://127.0.0.1:${relay.address().port}` })
    const t = await m.relayTime({ signal: new AbortController().signal })
    ok(t?.ms >= 10 && t.ms < 2000 && hits === 5, 'your relay: five requests to its health check, the middle one\'s time', { t, hits })
    m.configure({ relay: () => null })
    ok(await m.relayTime({}) === null, 'no relay set up: nothing timed')
    m.configure({ relay: () => 'http://127.0.0.1:9' })
    ok((await m.relayTime({}))?.error === true, 'a relay that doesn\'t answer: said')
    await env({ BRIDGE_NETWORKQUALITY: NQ, BRIDGE_TEST_NQ: path.join(FX, 'nq-parallel.json'), BRIDGE_TEST_NQ_MS: '200' }, async () => {
      m.configure({ relay: () => `http://127.0.0.1:${relay.address().port}` })
      const x = ctx()
      await m.netSpeed(x)
      ok(x.out.calls?.level === 'smooth' && x.out.jitter === 1.5 && x.out.relay?.ms > 0 && /Calls will be smooth\. Your relay answers in \d+ ms\./.test(x.said) && x.seen.some((d) => d.phase === 'relay'), 'Network Speed says whether calls will be smooth and how quickly the relay answers, and keeps it', x.said)
    })()
  } finally { m.configure({ relay: () => null }); relay.close() }
})

// ---------- Battery Health ----------
await part('a battery\'s report, read', async () => {
  const a = m.parseSystemProfiler(fx('sp-apple.json'))
  ok(a.max === 89 && a.cycles === 312 && a.condition === 'Good' && a.charge === 78 && a.charging && a.plugged && a.source === 'mac', 'a Mac\'s (Apple silicon): maximum capacity, cycles, condition in macOS\'s word, its charge and charging', a)
  const i = m.parseSystemProfiler(fx('sp-intel.json'))
  ok(i.max === null && i.cycles === 912 && i.condition === 'Service Recommended' && i.charge === 81 && !i.plugged, 'an Intel Mac\'s: its charge from mAh; no maximum capacity in it (ioreg has it)', i)
  ok(m.parseSystemProfiler(fx('sp-desktop.json')) === null && m.parseSystemProfiler('not json') === null, 'a Mac with no battery, or not its report: nothing')
  const io = m.parseIoreg(fx('ioreg-apple.txt'))
  ok(io.max === 90 && io.cycles === 418 && io.charge === 64 && io.charging && io.plugged, 'ioreg on Apple silicon: what it holds (nominal) over its design capacity, from BatteryData', io)
  const ii = m.parseIoreg(fx('ioreg-intel.txt'))
  ok(ii.max === 77 && ii.cycles === 912 && ii.charge === 81 && !ii.plugged, 'ioreg on an Intel Mac: mAh over design capacity', ii)
  const w = m.parsePowercfg(fx('powercfg.xml'))
  ok(w.max === 75 && w.cycles === 431 && w.charge === 50 && w.plugged && w.condition === 'Worn' && w.derived && w.source === 'windows', 'Windows\' battery report: full charge over design capacity, cycles, the charge now from its latest use; condition worked out (under 80%: worn)', w)
  ok(m.parsePowercfg('<BatteryReport><Batteries></Batteries></BatteryReport>') === null, 'Windows with no battery: nothing')
  const l0 = m.parseSysPower(fx('power_supply/BAT0/uevent'))
  ok(l0.max === 88 && l0.cycles === 203 && l0.charge === 50 && !l0.charging && l0.condition === 'Good' && l0.derived, 'Linux, in µWh: what it holds over its design, cycles, capacity now', l0)
  const l1 = m.parseSysPower(fx('power_supply/BAT1/uevent'))
  ok(l1.max === 70 && l1.charge === 50 && l1.charging && l1.condition === 'Good' && !l1.derived && l1.cycles === null, 'Linux, in µAh, with the kernel\'s own health; a cycle count of 0 read as not known', l1)
  ok(m.parseSysPower(fx('power_supply/AC/uevent')) === null && m.parseSysPower('') === null, 'Linux\'s mains, or nothing: not a battery')
})

const REPORT = path.join(TEST, 'stand-ins', 'battery-report.cjs')
await part('Battery Health run (its report stood in for)', async () => {
  m.forgetKept()
  await env({ BRIDGE_SYSTEM_PROFILER: REPORT, BRIDGE_IOREG: REPORT, BRIDGE_TOP: REPORT, BRIDGE_PS: REPORT, BRIDGE_TEST_SP: path.join(FX, 'sp-apple.json'), BRIDGE_TEST_IOREG: path.join(FX, 'ioreg-apple.txt') }, async () => {
    const c = ctx()
    await m.battery(c)
    ok(c.out.max === 89 && c.out.condition === 'Good' && /^Maximum capacity 89% of new, condition Good, 312 charge cycles, charged to 78% and charging\.( On a 60 W charger\.)?$/.test(c.said), 'a Mac\'s, in its own words, said in a line', c.said)
    ok(m.keptOf('battery')[0]?.max === 89, 'kept')
    process.env.BRIDGE_TEST_SP = path.join(FX, 'sp-intel.json')
    process.env.BRIDGE_TEST_IOREG = path.join(FX, 'ioreg-intel.txt')
    const c2 = ctx()
    await m.battery(c2)
    ok(c2.out.max === 77 && c2.out.condition === 'Service Recommended' && c2.out.cycles === 912, 'an Intel Mac\'s: its maximum capacity from the battery itself (ioreg), macOS\'s condition kept', c2.out)
    process.env.BRIDGE_TEST_SP = path.join(FX, 'sp-desktop.json')
    delete process.env.BRIDGE_TEST_IOREG
    const e = await fails(m.battery(ctx()))
    ok(e?.said && /didn't say how its battery is/.test(e.message), 'nothing said of a battery: said, not a blank screen', e?.message)
  })()
  if (!IS_MAC) {
    await env({ BRIDGE_SYSTEM_PROFILER: null, BRIDGE_POWERCFG: REPORT, BRIDGE_TEST_POWERCFG: path.join(FX, 'powercfg.xml') }, async () => {
      if (!IS_WIN && !process.env.BRIDGE_POWERCFG) return
      const c = ctx()
      await m.battery(c)
      ok(c.out.source === 'windows' && c.out.max === 75, 'Windows\' report, written by powercfg to a file of the run\'s own and read', c.out)
    })()
  } else skip('Battery Health from Windows\' report, run', 'a Mac reads its own (parsed above on every computer)')
  if (process.platform === 'linux') {
    await env({ BRIDGE_SYSTEM_PROFILER: null, BRIDGE_POWERCFG: null, BRIDGE_POWER_SUPPLY: path.join(FX, 'power_supply') }, async () => {
      const c = ctx()
      await m.battery(c)
      ok(c.out.source === 'linux' && c.out.max === 88, 'Linux\'s, from /sys/class/power_supply (its first battery)', c.out)
    })()
  } else skip('Battery Health from Linux\'s /sys, run', 'only on Linux (parsed above on every computer)')
  // On a Mac: the charger, the apps using the most power, the accessories.
  await env({ BRIDGE_SYSTEM_PROFILER: REPORT, BRIDGE_IOREG: REPORT, BRIDGE_TOP: REPORT, BRIDGE_PS: REPORT, BRIDGE_TEST_SP: path.join(FX, 'sp-apple.json'), BRIDGE_TEST_BT: path.join(FX, 'bt.json'), BRIDGE_TEST_HID: path.join(FX, 'hid.txt'), BRIDGE_TEST_TOP: path.join(FX, 'top.txt'), BRIDGE_TEST_PS: path.join(FX, 'ps.txt') }, async () => {
    if (!IS_MAC) { skip('the charger, power and accessories, read', 'a Mac\'s (parsed below on every computer)'); return }
    const c = ctx()
    await m.battery(c)
    const r = c.out
    ok(r.watts === 60 && r.charger === 'USB-C Power Adapter', 'the charger\'s watts and name', r)
    ok(r.apps.map((a) => `${a.name} ${a.power}`).join(', ') === 'Google Chrome 20, Slack 8.5, zoom.us 2.2', 'the apps using the most power now: from top\'s second sample, each app\'s helpers added up, never the system\'s own or a command', r.apps)
    ok(r.accessories.map((a) => a.name).join() === 'Test AirPods Pro,Magic Keyboard,Magic Trackpad' && r.accessories[0].left === 85 && r.accessories[0].right === 80 && r.accessories[0].case === 62 && r.accessories[2].main === 12, 'the accessories\' batteries: each earbud and the case, the keyboard once, the trackpad from the registry; one with no battery, or not connected, left out', r.accessories)
    ok(/On a 60 W charger\. Using the most power now: Google Chrome, Slack, zoom\.us\. Accessories: Test AirPods Pro left 85%, right 80%, case 62%; Magic Keyboard 74%; Magic Trackpad 12%\./.test(c.said), 'said in a line', c.said)
  })()
  ok(m.parseIoreg('"AppleSmartBattery" "CycleCount" = 3 "DesignCapacity"=5000 "NominalChargeCapacity"=4800 "AdapterDetails" = {"Watts"=96,"Name"="96W USB-C Power Adapter","Current"=4700}').watts === 96 && m.parseIoreg(fx('ioreg-apple.txt')).watts === null, 'the charger\'s watts from the battery\'s registry too, when the report hasn\'t them')
  ok(m.appOf('/Applications/Slack.app/Contents/Frameworks/Slack Helper.app/Contents/MacOS/Slack Helper') === 'Slack' && m.appOf('/System/Applications/Notes.app/Contents/MacOS/Notes') === null && m.appOf('/opt/homebrew/bin/claude') === null, 'an app by its program\'s path; the system\'s own and commands aren\'t apps')
  ok(!m.parseBluetooth('not json').length && !m.parseHidBatteries('').length && !m.parseTopPower('nothing').length, 'nothing read from what isn\'t theirs')
  // Draining while plugged in, a slow charger, the battery's temperature.
  const dr = m.parseIoreg(fx('ioreg-draining.txt'))
  ok(dr.draining && dr.plugged && dr.temperature === 31.5 && dr.watts === 20 && !m.parseIoreg(fx('ioreg-apple.txt')).draining && m.parseIoreg(fx('ioreg-apple.txt')).temperature === null, 'the registry: its temperature in °C (hundredths of a degree; VirtualTemperature isn\'t it), and draining while plugged in from the current into it, printed as 64 bits unsigned (-1,500 mA)', dr)
  ok(!m.parseIoreg('"AppleSmartBattery" "CycleCount" = 3 "ExternalConnected" = No "InstantAmperage" = 18446744073709550116').draining && !m.parseIoreg('"AppleSmartBattery" "CycleCount" = 3 "ExternalConnected" = Yes "InstantAmperage" = 18446744073709551566').draining && m.parseIoreg('"AppleSmartBattery" "CycleCount" = 3 "ExternalConnected" = Yes "Amperage" = -800').draining && m.parseIoreg('"AppleSmartBattery" "CycleCount" = 3 "Temperature" = 12').temperature === null, 'not draining on battery alone, nor at -50 mA (a charger keeping up); a signed current read too; a temperature out of reason left out')
  const adv = (x) => m.batteryAdvice({ plugged: true, charging: false, full: false, charge: 55, watts: 20, ...x })?.kind ?? null
  ok(adv({ draining: true }) === 'draining' && adv({}) === 'slow-charger' && adv({ watts: 30 }) === null && adv({ charge: 80 }) === null && adv({ charging: true }) === null && adv({ full: true }) === null && adv({ watts: null }) === null && adv({ plugged: false, draining: true }) === null, 'what to do about the charger: draining while plugged in; a charger under 30 W it isn\'t charging on, under 80% (not one macOS holds at 80%); nothing on battery, or charging', [adv({ draining: true }), adv({})])
  await env({ BRIDGE_SYSTEM_PROFILER: REPORT, BRIDGE_IOREG: REPORT, BRIDGE_TOP: REPORT, BRIDGE_PS: REPORT, BRIDGE_TEST_SP: path.join(FX, 'sp-slow.json'), BRIDGE_TEST_IOREG: path.join(FX, 'ioreg-draining.txt') }, async () => {
    const c = ctx()
    await m.battery(c)
    ok(c.out.draining && c.out.temperature === 31.5 && c.out.advice?.kind === 'draining' && c.out.advice.watts === 20 && /On a 20 W charger\. It's draining while plugged in: its 20 W charger gives less than this computer uses\. A charger with more watts keeps up\. The battery is at 31\.5 °C\./.test(c.said), 'draining while plugged in, read from the battery itself with its report: said with what to do, and its temperature', c.said)
    process.env.BRIDGE_TEST_IOREG = path.join(FX, 'ioreg-apple.txt')
    const c2 = ctx()
    await m.battery(c2)
    ok(!c2.out.draining && c2.out.advice?.kind === 'slow-charger' && /It isn't charging on its 20 W charger\. A charger with more watts keeps up\./.test(c2.said), 'a 20 W charger it isn\'t charging on: said with what to do', c2.said)
    process.env.BRIDGE_TEST_SP = path.join(FX, 'sp-apple.json')
    const c3 = ctx()
    await m.battery(c3)
    ok(c3.out.advice === null && !/draining|isn't charging/.test(c3.said), 'charging on its 60 W charger: nothing to do', c3.said)
  })()
  // Each accessory once, by its Bluetooth address.
  const merged = m.mergeAccessories(m.parseBluetooth(fx('bt-renamed.json')), m.parseHidBatteries(fx('hid-renamed.txt')))
  ok(merged.map((a) => `${a.name} ${a.main}`).join() === 'Desk Keyboard 74,Test Beats Solo 55,Magic Trackpad 40' && merged.every((a) => !('address' in a)), 'accessories: a keyboard renamed in Bluetooth (the registry calls it Magic Keyboard) once, by its address; one level said as Combined; the address goes no further', merged)
  ok(m.mergeAccessories(m.parseBluetooth(fx('bt.json')), m.parseHidBatteries(fx('hid.txt'))).map((a) => a.name).join() === 'Test AirPods Pro,Magic Keyboard,Magic Trackpad', 'with no address in either: by name, as before')
  const told = (s) => async () => s
  ok(await env({ BRIDGE_TOOLS_BATTERY: '1' }, () => m.hasBattery(told('')))() === true && await env({ BRIDGE_TOOLS_BATTERY: '0' }, () => m.hasBattery(told('InternalBattery')))() === false, 'a test says whether there\'s a battery')
  if (IS_MAC) {
    ok(await env({ BRIDGE_TOOLS_BATTERY: null }, () => m.hasBattery(told('Now drawing from \'AC Power\'\n -InternalBattery-0 (id=1)\t80%; AC attached')))() === true && await env({ BRIDGE_TOOLS_BATTERY: null }, () => m.hasBattery(told('Now drawing from \'AC Power\'')))() === false, 'a Mac: by pmset (a Mac mini, a Mac Studio: none, so Battery Health isn\'t offered)')
  } else if (process.platform === 'linux') {
    const none = path.join(DIR, 'no-power')
    fs.mkdirSync(path.join(none, 'AC'), { recursive: true })
    fs.writeFileSync(path.join(none, 'AC', 'type'), 'Mains\n')
    ok(await env({ BRIDGE_TOOLS_BATTERY: null, BRIDGE_POWER_SUPPLY: path.join(FX, 'power_supply') }, () => m.hasBattery(told('')))() === true && await env({ BRIDGE_TOOLS_BATTERY: null, BRIDGE_POWER_SUPPLY: none }, () => m.hasBattery(told('')))() === false, 'Linux: by /sys/class/power_supply (mains alone: none)')
  } else {
    ok(await env({ BRIDGE_TOOLS_BATTERY: null }, () => m.hasBattery(told('1\r\n')))() === true && await env({ BRIDGE_TOOLS_BATTERY: null }, () => m.hasBattery(told('0\r\n')))() === false, 'Windows: by Win32_Battery\'s count')
  }
})

// ---------- Disk Speed ----------
await part('dd\'s words', async () => {
  const mac = m.parseDd('  4194304 bytes (4194 kB, 4096 KiB) transferred 1.002s, 4186 kB/s\n4+0 records in\n4+0 records out\n4194304 bytes transferred in 0.002043 secs (2053014193 bytes/sec)\n')
  ok(mac.bytes === 4194304 && Math.round(mac.rate / 1e6) === 2053, 'a Mac\'s (BSD) last line: bytes over seconds; its once-a-second line passed over', mac)
  const gnu = m.parseDd('1073741824 bytes (1.1 GB, 1.0 GiB) copied, 1 s, 1.1 GB/s\r1+0 records in\n1+0 records out\n1073741824 bytes (1.1 GB, 1.0 GiB) copied, 0.512 s, 2.1 GB/s\n')
  ok(gnu.bytes === 1073741824 && gnu.secs === 0.512, 'Linux\'s (GNU): its last line', gnu)
  ok(m.parseDd('dd: unknown operand oflag') === null, 'an error: nothing read')
  const T = 1e12
  ok(m.diskVerdict({ write: 2500, read: 3000 }) === 'fast-internal' && m.diskVerdict({ write: 500, read: 550 }) === 'healthy-internal' && m.diskVerdict({ write: 200, read: 2000 }) === 'slow-internal' && m.diskVerdict({ write: 900, read: 950, drive: 'external' }) === 'fast-external' && m.diskVerdict({ write: 120, read: 140, drive: 'external' }) === 'healthy-external' && m.diskVerdict({ write: 30, read: 40, drive: 'external' }) === 'slow-external', 'how fast for its kind of drive: the computer\'s own SSD, or an external one')
  ok(m.diskVerdict({ write: 400, read: 9000, cached: true }) === 'healthy-internal' && m.diskVerdict({ write: null, read: 3 }) === null, 'a read that may be from memory: the write alone says; nothing measured, nothing said')
  ok(m.driveClassOf('/Volumes/T7/x', { dir: '/Volumes/T7', boot: false }) === 'external' && m.driveClassOf('/opt/data', { dir: '/', boot: true }) === 'internal' && (IS_MAC ? m.driveClassOf('/Volumes/T7') === 'external' && m.driveClassOf('/tmp') === 'internal' : true), 'the computer\'s own drive (its startup disk) or another, by the drives known, else by where it is')
  ok(!m.nearlyFull({ total: T, free: 60e9 }, 1e9) && m.nearlyFull({ total: T, free: 40e9 }, 1e9) && !m.nearlyFull({ total: 32e9, free: 3e9 }, 0.5e9) && m.nearlyFull({ total: 32e9, free: 2.2e9 }, 0.5e9), 'nearly full: under 5% of the disk, or under 2 GB, left after the test file')
})

const leftovers = (d) => fs.readdirSync(d).filter((f) => f.startsWith('.bridge-disk-speed-'))
await part('Disk Speed, a tiny one', env({ BRIDGE_TOOLS_DISKSPEED_BYTES: String(4 * 1024 * 1024), BRIDGE_TOOLS_STATFS: null }, async () => {
  m.forgetKept()
  const dir = path.join(DIR, 'disk')
  fs.mkdirSync(dir, { recursive: true })
  const c = ctx({ folder: dir, size: '1024' })
  await m.diskSpeed(c)
  const r = c.out
  ok(r.write > 0 && r.read > 0 && r.size === 4 * 1024 * 1024 && r.folder.endsWith('disk') && typeof r.cached === 'boolean', 'a write and a read of its test file, in MB/s, with the file\'s size and folder', r)
  ok(IS_WIN ? r.cached : !r.cached, IS_WIN ? 'on Windows, read by Node: said it may be from memory' : 'dd with the cache bypassed (direct): the read is the disk\'s', r.cached)
  ok(!leftovers(dir).length && fs.readdirSync(dir).length === 0, 'its test file deleted after', fs.readdirSync(dir))
  ok(/^Write [\d,.]+ MB\/s, read [\d,.]+ MB\/s, with a 4\.19 MB test file in .*disk \(deleted after\)\./.test(c.said) && m.keptOf('disk-speed')[0]?.write === r.write, 'said in a line, and kept', c.said)
  ok(r.drive === 'internal' && r.verdict === m.diskVerdict({ write: r.write, read: r.read, cached: r.cached }) && / (Fast|Healthy|Slower than|Usual|Slow) /.test(c.said), 'how fast that is for the computer\'s own disk, kept and said', { drive: r.drive, verdict: r.verdict })
  // Nearly full: refused, nothing written.
  process.env.BRIDGE_TOOLS_STATFS = JSON.stringify({ total: 100e9, free: 1.5e9 })
  const full = await fails(m.diskSpeed(ctx({ folder: dir })))
  ok(full?.said && /is nearly full \(1\.5 GB free of 100 GB\), so Disk Speed doesn't write its test file on it\./.test(full.message) && /another disk/.test(full.fix) && !fs.readdirSync(dir).length, 'a disk that\'s nearly full: refused, said why, nothing written', full?.message)
  delete process.env.BRIDGE_TOOLS_STATFS
  const none = await fails(m.diskSpeed(ctx({ folder: path.join(DIR, 'not-there') })))
  ok(none?.said && /There's no folder at/.test(none.message), 'a folder that isn\'t there: said', none?.message)
  m.configure({ keptOut: () => [path.join(DIR, 'keys')] })
  fs.mkdirSync(path.join(DIR, 'keys'), { recursive: true })
  const keys = await fails(m.diskSpeed(ctx({ folder: path.join(DIR, 'keys') })))
  ok(keys?.said && /keeps out of that folder/.test(keys.message), 'a folder that holds keys: refused', keys?.message)
  m.configure({ keptOut: () => [] })
}))

await part('Disk Speed, stopped midway', async () => {
  // A dd that takes its time (it makes its file, says how far it's got, then waits).
  const slow = path.join(DIR, 'slow-dd.cjs')
  fs.writeFileSync(slow, "const fs=require('fs');const of=process.argv.find((a)=>a.startsWith('of='));if(of)fs.writeFileSync(of.slice(3),'x'.repeat(1000));process.stderr.write('  1048576 bytes (1 MB, 1 MiB) transferred 1.001s, 1 MB/s\\r');setTimeout(()=>{},30000)\n")
  const dir = path.join(DIR, 'disk-stop')
  fs.mkdirSync(dir, { recursive: true })
  await env({ BRIDGE_DD: slow, BRIDGE_TOOLS_DISKSPEED_BYTES: String(4 * 1024 * 1024) }, async () => {
    if (IS_WIN) { skip('Disk Speed stopped while dd runs', 'Windows tests with Node, not dd'); return }
    const c = ctx({ folder: dir })
    setTimeout(() => c.ctl.abort(), 600)
    const t0 = Date.now()
    const e = await fails(m.diskSpeed(c))
    ok(e && /Stopped/.test(e.message) && Date.now() - t0 < 4000, 'Stop: it stops at once', { e: e?.message, ms: Date.now() - t0 })
    ok(!fs.readdirSync(dir).length, 'and its test file is gone', fs.readdirSync(dir))
    ok(c.seen.some((x) => x.phase === 'write' && x.now > 0) && c.fraction > 0, 'how far it had got, as it went', c.seen)
  })()
})

// ---------- What's Using Space ----------
const S = path.join(DIR, 'space')
const W = (rel, bytes) => { const f = path.join(S, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.alloc(bytes, 7)) }
W('Projects/app/node_modules/lib/index.js', 3_000_000)
W('Projects/app/src/main.ts', 40_000)
W('Projects/app/README.md', 20_000)
W('Pictures/Trip/beach.jpg', 1_500_000)
W('Music/song.mp3', 900_000)
W('Movies/clip.mov', 2_500_000)
W('Big.app/Contents/MacOS/Big', 700_000)
W('backup.zip', 600_000)
W('notes.weird', 50_000)
W('Documents/Taxes.pdf', 800_000)
W('Desktop/Shot.png', 400_000)
W('Library/Caches/cache.bin', 1_000_000)
W('Library/Containers/com.example.app/data.bin', 1_000_000)
W('Pictures/Photos Library.photoslibrary/database/photos.db', 600_000)
W('CloudDrive/file.txt', 500_000)
W('.ssh/id_test', 3_000)
fs.linkSync(path.join(S, 'Pictures/Trip/beach.jpg'), path.join(S, 'Pictures/Trip/beach copy.jpg'))
try { fs.symlinkSync(path.join(S, 'Projects'), path.join(S, 'Projects link'), 'dir') } catch { /* Windows without the right: no link */ }
// macOS's guards, as explorer.js says them (Desktop and Documents, not asked about yet), a cloud
// drive, a folder of keys.
let asked = new Set()
m.configure({
  guardOf: (p) => { for (const g of ['Desktop', 'Documents']) { const d = path.join(S, g); if (p === d || p.startsWith(d + path.sep)) return g } return null },
  mayLook: (p) => [...asked].some((d) => p === d || p.startsWith(d + path.sep)),
  noteAsked: (p) => asked.add(p),
  cloudOf: (p) => { const d = path.join(S, 'CloudDrive'); return p === d || p.startsWith(d + path.sep) ? d : null },
  keptOut: () => [path.join(S, '.ssh')],
  notFromAfar: (p, { here }) => { if (!here && /Documents|Desktop/.test(p) && !asked.has(p)) throw new Error('macOS hasn\'t let Bridge AI into Documents on this computer yet. Open it once in Bridge AI on the computer itself, and choose Allow.') },
})
const room = (n) => n // (what each takes on the disk is its blocks: near enough its size, rounded up)
const near = (got, want) => got >= want && got < want * 1.2 + 64 * 1024

await part('a folder measured', async () => {
  const prog = []
  const r = await m.measure(S, { skip: m.skipFor(S, { lib: path.join(S, 'Library'), mac: true }), onProgress: (x) => prog.push(x) })
  const k = r.kinds
  ok(near(k.developer, room(3_040_000)) && near(k.pictures, room(1_500_000)) && near(k.media, room(3_400_000)) && near(k.apps, room(700_000)) && near(k.archives, room(600_000)) && near(k.documents, room(20_000)) && near(k.other, room(50_000)), 'by kind: node_modules and code as Developer, a picture with two names once, music and films, an app\'s insides as Apps, archives, documents, the rest', k)
  const names = (r.tree.kids || []).map((x) => x.name)
  ok(names[0] === 'Projects' && names.includes('Movies') && names.includes('Pictures') && !names.includes('Projects link') && (r.tree.kids || []).every((x, i, l) => !i || l[i - 1].size >= x.size), 'its biggest folders first, a link to a folder not followed (nothing counted twice)', names)
  const skipped = Object.fromEntries(r.skipped.map((x) => [x.path, x.reason]))
  ok(skipped.Documents === 'asks' && skipped.Desktop === 'asks' && skipped.Library === 'library' && skipped.CloudDrive === 'cloud' && skipped['.ssh'] === 'keys', 'left alone and named: what macOS asks about first, Library, a cloud drive, a folder of keys', skipped)
  const line = m.skippedLine(r.skipped)
  ok(/(Desktop and Documents|Documents and Desktop) \(macOS asks first\)/.test(line) && /Library \(apps' own files\)/.test(line) && /, and [^,]+ \([^)]+\)$/.test(line), 'said in words: each kind\'s folders, why, and the last after "and"', line)
  ok(prog.length >= 1 && prog.at(-1).frac === 1 && prog.at(-1).files === r.files, 'how far it\'s got, as it goes, to the end', prog.at(-1))
  // Picked, each is measured.
  const lib = await m.measure(path.join(S, 'Library'), { skip: m.skipFor(path.join(S, 'Library'), { lib: path.join(S, 'Library'), mac: true }) })
  ok(near(lib.size, 1_000_000) && lib.skipped.some((x) => x.path === 'Containers' && x.reason === 'private'), 'Library picked: measured, but apps\' private data in it left alone (macOS asks about that too)', lib.skipped)
  const docs = await m.measure(path.join(S, 'Documents'), { skip: m.skipFor(path.join(S, 'Documents'), { lib: path.join(S, 'Library'), mac: true }) })
  ok(near(docs.size, 800_000) && !docs.skipped.length, 'Documents picked: measured, all of it', docs)
  const pics = await m.measure(path.join(S, 'Pictures'), { skip: m.skipFor(path.join(S, 'Pictures'), { lib: path.join(S, 'Library'), mac: true }) })
  ok(pics.skipped.some((x) => x.reason === 'photos') && near(pics.size, 1_500_000), 'the Photos library left alone, unless it\'s the one picked', pics.skipped)
})

await part('What\'s Using Space, run', env({ BRIDGE_TOOLS_STATFS: JSON.stringify({ total: 20e6, free: 12e6 }) }, async () => {
  m.forgetKept()
  asked = new Set()
  const c = ctx({ folder: S })
  await m.space(c)
  const r = c.out
  const kinds = Object.values(r.kinds).reduce((a, b) => a + b, 0)
  ok(r.disk.total === 20e6 && r.disk.used === 8e6 && kinds <= r.disk.used && r.rest === r.disk.used - kinds && r.size > r.disk.used, 'the bar: never more than the disk\'s used (here what it holds is more than the made-up disk\'s, so it\'s scaled to fit), the rest of what\'s used, what\'s free', { kinds, rest: r.rest, size: r.size })
  ok(r.tree.kids[0].name === 'Projects' && r.tree.kids[0].kids?.[0]?.name === 'app' && r.tree.kids[0].kids[0].kids?.length >= 2, 'its folders three deep, to open one inside another', r.tree.kids[0])
  ok(/holds [\d.]+ MB in \d+ files/.test(c.said) && /Not measured: .*macOS asks first/.test(c.said) && m.keptOf('space')[0]?.at === r.at, 'said in a line, with what wasn\'t measured, and kept', c.said)
  ok(c.seen.some((x) => x.phase === 'measuring'), 'how far it\'s got, as it goes')
  // (Each kind scaled and rounded on its own came to a byte or so over, with Linux's sizes for the
  // same files: a few more made-up disks, each a byte apart.)
  const over = []
  for (let used = 7_000_001; used <= 7_000_009; used++) {
    const one = ctx({ folder: S })
    await env({ BRIDGE_TOOLS_STATFS: JSON.stringify({ total: 20e6, free: 20e6 - used }) }, () => m.space(one))()
    const k = Object.values(one.out.kinds).reduce((a, b) => a + b, 0)
    if (!(k <= used && one.out.rest === used - k)) over.push({ used, kinds: k, rest: one.out.rest })
  }
  ok(!over.length, 'and scaled to any disk: what it holds by kind and the rest add up to what\'s used, never more', over)
  // Documents picked at the computer: macOS asks there, and it's measured.
  const d = ctx({ folder: path.join(S, 'Documents') })
  await m.space(d)
  ok(asked.has(path.join(S, 'Documents')) && d.out.size > 0, 'a folder macOS asks about, picked at the computer: measured (macOS asks then, with someone there to answer)')
  asked = new Set()
  // From a phone: refused, said why.
  const e = await fails(m.space(ctx({ folder: path.join(S, 'Documents') }, { here: false })))
  ok(e?.said && /macOS hasn't let Bridge AI into Documents/.test(e.message), 'from a phone, a folder macOS would ask about first: refused, nobody being at the computer to answer', e?.message)
  // Stopped midway.
  const s = ctx({ folder: S })
  s.ctl.abort()
  const st = await fails(m.space(s))
  ok(st && /Stopped/.test(st.message) && m.keptOf('space')[0]?.at === d.out.at, 'Stop: it stops, and what was kept stays', st?.message)
  const none = await fails(m.space(ctx({ folder: path.join(S, 'nowhere') })))
  ok(none?.said && /There's no folder at/.test(none.message), 'a folder that isn\'t there: said', none?.message)
  const info = await m.info('space', { folder: S })
  ok(info.folder.endsWith('space') && info.disk.total === 20e6 && !info.error, 'before it runs: the disk of the folder typed', info)
  // A folder macOS asks about, typed: not looked at before it runs; from a phone, refused.
  const asks = await m.info('space', { folder: path.join(S, 'Desktop') })
  const far2 = await m.info('space', { folder: path.join(S, 'Documents'), here: false })
  ok(asks.asks === true && asks.disk === null && !asks.error && /macOS hasn't let Bridge AI into Documents/.test(far2.error || ''), 'a folder macOS asks about, typed: nothing in it looked at before it runs (macOS will ask then); from a phone, refused', { asks, far2 })
  const bad = await m.info('disk-speed', { folder: path.join(S, 'nowhere') })
  ok(/There's no folder at/.test(bad.error), 'a folder typed that isn\'t there: said beside it', bad)
}))

process.exit(done().fail ? 1 : 0)

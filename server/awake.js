// Keeping this computer from going to sleep by itself while Bridge AI needs it awake: while a paired
// phone can reach it (relay.js), and while a long tool job runs (tools/index.js). The screen still
// turns off and locks. Each way waits for this server and ends with it, so a crash never leaves the
// computer kept awake. In Docker the host decides (none here).
//   macOS: caffeinate, -i (no idle sleep, on battery too) and -s (no sleep at all while on power),
//     until this server's process ends (-w).
//   Windows: the system-required flag, which holds while the thread that set it runs: a hidden
//     PowerShell that waits for this server to end. Encoded, so nothing in it needs quoting.
//   Linux: systemd's inhibitor, around a wait for this server to end.
// Each found on the server's PATH, so a test can stand one in (its own caffeinate).
import { spawn } from 'node:child_process'

const IS_MAC = process.platform === 'darwin'
const IS_WIN = process.platform === 'win32'
export const CAN_AWAKE = !process.env.BRIDGE_DOCKER

const winAwake = (pid) => Buffer.from([
  '$k = Add-Type -Name Power -Namespace BridgeAI -PassThru -MemberDefinition \'[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);\'',
  '[void]$k::SetThreadExecutionState(2147483649)', // ES_CONTINUOUS | ES_SYSTEM_REQUIRED
  `while (Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { Start-Sleep -Seconds 30 }`,
].join('\n'), 'utf16le').toString('base64')

// The process that keeps it awake until it's killed or this server ends; why: said to Linux's
// inhibitor (who asks sees it). null in Docker.
export function awakeProcess(why) {
  if (!CAN_AWAKE) return null
  const pid = String(process.pid)
  return IS_MAC ? spawn('caffeinate', ['-i', '-s', '-w', pid], { stdio: 'ignore' })
    : IS_WIN ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', winAwake(pid)], { stdio: 'ignore', windowsHide: true })
      : spawn('systemd-inhibit', ['--what=idle:sleep', '--who=Bridge AI', `--why=${why}`, 'tail', `--pid=${pid}`, '-f', '/dev/null'], { stdio: 'ignore' })
}

// Held while asked for, by name, let go once nobody asks: { hold(who), letGo(who), now() }. A way
// that's gone at once (no such program here, PowerShell not allowed the flag) isn't tried again
// for a minute.
export function keeper(why) {
  let proc = null
  let broken = 0
  const who = new Set()
  const stop = () => { const p = proc; proc = null; try { p?.kill() } catch { /* gone */ } }
  process.on('exit', stop)
  const go = () => {
    if (!who.size) return stop()
    if (proc || Date.now() - broken < 60_000) return
    let p
    try { p = awakeProcess(why) } catch { p = null }
    if (!p) return
    const at = Date.now()
    proc = p
    const gone = () => { if (proc !== p) return; proc = null; if (Date.now() - at < 5000) broken = Date.now() }
    p.on('error', gone)
    p.on('exit', gone)
  }
  return {
    hold(name) { who.add(name); go() },
    letGo(name) { who.delete(name); go() },
    now: () => !!proc,
    pid: () => proc?.pid || null,
  }
}

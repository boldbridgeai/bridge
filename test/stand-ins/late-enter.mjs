// A computer that's busy for a moment just as Bridge AI presses Enter on a message, for a test's server
// (node --import this): BRIDGE_TEST_LATE_ENTER names a file; while it's there, the next Enter on its own to
// a terminal is 400 ms late, with nothing else done meanwhile, and the file gets ".now" at its end as that
// begins, for a stand-in agent to ask something then: after Bridge AI last looked at its screen, before its
// Enter. Once each time the file is made. While there's one with ".read" at its end instead, every look at a
// terminal's screen comes 400 ms late, with what it shows by then.
import fs from 'node:fs'
import net from 'node:net'

const FILE = process.env.BRIDGE_TEST_LATE_ENTER
if (FILE && /[\\/]server[\\/]index\.js$/.test(process.argv[1] || '')) {
  const write = net.Socket.prototype.write
  net.Socket.prototype.write = function (chunk, ...rest) {
    if (typeof chunk === 'string' && chunk.includes('"data":"\\r"') && fs.existsSync(FILE)) {
      fs.renameSync(FILE, `${FILE}.now`)
      for (const until = Date.now() + 400; Date.now() < until;) { /* busy */ }
    }
    return write.call(this, chunk, ...rest)
  }
  // (Looked at once what came before is drawn: runtime/builtin.js read.)
  const { default: xterm } = await import('@xterm/headless'), draw = xterm.Terminal.prototype.write
  xterm.Terminal.prototype.write = function (data, then) { return draw.call(this, data, data === '' && then && fs.existsSync(`${FILE}.read`) ? () => setTimeout(then, 400) : then) }
}

// ccusage, for a kit that names it with BRIDGE_CCUSAGE (server/ccusage.js): what it does is read from
// the file BRIDGE_TEST_CCUSAGE names each time it runs. "no start": as a shell says when it can't find
// the program (exit 127); "stop": it stops, naming folders; anything else: the real one, as it is.
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const how = (() => { try { return fs.readFileSync(process.env.BRIDGE_TEST_CCUSAGE, 'utf8').trim() } catch { return '' } })()
if (how === 'no start') { console.error('env: node: No such file or directory'); process.exit(127) }
if (how === 'stop') { console.error('Command failed: /Users/jane/work/node_modules/.bin/ccusage'); process.exit(1) }
const real = fileURLToPath(new URL('../../node_modules/ccusage/src/cli.js', import.meta.url))
spawn(process.execPath, [real, ...process.argv.slice(2)], { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 1))

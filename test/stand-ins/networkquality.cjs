// A stand-in for macOS's networkQuality (/usr/bin/networkQuality), so no test ever runs the real
// network test: with -c it prints the JSON in BRIDGE_TEST_NQ (a fixture's path) after
// BRIDGE_TEST_NQ_MS ms (600 unless said), and exits with BRIDGE_TEST_NQ_EXIT (0 unless said). Each
// time it's run, its arguments go in BRIDGE_TEST_NQ_LOG, a line each. Stopped (SIGTERM), it stops at
// once, as the real one does.
const fs = require('node:fs')
const file = process.env.BRIDGE_TEST_NQ
if (process.env.BRIDGE_TEST_NQ_LOG) fs.appendFileSync(process.env.BRIDGE_TEST_NQ_LOG, `${process.argv.slice(2).join(' ')}\n`)
if (!process.argv.includes('-c')) { process.stderr.write('usage: networkQuality -c\n'); process.exit(64) }
setTimeout(() => {
  process.stdout.write(file ? fs.readFileSync(file, 'utf8') : '{}')
  process.exit(Number(process.env.BRIDGE_TEST_NQ_EXIT) || 0)
}, Number(process.env.BRIDGE_TEST_NQ_MS) || 600)

// A stand-in for moving to the Trash (BRIDGE_TRASH: macOS's trash, the Recycle Bin, gio), so no test
// reaches anyone's Trash: the path given goes into BRIDGE_TEST_TRASH_DIR (a folder in the test's own
// home), under the next free name, and is written in BRIDGE_TEST_TRASH_LOG. A path matching
// BRIDGE_TEST_TRASH_REFUSE is refused as macOS refuses one it won't let go. Without a folder of the
// test's own it moves nothing.
const fs = require('node:fs')
const path = require('node:path')
const from = process.argv[2]
const dir = process.env.BRIDGE_TEST_TRASH_DIR
if (!dir || !from) { process.stderr.write('trash: no test Trash given\n'); process.exit(2) }
if (process.env.BRIDGE_TEST_TRASH_REFUSE && new RegExp(process.env.BRIDGE_TEST_TRASH_REFUSE).test(from)) { process.stderr.write(`trash: ${from}: Operation not permitted\n`); process.exit(1) }
fs.mkdirSync(dir, { recursive: true })
let to = path.join(dir, path.basename(from))
for (let n = 2; fs.existsSync(to); n++) to = path.join(dir, `${path.basename(from)} ${n}`)
fs.renameSync(from, to)
if (process.env.BRIDGE_TEST_TRASH_LOG) fs.appendFileSync(process.env.BRIDGE_TEST_TRASH_LOG, `${from}\n`)

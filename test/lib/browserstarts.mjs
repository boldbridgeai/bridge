// Whether a browser starts on this computer (test/run.mjs asks before the tests and when one of them
// couldn't start its own): exit code 0, or 1 with why in a line.
//   node test/lib/browserstarts.mjs webkit
import * as pw from 'playwright-core'

try {
  const b = await pw[process.argv[2]].launch({ timeout: 60000 })
  await (await b.newPage()).goto('about:blank')
  await b.close()
  process.exit(0)
} catch (e) {
  console.log(String(e.message).split('\n').filter((l) => /\w/.test(l))[0]?.trim() || 'it gave no reason')
  process.exit(1)
}

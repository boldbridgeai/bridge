// A stand-in for what Battery Health reads, so a test reads a fixture and never a computer's own
// battery: system_profiler SPPowerDataType -json (prints BRIDGE_TEST_SP), ioreg -rn
// AppleSmartBattery (prints BRIDGE_TEST_IOREG) and powercfg /batteryreport /xml /output <file>
// (copies BRIDGE_TEST_POWERCFG there). One with no fixture says nothing, as a computer with no
// battery does.
const fs = require('node:fs')
const args = process.argv.slice(2)
const print = (f) => { if (f) process.stdout.write(fs.readFileSync(f, 'utf8')) }
if (args.includes('SPPowerDataType')) print(process.env.BRIDGE_TEST_SP)
else if (args.includes('AppleSmartBattery')) print(process.env.BRIDGE_TEST_IOREG)
else if (args.some((a) => /batteryreport/i.test(a))) {
  const out = args[args.findIndex((a) => /^\/output$/i.test(a)) + 1]
  if (process.env.BRIDGE_TEST_POWERCFG && out) fs.copyFileSync(process.env.BRIDGE_TEST_POWERCFG, out)
  else { process.stderr.write('Unable to perform operation. No batteries.\n'); process.exit(1) }
} else { process.stderr.write('usage\n'); process.exit(64) }

// A stand-in for what Battery Health reads, so a test reads a fixture and never a computer's own
// battery: system_profiler SPPowerDataType -json (prints BRIDGE_TEST_SP), ioreg -rn
// AppleSmartBattery (prints BRIDGE_TEST_IOREG) and powercfg /batteryreport /xml /output <file>
// (copies BRIDGE_TEST_POWERCFG there); with it, on a Mac, system_profiler SPBluetoothDataType -json
// (BRIDGE_TEST_BT), ioreg -r -k BatteryPercent -l (BRIDGE_TEST_HID), top's power (BRIDGE_TEST_TOP)
// and ps's paths for its processes (BRIDGE_TEST_PS), and for every process (ps -axo comm=:
// BRIDGE_TEST_PS_ALL, What's Using Space's apps running now). One with no fixture says nothing, as a computer
// with no battery (or no accessories) does.
const fs = require('node:fs')
const args = process.argv.slice(2)
const print = (f) => { if (f) process.stdout.write(fs.readFileSync(f, 'utf8')) }
if (args.includes('SPPowerDataType')) print(process.env.BRIDGE_TEST_SP)
else if (args.includes('AppleSmartBattery')) print(process.env.BRIDGE_TEST_IOREG)
else if (args.includes('SPBluetoothDataType')) print(process.env.BRIDGE_TEST_BT)
else if (args.includes('BatteryPercent')) print(process.env.BRIDGE_TEST_HID)
else if (args.includes('-stats')) print(process.env.BRIDGE_TEST_TOP)
else if (args.includes('pid=,comm=')) print(process.env.BRIDGE_TEST_PS)
else if (args.includes('-axo')) print(process.env.BRIDGE_TEST_PS_ALL)
else if (args.some((a) => /batteryreport/i.test(a))) {
  const out = args[args.findIndex((a) => /^\/output$/i.test(a)) + 1]
  if (process.env.BRIDGE_TEST_POWERCFG && out) fs.copyFileSync(process.env.BRIDGE_TEST_POWERCFG, out)
  else { process.stderr.write('Unable to perform operation. No batteries.\n'); process.exit(1) }
} else { process.stderr.write('usage\n'); process.exit(64) }

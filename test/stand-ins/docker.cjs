// A stand-in for docker, so a test never asks this computer's Docker: `docker system df --format
// '{{json .}}'` prints BRIDGE_TEST_DOCKER (a file of its JSON lines), or, with it "off", says the
// daemon isn't running as docker does.
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] !== 'system' || args[1] !== 'df') { process.stderr.write('docker: not stood in for\n'); process.exit(64) }
if (!process.env.BRIDGE_TEST_DOCKER || process.env.BRIDGE_TEST_DOCKER === 'off') { process.stderr.write('Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n'); process.exit(1) }
process.stdout.write(fs.readFileSync(process.env.BRIDGE_TEST_DOCKER, 'utf8'))

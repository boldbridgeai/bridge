// Bridge AI's tools through the ways in that aren't a window, with no browser, on real files:
//   Chief of Staff's `bridge tool list` (the tools here, a group of them, each with what it takes and
//   its options) and `bridge tool run` (one short call: new files beside the ones given, their paths
//   printed; a failure said with its fix, and a non-zero exit).
//   Bridge AI as an MCP Server: one bridge_tool, listing the tools here (not Translate, which would
//   send a document to a model, nor Capture Text, which needs someone at the computer) and running
//   one on files in a Place, answering with the new files' addresses; an address outside a Place, a
//   tool that isn't here and Tools turned off, each said.
//   From a phone: a file in a folder macOS hasn't let Bridge AI into isn't read from afar (a Mac).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { startKit, checks, ROOT, TEST, IS_MAC } from '../lib/harness.mjs'
import { textPdf, readPdf } from '../lib/toolfiles.mjs'

const { ok, skip, done } = checks('tools-doors')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const kit = await startKit('tools-doors', { env: { BRIDGE_TOOLS_HELPER: path.join(TEST, '.out', 'no-such-helper') } })
const work = path.join(kit.home, 'Work')
const projects = path.join(kit.home, 'Projects')
for (const d of [work, path.join(projects, 'deals')]) fs.mkdirSync(d, { recursive: true })
// Chief of Staff's `bridge`, as it runs in its folder: Bridge AI's address and key.
const bridge = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'chief', 'bin', 'bridge'), ...args], { encoding: 'utf8', cwd: work, env: { ...process.env, BRIDGE_URL: kit.url, BRIDGE_HOME: kit.data, HOME: kit.home }, timeout: 120000 })
const mcp = async (args) => {
  const r = await kit.api('/mcp-server/call', { name: 'bridge_tool', args, client: { name: 'Test Client', version: '1' } })
  return { text: r.result.content.map((c) => c.text).join('\n'), isError: !!r.result.isError }
}

try {
  await kit.api('/setup', { name: 'Tester' })

  await part('Chief of Staff: bridge tool', async () => {
    await textPdf(path.join(work, 'Q3 report.pdf'), [['Q3 page one'], ['Q3 page two'], ['Q3 page three']])
    await textPdf(path.join(work, 'Annex.pdf'), [['Annex page one']])
    const list = bridge('tool', 'list')
    ok(list.status === 0 && /^pdf-merge\s+Merge PDFs\. Join PDFs into one/m.test(list.stdout) && /takes 2\+ files made into one: pdf/.test(list.stdout) && /--pages <pages> \(needed\)/.test(list.stdout) && /^img-resize/m.test(list.stdout), 'tool list: each tool here, what it takes, and its options', list.stdout.slice(0, 600))
    ok(!/pdf-redact|pdf-searchable/.test(list.stdout), 'only the tools this computer has', list.stdout.match(/pdf-(redact|searchable).*/)?.[0])
    const pics = bridge('tool', 'list', 'pictures')
    ok(pics.status === 0 && /^img-convert/m.test(pics.stdout) && !/^pdf-/m.test(pics.stdout), 'tool list pictures: that group only', pics.stdout.slice(0, 300))
    const merged = bridge('tool', 'run', 'pdf-merge', 'Q3 report.pdf', 'Annex.pdf')
    const out = path.join(work, 'Q3 report (merged).pdf')
    ok(merged.status === 0 && merged.stdout.includes(`Made ${out}`) && (await readPdf(out)).pages.length === 4 && /2 PDFs, 4 pages, in one\./.test(merged.stdout), 'tool run: one short call, the new file beside the ones given, its path printed (relative paths from where it runs)', merged.stdout + merged.stderr)
    const ex = bridge('tool', 'run', 'pdf-extract', path.join(work, 'Q3 report.pdf'), '--pages', '2-3', '--apart')
    ok(ex.status === 0 && /Made the folder .*Q3 report \(pages\)/.test(ex.stdout) && fs.readdirSync(path.join(work, 'Q3 report (pages)')).length === 2, 'options by name, a flag on its own as on', ex.stdout + ex.stderr)
    const far = bridge('tool', 'run', 'pdf-delete', '~/Work/Q3 report.pdf', '--pages', '9')
    ok(far.status === 1 && /Delete Pages didn't finish: It has 3 pages, so there's no page 9\. Use pages from 1 to 3\./.test(far.stderr), 'a failure: said with its fix, and a non-zero exit (~ is the home folder)', far.stderr)
    const missing = bridge('tool', 'run', 'pdf-compress', 'Nope.pdf')
    ok(missing.status === 1 && /isn't there any more/.test(missing.stderr), 'a file that isn\'t there: said', missing.stderr)
    const nope = bridge('tool', 'run', 'pdf-wizard', 'Annex.pdf')
    ok(nope.status === 1 && /no tool by that name/.test(nope.stderr), 'a tool that isn\'t one: said', nope.stderr)
    const help = bridge('help')
    ok(/bridge tool list \[pdf\|pictures\|text\|dev\]/.test(help.stdout) && /bridge tool run <tool> <file>\.\.\./.test(help.stdout), 'bridge help lists them', help.stdout.match(/bridge tool.*/g))
    // The local ones that take a file: here too; the ones worked out only in the app's form: not.
    const dev = bridge('tool', 'list', 'dev')
    ok(dev.status === 0 && /^json\s+Format JSON/m.test(dev.stdout) && /^hash\s+Hash a File.*\n\s+takes files, each on its own: any file/m.test(dev.stdout) && /^diff\s+Compare Two Texts.*\n\s+takes 2 files:/m.test(dev.stdout) && !/^(uuid|regex|lorem|base64)\b/m.test(dev.stdout), 'tool list dev: Format JSON, Hash a File (any file), Compare Two Texts (two); not the ones that take no file', dev.stdout.slice(0, 800))
    fs.writeFileSync(path.join(work, 'notes.txt'), 'abc')
    const h = bridge('tool', 'run', 'hash', 'notes.txt')
    ok(h.status === 0 && h.stdout.includes('SHA-256  ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad') && /MD5\s+900150983cd24fb0d6963f7d28e17f72/.test(h.stdout), 'tool run hash: what it found, printed (it makes no file)', h.stdout + h.stderr)
    fs.writeFileSync(path.join(work, 'data.json'), '{"b":[1,2],"a":12345678901234567890}')
    const js = bridge('tool', 'run', 'json', 'data.json', '--sort')
    ok(js.status === 0 && js.stdout.includes(`Made ${path.join(work, 'data (formatted).json')}`) && fs.readFileSync(path.join(work, 'data (formatted).json'), 'utf8').startsWith('{\n  "a": 12345678901234567890'), 'tool run json: a formatted copy beside it, names in order, the long number exact', js.stdout + js.stderr)
    const nope2 = bridge('tool', 'run', 'case', 'notes.txt')
    ok(nope2.status === 1 && /works in its form in Bridge AI/.test(nope2.stderr), 'one worked out only in the app\'s form: said', nope2.stderr)
    const md = fs.readFileSync(path.join(ROOT, 'chief', 'INSTRUCTIONS.md'), 'utf8')
    ok(/## Bridge AI's tools/.test(md) && /run the tool: one short call/.test(md) && /Don't work out commands for it/.test(md), 'Chief of Staff\'s instructions: use the tool, in one short call, rather than working out commands')
  })

  await part('the MCP server: bridge_tool', async () => {
    await textPdf(path.join(projects, 'deals', 'Term sheet.pdf'), [['Term sheet one'], ['Term sheet two']])
    await kit.api('/places', { path: projects })
    const off = await mcp({ action: 'list' })
    ok(off.isError && /MCP server is turned off/.test(off.text), 'with the MCP server off: refused, as every call is', off.text)
    await kit.api('/settings', { mcpServer: { on: true } }, 'PATCH')
    const st = await kit.api('/mcp-server/state')
    ok(st.tools === true, 'on: it says its tools are there (so bridge_tool is listed)', st)
    const list = await mcp({ action: 'list' })
    ok(!list.isError && /^pdf-merge: Merge PDFs\./m.test(list.text) && /^pdf-extract: .*Options: pages \(pages, like "1-3, 5", needed\)/m.test(list.text) && !/text-translate|text-capture/.test(list.text), 'list: the tools here with their options, not Translate (a model) or Capture Text (the screen)', list.text.slice(0, 800))
    ok(/^hash: Hash a File\..*\(any kind\)/m.test(list.text) && /^json: Format JSON\./m.test(list.text) && !/^(uuid|case|regex):/m.test(list.text), 'and the local ones that take a file (Hash a File, any kind), not the ones that take none', list.text.match(/^(hash|json|uuid|case):.*$/gm))
    const addr = 'bridge://files/Projects/deals/Term%20sheet.pdf'
    const r = await mcp({ action: 'run', tool: 'pdf-rotate', files: [addr], options: { angle: '180' } })
    ok(!r.isError && /Rotate Pages made a new file; the originals are as they were:\nTerm sheet \(rotated\)\.pdf: bridge:\/\/files\/Projects\/deals\/Term%20sheet%20\(rotated\)\.pdf/.test(r.text) && (await readPdf(path.join(projects, 'deals', 'Term sheet (rotated).pdf'))).pages.every((p) => p.rotate === 180), 'run: on a file in a Place, the new one beside it, answered with its address', r.text)
    const byName = await mcp({ action: 'run', tool: 'Extract Pages', files: [addr], options: { pages: '2' } })
    ok(!byName.isError && /Term sheet \(pages 2\)\.pdf/.test(byName.text), 'a tool by its name works too', byName.text)
    const bad = await mcp({ action: 'run', tool: 'pdf-rotate', files: ['bridge://files/Nowhere/x.pdf'] })
    ok(bad.isError && /There's no Place called Nowhere/.test(bad.text), 'an address outside the Places: said, naming the Places', bad.text)
    const out = await mcp({ action: 'run', tool: 'pdf-rotate', files: ['bridge://files/Projects/%2E%2E/%2E%2E/secret.pdf'] })
    ok(out.isError && /outside the Place|Addresses look like/.test(out.text) && !fs.existsSync(path.join(kit.home, 'secret (rotated).pdf')), 'one that would lead out of a Place: refused, nothing made', out.text)
    const tr = await mcp({ action: 'run', tool: 'text-translate', files: [addr], options: { to: 'es' } })
    ok(tr.isError && /There's no tool "text-translate" here/.test(tr.text), 'Translate isn\'t one (the app calling can translate itself; nothing is sent to a model from here)', tr.text)
    const fail = await mcp({ action: 'run', tool: 'pdf-delete', files: [addr], options: { pages: '7' } })
    ok(fail.isError && /Delete Pages didn't finish: It has 2 pages, so there's no page 7\. Use pages from 1 to 2\./.test(fail.text), 'a failure: said with its fix', fail.text)
    fs.writeFileSync(path.join(projects, 'deals', 'notes.txt'), 'abc')
    const hashed = await mcp({ action: 'run', tool: 'hash', files: ['bridge://files/Projects/deals/notes.txt'] })
    ok(!hashed.isError && /^Hash a File:/.test(hashed.text) && hashed.text.includes('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'), 'one that only reads: answered with what it found', hashed.text)
    const log = await kit.api('/mcp-server')
    ok(log.calls.some((c) => c.tool === 'bridge_tool' && /run pdf-rotate on bridge:\/\/files/.test(c.what) && c.ok), 'each call written down where the MCP server\'s calls are (Settings › MCP Servers)', log.calls.slice(0, 3))
    await kit.api('/settings', { tools: { on: false } }, 'PATCH')
    const st2 = await kit.api('/mcp-server/state')
    const offTools = await mcp({ action: 'list' })
    ok(st2.tools === false && offTools.isError && /Tools are turned off in Bridge AI\. The user can turn them on in Settings › Your Features\./.test(offTools.text), 'Tools off: not listed, and a call says where to turn them on', offTools.text)
    await kit.api('/settings', { tools: { on: true } }, 'PATCH')
  })

  await part('from a phone', async () => {
    if (!IS_MAC) return skip('a folder macOS hasn\'t asked about, from afar', 'macOS only')
    fs.mkdirSync(path.join(kit.home, 'Desktop'), { recursive: true })
    await textPdf(path.join(kit.home, 'Desktop', 'Private.pdf'), [['Private one']])
    const r = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-bridge-relay': 'phone-test' }, body: JSON.stringify({ tool: 'pdf-rotate', inputs: [{ root: 'home', path: 'Desktop/Private.pdf' }] }) })
    const j = await r.json()
    ok(r.status === 400 && /macOS hasn't let Bridge AI into Desktop on this computer yet/.test(j.error), 'a file in a folder macOS hasn\'t let Bridge AI into isn\'t read from afar: said, with how to allow it', j)
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally { kit.stop() }
process.exit(done().fail ? 1 : 0)

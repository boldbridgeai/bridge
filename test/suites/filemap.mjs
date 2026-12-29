// AI File Map (BR-012): local async indexer, text extraction (.md, .txt, .docx, .xlsx, .pdf),
// ignore rules (node_modules, .git, .ssh, secrets, symlinks, keptOut), incremental re-indexing,
// deleted file pruning, entity & meeting linking, ranked search, CLI & Chief of Staff & MCP
// (bridge_find_files), folder removal scrubbing, 0o600 index permissions, and UI checks in
// Chromium & WebKit (desktop & phone, light & dark): ⌘K, Meetings "Related files", and Folder Manager.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { startKit, checks, until, browser, page, shot as shotNow, withoutCutOff, ROOT, IS_WIN, listening } from '../lib/harness.mjs'

const require = createRequire(path.join(ROOT, 'package.json'))
const { ok, done } = checks('filemap')

const runNode = (script, args, env = {}) => new Promise((resolve) => {
  execFile(process.execPath, [script, ...args], { env: { ...process.env, ...env }, timeout: 20_000 }, (err, stdout, stderr) => {
    resolve({ code: err ? (err.code ?? 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || '') })
  })
})

async function makeDocx(paragraphs) {
  const docx = require('docx')
  const doc = new docx.Document({
    sections: [{ children: paragraphs.map((p) => new docx.Paragraph({ children: [new docx.TextRun(p)] })) }],
  })
  return docx.Packer.toBuffer(doc)
}

async function makeXlsx(sheetName, rows) {
  const ExcelJS = require('exceljs')
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(sheetName)
  for (const r of rows) ws.addRow(r)
  return Buffer.from(await wb.xlsx.writeBuffer())
}

async function makePdf(lines) {
  const { PDFDocument, StandardFonts } = require('pdf-lib')
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const p = doc.addPage([612, 792])
  lines.forEach((line, i) => p.drawText(line, { x: 48, y: 740 - i * 22, size: 12, font }))
  return Buffer.from(await doc.save())
}

// A screenshot once what's opening has finished fading in.
const shot = async (p, name) => {
  await p.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming?.().iterations !== Infinity).map((x) => x.finished.catch(() => {})))).catch(() => {})
  return shotNow(p, name)
}

const kit = await startKit('filemap', { config: { mcpServer: { on: true }, home: { on: false } } })
const { b, which } = await browser()

try {
  await kit.api('/setup', { name: 'Tester' })

  // ---------- 1. Static check: zero sync fs calls in server/filemap/ ----------
  {
    const srcFiles = ['server/filemap/index.js', 'server/filemap/extract.js']
    const syncCalls = srcFiles.flatMap((f) => {
      const code = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')
      return [...code.matchAll(/\b(readdirSync|statSync|lstatSync|readFileSync|writeFileSync|existsSync|realpathSync|openSync|mkdirSync|renameSync|rmSync|execFileSync|execSync|spawnSync)\b/g)].map((m) => `${f}:${m[1]}`)
    })
    ok(syncCalls.length === 0, 'server/filemap/ uses strictly async fs.promises (zero sync fs/exec calls)', syncCalls)
  }

  // ---------- 2. Prepare realistic fixture folders in the kit's HOME ----------
  const oneDrive = path.join(kit.home, 'OneDrive - Contoso')
  const dropbox = path.join(kit.home, 'Dropbox')
  const desktop = path.join(kit.home, 'Desktop')
  const documents = path.join(kit.home, 'Documents')
  const sshDir = path.join(kit.home, '.ssh')
  for (const d of [
    path.join(oneDrive, 'Clients', 'Acme'),
    path.join(oneDrive, 'node_modules', 'pkg'),
    path.join(oneDrive, '.git'),
    path.join(oneDrive, '.ssh'),
    path.join(dropbox, 'Sales'),
    desktop,
    documents,
    sshDir,
  ]) fs.mkdirSync(d, { recursive: true })

  // Real work files across .md, .txt, .docx, .xlsx, .pdf + corrupt PDF + ignored secrets/symlinks
  const mdFile = path.join(oneDrive, 'Clients', 'Acme', 'renewal-notes.md')
  const txtFile = path.join(dropbox, 'Sales', 'handover-brief.txt')
  const docxFile = path.join(oneDrive, 'Clients', 'Acme', 'Acme-Q4-Proposal.docx')
  const xlsxFile = path.join(oneDrive, 'Clients', 'Acme', 'Acme-Q4-Pricing.xlsx')
  const pdfFile = path.join(dropbox, 'Sales', 'Acme-Order-Form.pdf')
  const corruptPdf = path.join(dropbox, 'Sales', 'corrupt-scan.pdf')

  fs.writeFileSync(mdFile, '# Acme Q4 Renewal Notes\n\nMet with Priya Shah to review renewal scope and enterprise onboarding timeline.\n')
  fs.writeFileSync(txtFile, 'Handover brief for Northwind migration and legacy account setup.\n')
  fs.writeFileSync(docxFile, await makeDocx([
    'Acme Corp Q4 Enterprise Proposal',
    'Prepared for Priya Shah with nebula enterprise discount tier pricing.',
    'Includes annual support SLA and quarterly architecture reviews.',
  ]))
  fs.writeFileSync(xlsxFile, await makeXlsx('Q4 Pricing', [
    ['Account', 'Item', 'Annual Price'],
    ['Acme Corp', 'Enterprise Seat Bundle', 42000],
    ['Acme Corp', 'Priority Onboarding', 8500],
  ]))
  fs.writeFileSync(pdfFile, await makePdf([
    'Acme Corp Renewal Order Form',
    'Primary Contact: Priya Shah',
    'Special Term: cobalt warranty clause valid through Q4.',
  ]))
  fs.writeFileSync(corruptPdf, Buffer.from('%PDF-1.7\nnot-a-valid-pdf-\x00\xff\xfe\xfd'))

  // Ignored / sensitive fixtures that must NEVER enter the index
  fs.writeFileSync(path.join(oneDrive, 'node_modules', 'pkg', 'index.js'), 'export const leaked = "acme node_modules secret"\n')
  fs.writeFileSync(path.join(oneDrive, '.git', 'config'), '[core]\n\trepositoryformatversion = 0\n')
  fs.writeFileSync(path.join(oneDrive, '.ssh', 'id_rsa'), 'PRIVATE KEY SHOULD NEVER BE INDEXED\n')
  fs.writeFileSync(path.join(oneDrive, '.env'), 'API_KEY=super_secret_env_token\n')
  fs.writeFileSync(path.join(oneDrive, 'Clients', 'Acme', 'service.key'), 'DUMMY_KEY_MATERIAL_SHOULD_BE_SKIPPED\n')
  fs.writeFileSync(path.join(sshDir, 'id_ed25519'), 'SSH PRIVATE KEY\n')
  if (!IS_WIN) {
    fs.symlinkSync(oneDrive, path.join(oneDrive, 'Clients', 'loop-link'))
    fs.symlinkSync(mdFile, path.join(dropbox, 'Sales', 'linked-notes.md'))
  }

  // ---------- 3. Default opt-in & suggested folders & keptOut guard ----------
  const st0 = await kit.api('/filemap/status')
  ok(st0.configured === false && st0.folders.length === 0 && st0.fileCount === 0, 'starts unconfigured with 0 indexed files (never auto-walks)', st0)
  const suggSources = (st0.suggested || []).map((s) => s.source)
  ok(suggSources.includes('OneDrive') && suggSources.includes('Dropbox') && suggSources.includes('Desktop') && suggSources.includes('Documents'), 'detects OneDrive, Dropbox, Desktop, and Documents as opt-in suggested folders', suggSources)

  const refuseSsh = await fetch(`${kit.url}/api/filemap/folders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ add: sshDir, wait: true }),
  })
  ok(refuseSsh.status === 403 && (await refuseSsh.json()).code === 'keptOut', 'refuses adding ~/.ssh (keptOut)', refuseSsh.status)

  const refuseData = await fetch(`${kit.url}/api/filemap/folders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ add: kit.data, wait: true }),
  })
  ok(refuseData.status === 403 && (await refuseData.json()).code === 'keptOut', 'refuses adding Bridge AI data folder (keptOut)', refuseData.status)

  const refuseRemote = await fetch(`${kit.url}/api/filemap/folders`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-bridge-relay': 'phone-1' },
    body: JSON.stringify({ add: oneDrive }),
  })
  ok(refuseRemote.status === 403, 'refuses managing File Map folders from a remote device (hereOnly)', refuseRemote.status)

  // ---------- 4. Seed Memory entities & a Meeting ----------
  await kit.api('/meetings/memory', { term: 'Acme Corp', kind: 'org', note: 'Enterprise customer', also: ['Acme'] })
  await kit.api('/meetings/memory', { term: 'Priya Shah', kind: 'person', note: 'VP of Engineering at Acme' })
  const createdMeeting = await kit.api('/meetings', {
    title: 'Acme Q4 Pricing Call',
    call: false,
    event: { title: 'Acme Q4 Pricing Call', attendees: ['Priya Shah', 'Dan Brooks'], emails: ['priya@example.com'] },
  })
  await kit.api(`/meetings/${encodeURIComponent(createdMeeting.id)}/stop`, {})
  await kit.api(`/meetings/${encodeURIComponent(createdMeeting.id)}`, { tags: { add: ['Acme Corp'] } }, 'PATCH')

  // ---------- 5. Index folders, check exclusions & 0o600 permissions ----------
  const st1 = await kit.api('/filemap/folders', { add: oneDrive, wait: true })
  const st2 = await kit.api('/filemap/folders', { add: dropbox, wait: true })
  ok(st1.folders.length === 1 && st2.folders.length === 2 && st2.fileCount === 6, 'indexes both folders with exact expected 6 real files (skipping node_modules, .git, .ssh, .env, .key, symlinks)', { f1: st1.fileCount, f2: st2.fileCount })

  const indexFile = path.join(kit.data, 'filemap-index.json')
  ok(fs.existsSync(indexFile), 'persists index to filemap-index.json in data dir')
  if (!IS_WIN) {
    const mode = fs.statSync(indexFile).mode & 0o777
    ok(mode === 0o600, 'filemap-index.json has 0o600 permissions', mode.toString(8))
  }
  const indexRaw = fs.readFileSync(indexFile, 'utf8')
  ok(!indexRaw.includes('super_secret_env_token') && !indexRaw.includes('PRIVATE KEY SHOULD NEVER BE INDEXED') && !indexRaw.includes('node_modules') && !indexRaw.includes('linked-notes.md') && !indexRaw.includes('loop-link'), 'index never includes secrets, node_modules, .git, .ssh, or symlinks')

  const cfgNow = JSON.parse(fs.readFileSync(path.join(kit.data, 'config.json'), 'utf8'))
  ok(Array.isArray(cfgNow.fileMap?.folders) && cfgNow.fileMap.folders.length === 2, 'persists config.fileMap.folders in config.json', cfgNow.fileMap)

  // ---------- 6. Incremental re-indexing & deleted file pruning ----------
  const re1 = await kit.api('/filemap/reindex', { wait: true })
  ok(re1.lastRun?.skippedUnchanged === 6 && re1.lastRun?.extractedFiles === 0 && re1.lastRun?.prunedFiles === 0, 'incremental re-index skips all unchanged files', re1.lastRun)

  // Modify one file and delete another
  fs.appendFileSync(mdFile, '\nAdded milestone marker: zirconium rollout phase.\n')
  fs.rmSync(txtFile)
  const re2 = await kit.api('/filemap/reindex', { wait: true })
  ok(re2.fileCount === 5 && re2.lastRun?.prunedFiles === 1 && re2.lastRun?.extractedFiles === 1 && re2.lastRun?.skippedUnchanged === 4, 'incremental re-index re-extracts only modified file and prunes deleted file', re2.lastRun)

  const goneHit = await kit.api('/filemap/search?q=handover')
  ok(goneHit.results.length === 0, 'deleted file is scrubbed from search results', goneHit.results)

  const modHit = await kit.api('/filemap/search?q=zirconium')
  ok(modHit.results.length === 1 && modHit.results[0].name === 'renewal-notes.md', 'modified file content is immediately searchable after incremental re-index', modHit.results)

  // ---------- 7. Ranked search: filename, .docx, .xlsx, .pdf, entity & meeting ----------
  const byFilename = await kit.api('/filemap/search?q=renewal-notes')
  ok(byFilename.results[0]?.name === 'renewal-notes.md' && byFilename.results[0]?.matchKind === 'filename', 'ranks filename matches first', byFilename.results[0])

  const byDocx = await kit.api('/filemap/search?q=nebula+discount')
  ok(byDocx.results.length >= 1 && byDocx.results[0].name === 'Acme-Q4-Proposal.docx' && /nebula/i.test(byDocx.results[0].snippet), 'extracts and searches inner .docx text via mammoth', byDocx.results[0])

  const byXlsx = await kit.api('/filemap/search?q=42000+seat+bundle')
  ok(byXlsx.results.length >= 1 && byXlsx.results[0].name === 'Acme-Q4-Pricing.xlsx' && /42000/.test(byXlsx.results[0].snippet), 'extracts and searches inner .xlsx cells via exceljs', byXlsx.results[0])

  const byPdf = await kit.api('/filemap/search?q=cobalt+warranty')
  ok(byPdf.results.length >= 1 && byPdf.results[0].name === 'Acme-Order-Form.pdf' && byPdf.results[0].source === 'Dropbox' && /cobalt/i.test(byPdf.results[0].snippet), 'extracts and searches inner .pdf text via pdfjs-dist', byPdf.results[0])

  const byEntity = await kit.api(`/filemap/search?entity=${encodeURIComponent('Priya Shah')}`)
  ok(byEntity.results.length >= 3 && byEntity.results.every((r) => r.entities.includes('Priya Shah')), 'links files to Memory people/customers and filters by entity', byEntity.results.map((r) => ({ n: r.name, e: r.entities })))

  const byMeeting = await kit.api(`/filemap/search?meetingId=${encodeURIComponent(createdMeeting.id)}`)
  ok(byMeeting.results.length >= 3 && byMeeting.results.some((r) => r.name === 'Acme-Q4-Pricing.xlsx') && byMeeting.results.some((r) => r.name === 'Acme-Order-Form.pdf'), 'links files to Meeting by title, attendees, and tags', byMeeting.results.map((r) => ({ n: r.name, why: r.why })))

  // Safe open & reveal (dry-run mode in test kit)
  const openOk = await kit.api('/filemap/open', { path: pdfFile, reveal: true })
  ok(openOk.ok === true && openOk.revealed === true, 'open endpoint reveals indexed file safely', openOk)

  const openOutside = await fetch(`${kit.url}/api/filemap/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: path.join(sshDir, 'id_ed25519') }),
  })
  ok(openOutside.status === 403, 'open endpoint refuses files outside indexed folders / in keptOut', openOutside.status)

  // ---------- 8. CLI (scripts/cli.js), Chief of Staff (chief/bin/bridge), and MCP (bridge_find_files) ----------
  const cliEnv = { BRIDGE_HOME: kit.data, BRIDGE_PORT: String(kit.port), BRIDGE_URL: kit.url, HOME: kit.home }
  const cliRes = await runNode(path.join(ROOT, 'scripts', 'cli.js'), ['files', 'find', 'cobalt warranty', '--json'], cliEnv)
  const cliJson = cliRes.code === 0 ? JSON.parse(cliRes.stdout) : null
  ok(cliRes.code === 0 && cliJson?.results?.[0]?.name === 'Acme-Order-Form.pdf', 'bridge-ai files find --json returns indexed PDF path & snippet', { code: cliRes.code, err: cliRes.stderr, out: cliRes.stdout.slice(0, 200) })

  const chiefRes = await runNode(path.join(ROOT, 'chief', 'bin', 'bridge'), ['files', 'find', 'nebula discount', '--json'], cliEnv)
  const chiefJson = chiefRes.code === 0 ? JSON.parse(chiefRes.stdout) : null
  ok(chiefRes.code === 0 && chiefJson?.results?.[0]?.name === 'Acme-Q4-Proposal.docx', 'chief bridge files find --json returns indexed DOCX path & snippet', { code: chiefRes.code, err: chiefRes.stderr, out: chiefRes.stdout.slice(0, 200) })

  const mcpState = await kit.api('/mcp-server/state')
  ok(mcpState.on === true && mcpState.fileMap === true, 'MCP server exposes fileMap capability once folders are indexed', mcpState)
  // MCP reads the user's Places only: a File Map folder that isn't one stays on this computer.
  const mcpFind = async (args) => (await kit.api('/mcp-server/call', { name: 'bridge_find_files', args, client: { name: 'FileMap Test', version: '1' } }))?.result?.content?.[0]?.text || ''
  const outsideText = await mcpFind({ query: 'cobalt warranty' })
  ok(!/Acme-Order-Form|cobalt/i.test(outsideText), 'MCP bridge_find_files finds nothing in File Map folders that aren\'t Places', outsideText.slice(0, 200))
  await kit.api('/places', { path: dropbox })
  const mcpText = await mcpFind({ query: 'cobalt warranty', entity: 'Priya Shah', limit: 5 })
  ok(/bridge:\/\/files\/Dropbox\/Sales\/Acme-Order-Form\.pdf/.test(mcpText) && /cobalt/i.test(mcpText) && /bridge:\/\/filemap/.test(mcpText) && !mcpText.includes(dropbox), 'MCP bridge_find_files returns framed <bridge-data> with the bridge:// address & snippet of a document in a Place, never its local path', mcpText.slice(0, 300))

  // ---------- 9. Playwright UI: Desktop Light (Meetings Related Files, ⌘K, Folder Manager) ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })

    // Open Meetings and open "Acme Q4 Pricing Call"
    await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).first().click()
    await p.locator('.mt-row-open', { hasText: 'Acme Q4 Pricing Call' }).first().waitFor({ timeout: 10000 })
    await p.locator('.mt-row-open', { hasText: 'Acme Q4 Pricing Call' }).first().click()
    await p.locator('[data-fm-related]').waitFor({ timeout: 10000 })
    const relText = await p.locator('[data-fm-related]').innerText()
    ok(relText.includes('Related files') && relText.includes('Acme-Q4-Pricing.xlsx') && relText.includes('OneDrive'), `desktop light (${which}): Meeting view shows Related files from File Map with source badge`, relText.slice(0, 300))

    // ⌘K File Map results
    await p.locator('button[aria-label="Search and commands"]').first().click()
    await p.locator('.pal-input input').waitFor({ timeout: 6000 })
    await p.locator('.pal-input input').fill('cobalt warranty')
    await p.locator('.pal-group', { hasText: 'Files (File Map)' }).waitFor({ timeout: 8000 })
    const palItemText = await p.locator('.pal-fm-item').first().innerText()
    ok(palItemText.includes('Acme-Order-Form.pdf') && palItemText.includes('Dropbox') && /PDF/i.test(palItemText), `desktop light (${which}): ⌘K shows Files (File Map) group with source badge & ext pill`, palItemText)

    // Open File Map Folder Manager from ⌘K
    await p.locator('.pal-input input').fill('Manage AI File Map')
    await p.locator('.pal-item', { hasText: 'Manage AI File Map' }).first().waitFor({ timeout: 6000 })
    await p.locator('.pal-item', { hasText: 'Manage AI File Map' }).first().click()
    await p.locator('.fm-modal [data-fm-folders]').waitFor({ timeout: 8000 })
    const modalText = await p.locator('.fm-modal').innerText()
    ok(modalText.includes('5 files indexed') && modalText.includes('OneDrive - Contoso') && modalText.includes('Dropbox') && modalText.includes('Refresh now'), `desktop light (${which}): File Map Folder Manager shows live count, indexed folders, and Refresh now`, modalText.slice(0, 400))
    const privacy = await p.locator('.fm-modal [data-fm-privacy]').innerText()
    ok(privacy === 'The index stays on this computer. Chief of Staff can search it, so file names and short passages can reach the model Chief uses (Anthropic, through Claude Code).' && !/Nothing is uploaded|sent anywhere/.test(modalText),
      `desktop light (${which}): the panel says the index stays here, and that Chief of Staff can search it, so names and passages can reach its model, named`, privacy)
    await shot(p, `${which === 'webkit' ? 'webkit-' : ''}filemap-panel-light`)
    const stc = await kit.api('/filemap/status')
    ok(stc.chief?.name === 'Anthropic' && stc.chief?.via === 'Claude Code', `(${which}) its status names the model Chief of Staff runs on`, stc.chief)

    // Remove Dropbox folder from UI and verify live count updates
    await p.locator('.fm-modal button[aria-label="Remove Dropbox"]').click()
    const removedOk = await until(async () => (await p.locator('[data-fm-stats]').innerText().catch(() => '')).includes('3 files indexed'), 8000, 150)
    ok(!!removedOk, `desktop light (${which}): Remove button scrubs Dropbox entries immediately`, await p.locator('[data-fm-stats]').innerText().catch(() => ''))

    await p.locator('.fm-modal button[aria-label="Close"]').click()
    await p.waitForSelector('.fm-modal', { state: 'detached', timeout: 5000 })
    ok(withoutCutOff(errors).length === 0, `desktop light (${which}): zero page errors`, errors)
    await ctx.close()
  }

  // ---------- 10. Playwright UI: Desktop Dark (Studio header button + 1-click Suggested + Add) ----------
  {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'dark', theme: 'midnight' })
    await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
    await p.locator('.rail-nav-btn', { hasText: 'Studio' }).first().click()
    await p.locator('.fm-open-btn').waitFor({ timeout: 10000 })
    await p.locator('.fm-open-btn').click()
    await p.locator('.fm-modal').waitFor({ timeout: 6000 })

    // Re-add Dropbox with 1-click + Add from Suggested folders
    const dropboxSuggested = p.locator('[data-fm-suggested] .fm-folder-row', { hasText: 'Dropbox' }).first()
    await dropboxSuggested.waitFor({ timeout: 6000 })
    await dropboxSuggested.locator('button', { hasText: 'Add' }).click()
    const addedBack = await until(async () => (await p.locator('[data-fm-stats]').innerText().catch(() => '')).includes('5 files indexed'), 8000, 150)
    ok(!!addedBack, `desktop dark (${which}): Studio › File Map opens manager and 1-click + Add re-indexes Dropbox`, await p.locator('[data-fm-stats]').innerText().catch(() => ''))
    await shot(p, `${which === 'webkit' ? 'webkit-' : ''}filemap-panel-dark`)
    ok(withoutCutOff(errors).length === 0, `desktop dark (${which}): zero page errors`, errors)
    await ctx.close()
  }

  // ---------- 11. Playwright UI: Phone Light & Dark (390px, no horizontal overflow) ----------
  for (const mode of ['light', 'dark']) {
    const { ctx, p, errors } = await page(b, kit.url, { mode, theme: mode === 'dark' ? 'midnight' : 'sky', phone: true })
    await p.waitForSelector('.tabbar', { timeout: 15000 })
    await listening(p, 'bridge-open-filemap')
    await p.evaluate(() => window.dispatchEvent(new CustomEvent('bridge-open-filemap')))
    await p.locator('.fm-modal [data-fm-folders]').waitFor({ timeout: 8000 })
    const overflow = await p.evaluate(() => {
      const m = document.querySelector('.fm-modal')
      const r = m?.getBoundingClientRect()
      return !r || r.right > window.innerWidth + 2 || m.scrollWidth > m.clientWidth + 2
    })
    ok(!overflow, `phone ${mode} (${which}): File Map modal fits 390px phone viewport with zero horizontal overflow`)
    await shot(p, `${which === 'webkit' ? 'webkit-' : ''}filemap-panel-phone-${mode}`)
    await p.locator('.fm-modal button[aria-label="Close"]').click()
    await p.waitForSelector('.fm-modal', { state: 'detached', timeout: 5000 })
    ok(withoutCutOff(errors).length === 0, `phone ${mode} (${which}): zero page errors`, errors)
    await ctx.close()
  }

  // ---------- 12. Folder removal scrubs index completely & keeps 0o600 ----------
  await kit.api('/filemap/folders', { remove: oneDrive })
  const finalSt = await kit.api('/filemap/folders', { remove: dropbox })
  ok(finalSt.folders.length === 0 && finalSt.fileCount === 0, 'removing all folders scrubs all entries immediately', finalSt)
  const afterSearch = await kit.api('/filemap/search?q=Acme')
  ok(afterSearch.results.length === 0 && afterSearch.configured === false, 'search returns empty after folders removed', afterSearch)
  const savedAfter = JSON.parse(fs.readFileSync(indexFile, 'utf8'))
  ok(savedAfter.entries.length === 0 && savedAfter.folders.length === 0, 'filemap-index.json scrubbed on disk')
  if (!IS_WIN) {
    const modeAfter = fs.statSync(indexFile).mode & 0o777
    ok(modeAfter === 0o600, 'filemap-index.json retains 0o600 after removal', modeAfter.toString(8))
  }

  // ---------- 13. What it never reads, nor hands on (security review) ----------
  {
    const put = (rel, text) => { const f = path.join(kit.home, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f }
    put('Library/Application Support/SomeChat/storage/session.json', '{"token":"xoxc-libprobe-token"}\n')
    put('Library/CloudStorage/OneDrive-Personal/Finance/budget.txt', 'cloudprobe budget figures\n')
    // Other apps' files on Linux (and their settings anywhere): in folders whose names start with a dot.
    put('.config/SomeChat/storage/session.json', '{"token":"xoxc-dotprobe-token"}\n')
    put('.local/share/SomeChat/notes.txt', 'dotprobe notes\n')
    // Other apps' own folders on Windows and Linux: AppData, snaps, Flatpak apps, caches, the Trash.
    put('AppData/Roaming/SomeChat/notes.txt', 'appdataprobe notes\n')
    put('snap/somechat/common/notes.txt', 'snapprobe notes\n')
    put('.var/app/org.some.Chat/data/notes.txt', 'flatpakprobe notes\n')
    put('.cache/somechat/notes.txt', 'cacheprobe notes\n')
    put('.local/share/Trash/files/old.txt', 'trashprobe notes\n')
    put('Work/plan.md', '# Plan\n\nQuarterly plan for the zephyrprobe launch.\n')
    put('Work/deploy/config.yaml', 'service: billing\nzephyrprobe_secret_key: AKIAPROBESECRET01\n')
    put('Work/Re- Wire instructions.eml', 'Subject: Re: Wire instructions\n\nPlease wire the money to mailprobe account today.\n')
    put('Work/Archive.mbox/Messages/1.emlx', 'Subject: payroll\n\nmailprobe two\n')
    // A Word file whose text unpacks past what the index unpacks (a zip bomb, kept small here).
    const JSZip = require('jszip')
    const bomb = await JSZip.loadAsync(await makeDocx(['bombprobe placeholder']))
    const xml = await bomb.file('word/document.xml').async('string')
    bomb.file('word/document.xml', xml.replace('bombprobe placeholder', `bombprobe ${'a'.repeat(70 * 1024 * 1024)}`))
    fs.writeFileSync(path.join(kit.home, 'Work', 'Invoice.docx'), await bomb.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } }))
    // And a PDF whose page unpacks past it, written by hand (one page, its words, then 70 MB of spaces).
    {
      const zlib = require('node:zlib')
      const stream = zlib.deflateSync(Buffer.concat([Buffer.from('BT /F1 12 Tf 72 720 Td (pagebloatmarker) Tj ET\n'), Buffer.alloc(70 * 1024 * 1024, 0x20)]), { level: 9 })
      const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
      const parts = [Buffer.from('%PDF-1.4\n')]
      const offs = []
      let at = parts[0].length
      objs.forEach((o, i) => {
        offs.push(at)
        const b = o ? Buffer.from(`${i + 1} 0 obj\n${o}\nendobj\n`) : Buffer.concat([Buffer.from(`${i + 1} 0 obj\n<< /Length ${stream.length} /Filter /FlateDecode >>\nstream\n`), stream, Buffer.from('\nendstream\nendobj\n')])
        parts.push(b)
        at += b.length
      })
      parts.push(Buffer.from(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${at}\n%%EOF\n`))
      fs.writeFileSync(path.join(kit.home, 'Work', 'Statement.pdf'), Buffer.concat(parts))
    }

    const st = await kit.api('/filemap/folders', { add: kit.home, wait: true })
    const homeRow = st.folders.find((f) => f.path === fs.realpathSync(kit.home))
    const find = async (q) => (await kit.api(`/filemap/search?q=${encodeURIComponent(q)}`)).results
    const mac = process.platform === 'darwin'
    // (Your Library, CloudStorage and the folders macOS asks about are a Mac's; a cloud drive by its
    // name, Dropbox here, is one everywhere.)
    if (mac) ok((await find('libprobe')).length === 0 && (await find('session')).length === 0, 'a walk from the home folder doesn\'t go into ~/Library (other apps\' files)')
    if (mac) ok((await find('cloudprobe')).length === 0 && (await find('budget')).length === 0, 'a walk from the home folder doesn\'t go into ~/Library/CloudStorage')
    ok((await find('cobalt warranty')).length === 0, 'a walk from the home folder doesn\'t go into a cloud drive (its stand-ins would download)')
    ok(homeRow?.skipped?.includes('Dropbox') && homeRow.skipped.includes('OneDrive - Contoso') && (!mac || (homeRow.skipped.includes('Library') && homeRow.skipped.includes('Documents'))), 'status names what a walk from above didn\'t go into', homeRow?.skipped)
    ok((await find('mailprobe')).length === 0 && (await find('Wire instructions')).length === 0 && (await find('Archive')).length === 0, 'saved mail (.eml, .emlx, .mbox) is never indexed, by its words or its name')
    ok((await find('bombprobe')).length === 0 && (await find('Invoice')).length === 1, 'a Word file that unpacks too big (a zip bomb) is found by name only, never unpacked', await find('Invoice'))
    ok((await find('pagebloatmarker')).length === 0 && (await find('Statement')).length === 1, 'a PDF whose page unpacks too big is found by name only, never unpacked', await find('Statement'))
    ok((await find('zephyrprobe')).length === 2, 'what it does index there is searchable here (the plan and the settings file)')
    ok((await find('dotprobe')).length === 0, 'a walk from the home folder doesn\'t go into ~/.config or ~/.local (other apps\' files on Linux)')
    // (Your Library and CloudStorage are only a Mac's: on Linux and Windows a folder named Library in
    // the home folder is one of yours, and walked like any other.)
    if (!mac) ok((await find('cloudprobe')).length === 1, 'on Linux and Windows, a folder named Library is your own, and is walked')
    // Other apps' own folders, by this computer's kind (each kind's paths are checked below, faked).
    const win = process.platform === 'win32'
    const linux = !mac && !win
    if (win) ok((await find('appdataprobe')).length === 0 && homeRow?.skipped?.includes('AppData'), 'on Windows, a walk from the home folder doesn\'t go into AppData, and says so', homeRow?.skipped)
    if (linux) ok((await find('snapprobe')).length === 0 && ['snap', '.cache', '.var/app', '.local/share/Trash'].every((x) => homeRow?.skipped?.includes(x)), 'on Linux, a walk from the home folder doesn\'t go into ~/snap, ~/.var/app, ~/.cache or ~/.local/share/Trash, and names them', homeRow?.skipped)
    if (mac) ok((await find('snapprobe')).length === 1 && (await find('appdataprobe')).length === 1 && !homeRow?.skipped?.includes('AppData') && !homeRow?.skipped?.includes('snap'), 'on a Mac, folders named AppData and snap are your own, and are walked', homeRow?.skipped)
    const indexNow = fs.readFileSync(indexFile, 'utf8')
    const held = ['mailprobe', 'bombprobe', 'pagebloatmarker', 'dotprobe', 'flatpakprobe', 'cacheprobe', 'trashprobe', ...(mac ? ['libprobe', 'cloudprobe'] : []), ...(process.platform === 'win32' ? ['appdataprobe'] : []), ...(!mac && process.platform !== 'win32' ? ['snapprobe'] : [])].filter((w) => indexNow.includes(w))
    ok(!held.length, 'filemap-index.json holds none of it', held)

    // The rule (Files' own: explorer.js skipFor) on each kind of computer's paths, faked, in a node of
    // its own (its own home and data folder).
    {
      const unitHome = path.join(kit.home, 'unit-home')
      fs.mkdirSync(path.join(unitHome, 'data'), { recursive: true })
      const code = `import path from 'node:path'
        const { skipFor } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, 'server', 'explorer.js')).href)})
        const home = path.join(${JSON.stringify(unitHome)}, 'ana')
        const rels = ['AppData', 'AppData/Roaming', 'snap', '.var', '.var/app', '.cache', '.local', '.local/share', '.local/share/Trash', 'Library', 'Documents/Work']
        const out = {}
        for (const platform of ['win32', 'linux', 'darwin']) {
          const skip = skipFor(home, { home, platform })
          out[platform] = Object.fromEntries(rels.map((r) => [r, skip(path.join(home, ...r.split('/')))]))
          out[platform].inside = skipFor(path.join(home, '.cache'), { home, platform })(path.join(home, '.cache', 'x'))
          out[platform].appDataItself = skipFor(path.join(home, 'AppData'), { home, platform })(path.join(home, 'AppData', 'Roaming'))
        }
        console.log(JSON.stringify(out))`
      const r = await new Promise((resolve) => execFile(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, HOME: unitHome, USERPROFILE: unitHome, BRIDGE_HOME: path.join(unitHome, 'data') }, timeout: 20_000 }, (e, out, err) => resolve({ out: String(out || ''), err: String(err || '') })))
      let got = null
      try { got = JSON.parse(r.out.trim().split('\n').pop()) } catch { got = null }
      const only = (pl, want) => got && Object.entries(got[pl]).every(([k, v]) => v === (want[k] ?? null))
      ok(only('win32', { AppData: 'AppData' }), 'on Windows, Files and File Map leave AppData alone from the home folder, and nothing else of these', got?.win32 || r.err.slice(0, 400))
      ok(only('linux', { snap: 'snap', '.var/app': '.var/app', '.cache': '.cache', '.local/share/Trash': '.local/share/Trash' }), 'on Linux, they leave ~/snap, ~/.var/app (Flatpak), ~/.cache and ~/.local/share/Trash alone, and nothing else of these', got?.linux || r.err.slice(0, 400))
      ok(only('darwin', { Library: 'Library' }), 'on a Mac, they leave ~/Library alone, and a folder named AppData or snap is yours', got?.darwin || r.err.slice(0, 400))
    }

    // MCP: the settings file's key and the mail never reach another app, even with Work a Place.
    await kit.api('/places', { path: path.join(kit.home, 'Work') })
    const t = await mcpFind({ query: 'zephyrprobe' })
    ok(/bridge:\/\/files\/Work\/plan\.md/.test(t) && !/AKIAPROBESECRET|config\.yaml/.test(t) && !t.includes(kit.home), 'MCP gets the plan (a document in a Place) by its address, never the settings file\'s key', t.slice(0, 300))
    const m = await mcpFind({ query: 'wire the money' })
    ok(!/mailprobe/.test(m), 'MCP never gets mail text', m.slice(0, 200))

    // A device sees what's indexed, never the folders it could add (only the computer adds them).
    const far = await (await fetch(`${kit.url}/api/filemap/status`, { headers: { 'x-bridge-relay': 'phone-1' } })).json()
    const near = await kit.api('/filemap/status')
    ok(far.suggested?.length === 0 && near.suggested?.length > 0 && far.fileCount === near.fileCount, 'a phone through the relay gets no suggested folders (it can\'t add them)', { far: far.suggested, near: near.suggested?.length })
    await kit.api('/filemap/folders', { remove: kit.home })
  }

  // Verify calm 1-line setup strip shows in Meetings when File Map has no folders configured
  {
    const { ctx, p, errors } = await page(b, kit.url, { mode: 'light', theme: 'sky' })
    await p.waitForSelector('.rail-nav-btn', { timeout: 15000 })
    await p.locator('.rail-nav-btn', { hasText: 'Meetings' }).first().click()
    await p.locator('.mt-row-open', { hasText: 'Acme Q4 Pricing Call' }).first().waitFor({ timeout: 10000 })
    await p.locator('.mt-row-open', { hasText: 'Acme Q4 Pricing Call' }).first().click()
    await p.locator('[data-fm-meeting-setup]').waitFor({ timeout: 8000 })
    const setupText = await p.locator('[data-fm-meeting-setup]').innerText()
    ok(setupText.includes('Set up AI File Map'), `desktop light (${which}): unconfigured meeting shows calm 1-line File Map setup link`, setupText)
    // Once: not under every other meeting, and gone for good when closed.
    const other = await kit.api('/meetings', { title: 'Another meeting', call: false })
    await kit.api(`/meetings/${other.id}/stop`, {})
    const setup = p.locator('[data-fm-meeting-setup]')
    const openIt = async (id, title) => { await p.evaluate((x) => window.dispatchEvent(new CustomEvent('bridge-open-meeting', { detail: { id: x } })), id); await until(async () => (await p.locator('.mt-title').inputValue().catch(() => '')) === title, 10000); await p.waitForTimeout(1500) }
    const first = await until(async () => ((await kit.api('/meetings')).meetings || []).find((x) => x.title === 'Acme Q4 Pricing Call')?.id, 5000)
    await openIt(other.id, 'Another meeting')
    ok(!(await setup.count()), `desktop light (${which}): the next meeting doesn't ask again`, await setup.count())
    await openIt(first, 'Acme Q4 Pricing Call')
    ok(!!(await until(() => setup.isVisible(), 8000)), `desktop light (${which}): the first still has it`)
    await setup.locator('button[aria-label="Close"]').click()
    ok(!!(await until(async () => !(await setup.count()), 3000)), `desktop light (${which}): closed, it's gone`)
    ok(withoutCutOff(errors).length === 0, `desktop light setup check (${which}): zero page errors`, errors)
    await ctx.close()
  }
} finally {
  await b.close()
  await kit.stop()
}

process.exit(done().fail ? 1 : 0)

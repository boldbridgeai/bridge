// Bridge AI's text tools (server/tools/text.js), with no browser, on real files, with stand-ins for
// what's outside Bridge AI: a Mac's helper (stand-ins/bridgetools.cjs: the words beside a file), the
// screen's picker (screencapture), the clipboard (pbcopy), the computer's voice (say) and a model
// service (stand-ins/model.mjs, which translates as "[Spanish] …").
//   Capture Text: the part of the screen picked, its words read and copied; Esc in the picker, said
//   as nothing captured; only at the computer itself, never from a phone.
//   Extract Text: a text file beside each picture or scan, its words in the job to copy.
//   Translate: Markdown a paragraph at a time with its marks kept, subtitles with their numbers and
//   timings, a Word document with its heading's style, its bold and its table kept; named for the
//   language; it says which model; a model's answer that doesn't line up, said, with no copy; with no
//   model, not offered as runnable, saying how to add one; never through the MCP server.
//   Read Aloud: a document saved as audio in the computer's voice; one with no words, said.
import fs from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import { startKit, startModel, checks, TEST, IS_MAC } from '../lib/harness.mjs'
import { wordDoc, wordParts, ballPng, textPdf } from '../lib/toolfiles.mjs'

const { ok, skip, done } = checks('tools-text')
const part = async (name, fn) => { try { await fn() } catch (e) { ok(false, `${name}: crashed: ${e.stack}`) } }
const model = await startModel('tools-text')
const helper = fs.readFileSync(path.join(TEST, 'stand-ins', 'bridgetools.cjs'), 'utf8')
const kit = await startKit('tools-text', {
  env: ({ bin }) => {
    // The helper's stand-in, run where it can find pdf-lib (the checkout's).
    const h = path.join(bin, 'bridgetools')
    fs.writeFileSync(h, `#!/bin/sh\nexec "${process.execPath}" "${path.join(TEST, 'stand-ins', 'bridgetools.cjs')}" "$@"\n`, { mode: 0o755 })
    // The screen's picker: the picture named in screen.json (or none: Esc), at the path it's given.
    const shot = path.join(bin, 'screencapture')
    fs.writeFileSync(`${shot}.cjs`, `const fs = require('fs'); const p = require('path'); const want = JSON.parse(fs.readFileSync(p.join(__dirname, 'screen.json'), 'utf8')); if (want.from) { fs.copyFileSync(want.from, process.argv.at(-1)); if (fs.existsSync(want.from + '.words')) fs.copyFileSync(want.from + '.words', process.argv.at(-1) + '.words') } process.exit(want.from ? 0 : 1)`)
    fs.writeFileSync(shot, `#!/bin/sh\nexec "${process.execPath}" "${shot}.cjs" "$@"\n`, { mode: 0o755 })
    // The clipboard: what's copied, in copied.txt.
    const copy = path.join(bin, 'pbcopy')
    fs.writeFileSync(copy, `#!/bin/sh\ncat > "${path.join(bin, 'copied.txt')}"\n`, { mode: 0o755 })
    // The computer's voice: an "audio" file at -o, saying what it read.
    const say = path.join(bin, 'say')
    fs.writeFileSync(`${say}.cjs`, `const fs = require('fs'); const a = process.argv.slice(2); fs.writeFileSync(a[a.indexOf('-o') + 1], 'AUDIO ' + fs.readFileSync(a[a.indexOf('-f') + 1], 'utf8'))`)
    fs.writeFileSync(say, `#!/bin/sh\nexec "${process.execPath}" "${say}.cjs" "$@"\n`, { mode: 0o755 })
    return { BRIDGE_TOOLS_HELPER: h, BRIDGE_SCREENCAPTURE: shot, BRIDGE_PBCOPY: copy, BRIDGE_SAY: say }
  },
})
const docs = path.join(kit.home, 'Documents')
fs.mkdirSync(docs, { recursive: true })
const D = (...p) => path.join(docs, ...p)
const at = (name) => ({ root: 'home', path: `Documents/${name}` })
async function run(tool, inputs, opts = {}, { relay = false } = {}) {
  const r = await fetch(`${kit.url}/api/tools/run`, { method: 'POST', headers: { 'content-type': 'application/json', ...(relay ? { 'x-bridge-relay': 'phone-test' } : {}) }, body: JSON.stringify({ tool, inputs, opts, wait: 30000 }) })
  let j = await r.json()
  if (!r.ok) return { refused: true, status: r.status, ...j }
  for (let i = 0; j.state === 'running' && i < 60; i++) j = await kit.api(`/tools/jobs/${j.id}?wait=1`)
  return j
}

try {
  await kit.api('/setup', { name: 'Tester' })

  await part('Capture Text', async () => {
    const pic = D('screen.png')
    await ballPng(pic)
    fs.writeFileSync(`${pic}.words`, 'Rollout plan, Q1\n40 seats in January')
    fs.writeFileSync(path.join(kit.bin, 'screen.json'), JSON.stringify({ from: pic }))
    const c = await kit.api('/tools')
    ok(c.tools.some((t) => t.id === 'text-capture' && t.files === 'none' && t.needs.includes('here')), 'Capture Text is offered, to run at the computer with no file')
    const j = await run('text-capture', [])
    ok(j.state === 'done' && j.text === 'Rollout plan, Q1\n40 seats in January' && /Copied 2 lines\./.test(j.notes.join()) && fs.readFileSync(path.join(kit.bin, 'copied.txt'), 'utf8') === j.text && !j.outputs.length, 'the part of the screen picked: its words read, copied, and shown to copy again; no file made', j)
    fs.writeFileSync(path.join(kit.bin, 'screen.json'), JSON.stringify({ from: null }))
    const esc = await run('text-capture', [])
    ok(esc.state === 'done' && /Nothing was captured\./.test(esc.notes.join()), 'Esc in the picker: nothing captured, said so', esc)
    const far = await run('text-capture', [], {}, { relay: true })
    ok(far.refused && /works at the computer itself/.test(far.error), 'from a phone: refused, it works at the computer itself', far)
  })

  await part('Extract Text', async () => {
    await ballPng(D('Receipt.png'))
    fs.writeFileSync(D('Receipt.png.words'), 'Total due: 4,200 dollars')
    await textPdf(D('Scan.pdf'), [['x']])
    fs.writeFileSync(D('Scan.pdf.words'), 'Page one words\n---\nPage two words')
    const j = await run('text-extract', [at('Receipt.png'), at('Scan.pdf')])
    ok(j.state === 'done' && j.outputs.map((o) => o.name).sort().join() === 'Receipt (text).txt,Scan (text).txt' && fs.readFileSync(D('Scan (text).txt'), 'utf8') === 'Page one words\n\nPage two words\n', 'a text file beside each, a scan\'s pages one after another', j.outputs)
    const one = await run('text-extract', [at('Receipt.png')])
    ok(one.text === 'Total due: 4,200 dollars', 'one file: its words in the job too, to copy', one.text)
    fs.writeFileSync(D('Blank.png.words'), '')
    await ballPng(D('Blank.png'))
    const blank = await run('text-extract', [at('Blank.png')])
    ok(blank.state === 'done' && !blank.outputs.length && /No words could be read in Blank\.png\./.test(blank.notes.join()), 'nothing to read: said, no file', blank)
  })

  await part('Translate, no model yet', async () => {
    const c = await kit.api('/tools')
    const t = c.tools.find((x) => x.id === 'text-translate')
    ok(t && t.note?.blocked && /model/i.test(t.note.text) && /Model Providers/.test(`${t.note.text} ${t.note.fix}`), 'with no model to translate with: offered, saying there\'s none and how to add one', t?.note)
    fs.writeFileSync(D('Notes.md'), '# Plan\n\nShip it.')
    const j = await run('text-translate', [at('Notes.md')], { to: 'es' })
    ok(j.refused && /model/i.test(j.error), 'and run anyway, refused saying why', j)
  })

  await kit.api('/providers/openai', { values: { OPENAI_API_KEY: 'sk-test', OPENAI_BASE_URL: `${model.url}/v1` } }, 'PUT')
  await part('Translate', async () => {
    const c = await kit.api('/tools')
    const t = c.tools.find((x) => x.id === 'text-translate')
    ok(t && !t.note?.blocked && /words go to .+ to be translated; the file stays here/.test(t.note?.text || ''), 'with a model: it says the words go to it, the file stays', t?.note)
    fs.writeFileSync(D('Plan.md'), '# Launch plan\n\nWe ship in **March**.\n\n- Tell sales\n- Tell support\n')
    const md = await run('text-translate', [at('Plan.md')], { to: 'es' })
    const out = fs.readFileSync(D('Plan (Spanish).md'), 'utf8')
    ok(md.state === 'done' && md.outputs[0].name === 'Plan (Spanish).md' && out === '[Spanish] # Launch plan\n\n[Spanish] We ship in **March**.\n\n[Spanish] - Tell sales\n- Tell support\n', 'Markdown: a paragraph at a time, its marks and blank lines kept, named for the language', out)
    ok(/Translated into Spanish by .+\./.test(md.notes.join()) && model.asked(/Launch plan/).length > 0, 'it says which model translated it', md.notes)
    fs.writeFileSync(D('Talk.srt'), '1\n00:00:01,000 --> 00:00:03,000\nHello everyone\n\n2\n00:00:04,000 --> 00:00:06,500\nWelcome to the launch\n')
    const srt = await run('text-translate', [at('Talk.srt')], { to: 'es' })
    ok(srt.state === 'done' && fs.readFileSync(D('Talk (Spanish).srt'), 'utf8') === '1\n00:00:01,000 --> 00:00:03,000\n[Spanish] Hello everyone\n\n2\n00:00:04,000 --> 00:00:06,500\n[Spanish] Welcome to the launch\n', 'subtitles: each cue\'s words, its number and timing as they were', fs.existsSync(D('Talk (Spanish).srt')) ? fs.readFileSync(D('Talk (Spanish).srt'), 'utf8') : srt)
    await wordDoc(D('Report.docx'))
    const doc = await run('text-translate', [at('Report.docx')], { to: 'es' })
    const before = await wordParts(D('Report.docx'))
    const after = await wordParts(D('Report (Spanish).docx'))
    ok(doc.state === 'done' && after.paras.join('|') === '[Spanish] Quarterly report|[Spanish] The team shipped the new onboarding.|[Spanish] Revenue grew by twelve percent.|2026' && after.styles.join() === before.styles.join() && after.bold === before.bold && after.table, 'a Word document: each paragraph translated in place, its heading\'s style, its bold and its table kept, a number left as it is', after)
    const zip = await JSZip.loadAsync(fs.readFileSync(D('Report (Spanish).docx')))
    ok(!!zip.file('[Content_Types].xml') && !!zip.file('_rels/.rels'), 'and still a Word document (its parts all there)')
    fs.writeFileSync(D('Odd.md'), 'MISALIGN one\n\nand two')
    const odd = await run('text-translate', [at('Odd.md')], { to: 'es' })
    ok(odd.state === 'failed' && /didn't line up with the document, so no copy was made/.test(odd.error.why) && /Which Model Does What/.test(odd.error.fix) && !fs.existsSync(D('Odd (Spanish).md')), 'a model\'s answer that doesn\'t line up: said, with what to do, and no copy', odd.error)
    const none = await run('text-translate', [at('Plan.md')], {})
    ok(none.refused && /Language is needed/.test(none.error), 'no language picked: refused before it starts', none)
    const odd2 = await run('text-translate', [at('Plan.md')], { to: '../../Escaped' })
    ok(odd2.refused && /Language is needed/.test(odd2.error) && !fs.existsSync(path.join(kit.home, 'Escaped).md')), 'a "language" that isn\'t one (a path, say): refused, nothing written anywhere', odd2)
    const pdf = await run('text-translate', [at('Scan.pdf')], { to: 'es' })
    ok(pdf.refused && /can't take Scan\.pdf/.test(pdf.error), 'a PDF: not a kind it translates, said', pdf)
  })

  await part('Read Aloud', async () => {
    if (!IS_MAC) return skip('Read Aloud in the computer\'s own voice', 'a Mac\'s say is stood in for here')
    const c = await kit.api('/tools')
    const t = c.tools.find((x) => x.id === 'text-speak')
    ok(t && t.opts[0].choices.some(([v, l]) => v === 'system' && /This Mac's voice/.test(l)), 'Read Aloud: the Mac\'s own voice offered (the natural voice once it\'s downloaded)', t?.opts)
    fs.writeFileSync(D('Memo.md'), '# Board memo\n\nRevenue grew. We hire two people.')
    const j = await run('text-speak', [at('Memo.md')], { voice: 'system' })
    ok(j.state === 'done' && j.outputs[0].name === 'Memo (read aloud).m4a' && /^AUDIO .*Revenue grew\. We hire two people\./s.test(fs.readFileSync(D('Memo (read aloud).m4a'), 'utf8')), 'a document saved as audio, read from its words', j.outputs)
    fs.writeFileSync(D('Empty.txt'), '   ')
    const empty = await run('text-speak', [at('Empty.txt')], { voice: 'system' })
    ok(empty.state === 'failed' && /has no words to read/.test(empty.error.why), 'one with no words: said', empty.error)
  })
} catch (e) {
  ok(false, `crashed: ${e.stack}`)
  console.log(kit.log().slice(-3000))
} finally { kit.stop() }
model.stop()
process.exit(done().fail ? 1 : 0)

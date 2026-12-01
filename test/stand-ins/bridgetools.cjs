// A stand-in for native/bridgetools (a Mac's Vision and PDFKit for Bridge AI's tools), so a test
// can show and run the tools that need it anywhere, and at once: what it "reads" in a file is the
// words in <file>.words beside it (else "Words in <name>"), a page at a time between lines of ---.
//   text <file>, overlay <in.pdf> <out.pdf>, redact <in.pdf> <dir> (nothing matches), cutout <in>
//   <out.png> (a copy), faces <in> <out> (one face, a copy); each answers as the real one does.
const fs = require('node:fs')
const path = require('node:path')
const [cmd, input, output] = process.argv.slice(2)
const fail = (m) => { process.stderr.write(`${m}\n`); process.exit(1) }
const pagesOf = (file) => {
  const side = `${file}.words`
  return fs.existsSync(side) ? fs.readFileSync(side, 'utf8').split(/\n---\n/) : [`Words in ${path.basename(file)}`]
}
;(async () => {
  if (!input || !fs.existsSync(input)) fail('This file couldn\'t be opened.')
  if (cmd === 'text') return console.log(JSON.stringify({ pages: pagesOf(input) }))
  if (cmd === 'overlay') {
    const { PDFDocument } = require('pdf-lib')
    const doc = await PDFDocument.load(fs.readFileSync(input))
    const out = await PDFDocument.create()
    for (const p of doc.getPages()) out.addPage([p.getWidth(), p.getHeight()])
    fs.writeFileSync(output, await out.save())
    return console.log(JSON.stringify({ pages: doc.getPages().map((_, i) => ({ page: i + 1, lines: 1 })), read: doc.getPageCount() }))
  }
  if (cmd === 'redact') { fs.readFileSync(0); return console.log(JSON.stringify({ pages: [] })) }
  if (cmd === 'cutout') { fs.copyFileSync(input, output); return console.log('{"ok":true}') }
  if (cmd === 'faces') { fs.copyFileSync(input, output); return console.log('{"faces":1}') }
  fail('usage: bridgetools text|overlay|redact|cutout|faces <file> [out]')
})().catch((e) => fail(e.message))

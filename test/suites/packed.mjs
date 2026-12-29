// Every file of desktop/ the app's main process and its pages' preloads load is in the packed app.
// electron-builder packs only what desktop/package.json lists (build.files), and the app started from
// its source has them all: a file left off the list is noticed only when the built app won't open
// ("Cannot find module './talkcard.js'", a window from Electron and no Bridge AI).
import fs from 'node:fs'
import path from 'node:path'
import { checks, ROOT } from '../lib/harness.mjs'

const { ok, done } = checks('packed')
const DIR = path.join(ROOT, 'desktop')
const pkg = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8'))
const files = pkg.build.files.filter((f) => typeof f === 'string')
const asRule = (f) => new RegExp(`^${f.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/\*/g, '\u0001').replace(/\*\*/g, '\u0001').replace(/\*/g, '[^/]*').replace(/\u0001/g, '.*')}$`)
const packed = (f) => files.some((x) => !x.startsWith('!') && asRule(x).test(f)) && !files.some((x) => x.startsWith('!') && asRule(x.slice(1)).test(f))

// What a file loads of desktop/: require('./x.js'), import('./x.js'), and a file named to
// path.join(__dirname, 'x.js') (a preload, a page).
const loads = (f) => {
  const s = fs.readFileSync(path.join(DIR, f), 'utf8').replace(/^\s*\/\/.*$/gm, '')
  const out = [...s.matchAll(/(?:require|import)\(\s*['"]\.\/([\w./-]+)['"]\s*\)/g), ...s.matchAll(/path\.join\(__dirname,\s*['"]([\w.-]+\.(?:js|cjs|mjs|html))['"]\)/g)].map((m) => m[1])
  return out.map((x) => [x, `${x}.js`].find((y) => fs.existsSync(path.join(DIR, y)) && fs.statSync(path.join(DIR, y)).isFile())).filter(Boolean)
}
const seen = new Map() // the file, and what loads it
const walk = (f, by) => { if (seen.has(f)) return; seen.set(f, by); if (/\.(js|cjs|mjs)$/.test(f)) for (const x of loads(f)) walk(x, f) }
walk(pkg.main, '')
ok(seen.size > 20, 'the app\'s own files are found from its first one', seen.size)
ok(![...seen.keys()].some((f) => !packed(f)), 'each file the app loads is in the packed app (desktop/package.json › build.files)', [...seen].filter(([f]) => !packed(f)).map(([f, by]) => `${f}, loaded by ${by}`))
ok(files.filter((f) => /^[\w.-]+\.js$/.test(f)).every((f) => fs.existsSync(path.join(DIR, f))), 'and each file listed there is there', files.filter((f) => /^[\w.-]+\.js$/.test(f) && !fs.existsSync(path.join(DIR, f))))
done()

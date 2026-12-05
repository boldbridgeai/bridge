// Builds main.js, the file Obsidian loads: src/ and the note settling Bridge AI's Save shares with
// it (shared/notesync.js), in one CommonJS file. Obsidian's own module, and Node's, come from
// Obsidian. `npm run build` once; `npm run dev` builds again on each change.
import esbuild from 'esbuild'

const watch = process.argv[2] === 'watch'
const ctx = await esbuild.context({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: 'es2021',
  external: ['obsidian', 'electron'],
  outfile: 'main.js',
  logLevel: 'info',
  sourcemap: watch ? 'inline' : false,
  banner: { js: '/* Bridge AI Sync for Obsidian (Apache-2.0). Built from src/ with esbuild: see README.md. */' },
})
if (watch) await ctx.watch()
else { await ctx.rebuild(); await ctx.dispose() }

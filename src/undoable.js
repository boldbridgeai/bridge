import { api } from './api.js'
import { did } from './undo.js'

// Something taken off a list, or cleared, that isn't deleted (what is waits in Recently Deleted:
// trash/kept.js): done, said in the note with Undo, and for ⌘Z. run(): does it, and gives the server's
// answer, with the key that puts it back (undo: server/undoonce.js). text and back: what's said now, and
// once it's back (or back(answer): what to say of it, when that depends on what came back). changed(back): what to look at again. ask(path, body): the way to the computer it's on,
// when that's another one. A Bridge AI from before this one gives no key: said, with nothing to undo.
export async function undoable(run, { text, back, changed = () => {}, ask = (path, body) => api(path, { method: 'POST', body }) }) {
  let r = await run()
  await changed(false)
  did({
    text,
    back: typeof back === 'string' ? back : '',
    ...(r?.undo ? {
      undo: async () => { const got = await ask('/undo', { key: r.undo }); await changed(true); return typeof back === 'function' ? back(got) : undefined },
      redo: async () => { r = await run(); await changed(false) },
    } : {}),
  })
  return r
}

// Several at once, each maybe on another computer: keys [[item, key, ask]], those that gave one. One
// whose key is no good any more doesn't keep the others from coming back: changed(those that did).
export function undoableAll(keys, { text, back, changed = () => {} }) {
  did({
    text,
    back,
    undo: async () => {
      let failed = null
      const done = []
      for (const [it, key, ask] of keys) try { await ask('/undo', { key }); done.push(it) } catch (e) { failed = e }
      if (done.length) await changed(done)
      if (failed) throw failed
    },
  })
}

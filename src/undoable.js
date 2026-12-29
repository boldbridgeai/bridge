import { api } from './api.js'
import { did } from './undo.js'

// Something taken off a list, or cleared, that isn't deleted (what is waits in Recently Deleted:
// trash/kept.js): done, said in the note with Undo, and for ⌘Z. run(): does it, and gives the server's
// answer, with the key that puts it back (undo: server/undoonce.js). text and back: what's said now, and
// once it's back. changed(back): what to look at again. ask(path, body): the way to the computer it's on,
// when that's another one. A Bridge AI from before this one gives no key: said, with nothing to undo.
export async function undoable(run, { text, back, changed = () => {}, ask = (path, body) => api(path, { method: 'POST', body }) }) {
  let r = await run()
  await changed(false)
  did({
    text,
    back,
    ...(r?.undo ? {
      undo: async () => { await ask('/undo', { key: r.undo }); await changed(true) },
      redo: async () => { r = await run(); await changed(false) },
    } : {}),
  })
  return r
}

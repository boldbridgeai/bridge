// A meeting is recording, and what was just chosen in the app itself (Reload, Quit, Restart, closing
// the window it records in) would stop it: asked first, in a dialog of the app's. Keeping it, or
// waiting until it ends, is what Return and Escape take; going ahead stops the meeting as Stop does,
// so everything recorded is there, and then does it. (Update and Reload in the page ask there:
// src/components/meetings/first.jsx.)
//
// create({ box, look, stop, every, wait }):
//   box(options)  Electron's dialog.showMessageBox, over the window in front when there is one
//   look(what)    the meeting `what` would stop: { title } or null
//   stop(m)       that meeting stopped, its sound sent
// first(what, run): run() at once with nothing recording, else asked: true once run() has been,
// 'later' when it waits for the meeting to end, false when it isn't done.
const SAYS = {
  reload: { does: 'Reloading', now: 'Stop and Reload' },
  close: { does: 'Closing this window', now: 'Stop and Close' },
  quit: { does: 'Quitting Bridge AI', now: 'Stop and Quit', later: 'Quit When It Ends' },
  'quit-all': { does: 'Quitting Bridge AI', now: 'Stop and Quit', later: 'Quit When It Ends' },
  restart: { does: 'Restarting Bridge AI', now: 'Stop and Restart', later: 'Restart When It Ends', waits: true },
  update: { does: 'Updating', now: 'Stop and Update', later: 'Update When It Ends', waits: true },
}
const KEEP = 'Keep Recording'
// The dialog, and what each of its buttons is. Waiting comes first where what was chosen is still
// wanted then (a restart, an update); keeping the recording where it's likely a slip (⌘Q, ⌘R).
function question(what, title) {
  const s = SAYS[what]
  const picks = s.waits ? [['later', s.later], ['now', s.now], ['keep', 'Cancel']] : [['keep', KEEP], ...(s.later ? [['later', s.later]] : []), ['now', s.now]]
  return {
    picks: picks.map(([k]) => k),
    options: {
      type: 'warning', message: 'A meeting is recording',
      detail: `${title ? `"${title.length > 120 ? `${title.slice(0, 119)}…` : title}" is still recording. ` : ''}${s.does} stops the recording. Everything recorded so far is kept.`,
      buttons: picks.map(([, l]) => l), defaultId: 0, cancelId: picks.findIndex(([k]) => k === 'keep'), noLink: true,
    },
  }
}

function create({ box, look, stop, every = 5000, wait = 10_000 }) {
  let asking = null // the question on the screen now
  let later = null // { what, timer }: what's done once the meeting ends
  const ask = async (what, m) => {
    const q = question(what, m?.title || null)
    const r = await box(q.options)
    return q.picks[r?.response] || 'keep'
  }
  const pause = (ms) => new Promise((r) => setTimeout(r, ms))
  function whenItEnds(what, run) {
    clearInterval(later?.timer)
    const mine = { what, timer: null }
    later = mine
    mine.timer = setInterval(async () => {
      if (await look(what).catch(() => null) || later !== mine) return
      clearInterval(mine.timer)
      later = null
      Promise.resolve(run()).catch(() => {})
    }, every)
    mine.timer.unref?.()
  }
  // (One question at a time: ⌘Q pressed again while it's asked is that same question.)
  function first(what, run) {
    asking ||= once(what, run).finally(() => { asking = null })
    return asking
  }
  async function once(what, run) {
    const m = await look(what).catch(() => null)
    if (m) {
      const a = await ask(what, m)
      if (a === 'keep') { if (later?.what === what) { clearInterval(later.timer); later = null } return false }
      if (a === 'later') { whenItEnds(what, run); return 'later' }
      await stop(m)
      for (const end = Date.now() + wait; Date.now() < end && await look(what).catch(() => null);) await pause(200)
    }
    await run()
    return true
  }
  return { first, ask, waiting: () => later?.what || null }
}

module.exports = { create, question }

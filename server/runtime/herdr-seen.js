// Which conversation is in each herdr pane: what herdr reports, but for one Bridge AI followed or
// changed itself (set), until herdr reports another: the agent there is a new one, or herdr has heard
// of the move too.
export function makeSeen(clock = Date.now) {
  const reported = new Map() // pane -> { id, at (ms, when herdr first reported it there) }
  const followed = new Map() // pane -> { id, from (what herdr reported then) }
  return {
    // herdr reports this one: the one it's in.
    now(pane, id) {
      const r = reported.get(pane)
      if (!r || r.id !== (id ?? null)) reported.set(pane, { id: id ?? null, at: clock() })
      const f = followed.get(pane)
      if (f && f.from !== (id ?? null)) { followed.delete(pane); return id }
      return f ? f.id : id
    },
    set(pane, id) { followed.set(pane, { id, from: reported.get(pane)?.id ?? null }) },
    // For whosechat.js: a terminal can have had another agent before, so only what was sent since herdr
    // first reported this conversation there is this one's; with none reported, nothing says which is.
    whence(pane) { const r = reported.get(pane); return r?.id ? { startedAt: r.at, exact: true, left: null, submittedAt: 0, given: false } : null },
  }
}

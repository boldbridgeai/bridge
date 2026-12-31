// How an agent stands wherever it's shown or told of: one whose turn is over while something it started
// still runs (still: server/still.js) is at work until that's over too, then it's done, once. Its status
// stays as it is (it takes a message meanwhile, as any agent at its prompt does).
export const standing = (a) => (a?.still && (a.status === 'done' || a.status === 'idle') ? 'working' : a?.status)

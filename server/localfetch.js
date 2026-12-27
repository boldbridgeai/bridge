// A request of http's, with its connection's own errors heard. One that's answered before all of it was
// sent (an upload that's turned down) has its answer, and Node tells the break that follows to the
// connection alone: with nobody listening there, it would stop the server.
const heard = new WeakSet()
export const heardOut = (req) => req.on('socket', (s) => { if (!heard.has(s)) { heard.add(s); s.on('error', () => {}) } })

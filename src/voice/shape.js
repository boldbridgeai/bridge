// The Talk card's shape (Shape.jsx): one soft body, told apart by its form in each state, and moving from one to the
// next. A ring, open to you, while it listens; gathered small and turning over while it thinks; a full body with two
// softer ones round it while it speaks; crossed out when it's muted; parted in two when it's paused.
//
// It moves with the real sound (levels.js): quick to rise and slow to fall, the softer bodies later than the first, so
// it reads as breath and not as a meter. Only numbers and paths here, no page: shape(state) gives a body to step().
const N = 36 // points round it: as many as a curve this small needs

// size: of half the box. hole: how thick its ring is, less than 1 (0: full). lobes: how three-cornered it is, turning
// at spin. alive: how uneven its edge is by itself; up: how much of the sound it takes. near and far: the two softer
// bodies, soft: how much of them shows. cut: a gap across it, at turn (in turns of the circle). bar: a line in that gap.
const FORMS = {
  ready: { size: .46, hole: 0, lobes: 0, spin: 0, alive: 0, up: 0, near: .46, far: .46, soft: 0, cut: 0, turn: .125, bar: 0 },
  listening: { size: .56, hole: .8, lobes: 0, spin: 0, alive: .012, up: 1, near: .68, far: .68, soft: .7, cut: 0, turn: .125, bar: 0 },
  thinking: { size: .36, hole: 0, lobes: .1, spin: 1.8, alive: 0, up: 0, near: .54, far: .54, soft: .7, cut: 0, turn: .125, bar: 0 },
  speaking: { size: .5, hole: 0, lobes: 0, spin: 0, alive: .018, up: 1, near: .64, far: .76, soft: 1, cut: 0, turn: .125, bar: 0 },
  muted: { size: .52, hole: .8, lobes: 0, spin: 0, alive: 0, up: 0, near: .52, far: .52, soft: 0, cut: .17, turn: .125, bar: 1 },
  paused: { size: .52, hole: 0, lobes: 0, spin: 0, alive: 0, up: 0, near: .52, far: .52, soft: 0, cut: .24, turn: .25, bar: 0 },
}
// The others are one of these: no microphone, no computer and over are crossed out; a moment's drop waits, as opening
// does, as a ring that isn't open to you yet.
const AS = { opening: 'listening', away: 'listening', lost: 'muted', far: 'muted', ended: 'muted', error: 'muted' }
export const formOf = (state) => AS[state] || (FORMS[state] ? state : 'ready')
// Whether it moves by itself, and so is drawn again and again; the others are drawn till they've come to rest.
export const moves = (state) => ['listening', 'speaking', 'thinking'].includes(state)

// A closed curve round the middle, r points out, each harmonic [corners, how much, where] added to it.
function curve(r, harm) {
  const x = [], y = []
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2
    let k = 1
    for (const [n, much, at] of harm) k += much * Math.cos(n * a + at)
    x.push(r * k * Math.cos(a)); y.push(r * k * Math.sin(a))
  }
  const f = (v) => Math.round(v * 100) / 100
  let d = `M${f(x[0])} ${f(y[0])}`
  for (let i = 0; i < N; i++) {
    const p = (i + N - 1) % N, n = (i + 1) % N, m = (i + 2) % N
    d += `C${f(x[i] + (x[n] - x[p]) / 6)} ${f(y[i] + (y[n] - y[p]) / 6)} ${f(x[n] - (x[m] - x[i]) / 6)} ${f(y[n] - (y[m] - y[i]) / 6)} ${f(x[n])} ${f(y[n])}`
  }
  return `${d}Z`
}
const toward = (dt, speed) => 1 - Math.exp(-dt * speed)

// One, in a box 100 across with its middle at 0,0. step(dt seconds, loud 0 to 1): what to draw now: { core, near, far
// (paths), soft (how much of the softer two shows), cut (the gap's width), line ([x, y] half of it), bar (how much of the
// line across shows) }. still(): as it is at rest in this state, for less motion. rest(): whether it has come to rest.
export function shape(first = 'ready') {
  let to = FORMS[formOf(first)]
  const p = { ...to }
  let t = 0, turned = 0
  let loud = 0, late = 0, later = 0 // the sound, as the body has it, and the two round it
  const draw = () => {
    const l = loud * p.up, l1 = late * p.up, l2 = later * p.up
    const alive = p.alive + l * .024
    const edge = [[2, alive, t * 1.3], [3, alive * .55, 1.1 - t * 1.7], [5, alive * .25, 2.2 + t * 2.3], [3, p.lobes, turned * 3]]
    const R = 50 * (p.size + l * .13)
    const a = p.turn * Math.PI * 2
    const round = (at, k) => [[2, alive * 1.3, at - t * .9], [3, alive, 2 + at + t * 1.2], [3, p.lobes * k, turned * 3 - .5]]
    return {
      core: curve(R, edge) + (p.hole > .02 ? curve(Math.max(0, R - 28 * (1 - p.hole)), edge) : ''),
      near: curve(50 * (p.near + l1 * .16), round(.7, .7)), far: curve(50 * (p.far + l2 * .2), round(2.1, .5)),
      soft: p.soft, cut: p.cut * 50, line: [Math.cos(a) * 50 * (p.size + .14), Math.sin(a) * 50 * (p.size + .14)], bar: p.bar, reach: p.size / (p.size + .14),
    }
  }
  return {
    set(state) { to = FORMS[formOf(state)] },
    step(dt, sound = 0) {
      const d = Math.min(dt, .1) // (a page that was away: on from where it was)
      t += d
      const want = to.up ? Math.max(0, Math.min(1, sound)) : 0
      loud += (want - loud) * toward(d, want > loud ? 12 : 4.5)
      late += (loud - late) * toward(d, 8)
      later += (late - later) * toward(d, 5)
      for (const k in p) p[k] += (to[k] - p[k]) * toward(d, 9)
      turned += p.spin * d
      return draw()
    },
    still() { Object.assign(p, to); t = 0; turned = 0; loud = late = later = to.up ? .35 : 0; return draw() },
    rest: () => loud < .004 && later < .004 && Object.keys(to).every((k) => Math.abs(p[k] - to[k]) < .004),
  }
}

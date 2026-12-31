// The Talk card's wave (Shape.jsx): dictation's line of bars (dictation/Pill.jsx Wave), grown for a conversation, so
// talking looks the same wherever you talk. While it listens the bars are your voice, the newest on the right, going
// left, as dictation's do; while it speaks they are its own, out from the middle to both sides; while it thinks they
// rock gently in a wave. Muted, they lie down as a row of dots; paused, two of them stand in the middle.
//
// It moves with the real sound (levels.js): each bar quick to rise and slower to fall, so it reads as a voice and not as
// a meter. Only numbers and a path here, no page: shape(state) gives a wave to step().
export const BARS = 27 // as many as it ever has; span says how many of them show, the others gone from its two ends
const MID = (BARS - 1) / 2
const PAST = 40 // how much of the sound is kept, a TICK each
const TICK = .06

// Each state's bars, i from the middle, at t seconds, with what has been heard, newest first: 0 (a dot) to 1.
const near = (past, k) => { const a = Math.floor(k), f = k - a; return (past[a] || 0) * (1 - f) + (past[a + 1] || 0) * f }
// (Not every bar takes the same of it, or a steady voice would be a block.)
const own = (i) => .86 + .14 * Math.sin(i * 2.4 + .8)
const breath = (i, t) => .035 * (1 + Math.sin(t * 2.1 - i * .55))
// (While it listens it's never quite still, so you see it does; while it speaks it moves with what's heard and nothing
// else.)
// (Lower towards its two ends, so it fades out there and isn't cut off.)
const ends = (i, half) => Math.min(1, .3 + .7 * (half + 1 - Math.abs(i)) / Math.min(5, half + 1))
const FORMS = {
  ready: () => 0,
  listening: (i, t, past, half) => Math.max(breath(i, t), near(past, Math.max(0, half - i)) * own(i) * ends(i, half)),
  speaking: (i, t, past, half) => { const far = Math.abs(i); return near(past, far * .7) * own(far) * (1 - .7 * (far / (half + 1)) ** 2) },
  thinking: (i, t) => .2 * (1 - Math.cos(t * 5.2 - i * .42)),
  muted: () => 0,
  paused: (i) => (Math.abs(i) === 1 ? .62 : 0),
}
// With less motion, one still form of each.
const STILL = {
  ...FORMS,
  listening: (i, t, past, half) => .5 * Math.abs(Math.sin(i * 1.9 + 1)) * ends(i, half),
  speaking: (i, t, past, half) => .85 * own(Math.abs(i) * 1.7) * Math.max(.1, 1 - (Math.abs(i) / (half + 1)) ** 1.4),
  thinking: (i) => .2 * (1 - Math.cos(i * .8)),
}
// The others are one of these: no microphone, no computer and over lie down as muted does; a moment's drop waits, as
// opening does, as a wave with nothing in it yet.
const AS = { opening: 'ready', away: 'ready', lost: 'muted', far: 'muted', ended: 'muted', error: 'muted' }
export const formOf = (state) => AS[state] || (FORMS[state] ? state : 'ready')
// Whether it moves by itself, and so is drawn again and again; the others are drawn till they've come to rest.
export const moves = (state) => ['listening', 'speaking', 'thinking'].includes(state)

const f2 = (v) => Math.round(v * 100) / 100
const toward = (dt, speed) => 1 - Math.exp(-dt * speed)

// One, its middle at 0,0: bars `wide` across, `gap` from one to the next, `tall` at most. span: how many of them show.
// step(dt seconds, loud 0 to 1): what to draw now, { d (a path), bars (each one's height, 0 to 1, from the left) }.
// size(span, tall): more or fewer of them, taller or lower, from here on. still(): as it is at rest in this state, for
// less motion. rest(): whether it has come to rest.
export function shape(first = 'ready', { span = BARS, tall = 44, wide = 3, gap = 5.5 } = {}) {
  let state = formOf(first)
  let to = { span, tall }
  const now = { span, tall }
  const past = Array(PAST).fill(0)
  const bars = Array(BARS).fill(0)
  let t = 0, due = 0, most = 0
  const draw = () => {
    let d = ''
    const half = now.span / 2
    for (let n = 0; n < BARS; n++) {
      // (The ones at its ends come and go by their size. With nothing in it, a bar is a dot.)
      const k = Math.max(0, Math.min(1, half - Math.abs(n - MID) + .5))
      if (k < .03) continue
      const w = wide * k, h = w + Math.max(0, now.tall * k - w) * bars[n], r = w / 2
      const x = f2((n - MID) * gap - r), y = f2(-h / 2 + r), v = f2(h - w)
      d += `M${x} ${y}a${f2(r)} ${f2(r)} 0 0 1 ${f2(w)} 0v${v}a${f2(r)} ${f2(r)} 0 0 1 ${f2(-w)} 0z`
    }
    return { d: d || 'M0 0', bars: bars.slice() }
  }
  const half = () => (to.span - 1) / 2
  return {
    set(s) { const was = state; state = formOf(s); if (was !== state) { past.fill(0); due = 0; most = 0 } },
    size(s, h) { to = { span: s, tall: h } },
    step(dt, sound = 0) {
      const d = Math.min(dt, .1) // (a page that was away: on from where it was)
      t += d
      // (A quiet voice shows too: the square root of it, as dictation's bars are.)
      most = Math.max(most, moves(state) ? Math.sqrt(Math.max(0, Math.min(1, sound))) : 0)
      // (The newest bar follows the sound at once; what it was goes on to the next each tick.)
      past[0] = Math.max(most, past[0] * (1 - toward(d, 9)))
      due += d
      while (due >= TICK) { due -= TICK; past.pop(); past.splice(1, 0, past[0]); most = 0 }
      for (let n = 0; n < BARS; n++) {
        const want = Math.min(1, FORMS[state](n - MID, t, past, half()))
        bars[n] += (want - bars[n]) * toward(d, want > bars[n] ? 22 : 10)
      }
      for (const k in now) now[k] += (to[k] - now[k]) * toward(d, 9)
      return draw()
    },
    still() { Object.assign(now, to); t = 0; past.fill(0); for (let n = 0; n < BARS; n++) bars[n] = STILL[state](n - MID, 0, past, half()); return draw() },
    rest: () => !moves(state) && bars.every((v, n) => Math.abs(v - FORMS[state](n - MID, t, past, half())) < .004) && Object.keys(to).every((k) => Math.abs(now[k] - to[k]) < .05),
  }
}

// Of lists this long, how many of each to show so that about most show in all: in turn from each, so
// a short list is whole and a long one takes the room that's left. The rest fold under a count.
export const IN_VIEW = 12
export function inView(counts, most = IN_VIEW) {
  const out = counts.map(() => 0)
  let n = Math.min(most, counts.reduce((a, b) => a + b, 0))
  while (n > 0) for (let i = 0; i < counts.length && n > 0; i++) if (out[i] < counts[i]) { out[i]++; n-- }
  return out
}

// A signature or initials typed rather than drawn (Studio's pad, Type, and the phone's): the styles
// there are, each a font bundled with the app (src/components/studio/pdf/fonts, the Latin letters
// only, each with its licence beside it), and what may be typed. The same for the pad here, the
// phone's pad, and the server, which takes a typed answer from a phone (signphone.js) only in one of
// these styles. Kept as a drawn one is: a picture of it (ink.js), so placing it, the signing record
// and asking that it's you are the same either way.
export const TYPE_STYLES = [
  { id: 'great-vibes', name: 'Great Vibes' },
  { id: 'satisfy', name: 'Satisfy' },
  { id: 'allura', name: 'Allura' },
  { id: 'ms-madi', name: 'Ms Madi' },
  { id: 'caveat', name: 'Caveat' },
  { id: 'homemade-apple', name: 'Homemade Apple' },
]
export const TYPE_IDS = TYPE_STYLES.map((s) => s.id)
// How long a name or initials may be, in letters.
export const TYPE_MAX = { signature: 60, initials: 6 }

// What was typed, tidied: one line, no control or direction marks, spaces closed up, no longer
// than it may be. '' when there's nothing.
export function cleanTyped(text, what = 'signature') {
  const s = String(text ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim()
  return Array.from(s).slice(0, TYPE_MAX[what] || TYPE_MAX.signature).join('').trim()
}

// Initials from a name: each word's first letter, as a capital, three at most ("Ada King Lovelace"
// is AKL).
export const initialsOf = (name) => cleanTyped(name).split(' ').filter(Boolean).map((w) => Array.from(w)[0].toLocaleUpperCase()).slice(0, 3).join('')

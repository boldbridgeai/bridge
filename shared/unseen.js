// Characters that don't show as they are, in what an agent asks you to allow: ones that turn the text
// around (a command could read in another order than it runs), ones that show nothing or only a space,
// and control characters. Shown as their codes (⟨U+202E⟩), and a small view takes no Yes under them
// (server/notify.js question). Not the ones that belong to an emoji, nor the no-break space and the wide
// space of Japanese, which show as the spaces they are.
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u1680\u17b4\u17b5\u180b-\u180f\u2000-\u200f\u2028-\u202f\u205f-\u206f\u2800\u3164\ufe00-\ufe0f\ufeff\uffa0\ufff0-\uffff\u{1d173}-\u{1d17a}\u{e0000}-\u{e0fff}]/gu
const EMOJI = /\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?(?:\u200d\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?)*/gu
const code = (c) => `⟨U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟩`

export function shown(text) {
  const s = String(text ?? '')
  let out = '', at = 0
  for (const m of s.matchAll(EMOJI)) { out += s.slice(at, m.index).replace(HIDDEN, code) + m[0]; at = m.index + m[0].length }
  return out + s.slice(at).replace(HIDDEN, code)
}
export const hasUnseen = (text) => shown(text) !== String(text ?? '')

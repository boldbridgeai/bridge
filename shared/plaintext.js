// Text from someone else (an issue, a review comment, a CI log, an email's subject) on its way to an
// agent: what it says, without what can't be seen. One set, used wherever that text goes
// (server/issues.js, server/runtime/spawn.js forCommandLine), so a character left out of one isn't
// let through by another.
// Taken out: control characters but tab and line feed (C0 and C1: a log's ESC [ Z would be Shift+Tab
// to an agent's terminal, its Ctrl-C a stop), and the invisible ones: soft hyphen, the Arabic letter
// mark, the Mongolian vowel separator, zero-width spaces and joiners, left-to-right and right-to-left
// marks, line and paragraph separators, the embeddings and overrides, word joiner and the invisible
// operators, the isolates, the byte order mark, and Unicode's tag characters (U+E0000 to U+E007F,
// text a model reads that nobody sees). Line endings become \n.
// eslint-disable-next-line no-control-regex
export const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/gu
export const plainText = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(INVISIBLE, '')

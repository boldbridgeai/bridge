// How a deck's Markdown is drawn, for the page that shows it (src/components/studio/deck.js) and the
// server that reads what one asks for before it's kept (server/studio.js withoutPictures): the same, so
// what's checked is what's shown. (An emoji stays the character it is: Marp's own way is a picture of it
// from the web.)
export const DRAWN = { html: false, inlineSVG: true, script: false, math: false, emoji: { shortcode: true, unicode: false } }

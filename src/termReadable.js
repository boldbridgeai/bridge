// How a terminal's text is drawn so it reads well (Terminal.jsx, LiveShell.jsx). On a canvas its
// letters come out thinner than in a Mac's own Terminal, and an agent's dim gray (Claude Code's tool
// output, hints and status line) faded into the dark background: a little more weight, and every
// color kept at a contrast of 4.5 to 1 or more against the background (what's asked of text on the
// web), lightened only as far as that needs.
export const READABLE = { fontWeight: 500, fontWeightBold: 700, minimumContrastRatio: 4.5 }

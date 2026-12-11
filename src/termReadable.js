// How a terminal's text is drawn so it reads well (Terminal.jsx, LiveShell.jsx, Terminals.jsx).
// On a canvas its letters come out thinner than in a Mac's own Terminal, and xterm.js halves
// minimumContrastRatio for SGR 2 (dim) text (used heavily by Antigravity/Neon, Claude Code, and
// other CLIs for slash-command descriptions, hints and status lines). Raising the contrast floor to
// 7:1 with a high-contrast dark ANSI palette keeps both primary and dimmed text crisp on dark
// terminal backgrounds on desktop and phone.
export const READABLE = { fontWeight: 500, fontWeightBold: 700, minimumContrastRatio: 7 }

export const TERM_PALETTE = {
  black: '#4b5263',
  red: '#ff7b72',
  green: '#5cd669',
  yellow: '#f2c75c',
  blue: '#79b0ff',
  magenta: '#d2a8ff',
  cyan: '#5ce1e6',
  white: '#e6ebf2',
  brightBlack: '#9ca5b8',
  brightRed: '#ffa198',
  brightGreen: '#85e890',
  brightYellow: '#f9db82',
  brightBlue: '#9cc7ff',
  brightMagenta: '#e3c6ff',
  brightCyan: '#8ef0f4',
  brightWhite: '#ffffff',
}

export function termTheme(overrides = {}) {
  const c = getComputedStyle(document.documentElement)
  const bg = c.getPropertyValue('--term-bg').trim() || '#121418'
  const fg = c.getPropertyValue('--term-fg').trim() || '#e6ebf2'
  return {
    ...TERM_PALETTE,
    background: bg,
    foreground: fg,
    cursor: fg,
    selectionBackground: c.getPropertyValue('--accent-soft').trim() || 'rgba(80,130,240,.3)',
    ...overrides,
  }
}

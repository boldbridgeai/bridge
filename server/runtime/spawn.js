// Starting programs in a terminal the same way on macOS, Linux and Windows.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { IS_WIN } from '../paths.js'
import { plainText } from '../../shared/plaintext.js'

const shQuote = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`)
// PowerShell ends a single-quoted string at a curly single quote too (‘ ’ ‚ ‛), so a prompt's
// "don’t" ended it there; each is doubled like a straight one.
const psQuote = (s) => `'${String(s).replace(/['‘’‚‛]/g, '$&$&')}'`

// An agent's first message, which goes on its command line, and can hold anyone's words (an
// issue's, an email's subject, a meeting's): never more than one argument, and never an option.
// Control characters go (but line breaks and tabs), and so do the invisible ones (shared/plaintext.js,
// the same set as Issues uses); one that starts with "-" gets a space in front, so the agent takes it as its message and
// not as a flag (--dangerously-skip-permissions). On Windows it passes through PowerShell, which
// hands a program an argument's straight double quotes unescaped, then through cmd for an agent npm
// installed (claude.cmd), which ends it at a line break, reads % as the start of a variable, and
// & | < > ^ outside quotes as its own: so there it goes as one line, its quotes curly, with a space
// in it, so PowerShell quotes it whole.
export function forCommandLine(text, win = IS_WIN) {
  if (!text) return text
  let t = plainText(text)
  if (/^\s*-/.test(t)) t = ` ${t.replace(/^\s+/, '')}`
  if (!win) return t
  let open = true
  t = t.replace(/"/g, () => ((open = !open) ? '”' : '“')).replace(/\s*\n+\s*/g, ' · ').replace(/%/g, ' percent')
  return /\s/.test(t) ? t : `${t} `
}

// One line you could type into a shell to run `bin args...`.
export function quoteCommand(bin, args = []) {
  return IS_WIN ? `& ${[bin, ...args].map(psQuote).join(' ')}` : [bin, ...args].map(shQuote).join(' ')
}

// On Windows, PowerShell by its full path: node-pty looks a bare name up in PATH itself, and skips
// PATH's last folder when no ";" follows it, so with PowerShell's folder last no terminal started
// ("File not found:").
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
export const userShell = () => (IS_WIN ? (process.env.BRIDGE_SHELL || (fs.existsSync(POWERSHELL) ? POWERSHELL : 'powershell.exe')) : (process.env.BRIDGE_SHELL || process.env.SHELL || '/bin/bash'))

// Printed when a setup command finishes (an escape code terminals ignore), so a first message
// isn't typed into `npm install`, and when an agent CLI exits so builtin.js can tell a fast
// non-zero exit (e.g. an invalid --model) from an agent still running.
export const SETUP_DONE = '\x1b]7420\x07'
export const AGENT_EXIT_OSC = 7421

// The program, arguments and environment for a pane: the user's login shell running the agent, then
// staying open as a plain shell when the agent exits (so you can read its last words or restart it).
// setup: { command, cwd } to run first, in view (a new worktree's `npm install` at its top
// folder), then back to `dir` for the agent. It goes through eval, so a typo in it can't stop
// the agent from starting. before: a command of the shell's own run before all of it (on Windows, a
// bot's run that changes files taking Windows' backup and restore rights out of its terminal first:
// winpriv.js).
// The login shell (zsh, bash, fish, tcsh, nu...) is given one fixed line it can't read any other
// way: run /bin/sh on what's in BRIDGE_RUN. The command itself, quoted for /bin/sh, is in that
// variable, so the login shell never parses an argument: an agent's first message can be an issue's
// or an email's words, and fish (where \' inside single quotes is a quote, not the end of them) would
// have run what followed. The login shell still sets up the environment (its profile's variables),
// and comes back as itself when the agent ends. Windows: PowerShell, with its own quoting.
export const LAUNCH = `exec /bin/sh -c 'eval "$BRIDGE_RUN"'`
// alone: { lines, env }, for an agent on a model of this computer's (localagents.js): what's set for
// it and nothing else, in a shell of its own that becomes the agent, after your profile has run (on
// Windows env is set as the terminal starts, and your profile isn't run: it could set them again).
export function shellCommand(bin, args, setup, dir, { before = null, alone = null } = {}) {
  const shell = userShell()
  const go = (to) => (IS_WIN ? `Set-Location -LiteralPath ${psQuote(to)}` : `cd ${shQuote(to)}`)
  const move = setup && dir && path.resolve(setup.cwd) !== path.resolve(dir)
  const first = setup && [
    IS_WIN ? `Write-Host ${psQuote(`> ${setup.command}`)}` : `printf '%s\\n' ${shQuote(`> ${setup.command}`)}`,
    move && go(setup.cwd), IS_WIN ? `Invoke-Expression ${psQuote(setup.command)}` : `eval ${shQuote(setup.command)}`, move && go(dir), !IS_WIN && `printf '\\033]7420\\007'`,
  ].filter(Boolean).join('; ')
  const run = [before, first, bin && (alone && !IS_WIN ? `(${alone.lines}; exec ${quoteCommand(bin, args)})` : quoteCommand(bin, args))].filter(Boolean).join('; ')
  if (IS_WIN) {
    const winExit = bin ? '; $rc = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 }; [Console]::Write("$([char]27)]7421;$rc$([char]7)")' : ''
    return run ? [shell, ['-NoLogo', ...(alone ? ['-NoProfile'] : []), '-NoExit', '-Command', `${run}${winExit}`], {}] : [shell, ['-NoLogo'], {}]
  }
  const unixExit = bin ? `; __rc=$?; printf '\\033]7421;%s\\007' "$__rc"` : ''
  return run ? [shell, ['-l', '-c', LAUNCH], { BRIDGE_RUN: `unset BRIDGE_RUN; ${run}${unixExit}; exec ${shQuote(shell)} -l` }] : [shell, ['-l'], {}]
}

// A repository's own script (Conductor's setup, run and archive scripts: conductor.js), run as you'd
// run it in a terminal: shell is { file, login } (zsh, as Conductor runs them, or bash or sh), and the
// script is one argument after -c, so only that shell ever reads it, and nothing is added to it or
// put around it. Its folder and environment are the caller's to give (never Bridge AI's own).
// enter: { folder, within }, a folder for it inside the worktree (a Conductor action's options.cwd):
// entered by the shell itself, which then checks where it landed (pwd -P) is inside within, and only
// then runs the script (eval, with no arguments left). A folder swapped for a link to somewhere else
// after Bridge AI checked it can't take it out: wherever cd landed is what's checked. The folder,
// within and the script are the shell's arguments, never part of the line it reads.
const ENTER = 'cd -P -- "$1" 2>/dev/null || { printf \'%s\\n\' "Its folder ($1) isn\'t there: not run" >&2; exit 126; }; case "$(pwd -P)/" in "$2"/*) ;; *) printf \'%s\\n\' "Its folder ($1) is outside its worktree: not run" >&2; exit 126 ;; esac; eval "set --; $3"'
export const scriptCommand = (shell, script, { enter = null } = {}) => [shell.file, [...(shell.login ? ['-l'] : []), '-c', ...(enter ? [ENTER, 'conductor', enter.folder, enter.within, String(script)] : [String(script)])]]

// The same setup command where there's no terminal to show it in (herdr only starts an agent
// at an idle shell prompt): run before the pane opens. Resolves its error, or null.
export const runSetup = ({ command, cwd }) => new Promise((resolve) => {
  execFile(userShell(), IS_WIN ? ['-NoLogo', '-Command', command] : ['-l', '-c', command], { cwd, timeout: 15 * 60000, maxBuffer: 16 * 1024 * 1024, env: agentEnv(process.env.PATH) }, (err, stdout, stderr) => resolve(err ? `${command}: ${String(stderr || err.message).trim().split('\n').slice(-3).join(' ')}` : null))
})

// The environment agents start with: ours, minus markers that make them think they're nested
// (herdr, tmux, a parent Claude Code session, which would e.g. turn off transcript saving).
// Settings such as CLAUDE_CODE_USE_VERTEX or ANTHROPIC_* are kept.
const SESSION_MARKERS = new Set(['TMUX', 'CLAUDECODE', 'CLAUDE_PID', 'CLAUDE_EFFORT', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_CHILD_SESSION', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_CODE_SESSION_ATTENDED', 'CLAUDE_CODE_BRIDGE_SESSION_ID', 'CLAUDE_CODE_MESSAGING_SOCKET', 'CLAUDE_CODE_MESSAGING_TOKEN', 'CLAUDE_CODE_EXECPATH', 'CLAUDE_CODE_SSE_PORT', 'BRIDGE_ROOT_LIST', 'BRIDGE_ROOT_LIST_SHA256', 'BRIDGE_CODE_REQ', 'BRIDGE_ROOT_FD', 'BRIDGE_WINDOW_FD', 'BRIDGE_SCREEN_FD'])
export function agentEnv(PATH, extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('HERDR_') && !SESSION_MARKERS.has(k)))
  return { ...env, ...extra, PATH: PATH || env.PATH, TERM: 'xterm-256color', COLORTERM: 'truecolor', LANG: env.LANG || 'en_US.UTF-8' }
}

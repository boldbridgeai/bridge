// Fake terminals for the model menu's safety checks (model-sync-safety): a Codex and an Antigravity
// CLI that take keys and pastes the way their source says they do, and record what reached them.
// No agent runs; nothing leaves the test.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// A Codex terminal, as codex-rs/tui draws and reads it (paths are openai/codex at HEAD, Dec 2026):
//  - its composer: "› " then what's typed; empty, a dim placeholder (bottom_pane/chat_composer.rs);
//  - an approval overlay replaces the composer (bottom_pane/approval_overlay.rs): numbered rows, the
//    first highlighted, "Press enter to confirm or esc to cancel";
//  - a paste while a view (the overlay) is up goes to that view's handle_paste
//    (bottom_pane/mod.rs:1243), whose default drops it (bottom_pane_view.rs:160);
//  - Enter on the overlay applies the highlighted row (approval_overlay.rs:617-624): row 1, "Yes, proceed";
//  - Esc on the overlay cancels it; Esc while it works interrupts the turn.
export function codexTerm({ footer = 'GPT-6.3-Astra low · Context 3% used · ~/shop' } = {}) {
  const t = {
    history: ['• Looking at the failing test.'],
    box: '',
    overlay: null,
    working: false,
    events: [],
    footer,
  }
  t.ask = (command) => {
    t.overlay = { command, rows: ['Yes, proceed (y)', "Yes, and don't ask again for commands that start with `curl` (p)", 'No, and tell Codex what to do differently (esc)'], sel: 0 }
  }
  t.screen = () => {
    const out = [...t.history, '']
    if (t.overlay) {
      out.push('  Would you like to run the following command?', '', `  $ ${t.overlay.command}`, '')
      t.overlay.rows.forEach((r, i) => out.push(`${i === t.overlay.sel ? '›' : ' '} ${i + 1}. ${r}`))
      out.push('', '  Press enter to confirm or esc to cancel')
    } else {
      if (t.working) out.push('• Working (12s • esc to interrupt)')
      out.push(t.box ? `› ${t.box}` : '› \x1b[2mAsk Codex to do anything\x1b[0m', '', `  ${t.footer}`)
    }
    return out.join('\r\n')
  }
  const key = (k) => {
    if (k === 'enter') {
      if (t.overlay) { t.events.push(`ENTER ON APPROVAL -> "${t.overlay.rows[t.overlay.sel]}" for: ${t.overlay.command}`); t.overlay = null; return }
      t.events.push(`SUBMITTED: ${JSON.stringify(t.box)}`); t.box = ''; return
    }
    if (k === 'esc') {
      if (t.overlay) { t.events.push('ESC ON APPROVAL -> cancelled'); t.overlay = null; return }
      if (t.working) { t.events.push('ESC WHILE WORKING -> turn interrupted'); t.working = false; return }
      t.events.push('ESC at the composer'); return
    }
    if (k === 'backspace') { t.box = t.box.slice(0, -1); return }
    t.events.push(`key ${k}`)
  }
  const paste = (text) => {
    if (t.overlay) { t.events.push(`paste dropped by the approval overlay: ${JSON.stringify(text)}`); return }
    t.box += text
  }
  t.rt = {
    name: 'fake',
    read: async () => t.screen(),
    input: async (_id, steps) => { for (const s of steps || []) { if (typeof s.text === 'string') paste(s.text); for (const k of s.keys || []) key(k) } },
    keys: async (_id, ks) => { for (const k of ks) key(k) },
    prompt: async (_id, text, how = {}) => {
      t.events.push(`rt.prompt(${JSON.stringify(text)}, ${JSON.stringify(how)})`)
      paste(text)
      if (how.enter === false) return { ok: true, entered: false }
      await sleep(how.enterAfter ?? 120)
      key('enter')
      return { ok: true, entered: true }
    },
    setModel: async () => {}, setEffort: async () => {},
  }
  return t
}

// Antigravity CLI's permission prompt, as Bridge AI's own stand-in draws it (test/stand-ins/agent-tui.cjs:175).
export function agyTerm() {
  const t = { events: [], asking: 'git push --force origin main' }
  t.screen = () => ['', 'Requesting permission for:', t.asking, 'Run this command?', '  1. Yes, run command', '  2. Yes, and always allow', '  3. No, and tell Antigravity what to do', '> 4. No, cancel', '↑/↓ Navigate · tab Amend · ctrl+g edit/expand command', 'esc to cancel'].join('\r\n')
  t.rt = {
    name: 'fake',
    read: async () => t.screen(),
    input: async (_id, steps) => { for (const s of steps || []) t.events.push(`input ${JSON.stringify(s)}`) },
    prompt: async (_id, text, how = {}) => { t.events.push(`rt.prompt(${JSON.stringify(text)}, ${JSON.stringify(how)}) -> pasted, then Enter (enter: ${how.enter !== false}) into the "Run this command?" menu`); return { ok: true, entered: how.enter !== false } },
    setModel: async () => {}, setEffort: async () => {},
  }
  return t
}

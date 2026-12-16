// The floating Allow access tile beside System Settings on a Mac (desktop/main.js showTile).
// For Bridge AI Screen (Screen Recording, Accessibility, Input Monitoring) the drag is the main way,
// open from the start: System Settings doesn't always list a helper app the app started, and dragging
// the checked one from here (main.js offers it only once its signature is the app's) never asks you
// to type or paste a path. Bridge AI (System Audio Recording) is in the list after macOS's prompt, so
// drag-and-drop is a collapsed "Not in the list?" fallback there; Full Disk Access, which macOS has
// no prompt for, has it open too. The draggable chip sits outside any -webkit-app-region: drag area
// with no transform animation, alongside a Show in Finder fallback for bundles inside Bridge AI.app.
const WIDTH = 440
const MIN_H = 80
const MAX_H = 260

function steps(appName = 'Bridge AI') {
  return {
    'full-disk': { drag: true, text: `Drag ${appName} into the list above, then turn it on` },
    files: { text: `Under ${appName}, turn on the folders your projects are in` },
    calendars: { text: `Turn on ${appName} in the list above` },
    microphone: { text: `Turn on ${appName} in the list above` },
    automation: { text: `Under ${appName}, turn on Finder` },
    notifications: { text: `Turn on Allow notifications for ${appName}` },
    accessibility: { screen: true, drag: true, text: 'Turn on Bridge AI Screen in the list above, or drag it in' },
    audio: { dragFallback: true, text: `Under System Audio Recording Only, turn on ${appName}` },
    screen: { screen: true, drag: true, text: 'Turn on Bridge AI Screen under Screen & System Audio Recording, or drag it in' },
    'input-monitoring': { screen: true, drag: true, text: 'Turn on Bridge AI Screen in the list above, or drag it in' },
  }
}

function initialHeight(step) {
  if (step?.drag) return 156
  if (step?.dragFallback) return 102
  return 88
}

// Keep the tile anchored at its bottom edge when the fallback opens or closes, inside the display.
function resizedBounds(bounds, height, workArea) {
  const nh = Math.max(MIN_H, Math.min(MAX_H, Math.round(Number(height) || MIN_H)))
  const bottom = bounds.y + bounds.height
  const minY = workArea ? workArea.y + 8 : 0
  const maxY = workArea ? workArea.y + workArea.height - nh - 8 : bottom - nh
  const y = Math.round(Math.max(minY, Math.min(maxY, bottom - nh)))
  return { x: bounds.x, y, width: bounds.width, height: nh }
}

const esc = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

function html({ name, step, iconDataUrl }) {
  const canDrag = !!(step?.drag || step?.dragFallback)
  const open = !!step?.drag
  const fallback = canDrag ? `
    <div class="fallback" id="fallback"${open ? '' : ' hidden'}>
      <div class="drag-chip" id="drag" draggable="true" title="Drag ${esc(name)} into the list in System Settings">
        <img src="${esc(iconDataUrl)}" alt="" draggable="false">
        <span>${esc(name)}</span>
        <span class="grip" aria-hidden="true">⋮⋮</span>
      </div>
      <div class="fb-side">
        <span class="hint">Drag into the list above</span>
        <button type="button" class="link" id="finder">Show in Finder</button>
      </div>
    </div>` : ''
  const toggle = step?.dragFallback ? `<button type="button" class="link more" id="more" aria-expanded="false">Not in the list?</button>` : ''
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    :root { color-scheme: light dark; --bg: #ffffff; --bg2: #f4f6fa; --ink: #1d2433; --ink2: #5b6476; --line: rgba(16,24,40,.12); --accent: #2f6fe0; }
    @media (prefers-color-scheme: dark) { :root { --bg: #1b1f27; --bg2: #242a36; --ink: #e8ebf1; --ink2: #a9b0bf; --line: rgba(255,255,255,.14); --accent: #5b8ff7; } }
    html, body { margin: 0; height: 100%; background: transparent; font: 13px -apple-system, system-ui, sans-serif; color: var(--ink); overflow: hidden; user-select: none; }
    .tile { position: absolute; left: 8px; right: 8px; top: 8px; display: flex; flex-direction: column; border-radius: 14px; background: var(--bg); border: 1px solid var(--line); box-shadow: 0 8px 24px rgb(0 0 0 / .22); }
    .top { display: flex; align-items: center; gap: 12px; padding: 10px 10px 10px 12px; -webkit-app-region: drag; }
    .icon { width: 48px; height: 48px; flex: none; border-radius: 11px; pointer-events: none; }
    .text { flex: 1; min-width: 0; line-height: 1.35; }
    .text b { display: block; font-weight: 600; }
    .text span { color: var(--ink2); display: block; }
    .close { -webkit-app-region: no-drag; flex: none; align-self: flex-start; width: 26px; height: 26px; border: 0; border-radius: 7px; background: transparent; color: var(--ink2); font-size: 17px; line-height: 1; cursor: pointer; }
    .close:hover { background: var(--line); color: var(--ink); }
    .link { -webkit-app-region: no-drag; padding: 0; border: 0; background: transparent; color: var(--accent); font: inherit; font-size: 12px; cursor: pointer; text-decoration: none; }
    .link:hover { text-decoration: underline; }
    .more { margin-top: 3px; }
    .fallback { -webkit-app-region: no-drag; display: flex; align-items: center; gap: 10px; padding: 9px 12px 10px; border-top: 1px solid var(--line); }
    .fallback[hidden] { display: none; }
    .drag-chip { -webkit-app-region: no-drag; display: inline-flex; align-items: center; gap: 8px; padding: 5px 10px 5px 6px; border-radius: 10px; background: var(--bg2); border: 1px solid var(--line); font-weight: 600; font-size: 12.5px; cursor: grab; flex: none; }
    .drag-chip:hover { border-color: var(--accent); }
    .drag-chip:active { cursor: grabbing; }
    .drag-chip > * { pointer-events: none; }
    .drag-chip img { width: 26px; height: 26px; border-radius: 6px; }
    .grip { color: var(--ink2); font-size: 13px; letter-spacing: -1px; margin-left: 2px; }
    .fb-side { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; }
    .hint { color: var(--ink2); font-size: 12px; line-height: 1.3; }
  </style></head><body><div class="tile" id="tile">
    <div class="top">
      <img class="icon" src="${esc(iconDataUrl)}" alt="${esc(name)}" draggable="false">
      <div class="text"><b>${esc(name)}</b><span>${esc(step?.text || '')}</span>${toggle}</div>
      <button type="button" class="close" id="x" aria-label="Close" title="Close">×</button>
    </div>${fallback}
  </div><script>
    const drag = document.getElementById('drag')
    if (drag) drag.addEventListener('dragstart', (e) => { e.preventDefault(); e.stopPropagation(); window.tile.drag() })
    const finder = document.getElementById('finder')
    if (finder) finder.addEventListener('click', () => window.tile.reveal())
    const more = document.getElementById('more')
    const fb = document.getElementById('fallback')
    const fit = () => window.tile.resize(Math.ceil(document.getElementById('tile').getBoundingClientRect().height) + 16)
    if (more && fb) more.addEventListener('click', () => {
      const open = fb.hidden
      fb.hidden = !open
      more.setAttribute('aria-expanded', open ? 'true' : 'false')
      more.textContent = open ? 'Hide' : 'Not in the list?'
      fit()
    })
    document.getElementById('x').addEventListener('click', () => window.tile.close())
    addEventListener('keydown', (e) => { if (e.key === 'Escape') window.tile.close() })
    requestAnimationFrame(fit)
  </script></body></html>`
}

module.exports = { WIDTH, MIN_H, MAX_H, steps, initialHeight, resizedBounds, html }

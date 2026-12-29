// The card's page for realcard-app.cjs: what it asks of the server that the script made up is answered
// here, before its own code runs, so nothing sits between it and the rest and its time is its own.
const { contextBridge, ipcRenderer } = require('electron')

if (new URLSearchParams(location.search).get('card') === '1') {
  contextBridge.executeInMainWorld({
    args: [ipcRenderer.sendSync('realcard:answers')],
    func: (answers) => {
      const real = window.fetch
      window.fetch = (u, o = {}) => {
        const p = new URL(typeof u === 'string' ? u : u.url || String(u), location.href).pathname.replace(/^\/api/, '')
        return (o.method || 'GET') === 'GET' && Object.hasOwn(answers, p) ? Promise.resolve(new Response(JSON.stringify(answers[p]), { headers: { 'content-type': 'application/json' } })) : real(u, o)
      }
    },
  })
}

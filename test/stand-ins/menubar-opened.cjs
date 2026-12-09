// The main window menubar-app.cjs opens again (opened): before its page's own code runs, Spanish as
// its language (whose words the test holds back), and a made-up microphone, a tone, so no device of
// the computer's is opened and nothing is asked of it.
const { contextBridge } = require('electron')

contextBridge.executeInMainWorld({
  func: () => {
    try { localStorage.setItem('cc-lang', '"es"') } catch { /* no storage */ }
    navigator.mediaDevices.getUserMedia = async () => { const ctx = new AudioContext(); const o = ctx.createOscillator(); const d = ctx.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream }
  },
})

// The Allow access tile (main.js): drag the app into System Settings, show it in Finder, resize
// when its fallback opens, or close it.
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('tile', {
  drag: () => ipcRenderer.send('bridge:tile-drag'),
  reveal: () => ipcRenderer.send('bridge:tile-reveal'),
  resize: (h) => ipcRenderer.send('bridge:tile-resize', Number(h)),
  close: () => ipcRenderer.send('bridge:tile-close'),
})

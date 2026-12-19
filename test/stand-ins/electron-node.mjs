// Electron's Node stood in for: loaded before server/lockdown.js (--import), it says this Node is
// Electron's (process.versions.electron), so lockdown.js does here what it does in the built app's
// server and in the processes that server starts on the app's Node. A fork takes it along, as it
// takes lockdown.js (the server's own flags).
Object.defineProperty(process.versions, 'electron', { value: '0.0.0-stand-in', enumerable: true })

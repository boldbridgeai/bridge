// The nonce a computer gave for an agent when Remote Screen's Hand to an agent picked it (server/
// remote.js agentReady): the message that gives that agent the screen carries it (ScreenUse.jsx
// useScreenGate). In this page's memory only, never kept: pane -> nonce.
export const handed = new Map()

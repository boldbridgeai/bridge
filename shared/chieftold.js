// What Chief of Staff is told with a line of yours that Bridge AI can't tell is yours: from a browser
// tab beside the app, or a phone that isn't kept yet. What it then changes in its playbook or ledger
// waits for you in To Keep (server/agentmemory.js), so it's to say that, not that it's noted. It's in
// the message its agent gets (server/index.js), and not shown in the chat (src/components/Console.jsx).
const FROM = { tab: 'a browser tab', newphone: 'a phone that isn\'t kept yet' }
export const isUnsure = (from) => Object.hasOwn(FROM, String(from))
export const chiefTold = (from) => (isUnsure(from) ? `(From Bridge AI: this came from ${FROM[from]}, so what you change in the playbook or the ledger on this turn waits for the user in Memory › To Keep. Say it's waiting there, not that it's noted.)` : '')
const TOLD = /\n*\(From Bridge AI: this came from (?:a browser tab|a phone that isn't kept yet), so what you change in the playbook or the ledger on this turn waits for the user in Memory › To Keep\. Say it's waiting there, not that it's noted\.\)\s*$/
export const withoutTold = (text) => String(text ?? '').replace(TOLD, '')

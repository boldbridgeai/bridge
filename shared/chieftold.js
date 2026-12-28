// What Chief of Staff is told with a line of yours that Bridge AI can't tell is yours: from a browser
// tab beside the app, a phone that isn't kept yet, a message a phone left while this computer was off,
// one that went in to a box a program had typed in, or while it was still at work on something no person
// is known to have sent, or one with somebody else's words in it. What it then changes in its playbook or ledger
// waits for you in To Keep (server/agentmemory.js), so it's to say that, not that it's noted. It's in
// the message its agent gets (server/index.js), and not shown in the chat (src/components/Console.jsx).
const FROM = {
  tab: 'a browser tab', newphone: 'a phone that isn\'t kept yet',
  left: 'a phone while this computer was off or offline', typed: 'a message box a program had typed in',
  mid: 'the user while you were still at work on something Bridge AI can\'t tell they sent', quoted: 'the user with words in it that Bridge AI can\'t tell they wrote',
}
const said = (from) => `(From Bridge AI: this came from ${from}, so what you change in the playbook or the ledger on this turn waits for the user in Memory › To Keep. Say it's waiting there, not that it's noted.)`
export const isUnsure = (from) => Object.hasOwn(FROM, String(from))
export const chiefTold = (from) => (isUnsure(from) ? said(FROM[from]) : '')
const TOLD = new RegExp(`\\n*(?:${Object.values(FROM).map((f) => said(f).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*$`)
export const withoutTold = (text) => String(text ?? '').replace(TOLD, '')

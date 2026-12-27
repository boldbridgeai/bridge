// The code Bridge AI shows in its terminal where there's no app (server/terminalcode.js): asked for by
// a line at the bottom of the page (components/TerminalCode.jsx) when what you pressed needs it, then
// sent again by itself. The pass it gives is kept for this page only, until it's loaded again.
let pass = null
let ask = null // { say, yes, no }
let show = null
const OURS = /^\/api\/(bots|connections)(\/|\?|$)/
export const codeHeaders = (url) => (pass && OURS.test(url) ? { 'x-bridge-code': pass } : {})
export const codeAsked = (status, data, asked) => status === 403 && data?.code === 'terminalCode' && !asked.includes('terminalCode') && !!show
export const onCodeAsked = (fn) => { show = fn; return () => { if (show === fn) show = null } }
export function settleCode(data) {
  ask?.no(Object.assign(new Error(ask.say), { code: 'terminalCode' }))
  return new Promise((yes, no) => {
    ask = { say: data.error, yes: (p) => { pass = p; ask = null; show?.(null); yes() }, no: (e) => { ask = null; show?.(null); no(e) } }
    show(ask)
  })
}

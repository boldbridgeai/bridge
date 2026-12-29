// The code Bridge AI shows in its terminal where there's no app (server/terminalcode.js): asked for by
// a line at the bottom of the page (components/TerminalCode.jsx) when what you pressed needs it, then
// sent again by itself. Each pass it gives, for that one thing, is kept for this page only, until it's
// loaded again.
const passes = []
let ask = null // { say, id, yes, no }
let show = null
const OURS = /^\/api\/(bots|connections|account|relay|remote|machines|settings)(\/|\?|$)/
export const codeHeaders = (url) => (passes.length && OURS.test(url) ? { 'x-bridge-code': passes.join(',') } : {})
export const codeAsked = (status, data, asked) => status === 403 && data?.code === 'terminalCode' && !asked.includes('terminalCode') && !!show
export const onCodeAsked = (fn) => { show = fn; return () => { if (show === fn) show = null } }
export function settleCode(data) {
  ask?.no(Object.assign(new Error(ask.say), { code: 'terminalCode' }))
  return new Promise((yes, no) => {
    ask = { say: data.error, id: data.ask, yes: (p) => { passes.push(p); if (passes.length > 20) passes.shift(); ask = null; show?.(null); yes() }, no: (e) => { ask = null; show?.(null); no(e) } }
    show(ask)
  })
}

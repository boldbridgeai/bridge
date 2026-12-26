// Whether an agent's last words ask you something, so it's waiting on you though its turn is over:
// "Want me to push it?", "Which of the two?". Only the end of what it said counts (a question early in
// a long answer is usually one it went on to answer), never code, a quote or an address with a ?.
const END = 500 // characters, from the end
const MARK = /[?？؟](?=["'”’»)\]*_]*(?:\s|$))/
// (Asked with no question mark. "Let me know if you need anything else" asks nothing.)
const ASKS = /\b(?:let me know (?:which|what|how|when|whether|where|once|if (?:that|this|it)(?:'s| is| looks| works))|tell me (?:which|what|how|when|whether|where|if)|waiting (?:for|on) (?:you|your)|(?:it's |is )?your (?:call|decision)\b|need(?:s)? your (?:ok|okay|approval|answer|decision|input|go-ahead)|reply with|say (?:go|yes|the word))\b/i
export function asksYou(text) {
  const plain = String(text || '')
    .replace(/```[\s\S]*?(?:```|$)/g, '\n')
    .replace(/`[^`\n]*`/g, 'x')
    .split('\n').filter((l) => !/^\s*>/.test(l)).join('\n')
    .trim()
  if (!plain) return false
  const paras = plain.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  let end = ''
  for (const p of paras.reverse()) { if (end && end.length + p.length > END) break; end = `${p}\n${end}` }
  if (end.length > END * 2) end = end.slice(-END)
  return MARK.test(end) || ASKS.test(end)
}

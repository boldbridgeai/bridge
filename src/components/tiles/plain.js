// What a reply says, as plain words for a line on a card or a tile: an agent's last message, a
// model's answer for a widget. Markdown's marks are taken out (a table's pipes and its |---| line,
// headings' #, emphasis, code fences and backticks, a link's address, a list's bullets, quotes'
// >, rules), its words kept: a table's cells as "a · b", a link as its text. Never drawn as
// markup either way: this is only so it reads.
export function plain(md) {
  let s = String(md ?? '').replace(/\r\n?/g, '\n')
  // Code fences: their words, without the fence.
  s = s.replace(/```[^\n]*\n?([\s\S]*?)```/g, (_, code) => ` ${code} `)
  s = s.split('\n').map((line) => {
    let l = line
    if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l)) return '' // a table's |---| line
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) return '' // a rule
    if (/^\s*\|.*\|\s*$/.test(l) || (l.includes('|') && /^\s*[^|]+\|[^|]+/.test(l) && /\|/.test(l.trim().slice(1)))) {
      if (/^\s*\|/.test(l) || /\|\s*$/.test(l)) l = l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()).filter(Boolean).join(' · ')
    }
    return l.replace(/^\s{0,3}#{1,6}\s+/, '').replace(/^\s*>\s?/, '').replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
  }).join('\n')
  s = s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
    .replace(/<(https?:\/\/[^>\s]+)>/g, '$1')
    .replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?=\S)([^*\n]*?\S)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_(?=\S)([^_\n]*?\S)_(?!\w)/g, '$1$2')
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
    .replace(/`+([^`]*)`+/g, '$1')
  return s.split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n')
}

// What ends a conversation with Talk, and what stops something about to be sent, in each language the
// app is in: all of them at once, as you may speak another than the one it shows. Only when it's all
// that was said: "stop the server" is for the Chief of Staff.
const END = {
  en: /^(ok(ay)? )?(that'?s (all|it|everything)( for now)?|(no )?thanks?( you)?( so much| very much)?|bye|good ?bye|no that'?s (all|it)|nothing else|i'?m done|we'?re done)$/,
  de: /^(ok(ay)? )?(das (war'?s|ist alles|wars dann)( fürs erste)?|(nein )?danke( schön| sehr)?|vielen dank|tschüss|tschüs|auf wiedersehen|sonst nichts|nichts weiter|ich bin fertig|fertig)$/,
  es: /^(ok |vale )?(eso es todo( por ahora)?|es todo|nada más|(no )?(muchas )?gracias|adiós|hasta luego|ya está|he terminado|terminé)$/,
  fr: /^(ok |d'accord )?((c'?est|ce sera) tout( pour l'instant)?|rien d'autre|(non )?merci( beaucoup| bien)?|au revoir|j'ai (fini|terminé))$/,
  hi: /^(ठीक है )?(बस( इतना ही)?|इतना ही|और कुछ नहीं|(बहुत )?(धन्यवाद|शुक्रिया)|अलविदा|हो गया)$/,
  ja: /^(はい ?)?(以上(です)?|(それ|これ)だけ(です)?|これで(終わり|おわり|以上)(です)?|終わり(です)?|ありがとう(ございます|ございました)?|さようなら|もう大丈夫(です)?)$/,
  'pt-BR': /^(ok |tá )?((é |era )?só isso( por enquanto)?|(isso )?é tudo|mais nada|(não )?(muito )?obrigad[oa]|valeu|tchau|terminei)$/,
  'zh-CN': /^(好的? ?)?(就(这些|这样)(了|吧)?|没(有)?了|没有别的了|(多)?谢谢(你|您)?|多谢|再见|拜拜|结束)$/,
}
const STOP = {
  en: /^(stop|cancel|don'?t( send it)?|no (stop|don'?t)|wait|hold on|hold it)( it)?$/,
  de: /^(nein )?(stopp?|halt|abbrechen|brich ab|nicht (senden|abschicken)|warte( mal)?|moment( mal)?)$/,
  es: /^(no )?(para|detente|alto|cancela(lo)?|cancelar|no lo (envíes|mandes)|espera|un momento)$/,
  fr: /^(non )?(arr[êe]te[zr]?|stop|annule[zr]?|(ne )?l'envoie[zs]? pas|n'envoie[zs]? pas|attend[sz]|attendez|une? (seconde|instant))$/,
  hi: /^(नहीं )?(रुको|रुकिए|रुक जाओ|ठहरो|रद्द (करो|करें|कीजिए)|मत (भेजो|भेजिए|भेजना)|स्टॉप|बंद करो)$/,
  ja: /^(いや ?)?(止めて|とめて|やめて|ストップ|キャンセル(して)?|中止(して)?|取り消し(て)?|送らないで|(ちょっと)?待って)(ください)?$/,
  'pt-BR': /^(não )?(par[ae]|parar|cancel[ae]|cancelar|não (envi[ae]|mand[ae])|esper[ae]|um momento|calma)$/,
  'zh-CN': /^(不 )?(停(下|止|一下)?|取消|(不要|别)(发送?|发了)|等(等|一下|一等))$/,
}
// As it's compared: in small letters, without the marks a transcript adds.
const plain = (s) => String(s || '').normalize('NFC').toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/[.!?…,;:¡¿。！？、，；।]+/g, ' ').replace(/\s+/g, ' ').trim()
// What someone says to show they're listening, not to have a turn: it stops nothing (converse.js).
const NOD = {
  en: /^(m+|h+m+|m+[ -]?h+m+|mhm+|u+h+[ -]?h?u+h+|a+h+|o+h+|yeah?|yep|yup|yes|ok|okay|right|sure|good|great|nice|cool|got it|i see|alright|all right|perfect|makes sense)( (m+|yeah|yep|ok|okay|right|sure|good|great|cool|got it|i see))?$/,
  de: /^(m+|h+m+|m+[ -]?h+m+|aha|ach so|ja|jo|jep|ok|okay|genau|gut|klar|alles klar|verstehe|verstanden|stimmt|super)( (ja|ok|okay|genau|gut|klar))?$/,
  es: /^(m+|h+m+|m+[ -]?h+m+|aj[aá]|s[ií]|ok|okay|vale|claro|bien|ya|ya veo|entiendo|entendido|de acuerdo|perfecto)( (s[ií]|ok|vale|claro|bien))?$/,
  fr: /^(m+|h+m+|m+[ -]?h+m+|ah|oui|ouais|ok|okay|d'accord|bien|très bien|je vois|compris|parfait|super)( (oui|ok|d'accord|bien))?$/,
  hi: /^(हम्म+|हूँ+|हाँ|हां|जी|जी हाँ|जी हां|ठीक|ठीक है|अच्छा|सही|समझ गया|समझ गई|ओके)( (हाँ|ठीक है|अच्छा))?$/,
  ja: /^(うん)+$|^(ええ|はい|はいはい|なるほど|そう|そうですか|そっか|へえ|ふーん|ふんふん|んー?|了解(です)?|オッケー|オーケー|わかりました|分かりました)$/,
  'pt-BR': /^(m+|h+m+|m+[ -]?h+m+|aham|ah[aã]|uhum|sim|ok|okay|t[aá]|t[aá] bom|certo|beleza|claro|entendi|legal|isso|perfeito)( (sim|ok|certo|t[aá]))?$/,
  'zh-CN': /^(嗯+|哦+|噢+|啊+|对+|对对对|好+的?|是+的?|行|明白(了)?|知道了|了解|没错|可以)$/,
}
// The words a sentence doesn't end on: said, then a pause to think, more is coming.
const MORE = {
  en: /(^|\s)(and|or|but|so|because|cause|cuz|if|when|while|that|which|who|whose|than|then|also|plus|the|a|an|my|our|your|his|her|its|their|this|these|those|some|any|every|each|to|of|for|with|without|from|in|on|at|by|about|into|onto|over|under|between|after|before|until|unless|as|like|is|are|was|were|be|been|am|will|would|could|should|can|do|does|did|has|have|had|not|i|we|they|he|she|i'm|i'll|i'd|i've|we're|we'll|let's|it's|that's|there's|um+|uh+|er+|hmm+|well|maybe|actually|basically|just|very|really|please|tell|ask|send|make|let|get|give|put|need|needs|want|wants|see if|wait for)$/,
  de: /(^|\s)(und|oder|aber|weil|wenn|dass|ob|als|denn|also|dann|der|die|das|den|dem|des|ein|eine|einen|einem|einer|mein|meine|sein|ihr|zu|von|für|mit|ohne|aus|in|im|an|am|auf|bei|über|unter|zwischen|nach|vor|bis|wie|ist|sind|war|wird|soll|kann|ich|wir|äh+|ähm+|hm+|noch|mal|bitte|sag|frag)$/,
  es: /(^|\s)(y|e|o|u|pero|porque|si|cuando|que|como|entonces|también|el|la|los|las|un|una|unos|unas|mi|mis|su|sus|este|esta|a|al|de|del|para|por|con|sin|en|sobre|entre|desde|hasta|es|son|está|están|fue|ser|yo|eh+|em+|este|pues|bueno|dile|pregunta|por favor)$/,
  fr: /(^|\s)(et|ou|mais|parce que|car|si|quand|que|qui|donc|alors|aussi|puis|le|la|les|l'|un|une|des|du|de|d'|mon|ma|mes|son|sa|ses|ce|cette|à|au|aux|pour|par|avec|sans|dans|en|sur|sous|entre|après|avant|jusqu'à|comme|est|sont|était|sera|je|nous|euh+|ben|dis|demande)$/,
  hi: /(^|\s)(और|या|लेकिन|मगर|क्योंकि|अगर|जब|तो|कि|जो|का|की|के|को|से|में|पर|तक|लिए|एक|यह|वह|मेरा|मेरी|मेरे|उम्म*|अं+|फिर)$/,
  ja: /(と|が|を|に|へ|で|の|は|も|や|から|まで|けど|けれど|ので|のに|たら|なら|えっと|えーと|あの|その|それで|そして|あと)$/,
  'pt-BR': /(^|\s)(e|ou|mas|porque|se|quando|que|como|então|também|o|a|os|as|um|uma|meu|minha|seu|sua|este|esta|para|pra|por|com|sem|em|no|na|nos|nas|de|do|da|dos|das|sobre|entre|depois|antes|até|é|são|está|foi|eu|ahn*|hã+|tipo|bom|fala|diz|pergunta)$/,
  'zh-CN': /(和|或者|但是|可是|因为|所以|如果|的话|当|而且|然后|还有|把|被|让|叫|给|对|跟|在|从|到|的|是|有|要|嗯+|呃+|那个|这个|就是)$/,
}
// ...and starts too short to be the whole of it (English): "which agents", "could you", "ask payments",
// "if the tests pass".
const LEAD = '(?:(?:and|so|ok|okay|hey|now|also|right|well|yes|yeah|then|please|just|chief) )*'
const START = new RegExp(`^${LEAD}(?:(?:which|whose|how many|how much|what about|how about)(?: \\S+){0,2}|(?:can|could|would|will) you(?: \\S+)?|(?:(?:can|could|would|will) you )?(?:tell|ask|give|read|remind|show|turn|send|put|let|have) \\S+|(?:(?:can|could|would|will) you )?(?:tell|ask|remind) (?:the|my) \\S+(?: agent)?|(?:if|when|once|after|before|while|unless)(?: \\S+){1,5}|first|(?:.* )?(?:whether|called|named|except))$`)
// ...or a question that may go on: "did the deploy", "is the web agent".
const OPEN = new RegExp(`^${LEAD}(?:is|are|was|were|do|does|did|has|have|can|could|will|would|should) (?:the|my|your|our|this|that|there|any|anyone|anything)(?: \\S+){0,2}$`)
// ...and how a question starts, so a short pause after a whole one is the end of it.
const ASKS = /^((and|so|ok|okay|hey|now|also|right|well) )*(what|what's|whats|who|who's|where|where's|when|why|how|how's|which|is|are|was|were|do|does|did|has|have|can|could|will|would|should|anything|any|was ist|was|wer|wo|wann|warum|wie|welche[rs]?|ist|sind|hat|kann|qué|quién|dónde|cuándo|por qué|cómo|cuál|hay|qu'est-ce|que|qui|où|quand|pourquoi|comment|quel(le)?s?|est-ce|o que|quem|onde|como|qual|tem)\b/
// Something to do rather than something to know: for the Chief of Staff itself, with no look at a quick
// answer first. ("Tell me", "show me" and "let me know" are asking.) In other languages the quick answer
// says it isn't one for it.
const DO = /^((and|so|ok|okay|hey|now|also|right|well|yes|yeah|then|please|just|chief) )*((can|could|would|will) you (please |just )?|please |go (ahead )?and |i (want|need|would like|'d like) you to |let's )?(tell (?!me|us)|ask |send|message|ping|start|stop|restart|run|rerun|re-run|kill|cancel|pause|resume|merge|push|deploy|ship|release|fix|make|create|write|draft|build|add|remove|delete|move|rename|update|change|set|schedule|book|remind|assign|delegate|hand|approve|accept|reject|open|close|review|investigate|look into|find out|figure out|work on|get (?!me up)|have (?!you)|let (?!me)|take|put|use|switch|try|keep|continue|retry|clean|test|check with|follow up|summari[sz]e|research)/
// A few words that only answer something just asked: for whoever asked.
const REPLY = /^(yes|yeah|yep|yup|no|nope|nah|sure|ok|okay|do it|go ahead|please( do)?|not (now|yet)|later|both|neither|all of them|none of them|(the )?(first|second|third|last|other|former|latter)( one)?|that one|this one|either|go for it|sounds good|ja|nein|sí|si|no|oui|non|sim|não|はい|いいえ|हाँ|नहीं|是|对|好|不)( (please|go ahead|do it|do that|thanks|thank you|bitte|por favor|s'il te plaît))*$/

// How finished it sounds: 'more' (it stops on a word nothing ends on), 'done' (a whole question, or one of
// the short things people say whole), or 'maybe'. A transcript ends everything with a full stop, so its marks
// say little: a question mark on a whole question helps, a comma or "…" at the end says more is coming.
export function howDone(s) {
  const raw = String(s || '').trim()
  const w = plain(raw)
  if (!w) return 'maybe'
  if (/(,|…|\.\.\.|、|，|-)$/.test(raw)) return 'more'
  if (saysEnd(raw) || saysStop(raw) || REPLY.test(w) || says(NOD, raw)) return 'done'
  const asked = /[?？]$/.test(raw)
  if (Object.values(MORE).some((r) => r.test(w)) || (!asked && START.test(w))) return 'more'
  if (!asked && OPEN.test(w)) return 'maybe'
  const n = /[぀-ヿ一-鿿]/.test(w) ? w.length / 2 : w.split(' ').length
  if ((n >= 3 && (ASKS.test(w) || asked)) || (n >= 2 && ASKS.test(w) && asked)) return 'done'
  return 'maybe'
}
// How long a quiet after it is the end of it, in ms.
export const quietAfter = (s) => ({ done: 550, maybe: 950, more: 2300 })[howDone(s)]
// How long a quiet after it is before the Chief of Staff has it. A moment more where it may only be the first half:
// people stop for longer than 950 ms in the middle of what they're saying about once in ten times, longer than this
// about once in fifty (pauses of one speaker: half are under 450 to 600 ms, and they spread as a log-normal does).
// ("Okay" or "yes" by itself is mostly how something begins; not as an answer to what it asked.)
export const handAfter = (s, asked = false) => ({ done: 550, maybe: 1400, more: 2300 })[saysNod(s) && !asked ? 'more' : howDone(s)]
// ...and going on this soon after the last word is still the same thing said, with the first of it at the Chief of
// Staff's already.
export const SAME_MS = 4000
export const saysNod = (s) => says(NOD, s)
// A yes to "Still talking?", whatever follows it.
const YES = /^(yes|yeah|yep|yup|sure|ok|okay|(yes )?i'?m (still )?(here|talking|there)|still (here|talking)|i am|keep going|go on|ja|jo|bin (noch )?da|noch da|weiter|s[ií]|sigo aqu[ií]|aqu[ií] estoy|claro|oui|ouais|toujours|je suis (encore |toujours )?l[àa]|continue|sim|estou aqui|ainda|हाँ|हां|जी|मैं यहाँ|はい|うん|います|いるよ|是|对|在|嗯|还在)( |$)/
// (At its end too: with a television on, what's heard may be both.)
const YES_LAST = new RegExp(`(^| )${YES.source.slice(1).replace('( |$)', '$')}`)
export const saysYes = (s) => { const w = plain(s); return YES.test(w) || YES_LAST.test(w) || /^(はい|うん|います|还在|我在|是的|对)/.test(w) }
export const saysDo = (s) => DO.test(`${plain(s)} `)
export const saysReply = (s) => REPLY.test(plain(s))

// Whether words are among those just read aloud, in order: all of one or two, all but one of three or four, most
// of more (speech to text gets some wrong, and the last may have been cut off in the middle: its start is enough).
// What that says of who said them is for converse.js.
export function sameWords(heard, said) {
  const cut = (x) => plain(x).split(' ').filter(Boolean)
  const a = cut(heard)
  const b = cut(said)
  if (!a.length || !b.length) return false
  const same = (w, x, last) => w === x || (last && w.slice(0, 2) === x.slice(0, 2) && w.length > 1 && w.length <= x.length)
  let best = 0
  for (let i = 0; i < b.length; i++) {
    let hit = 0
    let j = i
    a.forEach((w, n) => { const k = b.findIndex((x, m) => m >= j && m - j <= 3 && same(w, x, n === a.length - 1)); if (k >= 0) { hit++; j = k + 1 } })
    if (hit > best) best = hit
  }
  return best >= (a.length < 3 ? a.length : a.length < 5 ? a.length - 1 : a.length * 0.7)
}

const says = (set, s) => { const w = plain(s); return !!w && Object.values(set).some((r) => r.test(w)) }
export const saysEnd = (s) => says(END, s)
export const saysStop = (s) => says(STOP, s)

// Whether what's said a moment after something for the Chief of Staff goes on from it. Not a stop, nor a whole question
// of its own, after something to do or something it has already (gone): that has an answer of its own, sooner.
export const goesWith = (first, then, gone = false) => !justNo(then)
  && !(howDone(first) !== 'more' && (gone || saysDo(first)) && howDone(then) === 'done' && !saysReply(then) && !saysNod(then))

// While something is about to be sent, anything that sounds like a no stops it, wherever it is in what's said:
// sending what somebody tried to stop is far worse than stopping what they meant to send. The words for it in
// every language the speech models here write (Parakeet's 25, and those the app is in), all at once. NO: those
// words; NO_AT: anything that starts so; NO_ALONE: only as the first word, the last, or all of it, as they're
// everyday words in one of the other languages.
const NO = new Set(`no nope nah stop don't dont never abort undo scrap nevermind
nein nee nö nicht nie stopp halt warte warten moment abbruch vergiss
detente deténgase alto nunca olvídalo olvidalo déjalo non pas jamais oublie oubliez laisse attends attendez
fermo ferma basta não nao calma espera esquece niet geen nej inte ikke stanna ei älä seis ära nie przestań czekaj poczekaj zaczekaj
ne nechci stůj přestaň nedělej neposílej stoj prestaň nerob neposielaj nehaj stani čekaj pričekaj prestani nemoj zaustavi
не нет стоп стой стій остановись подожди погоди хватит зачекай почекай ні спри чакай изчакай недей
stai așteaptă asteapta nem állj várj όχι μη μην στοπ nē apstājies pagaidi sustok palauk nereikia tieqaf ieqaf stenna
नहीं मत रुको रुकिए रुक ठहरो रद्द स्टॉप`.split(/\s+/))
const NO_AT = ['stopp', 'cancel', 'abbrech', 'annul', 'arrêt', 'arret', 'detén', 'fermat', 'aspett', 'esper', 'annuler', 'wacht', 'avbryt', 'vänta', 'vent på', 'afbryd', 'lopeta', 'pysäyt', 'peru', 'odota', 'tühista', 'oota', 'anuluj', 'zatrzymaj', 'zruš', 'počkej', 'počkaj', 'ustavi', 'prekli', 'počakaj', 'otkaž', 'отмен', 'остановит', 'зупини', 'скасуй', 'спрете', 'opreșt', 'oprest', 'mégse', 'töröl', 'σταμάτ', 'ακύρω', 'περίμεν', 'atcel', 'atšauk', 'waqqaf', 'ikkanċell']
const NO_ALONE = new Set('para pare parar parad wait nu not vent'.split(' '))
const NO_FIRST = new Set(['nu', 'not']) // (only as the first: "not staging", but "why not?")
const NO_SAID = /(^| )(wait|hold (on|it|off)|hang on|do not|not (that|this|yet|now|so fast|the|to)|forget (it|that)|leave (it|that)|take (that|it) back|lass (das|es)|un momento|un instant|une seconde|um momento|lascia (stare|perdere)|laat maar|låt bli|lad være|brich ab|बंद करो)( |$)/
const NO_IN = /いや|いいえ|だめ|ダメ|止め|とめ|やめ|ストップ|キャンセル|中止|取り消|送らない|待って|まって|違う|ちがう|不|别|停|取消|等等|等一下|算了|慢着/
// What people say with it, that asks for nothing else ("no, please don't send it to payments").
const WITH_NO = new Set(`it that this them one ones him her to the a please just now yet right away ok okay oh uh um hey sorry actually wait send sending go going thanks thank you i said do not on hold hang off back leave forget take so fast all of mind
bitte das es mal doch jetzt ab brich lass schick senden schicken abschicken lo la eso esto por favor un momento envíes mandes envíe mande le l'envoie l'envoyez envoie envoyer ça s'il te vous plaît seconde instant tomber
non lo la questo inviare mandare stare perdere lascia não isso manda envia envie mande um por het maar niet doen den det å at skicka send ikke ei sitä tego to wysyłaj`.split(/\s+/))
const isNo = (w, i, all) => NO.has(w) || NO_AT.some((x) => w.startsWith(x)) || (NO_ALONE.has(w) && (i === 0 || (i === all.length - 1 && !NO_FIRST.has(w))))
export const saysNo = (s) => { const w = plain(s); return !!w && (saysStop(w) || NO_IN.test(w) || NO_SAID.test(w) || w.split(' ').some(isNo)) }
// Whether there's a no (or a stop) in it that isn't in what was just read aloud, with the word after it: then
// it's theirs, however many of the other words were read ("don't run the refund test" over "run the refund test").
export function noOfTheirs(heard, said) {
  const w = plain(heard)
  const read = ` ${plain(said)} `
  if (!w) return false
  if (saysStop(w)) return true
  if ([...w.matchAll(new RegExp(NO_IN, 'g'))].some((m) => !read.includes(w.slice(m.index, m.index + m[0].length + 1).trim()))) return true
  // With the word after it (the last one heard may be only its beginning); with none, only where the reading stopped.
  const inIt = (no, i, all) => (all[i + 1] ? read.includes(` ${no} ${all[i + 1]}${all[i + 2] ? ' ' : ''}`) : read.endsWith(` ${no} `))
  if ([...w.matchAll(new RegExp(NO_SAID, 'g'))].some((m) => !inIt(m[0].trim(), 0, [null, ...w.slice(m.index + m[0].length).split(' ').filter(Boolean)]))) return true
  return w.split(' ').some((x, i, all) => isNo(x, i, all) && !inIt(x, i, all))
}
// Whether that's all it says (to: who it was going to, by name); else there's more to it, for the Chief of Staff.
export function onlyNo(s, to = '') {
  const w = plain(s)
  if (saysStop(w)) return true
  const names = new Set(plain(to).split(' '))
  return NO_IN.test(w) ? w.replace(/ /g, '').length <= 12 : w.split(' ').every((x, i, all) => isNo(x, i, all) || WITH_NO.has(x) || names.has(x))
}
// Nothing but a no, with one in it ("thanks" and "okay" only go with one).
const NO_THANKS = /^((nein|nee) danke|no gracias|non merci|no grazie|não obrigad[oa]|(stop|halt) (right )?there)$/
export const justNo = (s) => (saysNo(s) && onlyNo(s)) || NO_THANKS.test(plain(s))

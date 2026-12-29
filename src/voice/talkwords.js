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
const says = (set, s) => { const w = plain(s); return !!w && Object.values(set).some((r) => r.test(w)) }
export const saysEnd = (s) => says(END, s)
export const saysStop = (s) => says(STOP, s)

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
const NO_ALONE = new Set('para pare parar parad wait nu vent'.split(' '))
const NO_SAID = /(^| )(wait|hold (on|it|off)|hang on|do not|not (that|this|yet|now|so fast|the|to)|forget (it|that)|leave (it|that)|take (that|it) back|lass (das|es)|un momento|un instant|une seconde|um momento|lascia (stare|perdere)|laat maar|låt bli|lad være|brich ab|बंद करो)( |$)/
const NO_IN = /いや|いいえ|だめ|ダメ|止め|とめ|やめ|ストップ|キャンセル|中止|取り消|送らない|待って|まって|違う|ちがう|不|别|停|取消|等等|等一下|算了|慢着/
// What people say with it, that asks for nothing else ("no, please don't send it to payments").
const WITH_NO = new Set(`it that this them one ones him her to the a please just now yet right away ok okay oh uh um hey sorry actually wait send sending go going thanks thank you i said do not on hold hang off back leave forget take so fast all of mind
bitte das es mal doch jetzt ab brich lass schick senden schicken abschicken lo la eso esto por favor un momento envíes mandes envíe mande le l'envoie l'envoyez envoie envoyer ça s'il te vous plaît seconde instant tomber
non lo la questo inviare mandare stare perdere lascia não isso manda envia envie mande um por het maar niet doen den det å at skicka send ikke ei sitä tego to wysyłaj`.split(/\s+/))
const isNo = (w, i, all) => NO.has(w) || NO_AT.some((x) => w.startsWith(x)) || (NO_ALONE.has(w) && (i === 0 || (i === all.length - 1 && w !== 'nu')))
export const saysNo = (s) => { const w = plain(s); return !!w && (saysStop(w) || NO_IN.test(w) || NO_SAID.test(w) || w.split(' ').some(isNo)) }
// Whether that's all it says (to: who it was going to, by name); else there's more to it, for the Chief of Staff.
export function onlyNo(s, to = '') {
  const w = plain(s)
  if (saysStop(w)) return true
  const names = new Set(plain(to).split(' '))
  return NO_IN.test(w) ? w.replace(/ /g, '').length <= 12 : w.split(' ').every((x, i, all) => isNo(x, i, all) || WITH_NO.has(x) || names.has(x))
}

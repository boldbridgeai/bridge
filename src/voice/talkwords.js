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

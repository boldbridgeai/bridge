// Whether something a bot remembers has somebody's name in it (botforget.js), for one who said
// !forget me. People choose what they're called there, and it may be anything ("Will", "Dana (they/them)",
// a list of words), so a name counts only whole, or by its first name, and only when it is one:
//   - without what's added to it (in brackets, or after a comma, a dash or a bar), one to five words, and
//     no number in it;
//   - never one everyday word (Will, Mark, Office); a name all of everyday words (Mark Price) only where
//     it's written with its capitals;
//   - its first name alone (Dana, of Dana Whitfield) only with a capital, and never an everyday word or one
//     of a letter or two.
// Their id on the platform, which they don't choose, always counts.
const EVERYDAY = new Set((`
a able about above accept access account across act action active add address after again against age agenda agent ago agree ahead aim air alert all allow almost alone along already also always am amount an analysis and angel animal announcement another answer any anyone anything app apple approval approve april archive are area argue arm army around arrive art as ask asset at attack audit august autumn available away
baby back backup bad badge bag balance ball bank banner bar base basic basket batch bay be beach bean bear beat beautiful because bed been before begin behind being believe bell below benefit berry best beta better between beyond big bill bird birth bit black block blog blue board boat body bond bonus book boost border boss bot both bottom box boy branch brand break bridge brief bright bring broken brook brother brown bud budget bug build building burn bus business busy but button buy buyer by
cake calendar call calm camera camp campaign can cancel candy car card care carol carry case cash cat catch cause cell center central centre chance change channel chapter charge charity chart chase chat cheap check chef cherry chest chief child choice choose church circle city claim class clay clean clear clerk click client cliff climb clinic clock close closed cloud club coach coast coat code coffee cold collect college color colour come comment commit common community company compare complete computer concern confirm connect consider contact content contest continue contract control cook cool copy core corn corner corporate cost could council count country couple course court cover craft crash cream create credit crew crisis cross crown cup current customer cut cycle
daily daisy damage dark data database date dawn day days dead deadline deal dealer dean dear death debt december decide decision deep default delay delete deliver delivery demand demo department deploy deposit depth design desk destiny detail develop device did diet difference different digital direct direction director discount discuss dish do doc doctor document does dog dollar done door double down download draft draw dream dress drink drive driver drop dry due during duty
each ear earl early earn earth east easter easy eat edge edit editor effect effort eight either election else email emergency employee empty end energy engine engineer engineering english enjoy enough enter entry equal error escape even evening event ever every everyone everything example except exchange excited expense expert explain export extra eye
face facility fact fail fair faith fall false family fan far farm fast father favour favor february fee feed feedback feel fell female few field fight figure file fill film final finance find fine finger finish fire firm first fish fit five fix flag flat fleet flight floor flora flow flower fly focus folder follow food foot football for force forecast foreign forest forget form forward found four fox frank free fresh friday friend from front fruit fuel full fun fund funding funny future
gallery game garage garden gas gate gave gay gem general get gift ginger girl give given glad glass global go goal god gold golden gone good got government grace grade grand grant graph grass great green grey gross ground group grow growth guard guest guide gun guy
had hair half hall hand handle happen happy harbor harbour hard hardware harmony has have hazel he head health hear heart heat heather heavy held hello help her here hero herself hi high hill him himself hire hiring his history hit hold holiday holly home honest honey hope horse hospital host hot hotel hour house how however huge human hundred hunt hunter hurt husband
i ice idea if image impact import important improve in incident include income increase index industry info information inside instead insurance interest internal internet interview into inventory investor invoice iris iron is island issue it item its itself ivory ivy
jacket january jasmine jet jewel job join joint joke journal journey joy judge juice july jump june junior just justice
keep key kid kill kind king kit kitchen knight know known
lab label labour lake lamp land lane language large last late later launch law lawyer lay layer layoff layout lead leader leaf league learn lease least leave led left leg legal lemon less lesson let letter level liberty library licence license lie life lift light like lily limit line link lion list listen little live load loan local location lock log logo long look lord lose loss lost lot love low loyal luck lucky lunch
machine mad made magic mail main major make male mall man manage manager management manual many map march margin mark market marketing marriage mars mason master match material matter max may maybe me meal mean measure media medical meet meeting member memory men mention menu mercury mercy merger message metal method metro middle might mike mile milk miller million mind mine minister minor minute miss missing mission mistake mix mobile mode model modern moment monday money monitor month moon more morning most mother motion mountain move movie mr much museum music must my myself
nail name narrow nation national natural nature near need negative net network never new news next nice nick night nine no noble noon nor normal north not note nothing notice november now number nurse
oak object ocean october of off offer office officer official often oil ok okay old olive on once one online only open opening operation operations option or orange order organization other our ourselves out outage outside over own owner
pack package page paid pain paint pair palm panel panic paper parent paris park parker part partner party pass password past patch path patience patient pause pay payment payroll peace pearl penny people per percent perfect perhaps period permission permit person pet phase phone photo pick picture piece pilot pine pink pipe pipeline place plan plane planning plant platform play player please plus pocket point police policy pool poor pop port position positive possible post potential pound power practice prepare present president press pretty prevent price pricing prince princess print priority prison private prize probably problem process produce product production professional profile profit program project promise promotion proof proposal protect provide public publish pull purchase purple push put
quality quarter queen question queue quick quiet quite quote
race radio rain raise range rate raw ray reach read ready real really reason receipt receive recent record recovery red redundancy reef refund region register regular reject release remember reminder remote remove renewal rent repair repeat replace reply report request require research reset resign resignation resource response rest restaurant result retail return revenue review reward rich ride right ring rise risk river road rob robin robot rock role roll roof room root rose round route row royal ruby rule run rush
sad safe safety saint salary sale salt same sand sandy saturday sauce save say scale scan schedule school science scope score screen sea seal search season seat second secret section secure security see seed seem self sell send senior sense sent september series serious serve server service session set settle seven several severance shall shape share shareholder she sheet shell shelf shift ship shipment shipping shoe shop short shot should show shut sick side sierra sign signal silver similar simple since single sister sit site six size skill skin sky sleep slow small smart smile smith snow so social soft software sold sole solution some someone something son song soon sorry sort soul sound source south space speak special speed spend sport spring square stack staff stage stand standard star start state statement station status stay step stick still stock stone stop storage store storm story strategy stream street stress strike string strong structure student studio study stuff style subject success such sue suggest suite summer summit sun sunday sunny supplier supply support sure surgery surprise survey sweet switch system
table take talk tank target task tax taylor tea teach teacher team tech technical technology tell ten term terry test text than thank thanks that the their them then theory there these they thing think third this those thought thousand three through thursday ticket tie tiger time tiny tip title to today together token told tom tomorrow tone tonight too took tool top topic total touch tour toward tower town toy track trade traffic trail train trainer training transfer transport trash travel treat tree trial trip trouble truck true trust truth try tuesday turn turner tv twice two type
under understand union unit united university unless until up update upgrade upload upon us use used user usual
vacation valley value van various vendor venue version very victor victory video view village violet virus vision visit voice volunteer vote
wade wage wait walk walker wall want war ward warehouse warm warning was wash waste watch water wave way we weak wealth weather web website wednesday week weekend weekly weight welcome well went were west what wheel when where whether which while white who whole why wide wife wild will willow win wind window wine wing winner winter wire wise wish with within without woman women wonder wood word work worker workshop world worry worth would write writer wrong
yard yeah year yellow yes yesterday yet you young your yourself youth
zero zone
absence accident acquisition acquire affair allergy appraisal arrest assault bankrupt bankruptcy boycott breakup buyout cancer closure
compensation complaint compliance contractor counsel dismissal disability dispute divestment dividend divorce downsizing embargo equity eviction
exit expansion firing flu forecast fraud freeze funeral furlough grievance handover harassment headcount illness immigration injury insolvency
investigation invention ipo lawsuit liability liquidation litigation loan maternity medication merge misconduct mortgage negotiation notice
offshore outsourcing overtime parental paternity patent penalty pension pilot pregnancy pregnant probation promotion raid recall
receivership relocation reorganisation reorganization restructure restructuring retire retirement rumour rumor scandal settlement sickness spinoff
strike subpoena sue surgery suspension takeover tariff tender termination theft therapy trademark tribunal union valuation vacancy violation visa
warrant whistleblower withdrawal`).trim().split(/\s+/))
const everyday = (w) => { const x = w.toLowerCase(); return EVERYDAY.has(x) || [[/s$/, ''], [/es$/, ''], [/ies$/, 'y'], [/ed$/, ''], [/ed$/, 'e'], [/ing$/, ''], [/ing$/, 'e']].some(([end, to]) => end.test(x) && x.length > 4 && EVERYDAY.has(x.replace(end, to))) }
const CASED = /[\p{Lu}\p{Ll}]/u
const words = (s) => String(s).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean)

// The names there are in one they've been called: [{ as (how they write it), words, strict (only with its
// capitals), first (a first name alone: only with a capital) }].
function namesIn(called) {
  const plain = String(called || '').normalize('NFKC').replace(/[([{<（【].*?(?:[)\]}>）】]|$)/gu, ' ').split(/[|/;•·~]|\s[-–—]+\s|[–—]/u)[0]
  const parts = plain.split(/[,，、]/u)
  const [last, first, ...more] = parts.map(words)
  // ("Chen, Alex" is Alex Chen.)
  const all = first?.length && first.length < 3 && last.length < 3 && !more.length ? [[parts[0], last], [`${parts[1]} ${parts[0]}`, [...first, ...last]]] : [[parts[0], last]]
  return all.filter(([, l]) => l.length && l.length < 6 && !l.some((w) => /\p{N}/u.test(w)) && (l.length > 1 || (!everyday(l[0]) && [...l[0]].length > 1)))
    .flatMap(([as, l]) => [
      { as: as.replace(/^[^\p{L}]+|[^\p{L}\p{M}]+$/gu, ''), words: l, strict: l.every(everyday) || (l.length === 1 && [...l[0]].length < 4 && CASED.test(l[0])) },
      ...(l.length > 1 && [...l[0]].length > 2 && CASED.test(l[0]) && !everyday(l[0]) ? [{ as: l[0].replace(/^./u, (c) => c.toUpperCase()), words: [l[0]], first: true }] : []),
    ]).filter((x) => !x.strict || x.words.every(capital)) // (one that would never be found)
}
const capital = (w) => /^\p{Lu}/u.test(w)
// names: all they've been called; id: theirs on the platform. looks: those it can look for, as they write
// them. idIn, nameIn: whether a text has it.
export function finder(names, id) {
  const l = [...names].flatMap(namesIn)
  const same = (w, x, { strict, first }) => (strict ? w === x : (!first || capital(w)) && w.toLowerCase() === x.toLowerCase())
  return {
    looks: [...new Set(l.map((x) => x.as))],
    idIn: (text) => String(id || '').length > 5 && String(text || '').includes(String(id)),
    nameIn(text) {
      if (!l.length) return false
      const t = String(text || '').normalize('NFKC')
      const has = words(t)
      // (In a script without spaces or capitals, anywhere in it.)
      return l.some(({ words: n, ...x }) => (n.some((w) => CASED.test(w)) ? has.some((_, i) => n.every((w, j) => has[i + j] !== undefined && same(has[i + j], w, x))) : t.replace(/\s+/gu, '').includes(n.join(''))))
    },
  }
}

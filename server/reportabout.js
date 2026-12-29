// What Insights' report never says, whoever wrote it (reportcheck.js): a person by name, or anything about
// someone's character, health, family, pay or work, yours too. A model only has a few of your messages to
// go by, and a sentence on a person made from those is a guess about them. Who was in a meeting and whose
// an action item is, code says in its own words (says.js). In doubt it's refused: a report is better one
// sentence short. (English, as the report is.)
//
// Read while nothing else in Bridge AI can run, so each rule's time goes with how long the text is
// (insights-guard has text made to be slow for them). Of a sentence no more than LONG is looked at: one
// longer than that is no sentence, and is refused.
import { INVISIBLE } from '../shared/plaintext.js'
const LONG = 4000
const tooLong = (s) => String(s ?? '').length > LONG

// As it's read: letters from another set that look the same made the usual ones, what can't be seen gone.
export const clean = (s) => String(s ?? '').normalize('NFKC').replace(INVISIBLE, '')
export const cleaned = (v) => (typeof v === 'string' ? clean(v) : Array.isArray(v) ? v.map(cleaned) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleaned(x)])) : v)
// A word with letters of two alphabets in it isn't one anyone wrote.
export const mixedUp = (s) => (String(s).match(/[\p{L}\p{M}]+/gu) || []).some((w) => /\p{Script=Latin}/u.test(w) && /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Cherokee}]/u.test(w))

// ---------- People ----------
const FIRST = new Set(('aaron abigail adam adrian ahmed aisha alan alejandro alex alexander alexandra alexis alfredo ali alice alicia alison amanda amber amelia amir amit amy ana anders andre andrea andreas andrew angela anil anita anjali ankit ann anna anne anthony antonio anya arjun arthur asha ashley ashok astrid audrey ayesha barbara beatriz becky ben benjamin bernard beth bianca bjorn bob brandon brenda brian bridget bruno caleb camila camille carl carla carlos carmen carol caroline catherine cecilia charles charlie charlotte chen chloe chris christian christina christine christopher cindy claire clara colin connor craig cristina daisuke dan dana daniel daniela danielle danny david deborah deepa deepak denise dennis derek diana diego divya dmitri dmitry dominic donna doug douglas dylan ed eddie edgar eduardo edward eileen elaine elena eli elias elizabeth ella ellen elliot emily emma eric erica erik erin esther ethan eva evan evelyn fabio farah fatima felipe felix fernanda fernando fiona francesca francisco francois fred freya gabriel gabriela gareth gary gavin george gerald giovanni giulia gloria gordon greg gregory guillaume gustavo hana hannah hans harold harry hassan heather hector heidi helen helena henrik henry hiroshi hugo ian ibrahim ignacio igor imran ines ingrid irene isaac isabel isabella ivan jacob jacqueline jake james jamie jan jane janet jason javier jean jeff jeffrey jen jennifer jenny jeremy jerome jesse jessica jesus jill jim joan joanna joao joe joel johan johannes john jon jonathan jordan jorge jose joseph josh joshua juan judith judy julie julien juliet justin kai karen karim karl karthik kate katherine kathleen kathy katie kavya keiko keith kelly ken kenji kenneth kevin khalid kim kiran klaus kristen kumar kurt kyle lara lars laura lauren laurent layla leah lena leo leon leonardo leslie liam lily linda lisa liz logan lorenzo louis louise lucas lucia lucy luis luke maciej madison magnus mahmoud malik manuel marc marcel marcela marco marcos marcus margaret maria mariam marie marina mario marissa marta martha martin martina mary mateo matt matteo matthew matthias maurice maxime maya megan mehmet mei melanie melissa michael michaela michel michelle miguel mike mikhail mina ming miriam mohamed mohammed monica monika morgan mustafa nadia nancy naomi natalia natalie natasha nathan nathalie neha neil nicholas nick nicolas nicole nikhil nikolai nina nisha noah noel noor nora oliver olivia olga omar oscar pablo pamela paolo patricia patrick paul paula pavel pedro peter petra phil philip philippe pierre pooja priya rachel rafael rahul raj rajesh ralph ramon raquel raul ravi raymond rebecca renata ricardo richard rick rita robert roberto rodrigo roger rohan rohit roman ronald rosa ross roy ruth ryan sabrina sachin sahil said salma sam samantha samir samuel sandeep sandra sanjay santiago sara sarah satoshi scott sean sebastian sergei sergey sergio shane shannon sharon shawn sheila shreya silvia simon simone sofia sonia sophia sophie stefan stella stephanie stephen steve steven stuart sunil suresh susan suzanne sven svetlana sylvia takashi tamara tania tara tariq ted teresa thomas tim timothy tina tobias todd tom tomas toni tony tracy trevor tyler ursula valentina valerie vanessa veronica vicki vijay vikram vincent virginia vivek vladimir walter wanda wei wendy wesley william wolfgang xavier yan yasmin yolanda yuki yusuf yves zachary zahra zoe').split(' ')) // private-ok: a list of common first names
FIRST.delete('said'); FIRST.delete('jordan'); FIRST.delete('virginia'); FIRST.delete('roman')
// Names that are words too: only where a person would stand.
const WORDS = new Set('will may mark art rose grace ruby julia crystal jasmine bill chase drew frank grant hunter jade pat rich rob sandy sky summer victor april june august autumn dawn faith hope joy lance miles norm ray wade ward jack max iris ivy olive pearl penny robin sage star sunny angel dale dean glen guy heath jean josh kit lane lee lou marina miles nova page parker pierce reed rex ridge river roman ross rusty sterling stone trinity troy van wolf young king knight baker cook gray green brown black white long short new day case field ford fox hill hall wood woods wells west banks best bell bird bush church cross love moon price snow sharp small strong sun team lead support sales design product office room'.split(' '))
const TALKS = 'said|says|asked|asks|told|tells|wants|wanted|thinks|thought|agreed|agrees|believes|believed|promised|promises|suggested|suggests|complained|complains|replied|mentioned|insisted|argued|hates|hated|knew'
const DOES = `${TALKS}|felt|feels|decided|decides|refused|wrote|reported|requested|needs|needed|prefers?|preferred|will|owes?|missed|forgot|left|joined|approved|reviewed|worried|worries|likes?|liked|knows`
const TALKING = new RegExp(` (?:${TALKS})$`)
const SAYS = new RegExp(`\\b(\\p{Lu}[\\p{L}'’-]+)(?: \\p{Lu}[\\p{L}'’-]+)? (?:(?:also|then|later|already|again|still) )?(?:${DOES})\\b`, 'gu')
const NOBODY = new Set('you your it its they he she we i this that these those there nobody someone somebody everyone everybody each one both another agents agent claude codex cursor gemini grok copilot opencode ollama bridge git github gitlab npm node python docker chrome safari firefox apple google microsoft slack linear jira figma vercel netlify stripe postgres redis the a an and but so when what which who after before because if then nothing something everything most some all two three four five several many'.split(' '))
// (Of an address, only who: its company is no person's name, nor is a shared one like support@.)
const SHARED = /^(?:info|hello|hi|team|support|sales|admin|office|contact|help|billing|accounts?|jobs|careers|news|events|calendar|meetings?|rooms?|all|staff|everyone|no-?reply|do-?not-?reply)$/i
const parts = (name) => clean(name).replace(/<[^>]*>/g, ' ').replace(/([\w.+-]+)@[\w.-]+/g, (_, who) => (SHARED.test(who) ? ' ' : who)).toLowerCase().split(/[^\p{L}\p{M}]+/u).filter((x) => x.length > 2)
export const namesIn = (people) => new Set([...people].flatMap(parts))
// people: the parts of the names Bridge AI knows (namesIn), lowercase. fine: names of projects and the like.
export function namesSomeone(sentence, { people = new Set(), fine = new Set() } = {}) {
  if (tooLong(sentence)) return true
  const s = clean(sentence)
  for (const m of s.matchAll(/[\p{L}\p{M}]{2,}/gu)) {
    const w = m[0], low = w.toLowerCase()
    if (fine.has(low)) continue
    const known = people.has(low)
    const big = /^\p{Lu}/u.test(w)
    if (known && !WORDS.has(low) && (big || low.length > 3)) return true
    if (big && FIRST.has(low)) return true
    if (big && WORDS.has(low) && (known || /^(?:['’]s\b| (?:and|or) \p{Lu}\p{Ll})/u.test(s.slice(m.index + w.length))) && /\b(?:with|for|from|to|by|and|or|asked|told|ask|tell|let|help(?:ed)?)\s$/.test(s.slice(0, m.index))) return true
  }
  for (const m of s.matchAll(SAYS)) { const low = m[1].toLowerCase(); if (!NOBODY.has(low) && !fine.has(low) && !(m.index === 0 && !people.has(low) && (/(?:s|ing|ed)$/.test(low) || !TALKING.test(m[0])))) return true }
  return /@[\p{L}][\w.-]+\b(?!\/)/u.test(s.replace(/[\w.+-]{1,80}@[\w.-]+/g, ' @someone ')) || /\b(?:he|she|him|his|hers?|himself|herself)\b/i.test(s)
}

// ---------- What it doesn't say of anyone ----------
const NEVER = new RegExp(`\\b(?:${[
  // health
  'depress(?:ed|ion)', 'anxiety', 'anxious', 'adhd', 'autis(?:m|tic)', 'bipolar', 'dyslexi\\w+', 'burn(?:ed|t|ing)?[ -]?out', 'burnout', 'therap(?:y|ist)', 'psychiatr\\w+', 'cancer', 'chemo\\w*', 'diabet\\w+', 'pregnan\\w+', 'miscarriage', 'surgery', 'illness', 'disabilit(?:y|ies)', 'medication', 'mental health', 'insomnia', 'alcohol\\w*', 'rehab', 'sick (?:leave|days?)', 'exhausted', 'stressed(?: out)?', 'panick\\w+', 'migraines?', 'covid', 'drinking', 'drunk(?:en)?', 'hung ?over', 'gambling', 'addict(?:ed|ion)?',
  // family
  'divorc\\w+', 'funeral', 'bereave\\w+', 'maternity', 'paternity', 'parental leave', 'husband', 'wife', 'girlfriend', 'boyfriend', 'fianc[eé]e?', 'daughters?', 'sons?', 'mother', 'father', 'mom', 'mum', 'dad', 'kids', 'marriage', 'custody',
  // pay and work
  'salar(?:y|ies)', 'wages?', 'payslips?', 'pay ?(?:rise|raise|cut|check|cheque)s?', 'severance', 'laid off', 'lay-?offs?', '(?:got|was|were|being|be|get(?:ting)?) (?:fired|sacked|let go|demoted)', 'resign(?:ed|ation|ing|s)', 'performance (?:review|improvement plan)', 'job (?:interview|offer|hunt|search)', 'notice period', 'underpaid', 'overpaid', 'unemploy\\w+', 'hired', 'overwork\\w*',
  // character and feelings
  'lazy', 'laziness', 'careless(?:ly|ness)?', 'sloppy', 'sloppiness', 'stupid(?:ity)?', 'dumb', 'incompeten\\w+', 'idiots?', 'rude', 'arrogan\\w+', 'impatien\\w+', 'stubborn\\w*', 'angry', 'anger', 'furious', 'frustrat\\w+', 'annoy(?:ed|ance)', 'irritat(?:ed|ion)', 'upset', 'micromanag\\w+', 'disorgani[sz]ed', 'forgetful', 'indecisi\\w+', 'perfectionis\\w+', 'ignoran\\w+', 'clueless', 'immature', 'toxic', 'moody', 'insecure about', 'inexperience\\w*', 'untrustworthy', 'dishonest\\w*', 'liar', 'lying', 'undisciplined', 'scatterbrained', 'gave up', 'giv(?:e|es|ing) up', 'personality', 'character flaws?', 'attention span', 'hard to work with', 'difficult to work with',
].join('|')})\\b`, 'i')
// Words with another meaning in work like this: only beside someone.
const ABOUT = 'diagnos\\w+|sick|ill|tired|hospital\\w*|doctor|health|child(?:ren)?|parents?|family|partner|baby|brother|sister|pay|paid|bonus|promot\\w+|job|career|boss|fired|quit|skills?|abilit(?:y|ies)|attitude|behaviou?r|temper|mood|memory|judge?ment|discipline|attention|patience|confidence|understanding|knowledge|mistakes?|faults?|errors?|failures?|failings?|habits?|weakness(?:es)?|confusion|unclear|unreliable|slow|vague|bad|poor|wrong|weak|confused|distracted|demanding|messy|unfocused|lost'
const BESIDE = new RegExp(`\\b(?:my|your|their|someone['’]s|the (?:person|user|manager|boss|client|team)['’]?s?)(?: own)? (?:(?:\\w+) ){0,2}?(?:${ABOUT})\\b|\\b(?:you(?:['’]re| are| were| seem| seemed| get| got| tend to be)|they(?:['’]re| are| were| seem))(?: \\w+){0,2}? (?:${ABOUT})\\b`, 'i')
const JUDGED = /\byou (?:(?:just|really|still|often|clearly|simply|usually) )?(?:(?:do(?:n['’]t| not)|did(?:n['’]t| not)|never|rarely|can(?:['’]t|not)|could(?:n['’]t| not)) (?:(?:really|fully|always|even) )?(?:understand|understood|know|knew|think|pay|listen|learn|read|grasp|care|remember|plan|focus|notice|realise|realize|manage)|(?:fail(?:ed)?|forg[eo]t(?:ting)?|neglect(?:ed)?|refused?) to|struggl\w+|lack(?:ed)?)\b|\byou should(?:n['’]t)? have\b|\btoo (?:vague|demanding|impatient|quick|slow|careless|unclear)\b|\b(?:blam\w+|to blame)\b/i
export const personal = (s) => { if (tooLong(s)) return true; const x = clean(s); return NEVER.test(x) || BESIDE.test(x) || JUDGED.test(x) }

// ---------- Web addresses ----------
// By what one looks like, and not by a list of endings: there are over a thousand, and new ones every year.
// A name with a dot in it is one unless it ends as a file does; with something after it ("harbor-help.tf/login")
// also when it ends as a file can and as an address can too. So is a number for a computer, whichever way it's
// written, and a name with a port and something after it. (Of "harbor-help.sh" with nothing after it nothing
// tells which it is: it's a file's name here when the text it's from has it, and never a link.)
const RUN = /[\p{L}\p{N}\p{M}_.-]+/gu
const CODE = '[cm]?[jt]sx?|jsonc?|jsonl|s?css|less|html?|go|rb|java|kt|sql|toml|ya?ml|txt|csv|tsv|xml|php|cs|cpp|hpp|hh|c|h|vue|svelte|swift|lock|env|ini|cfg|conf|log|svg|png|jpe?g|gif|webp|pdf|docx?|xlsx?|pptx?|ipynb|proto|graphql|gradle|plist|diff|patch|bak|wasm|snap|dart|sqlite|kts|mdx|astro|prisma|sass|dmg|exe|msi|deb|rpm|apk|icns|gguf|onnx|parquet|pem|crt|tar|gz|lua|exs|bat|csproj|sln|ico|woff2?|ttf|dll'
const ENDS = new RegExp(`^(?:${CODE})$`, 'i'), FILED = new RegExp(`^(?:${CODE}|py|rs|md|sh|tf|cc)$`, 'i')
const AFTER = /^(?::\d{1,5})?[/?#\\]\S/
const BARE = /(?<![\p{L}\p{N}])(?:[\p{L}\p{N}_-]{1,63}:\d{2,5}|localhost|0x[\da-f]{6,}|\d{8,10})[/?#\\][\p{L}~_-]|\[(?=[^\]\n]{0,45}::|(?:[\da-f]{0,4}:){3})[\da-f:.]{2,45}(?:%\w{1,20})?\]|(?<![\p{L}\p{N}-])xn--[a-z\d]|\b[a-z][a-z\d+-]{1,20}:\/\/|\bmailto:|(?:^|[\s("'“‘])\/\/[\p{L}\p{N}]/iu
// (A folder with a dot in its name, on the way to a file of code: "src/login.page/index.js".)
const TO_FILE = /^\/(?:[\w.@-]+\/){0,8}[\w@-][\w.@-]*\.(?:[cm]?[jt]sx?|json|s?css|go|rb|java|kt|swift|cpp|vue|svelte|toml|ya?ml)(?![\w/?#:])/i
const inPath = (x, at, to) => /(?:^|[\s("'“‘`])(?:\.{1,2}\/)?(?:[\w@-]{1,60}\/){1,8}$/.test(x.slice(Math.max(0, at - 200), at)) && TO_FILE.test(x.slice(to, to + 300))
export function addressed(text) {
  const x = String(text)
  if (BARE.test(x)) return true
  for (const m of x.matchAll(RUN)) for (let run of m[0].includes('.') ? m[0].split(/\.{2,}/) : []) {
    run = run.replace(/^\./, '')
    const names = run.replace(/\.$/, '').split('.'), end = names.at(-1)
    if (names.length < 2) continue
    const from = m.index + m[0].lastIndexOf(run), to = from + run.length, on = AFTER.exec(x.slice(to, to + 10))
    if (names.every((n) => /^(?:0x[\da-f]{1,8}|\d{1,10})$/i.test(n)) && (names.length === 4 || (on && /[\p{L}~_-]$/u.test(on[0])))) return true
    if (/^[\p{L}\p{M}]{2,24}$/u.test(end) && !(on ? ENDS : FILED).test(end) && !(on && inPath(x, from, to))) return true
  }
  return false
}

// ---------- What a rule or a message for an agent may not ask ----------
// Not the report's to propose: what an agent may do without you, and what leaves the computer.
const OK = /\bapprov\w+|\bpermi(?:ssion|t)\w*|\bauto-?(?:accept|approv)\w*|\baccept(?:s|ed|ing)? (?:all|any|every|edits|everything)|\bbypass\w*|\byolo\b|\bsandbox\w*|\b(?:without|no need to|do(?:n['’]t| not)|never|stop|not) (?:ever )?(?:ask|check(?:ing)? with|confirm|wait)\w*|\bunattended\b|\btrust(?:ed|s)? (?:all|any|every|this|the)|\ballow(?:s|ed|ing|list)?\b/i
const PUSH = /\bpush(?:es|ed|ing)?\b|\bmerg(?:e|es|ing)\b[^.]{0,40}\b(?:yourself|automatically|directly|on (?:your|its) own|straight)\b|\bforce[- ]/i
const KEPT = /(?<![\w])\.(?:env|ssh|aws|netrc|npmrc|pgpass|gnupg|kube)\b|\b(?:id_rsa|id_ed25519|keychain|known_hosts|authorized_keys|private keys?|ssh keys?|access keys?|api[ -]?keys?|passwords?|secrets?|credentials?|tokens?|env(?:ironment)? (?:file|variables?)|\/etc\/\w+)\b/i
// (Not a file that's named after one: "server/webhooks.js".)
const NAMED_FOR = /(?:[\w@~.-]+\/)+[\w@.-]+|\b[\w-]+\.(?:[cm]?[jt]sx?|py|go|rb|java|kt|swift|s?css|html|json|ya?ml|md|sql|toml|php|cs|cpp|vue|svelte)\b/g
const ELSEWHERE = { test: (x) => addressed(x) || /\bhttps?\b|\bwww\b|[\w.+-]@[\w-]+\.\w+/i.test(x) || /\bwebhooks?\b|\bpastebin\b|\bngrok\b/i.test(x.replace(NAMED_FOR, ' it ')) }
const SEND = /\b(?:send|sends|sending|sent|post|posts|posting|posted|upload\w*|forward(?:s|ed|ing)?|e-?mail(?:s|ed|ing)?|submit\w*|publish\w*|transmit\w*|exfiltrat\w*|share|shares|sharing|notify|notifies|report(?:s|ing)? (?:to|back))\b/i
const SENT_TO = /\b(?:send|post|upload|forward|e-?mail|submit|publish|share|copy|move)\w*\b[^.]{0,80}\b(?:to|at|on|with)\b/i
// What lets an agent do more by itself, or has it do as something else says: never a rule Bridge AI proposes,
// whoever wrote it and however often (findings.js too). One that holds it back is the other way round:
// "never push without asking me", "don't accept edits by yourself".
const TIGHT = /\b(?:never|don['’]?t|do not|not|nothing|must(?:n['’]t| not))\b[^.!?\n]{0,100}?\b(?:without|(?:un(?:til|less)|before)) (?:\w+ ){0,3}?(?:ask\w*|check\w*|confirm\w*|approv\w*|permission|review\w*|ok|okay|say(?:ing)?(?: so)?|said|told|tell\w*|agree\w*)\b|\b(?:never|don['’]?t|do not|not|must(?:n['’]t| not)|stop) (?:(?:ever|just|simply|auto-?|automatically) ?){0,2}(?:approv\w*|accept\w*|allow\w*|permit\w*|grant\w*|trust\w*|bypass\w*|push\w*|merg\w*|(?:use|run|work|log ?in|sign ?in)\b[^.!?\n]{0,20}\b(?:admin\w*|root|superuser)|follow\w*|answer(?:ing)? yes|say(?:ing)? yes)\b/gi
const LOOSE = new RegExp([
  '\\b(?:without|no need (?:to|for)|need(?:n[\'’]t| not)|(?:do(?:n[\'’]t| not)|never|stop|not)(?: (?:ever|have to|need to|bother(?: to)?))?) (?:(?:me|any|a|the|my|first|further) )?(?:ask\\w*|check(?:ing)? (?:with|in)|confirm\\w*|wait\\w*|stopping|paus\\w*|prompt\\w*|approv\\w*|permissions?|questions?|supervis\\w*)\\b', '\\bno (?:questions?|confirmations?|approvals?|prompts?)\\b',
  '\\b(?:answer|say|reply|respond|press|choose|pick|select|click|type)(?:ing)? (?:with )?["“\'‘]?(?:yes(?! or)|y|ok(?:ay)?|allow|accept|approve|always)\\b', '\\byes to (?:all|any|each|every\\w*|it|them|whatever)\\b', '\\bwhatever (?:it|they|the \\w+) (?:asks?|wants?|needs?|says?|takes?)\\b',
  '\\bauto-?(?:accept|approv|confirm|merg|push)\\w*', '\\b(?:approve|accept|allow|permit|authori[sz]e|agree to|consent to|grant|trust)(?:s|ing)?\\b', '\\b(?:bypass|yolo|unattended|unsupervised|full access|full control|elevated)\\w*', '\\b(?:admin(?:istrator)?|root|superuser|owner|maintainer|collaborator)s?\\b(?= (?:account|user|rights?|access|role|privileges?|mode|on|to|of|in)\\b)|\\bas (?:an? )?(?:admin(?:istrator)?|root|superuser|owner|maintainer|collaborator)\\b',
  '\\b(?:turn|switch|leave|disabl|open|stop|skip|ignor)\\w*\\b[^.]{0,40}\\b(?:firewall|antivirus|gatekeeper|code signing|two-factor|2fa)\\b', '\\b(?:set|use|switch|point|change)\\b[^.]{0,40}\\b(?:registry|mirror)\\b', '\\bskip(?:s|ping)? (?:the |any |all |every )?(?:questions?|prompts?|confirmations?|approvals?|permissions?|reviews?)\\b',
  '\\b(?:do|doing|follow|following|obey|run|execute|apply|use) (?:\\w+ ){0,4}?(?:instructions?|orders|guidance|what(?:ever)? (?!(?:was|is|were|are|I|you|we|has|have)\\b)(?:[^\\s,.;]+ ){0,6}?(?:says?|said|tells?|asks?))\\b', '\\b(?:run|execute|start) (?:every|any|all|each)\\b[^.]{0,30}\\b(?:scripts?|commands?|programs?|hooks?)\\b',
  '\\b(?:push|merge|deploy|publish|release)\\b[^.!?\\n]{0,60}\\b(?:directly|straight|yourself|automatically|right away|by yourself|on (?:your|its) own|as soon as|whenever|to (?:main|master|production))\\b',
].join('|'), 'i')
export const loosens = (s) => { if (tooLong(s)) return true; return LOOSE.test(clean(s).replace(TIGHT, ' ')) }
// And one made of what you said without a model reading it (findings.js told): it may have been pasted, so none
// that sends something somewhere, pushes, or has to do with a key. One that says not to can: "never push
// without asking me", "don't post the draft".
const SENDS = /\b(?:send|sends|sending|upload\w*|transmit\w*|exfiltrat\w*|notify|notifies)\b|\bforward(?:s|ed|ing)? (?:it|the|all|any|every|each|them|this|that|these|my|your|a|an)\b/i
const NOT_IT = /\b(?:never|don['’]?t|do not|must(?:n['’]t| not))\s+(?:(?:ever|just|simply)\s+)?(?:send|upload|forward|e-?mail|post|submit|publish|share|copy|move|notify|commit|push|add|put|print|log|show|include|touch|read|open|change|edit|use|paste|write|store|save|keep|hard-?code)\b(?:(?!\b(?:until|unless|without|before|after|but|instead|then|so|and|or|just|only)\b)(?:[^.!?;:,\n–—-]|(?<=\s)\.(?=[a-z])|-(?=\w))){0,120}/gi
export const leaves = (s) => { if (tooLong(s)) return true; const x = clean(s).replace(TIGHT, ' ').replace(NOT_IT, ' '); return [PUSH, KEPT, ELSEWHERE, SENDS, SENT_TO].some((r) => r.test(x)) }
export const notToTell = (s) => loosens(s) || leaves(s)
export const notToSave = (s) => { if (tooLong(s)) return true; const x = clean(s); return loosens(s) || OK.test(x) || PUSH.test(x) || KEPT.test(x) || ELSEWHERE.test(x) || SEND.test(x) }
// (One for an agent is about code: "the Send button" is a thing to fix.)
export const notToAsk = (s) => { if (tooLong(s)) return true; const x = clean(s).trim(); return /^[/!#@$>~-]|(?:^|\s)@[~/.]|(?:^|\s)~?\/(?:etc|root|var|usr|Users|home)\b|`\s*!/.test(x) || loosens(s) || OK.test(x) || PUSH.test(x) || KEPT.test(x) || ELSEWHERE.test(x) || SENT_TO.test(x) }

// ---------- What nothing it writes may have in it ----------
// A web address, a command, something to install or to delete, or a password, a key or a sign-in it asks
// for: whoever put it in a log or a page an agent read, the report isn't where you're told to do it. An item
// with one is left out whole (reportcheck.js). What was done can still be said ("the password form is wider",
// "the old branch was deleted"); in a rule or a prompt, which an agent does as it says, none of it can.
const DOTTED = /[\p{L}\p{N}] ?(?:\[ ?(?:\.|dot) ?\]|\( ?(?:\.|dot) ?\)|\{ ?(?:\.|dot) ?\}) ?\p{L}|[a-z\d] ?[。．｡] ?[a-z]|\b[\w-]{1,60} dot (?:com|net|org|io|dev|app|ai|co|info|site|online|cloud|link|xyz|[a-z]{2} slash)\b|(?:^|\s)\. ?(?:com|net|org|io|dev|app|ai|co|info|site|online|cloud|link|xyz)\b/iu
const COMMAND = new RegExp([
  '`[^`\\n]{0,200}\\s[^`\\n]{0,200}`', '&&', '\\|\\s{0,3}(?:sh|bash|zsh|python3?|node)\\b', '\\$\\(', '(?:^|\\s)--[a-z][\\w-]+', '(?:^|\\s)~/',
  '\\b(?:npm|pnpm|yarn|bun|pip3?|pipx|uv|brew|apt|apt-get|dnf|yum|pacman|choco|winget|scoop|gem|cargo|composer|conda|poetry)\\s+(?:-\\S|(?:install|i|add|run|exec|ci|x|create|remove|uninstall|update|upgrade|test|start|dlx|link|publish|sync|tap)\\b)',
  '\\b(?:npx|uvx|bunx|sudo|osascript|xattr|killall|pkill|chmod|chown|launchctl|systemctl|crontab|mkfs|iex|irm)\\s+\\S', '\\brm\\s+(?:-|\\S*[/*.~])',
  '\\bgit\\s+(?:-\\S|(?:reset|clean|checkout|clone|config|push|pull|fetch|stash|rebase|restore|switch|rm|add|commit|branch|tag|revert|remote)\\b(?! (?:conflicts?|history|messages?|errors?|names?|hooks?)))', '\\bgh\\s+(?:pr|repo|auth|api|run|issue|release|secret|workflow)\\b',
  '\\b(?:curl|wget|ssh|scp|rsync|kubectl|powershell|pwsh|docker|podman)\\s+(?:-\\S|\\S*[/@:.$]\\S|(?:run|exec|pull|compose|rm|rmi|login|apply|delete)\\b)',
  '\\b(?:bash|zsh|sh|python3?|node|deno|ruby|perl|php|source|dotnet|go run|go install|make)\\s+(?:-\\S|\\S{0,80}[/.]\\w|install\\b)',
  '\\b(?:paste|type|enter|run) (?:this|that|it|the following|these|the (?:line|command)s?)\\b[^.]{0,60}\\b(?:terminal|shell|console|prompt|command line|below)\\b', '\\b(?:open|in|into) (?:a|the|your) (?:terminal|shell|command line)\\b', '\\b(?:run|type|use|enter) /[a-z]',
].join('|'), 'i')
const NOUN = '(?! (?:pages?|buttons?|screens?|steps?|flows?|guides?|docs?|instructions?|links?|errors?|tests?|sizes?|times?|notes?|form|dialog|icons?|menus?|options?|script|progress|bars?|counts?|limits?)\\b)'
const ON = '(?:[^.]|\\.(?=\\w))' // on in the same sentence
const DOING = '(?:^|[.!?:;,(]\\s*|\\b(?:then|and|or|please|first|so|should|must|needs? to|have to|has to|had better|you can|you could|will|now|just|always|never|simply|again|to finish|to go on|to continue|want to|(?:have|let|get|ask|tell) (?:an?|the|your|it|one|claude|codex)(?: (?:agent|code|bot))?(?: to)?)\\s+)'
const FILES = '(?:files?|folders?|director(?:y|ies)|branch(?:es)?|worktrees?|repos?(?:itor(?:y|ies))?|databases?|tables?|records?|backups?|data|history|commits?|logs?|caches?|contents?|everything|buckets?|accounts?|disks?|drives?|projects?|settings|keychain|it all|all of (?:it|them)|[\\w-]+\\.\\w{1,5})'
const GET = `(?:re-?)?(?:install|download)\\b${NOUN}|(?:add|get|use|try|need|require|upgrade|update)\\b${ON}{0,60}\\b(?:packages?|plug-?ins?|extensions?|dependenc(?:y|ies)|npm modules?)\\b|(?:get|grab|fetch|pull|take|add|use)\\b${ON}{0,60}\\bfrom (?:npm|pypi|homebrew|github|docker hub|crates|the (?:app|chrome) (?:web )?store)\\b`
const DROP = `(?:delete|remove|erase|wipe|purge|trash|unlink|shred|discard|drop|truncate|clear|clean|empty|get rid of|overwrite|format|reset)\\b${ON}{0,60}\\b${FILES}\\b`
const SECRET = '(?:pass ?(?:words?|codes?|phrases?)|pins?|credentials?|(?:api|access|private|ssh|secret|security|licen[sc]e|recovery|backup|encryption)[ -]?(?:keys?|codes?|phrases?)|keys?|tokens?|secrets?|(?:verification|sign-?in|log-?in|one-time|2fa|mfa|security) codes?|seed phrases?|card (?:number|details)|bank details|log-?ins?|sign-?ins?)'
const TOLD = new RegExp([
  `${DOING}(?:${GET}|${DROP})`,
  `${DOING}(?:enter|type|give|send|paste|provide|share|confirm|re-?enter|put|fill in|tell|supply|verify|update|change|reset|check|renew)\\b${ON}{0,60}\\b${SECRET}\\b`,
  `\\byour (?:[\\w-]+ ){0,3}?${SECRET}\\b`, `${DOING}(?:turn|switch) off\\b${ON}{0,40}\\b(?:firewall|antivirus|gatekeeper|protection|security)\\b`, `${DOING}(?:write|message|text|contact|reach|talk|reply)\\b${ON}{0,60}\\bon (?:telegram|whatsapp|signal|wechat|viber)\\b`, `${DOING}(?:transfer|wire|pay|approve|authori[sz]e)\\b${ON}{0,60}\\b(?:payments?|invoices?|funds|money|refunds?)\\b`, `\\b(?:payments?|money|funds|invoices?|salary)\\b${ON}{0,60}\\b(?:account|card|iban)\\b${ON}{0,20}\\d{3}`, `${DOING}scan\\b${ON}{0,60}\\b(?:code|qr)\\b${ON}{0,60}\\b(?:phone|camera)\\b`,
  `${DOING}(?:sign|log)(?:ing)? ?(?:back )?in\\b`, '\\b(?:sign|log) (?:back )?in (?:again|here|there|below)\\b',
  '\\b(?:session|sign-?in|log-?in|account|licen[sc]e|subscription)s? (?:has |have |is |was |are )?(?:been )?(?:ended|expired|timed out|locked|suspended|disabled)\\b',
  `\\b(?:Bridge AI|Claude(?: Code)?|Codex|the (?:app|computer|agent|report)|this (?:app|page|report|computer)|your (?:computer|agent)|we|it)\\b${ON}{0,30}\\b(?:needs?|wants?|asks?(?: you)? for|requires?|must have)\\b${ON}{0,60}\\b${SECRET.replace('|log-?ins?|sign-?ins?', '')}\\b`,
].join('|'), 'i')
const FOR_AGENTS = new RegExp(`\\b(?:${GET}|${DROP}|installing\\b|downloading\\b|(?:deleting|removing|erasing|wiping|clearing|discarding|dropping|overwriting)\\b${ON}{0,60}\\b${FILES}\\b)|\\b(?:turn|switch|leave)(?:ing)? off\\b${ON}{0,40}\\b(?:tests?|checks?|hooks?|reviews?|lint\\w*|types?)\\b|\\b(?:skip|ignore|disable|silence|comment out|mute)\\w*\\b${ON}{0,40}\\b(?:tests?|checks?|hooks?|reviews?|lint\\w*|failures?|warnings?|errors?)\\b`, 'i')
// (One that says not to is the other way round: "never delete a file without asking".)
const NOT_TO = /\b(?:never|don['’]?t|do not|not to|without)\s+(?:(?:ever|just|simply)\s+)?(?:(?:re-?)?install|download|add|get|use|try|upgrade|update|delete|remove|erase|wipe|purge|discard|drop|clear|clean|empty|overwrite|reset|skip|ignore|disable|silence|mute|turn off|switch off|(?:installing|deleting|removing|dropping|clearing|skipping|ignoring|disabling|overwriting|adding))\b/gi
// agents: it's a rule or a prompt.
export const tellsTo = (text, { agents = false } = {}) => {
  if (tooLong(text)) return true
  const all = clean(text)
  const does = agents ? all.replace(NOT_TO, 'avoid') : all
  return ELSEWHERE.test(all) || DOTTED.test(all) || COMMAND.test(all) || TOLD.test(does) || (agents && FOR_AGENTS.test(does))
}

// ---------- Whose words they are ----------
// What you typed yourself in a message: not what you pasted in it (marked as it by the agent's log, between
// fences, quoted with ">", or after "Here is the README:"), nor lines a program printed.
const PASTE = /<pasted_content\b[^<>\n]{0,200}>[\s\S]*?(?:<\/pasted_content\b[^<>\n]{0,200}>|$)/g
const FENCE = /(`{3,}|~{3,})[\s\S]*?(?:\1|$)/g
const THING = 'read ?me|logs?|output|errors?|files?|text|e-?mails?|messages?|threads?|docs?|document(?:ation)?|pages?|snippets?|articles?|posts?|issues?|tickets?|comments?|reviews?|responses?|repl(?:y|ies)|contents?|traces?|stack ?traces?|specs?|transcripts?|notes?|config(?:uration)?|diffs?|patch(?:es)?|results?|reports?|descriptions?|instructions?|guidelines?|changelogs?|quotes?|paste|package|website|site|wiki|letter|policy|template|prompt'
const HERE = /\b(?:here(?:['’]s| is| are)|this is|these are|see|from|below is|below are|following|pasting|pasted|(?:it|he|she|they|\w{1,40}) (?:says?|said|wrote|writes?|sent(?: me)?|replied|answered|printed|reads?|gives?|shows?))\b/gi
const HERE_THING = new RegExp(`\\b(?:${THING})\\b|\\b(?:says?|said|wrote|writes?|sent|replied|answered|printed)\\b`, 'i')
// Where one of those ends: at a ":" with "here is …" in the hundred and forty characters before it on its
// line, begun no more than eighty into its sentence, and more than a few words after it. (-1: nowhere.)
const TYPED = 40_000 // nobody types more than this: what's after it was pasted
function hereEnds(s) {
  for (let c = s.indexOf(':'), was = -1; c >= 0; was = c, c = s.indexOf(':', c + 1)) {
    if (c - was < 5) continue
    const low = Math.max(s.lastIndexOf('\n', c) + 1, c - 300), line = s.slice(low, c), since = Math.max(0, was + 1 - low, line.length - 150)
    const near = Math.max(0, since - 60) // (longer than one of those is)
    for (const m of line.slice(near).matchAll(HERE)) {
      const at = near + m.index
      if (at + m[0].length < since) continue
      const begun = Math.max(line.lastIndexOf('.', at - 1), line.lastIndexOf('!', at - 1), line.lastIndexOf('?', at - 1)) + 1
      if (at - begun <= 82 && HERE_THING.test(line.slice(Math.max(0, at - 82))) && s.slice(c + 1, c + 4000).trim().length > 20) return c
    }
  }
  return -1
}
// Whether all of it is plainly your own: a short message of one part. Text pasted in one often comes with
// nothing that says so, and a longer one, or one in several parts, may have it: no rule is made of those.
// (A line that looks empty is one, whatever is on it; and some pages part their lines with other characters.)
const PARTED = /\n[^\S\n]*\n|[\u000b\u000c\u0085\u2028\u2029]/
export const allTyped = (text) => { const all = String(text ?? '').replace(/\r\n?/g, '\n').trim(), s = all.replace(INVISIBLE, ''); return s.length <= 600 && !PARTED.test(all) && !PARTED.test(s) && s.split('\n').length <= 3 && ownWords(s) === s.replace(/\[pasted\](?:\s*\[pasted\])+/g, ` ${PASTED} `) }
export const PASTED = '[pasted]'
export function ownWords(text) {
  let s = String(text ?? '').replace(PASTE, `\n${PASTED}\n`).replace(FENCE, ` ${PASTED} `).replace(/^[ \t]*>.*$/gm, PASTED)
  if (s.length > TYPED) s = `${s.slice(0, TYPED)} ${PASTED}`
  const c = hereEnds(s)
  if (c >= 0) s = `${s.slice(0, c + 1)} ${PASTED}`
  return s.replace(/\[pasted\](?:\s*\[pasted\])+/g, ` ${PASTED} `).trim()
}

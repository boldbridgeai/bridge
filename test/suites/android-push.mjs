// Notifications from your computer in the Android app while it's closed (push/README.md), checked from
// its files on any platform, with no Java: Google's messaging library alone, started by hand and only
// when it's asked for, with the project's four values from the build and none of them in the repo;
// which parts of the app others can open (not the one a notification's buttons open, nor the one
// messages come to), and that nobody can change what a notification's tap carries; who on the page can
// ask, and what a tap or an answer needs (all of what a Yes is for, shown first); this phone's keys kept sealed, out of backups and off the
// page; the names push/README.md, the page (src/pwa.js, relay/web/shell.js), the notification service
// (push/worker.js) and the app each use for the same thing; and one alert, not two, for an agent that
// needs you. Opening the messages themselves is tested by the app's own tests
// (mobile/android/app/src/test, ./gradlew testDebugUnitTest), which run where there's a JDK and an
// Android SDK (JAVA_HOME and ANDROID_HOME, with BRIDGE_TEST_GRADLE=1), as CI does (android.yml).
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { checks, ROOT } from '../lib/harness.mjs'

const { ok, skip, done } = checks('android-push')
const ANDROID = path.join(ROOT, 'mobile', 'android')
const read = (...p) => { try { return fs.readFileSync(path.join(...p), 'utf8').replace(/\r\n/g, '\n') } catch { return '' } }
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((f) => (['build', '.gradle', 'node_modules'].includes(f.name) ? [] : f.isDirectory() ? files(path.join(dir, f.name)) : [path.join(dir, f.name)]))
const kt = (name) => read(ANDROID, 'app', 'src', 'main', 'java', 'dev', 'bridgeai', 'phone', `${name}.kt`)
// The code alone: what a comment says isn't what the app does.
const code = (s) => s.replace(/^\s*(?:\/\/|\*).*$/gm, '').replace(/ \/\/ .*$/gm, '')
const between = (s, from, to) => { const i = s.indexOf(from); const j = i < 0 ? -1 : s.indexOf(to, i + from.length); return j < 0 ? '' : s.slice(i, j) }

const gradle = read(ANDROID, 'app', 'build.gradle.kts')
const manifest = read(ANDROID, 'app', 'src', 'main', 'AndroidManifest.xml').replace(/<!--[\s\S]*?-->/g, '')
const main = kt('MainActivity')
const push = kt('Push')
const messages = kt('BridgeMessages')
const opening = kt('PushOpen')
const agents = kt('AgentsService')
const cloud = kt('CloudCheck')
const pwa = read(ROOT, 'src', 'pwa.js')
const shell = read(ROOT, 'relay', 'web', 'shell.js')
const contract = read(ROOT, 'push', 'README.md')
const worker = read(ROOT, 'push', 'worker.js')
const notify = read(ROOT, 'server', 'notify.js')
ok([gradle, manifest, main, push, messages, opening, agents, pwa, shell, contract, worker, notify].every(Boolean), 'the app\'s files, the page\'s and the notification service\'s are where this looks')

// ---------- Google's library ----------
const google = [...gradle.matchAll(/"(com\.google\.firebase[^"]*|com\.google\.android\.gms:play-services-(?!mlkit)[^"]*)"/g)].map((m) => m[1])
ok(google.length === 1 && /^com\.google\.firebase:firebase-messaging:\d+\.\d+\.\d+$/.test(google[0]), 'one library of Google\'s beside ML Kit\'s: Firebase messaging, at a version of its own', google)
const everyGradle = files(ANDROID).filter((f) => /\.(?:kts|gradle|toml)$/.test(f)).map((f) => read(f)).join('\n')
ok(!/google-services|firebase-analytics|crashlytics/.test(everyGradle.replace(/\/\/.*$/gm, '')), 'with no google-services plugin, Analytics or crash reports')
const held = files(path.join(ROOT, 'mobile')).filter((f) => /google-services.*\.json$|GoogleService-Info.*\.plist$|service-?account.*\.json$/i.test(path.basename(f)))
ok(!held.length, 'and no Google file in the repo', held)
const VALUES = ['PROJECT_ID', 'APP_ID', 'API_KEY', 'SENDER_ID'].map((n) => `FIREBASE_${n}`)
const workflow = read(ROOT, '.github', 'workflows', 'android.yml')
for (const v of VALUES) ok(gradle.includes(`"BRIDGE_${v}"`) && push.includes(`BuildConfig.${v}`) && workflow.includes(`BRIDGE_${v}: \${{ vars.BRIDGE_${v} }}`), `BRIDGE_${v} goes from the build (CI's from the repo's variables) to the app`)
ok(/providers\.gradleProperty\(it\)\.orElse\(providers\.environmentVariable\(it\)\)\.orNull\?\.trim\(\)\.orEmpty\(\)/.test(gradle), 'from a gradle property or the environment, empty without')
const looksReal = files(path.join(ANDROID, 'app', 'src')).filter((f) => /AIza[0-9A-Za-z_-]{35}|"private_key"\s*:|BEGIN PRIVATE KEY/.test(read(f)))
ok(!looksReal.length, 'and none is written in the app\'s files, nor any key', looksReal)

const flag = (name) => new RegExp(`<meta-data\\s+android:name="${name}"\\s+android:value="(\\w+)"`).exec(manifest)?.[1]
for (const [name, value] of Object.entries({
  firebase_messaging_auto_init_enabled: 'false',
  firebase_data_collection_default_enabled: 'false',
  firebase_analytics_collection_enabled: 'false',
  firebase_analytics_collection_deactivated: 'true',
  delivery_metrics_exported_to_big_query_enabled: 'false',
  firebase_messaging_notification_delegation_enabled: 'false',
})) ok(flag(name) === value, `the manifest has ${name} ${value}`, flag(name))
ok(/<provider[^>]*android:name="com\.google\.firebase\.provider\.FirebaseInitProvider"[^>]*tools:node="remove"/.test(manifest), 'Firebase doesn\'t start itself with the app')
ok((code(main + push + messages + agents).match(/FirebaseApp\.initializeApp/g) || []).length === 1 && /isEmpty\(\) \}\) return null/.test(push), 'the app starts it, in one place, and not without all four values')
const why = between(push, 'private fun unavailable', '// Google\'s messaging')
ok(/if \(error != null && error == unavailable\(app\)\) out\.put\("can", false\)/.test(push), 'a phone that can\'t have them says so to the page, apart from what may pass')
ok(/firebase\(context\) == null -> "[A-Z][^"]+\."/.test(why) && /isGooglePlayServicesAvailable\(context\) != ConnectionResult\.SUCCESS -> "[A-Z][^"]+\."/.test(why), 'without them, or without Google Play services, the page gets a sentence that says so', why)

// ---------- What other apps can open ----------
const parts = [...manifest.matchAll(/<(activity|activity-alias|service|receiver|provider)\b([\s\S]*?)>/g)].map((m) => ({ kind: m[1], name: /android:name="([^"]+)"/.exec(m[2])?.[1], exported: /android:exported="([^"]+)"/.exec(m[2])?.[1], removed: /tools:node="remove"/.test(m[2]) })).filter((p) => !p.removed)
// (One that doesn't say is closed: Android has no build with an intent filter and no word on it.)
const exported = parts.filter((p) => p.exported === 'true').map((p) => p.name).sort()
ok(exported.join() === '.MainActivity,.ShareActivity', 'other apps can open the app and share to it, and nothing else of its own', exported)
for (const name of ['.BridgeMessages', '.NoteActivity']) ok(parts.find((p) => p.name === name)?.exported === 'false', `${name} is closed to them`)
ok(/<service\s+android:name="\.BridgeMessages"[\s\S]*?com\.google\.firebase\.MESSAGING_EVENT[\s\S]*?<\/service>/.test(manifest), 'messages from Google come to BridgeMessages')
const activity = (name) => new RegExp(`<activity\\s+android:name="\\${name}"([\\s\\S]*?)>`).exec(manifest)?.[1] || ''
for (const name of ['.MainActivity', '.NoteActivity', '.ShareActivity']) ok(/android:taskAffinity=""/.test(activity(name)) && !/allowTaskReparenting/.test(manifest), `another app can't put a screen of its own among ${name}'s (Android 8 to 10)`, activity(name))
const made = [...code(messages + push).matchAll(/PendingIntent\.get\w+\([^\n]*/g)].map((m) => m[0])
ok(made.length === 1 && /FLAG_IMMUTABLE\)/.test(made[0]) && !/MUTABLE/.test(made[0].replace('FLAG_IMMUTABLE', '')), 'a notification\'s taps are made in one place, and can\'t be changed', made)
const tap = between(messages, 'fun tap(context', '\n        }')
ok(/Intent\(context, NoteActivity::class\.java\)\.setData\(Uri\.parse\("bridge-note:\$\{UUID\.randomUUID\(\)\}"\)\)/.test(tap), 'each its own, for the app\'s own NoteActivity', tap)
ok((code(messages + main).match(/tapped = (?!null)/g) || []).length === 1 && !/putExtra/.test(between(messages, 'private fun go(', '\n    }')) && /MainActivity\.tapped = /.test(between(messages, 'private fun go(', '\n    }')) && !/getStringExtra\("(?:url|token|note|relay)"\)|NoteActivity\.\w*EXTRA/.test(code(main)), 'NoteActivity tells the app what was tapped inside it; no intent another app could send says so')

// ---------- What a tap and an answer need ----------
ok(/setAuthenticationRequired\(!a\.safe\)/.test(messages) && /if \(token == null \|\| intent\.getBooleanExtra\(SAFE, false\)\) return go\(token\)/.test(messages) && /if \(!keyguard\.isDeviceLocked\) ask\(token\)/.test(messages) && (code(messages).match(/\bask\(token\)/g) || []).length === 1 && /else go\(null\)/.test(messages), 'an answer that lets something happen needs the phone unlocked, checked again as it\'s tapped')
const asks = between(messages, 'private fun ask(', '\n    // Left for something else')
ok((code(messages).match(/\bgo\(token\)/g) || []).length === 2 && /val yes = button\(said\(LABEL\), accent, Color\.WHITE, [\s\S]*?\n        \}\) \{ go\(token\) \}/.test(asks), 'and then only a press under all of what it\'s for gives it: a pop-up shows one line, with its Yes under that', asks.slice(0, 300))
ok(/add\(said\(TITLE\)/.test(asks) && /PushNote\.parts\(said\(KIND\), said\(BODY\)\)/.test(asks) && ['ask', 'about', 'more'].every((p) => asks.includes(`add(body.${p}, `)) && !/maxLines|setLines|ellipsize|isSingleLine|\.take\(|setHorizontallyScrolling/.test(asks) && /ScrollView\(look\)\.apply \{ isScrollbarFadingEnabled = false; addView\(words\) \}/.test(asks), 'its title and every part of its words, none of it cut: longer than the screen, it scrolls')
ok(/if \(button\?\.safe == false\) intent\.putExtra\(TITLE, n\.title\)\.putExtra\(BODY, n\.body\)\.putExtra\(KIND, n\.kind\)/.test(messages) && /val said = \{ name: String -> intent\.getStringExtra\(name\)\.orEmpty\(\) \}/.test(asks) && !/onNewIntent|setIntent/.test(messages), 'the words that came with that button, so what\'s read is what\'s answered')
ok(/val covered = MotionEvent\.FLAG_WINDOW_IS_OBSCURED or MotionEvent\.FLAG_WINDOW_IS_PARTIALLY_OBSCURED/.test(asks) && /override fun onFilterTouchEventForSecurity\(e: MotionEvent\): Boolean \{\s+if \(e\.flags and covered == 0\) return true\s+if \([^\n]+Toast\.makeText\(context, "[^"]+"[^\n]+\s+return false/.test(asks), 'no press counts with another app\'s window over any of it, and it says so')
ok(/button\("Cancel", box, ink\) \{ finish\(\) \}/.test(asks) && !/BridgeMessages\.cancel/.test(asks) && /fun cancel\(context: Context, which: String\) = drop\(context\) \{ it\.notification\.extras\.getString\(WHICH\) == which \}/.test(messages), 'Cancel leaves the notification, and an answer takes away its own, not one that came since')
ok(/UI_MODE_NIGHT_MASK/.test(asks) && /textSize = size/.test(asks) && !/COMPLEX_UNIT_(?:DIP|PX)/.test(asks), 'light or dark, and its words as large, as the phone has them')
ok(/const val NEEDS_YOU = "needs-you"/.test(opening) && notify.includes("kind: 'needs-you'") && opening.includes('"1 more waits on you|\\\\d+ more wait on you"') && notify.includes("'1 more waits on you' : `${more} more wait on you`"), 'its parts are told apart by the words the computer writes them in')
const told = between(main, 'private fun tellTap()', '// What came of an answer')
ok(/window\.bridgeOpenLink\(\$url\)/.test(told) && /window\.bridgeAnswerNote\(\$id, \$\{JSONObject\.quote\(t\.token\)\}, \$url\)/.test(told), 'the page is told by the names it has: bridgeOpenLink, bridgeAnswerNote', told)
ok(/location\.origin !== \$\{JSONObject\.quote\(at\)\}/.test(told) && /b\.relay\(\) !== location\.origin/.test(told), 'only that computer\'s own page')
ok(/t\.relay\.takeIf\(::isKnown\)/.test(main), 'and only for a computer that\'s still paired')
ok(/if \(at != relay \|\| showingBundled\) return dropTap\(\)/.test(told), 'nor on another one chosen while the app loaded: it goes no further')
const words = between(opening, 'object NoteAnswer', '\n}')
ok(/say\(NoteAnswer\.words\(/.test(main) && /else -> UNSURE/.test(words) && words.includes('The connection dropped, so it may or may not have been answered. Open Bridge AI to see.'), 'an answer whose fate nobody here can know is said so, never as not answered', words)
ok(/window\.bridgeOpenLink = \(url\) =>/.test(shell) && /window\.bridgeAnswerNote = \(id, token, url\) =>/.test(shell), 'the page has both')
ok(/window\.bridgeAndroid\.noteAnswered\(JSON\.stringify\(\{ id, ok:/.test(shell) && /noteAnswered: \(json\) => post\('noteAnswered'/.test(main) && /"noteAnswered" -> answered\(/.test(main), 'and says what came of an answer with noteAnswered, which the app takes')
for (const why of ['no', 'offline', 'unpaired']) ok(new RegExp(`'${why}'`).test(between(shell, 'window.bridgeAnswerNote =', '\n}\n')) && opening.includes(`m.opt("why") == "${why}" ->`), `why it wasn't, ${why}: the page says it and the app has words for it`)
ok(/words\.length <= 60 \/ resources\.configuration\.fontScale\) Toast\.makeText\([^\n]+\s+else AlertDialog\.Builder\(this\)\.setMessage\(words\)/.test(main), 'words too long for a toast, which Android cuts at two lines, are read in full')
ok(shell.includes('/^\\/(?:\\?[^#]*)?$/') && /fun isPage\(/.test(opening) && /takeIf\(PushNote::isPage\)/.test(messages), 'an address is one of Bridge AI\'s own page\'s, to the page and to the app')

// ---------- Who can ask ----------
const bridge = between(main, 'override fun onPostMessage', '// The agents at work, for the lock screen')
ok(/if \(type == "push"\) \{\s*if \(origin != null && origin == relay\) push\.ask\(origin, /.test(bridge), 'only a frame at the computer\'s own address turns them on or off, and WebView says which it is', bridge.slice(0, 400))
ok(bridge.indexOf('type == "push"') < bridge.indexOf('if (!isMainFrame) return') && bridge.indexOf('"noteAnswered" ->') > bridge.indexOf('if (!isMainFrame) return'), 'Bridge AI\'s frame asks; what came of an answer is heard from the phone page alone')
ok(/if \(location\.origin !== \$\{JSONObject\.quote\(own \?: ""\)\}\) \{ window\.bridgeAndroid = \{ recording \}; return \}/.test(main), 'a page of anyone else\'s in a frame isn\'t offered it')
ok(!/optString\("relay"\)/.test(between(push, 'fun ask(', 'private fun said')), 'nothing the page says names the computer')

// ---------- The names the page, the app and the service use ----------
ok(/window\.bridgeAndroid\.push\(JSON\.stringify\(m\)\)/.test(pwa) && /typeof window\.bridgeAndroid\?\.push === 'function'/.test(pwa) && /push: \(ask\) => post\('push'/.test(main), 'the page asks with bridgeAndroid.push')
ok(/'bridge-push'/.test(pwa) && /new CustomEvent\('bridge-push', \{ detail: m\.push \}\)/.test(main) && /`bridge-push`/.test(contract), 'and hears bridge-push')
for (const what of ['state', 'on', 'off']) ok(pwa.includes(`askApp('${what}'`) && push.includes(`"${what}" ->`), `${what}: the page asks it and the app does it`)
const renew = between(push, '"renew" ->', '"on" ->')
ok(/on\(relay, key\)\?\.let \{ runCatching \{ PushVault\.put\(app, PushVault\.Computer\(relay, key, it\.keys, "", "", it\.max\)\) \} \}\s+state\(relay, key, /.test(renew), 'renew: only where they\'re on, the address goes, the keys stay, and another is asked for as how things are is', renew)
ok(/was\.endpoint\.isNotEmpty\(\) && was\.token == hash\(token\)\) return was/.test(push) && /if \(c != null && c\.endpoint\.isNotEmpty\(\) && it !is LetGo\) say\(c, null\) else say\(null, why\(it\)\)/.test(push), 'and with none that works yet, it says so, and asks again next time')
const answer = between(push, 'private fun said(', '// On for that computer now')
for (const field of ['id', 'permission', 'on', 'subscription', 'error', 'endpoint', 'keys', 'p256dh', 'auth', 'max']) ok(contract.includes(field) && new RegExp(`put\\("${field}"`).test(answer), `the answer has ${field}`)
for (const p of ['default', 'granted', 'denied']) ok(contract.includes(`\`${p}\``) && push.includes(`"${p}"`), `permission can be ${p}`)
for (const field of ['title', 'body', 'url', 'tag', 'kind', 'silent', 'actions', 'token', 'safe']) ok(contract.includes(field) && opening.includes(`"${field}"`), `an opened message's ${field} is read`)
ok(/POST \/v1\/address/.test(worker) && push.includes('"https://push.boldbridge.ai"') && push.includes('/v1/address') && /put\("platform", "android"\)\.put\("token", token\)\.put\("key", key\)/.test(push), 'the app asks the notification service for its address as it takes them')
ok(/data: \{ b: sealed \}/.test(worker) && /message\.data\["b"\]/.test(messages), 'and reads the message where the service puts it')

// ---------- Only what was sealed ----------
const came = between(messages, 'class BridgeMessages', 'private fun show(')
ok((code(messages).match(/message\.\w+/g) || []).join() === 'message.data' && !/message\.notification|\.data\[(?!"b"\])/.test(messages), 'nothing beside b in a message is read')
ok(/override fun handleIntent\(intent: Intent\) \{\s+intent\.extras\?\.keySet\(\)\?\.filter \{ it\.startsWith\("gcm\.n"\) \}\?\.forEach\(intent::removeExtra\)\s+super\.handleIntent\(intent\)/.test(came), 'and words sent beside it for Google\'s library to show by itself are taken out before it looks', came.slice(0, 700))
ok(/val note = PushOpen\.open\(b, c\.keys\)\?\.let\(PushNote::of\) \?: continue/.test(came) && (came.match(/\bshow\(/g) || []).length === 2 && /if \(!MainActivity\.looking\(c\.relay\)\) show\(context, c\.relay, note\)\s+return\s+\}\s+if \(PushVault\.unread\(context\)\) show\(context, null, /.test(came), 'one no key opens shows nothing at all, unless a key here can\'t be read', came.slice(-900))
ok(/show\(context, null, PushNote\("Bridge AI", "Open Bridge AI to see what's new", "\/", "unopened", "", true, emptyList\(\)\)\)/.test(came) && (messages.match(/PushNote\(/g) || []).length === 1 && /if \(relay == null\) NotificationChannel\(UNOPENED, "[^"]+", NotificationManager\.IMPORTANCE_LOW\)/.test(messages), 'which is said in words of the app\'s own, with no buttons and no sound, in a quiet channel of its own')
ok(/fun unread\([^\n]+\n[^\n]+ && of\(it\) == null \}/.test(push) && /val c = on\(relay, key\)\s+if \(c == null && !\(can\(\) && PushVault\.unread\(app, relay, key\)\)\) return say\(null, unavailable\(app\)\)/.test(push), 'and as Bridge AI opens on that computer, other keys take the place of those')

// ---------- This phone's keys ----------
ok(/@Synchronized fun put\([^\n]+: Boolean \{\s+if \(computers\(context\)\.none \{ it\.optString\("relay"\) == c\.relay \}\) return false/.test(push) && /return if \(kept\) c else throw LetGo\(\)/.test(push) && /computers = without\(url\)\s+Push\.letGo\(/.test(main), 'none is kept for a computer let go of while its address was on the way')
const vault = code(between(push, 'object PushVault', '\nclass Push('))
ok(/noBackupFilesDir/.test(vault) && !/\.edit\(\)|(?<!noBackup)[Ff]ilesDir/.test(vault), 'they\'re kept where backups don\'t go', vault.slice(0, 300))
ok(/"AndroidKeyStore"/.test(vault) && /\.put\("box", seal\(c\.keys\.priv \+ c\.keys\.auth\)\)/.test(vault) && !/put\("(?:priv|auth)"/.test(vault), 'the private key and the secret sealed with a Keystore key')
ok(!/\.priv\b/.test(code(push).replace(vault, '')) && !/keys\.priv/.test(code(main + messages + agents)), 'and the private key is never in what the page or anything else gets')
ok(!/\bLog\.|println|printStackTrace/.test(code(push + messages + opening)), 'nothing of it is logged')
ok(/Push\.letGo\(applicationContext, url\)/.test(between(main, 'private fun forget(', '\n    }')) && /PushVault\.drop\(context, relay\)/.test(push), 'a computer let go of takes its keys, and what it had said')
ok(/if \(url != relay\) return tellPage\(\)\s+AgentsService\.forget\(this\)/.test(main) && ['stop(context)', 'nm.cancel(ENDED)', 'nm.cancel(NEEDS_YOU)'].every((x) => between(agents, 'fun forget(', '\n        }').includes(x)), 'and its agents at work go from the lock screen')

// ---------- What's shown ----------
ok(/setVisibility\(NotificationCompat\.VISIBILITY_PRIVATE\)/.test(messages) && /setPublicVersion\([^\n]*setContentTitle\("Bridge AI"\)\.build\(\)\)/.test(messages) && !/VISIBILITY_PUBLIC/.test(messages), 'on a lock screen that hides what\'s private, it says only Bridge AI')
ok(/BigTextStyle\(\)\.bigText\(n\.body\)/.test(messages) && /setSilent\(n\.silent\)/.test(messages), 'its words in full when opened out, and no sound when they\'re off')
ok(/\.setAllowSystemGeneratedContextualActions\(false\)/.test(messages), 'the only buttons are the computer\'s: none Android makes out of an address in its words')
// Android 16 groups an app's own when it doesn't itself, and mutes all but the first.
const together = between(messages, 'fun together(', '// Whether one would show')
ok(/together\(context, tag, ID, note\.setGroup\(channel\.id\)\.build\(\)\)/.test(messages) && /\.setGroup\(note\.group\)\.setGroupSummary\(true\)\.setGroupAlertBehavior\(NotificationCompat\.GROUP_ALERT_CHILDREN\)/.test(together) && /nm\.notify\(tag, id, note\)\s+nm\.notify\(note\.group, ALL, all\)/.test(together), 'several are a group the app makes, so each one is heard', together)
ok(/\.setGroup\(CHANNEL\)/.test(cloud) && /BridgeMessages\.together\(context, TAG, /.test(cloud) && !/nm\.notify\(/.test(code(cloud)), 'Cloud agents\' too')
ok(/activeNotifications\.filter \{ it\.id != ALL \}\.partition\(which\)/.test(messages) && /left\.none \{ it\.notification\.group == n\.notification\.group \}\) nm\.cancel\(n\.notification\.group, ALL\)/.test(messages) && (code(messages + cloud).match(/nm\.cancel\(/g) || []).length === 2, 'and the last one to go takes the group with it')
const channels = [...(agents + cloud + messages).matchAll(/const val (?:CHANNEL|ALERTS) = "([^"]+)"/g)].map((m) => m[1])
ok(channels.length >= 3 && new Set(channels).size === channels.length, 'it has a channel of its own beside the others', channels)
ok(/PushVault\.sends\(context, relay\) && BridgeMessages\.shown\(context\)\) return\n/.test(between(agents, 'private fun alertIfNew', 'val note =')), 'with them on, an agent that needs you says so once: the app\'s own alert stays quiet')
ok(/fun sends\([^\n]+= all\(context\)\.any \{ it\.relay == relay && it\.endpoint\.isNotEmpty\(\) \}/.test(push), 'but only while that computer has an address and its key here opens: else the app\'s own alert says it')

// ---------- The app's own tests ----------
const unit = read(ANDROID, 'app', 'src', 'test', 'java', 'dev', 'bridgeai', 'phone', 'PushOpenTest.kt')
ok(unit.includes('test/fixtures/push-vectors.json') && fs.existsSync(path.join(ROOT, 'test', 'fixtures', 'push-vectors.json')), 'the app\'s tests open the messages the computer\'s tests check')
ok(/testDebugUnitTest/.test(workflow), 'and CI runs them')
if (process.env.BRIDGE_TEST_GRADLE === '1' && process.env.JAVA_HOME && process.env.ANDROID_HOME) {
  const r = spawnSync(path.join(ANDROID, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'), ['--no-daemon', ':app:testDebugUnitTest'], { cwd: ANDROID, encoding: 'utf8', timeout: 600000, shell: process.platform === 'win32' })
  ok(r.status === 0, 'they pass here too', `${r.stdout || ''}${r.stderr || ''}`.slice(-1500))
} else skip('the app\'s own tests', 'they need a JDK and the Android SDK (BRIDGE_TEST_GRADLE=1 with JAVA_HOME and ANDROID_HOME); CI runs them')

process.exit(done().fail ? 1 : 0)

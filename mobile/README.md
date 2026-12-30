# Bridge AI for iPhone and Android

The phone apps show Bridge AI from your computer through your own relay (Settings › Devices & Access on the
computer), the same way the relay's page does in Safari or Chrome, end-to-end encrypted. Both carry
their own copy of the relay's phone page (`relay/web`), so pairing and the link work the same
everywhere, and the code that does the encrypting never comes from the relay: a relay (or whoever
runs it) that served a changed page could read everything, which in a browser it could.

- **iPhone** (`ios/`): the app serves the phone page itself and carries Bridge AI's requests over
  the encrypted link (`Tunnel.swift`), because iOS apps can't run a service worker for an address
  that's different for every relay.
- **Android** (`android/`): serves its own copy at your relay's address (`RelayPage.kt`; the build
  writes it into the app's assets with `node relay/build.js --page`), so the WebView runs the
  page's service worker as Chrome does and each relay keeps its own site. Only the relay's own
  addresses reach the relay (the WebSocket, its health); anything else there gets a 404 from the
  app, never the relay's answer.

Pair by scanning the QR code from Pair a device on the computer, or by pasting the link from Copy
link. On Bridge AI's relay, the pairing link opens the app when it's installed, from the phone's
camera or a browser (a Universal Link on iPhone, an App Link on Android; `relay/HOSTED.md`,
Pairing links open the apps); a relay of your own opens the browser, and the apps scan its code.

What the page can ask of the app goes only from the app's own page. On iPhone, the app takes
messages from its main frame (and from Bridge AI's frame only that a meeting is recording, and a
file to save). On Android, `window.bridgeAndroid` is a message channel (androidx.webkit's
`addWebMessageListener`) offered only to the relay showing now and the bundled UIs' addresses,
answered only from the main frame: a frame inside the page (an agent's preview, another computer's
page) can only say a meeting is recording.

## The demo

Before any computer is paired, the start screen also offers **Try the demo**: Bridge AI's own UI
on made-up agents (`src/demo/`), bundled in the app and run on the phone with no network. "Pair a
computer" in its top strip, or Back, returns to the start screen. Android serves it from the app's
assets (`https://appassets.androidplatform.net/assets/demo/`), iPhone from `bridge-ui://demo/`
(`BundledUI.swift`). Each app's build runs `npm run demo:build` into its own build folder, so
nothing built is committed. Other bundled UIs can be added the same way: a name in
`bundledUis` (Android) and in `project.yml` (iPhone).

## Cloud Agents

The start screen, paired or not, also offers **Cloud agents**: agents on Cursor, GitHub Copilot,
Jules or Claude, run and followed from the phone with no computer. So does a long press on the app
icon (an Android shortcut, an iPhone quick action). It's a second bundled UI, `npm run
cloud:build` (`src/cloud/`), with a small backend on the phone answering the UI's cloud requests
through the same provider code as the computer (`shared/cloud/`). Android serves it from
`https://cloud.appassets.androidplatform.net/assets/cloud/`, iPhone from `bridge-ui://cloud/`.

The keys stay with the app, never in the page:

- iPhone: in the Keychain, this device only (`CloudBridge.swift`).
- Android: encrypted with an AES key in the Android Keystore, in the app's no-backup storage
  (`CloudBridge.kt`).
- The page asks the app for each request (`src/cloud/native.js`). The app checks the address is
  that provider's own (from `providers.json`, made from `shared/cloud` at build time), adds the key
  and sends it, with no redirects. The page can save, test or remove a key and learn whether one
  is set and its last four characters. The channel exists only for the Cloud agents page: Android
  limits it to that origin, and iPhone adds it only while Cloud agents is showing.

The agents started from the phone, and what was sent to them, are kept by the app too, per provider,
and forgotten with the key. While the app is open it checks on them as Bridge AI on a computer
does. Android also checks about every 15 minutes in the background (WorkManager, `CloudCheck.kt`)
while a key is saved and notifications are allowed, and posts a notification when an agent
finishes, fails or needs you. iPhone checks only while the app is open. A computer's own cloud
agents are separate: the phone only follows the ones it started, with its own keys, so nothing is
announced twice.

Try the demo has made-up cloud agents too, one per provider.

## Tools on the phone

The start screen, paired or not, also offers **Tools on This iPhone** (This Phone on Android), and
so does a long press on the app icon: the tools the phone does itself, with no computer and no
network, so someone who finds the app can use it the same minute. Scan Paper; Merge PDFs, Split PDF,
Extract Pages, Delete Pages, Rotate Pages, Reorder Pages and Pictures to PDF; Convert, Compress and
Resize Pictures, Remove Location and Details and Watermark; Extract Text (pictures, and on iPhone PDFs
too) and Remove Background; Password Generator; Calculate and Convert; and the 14 text and
developer tools. On iPhone, Convert Pictures also makes HEIC. What needs a computer (Translate, Make Searchable, Black Out Text,
Transcribe, Read Aloud…) is listed after them, with Pair a Computer.

It's a third bundled UI, `npm run tools:build` (`src/phonetools/`), on the computer's own manifests
(`src/tools.js`) and forms. Most of the work is the page's own: the PDF tools on pdf-lib with the
computer's code for pages (`shared/pdfpages.js`), the picture tools on a canvas, the text tools on
`src/textkit.js`, sums and units on `src/calc.js`. The app does only what a page can't, through a
channel of its own (`src/phonetools/native.js`):

- iPhone (`PhoneTools.swift`, the `tools` message handler): VisionKit's document camera for Scan
  Paper, Vision for Extract Text and Remove Background (iOS 17 and later), the share sheet to save,
  and a password's copy on this iPhone only (never Universal Clipboard), gone after 90 seconds.
- Android (`PhoneTools.kt`, `window.bridgeTools`): ML Kit's document scanner and subject
  segmentation (with Google Play services) and its text recognition (inside the app); Android's Save
  to for one file or a folder for several, the share sheet, and a password's copy marked sensitive,
  cleared after 90 seconds. Android serves the page from
  `https://tools.appassets.androidplatform.net/assets/tools/`, iPhone from `bridge-ui://tools/`.

With a computer paired, the Tools tab lists the phone's own first (On this iPhone, Works offline),
then the computer's, and a tool the phone can do runs on the phone. Bridge AI's frame reaches the
app's tools through the phone page (`bridgeRelay.tools` in `relay/web/shell.js`), as the app answers
its main frame alone. Files stay on the phone; nothing a tool does is sent anywhere. A tool only the
app can do isn't offered in a phone's browser, or on a phone that can't (Remove Background before
iOS 17, the scanner without Google Play services).

Debug builds open it at once with `-open tools` (iPhone) or `--es open tools` (Android).

## Several computers

Each computer running Bridge AI has its own relay and its own pairing, and one app can be paired
with all of them. Add one in Settings › Devices & Access › Phone › Your Computers › Add a computer (or scan its code
from the pairing screen, or with Scan QR code in the computer name menu at the top), and switch there.
Link a device has Scan QR code too: what the app scans goes back to that page, only a pairing link,
as if pasted. Forget removes a computer from the phone, and removes
the phone from that computer when it's the one showing.

Pair with one computer and your other computers linked with it come to the app too, each through
its own relay, so one being off doesn't stop the others; one you link later comes by itself, and one
unlinked goes. The computer you paired with hands the page a one-time code from each, made for a key
the page makes for that computer alone (`relay/web/shell.js` syncComputers), and each decides as it
does for any phone (SECURITY.md). Until you keep the phone on the computer you paired with, or while
one can't be reached that way, Your Computers says why, and the phone reaches it through the computer
it's connected to meanwhile.

- iPhone: each goes on the app's list with its own pairing, as one you added would (the page asks
  the app with the messages it already takes: `relay`, `keep`, `name`), and the computer that handed
  it says which in its own pairing.
- Android and a phone's browser: each relay is a site of its own there, so the page keeps each one
  beside its own pairing, and switching to one shows it in the same page, through its own relay.

The app opens on the computer you used last. If that one isn't there, the start screen says so
within a few seconds (offline since when, its relay not answering, or it not answering), never just
"Connecting…", and lists your other computers with whether each is on (their relays say, before any
pairing), what that computer last sent, Cloud Agents and Try the demo, while it keeps trying: once
the computer is back, Bridge AI opens. With no other computer, what it last sent opens by itself,
under a banner whose Start screen button leads there.

A computer that drops off the network while you're using it (Wi-Fi off, a lid closed on the move)
can look connected to its relay for a while, as nothing tells the relay it went. So the page asks
the computer itself, through the link, whenever it has heard nothing from it for 6 seconds or a
request has had no word back for 3: no answer in 4 more, and the banner says it isn't answering, with
what it last sent and **Open** your other computer that's on (else Start screen), while it keeps
trying. Its relay lets it go once it has been quiet for 40 seconds, and the banner then says since
when it's been offline. A computer on an older Bridge AI doesn't answer that question; it says
whether it does when the link opens, and the page only asks those that do.

Bridge AI's own menu gets the same from the
page (`relay/web/shell.js`): `bridgeRelay.start()` shows the start screen, `bridgeRelay.openCloud()`
opens Cloud Agents (both null where they don't exist, in a browser), and
`bridgeRelay.computers.list()` gives each computer's `online` (true, false, or null while it isn't
known) and `lastSeen`, with `subscribe(fn)` to hear when they change.

- iPhone: the list and each pairing are in the Keychain, on this phone only.
- Android: each relay is its own site in the WebView with its own pairing; the app keeps the list.

## While your computer is offline

The apps open Bridge AI from what your computer last sent (relay/web/offline.js), with a banner
saying it's offline, and keep the messages you send meanwhile until it's back (in your relay,
sealed for the computer). Per computer, and gone when you Forget it.

- iPhone: in the app's own files (Application Support, out of backups), through `OfflineStore.swift`:
  the page can't keep it in IndexedDB here.
- Android: in the WebView's storage for that relay's site, as in Chrome.

## The microphone, files and the screen (iPhone)

Bridge AI records on the phone for dictation (hold the mic button), voice notes and meetings: 16 kHz
sound made in the page (`src/audio/pcm.js`, an AudioWorklet) from the microphone, sent end-to-end
encrypted to the computer, which turns it into text. In the app that's WKWebView:

- The page is a secure context (`bridge-app://` is the app's own scheme), so `getUserMedia`, the
  AudioWorklet and WebCrypto are there as in Safari.
- Nothing is asked when the app opens. The first time you use one of them, iOS asks for the
  microphone with Info.plist's reason (`NSMicrophoneUsageDescription`); WebKit doesn't ask again on
  top (`requestMediaCapturePermissionFor`, granted for the app's own page and Bridge AI in it). The
  bundled UIs never record (the demo stands in for the mic), so they're refused.
- Bridge AI runs in a frame of the phone page, and it gets a `window.bridgeNative` of its own
  (`{ platform: 'ios', post }`), as Android's frames get a `bridgeAndroid` of their own. Through it a
  meeting that's recording keeps the screen on (`{ type: 'recording' }`, the only message the app
  takes from a frame), since a locked iPhone stops the page's microphone.
- Recordings and photos are sent as Blobs, which don't reach an app's own scheme handler: a small
  script sends their bytes instead. Files Bridge AI opens in a new tab (a picture, a PDF, a page an
  agent made, a meeting's file) open in a tab of Safari's through the page's link; the app shows
  them over itself (`FileViewer.swift`), through the same link, with Done to go back.

## From other apps (the share sheet)

Bridge AI is in the share sheet of other apps on both phones: photos, videos, PDFs and any file, a
web page's link, and words, one thing or up to 50 at once. The app copies them into its own storage
and opens with a sheet over Bridge AI (`src/share`) that asks where they go: the computer showing
(its Bridge AI Inbox, `~/Bridge AI Inbox`, made the first time; a folder there: its Downloads, an
agent's folder, a place; one of its tools for them, whose form opens on them there; or what you want
in your words, for Chief of Staff or an agent there), another of your computers (Bridge AI opens
there, and the sheet comes back with them), or the phone's own tools, when the app has them. Files
go the way Files sends a photo (`server/transfers.js`), a part at a time, each checked where it
lands, and the computer makes each name safe and marks each file as from elsewhere; links and words
go as a note. Once they're on the computer, or you Cancel, the app deletes its copy; one nobody sent
goes after a day.

- **iPhone**: a share extension (`Share/`, `dev.bridge-ai.phone.share`) copies them into a folder of
  the App Group the app and the extension share (`group.dev.bridge-ai.phone`), then opens the app at
  `bridgeai://shared?id=…`. The app moves them out of the shared folder at once
  (`BridgeAI/SharedFiles.swift`), so nothing stays where the extension can reach, and serves each to
  the page at `bridge-app://app/_relay/shared/<id>/<n>` (with Range). If iOS doesn't let the
  extension open the app, it says to open Bridge AI, which takes them as it comes to the front.
- **Android**: `ShareActivity` (ACTION_SEND and ACTION_SEND_MULTIPLE, any kind) copies them into the
  app's cache (`SharedFiles.kt`), reading only other apps' `content://` addresses (a `file://` one
  could name the app's own files), and opens the app; `RelayPage` serves each at
  `<relay>/_relay/shared/<id>/<n>` from the app, never the relay.
- One file is 2 GB at most (the computer takes no more from a phone); one bigger, or past 50, is left
  out, and the extension and the sheet say so. With no computer paired yet, the start screen says
  they wait there, with Let them go; with Bridge AI on the computer from before this, the page says to
  update it there.

## On the lock screen

- Android: while any agents are working or waiting on you, an ongoing notification from a foreground
  service (`AgentsService.kt`) shows them, with the ones that finished meanwhile; tapping it opens the
  one that needs you. When all are done it says so for 15 minutes, then goes. An agent that starts
  waiting on you also gets its own alert (the computer's notification instead, when those are on). The service keeps the app running while the phone is locked,
  and the page keeps its link to your computer open (`PageView`), so the notification stays current.
- iPhone: nothing for now. iOS stops the app within seconds of it being left, so its card (a Live
  Activity: `Widgets/`, `Shared/`) could only say how things were then, and a Mac paired with the
  iPhone shows it in its menu bar too, beside Bridge AI's own icon. The page doesn't start one, takes
  down one an earlier version left, and the app takes any down as it opens and as it's left. Keeping it
  current with the phone locked needs Apple's push service: how that would work, and what the card
  shows, is in [LOCK-SCREEN-CARD.md](LOCK-SCREEN-CARD.md).

## Notifications while the app is closed

"Release notes needs you", with its question and its buttons, turned on in Settings › Notifications in
the app. The computer decides and seals each one (`server/notify.js`, `server/push.js`), Bridge AI's
notification service passes it to Apple or Google ([push/README.md](../push/README.md), with what the
page and the app say to each other), and the phone opens it.

- iPhone: Apple hands it to the app's notification extension (`ios/Notify`), which opens it with the key
  made for that computer (`ios/Push/PushOpen.swift`; keys in the Keychain, shared by the two through an
  App Group) and writes what's shown. It has neither the pairings nor the network. A button wakes the
  app, which sends its token to the computer by itself, over the encrypted link
  (`ios/Push/ComputerLink.swift`), and says "Answered: Yes", or opens at the agent. One that lets
  something happen needs the phone unlocked.
- Android: Google wakes the app with sealed bytes (`BridgeMessages.kt`), which it opens with the key made
  for that computer (`PushOpen.kt`; keys in `Push.kt`, sealed with a Keystore key, out of backups). A tap or
  a button opens the app on that computer, and the page gives the answer over the encrypted link. Words sent
  beside the sealed ones are never shown, and nothing is shown for what no key opens.
- On Android an agent that needs you alerts once: with these on, the computer's notification takes the place
  of the app's own alert. The ongoing one stays.
- The Android build needs a Firebase project's four public values, as gradle properties or environment
  variables: `BRIDGE_FIREBASE_PROJECT_ID`, `BRIDGE_FIREBASE_APP_ID`, `BRIDGE_FIREBASE_API_KEY` and
  `BRIDGE_FIREBASE_SENDER_ID` (CI: the repo's variables). Without them, or without Google Play services on
  the phone, the app says why it can't. There's no `google-services.json`.
- An Apple Watch paired with the iPhone shows them, with their buttons, when the iPhone is locked: that's
  watchOS's own doing.
- `npm test -- ios-push android-push app-push push-service` checks them: the iPhone's own code run on a Mac,
  Android's files, the page in a browser, and the service with stand-ins for Apple and Google.
  `./gradlew testDebugUnitTest` opens the sealed messages with Android's code.
- In the Simulator, Apple's servers aren't reached for an unsigned app. A debug build launched with
  `-push <address>` makes its addresses with a notification service run on the Mac, and
  `xcrun simctl push booted dev.bridge-ai.phone <file>.json` delivers what that service would have sent, but
  the Simulator never hands a made-up push to the extension, so it shows unopened. Launched with
  `-note <file>`, a debug build shows the sealed bytes in that file as the extension would, eight seconds on.
  On an Android emulator a debug build shows one with no Firebase, once a computer is paired:
  `adb shell am broadcast -n dev.bridgeai.phone/.NoteNow --es priv … --es pub … --es auth … --es sealed …`,
  with values from `test/fixtures/push-vectors.json`.

## Apple Watch

Bridge AI on the Watch comes with the iPhone app: raise your wrist and talk to your Chief of Staff, hear
or read its answer, answer what needs you, and see who's working. A button for the watch face opens it
listening (`ios/WatchWidgets`), and so do two taps of finger and thumb (watchOS 11, on watches that
have it).

- The Watch has no pairing and no way to your computer. watchOS keeps WebSockets, which the encrypted link
  is made of, to calls and audio apps, so the Watch asks the iPhone (`ios/Watch/Phone.swift`), which iOS
  wakes for it, and the iPhone does a short list of things over its own link (`ios/Wrist/WristDesk.swift`):
  the iPhone has to be in reach, on the same Wi-Fi or beside it.
- What you say is recorded on the Watch, goes to your computer in pieces and is turned into words there, as
  Talk's is, never by the Watch or a cloud. Answers are read in the Watch's own voice (Read Answers Aloud).
- What the Chief of Staff is about to send is said first, with Stop, and goes three seconds after it has
  been heard. Not read aloud, or cut short, it waits for Send Now.
- A permission's Yes is only under all of what it's for; without it, there's No, and the iPhone. A page
  stays on the question it was opened at. A Yes, and what the Chief of Staff sends, need the watch to know
  it's you: unlocked, and on your wrist since. A watch with no passcode can look, talk and say No.
- `npm test -- ios-watch` runs the Watch's and the iPhone's own code on a Mac, against a real relay and
  Bridge AI. In the Simulator, pair a Watch simulator with an iPhone one
  (`xcrun simctl pair <watch> <iphone>`), and launch a debug build of the Watch app with `-hear <file.m4a>`
  to say what's in that file.

## Building

- iPhone: needs Xcode (26 or later: the App Store takes nothing older) and XcodeGen
  (`brew install xcodegen`). `npm run mobile:ios` makes the Xcode project and opens it, signed by the
  project's team (`DEVELOPMENT_TEAM` in `ios/project.yml`, every target). To run it on your phone with
  an account of your own, choose your team under Signing & Capabilities for each target (BridgeAI,
  Widgets, Share, Notify, Watch and WatchWidgets), and a bundle ID of your own; the project is made again each time, so they're chosen again
  too. For the Simulator with no signing, from `mobile/ios`:
  `xcodegen generate && xcodebuild -project BridgeAI.xcodeproj -scheme BridgeAI
  -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build` (no `-sdk`: the Watch app
  inside is built with its own; Xcode needs its watchOS platform too, in Settings › Components). CI builds it that
  way (Release) on every push and pull request (`.github/workflows/test.yml`), with Swift warnings
  failing the build, and `npm test -- ios-app` checks what the App Store asks of its files.
- Android: needs Android Studio. `npm run mobile:android` opens the project; run it on a phone or
  an emulator. From the command line, with Android Studio's Java:
  `cd mobile/android && JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew assembleDebug`.
  `npm run mobile:android:release` makes the signed bundle for Google Play; publishing it is in
  [android/PLAY.md](android/PLAY.md). The APK anyone can download is made by CI (below). CI also
  builds the debug APK and a release APK on every push and pull request
  (`.github/workflows/android.yml`, from `test.yml`); the debug one is kept with the run for a week,
  to try on a phone with `adb install`.

The iPhone app keeps its pairing in the Keychain (iOS apps can't store the phone's key in
IndexedDB the way Safari does), so it needs to be signed, even on the simulator. A debug build made
for the Simulator with no signing keeps the list in the app's defaults instead (`Keychain.swift`),
so pairing, several computers and switching can be tried there; never on a phone or in a release
build. A paired computer for it, with nothing leaving the Mac: the test kit's Bridge AI and relay
(`test/lib/harness.mjs`: `startKit`, `startRelay`), and `-pair` with a link from its
`/api/relay/pair`.

Simulators and emulators have no camera, so debug builds take the pairing link when launched:

- iPhone: `xcrun simctl launch booted dev.bridge-ai.phone -pair '<link>'`
- Android: `adb shell "am start -n dev.bridgeai.phone/.MainActivity --es pair '<link>'"`

They open the demo straight away with `-open demo` (iPhone) or `--es open demo` (Android),
Cloud agents with `open cloud`, and the phone's own tools with `open tools`.

To try Cloud agents without real keys, `npm run cloud:mocks` serves stand-in providers (the demo's,
`src/demo/clouds.js`) on 127.0.0.1, ports 7701 to 7704, and debug builds use them when launched
with `cloudMock`. Any key works except one with "bad" in it.

- iPhone simulator: `xcrun simctl launch booted dev.bridge-ai.phone -open cloud -cloudMock 127.0.0.1`
- Android emulator: `adb reverse tcp:7701 tcp:7701` (and 7702, 7703, 7704), then
  `adb shell am start -n dev.bridgeai.phone/.MainActivity --es open cloud --es cloudMock 127.0.0.1`.
  `--es cloudMock ""` goes back to the real providers. The background check runs on request with
  `adb shell am broadcast -n dev.bridgeai.phone/.CloudCheckNow`.

None of this is in release builds: on iPhone it's behind `#if DEBUG`; on Android it's in
`app/src/debug` (`TestHosts.kt`, `CloudCheckNow.kt`), and release builds get the
`app/src/release` `TestHosts.kt`, which allows nothing.

Android's Cloud agents notifications are made on the phone.

## The Android APK

Each release has `Bridge-AI-android.apk`, the Android app for anyone to install without Google Play.
The download page shows its button once the latest release has it (it asks GitHub), and the README
links it. Installing a newer one over it updates it, keeping its pairings.

- **Built** by `.github/workflows/android.yml`, which `release.yml` runs next to the desktop builds:
  `assembleRelease` unsigned, then signed by apksigner in a step of its own (v2 and v3 signatures),
  so the key never reaches Gradle or npm. Then it's checked (`apksigner verify --print-certs`:
  signed by the release key and no other; `dev.bridgeai.phone` at the release's version; the demo
  and Cloud agents inside) and published like the other files: a line in `SHA256SUMS.txt` and a
  build attestation.
- **The release key**: `npm run android:key` makes it once on a Mac (`scripts/android-key.sh`): RSA
  4096, in a self-signed certificate valid 30 years, in
  `~/Library/Application Support/Bridge AI Release/android-release.p12`, its password in the login
  Keychain ("Bridge AI Android release key"), and the three repo secrets CI signs with
  (`BRIDGE_ANDROID_P12`, `BRIDGE_ANDROID_PASSWORD`, `BRIDGE_ANDROID_ALIAS`). It prints the
  certificate's SHA-256. It refuses to make a second key: Android takes an update only when it's
  signed with the same key as the app on the phone, so a new key means everyone uninstalls (and
  pairs again). Back up the file and its password together, in a password manager and offline.
  `npm run android:key -- --secrets` sets the secrets again from the key you have;
  `-- --dry-run` makes a throwaway key in a temporary folder and touches neither.
- **Without the key**, a release goes out without the APK: the Android job says so in the run and
  the desktop release isn't held up (nor when the Android build fails). **Actions › Android APK for
  a release › Run workflow**, with the release's tag (`.github/workflows/android-apk.yml`), builds
  it from that tag and adds it to the release, with its checksum line and attestation. That's also
  how a release from before the APK gets it.
- **Android developer verification**: since September 30, 2026, a certified Android phone in
  Brazil, Indonesia, Singapore or Thailand installs an app from outside Google Play normally only
  when a verified developer has registered it, and from 2027 everywhere; an unregistered one needs
  Android's advanced flow or adb. To register: an account in the Android Developer Console
  (identity verification), then the package `dev.bridgeai.phone` with an APK signed by the release
  key. With a Google Play account, the Play Console registers it instead (`android/PLAY.md`).

## Releasing to the App Store

What's in the repo: the version (`MARKETING_VERSION` in `ios/project.yml`, set with each release),
the team that signs both targets (`DEVELOPMENT_TEAM`, the Apple Developer team that signs the Mac
app), with Automatic signing, the privacy manifest (`BridgeAI/PrivacyInfo.xcprivacy`: no tracking,
no data collected, and the reason for the one required reason API the app's code uses, UserDefaults;
the widget uses none), export compliance answered in `Info.plist` (below), iOS's reasons for the
camera, microphone and photos, the app icon (1024 px, no transparency), the launch screen (light or
dark as the phone is), iPhone and iPad, the widget extension for the Live Activity, and one command
that archives the app and uploads it.

### Once, by the owner of the Apple Developer account

1. **Xcode › Settings › Accounts**: sign in with the account's Apple ID (+ › Apple Account).
   `npm run mobile:ios:release -- --check` says whether an account on the team is there.
2. **App Store Connect › Apps › + › New App**: iOS, the name (Bridge AI, if it's free), English
   (U.S.), the bundle ID `dev.bridge-ai.phone`, a SKU, Full Access. If the bundle ID isn't in the list
   yet, register it from the link under it (an explicit App ID: Live Activities need only Info.plist's
   `NSSupportsLiveActivities`, and the Keychain needs no entitlement). Xcode registers the widget's,
   `dev.bridge-ai.phone.widgets`, itself.
3. **The share sheet** (Certificates, Identifiers & Profiles): the App Group
   `group.dev.bridge-ai.phone`, the App Groups capability with that group on `dev.bridge-ai.phone`, and
   the App ID `dev.bridge-ai.phone.share` with the same. Xcode's Automatic signing makes them itself
   when the account in Xcode may (an Admin or the Account Holder); otherwise make them there, then
   archive again so the profiles carry the group. Category Developer Tools
   (Productivity second), free, and the trader status for the EU (Digital Services Act) on the
   account.

### Each release: `npm run mobile:ios:release`

From the repo, after `npm ci`. In order, it:

- checks Xcode (26 or later, with the iOS platform; `DEVELOPER_DIR` if set, else the selected one,
  else `/Applications/Xcode.app`, never changing which is selected) and that an Apple account on the
  team is signed in to Xcode (a paid membership, not a Personal Team), and says what to do if not;
- gets XcodeGen when there's none on the `PATH`: the release CI pins, checked against its checksum,
  into `ios/build/tools`;
- builds the demo and Cloud Agents into the app, and makes the Xcode project;
- sets the build number to the time in UTC, as the date and the time of day (`20261101.143005`), so
  each upload is higher than the last, even of the same version;
- archives it (Release, any iPhone or iPad) with `-allowProvisioningUpdates`, into Xcode's own
  archives, so it's in Window › Organizer too;
- uploads it with `xcodebuild -exportArchive` and an `ExportOptions.plist` (method
  `app-store-connect`, destination `upload`, the team, automatic signing, the build number as set);
- says where to look next. Logs are in `ios/build/release/`.

Xcode makes what signing needs: an Apple Development certificate and profile for the archive, then
Apple's cloud-managed distribution certificate and the App Store profiles for both targets. The first
time, macOS may ask whether `codesign` can use the new key in your keychain: your Mac password, then
Always Allow. Xcode can't make a development profile for a team with no device registered: if it says
so, connect your iPhone to the Mac once and run it again. An upload fails until the App Store Connect
record exists (above), and once a version is approved, a new upload needs a higher
`MARKETING_VERSION`; the script says which.

`--check` only checks. `--unsigned` archives with no signing and no Apple account and stops, to see
that the archive builds; nothing is signed or uploaded.

**With an App Store Connect API key** instead of an Apple ID in Xcode (for uploads from another Mac,
or with no one signed in): App Store Connect › Users and Access › Integrations › App Store Connect API
› Team Keys, a key with Admin access (making the distribution certificate needs it), downloaded once
as `AuthKey_<id>.p8`. Then:

```
ASC_KEY_ID=<key id> ASC_ISSUER_ID=<issuer id> ASC_KEY_PATH=/path/to/AuthKey_<id>.p8 npm run mobile:ios:release
```

`ASC_KEY_PATH` can be left out when the key is in `~/.appstoreconnect/private_keys/`. Part of a key
(one of the three missing) is refused, not ignored. Keep the `.p8` out of every repo.

### Then, in App Store Connect

1. **TestFlight first**: internal testers (no review), on a real iPhone: pairing by QR code,
   dictation held on the mic button (iOS asks for the mic then, once), a voice note, a meeting with
   the screen kept on, a file opened in a new tab, no lock screen card with agents at work, two computers with one off,
   Cloud Agents with a real key, and Bridge AI in the share sheet (photos from Photos, a PDF from
   Files, a link from Safari) to the Inbox and to a tool.
2. **The version page**: its number the same as `MARKETING_VERSION`; the screenshots; the build;
   App Review's notes (below) and a short video of pairing.
3. **App Privacy**: Data Not Collected (below), the privacy policy URL
   `https://github.com/boldbridgeai/bridge/blob/main/PRIVACY.md` (also linked on the app's first screen and
   in Settings › About & Updates), a support URL (`https://github.com/boldbridgeai/bridge/issues`) and the
   marketing URL (`https://boldbridge.ai/`).
4. **Age rating**: the questionnaire, answered for what the app is (a developer tool; it shows what
   your own agents write, and opens web links in Safari, not in the app).
5. **Submit for Review**.

**Screenshots**: App Store Connect requires iPhone 6.3" (1206 × 2622 or 1179 × 2556) and, since the
app runs on iPad, iPad 13" (2064 × 2752 or 2048 × 2732); 6.9" (1320 × 2868) is optional. Up to ten
each, PNG or JPEG with no alpha channel. The Simulator's iPhone 17 Pro, iPhone 17 Pro Max and iPad
Pro 13-inch take them at exactly those sizes (`xcrun simctl io booted screenshot`, after
`xcrun simctl status_bar booted override --time 9:41`); a debug build opens the demo with
`-open demo` (Building, above). Simulator pictures have an alpha channel: flatten them first. From
April 2027 an app built with the iOS 27.1 SDK or later also needs iPhone Duo pictures, and Xcode 27.2
builds with the iOS 27.2 SDK.

### Export compliance

The facts: the app's own code implements no encryption algorithm. HTTPS goes through iOS
(URLSession, WebKit). The end-to-end link to your computer (ECDH P-256, HKDF and AES-GCM,
`relay/web/link.js`) is made with WebKit's WebCrypto (`crypto.subtle`), which is iOS's own, as is
SHA-256 (CryptoKit, for folder names) and the Keychain. All are standard algorithms; none is
proprietary, and the code is public. Apple's table (App Store Connect Help, "Export compliance
documentation for encryption"): an app using "encryption limited to that within the Apple operating
system" needs no documentation; "an industry standard algorithm, not provided within the Apple
operating system" needs the French declaration, only for the App Store in France; proprietary
algorithms need a CCATS too.

The answer taken: **exempt**, as the facts above support. `Info.plist` says so
(`<key>ITSAppUsesNonExemptEncryption</key><false/>`), so App Store Connect doesn't ask at each upload
and no documentation is needed, in France or anywhere. Where App Store Connect asks anyway: the app
uses encryption, and only the encryption within Apple's operating system ("None of the algorithms
mentioned above" for proprietary or other standard ones). Apple's page notes a year-end
self-classification report to the US government may be needed for exempt encryption; check the
current EAR rules for mass-market software (5D992.c).

Were it read strictly instead (the app sets up its own encrypted channel, even with iOS's
algorithms), the answer would be standard algorithms, the French declaration (or no App Store in
France), `ITSAppUsesNonExemptEncryption` true and `ITSEncryptionExportComplianceCode` with the code
Apple gives.

### Notes for App Review

> Bridge AI is a free, open-source companion for Bridge AI on your own computer (macOS, Windows or
> Linux), where coding agents such as Claude Code and Codex run. The app pairs with that computer by
> scanning a QR code and shows Bridge AI from it over an end-to-end encrypted link, through a relay
> on the user's own Cloudflare account. There's no account, sign-in or server of ours, and nothing
> to buy.
>
> To review it without a computer: on the first screen, tap **Try the demo**. It's the whole of
> Bridge AI on made-up agents, run inside the app with no network; **See everything** in its strip
> at the top shows a computer with a busy day. "Pair a computer" in the strip, or Back on Android,
> returns to the first screen. **Cloud Agents** (first screen, or a long press on the app icon) runs agents
> on Cursor, GitHub Copilot, Jules or Claude with the user's own API key, kept in the Keychain and
> sent only to that provider; the demo has made-up cloud agents to look at without a key.
>
> To pair a real computer: install Bridge AI from https://boldbridge.ai/, open
> Settings › Devices & Access › Phone › Pair a device, and scan the QR code. A video of that is attached.
>
> Permissions are asked when first used, never at launch: the camera when you tap Scan the QR code
> (or take a photo to attach), the microphone when you first hold the mic button, record a voice note
> or start a meeting.
>
> Sending to an AI provider is asked first, in the app (Guidelines 5.1.1(i) and 5.1.2(i)). To see it:
> tap **Try the demo**. At its start, one card lists the AI providers its agents and AI Assist send
> to (Anthropic for Claude Code, OpenAI for Codex and AI Assist, Google for Gemini CLI, and so on),
> what is sent (the messages written and any files or photos attached, and the text AI Assist works
> on), how (from the phone to the user's computer, end-to-end encrypted, then to each provider under
> its own terms) and links each provider's privacy policy and ours; **Allow** or **Not Now**. After
> Not Now, tap **Chief** at the bottom (the Chief of Staff, on Claude Code), type a message and tap
> Send: before anything is sent, a line by the message box names who gets it ("Claude Code sends
> this message to Anthropic"), with **Details** (what is sent, to whom, how, and the privacy
> policies), **Allow**, which sends it, and **Not Now**, which sends nothing and says so. Each
> provider is asked once. AI Assist asks the same way: tap **See everything** at the top, then
> **Meetings**, open "Checkout launch sync" and ask a question in its Ask box (the line names
> OpenAI, the model for AI Assist). Settings (the gear) › About & Updates › AI Providers lists each
> provider, what was allowed and when, with Take Back. In Cloud Agents the app asks as each
> provider's key is added, or before its first task. The demo keeps its answers in memory only, so
> it asks again each time it's opened, and says that nothing is actually sent there. Every way the
> phone sends something to a provider asks first, including a line typed into an agent's terminal
> view, an answer to an agent's question, a routine run now and an agent's own handover; and the
> user's computer refuses anything from the phone for a provider not allowed, or one it can't tell. The privacy policy's
> "AI providers and your phone" part says what each provider receives, how, what for, and that each
> gives the same protection as the policy (https://github.com/boldbridgeai/bridge/blob/main/PRIVACY.md#ai-providers-and-your-phone).

Attach a short screen recording of pairing and using it with a real computer: reviewers can't pair
one themselves.

### What App Review may question

- **Remote desktop clients (4.2.7)** ask for the host and the client on the same local network. The
  app isn't a screen mirror: it's the client for Bridge AI on your own computer, reached through
  your own relay (or Tailscale), like the apps for a self-hosted server. Say so if asked.
- **Code from the computer (2.5.2, 4.7)**: Bridge AI's interface comes from your computer and runs
  in WebKit, as a website does in a browser. The demo and Cloud Agents are in the app itself.
- **Needs another device (2.1, 4.2.3)**: Try the demo and Cloud Agents work on the phone alone; the
  notes above and the video cover pairing.
- **Third-party AI (5.1.1(i), 5.1.2(i))**: when the phone first opens Bridge AI on a computer, one
  card lists the AI providers that computer sends to (an agent's, AI Assist's model, a speech
  service), says what is sent and how, links the privacy policy and each provider's, and asks: Allow
  or Not Now. A provider not allowed then is asked about before anything first goes to it, by a line
  by the message box naming it, with the same facts under Details: Allow or Not Now.
  Your computer refuses anything from a phone for a provider not allowed yet (`server/aiconsent.js`),
  so it's enforced, not only shown; the demo and Cloud Agents ask the same way. PRIVACY.md's "AI
  providers and your phone" says what's collected, how, what for, and who receives it, by provider.
- **Other companies' names and logos (5.2)**: Cursor, GitHub Copilot, Jules and Claude are shown as
  services you use with your own account, through their public APIs.
- **Encryption**: the export compliance answers above.

## A computer for App Review

App Review can't pair with a computer of its own, and Pair a device's code works once, for 15
minutes, so a picture of one is no use to a reviewer. For them there's a review code: it lasts 14
days and pairs 25 phones (`--days` up to 90, `--uses` up to 100; on a code that works they change that code, so its QR code stays good, and `--new` makes another), is kept through restarts, and
exists only on a Bridge AI started with `BRIDGE_REVIEW_PAIRING=1` (`server/relay.js`; elsewhere
`bridge-ai pair --review` is refused, and one copied into another computer's `relay.json` doesn't
work). The phones it pairs show in Settings › Devices & Access as any phone paired with a code does, to
keep or remove.

Run it in Docker on a computer with nothing of yours on it, ideally a small cloud server: anyone
with the code can use that Bridge AI, its terminals included, so a reviewer has a shell in the
container and the network around it. From a clone of this repo
([docker-compose.review.yml](../docker-compose.review.yml)):

```bash
docker compose -f docker-compose.review.yml up -d --build
docker compose -f docker-compose.review.yml exec bridge bridge-ai relay setup   # once: a Cloudflare API token (README, "Run it on an always-on machine")
docker compose -f docker-compose.review.yml exec bridge git clone --depth 1 https://github.com/boldbridgeai/bridge code/bridge   # a project to look at
docker compose -f docker-compose.review.yml exec bridge bridge-ai pair --review --png /home/bridge/review-qr.png
docker compose -f docker-compose.review.yml cp bridge:/home/bridge/review-qr.png .
```

`review-qr.png` is the QR code for App Review Information (attach it, and put the link the command
prints in the notes). For an agent that answers, put `ANTHROPIC_API_KEY=…` in a `.env` file beside
the compose file before `up`: a key made for this alone, with a low spending limit. Then pair a
phone of your own with the same code and start an agent or two in `~/code/bridge`, so a reviewer
finds something running.

- `bridge-ai pair --review` shows the code again, how long it has and how many phones it has
  paired; `bridge-ai status` shows it too.
- `bridge-ai pair --review --new` makes another, and the one before stops working; `--stop` ends
  it. Phones already paired stay until removed (`bridge-ai phones remove <name>`).
- When the review is over: `docker compose -f docker-compose.review.yml down -v`, and delete the
  key and the Worker (Cloudflare › Workers & Pages).

## App Store privacy

What to answer in App Store Connect › App Privacy, true to the code (and to the app's privacy
manifest, `ios/BridgeAI/PrivacyInfo.xcprivacy`): **Data Not Collected**.
Apple's definition ([App privacy details](https://developer.apple.com/app-store/app-privacy-details/)):
"'Collect' refers to transmitting data off the device in a way that allows you and/or your
third-party partners to access it for a period longer than what is necessary to service the
transmitted request in real time", and third-party partners are "analytics tools, advertising
networks, third-party SDKs, or other external vendors whose code you've added to your app".

- With a computer, everything goes end-to-end encrypted to the user's own computer, through a
  relay on their own Cloudflare account. The project can't read it and never receives it.
- Cloud agents sends the task, the repo and the user's key straight from the phone to the provider
  the user picked (Cursor, GitHub, Google for Jules, Anthropic), into the user's own account there.
  The project never has access to it, and the providers are services the user chose and signs up
  for, not partners whose code is in the app. It's like Apple's payment service example: when
  "you as the developer never have access to the payment information, it is not collected".
- No analytics, ads, crash reporting or third-party SDKs.

Before anything from the phone goes to an AI provider, through the user's computer or with Cloud
Agents straight from the phone, the app asks (Allow or Not Now, once per provider: PRIVACY.md, "AI
providers and your phone"). That doesn't change the answer: the project still never receives or has
access to it. If App Review sees it differently, the type is User Content › Other User Content (and
Audio Data, for a meeting recorded on the phone with a speech service picked), used for App
Functionality, not linked to identity by the project and not used for tracking. Keep this in step
with `PRIVACY.md` and Android's Data safety answers (`android/play/console.md`), which declare it,
because Google's definition of collection is wider.

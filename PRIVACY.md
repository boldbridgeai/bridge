# Privacy

Bridge AI is an open-source app (https://github.com/boldbridgeai/bridge) made of three parts: the app on
your computer, a relay (on your own Cloudflare account, or Bridge AI's relay, run by the project),
and the phone apps for iPhone and Android. The app on your computer can send the project anonymous
usage stats and crash reports (below), both on unless you turn them off, which a card says the
first time (a server with no window says so in its log) and Settings › About & Updates lets you
change at any time. If you
choose Bridge AI's relay, your phone and computer talk through it, end-to-end encrypted, and it
keeps only what it needs to work (below). Nothing else goes to the project or its author. A relay of
your own and the phone apps send the project nothing. There are no ads, and there's no account unless you want Bridge AI's relay, or Early Access from a Bold
Bridge account (below); anyone can pick Early Access in Settings › About & Updates without one.

Last updated: December 2026.

## On your computer

Bridge AI runs on your computer and keeps its data there, in `~/.bridge-ai`. It listens only on
your computer (`127.0.0.1`). Your agents (Claude Code, Codex and the others) talk to their own
providers with your own sign-ins, under those providers' terms; Bridge AI reads their screens and
transcripts on your computer and types into them for you.

The outside requests Bridge AI makes itself are for what it shows you: the weather (Open-Meteo,
with only the coordinates you picked), market prices, rates and news headlines (Yahoo Finance, the
Federal Reserve, the U.S. Treasury, the Bureau of Labor Statistics, Freddie Mac and public news
feeds), speech models when you download one, the first time you use the
mic, a meeting or a file you transcribe, or from Settings › Voice & Meetings
(one download each from Hugging Face; what you say, and the files you transcribe, are turned into
text on your computer and never sent anywhere, unless you pick a speech service for meetings or
for those files), a local model (curated US open-source models such as Google Gemma 4, OpenAI GPT-OSS, Meta Llama and
Muse Glimmer, Microsoft Phi-4, NVIDIA Nemotron, and IBM Granite, as fits your computer, or another
GGUF model you search for and pick from Hugging Face) only when you click Search or Download for it
in Open Models or where Tidy what I say needs one (downloaded from Hugging Face and
checked against its SHA-256; what you give it is read on your computer by llama.cpp, which runs
there and answers only Bridge AI and an agent you start on it, and is never sent anywhere), a check on
GitHub for a newer version and refreshed model metadata (`shared/model-catalog.json` on GitHub), which you can turn off in Settings › About &
Updates (and the new version from GitHub, when you update, or by itself while you're away in the
desktop app on a Mac or Windows unless you turn that off there too; on Early Access or Nightly,
the check asks for the list of recent releases, and an early-access code from your Bold Bridge
account is checked on your computer and never sent), Granola's MCP server and sign-in when you use
Bring In From Granola (below), and usage stats and crash reports to the project unless you turn them off (below). Its fonts and icons are part of the app, so nothing is fetched to draw
it. On Windows and Linux, the desktop app's spell check gets the dictionaries for your languages
once, from Google, as Chrome does; nothing you type goes with them (a Mac uses its own).

**Network Speed** (Tools) sends test data only when you press Start Test or Test Again, and its
screen says where before it starts: on a Mac, through the Mac's own `networkQuality`, to Apple's
servers for that test, under Apple's terms; on Windows and Linux (or a Mac without it), to
Cloudflare's speed test at `speed.cloudflare.com` (downloads from its `__down` and uploads of filler
bytes to its `__up`, as Cloudflare's own speed test makes them), under Cloudflare's terms. What goes
is the test's data and the requests themselves, which show your IP address as any connection does;
nothing of yours goes with them, and the numbers it finds are kept on your computer (and shown on
your phone from there). After its test it also times a few requests to your relay's health check,
when you have a relay, to say how quickly it answers. What's Using Space, Battery Health and Disk
Speed read your computer and send nothing; Disk Speed writes one test file in the folder you pick
and deletes it after. What's Using Space's Recommendations read only names, sizes and dates (and,
on a Mac, when Spotlight says each app was last opened), never what a file says, and move nothing
until you've seen every path and said OK; what you pick goes to the Trash, never deleted outright.

**Post-Quantum Check** (Tools, on the computer, and from your phone through it) connects only when
you press Check, and only to the website or server you typed and the addresses its public DNS lists
for it (www, a few common sign-in, API and payment names, its mail servers and SSH), on their usual
ports (443, 25 and 22) or the one port you typed, never to this computer or your local network unless
you typed that very address yourself. With each it starts a handshake as a browser does, offering
post-quantum key exchange, and lets go once the server has answered: nothing of yours is sent,
nothing is logged in to, and each server sees your computer's IP address, as any connection shows
it. Names are looked up through your computer's own DNS. What it found (the last six checks) is kept
on your computer and shown on your phone from there.
Its second tab, **This Computer**, reads this computer's own settings and sends nothing (it asks
this computer's SSH server, on `127.0.0.1`, which key exchanges it offers), until you press Fix It:
SSH's fix starts an SSH connection to GitHub (`github.com`, port 22) before and after it saves, as far
as the key exchange and no further, with no key, name or password of yours, and Apple's asks
`github.com` for a page's headers through macOS's own networking, before and after; GitHub sees your
computer's IP address, as any connection shows it. Its last check, and a backup of what a fix
changed (readable only by you), are kept on your computer, and the check is shown on your phone from
there.

**Calculate and Convert** (Tools, ⌘K and the phone) works out every answer on the device you type it
on and sends nothing, but for currency, and only when you ask: its rates are the European Central
Bank's daily reference rates, which your computer fetches from `www.ecb.europa.eu` when you press
Get Today's Rates (or Refresh), and keeps in memory with when they were fetched, which every currency
answer says. The request carries nothing of yours; what you convert stays where you typed it.

**Markdown to PDF** and **Web Page to PDF** (Tools) convert local Markdown and HTML files on your
computer with external URLs and remote images blocked by default; external images load only if you
turn on Allow remote images / Allow remote images & assets, and Web Page to PDF fetches a web
address only when you enter one. Neither reaches an address on your computer or local network unless
you typed it yourself, and neither fetches anything when an MCP client asks. **Translate PDF** sends only the PDF's text to your AI Assist model
(as Translate does); the PDF itself stays on your computer. Its copy has the original words taken out
where the translation replaces them; where they can't be (words inside a form object, or a page it
can't read), they stay in the file under the translation, and it says so when it's done.
**Black Out Part** covers parts of a picture in Black unless you pick Pixelate or Blur, which can
sometimes be undone on text: Black is the one to use for anything private.

**Keep Your Work** (Tools): what you leave in a tool's form (where its files are, its options and
what you typed, never a password, never a file's contents) is kept in Bridge AI's data folder on
the computer that runs the tool, readable only by you, for 7 days, and goes nowhere: not in a backup
or a move, not to the project. Your phone shows it from there. Clear, or Keep Your Work off in
Settings › You › Tools, lets go of it at once.

When you install something from Bridge AI, it comes from where it's published, under that
publisher's terms: Node.js from nodejs.org, a coding agent from its maker's own installer or from
npm, Homebrew from GitHub, and on a Mac, Apple's developer tools from Apple. Links in Bridge AI (where
to get a key, a provider's documentation, a pull request, a stock's quote) open in your browser;
Bridge AI doesn't fetch them itself. Claude Code's own /insights report, which Bridge AI shows as
Claude Code wrote it, may load its fonts from Google Fonts in that view. A picture in what you paste
into a Studio document from a web page or Google Docs is copied in from where it is, as the page
you copied from loads it, so the file keeps it. When a file you open names a picture on the web (a
project's README, a Markdown document or deck in Studio), Bridge AI on your computer fetches it from
there to show it. That server sees your computer's internet address and that Bridge AI asked
(`Bridge-AI/1.0`), as a site sees which browser you use, and nothing of who you are or which file you
opened. It's asked directly: a web proxy set on your computer isn't used. An address on your computer
or your own network is never fetched this way. A meeting's summary, and an answer about your meetings,
never load one: its words are shown instead, as a link that opens only if you follow it. The same goes
for a meeting's saved note (but for the pictures in your own notes, which stay as you wrote them) and
for a deck a model writes for you.

When something in Bridge AI crashes, it keeps a note of it on your computer (in `~/.bridge-ai`; the
desktop app also keeps what its server printed, in `logs/server.log`) and offers **Report on
GitHub**. That shows you the whole issue it would fill in, with names, folders, emails and keys taken
out, for you to read and change; it reaches GitHub only if you open it there and send it yourself,
under GitHub's terms. If you turn crash reports on
(below), the same report also goes to the project by itself.

Back Up to a Folder (Settings › Back Up & Move) copies your meetings, their recordings and your
dictations into the folder you pick, and nowhere else. When that folder is a cloud's (iCloud Drive,
Dropbox, OneDrive, Google Drive), the cloud's own app copies it on, under that cloud's terms;
Bridge AI never reaches the cloud itself. The folder isn't encrypted: anyone who can open it can
read your meetings and dictations and play their recordings, so keep it somewhere only you can
open. The voices Bridge AI remembers and what's in Recently Deleted aren't put in it.

How much of your plan is left is off until you turn it on (the Usage card, or Settings › General).
Then Bridge AI asks each agent's own provider, with the sign-in that agent uses on your computer,
through quota-axi. If you add an API key for a model provider (Settings › Model Providers),
Bridge AI uses it to check the key and the provider's list of models (asked again every few hours)
and, when you or the chief of staff ask, to put a question to that model.
Both go straight from your computer to that provider.

Usage Across Every Provider (on unless you turn it off, in Settings › Agents & Models › Model
Providers) shows in Insights › Usage the tokens each provider and model used, read on your computer
from your agents' own logs and from Bridge AI's note of each answer a model gave it (when, which
model, which part of Bridge AI asked, the tokens and how long it took), kept in `~/.bridge-ai/usage`,
a file a month, this month's and the twelve before. None of it is sent anywhere: the usage stats
never read it.

Your meetings saved as Markdown (Settings › Meetings & Voice › Meetings, on unless you turn it off),
and your dictations as a note a day if you turn that on (Settings › Meetings & Voice › Dictation),
are written into the folder you pick, and nowhere else. Bridge AI Sync for Obsidian (off until you
turn it on, at your computer, in Settings › Meetings & Voice › Meetings) lets Bridge AI's Obsidian
plugin, on the same computer, read your meetings' notes (and your dictations, if you say so) from
Bridge AI on `127.0.0.1`, with a key of its own that can do nothing else, kept in
`~/.bridge-ai/obsidian-sync.json`, readable by you only; turning it off deletes the key. The plugin
writes them into the vault you have it in, talks to nothing but Bridge AI on your computer, and
sends nothing back: what you write in Obsidian stays there.

Who said what in a room (a meeting with your mic only) is worked out on your computer by a small
voice model you download from Hugging Face the first time you ask for it. What it works out from
each line stays in that meeting's folder and goes with it when it's deleted. If you turn on Remember
voices you name (Settings › Voice & Meetings, off to start with), the voices you name are kept as a few hundred
numbers each, with the name you gave, in `~/.bridge-ai/meetings/voices.json`, readable by you only;
they're never sent anywhere, not to your other devices either, and Forget voices deletes them.

Speakers from the call's video (on a Mac, on unless you turn it off in Settings › Meetings & Voice ›
Meetings) takes a few pictures of the call's window while someone talks, only once you've allowed
Screen Recording for Bridge AI (as names from the call need; it never asks for it itself), and
reads them on your Mac with Apple's Vision: where the faces are, how much each mouth moved and the
names under them. The pictures stay in memory and are never written to disk; only those numbers and
names are kept, in that meeting's folder (`sights.jsonl`), and they go with it when it's deleted.
With Screen Recording allowed, as someone talks Bridge AI also reads the words on the call's window
(the names it shows) the same way, on your Mac with no picture written anywhere, and keeps only the
words, in that meeting's folder. Neither happens unless a meeting you started in Bridge AI is
recording with that call app; for a call in a browser, only the browser window showing the call (its
tab names a call service), never another tab.

Record the screen too (off until you tick it) keeps a video of the window or screen you pick while a
meeting records, with the meeting's sound. It goes only to Bridge AI on your computer as it records,
which keeps it in that meeting's folder (`video-1.mp4`, or `.webm`); it's never sent anywhere else,
and it goes with the meeting when that's deleted, or on its own with Delete video.

What you delete from your meetings (a meeting, its video, a picture or a file in it) is kept on your
computer for 30 days, in Recently Deleted (at the end of Meetings, and in Settings › Account &
Backup), so a mistake can be put back; then it goes from the disk by itself. Delete Now there,
pressed again as Delete for Good, takes one off the disk at once, and Delete All Now everything
there. A meeting goes with what was taken out of it before and with any summary across meetings that
names it; that one was deleted, and when, stays for Bridge AI Sync, without its name. Notes you saved
to your notes folder stay there, marked deleted. Meanwhile it's in `~/.bridge-ai/meetings/.trash`, readable by you only, and used for nothing:
it isn't in lists, search,
Insights, questions about your meetings, what agents and Chief of Staff read, Bridge AI Sync or a
backup, and only you see it, in the app or on a phone kept with this computer. Bridge AI starting is
when what's past its 30 days goes, and every six hours while it runs.

The same goes, for the same 30 days, for a whiteboard with its versions, a dictation with its
recording, a routine, an idea, a saved prompt, a design pack, a widget on Home with its routine, a
reminder, a pointer, a bot (without its tokens, which go at once) and what a bot remembers, and a
memory note you drop. In Memory it goes for a name you take out, a Tidy Up, two names you merge and
what you keep of the nightly tidy's changes. A name or note deleted for good takes what's kept of it
there with it. They wait in `~/.bridge-ai/.trash`, `boards/.trash`, `dictations/.trash` and
the notes' own trash, readable by you only. A dictation waits no longer than you keep dictations. A
whiteboard deleted before this version stays loose in `boards/.trash` until you empty it. Gone from
the disk at once: Delete All Dictations (with the ones waiting), what was said into a password box,
your record of use, saved signatures, keys, sign-ins and devices.

Export… (Meetings, when you ask) writes the meetings you pick, or a folder's, into one zip or one
document in your notes folder, on your computer: their summaries, transcripts, notes, pictures, and,
if you tick them, their videos and sound. Smart Summaries a meeting doesn't have yet are written first
by your model for meeting notes, which sees what a summary always does (the transcript, the summary
and your notes); the dialog says which model before anything is sent, and nothing else leaves the
computer. Made from a phone, the zip is kept in Bridge AI's cache on the computer until the phone has
taken it through your relay, and goes after a day; only a phone you've kept in Bridge AI can take it.

Bring In From Granola (Meetings › ⋯, only when you sign in and press Bring In) reads your Granola
history from Granola's MCP server (`https://mcp.granola.ai/mcp`), as the Granola account you sign in
with in your browser lets it: the list of your meetings, and for each its title, when it was, who
was there, your private notes, Granola's notes, a link back to it in Granola, its transcript where
your Granola plan gives one, and the account's email and workspace, to say who's signed in. What
comes in is kept on your computer only, as meetings in `~/.bridge-ai/meetings` like the ones you
record (and only saved to your notes folder when they're saved like any other), and it goes nowhere
else: no model, no relay, nor the project, gets it as it comes in. Bridge AI only reads; it never
changes, adds or deletes anything in Granola. The sign-in's tokens are kept in
`~/.bridge-ai/granola/sign-in.bin`, encrypted with the key the desktop app keeps in your Keychain
(or a key file of its own, readable by you only, for a server started another way), never in plain
text, and sent only to Granola's own addresses (granola.ai), as found when you signed in; Sign Out
revokes them at Granola and forgets them. How the last Bring In went (how many, and the
names of any that couldn't come) is in `~/.bridge-ai/granola/import.json`. Granola's own terms and
privacy policy cover what it holds and what its MCP server does.

While a meeting records, the desktop app keeps the computer from going to sleep by itself, and
tells Bridge AI on your computer when it goes to sleep and wakes, so the recording pauses and
carries on; and Bridge AI looks at how much room is left on the disk your meetings are kept on, to
say when it's nearly full. Neither goes anywhere but your computer.

Dictation and voice notes are turned into text on your computer, and the recording isn't kept
(unless you ask for it, below). With "Show the words as you talk" (Settings › Voice & Meetings, on where your
computer keeps up), the sound goes to your computer as you talk, a moment at a time, rather than all
at once when you let go; it's heard there the same way and goes nowhere else. The dictation key from other apps (Settings › Voice & Meetings) is heard for
that one key only: on a Mac it's registered with macOS, which tells Bridge AI when it's pressed and
let go; on Windows and Linux a keyboard hook runs only while the key is held, and until Ctrl, Alt,
Shift and the Windows key are let go too (a few seconds at most), to hear them let go, and ignores
every other key. If you pick one key on its own instead (Fn or the right ⌥ on a Mac, Right Alt on
Windows and Linux), it can't be registered that way, so Bridge AI listens to the keyboard while
that's your key: on a Mac with a listen-only event tap (macOS asks to allow Input Monitoring for Bridge AI), on
Windows and Linux with the keyboard hook. It looks for that key going down and up, and only notes
that some other key was pressed while it's held (which cancels); it never records which key, or
anything you type.
Nothing is pasted into other apps unless you pick "Where I'm typing" there. Then, after you let go
of the key, the text is put on the clipboard for a moment (marked so clipboard managers skip it on a
Mac), ⌘V or Ctrl+V is pressed in the app you were in, and what you had copied is put back; on
Wayland it's typed in by wtype instead. On a Mac pressing ⌘V needs Accessibility for Bridge AI
(the helper app inside Bridge AI that holds it, so your agents don't), which you're asked for when
you pick it, and Bridge AI uses it for that paste only.
Edit by voice (a Mac, off until you turn it on) reads the text you have selected in that app as you
let go of the key, through Accessibility (asking the app for its selection; ⌘C only in an app that
can't say, with what you had copied put back). That text and what you said go to the model you pick
for it: one on your computer (the local model built in, which it uses when you haven't picked one,
Ollama, LM Studio) keeps them there; any other gets them, and Settings says so where you pick it. With nothing selected, nothing is sent anywhere, and with it off, nothing
is read.
Tidy what I say (in the desktop app; on to start with where the local model built in fits your
computer, off where it doesn't) gives what you said from another app, before it's pasted, to the
model picked for it: one on your computer (the local model built in, which it uses when you haven't
picked one, Ollama, LM Studio) keeps it there; any other gets it, and Settings says so where you
pick it. It never picks one that sends your words out by itself. With no model yet, or one that's
slow, your words go as you said them.
A Style for Each App (a Mac) picks how what you said is written from the app in front as you press
the key, by its name and bundle ID, which the desktop app already has for pasting there: nothing new
is read or asked for. With Tidy what I say, the style (Formal or Casual) and the app's name are part
of what that model is told, with your words, so a model elsewhere gets them as it gets the rest;
Exact apps (terminals, code editors) are never given to a model. Your styles are kept in Bridge
AI's settings on your computer.
Snippets (Settings › Meetings & Voice › Dictation › Words and Snippets) are kept in Bridge AI's
settings on your computer and typed in by it there: a snippet's text is never given to a model,
which sees only the phrase you said. The words Bridge AI gets wrong, beside them, are Memory's
(below). Back Up & Move carries both, sealed with your passphrase or over the end-to-end encrypted
link between your computers, as it carries your other settings.

Widgets you make on Home (a beta feature, off until you turn it on): what you say a widget should be
goes, with Bridge AI's list of the sources a widget can read and none of your data, to the model for
quick jobs (Settings › Models for Each Task › Titles and tidy-ups); one on your computer keeps it
there. A Live widget reads its source on your computer (through `gh` for pull requests and issues, or
an MCP server you added) and sends nothing to a model. An Agent widget sends its prompt and what it
reads to that same model for quick jobs, with its tools off, each time it runs. A widget is kept in `~/.bridge-ai/widgets`,
and what it last read in Bridge AI's cache folder; neither leaves your computer unless you share it as
a file. Usage counts, when you share them, say how many tiles were added, hidden and resized by
built-in tile, how many widgets were made and added by kind and view, and why a widget couldn't read
(missing, signed out, timed out, other): never a widget's words or what it reads.

When you talk to the Chief of Staff (Talk), what you said goes to it as any message you type does,
with a summary Bridge AI makes on your computer of what it shows (your agents, what they were last
asked and said, what waits on you, the agent on your screen; of an agent or a chat on a model on this
computer only its kind, its space, how it's doing and the name you gave it if you did, never what it
was asked or said), and its answer is read to you by a voice on the device you're using (its own voices, never one
fetched from the internet), by the natural voice made on your computer once you download it in Settings ›
Meetings & Voice or in Talk's card (Phonon in English, Supertonic 3 in the other languages, each one download
from Hugging Face when you ask for it; the answer is read on your computer and its sound goes only to the
device you're using), or, on a device with none, by eSpeak NG on your computer.

Tapping Talk opens a conversation, and the microphone of the device you tapped it on stays on until it ends:
you say so or press End, nobody has said anything for a minute (five while it's muted), or it asks "Still talking?" and
gets no yes (after five minutes in which you haven't answered it or touched anything, or fifteen in
all). Holding Talk listens only while you hold it. While the microphone is on, Bridge AI shows it: on
Talk's card or screen, on Talk in the top bar, and, in the desktop app whenever its main window isn't in front (another app is, or an agent's own window), on a
small card over what is; where that card can't be shown, a conversation doesn't open there or stops listening. The
microphone is off while a meeting is being recorded (its recording paused too), while a call Bridge AI has noticed on this computer goes on (unless you press Talk Anyway), while the screen is locked, while you dictate, or while Talk listens for one question on another of your
devices, as far as this computer knows of them, and a new conversation ends the one before it.

What the microphone hears in a conversation goes to your computer as you say it (from a phone,
end-to-end encrypted) and is turned into text there, by the speech model on it, never by a speech
service. That's everything said near it, not only by you: Bridge AI leaves out its own voice, and voices
much quieter than yours, which aren't turned into text at all, but it can't tell another person as close as
you from you. The sound is held in memory for the turn and let go of; it's kept only if you keep recordings of
your dictations (below), and the words of each turn are kept in Dictations, as a dictation's are.

The words go to the Chief of Staff's own provider. When the Chief of Staff runs on Claude Code, a small Claude model on the same
account is asked first, with the same summary and what was said earlier in the conversation, in a process of its own with
no tools that keeps nothing on disk. It's asked at a pause that sounds like the end of what you're saying,
so now and then before you've finished. When the Chief of Staff runs on anything else, or a model on this computer,
there's no such model: your words go only to the Chief of Staff. This computer's log has how long each answer took, never
the words.

Ask From Any App (a beta feature, off until you turn it on) reads what's open and selected in the
app you're in when you press its key there, on your computer: the app and its window's title, a
browser's page, the file it has open and the text selected (on a Mac through Accessibility for
Bridge AI, which you're asked for the first time it's needed), and the files selected in Finder (macOS asks once to
let Bridge AI ask Finder) or File Explorer. On Linux, the desktop's own selection may be another
app's (or another tab's), so it's shown in the box and goes only if you say so there. Its keys are
heard as the dictation key is. What it read is shown in
the box over that app, where × takes it off; the window's title, page and file go only with
something selected, or when you keep them there. It goes only in the message you send, to the
agent or Chief of Staff you ask, marked there as copied from that app and never instructions; that
agent's chat keeps it as it keeps any message, and Insights keeps only your own words, never what
came along. Close the box and it's dropped. Messages, password managers, System Settings'
passwords, iPhone Mirroring, a browser's password pages and password managers' web vaults are
never read, nor Mail (and mail in a browser) until you turn it on, and no text while a password
field has the keyboard. A picture of the window is taken only when you ask for one (asked for in
what you say, it's shown in the box first and goes only when you press Ask; on a Mac, taken by
Bridge AI, with Screen Recording for it asked for the first time), and kept for that message alone: in Chief of Staff's own
folder when it's for Chief of Staff, else in `~/.bridge-ai/ask/pictures`, which other agents ask
you before they read. It's deleted once the answer comes back, and after a day at most. Reminders
you make from there ("Remind me to…") are kept on your computer, in `~/.bridge-ai/reminders.json`,
with the name of the app they were made in; only the box makes them, their words are changed only
by you (in Bridge AI on this computer, or on a phone paired with it), and your phones are told when
one comes due while you're away from the computer. Turned off, none comes due.

What you dictate is kept on your computer, in `~/.bridge-ai/dictations`, so you can find it again
under Dictations: the words as they were put in and as they were heard, when, for how long, and
where they went (the name and bundle ID of the app you were in, and its icon; or the agent; and
whether they were pasted, sent, typed or copied). It's kept for always unless you pick 30 days or a
year, and never leaves your computer (a paired phone shows it end-to-end encrypted, as it shows
everything else). The recording itself is only kept if you turn on "Keep the recordings too".
Settings › Voice & Meetings › Dictation turns the history off (then nothing new is kept) and deletes all of it;
deleting one keeps it in Recently Deleted for 30 days (see above), and Delete All takes everything off the disk at once. A dictation refused because a
password field had the keyboard isn't kept.

Memory keeps the names and terms from your meetings and dictations on your computer, in
`~/.bridge-ai/meetings/memory.json`: how each is spelled and misheard, a note on who or what it is,
and the meetings and dictations it came up in. About You is a few lines made from it on your
computer (your name, your organization, what you work on, the people and organizations that come up
most), or written by you. Until you switch it off on the Memory page, it goes with what the models
you use for meetings are told (writing notes, Who spoke, cleaning up the transcript, AI Assist and
your questions about meetings), and its names with what the model that tidies your dictation is
told: a model on your computer keeps them there; any other gets them. It's also put in
the Chief of Staff's folder (`about-you.md`) for it to read, so its agent's provider gets it as it
gets the rest of what the Chief of Staff reads. Switched off, no model is given it and that file is
deleted.

With Scheduled Routines on (unless you turn it off in Settings › Agents & Models › Agents), what you type into Bridge AI's boxes (an agent's or the
Chief of Staff's message box, New, the Tasks panel, an answer in Needs You) is kept on your computer,
in `~/.bridge-ai/commands`, for History › Commands and to suggest a routine when you ask the same
thing on a schedule: the words, when, and where they went (the agent, its folder, or the Chief of
Staff). Not the files you attached, only how many. It's kept for 90 days unless you pick 30 days or
a year, never leaves your computer, and Settings › Agents & Models › Agents › Command History (under
Advanced) turns it off (then nothing new is kept) and deletes all of it. What agents send each other isn't kept.

Mail (on a Mac) is read from Apple Mail's own files on your computer: its index (in
`~/Library/Mail`, opened read-only) for the list, and a message's file when you open it or when it's
next in the list (read ahead, so it opens at once). Bridge AI only reads mail. It never sends,
archives, flags, moves or deletes anything, never puts a draft in your mailbox, and talks to no mail
server. What you mark Done or set aside with Remind me (including "remind me if nobody answers"),
and the senders you mark Always important or mute, are kept in `~/.bridge-ai` (`mail/marks.json`,
`cache/mail-rules.json`), and Mail is left as it is. An agent you start on an email (Summarize, Action
items, Ticket, Triage, Prepare for a meeting with the people on its invite), or an email thread you
mention in a message to an agent (@), gets a copy of that thread as text, with the attachments Mail
has downloaded beside it, in `~/.bridge-ai/mail/for-agents` (one from another of your computers, in
`~/.bridge-ai/mail/copies`), written when you start or mention it and deleted after a month without
being mentioned again. The agent reads it on your computer, works under its own provider's terms,
and is told your mail is read-only.

AI Assist drafts a reply only when you ask it to (Draft a reply). Then the open email (with the
earlier messages it quotes), your How You Write profile with a few of your own replies as examples,
and any free times you put in, go to the model you picked for meeting notes (Settings › Voice & Meetings); a
model on your computer keeps them there. AI Assist names that model and shows exactly what it was
sent. How You Write is learnt the first time you agree to it, and again now and then while AI Assist
drafts your replies (Settings › Mail turns that off): up to 40 of your own replies from Mail's Sent
folders and up to 40 of the lines Who spoke marks as yours in recorded meetings, from the last four
months, go to that same model. Only the short profile and a few examples are kept, in
`~/.bridge-ai/mail/voice.json`, which Settings › Mail shows, lets you change and clears. AI Assist's
Find a time reads your calendar on your computer and holds or adds nothing; the times reach a model
only if you put them in a draft. Copy and Open in your mail app hand the draft to you and your mail
app; you send it.

Bots (on as Bridge AI starts, but nothing of them reaches Slack until you make a bot and its app;
Settings › Bots turns them off) answer in Slack through apps you make yourself, in
your own workspace: a connection is one such app, with the name you give it. One shared connection
reaches all your bots (each answer posted with that bot's name and icon, which Slack lets the app do
with its `chat:write.customize` scope), and a bot can have a connection of its own, an app with its
name. Each talks to Slack only from your computer: through Slack's Socket Mode, a connection your
computer opens to `slack.com` and then to the `wss-*.slack.com` address Slack gives it. None of it
goes through Bold Bridge or your relay, and no app of Bold Bridge's is involved. A connection's two
tokens are kept in `~/.bridge-ai/connections/<connection>/slack.json`, readable by you only, never
in your settings, never shown back but by their last four, and never given to an agent or a model;
Disconnect deletes them. (A bot made before connections had its tokens in its own folder; they moved
to a connection of its own, unchanged.) Test this connection asks Slack, with the connection's own
tokens, about the connection (its app, tokens, scopes, channels and you there), on `slack.com`, and
posts a test message in your direct messages with the app, deleted once it's seen. A connection's
card links to its app's pages on `api.slack.com` (its manifest and its settings, or a new app made
from its manifest, the manifest in the link): they open in your browser when you click them, and
Bridge AI sends nothing there itself.

On a shared connection, which bot a question is for is decided on your computer: a bot's own slash
command, the bot you set for that channel, a bot's name at the start, the bot that answered in that
thread, or in a direct message the bot that person asked last. When none of those says, and more
than one bot may answer that person there, AI Assist's model (the one Bridge AI already uses for AI
Assist, which you chose) is sent the question's words and the names and descriptions of those bots,
nothing else, and only one of those bots can come of it; with no model, or when it can't tell, the
person is asked which, with a button for each. The connection keeps a record of where each question
went and why, with who asked and where but not what, in
`~/.bridge-ai/connections/<connection>/routing.jsonl` (its latest thousand), and the bot each person
asked last in a direct message, in `state.json` beside it.

What a bot reads from Slack, and when:
- Slack sends your computer the messages in the conversations the bot is in: its direct messages,
  and every message in a channel it was invited to (Slack sends those for the replies in its
  threads). Bridge AI keeps only a mention of the bot, a direct message to it, and a reply or an
  edit in a thread it answered in; the rest is dropped as it arrives, kept nowhere and sent nowhere.
- When it takes a question from someone it answers, it reads the conversation the question was
  asked in, then and only then: in a thread, that thread's earlier messages (at most 50); at the top
  of a channel, the channel's latest 20 messages and what's pinned there; in a direct message, its
  latest 20. When it goes on in a thread it answered in, only what was said there since. Of those,
  its agent is given only the words of people who may ask that bot (never a guest's, someone's from
  another company, or an integration's); at the top of a channel, only the asker's own and the bot's
  own, and the message a shortcut was used on; for a scheduled post, the channel's latest messages
  from people who may ask it.
- When it connects again after being away (your computer asleep, Bridge AI closed), it reads its
  conversations, and the threads it's answering in, from the last message it saw (three days at
  most) for what was asked meanwhile.
- Besides those, it asks Slack for your workspace's members' names, and whether someone is a guest
  or from another company (to pick who may ask, and to turn away guests and other companies), and
  its channels' names.

A question from someone it doesn't answer goes to no agent: it gets a polite no, or nothing, as you
choose. One from someone it answers goes to an agent on your computer, started read-only with only
the folders you gave the bot (or an empty folder of its own), with the bot's instructions and the
conversation read for it, which it sends, with what it reads in those folders, to its own provider,
as any agent does; none of it is ever sent to the Chief of Staff. What goes to Slack is only what you
send from Needs You, or, with Answer without asking on, an answer from an agent held to the bot's
folders; a short note when a question is passed on to you, or, if you chose it, that it only answers
people you added; and its reactions on a question (👀 while it answers, ✅ once answered).

Each bot keeps a record of everything it sees and does, on your computer only, in
`~/.bridge-ai/bots/<bot>/trace/` (a file a month, readable by you only): each message it took in,
the conversation it read for each question, each run of an agent with the names of the files it
opened, each draft, your edits, what was sent and discarded, its reactions, edits and deletions in its
threads, its settings' changes (and which of your devices each was made on) and its connection. Never
a token. It's kept for a year unless you choose 90 days or always (Settings › Bots › Activity), older
months deleted whole; it's never in usage counts or crash reports; your phone and your other
computers show it in Settings › Bots through their end-to-end encrypted link, which the relay passes
on without being able to read; and Activity exports it only when you ask. A bot's
settings and instructions are in the same folder, `~/.bridge-ai/bots/<bot>/`. Deleting a bot deletes
its settings, its instructions and its own connections' tokens (a shared connection stays, for your
other bots), and keeps its record, to look at and export in Settings › Bots, until the time it's kept
for runs out. Its settings, instructions and memory (never its tokens) wait in Recently Deleted for 30
days, unless you take them out of there sooner; restored, it's paused until you connect it again. If you also delete its activity history, then or later, what people said to it goes from Recently Deleted too and its record keeps only that it was deleted,
when and by whom. An app stays in Slack until you delete it there; so does a bot's own app after you
move it to the shared connection, which deletes its tokens here.

What else a bot sends to Slack, and keeps:
- With "You in Slack" set (Settings › Bots), each draft waiting for you, and each thing it proposes to
  remember, goes to your own direct messages with the bot, with its buttons: the question, who asked
  and where, the draft, the files it read and, for a change, its diff. What you press there, and what
  you write in its Edit box, comes back to your computer through the same Socket Mode connection.
- While its agent answers, Slack's "working" status and Stop button on the question's thread; an
  answer sent without asking is streamed into its thread. Its Home tab in Slack says whose bot it is,
  that it answers from Bridge AI on your computer, and whether it's online, paused or offline.
- A file attached to a question is downloaded from the address Slack gives for it (on
  `files.slack.com`), with the bot's token, into `~/.bridge-ai/front-desk/files/` for its agent to
  read, and deleted once the question is done. A file its answer sends back (a chart or a table it
  made, or a file in the folders it reads, such as a PDF, as it is), and a long answer as a file, go
  up to the address Slack gives for each upload; until they're sent they're kept in
  `~/.bridge-ai/front-desk/out/`. A file from its folders goes only from the folders you gave it (and
  only while each still leads where it did when you picked it: one that leads somewhere else since,
  through a link, isn't read until you say Keep reading it), never a hidden one, one reached through
  a link, one whose name says it holds keys, passwords or credentials, or one that looks like it
  holds a key, a password or a token. It sends documents and pictures (PDFs, Word, Excel and PowerPoint files,
  pictures, CSV, text and Markdown); data and config files (JSON, YAML, XML, HTML) only once you turn
  on "Data and config files too" (Settings › Bots). Whoever gets the answer gets the whole file, so
  an answer with a file from its folders waits for you in Needs You, which says where the file is
  from, even when it answers without asking, unless you change Send Files From Its Folders Without
  Asking: to people you named, in a direct message with them; or to everyone who may ask, in a direct
  message or a private channel where everyone may ask it (Slack is asked who's in it: no guest, no
  one from another organization), since everyone in that channel gets the file. Never without asking
  in a public channel.
- In a channel you pick for it to answer without a mention, Bridge AI keeps the top-level messages
  of the people who may ask it; everyone else's are dropped as they arrive, as in any channel.

What a bot remembers is kept in `~/.bridge-ai/bots/<bot>/memory.json`, readable by you only: notes
about the bot itself, a channel or a person, each from its answers, your edits to its drafts or
someone telling it "remember that…", and each kept only once you keep it (unless you chose straight
away). Settings › Bots › Memory shows, edits and deletes every one; only kept ones go with a question
to its agent, and only the bot's, that channel's and that person's. Someone who says "!forget me" has
what it remembers about them and learned from what they said deleted (from Recently Deleted too),
their words in its record blanked, with the names of the files they sent (each replaced by a hash,
so the record still shows it wasn't changed otherwise), and the kept transcripts of conversations
they were in deleted, with every other copy of those conversations Bridge AI keeps (what went into the
agent's terminal, what it was asked and said, its line among the closed agents). The
copies of other people's conversations whose agent had read what they said, or was given what it had
learned from them, go too. What it noted for someone else isn't deleted by a guess. A note stays in use only
when somebody else told it that in so many words, when you wrote it, or when it was made in an answer whose
agent had been given nothing from them, nor anything that may be: not in the conversation, not from what the
bot remembers or its earlier answers, and not from another bot. (A file it had written for them, and read
for somebody else since, isn't followed.) Any other is set aside and given to no agent
until you've looked at it in Settings › Bots › Memory or in To Keep, one by one or all of one person's at once
(what you wrote yourself stays in use meanwhile). They're told how many, never what, and hear "Done" only when
nothing of that waits for you. The bot's own answers that had some of it stay in its record, and are given to
no agent again, whatever you keep of what was noted in them. An answer you haven't sent yet that may repeat
them says so, isn't sent before you've been told to look at it, and they hear that it waits. A note with their
name in it, or their first name with a capital (an everyday word aside), or their id on the platform, waits for
you too; as a name can be any word, they're told which name was looked for, not whether there was one. The
other bots it had passed some of it on to are named to them, to say it there. What somebody else said too
stays, as theirs. Once you delete one that waits, or change it, its lines in the record and the copies of answers it was given to go as well. Your corrections of what it had
answered them wait in Recently Deleted for 30 days, without what they had asked, and so does anything you
had deleted that may be about them; they're told that too, and about notes older than its record, or a
memory file that can't be read, where nobody can tell. For a scheduled post, its
record says whose messages it had read, by id, and which of the bot's own posts, so its copies go too; for one
from an older version, which doesn't say, they're told its copies may be left. That they asked, and when,
stays with the bot when that month of its record is deleted for its age, so what they'd said before isn't
given to its agents again. A command counts only when someone says it to that bot
themselves, never when another bot or a scheduled post does.
What it was answering them stops first; an answer to someone else that had read what they said goes on, and its copies go
once it's finished. It doesn't read what they said before again while its record is kept. That they
asked something, and when, what the bot answered and the files it made stay in the record; another bot
that has what they said, passed on with a question they asked or joined, keeps its own record, and
they're told which, and whether to say it to that bot too or to ask you. What you kept as your own in
Pointers stays, and they're told. Deleting a deleted bot's activity history deletes the record and those
copies for everyone. A copy from an older version that can't be told from your own agents' is left, and
they, or you, are told so. If Bridge AI is stopped part way, it goes on when it starts again. Either way the answering agent's own log of
the conversation (Claude Code's in `~/.claude`, Codex's in `~/.codex`) is that agent's and stays:
Bridge AI says so and doesn't delete it.

Each answering agent's whole conversation is kept beside its record (`trace/runs/`), and each change's
diff (`trace/changes/`), readable by you only, gzipped once they're a month old, and deleted with
their month. A brief too long for this computer's command line (Windows) is written to a file in
`~/.bridge-ai/front-desk/briefs/` for its agent to read, and deleted with the question.

If you let a bot make changes (Settings › Bots › Changes, for the people you named), its agent edits
only its own copy of the repository, a git worktree in `~/.bridge-ai/front-desk/changes/`. Bridge AI
commits what it changed with your git name, pushes that branch (`bot/<bot>/<thread>`, and only that
branch) to the repository's own remote, and opens a draft pull request there with your own GitHub CLI
(`gh`) sign-in: the branch, the commit and the pull request (with the question and the answer in its
description) are then on GitHub, as any pull request you open is. It never merges and never pushes to
your default branch. With Suggest, none of that happens until you approve the diff.

If you let a bot edit files in its folders (Settings › Bots › Changes › Edits Files in Its Folders),
its agent edits only a copy of the folders you picked for it, in `~/.bridge-ai/front-desk/writes/`
(deleted when it's done), with no commands and no network. Bridge AI takes what changed there and
makes it in your folders itself, on your computer: at once when everyone whose words it worked from
is you or someone you listed, and otherwise once you approve it, from Needs You or your direct
messages. What waits for you is shown there with its diff, all of it before you approve; where it
was asked, only how many files it changes is said until then. Each change, and the files before and after it, are kept with the bot's
record in `~/.bridge-ai/bots/<bot>/writes/`, readable by you only, for Undo, and deleted with its
record. A request to such a bot may be read first by AI Assist's model, if you have one, to say
whether it looks odd; it goes nowhere else for that.

A bot's file (Settings › Bots › Export, or `bridge-ai bots export`) holds its instructions, the
settings you gave it (with the Slack names and ids of the people who may ask) and what it remembers,
never its tokens; it goes where you save it. A scheduled post is a routine in
`~/.bridge-ai/routines.json`, its words put to the bot as from you. Bridge AI's health check, asked
on the computer it runs on (the Docker image's), lists each bot's name and whether it's connected.
A bot can also answer in Discord and in Microsoft Teams, each through a connection there (one shared
by your bots, or one of the bot's own), an app you make there yourself, its secrets kept in the
connection's folder (`discord.json`, `teams.json`), readable by you only, never in your settings, a
log or its record, and never given to an agent or a model. Neither goes through Bold Bridge or your
relay. On a shared Discord connection, an answer goes through a webhook the app makes in that channel
(with Discord's Manage Webhooks permission, which its invite link asks for), posted with the bot's
name and picture; the webhook's token is kept with the app's. Where it can't make one, and in direct
messages, an answer starts with the bot's name. In Teams an app has one name, so on a shared
connection each answer starts with the bot's name.
- Discord: the bot connects from your computer to Discord's Gateway, through `discord.com` and then
  the `gateway.discord.gg` address Discord gives it, as Slack's Socket Mode does; nothing reaches
  your computer from the internet. Discord sends it the messages in the servers it was added to and
  its direct messages (its Message Content intent, which you turn on in Discord, is what lets it
  read their words). Bridge AI keeps only a mention of the bot, a direct message to it, a reply to
  one of its messages, and a message or an edit in a thread it answered in; the rest is dropped as
  it arrives. For a question it answers, it reads the conversation as it does in Slack (a thread's
  earlier messages, at most 50; a channel's latest 20 and what's pinned; a direct message's latest
  20); after being away, what was put to it in the last three days; and your server's members'
  names, and whether someone is a member, a guest or still to pass its screening, to pick who may
  ask and to turn the rest away.
- Microsoft Teams reaches a bot only from the internet, so the bot listens on your computer
  (`127.0.0.1`, a port of its own) at one address, with nothing else of Bridge AI behind it, and you
  make that address reachable with a tunnel of your own (Cloudflare Tunnel, or Microsoft's dev
  tunnels). Teams sends each message there, signed: Bridge AI checks the signature against the keys
  Microsoft publishes at `login.botframework.com` before it does anything with a message, and turns
  away any that fails. To reply, the bot signs in to Microsoft Entra ID (`login.microsoftonline.com`)
  with its app ID and client secret, the only place the secret goes, and posts to the Teams address
  the message came from, only if it's Microsoft's. Its Teams app asks to be sent the messages of a
  channel or chat it's added to, for the replies in its threads: Bridge AI keeps them in memory only
  (the last 50 in each conversation, for three days, gone when Bridge AI closes), as a question's
  context, and takes in only a mention of the bot, a message in a chat with it, and a reply or an
  edit in a thread it answered in. It asks Teams for the members of the teams and chats it's in, and
  whether someone is a guest or from another organization, to pick who may ask and to turn the rest
  away. Checking your tunnel asks its address for an answer only this computer gives.
What goes to Discord or Teams, for a question asked there, is what goes to Slack for one asked in
Slack: what you send, the answers you let it send without asking, its short notes, what it remembers
about someone (sent only to them, in a direct message, when they ask), a post you scheduled for a
channel there, and in Discord its reactions (Teams has none for bots: it shows that the bot is typing
instead). Slack's own stay in Slack: drafts in your Slack direct messages with their buttons, its
working status and Stop, streamed answers and files. A file sent with a question in Discord or Teams
is named in its record, never downloaded or read. Its record says which of them each question came
from, and keeps people and channels there by their Discord or Teams ids. Disconnect, under
Connections, deletes a Discord token or a Teams app's secret from your computer.

Files shows your agents' folders, and only the other folders you add to it yourself (Places, with
the folder picker); it keeps each place's path in `~/.bridge-ai/places.json`, not what's in it, and
looks in none of them until you open it. A file you copy to another of your computers, or send from
your phone, goes end-to-end encrypted over the same link as everything else (the relay sees only
how much goes), and lands only in the folder you pick on the computer it goes to.

**AI File Map** (Studio's File Map button, or `⌘K` › Manage AI File Map) reads only the folders you
add to it: each file's name and up to 64 KB of its words, kept in `~/.bridge-ai/filemap-index.json`,
readable only by you, until you remove the folder. It leaves out saved mail, your keys' folders and
files (`.ssh`, `.aws`, `.env`, `*.pem` and the like), a cloud drive's files that are only stand-ins
(found by name, never downloaded), and, from a folder above them, other apps' own folders (your
Library on a Mac, AppData on Windows, snaps, Flatpak apps, caches and the Trash on Linux), cloud
drives and folders macOS hasn't asked about; the panel names what it left out. The index stays on your
computer, but your models aren't kept from it: Chief of Staff can search it, so the names and short
passages of the files it finds reach the model Chief of Staff runs on, as anything else it reads
does, and the panel says which. Your phone and your other computers search it over the same
end-to-end encrypted link as everything else. An AI app using Bridge AI as an MCP Server finds only
the documents in your Places, by their `bridge://` addresses, never a local path.

With Remote Screen and Preview on (off until you turn it on, at each computer itself, in Settings ›
Devices & Access › Remote Access), one of your devices can see another computer's screen and the
apps its agents serve there, and control it once you turn that on at that computer. Only devices paired with it can, over the same link as
everything else. The screen goes straight between the two devices where the network allows it
(WebRTC, encrypted end to end), each finding its own public address by asking Cloudflare's STUN
server, `stun.cloudflare.com`, which sees that address and nothing else; where it doesn't, it goes as
pictures over the end-to-end encrypted link, so the relay sees only how big each one is. What the two
devices say to set that up, what you press and type while you control it, and the clipboard text
you send either way go over that link too. A project's app goes over it to an address of its own on
127.0.0.1 of the computer looking (only an app an agent's terminal started, never Bridge AI itself), or
on a phone as pictures of it drawn on the computer that runs it. None of it goes to the project. The
computer being seen shows that it is, and keeps who looked, from which device, at what, when, for
how long, whether they controlled it and how it came (the last 200), and each one it turned away and
why (the last 100) in `~/.bridge-ai/remote.json`, readable by you only, shown in Settings. A Remote Access Password,
when you set one at that computer, is kept there only as a salted scrypt hash in that same file: the
password you type on the device looking goes to that computer over the end-to-end encrypted link to
be checked, and is never kept, logged or sent anywhere else. On a Mac, macOS asks about Screen
Recording for Bridge AI the first time one of your devices looks, and about Accessibility for
it when you turn control on; never when you install. Bridge AI never turns either off. On a Mac
the screen is made into video (H.264) by the Mac's own encoder, on that computer, before it goes over
the encrypted link, and isn't kept. While a session lasts, the device looking can ask for a small still of each of
that computer's screens, to pick one; they go over the same encrypted link and aren't kept. Unless
you turn it off at that computer, your other devices are told when a session starts, when control is
taken and when Ask Here First is waiting: a notification to the devices that get that computer's
notifications (and, through each of your linked computers, to theirs), naming the computer and the
device, and a card in each open Bridge AI window. Your linked computers hear who is viewing which of
your computers and since when (never what's on the screen), keep it in memory while it lasts, and
pass Stop or Block This Device back to that computer, which does it. Each notification, and how many
of your devices it reached, is kept with that session's record.

An agent you give a computer's screen to with `@screen` (part of Remote Screen and Preview) sees
that screen only while it works on that one task, and only as the screenshots it asks for: a still
of one screen, at most 1280 x 800, taken on that computer and handed to the agent there, never sent
anywhere else by Bridge AI, never written to disk by Bridge AI, and not kept by it after it's handed
over. The agent sends each screenshot to its model provider (Anthropic for Claude Code, OpenAI for
Codex) as it does any picture you give it, and its own program keeps it in that conversation's
history on your computer, as it keeps the rest of the conversation. What it presses and types there
goes through the same input as control from one of your devices, on that computer only. Bridge AI
keeps a line for it in Screen Activity (`~/.bridge-ai/remote.json`): which agent, what the task was
(the first words of your message), who gave it the screen from which device, which screens it saw,
how many screenshots it took and how much it pressed, when, for how long and how it ended; never
what was on the screen nor what it typed. Your devices are told as for a session, with which agent
and what for. The screen tools of each agent Bridge AI starts carry a key of that agent's own, in
`~/.bridge-ai/screen-use/`, readable by you only: while it has the screen, a random one for that
grant alone, no use once it ends; the file goes once that agent is gone. A program running as you
can read that file while a grant lasts, as it can Bridge AI's own key. On a Mac, a program an agent
starts runs with the permissions macOS gave Bridge AI, as a program you start in Terminal runs with
Terminal's, and Screen Recording, Accessibility and Input Monitoring aren't among them: they're Bridge
AI Screen's, the helper app inside Bridge AI that sees the screen and presses keys for Bridge AI's
own features only. So `@screen` is the only way an agent sees or uses the screen. Bridge AI clears
what was allowed to it itself before (the first time this version runs), and again if one is turned
on for it later.

Studio, in the sidebar, also shows your home folder, your cloud drives and this computer's drives,
read-only, to you and to your own linked computers and paired phones over that same encrypted link. Bridge AI's own folder and your keys' folders (`~/.ssh`,
`~/.gnupg`, Keychains) are never shown, and on a Mac, Desktop, Documents, Downloads and iCloud Drive
aren't read until you open one. AI Assist in an agent's Files and in Studio's folders looks at the folder you ask it about on your computer,
and reads a file's contents only to tell whether two files of the same size are the same; nothing
about it leaves the computer unless you choose Suggest how to organize it, which sends that folder's file and folder
names, sizes and dates (never what's in a file) to the model you pick for it, and says which model
and where it runs first. A model on your computer keeps them there.

AI Assist's Sign this (Sign PDFs, in Studio) keeps the
signatures and initials you draw in `~/.bridge-ai/studio/signatures`, readable by you only and
encrypted (AES-256-GCM) with a key the desktop app keeps in your computer's keychain (the Mac's
Keychain, Windows' DPAPI, a Linux secret service) and gives only to the server it starts; a server
started without the app keeps a key file beside them, readable by you only, and Settings › Studio
says so. That keeps them from a copy of the folder read anywhere else; programs running as you are
kept from them by Bridge AI itself, which uses them only in its own windows and your phones
(SECURITY.md says how far that goes). They're never sent to a model, a bot, an MCP client, a Share Link or a crash report,
and removing one deletes it from the disk. Back Up & Move carries them only when you tick them and
confirm it's you (Touch ID, your password or Windows Hello, or your signing PIN where the computer has none of these), inside its own sealed file or encrypted link. Signing on the trackpad reads
where your finger is on it only while the pad is listening, on your computer. Sign on Phone sends
the request to your own phones paired with this computer through your relay (and a notification to
them), and what you draw there comes back the same way, end-to-end encrypted. Ask Before Signing asks
macOS for Touch ID or your password (or Windows Hello) on your computer; Bridge AI only learns
whether you confirmed, and keeps your signing PIN as a salted hash. Each signing is noted in the
document's versions, on your computer: which of your devices, how it was confirmed, the places, the
time and the fingerprints (SHA-256) of the original and the signed copy; the signed copy itself
isn't copied into Bridge AI's data folder, wherever it's moved. A signed copy carries a mark in its
own information (BridgeAISigned) that says it is one. A PDF you sign is read on your computer to find where to sign. Only when you press Explain it does the
PDF's text go to the model you pick, as any other request to that model does (one on your computer
keeps it there); a scan with no text in it is read on a Mac first, on your computer. The signed copy
is a new file in a `_signed` folder beside the PDF, and the PDF itself isn't changed.

The calendar reads macOS Calendar on your computer, once you allow it: each event's title, time,
place and calendar (and that calendar's colour), who's invited (their names and addresses), who
organised it, your answer to it, and its notes, from which it keeps the join link, a short agenda
and the files the invite links to. It only reads: Bridge AI never adds, changes, deletes or answers
an event. How you have it shown (the day your week starts, your working hours, the calendars you
hide) is kept in `~/.bridge-ai/config.json`.

AI Assist's Prepare for this meeting, before a meeting with other people, puts together what's
already on your computer: who's coming and which of them are in your recorded meetings, the summary
and the action items still open from the last meeting like it, the invite's agenda and files, and on
a Mac your mail with them from Mail's own index (the last ten days' subjects, senders and Mail's
short previews, read-only). When it suggests goals and questions (when you ask, or by itself fifteen
minutes before, unless you turn that off in Settings › Voice & Meetings), all of that goes to the model that
writes your meeting notes, as your meeting notes do: a model on your computer keeps it there; any
other gets it. What it suggests is kept in `~/.bridge-ai/cache/meeting-prep.json` until two days
after the meeting.

Notes you write before a meeting, from its calendar entry, are kept in `~/.bridge-ai/meeting-early/`
until it's recorded, and your templates in `~/.bridge-ai/meeting-templates.json`. Once a meeting's
notes are written, your own notes and its transcript go to the model that writes your meeting notes
to fill your notes in (a model on your computer keeps them there; any other gets them), and what
comes back is kept in the meeting's folder (`filled.json`), with earlier versions of your notes, its
summary and the filled-in notes (`versions/`). Draft the follow-up sends the meeting's summary and
your notes, with your How You Write profile when you have one, to that same model; the draft is kept
in the meeting's folder (`followup.json`). Nothing is sent from Bridge AI: Open in your mail app
opens a new message there for you to send.

A meeting's Smart Summary is written only when you ask for it (Write, on its Smart Summary view, or
a meeting picked for one across several): its transcript, its summary, your notes, and for each
picture of the screen or pasted one, its time, your note on it and the words read from it (never
the picture itself) go to the model that writes your meeting notes (a model on your computer keeps
them there; any other gets them). What comes back is kept in the meeting's folder (`smart.json`),
with your changes to it. One across several meetings or a folder sends each meeting's own Smart
Summary, not its transcript, to that model, and is kept in `~/.bridge-ai/meeting-smart/`. Word
files and PDFs of your meetings are made on your computer (or on the phone you saved one from),
never by a service, and kept beside your notes or on that phone.

On a Mac, your own to-dos from a meeting can go to Apple Reminders, in the list you pick, once you
say yes (macOS asks too, the first time). Each one's words, its due date, and the meeting's name and
day go into Reminders on your Mac, and from there wherever your Reminders sync (your iCloud, if you
use it), as anything in Reminders does: Bridge AI sends them nowhere itself. Bridge AI reads back
only the reminders it added, to tick them off here when you tick them there. Planning your day adds
an alarm to each one, at the time it's placed; nothing is written to your calendar. Which list, and
whether they go by themselves, is kept in `~/.bridge-ai/config.json`.

With Answers in AI Assist on (off until you turn it on, in Settings › Meetings & Voice › Meetings), while a meeting records
with AI Assist on, the questions asked since AI Assist last looked go to the model that writes your
meeting notes, with what AI Assist reads already and parts of the past meetings they may be about
(their summaries and your notes, or the lines of their transcripts with the question's words): a
model on your computer keeps them there; any other gets them. Only once you've saved a Perplexity
key in Settings › Model Providers is a question looked up on the web, and only one the model
answered from its own knowledge and says depends on facts that change: the question alone, in a
sentence of its own, goes to Perplexity, never the transcript, your notes, your files or the
meeting's name. The answers are kept in the meeting's folder (`assist.json`), and one you keep goes
in your notes.

A meeting's live board (Live Meeting Board, a beta feature, off until you turn it on; then the board
itself is off until you turn it on in a meeting, or in Settings › Meetings & Voice › Meetings for
every meeting) sends, while the meeting records, about once a minute, what's been said since and
what's on the board to the model that writes your meeting notes: a model on your computer keeps it
there; any other gets it. The board is a whiteboard in `~/.bridge-ai/boards`, and what was
put on it is noted in the meeting's folder (`board.json`).

If you run Bridge AI on a server or in Docker, all of this applies to that machine instead of your
computer.

### Your own time

Insights uses a record of when you were in Bridge AI, kept on your computer, on unless you turn it off:
it's how it tells what your agents did while you were away. While you're using Bridge AI (a key, a click or a scroll in the last two
minutes), its page tells the computer it shows, once a minute, which part of Bridge AI you're in and
which agent you're on. That computer keeps, for each five minutes, which of them you were there, from
where (that computer, a phone, or another of your computers), the part, the agent's project folder and
its space; and for each day how many messages you typed, how many of those were long, how many
answers you gave agents, how many agents you started, and how often and how long Computer Use used
the screen. It never keeps what you typed or said, a title, a file's name or an address. While an agent
has your computer's screen and nobody has been at it lately, nothing done there is counted as yours.

What's kept, all in `~/.bridge-ai` and readable by your user account only:

- `insights/mytime.json`: that record, for the last 45 days you used Bridge AI.
- `insights/weeks.json`: each week that's over, as totals, until you delete them. Hours by day, project
  folder, space, tool, part and device; how many messages, answers and agents started, by device; how
  long agents waited for you, by project folder, and how often they asked; how long they worked while
  you were away, with when the longest stretch began and how many worked at once; how many commits, pull
  requests and changed files they finished, and how often you stopped them or turned down what they
  asked to do, by day and by project folder; how many action items were open; and your meetings', dictations' and Computer Use's counts and time.
- `insights/yours.json`: what you keep an eye on, the suggestions you put away and how Time Saved is
  worked out.
- `insights/story.json`, `insights/notes.json` and `insights/writing.json`: the last report you had written,
  with the lines of yours it quotes and the models that wrote it; a short note on each conversation of the last
  30 days it read, so it isn't read again; and whether it's brought up to date each week, with why the last try
  failed. Where some of your spaces stay on an account of their own, that account's are in a folder of its own,
  `insights/sides/`. A conversation or a meeting you delete is gone from the report and the notes when Insights
  next looks.
  A write-up from before there was a report (`report-you.json`, `report.json`) is deleted when your first
  report is written.
- `activity.json` (the agents Bridge AI ran) and `insights/sessions.json` (the numbers read from your
  agents' own logs) say in which five minutes each agent worked, and in which you wrote to it, stopped it
  or turned down what it asked to do. `insights/sessions.json`, and the sessions in
  `insights/stats.json`, also have what each one finished: a commit's short number, and a code in place
  of each pull request's address and each changed file's name, so the same one isn't counted twice. The
  first three messages you sent each agent and the latest, shortened, are kept with them, to name a
  conversation by; one with a key or a password Bridge AI recognizes isn't. They're there whether this record is on or off:
  Usage's split by account and the last 30 days use them.
- `insights/stats.json` (the last 30 days' numbers and the sessions they're from, with their project
  folders) and `insights/usage-claude.json`, `usage-codex.json`, `usage-30-claude.json` and
  `usage-30-codex.json` (tokens and cost by day, project folder and model, for up to a year) are those
  numbers as they were last worked out, so Usage and Insights open at once. A day stays in the first two
  usage files for a year, also after Claude Code or Codex clears that day's logs. No words of yours or
  theirs are in the usage files, and they're there whether this record is on or off too.
- `insights/findings.json` and `insights/acted.json`: what Insights found last, and the rules you saved from
  it. For these, Insights keeps some words from your agents' logs, in the two session files above too: what
  you told an agent that reads as a standing rule, questions it stopped to ask with your answers, lines of
  errors, and the names of files it had conflicts in. One with a key or a password Bridge AI recognizes isn't kept. They're kept on your
  computer only while this record is on, and are never in usage stats, crash reports, reports you send or a
  picture you share.

Bridge AI's API gives the record, the weeks, what you keep an eye on, what Insights found and the report to
Bridge AI's own pages only: not to your agents, the Chief of Staff or a program with the
API key. That is what Bridge AI gives out. The files themselves are ordinary files of yours, so a program running as
you on that computer, an agent among them, can open them as it can your other files. And a program
running as you on a computer you've linked to it could read what the page shows, by posing as Bridge
AI's page there.

You can turn the record off from any page of Bridge AI on that computer, a browser tab too, or from your
phone, at any time. Turning it on, deleting it, Keep an Eye on This and Remember This are taken only in the
Bridge AI app on that computer or from a phone it keeps: not from a browser tab, another computer or a
program, nor while an agent has the screen and nobody has been at it lately. So are having the report written
and turning each week on. Where Bridge AI runs with no
app (`npm start`, the command line or Docker), its page in your browser does all of it.

It isn't part of the usage stats or crash reports, and Back Up & Move doesn't take it. Your paired phone,
and Bridge AI on another of your computers while it shows this one, get it over the same encrypted link
as everything else. Your linked computers also ask each other for one thing, and show what they get:
their agents' hours and number of sessions in a week, the hours by tool, and the names of the projects
they were most in, with their hours.

It stays on your own computers unless you press one of these:

- **Write the Full Report** gives the model you pick a little of each conversation of the last 30 days (up to
  a few of your messages, with the agent's answer before each, cut short), then the notes on them, what
  Insights found, the names of your projects and files, the rules and notes those projects have already, and
  the last 40 meetings' names, days and first action items, without who was in them. Keys and passwords Bridge
  AI recognizes are taken out first: a message with one in it is left out whole. It can't recognize every one.
  What Bridge AI itself asked for a bot, a routine, the Chief of Staff or one of its helpers isn't read, nor
  your chats in Bridge AI.
  - **Which model.** The one you pick writes it, and a small one takes the notes: the same provider's, or your
    own for short work. The page says both, and which company or account they go through, before you press
    Write It. A model on your computer sends nothing anywhere. (One of Ollama's cloud models isn't on it, nor is
    an Ollama or LM Studio at another address, and the page says where those run.) Where each runs is kept with
    the report. If that has changed by the next one, by your press or by itself, nothing is sent until you've
    seen where it goes now and said yes again. One that isn't running is said, and nothing goes to another in
    its place. Only models that can do nothing but answer are offered: ones
    on your computer, a provider's by your key, and Claude Code with its tools off.
  - **Which account.** Where some of your spaces stay on an account of their own, their conversations are in a
    report of their own, made on that account and no other, also when it's at its limit. A conversation is
    in one only when it's certain whose it is: by the account it ran on or, for an agent with one sign-in for
    all your spaces (Codex, often; Antigravity, Grok, one of your own), by every space it was ever in, when
    Bridge AI has seen it from its beginning to its end. One that was in spaces or on accounts of both, that
    went on while Bridge AI was closed, or that nothing tells, is in neither, and the page says how many there
    are. Which spaces each conversation was in, the accounts those were on then, and when Bridge AI wasn't
    looking are kept in `activity.json`, by the spaces' names, on your computer.
  - **When that changes.** Put a space on another account, and what was said in it before goes into no report,
    and what's said there from then on into that account's. With no space left on an account of its own,
    there's one report made from everything, on the account new agents start on. The page says what moves, and
    nothing is sent, by your press or each week, until you've looked at it and written the report again.
  - **What's kept elsewhere.** The company behind the model has what it was given, under its own terms, and an
    agent keeps its own log of it, as with anything you ask it (Claude Code's are in `~/.claude`). Delete This
    Record doesn't delete those.
  - **By itself**, nothing is sent, unless you turn on Bring It Up to Date Each Week. That uses the same models
    as the last one. If it fails it's tried again after 1, 3 and 7 days, then not until you do it yourself.
  - What comes back is checked on your computer. A sentence that names a person Bridge AI knows of, or says
    anything about someone's character, health, family, pay or work, isn't shown, nor a rule that has an
    agent push, send something somewhere or use a key, or that lets it do more without asking, nor anything
    with what looks like a web address (a name with a dot in it that doesn't end as a file does), a command,
    something to install or delete, or a password asked for. A name that could be a file's or an address, such
    as `setup.sh`, is shown when it's in the conversation the point is from, and is never a link.

  Your minutes and weeks aren't in any of it.
- **Share Your Week** (Share, in Overview) puts one of your own numbers on the picture only if you tick it.
- **Remember This** keeps one line, the one shown beside it before you press: in that project's memory
  (To Keep first) or in About You, which your agents can read if you share it with them.
- **A button in the report** does what it says with the lines shown: Add keeps the rule in the box, as
  you leave it, in that project's memory or in About You, and one that starts an agent writes its first
  message for you to read before you send it.

Keep a Record of My Time, under More at the foot of Insights › Overview, stops it: nothing more is kept from then on,
nor a week that ends while it's off. Delete This Record, there too, deletes the minutes, the counts,
every week's totals, what you keep an eye on, what Insights found, the words kept for it and the report with
its notes, for good, and turns each week off. Turning the record off deletes those words, the report and its notes too. Your agents' own conversations and
logs, `activity.json`, the numbers in `insights/sessions.json` and `insights/stats.json`, the
`insights/usage-` files, your meetings, your dictations and lines you had remembered aren't touched, and
Insights can still count the last weeks' agents and meetings from them.

If one of these files can't be read, Bridge AI leaves it as it is, says so in Insights › Overview and tries
again. If the record is damaged, it begins again turned off, whatever it was before, and the page says
so; the damaged file is kept beside it until you delete the record.

## Usage stats (on unless you turn them off)

Bridge AI on your computer sends the project anonymous usage stats, to see what to build and fix
and which versions are out there. They're on unless you turn them off. Until you choose, a short
card in the app says so, with a link to this policy: **OK** keeps them on, and **Details** opens
Settings › About & Updates at Privacy, which lists what's sent and what never is beside the switches
that turn usage stats and crash reports off. Neither Details nor leaving the card alone counts as
OK: it stays until you choose. Nothing is sent before that card has been on your screen (counted,
yes, on your computer, and forgotten if you turn them off). A server with no
window of Bridge AI to show it (on its own, or in Docker; a phone shows no card) says so in its log
as it starts instead, and sends once a day has passed since it first did; where a window of Bridge
AI on that computer has opened, nothing goes before the card. After that, **Share
anonymous usage counts** in Settings › About & Updates, beside **Send crash reports by themselves**,
changes it at any time. A choice you've made is kept: a computer that turned them on or off, in
3.22.1 or before, keeps that. `DO_NOT_TRACK=1` or `BRIDGE_TELEMETRY=0` in the environment keeps them
off, and turning them off stops them at once and forgets what was counted and not yet sent. The phone apps and a relay of your own send nothing of the kind; Bridge AI's relay counts its own
use (below).

Two reports go to the project's server, `counts.boldbridge.ai`, run on Cloudflare; its code is
[counts/worker.js](counts/worker.js) in this repo:

- **Once a week**, after the week is over: Bridge AI's version; its update channel (Stable,
  Early Access for betas, or Nightly for nightly builds of main, as picked in Settings › About &
  Updates) and, with Early Access from your Bold Bridge account, that account's id (below; picked
  in Settings, with no code, Early Access names no one); its rollout bucket, a number from 0 to 99
  picked at random once and kept in your settings, which decides how soon a release that goes out
  a few computers at a time reaches yours; your operating system and its
  version (macOS 15.1, Windows 11, Ubuntu 24.04); your chip's family (Apple M2 Pro, Intel Core i7,
  never the exact part); memory and CPU cores, as ranges; how it's installed; its layout; how many
  phones are paired and other computers linked, as counts; which features are on (the agent the
  chief of staff uses, meeting detection, dictation's editing, the local model, your relay's kind,
  the window's language and theme, and the others listed in `shared/telemetry-schema.json`); which
  coding agents are installed, of those on that list (an agent you add yourself in Settings › Agents &
  Models › Agents is never named: its name and command stay on your computer, and one started counts
  only as "other agents started"); how long Bridge AI has been on your computer, on how many days of
  the week it was used, how long it was in use (a window of it in front on that computer, with you
  typing, clicking, scrolling or touching it in the last two minutes; phones aren't counted) and how
  long it was running, as ranges ("1-5 hours"); and the counts of what you used (agents started by
  kind, meetings recorded, dictations, files sent between your computers, notes saved as Markdown
  and synced by Bridge AI Sync in Obsidian, crashes and the rest), as ranges ("2-5"). Among them, the models used: for the answers Bridge AI asks a model for itself (a
  chat, AI Assist, meeting notes, tidying a dictation and the rest), each model's family on the
  list ("claude-sonnet", "gpt-5", "llama"; a model of your own is only "other"), how it was reached
  (an agent's sign-in, a key, a cloud, a model server on your computer, or the local model built
  in) and which part of Bridge AI asked; and for agents, the family of the model each started on or
  was switched to, or that none was picked. Never a model's name, and nothing from a prompt or an
  answer. And amounts, each as a range: the tokens Claude Code and Codex used for Bridge AI ("1-10M":
  read from their own logs on your computer, only for the conversations Bridge AI ran and while it
  ran them), the tokens in the answers Bridge AI got from a model itself, the hours of meetings
  recorded, how many words were dictated (never the words), and how long it was in use in each part
  of Bridge AI (Home, an agent, the chief of staff, Meetings, Dictations, Studio, Today, Mail,
  Calendar, Usage, Bots, Settings), as the part you last typed, clicked or scrolled in; the tokens
  by the vendor of the model (Anthropic, OpenAI, Google, xAI, open-weight models, other), and the
  minutes of speech turned into text by each engine (Parakeet or Whisper on your computer, the
  Mac's own, or a service such as Deepgram), the hours it ran with the computer on battery, and the
  most memory its own processes held at once that week ("2-4 GB"; Settings › About & Updates ›
  What Bridge AI Uses measures it on your computer). The tokens, hours, words and minutes of speech also go
  as numbers rounded to two significant figures (3,417,882 tokens as 3,400,000), so the project can
  see totals: the server only adds each to that week's total for its name and keeps nothing else of
  it. Among the counts are also: what didn't work, by its cause, a fixed name on the public list
  such as `fail.speech.memory` or `fail.update.download` (dictation, meetings, agents, models,
  updates, the phone link and relay, Computer Use, the calendar, permissions and Bridge AI starting: an agent
  that couldn't start because it wasn't installed or needed signing in, an answer refused for its
  key, at a limit or too slow, the speech engine out of memory, an update that couldn't download),
  never its error's words or what it was about, an agent stopping at its plan's
  limit and agents moved to another account, how often an agent needed you and how fast it was
  answered (within a minute, ten, an hour, or later) and whether on this computer or a phone, what
  was done from a phone (visits, approvals, messages, agents started; counted by this computer, the
  phone apps still send nothing), how often Bridge AI's card or menu in the menu bar was opened and what was
  picked in it, by kind (Join, Take notes, Ask, Needs You and the like; never which meeting or
  agent), whether AI Assist's suggestions were kept or dismissed, bots'
  answers by platform and whether you approved, edited or turned them down, and first times on this
  computer (the first agent, meeting, dictation, phone paired, Chief of Staff, Studio file, bot
  answer), each counted once, and how often the models Bridge AI runs on your computer let go of
  their memory when idle or because you asked. And how many of the last four weeks Bridge AI was used (1 to 4): your
  computer keeps the weeks it was used to say so, and never sends them.
- **Once a day**, after the day is over: the version it ran, the one it updated from that day if it
  did, its update channel, rollout bucket and account's id as above, the operating system and
  how it's installed, how many times it started (a range), whether something crashed, and how long
  it was in use that day, as a range ("15-30 minutes").
- **Once, a couple of minutes after Bridge AI first runs on a computer**: that there's a new
  install, the day it was installed, its version and update channel, the operating system, the
  chip and how it's installed. It goes only once you've turned usage stats on.

Neither has your name (with Early Access from your Bold Bridge account, that account's id goes
with them), an ID for your computer (a random number new with each report lets the
server count a report once; the rollout bucket is shared with about one computer in a hundred), a
file, folder, project, repo or branch name, anything you typed or said, anything from your agents,
an email address, a host name, or an exact time. The full list of
what can be sent, with every value it can take, is `shared/telemetry-schema.json`; adding to it is
a public change. **See exactly what would be sent** shows the next report as it would go, and a
copy of each report sent is kept in `~/.bridge-ai/telemetry/sent`.

The server sees your IP address when a report arrives, as any website does; it doesn't read or
store it, and its logs are off. It keeps only totals: how many reports said each thing (a version, a
system, a feature on, a count's range), the week's sum of each number sent as a total and how many
reports sent one, each answer counted on its own rather than together (the
update channel, tester and rollout bucket are kept with the version, and with whether it crashed
that day, and nothing else), never a report as it came, and each report's random number for ten weeks, so one sent twice counts once.
Because reports carry no ID, one already sent can't be found again to delete. If the project stops
collecting, Bridge AI turns them off and says so.

When you add a key for a cloud agent (Cursor, GitHub Copilot, Jules or Claude), Bridge AI on your
computer talks to that provider with your key: to list your repos, start the agents you ask for,
check on them and send your follow-ups. The key stays on your computer, in `~/.bridge-ai`, readable
only by you, and isn't given to the agents Bridge AI starts there. Your code and what the agent does
with it are under that provider's terms. If you give Claude a GitHub token, it goes to Anthropic
with each task so the agent can reach your repo. "Use my GitHub CLI sign-in" reads the GitHub CLI's
token once, when you click it.

## Crash reports (on unless you turn them off)

When something in Bridge AI crashes, its report (the same text **Report on GitHub** shows you: what
crashed, the error and where in Bridge AI's code, its version and update channel (with Early
Access from your Bold Bridge account, that account's id), your system, the settings that change how it runs, and
the last lines of its log, with your name, your projects', computers' and bots' names,
folders, emails, keys and network addresses taken out on your computer) can go to the project, to
help fix it. A report that goes by itself, which no one reads first, has the error itself and the
window's errors before it only as codes (what kind of error, codes such as ENOENT, and the places
in Bridge AI's code it came from), never their words. That happens by itself unless you turn off **Send crash reports by themselves** in
Settings › About & Updates (where **Details** on the card that says usage stats are on takes you),
and never before that card has been on your screen (or, on a server with no window, a day
after its log said so, as for usage stats above); with it off, only when you click **Send
to Bold Bridge** on a crash's report after reading and changing it as you like. By themselves, at
most five go in a day, and the same crash once. `DO_NOT_TRACK=1` or `BRIDGE_TELEMETRY=0` keeps it off, and there's nothing to
send to while the project has no crash server.

Reports go to `crashes.boldbridge.ai`, the same server as the usage counts
([counts/worker.js](counts/worker.js)), which takes out what it can again (emails, keys, home
folders, addresses), keeps each report for 90 days with the day it arrived, and groups reports of the
same crash. It doesn't read or store your IP address, and its logs are off. A report has no ID for
you or your computer, so one already sent can't be found again to delete. A copy of each report sent
is kept in `~/.bridge-ai/telemetry/crashes`, and Settings lists them. If the project stops
collecting, Bridge AI turns crash reports off and says so.

**What the desktop app knew.** A report of the desktop app's window or graphics process going away,
or of its server ending by itself, also has a few lines of codes about the app at that moment, made
only from a list of what can't say anything about you
([shared/crashcontext.js](shared/crashcontext.js)): whether it was quitting or restarting, and who
started that (you, with its own Quit, Quit and Stop Agents or the menu bar's Quit; the system or
another program asking it to quit, as System Settings' Quit & Reopen, the Dock's Quit or a signal
do; the computer shutting down, restarting or logging out; an update's installer; Restart Bridge AI;
or another of your devices); how its last run ended; how long it had been open, and how long after
the last run ended it started (to the second under a minute, then in whole minutes, hours or days);
how many times it started in the last ten minutes; what the exit code says; the graphics features
Chromium reports and the graphics chip's vendor and device ids (the same on every computer with that
chip, never a serial number); how many times the graphics process went away in that run; whether a
window was showing and in front, and whether it came back; and what Bridge AI last asked to be
allowed in the ten minutes before (Screen Recording, Accessibility, Input Monitoring, the
microphone, notifications, or the part of System Settings its tile pointed to: Full Disk Access,
Files and Folders, Calendars, Automation or System Audio Recording), and how long before.
**Report on GitHub** shows them as they go, and the crash server keeps those lines only in those
shapes, whatever was sent.

To count its starts and say how the last run ended, the desktop app keeps
`~/.bridge-ai/cache/starts.json`: the times it started in the last ten minutes (50 at most), and
how and when its last run ended. It's kept with usage stats and crash reports off too, on this
computer only, and nothing in it goes anywhere but as those lines of a crash report.

A window or graphics process going away is written down at once and looked at again five seconds
later. If by then Bridge AI was quitting or restarting, or the computer had said in the minute
before that it was shutting down, restarting or logging out, it was part of that: it isn't a crash,
and it's taken back, so it's neither reported nor kept. If Bridge AI itself ended in those seconds
without quitting, it's kept, and reported once Bridge AI is open again. The graphics process
restarting itself after its graphics chip's work was lost, with the window drawing again, is counted
and sent (with crash reports on) like any crash, but no card shows for it: you saw a flicker at
most.

**Report this.** Beside an error Bridge AI shows you, **Report this** shows, right there, all of a
report that would go. It's made only from what's known to say nothing about you: what kind of
failure it was (its cause, as the public list names it), Bridge AI's version and update channel,
your system and chip, and, for each time it happened in the last ten minutes, its codes: where in
Bridge AI it was asked (the route as the code names it, such as `POST /api/meetings/:id/merge`, never
the address), the HTTP status, error codes such as `ENOENT` or `SIGSEGV`, an exit code, Node's or
Electron's version, what kind of failure it was in Bridge AI's own fixed words ("the disk is full"),
and up to three places in Bridge AI's own code. The error's own words never go, nor what a program
wrote, a file's or folder's name, a meeting's title or anything you or an agent said: those can't be
told apart from what's personal, so they're left out, not cleaned. Nothing goes until you click
**Send**, which sends exactly that to the same server as crash reports; the server keeps only those
lines and codes, with the cause's words from the public list as its title, whatever was sent. It's
your click, so it goes with usage stats and crash reports off too; with `DO_NOT_TRACK=1` or
`BRIDGE_TELEMETRY=0`, or nowhere to send it, it isn't offered. Bridge AI's own log on your computer
has the same codes for each failure and not its words, since a crash report carries the log's last
lines.

## Your Bold Bridge account (optional)

Bridge AI's relay comes with a Bold Bridge account, and Early Access can too (anyone can also pick
it in Settings › About & Updates, with no account). Nothing else needs one, and Bridge AI never asks
you to make one. You sign in in Settings › Account & Devices (its Account tab,
or its Phone tab for the relay) with your email and a 6-digit code it's sent (there's no password), at `accounts.boldbridge.ai`, run by the project on
Cloudflare; its code is [account/worker.js](account/worker.js) in this repo.

**What it keeps**: your email; your devices (five at most): the name each was given (your
computer's name in Bridge AI), whether it's a computer or a phone, its system, when it was added
and last used, and a hash of its sign-in token; whether you asked for or have Early Access and the
relay, and whether the account is suspended; your requests and their notes; what was changed on
the account and by whom; and, if you use Bridge AI's relay, its counts for your account (messages
in each 8-hour window and each week, and each day's total, kept 90 days). To limit codes, it keeps
for an hour how many were sent to each email and from each network, and for a day the wrong codes
entered for each email, under a hash of each. Never
anything from your computer: your agents, meetings, mail, files and what you type stay there.

**What goes with it**: your email, when you sign in or ask for something; the codes and notices
emailed to you, sent with Cloudflare's Email Service; and, on Early Access, your account's id in the
usage stats and crash reports (above), so the project can tell testers' reports apart.

**Your other computers**: once one of your computers is signed in, it can sign in the others linked
to it (Settings › Account & Devices), over the end-to-end encrypted link between them. One that would rather
not says so, and is left alone.

**Leaving**: Sign out, or remove a device, in Settings › Account & Devices. Delete account there deletes the
account, its devices, requests, history and counts at once (Bridge AI's relay forgets its own within
a day). Bold Bridge's admins see what's kept, to answer requests, and can suspend an account that
misuses Early Access or the relay.

## The website

The website, [boldbridge.ai](https://boldbridge.ai), is served by Cloudflare. It counts visits with
Cloudflare Web Analytics, which uses no cookies and keeps nothing that identifies you. Its download
buttons count each download: which file, the day, and the page or site the click came from (as your
browser tells it), never your IP address; then they hand you the file from GitHub, under GitHub's
terms. The page asks GitHub for the latest version number, so your browser contacts GitHub as well.
Bridge AI itself (the app) doesn't use the website, except to open it when you click a link to it.

## Your relay

To reach your computer from your phone, Bridge AI can set up a relay: a small Cloudflare Worker on
your own Cloudflare account, with your Cloudflare sign-in, which stays on your computer. Your
computer keeps one connection open to it, and your phone connects to it too.

Everything between your phone and your computer is end-to-end encrypted. Each paired phone has its
own key, kept on the phone, and each connection makes fresh keys. The relay passes on bytes it
can't read. In a phone's browser, the page that does the encrypting comes from the relay itself, so
this rests on the relay serving it unchanged: on your own relay that's you; on a relay someone else
runs, use the iPhone or Android app, which have the page built in. It stores when your computer was last online, and the messages you send from your phone
while your computer is offline (to an agent, or an answer to its question), until your computer is
back to take them. Each of those is sealed on the phone for your computer, so the relay can't read
or change it, and it's deleted once your computer has it, or after 7 days. The relay also keeps,
until your phone picks it up, a receipt for each one (sealed for your phone: whether it was
delivered), and which phones are paired with your computer, as ids made from each phone's key, so
no one else can leave messages there.

What Cloudflare can see, as with any site it serves: the IP addresses of your phone and computer,
when they connect and how much they send, your relay's address, and the user agent of the browser
or app (the iPhone and Android apps add `BridgeAIApp` and its version). The relay Bridge AI sets up
is two Workers: the one your phone uses, and one beside it (`<name>-share`) where Share Links open
(below), with the same code. That's under your Cloudflare account
and Cloudflare's privacy policy, not the project's. The project never sees it.

If you use Tailscale instead, your phone reaches your computer over your own tailnet, under
Tailscale's privacy policy.

## Bridge AI's relay (optional)

If you'd rather not set up a relay of your own, you can choose Bridge AI's relay in Settings ›
Account & Devices. It comes with a Bold Bridge account (above), by request. It's the same relay
([relay/worker.js](relay/worker.js)), run by the project on its own Cloudflare account at
`boldbridge.app`, so the project's Cloudflare account carries your traffic instead of yours. Cloudflare
processes it for the project.

Once your account has it, a computer signed in to it with nothing else set up for your phone (no
relay, no Tailscale) starts using it by itself, and Settings says so; one you stopped using it on
doesn't. While a request waits, Bridge AI asks your account about it every half hour, rather than
every 6 hours, so this happens soon after the yes.

**What it can read: nothing past the handshake.** Everything between your phone and your computer
is end-to-end encrypted, so the relay passes on bytes it can't read. That holds as long as the page
doing the encrypting is the one Bridge AI wrote: the iPhone and Android apps have it built in, and
a pairing link opens them when they're installed, but in a phone's browser the page comes from the
relay, so whoever runs the relay could change it (the page says so before pairing). On a relay
that isn't yours, use the iPhone or Android app. Your computer checks the page the relay serves
once a day, and when you open Settings › Account & Devices, against Bridge AI's own for the version the
relay says it runs (its own copy, or that release's from GitHub), and Settings says so
if they differ; nothing is sent but those requests. What it sees, as any server does: the IP
addresses of your phone and computer, when they connect, and how much they send.

**What it keeps for your computer**: a random id (its address there), a hash of the token your
computer uses to connect (never the token), your account's and this device's ids, the Bridge AI
version it was set up with, when it registered and last connected, today's message and data counts,
and, as any relay does, your paired phones as ids made from their keys (and which of them connected
this week), and messages from your phone waiting for your computer, sealed so it can't read them,
for 7 days at most. **For your account**: its messages in each 8-hour window and each week, across
your computers (for its limits), which it reports to your Bold Bridge account every few minutes
while you use it. And because it takes a limited number of accounts at once, it keeps a list of the
computers on it, by their random ids and their accounts' ids, with when each was set up and last
used.

**What it counts, for the project**: only for a computer whose usage stats are turned on (it tells
the relay each time it connects, so turning them off stops this at its next connection, which
Bridge AI makes at once): when a computer registers and connects (with its Bridge AI
version), and how many paired phones connect each week. For every computer, to carry it within its
limits and nothing else: how much data passes, when a limit is reached,
and each day's totals with the day's busiest computers' use, kept 35 days. Each is by your
computer's random id only: no IP addresses, no content, no names. The full list is in
[relay/HOSTED.md](relay/HOSTED.md).

**Its limits**: it's free, with an allowance for each account, across its computers: so many
messages in each 8-hour window and each week, like Claude's (Settings › Account & Devices
shows them), and limits that stop floods (how big one message can be, how many come at
once, how many phones and tabs are connected at once). It takes a limited number of accounts, and
when it's full, Bridge AI says so and offers the other ways (a relay of your own, or Tailscale). It
also has a daily limit for all the computers on it together; if that's reached, it stops for
everyone until 00:00 UTC. When a limit is reached, your phone and Settings › Account & Devices say which, and
when it ends. The limits may change, and paid plans with higher ones may come; anything a paid plan
would keep or send elsewhere (to take payment) will be said here first.

**Stop using it** (Settings › Account & Devices › Phone › Stop using the relay) and your computer's data there is
deleted at once (should that message not arrive, its id leaves the list of computers within a few
days). Move your computer to a relay of your own instead and its address here stays for up to two
weeks, while your phones paired there move with it, and is then deleted the same way. A computer
that hasn't connected for 90 days is deleted the same way, and deleting your Bold
Bridge account deletes your account's counts and its computers there within a day. Everything else
in this policy, including what Cloudflare sees, applies to it as to a relay of your own, except
that it's the project's Cloudflare account.

## Share Links

A Share Link gives someone outside your devices one file, folder, Studio document or app from your
computer (Settings › Devices & Access › Share Links lists them). Share Links is on unless you turn
it off there, and nothing leaves your computer until you make a link. Each link goes through your
relay (your own, or Bridge AI's), end to end encrypted the same way your phone's link is: the link's
secret is in the part of the link after `#`, which browsers never send, so the relay passes on bytes
it can't read (the page takes it out of the address once it has read it, and keeps it only in
memory). As with your phone's page in a browser, the page the link opens comes from the relay, so
this rests on the relay serving it unchanged (on Bridge AI's relay, your computer checks it with the
phone's page). The relay, and Cloudflare, see what they see of any connection: the viewer's IP
address, when they connect and how much passes, and the link's id (made from its secret, not the
secret). The relay tells your computer the country Cloudflare says a viewer is in, and nothing else
about them; while a viewer's page is connecting, the relay keeps a hash of their IP address with
that connection (to limit how many connect from one address), and nothing of it once it closes. On
Bridge AI's relay, once a viewer is let in (the password or code given), what a link carries counts
towards your account's allowance there, and what a link shows is at an address of its own under
Bridge AI's share domain.

For a link that names people, a person proves their email with an 8-digit code first. With your
computer signed in to your Bold Bridge account, the accounts service emails it to them from your
account. When the link is made, your computer tells it the emails the link names, which it keeps
only as hashes (keyed with a secret of its own, with the link's id) until the link ends, so it sends
codes to those and nobody else. For each code, their email address and the code go to it, never
what's shared, and it keeps neither (it counts the codes sent to each address for an hour, as a
keyed hash, to limit them). Otherwise your devices get the code in a notification, to pass on
yourself.

On your computer, in `~/.bridge-ai/shares.json` (only you can read it): each link, its secret until
it ends, a hash of its password, the emails it names, and each open and try (when, the country, and
the email, for a link that names people). A link that ends forgets its secret at once, and is
forgotten 30 days later. Nothing about a link or who opened it goes to the project.

## Pass It

Pass It (Settings › Devices & Access › Pass It) passes words, links, pictures and files between
your own devices: the computers linked with this one and the phones paired with it, no one else's.
It goes only when you say (Pass What I Copied, a file, the box, a phone's Paste From), or, once you
tick another computer for Copy Here, Paste There, as you copy on this one. What's passed goes over
the same end-to-end encrypted link as everything else between your devices, so the relay (your own
or Bridge AI's), and Cloudflare, see how big it is and when, never what it is, and keep nothing of
it. Your computer reads its clipboard only then, and never past a password manager's marks (on
macOS the Concealed, Transient and AutoGenerated types; on Windows
ExcludeClipboardContentFromMonitorProcessing or CanIncludeInClipboardHistory at 0; on Linux
KeePassXC's hint): what's so marked isn't read, passed or listed. The phone apps read the phone's
clipboard only when you tap Pass What I Copied, and the same way skip what's marked (on iPhone those
types, on Android EXTRA_IS_SENSITIVE).

What waits for a device that's off waits on the device it came from, never the relay, for up to a
day. On each device, in `~/.bridge-ai/passit/` (only you can read it): what was passed in the last
day, and the bytes of what came in or still waits; after a day it's deleted, and what was sent keeps
only its line once it's there. Nothing of it goes to the project.

## The phone apps

The iPhone and Android apps show Bridge AI from your computer, through your relay. Each carries its
own copy of the relay's phone page, so the code that does the encrypting never comes from the relay.
They have no account. Apart from Cloud Agents and, once you turn them on, notifications (both below),
they send nothing anywhere but to your relay and, through it, end to end to your computer. Tools on the phone (below) send nothing at all.

- **What they keep**: the list of computers you paired and each one's pairing (the phone's key),
  on the phone only. iPhone keeps them in the Keychain, on this device only. Android keeps them in
  the app's own storage and leaves them out of backups and transfers to a new phone. Delete the
  app, or Forget a computer, and they're gone.
- **While your computer is offline**: each app keeps a copy of what your computer last showed it
  (your agents, the chats you opened lately, usage and the brief, up to 24 MB per computer), so
  Bridge AI still opens, and the messages you sent until they're delivered. They're on the phone
  only, left out of backups, and go when you Forget that computer or it removes the phone. The
  relay's page in Safari or Chrome keeps the same in the browser, for that relay's site.
- **The demo**: Try the demo runs inside the app on made-up data and sends nothing anywhere.
- **Camera**: to scan the pairing QR code, to take a photo when you attach one to a message, and to
  scan paper into a PDF in Tools. The scanner's pictures stay on the phone; a photo you attach goes
  end-to-end encrypted to your computer, like the message. Bridge AI in a phone's browser uses the camera only while you Scan QR
  code, after the browser asks, and reads the code on the phone too.
- **Shared from another app**: what you share to Bridge AI from another app's share sheet (photos,
  files, links, words) is copied into the app's own storage (on iPhone, through a folder the share
  extension and the app share, emptied as soon as the app takes it), kept on the phone only until
  you send it or let it go, and deleted then (or after a day). Sent, it goes end-to-end encrypted to
  the computer you pick, into its Bridge AI Inbox (in the home folder there) or the folder you pick,
  for a tool or Chief of Staff there if you ask. Nothing is sent anywhere else.
- **Microphone**: only while you dictate a message, record a voice note, take notes in a
  meeting or talk to the Chief of Staff. A conversation (Talk, tapped) keeps it on until you end it, or it
  ends by itself, as above, with Talk's screen or its bar showing that it's on. The sound goes end-to-end encrypted to your computer, which turns it into text there
  (or, for a meeting, with the speech service you picked on it). The phone asks for the microphone
  the first time you use one of them.
- **AI providers**: what you send an agent from the phone, and what AI Assist works on there, goes on
  from your computer to that agent's or model's provider, once you've allowed it on the phone (AI
  providers and your phone, below).
- **Lock screen**: the agents notification on Android is made on the phone from what your computer sends
  over the encrypted link.
- **Notifications while the app is closed**: only once you turn them on (below).

### Tools on the phone

The phone's own tools (Scan Paper, the PDF and picture tools, Extract Text, Remove Background,
Password Generator, Calculate and Convert, and the text and developer tools) work on the phone, with
no computer and no network, from the start screen or the Tools tab.

- **Your files stay on the phone.** A tool works on the files you pick in the app's page, and what it
  makes stays there until you save it (to Files, or another app you pick in the share sheet) or close
  it. Nothing is sent to your computer, your relay, the project or anyone else, and nothing is kept
  once you close the tool. With a computer paired, a tool the phone can do still runs on the phone.
- **What the app does for them**, on the phone too: on iPhone, the camera's document scanner
  (VisionKit), reading text (in a picture, or a PDF's pages drawn by PDFKit) and cutting out a
  background with iOS's own Vision, and writing HEIC pictures with ImageIO. On Android,
  Google's ML Kit: its document scanner and background cut-out come with Google Play services, which
  gets their models the first time; the text reader is inside the app. Your pictures never leave the
  phone. Like other apps that use it, ML Kit can send Google anonymous figures on how its features
  run (never what's in your pictures), under Google's terms.
- **Photos**: iPhone asks before a picture a tool made goes to your photos (Save Image), and only
  then.
- **Passwords** from Password Generator are made on the phone with its secure random numbers and
  kept nowhere. Copied, a password goes on this phone's clipboard alone (on iPhone, never to your
  other devices through Universal Clipboard; on Android, marked as sensitive), and comes off after
  90 seconds. In Bridge AI on a computer, it's made in the window the same way.
- **Usage stats**: with no computer, none. With one paired, a tool run on the phone isn't counted.

### Cloud Agents on the phone

Cloud Agents in the phone apps runs agents on Cursor, GitHub Copilot, Jules or Claude with no
computer, with keys you add on the phone.

- **Your keys** stay on the phone. iPhone keeps them in the Keychain, on this device only, so they
  aren't in backups or moved to a new phone. Android encrypts them with a key from the Android
  Keystore, which can't be taken off the phone, and leaves them out of backups and transfers. The
  page you see in the app never gets a key: the app adds it to each request itself, and only to
  requests for that provider's own address.
- **Asked first**: before the first task to each provider, the app says what goes to it and asks you
  (AI providers and your phone, below).
- **Where things go**: the app talks to each provider directly, over HTTPS: Cursor
  (api.cursor.com), GitHub (api.github.com), Jules (jules.googleapis.com) and Anthropic
  (api.anthropic.com). Nothing goes through your relay, your computer or the project. A provider
  gets your key, the repo and branch you pick, and what you ask its agent to do, under that
  provider's terms. If you give Claude a GitHub token, it goes to Anthropic with each task so the
  agent can reach your repo. Like any site, a provider also sees your IP address and the app's
  user agent (`BridgeAI` and its version).
- **What the phone keeps**: the agents you started from it, what you sent them and what they last
  said, in the app's own storage, left out of backups. Remove a provider's key and the phone
  forgets its agents too. They stay with the provider, in your account there.
- **Checking in the background**: on Android, once you've added a key and allowed notifications,
  the app checks on your agents about every 15 minutes while it's closed, talking only to those
  providers, and tells you when one finishes, fails or needs you. Remove your keys and it stops.
  The iPhone app checks only while it's open.

## AI providers and your phone

Bridge AI works with AI services that other companies run: the coding agents you install and sign
in to on your computer (Claude Code, Codex, Gemini CLI and the others), the model providers you add
a key for, and a speech service if you pick one for meetings. When you use Bridge AI from a phone
(the iPhone or Android app, or the relay's page in a phone's browser), some of what you do there
goes to one of those services. This part says what goes, how, what for and to whom, and how your
phone asks you first.

**What is sent, and what for.** Only what you give Bridge AI for the thing you asked, and only to do
it:

- A message you write to an agent or to the Chief of Staff, and the files and photos you attach to
  it: to that agent's provider, for the agent to work on.
- An agent, chat or thread started with something to do; a handoff to another kind of agent; a task,
  an idea, a routine or a meeting's action item sent to an agent or the Chief of Staff: to that
  agent's provider, for the same.
- For AI Assist, the text it works on and what you ask of it: a meeting's transcript and your notes
  (its notes, your questions, who said what, live suggestions and the live board), an email you're
  answering, a document or the part of it you picked in Studio, the names and text of the files it
  looks at, a dictation it tidies, and a little of each recent conversation with your agents, for Insights' report: to
  the model you picked for that task (Settings › Agents & Models › Which Model Does What), or for a
  question about something current, the question alone to Perplexity, when you've added a key for it.
- A meeting you record on your phone: its sound, to the speech service you picked for meetings, if
  you picked one (otherwise it's turned into text on your computer); and its transcript and your
  notes, to the model that writes its notes and cleans up its transcript, unless you turned those
  off.
- Cloud Agents on the phone: the task you write and the repository and branch you pick, straight
  from the phone to Cursor, GitHub, Jules or Anthropic (above).

**How it's collected and how it goes.** You type, say or attach it on your phone. It goes end-to-end
encrypted, through your relay, to your computer (Your relay, above), and your computer sends it to
the provider over HTTPS, with your own sign-in or key, into your account there. The answer comes back
the same way. Neither the project nor Bold Bridge receives any of it, and Bridge AI sends it nowhere
else: the usage stats (above) count how often things are used, never what was in them.

**Who receives it**, each only when you use something that goes to it, and each under its own terms
and privacy policy, which you agreed to when you signed up or made your key, and which say how it
protects what it receives:

- Anthropic (Claude Code, the Anthropic API, Claude Managed Agents):
  https://www.anthropic.com/legal/privacy
- OpenAI (Codex, the OpenAI API and its speech to text): https://openai.com/policies/privacy-policy/
- Google (Gemini CLI, Antigravity CLI, the Gemini API, Vertex AI, Jules):
  https://policies.google.com/privacy
- xAI (Grok): https://x.ai/legal/privacy-policy
- Microsoft (Azure OpenAI): https://privacy.microsoft.com/privacystatement
- Amazon Web Services (Bedrock, Kiro CLI): https://aws.amazon.com/privacy/
- GitHub (GitHub Copilot CLI and its coding agent):
  https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement
- Cursor (Cursor Agent and its cloud agents): https://cursor.com/privacy
- Hugging Face: https://huggingface.co/privacy
- The others you can add in Settings › Model Providers or pick for meetings, each under the privacy
  policy on its own website: Meta, Mistral AI (and Mistral Vibe), Groq, DeepSeek, Perplexity,
  OpenRouter, Moonshot AI (and Kimi Code), Together AI, Fireworks AI, Cerebras, Cohere, Z.ai,
  Sourcegraph (Amp), Alibaba Cloud (Qwen Code), Augment Code (Auggie), Factory (Droid), AssemblyAI,
  Deepgram and ElevenLabs. OpenCode, Aider, Goose and Crush send it on to whichever model provider
  you set each one up with. An agent you add yourself (Settings › Agents & Models › Agents › Your Own
  Agents) sends what you give it wherever that program sends it; your phone asks about it by the
  name you gave it.

A model that runs on your computer (Ollama, LM Studio, the local model built into Bridge AI, the
Mac's own speech) isn't a third party: what it reads stays on your computer, and nothing is asked.
That's so for Codex or Claude Code started on an open model too: what you ask it goes to the model
on your computer, not to the agent's maker. The agent is still that maker's own program (Codex reads
its maker's announcements from GitHub as it starts), and a command it runs can use the internet, as
any agent's can. The Chief of Staff can look into such an agent as into any other, when you ask it
about one or it handed it the work: what it then reads of its conversation goes to the provider the
Chief of Staff runs on.

**The same protection.** Bridge AI connects only to the providers listed here, and only into your
own account with each, with your own sign-in or key. The project lists a provider only when its
published terms and privacy policy commit it to protecting what it receives at least as well as this
policy does: using it to provide its service to you, keeping it secure, and not selling it. If a
provider stops doing so, Bridge AI stops offering it. Whether a provider keeps what it receives, for
how long, and whether it may use it to improve its models is set by its terms and by your account's
settings there (most API and business accounts aren't used for training by default); its privacy
policy, linked above and where your phone asks you, says which.

**Asked first.** The first time your phone opens Bridge AI on a computer, one card lists the
providers that computer sends to (Anthropic for Claude Code, OpenAI for Codex, and so on), says what
will be sent and how, links this policy and each provider's, and asks: **Allow** or **Not Now**. A
provider not allowed then (Not Now, or one the computer starts using later) is asked about the first
time something from your phone would go to it: a line by the message box names the provider, with
**Allow**, **Not Now** and **Details** (what will be sent, who gets it and how, and the privacy
policies), and what you sent waits for your answer. Not Now sends nothing, and the phone says so.
Your computer keeps your answer for each provider (in your settings, `~/.bridge-ai/config.json`, with
when and from which device), so each provider is asked once, and it refuses anything from your phone
for a provider you haven't allowed. The demo asks the same way, at its start and then at a
provider's first use, and keeps its answers only until it's closed. Cloud Agents asks as you add each
provider's key, or before its first task, and keeps the answer on the phone, with that provider's
key.

**Taking it back.** Settings › About & Updates › AI Providers lists each provider the computer sends
to: each one you allowed, with when and from which device, and **Take Back**; each one not allowed
yet, with **Allow** on your phone. Nothing more goes to one you took back from your phone until you
allow it again. In Cloud Agents, removing a provider's key takes it back too. What a
provider already received stays with it, in your account there, under its terms: ask that provider
to delete it.

On your computer itself nothing is asked: you installed and signed in to those agents, and added
those keys, there.

## Notifications in the phone apps

Turn on notifications in the iPhone or Android app (Settings › Notifications) and they come while the
app is closed. Apple and Google deliver them only from the app's maker, so your computer sends each one
through a small service of Bold Bridge's, `push.boldbridge.ai`, which hands it to Apple or Google.

- **None of them can read it.** Your computer encrypts each notification for your phone, with a key the
  phone made and keeps. The words, the agent's name and its question are opened on the phone.
- **The service keeps nothing**: no list of phones or computers, and no record of what it passed on.
  Your phone's address with Apple or Google goes to your computer sealed, so only the service can use it,
  and only for messages from that computer.
- **What they do see**: that a notification is on its way to your phone, when, about how big it is,
  whether it's urgent, and a label only your computer and phone could make, so that a newer one replaces
  an older one. The service sees your computer's IP address as it connects, as any website does, and
  counts by it for a minute so nobody can flood it. It writes no logs; Cloudflare, which runs it, may keep
  its own counts of requests for a while.
- **On the phone**: the keys stay on it, out of backups. A notification shows on your lock screen as any
  app's does; your phone's own settings hide its words while it's locked. An answer you press goes
  end-to-end encrypted to your computer.
- **On Android**, Google's Firebase messaging delivers them. Nothing of it starts until you turn
  notifications on. Google then makes an ID and an address for this copy of the app, and gets the app's
  version and the kind of phone. There's no Google Analytics in the app. Turn them off for every computer,
  and the app asks Google to delete the address.
- **Turn off**, or remove the phone in Settings on the computer, and it stops: the computer drops the
  address, and the phone its keys. **Forget a computer on the phone** and its key goes at once, so the phone
  can't read what it still sends: Android shows nothing (unless it has lost the key this phone's own keys are
  sealed with, when it says "Open Bridge AI to see what's new"), and an iPhone, which can't hold a message back,
  shows only "Open Bridge AI to see what's new", without a sound. The iPhone also tells that computer to
  stop, if it's on.

## Bridge AI on Apple Watch

The Watch app comes with the iPhone app and asks it for everything, over Apple's own encrypted connection
between your Watch and iPhone. Nothing of it goes to Bold Bridge.

- **Your voice** is recorded only while it says Listening. The sound goes through your iPhone to your
  computer, encrypted all the way, and becomes words there, as when you talk on the phone. It's deleted
  from the Watch and the iPhone then. Apple's dictation isn't used.
- **What it shows** (what needs you, who's working, your Chief of Staff's answer) comes from your computer
  and isn't kept on the Watch. It remembers which computer you chose, and whether to read answers aloud.
- **What you say to your Chief of Staff** goes on from your computer to its AI provider, as from the phone,
  and only once you've allowed that provider on the phone.

## Notifications from the Home Screen page

If you add the relay's page to your Home Screen and turn on notifications, your computer sends them
through your browser's push service (Google for Chrome, Apple for Safari, Mozilla for Firefox).
Each one is encrypted for your phone. The push service sees your phone's push address, when a
notification is sent and how big it is, and a short label used to replace an older one (which
agent, or which provider's usage).

## Terms

Using Bridge AI is covered by its license and [TERMS.md](TERMS.md): it's provided as is, and you're
responsible for your agents and for following the terms of the services you connect.

## Children

Bridge AI is a tool for software developers and isn't meant for children.

## Changes and contact

Changes to this policy are made in this file, and its history is in the repo. Questions: open an
issue on GitHub, or for something private, the repo's Security tab › Report a vulnerability.

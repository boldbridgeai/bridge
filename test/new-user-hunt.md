# New-user hunt

What stops a new person from getting something out of Bridge AI in their first hour, found before
they tell us. Agents run it on every release before it goes to Stable, on the release candidate's
build, and again when a release changes setup, Home or the sidebar.

The tests check that each thing works as built. This checks whether someone who has never seen the
app can find it, understand it and finish with it, using only what the website and the app say.

## The persona

- They just found [boldbridge.ai](https://boldbridge.ai). They know only what its first pages say
  (the home page, then the page for the job they came for: meeting notes, dictation, agents on your
  phone, Tools) and what the app itself says. Read those pages first, on the site or in
  bridge-utils' `site/src`, and nothing else.
- They aren't technical. They don't read the README, logs or code, and don't know words like
  Node.js, API key, CLI, model provider or effort unless the app explains them.
- They have a Mac. Maybe Claude Code on a Pro or Max plan, maybe nothing at all.

## Picking the tasks

Five, picked again each time, since what the website leads with and what Home and the sidebar offer
change:

1. The first open: setup, as it comes.
2. Then the jobs the home page promises first, in its order.
3. Then what Home and the sidebar put in front of a new person.

Try each one from where the persona would start (Home, the sidebar, a link the app shows), never
from a deep link or Settings search unless the app pointed there. Try each path a new person can be
on: with the plan they pay for and with nothing, installed or not, signed in or not, and the first
time each needs a download or a permission.

## Setting it up

In a fresh clone at the release candidate's tag (never your working checkout, never the owner's):

```sh
npm ci
node scripts/hunt.mjs                       # builds if needed, then prints the address
node scripts/hunt.mjs --agents signed-in    # Claude Code and Codex already there, signed in
node scripts/hunt.mjs allow screen          # Screen Recording turned on, as System Settings would
node scripts/hunt.mjs allow accessibility   # and Accessibility
```

It starts the server from source with an empty data folder and home, on a free port, with the
tests' stand-ins: Claude Code and Codex (no model, no network; Install in setup puts them in, and
their sign-in finishes by itself a few seconds later), speech (a model download takes about 20
seconds; what it hears is `--says`), a calendar with a meeting in 20 minutes that asks first, the
screen, and the update feed. Nothing reaches the microphone, the screen, a model provider or GitHub.
Ctrl-C stops it.

Drive the app's pages with Playwright in Chromium and in WebKit, at a laptop's size and a phone's.
`openAsNewUser(browser)` from `scripts/hunt.mjs` opens a page as a new person would see it (no tour
done, the microphone a stand-in); `{ phone: true }` for the phone app's view, `{ desktop: true }`
for Computer Use's setup as the desktop app's window. Take screenshots of those pages only.

Never open the packaged app for this (it can raise macOS's permission prompts); installing it is
the fresh-install workflow's job. What the stand-ins can't show, say as not tried:

- an agent's real answer: the stand-in Claude Code acts out a busy session whatever you ask it
  (type `formatting` for a reply in Markdown), so judge the way to the first answer, not the answer;
- an agent signed out inside its own chat (the stand-in works either way; `new-install` covers
  Claude Code's own sign-in screen);
- the desktop app's own windows: the floating card, the dictation window, the keys from other apps
  and the menu bar;
- a real phone through the relay.

## What counts as a finding

- A word they wouldn't know.
- An empty state that doesn't say what to do.
- A step that needs knowledge the app didn't give.
- An error with technical text, or with no "why".
- Anything taking more than about 2 seconds with no sign it's working.
- Anything shown that can't work on this computer.
- A setting they'd have to hunt for.

Note what worked well too, briefly: it's what not to break.

## Ranking

- **Blocks**: they can't do the task.
- **Confuses**: they'd likely give up or ask.
- **Polish**: they get there, but it reads wrong or looks off.

## Reporting

Each finding gets exact steps from a fresh start, what they saw (a screenshot), what they expected,
and its rank. Then:

- Small and clear (words, a missing line of guidance, an empty state, a wrong or broken path): fix
  it on one branch, each fix with a test check shown to fail without it.
- Bigger: on the board from bridge-utils, P1 for Blocks:
  `npm run track -- add --title "…" --for agent --priority P1 --area onboarding --summary "…" --status ready`
- An error's own words or handling: listed apart, for whoever owns errors on the board.
- Don't redesign screens: say what's wrong and let the fix be designed.

## Runs

| Release | Date | Tasks | Found |
| --- | --- | --- | --- |
| 3.28.1 | 19 Dec 2026 | setup; meeting notes; dictation; a chat with Claude Code (installed, not installed, signed out); Computer Use | 0 blocks, 8 confuses, 9 polish; 5 fixed with this runbook (BR-271), the rest BR-275 to BR-281 |

# Bridge AI's notification service

`push.boldbridge.ai`, a Cloudflare Worker (`worker.js`) run once by the project. It passes
notifications from people's computers to the iPhone and Android apps while they're closed: "Release
notes needs you". Apple and Google take a notification only from the app's own developer keys, and
those can't be on people's computers.

The Home Screen page doesn't use it: there the browser's own push service takes the computer's
messages directly.

## What it can and can't see

- **It can't read a notification.** The computer seals each one to a key the phone made and kept (Web
  Push's encryption, RFC 8291). The service, Apple and Google pass on sealed bytes.
- **It keeps nothing.** No database, no list of phones, no logs of its own (Cloudflare's own counts of
  requests to a site are outside it). It counts by caller, computer and phone for a minute, to stop a flood. The address a phone gives its computer
  *is* the phone's Apple or Google token, sealed with a key only the service has.
- **An address works for one computer.** Each message is signed with that computer's own key (VAPID,
  RFC 8292), and the address says which. One that got out is no use to anyone else.
- **What each does see:** that some computer sent a phone something, when, about how big, whether it
  should come at once, and a label only that computer and phone could have made, so a newer
  notification replaces the one before it. Cloudflare sees the computer's IP address in passing, as
  with any request.

## How a phone turns it on

1. In Settings › Notifications in the phone app, Bridge AI's page asks the app (below), with the
   computer's public key (`GET /api/push/key`).
2. The app asks iOS or Android, gets its token, makes a P-256 key and a 16-byte secret for this
   computer, and posts the token and the computer's key to `/v1/address`.
3. The app hands the page a Web Push subscription, and the page gives it to the computer
   (`POST /api/push/subscribe`) as a browser's would be. From there on it's `server/push.js`.

## The page and the app

The page Bridge AI shows in the phone app asks, and the app answers with an event in the same frame:

| | |
| --- | --- |
| iPhone | `bridgeNative.post({ type: 'push', id, do, key })`; the app has it when `bridgeNative.push` is true |
| Android | `bridgeAndroid.push(JSON.stringify({ id, do, key }))`; the app has it when that's a function |
| Answer | event `bridge-push`, detail `{ id, permission, on, subscription?, error? }` |

- `do`: `state`, `on`, `off`, or `renew` (another address, when the service stopped taking the last).
  `key`: the computer's public key.
- `permission`: `default` (not asked yet), `granted` or `denied`, as the phone says now.
- `on`: this phone has an address for that computer (its key), and is allowed to show notifications.
- `subscription`, when on: `{ endpoint, keys: { p256dh, auth }, max }`. After Apple or Google gives the
  app another token, `state` answers with the new address, and the page gives it to the computer again.
- `error`: a sentence to show.

A computer let go of or forgotten takes its keys on the phone with it.

## What the phone opens

The sealed bytes come as `b` (base64url): beside `aps` from Apple, in `data` from Google. Opened, they're
the same JSON a browser gets:

`{ title, body, url, tag, kind, silent?, actions?: [{ action, title, token, safe? }] }`

- The app tries each computer's key (nothing outside says which), so it knows whose it is. With more
  than one computer paired, it says that computer's name.
- `tag`: a newer one with the same tag, from the same computer, replaces it.
- `silent`: Bridge AI's notification sounds are off: no sound.
- A tap opens the app on that computer, then `window.bridgeOpenLink(url)` on the phone page.
- A button sends its token to that computer (`POST /api/notify/answer { token }`) over the encrypted link,
  which answers `{ ok, said?, answered?, url? }`: ok, say so briefly ("Answered: Yes", or `said`);
  else open the app at `url`. It works once, for ten minutes, while the agent still asks that. One
  that isn't `safe` lets something happen, so the phone has to be unlocked for it.
  On Android it first opens a sheet with all of the notification's words, the button again and Cancel, since a
  pop-up shows one line; only a press there sends the token.
- With the app open in front, showing that computer: nothing (it's on the screen already).
- One that can't be opened: Android shows nothing, unless one of its own keys can't be read; then it says the
  same as the iPhone, quietly, and makes new keys the next time Bridge AI opens on that computer. An iPhone, which can't hold a message back, says "Open
  Bridge AI to see what's new", never the words it came with, and without a sound. Where a tap goes and what a button does come only from what was opened.
- A button whose answer was on its way when the connection dropped: it may or may not have been answered,
  and it says so.

`test/fixtures/push-vectors.json` has messages to check the opening against, the RFC's own example
first.

## Going live

From the repo, signed in to the project's Cloudflare account:

1. `openssl rand -hex 32 | npx wrangler@4.149.0 secret put PUSH_SECRET -c push/wrangler.toml`
2. **iPhone.** In the Apple Developer account, Certificates, Identifiers & Profiles › Keys › +, with Apple
   Push Notifications service on (Sandbox & Production). Download the .p8 (once only) and note its key
   id. Then `secret put APNS_KEY < AuthKey_<id>.p8` and `secret put APNS_KEY_ID`, as above.
3. **Android.** A Firebase project (free) with the Android app `dev.bridgeai.phone`; Project settings ›
   Service accounts › Generate new private key, then `secret put FCM_SERVICE_ACCOUNT < <file>.json`. The
   app itself needs that project's four public values (`mobile/README.md`).
4. `npx wrangler@4.149.0 deploy -c push/wrangler.toml`, then
   `curl -s https://push.boldbridge.ai/v1/health` says `"ios":true,"android":true`.

Until then the apps say notifications aren't on yet, and nothing else changes.

Changing `PUSH_SECRET` ends every address: each computer finds out with its next notification, which doesn't
arrive, and each phone gets another by itself the next time Bridge AI opens on it.
`PUSH_OFF` stops everything. Cost: one Worker request for each notification, within Workers Paid's
allowance; Apple and Google charge nothing.

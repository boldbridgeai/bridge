# The iPhone's lock screen card, kept current

A design for later. Nothing here is built except the card's drawing (`ios/Shared`, `ios/Widgets`) and
taking down cards from before (`ios/BridgeAI/LiveCard.swift`).

## Why it isn't on now

The card is a Live Activity. An app can start one only while it's open, and update it only while it
runs. iOS stops the app within seconds of being left, so the card stayed as it was then: "Working 1"
for hours, whatever happened since. A Mac paired with the iPhone shows its Live Activities in the menu
bar, so the same old news sat beside Bridge AI's own icon.

One thing went with it. In the moments after the app was left, while it could still run, the card lit up
the phone when an agent came to need you. The iPhone app says nothing then now; the Home Screen app's
notifications do, and so will the app's own (below).

What Apple gives, and doesn't:

- An app can't keep its Live Activity off the Mac. A person can turn them off in System Settings ›
  Notifications.
  ([Live Activities](https://developer.apple.com/design/human-interface-guidelines/live-activities),
  [on a Mac](https://support.apple.com/en-us/120684))
- With the app closed, a card can be started (iOS 17.2 or later), updated and ended through Apple's
  push service (ActivityKit push).
  ([Push notifications](https://developer.apple.com/documentation/activitykit/starting-and-updating-live-activities-with-activitykit-push-notifications))
- A card is active for 8 hours at most, and an ended one can stay 4 hours more unless it's dismissed at
  once. An update is 4 KB at most.
  ([Displaying live data](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities))
- Its buttons can open the app, or run an app intent. On a locked iPhone, a button does nothing until
  the phone is unlocked.
  ([Buttons](https://developer.apple.com/documentation/widgetkit/adding-interactivity-to-widgets-and-live-activities))

## First: notifications in the app

The iPhone app has none while it's closed (Settings › Notifications says so, and points to the Home
Screen app, which has them through Web Push). The same keys and the same path below carry them, they
matter more than the card, and a phone that turned the card off still hears that something needs you.
So they come first, and the card after.

## What the card shows

The one card (`src/card`), in its order, as far as a lock screen's height goes:

1. **Needs You** and how many: the first agent's name and its question, on two lines at most. **Answer**
   opens the app at that agent's question; **Talk** opens Talk to Chief of Staff (`bridgeai://talk`).
2. With nothing waiting, **Working** and how many: three agents, each with how long.
3. Ended: "3 finished", then it goes.

In the Dynamic Island, as in the menu bar: a number only when something needs you, a small dot while
agents work.

**Yes and No on the card** come only with the rules the inbox has: a permission's Yes needs the whole
command read first, so a question whose command doesn't fit on the card has Answer, not Yes. For the
ones that fit, each button is an app intent that sends the notification's own one-time token
(`/api/notify/answer`: ten minutes, once, and only while the agent still asks that question).

## How it stays current

1. The app asks iOS for a push-to-start token and, for each card, an update token, and gives them to the
   computer over its own link, as it gives a Web Push subscription now (`server/push.js`).
2. The computer decides, where it decides about notifications (`server/notify.js`): nothing while you're
   at the computer (`atComputer()`), a card once you leave with agents at work, an update when one needs
   you, finishes or starts, and an end when all are done or you're back. So a card never sits in the menu
   bar of the Mac you're working on.
3. Apple takes a push only from the app's own developer keys. Those can't be on people's computers, so
   one small service of Bold Bridge's holds them and passes on what a computer hands it. It keeps
   nothing.
4. That service and Apple must not be able to read it. The state is sealed on the computer to a key the
   phone made; what's outside the seal is only what iOS needs (which card, start, update or end, when it
   goes stale). The widget opens it with the key, in a keychain group it shares with the app. A sealed
   state it can't open says "Open Bridge AI for the latest", no names.
5. Each update says when it goes stale (15 minutes). Past that the card says how old it is.

Limits to keep to: Apple slows an app that sends many high-priority updates, so only "needs you" is one;
the rest wait up to a minute and go together.

## Needed from the owner

- An Apple push key (.p8) for the app's bundle, and the Push Notifications capability on the app.
- Whether that service runs beside the hosted relay, and a line in PRIVACY.md about it.
- An App Store update: the capability, the tokens, the widget's key and the intents are all in the app.

## Checks it needs

- On a real iPhone: a card started, updated and ended with the app closed and the phone locked; gone
  within seconds of coming back to the computer; nothing in the Mac's menu bar while you work there.
- The service's log and Apple's payload hold no agent's name, question or computer.
- An iPhone with Live Activities off for Bridge AI still gets the notification.

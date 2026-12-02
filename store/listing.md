# App Store listing — Breakline (drafts)

Everything below gets pasted into App Store Connect → your app. Character limits are Apple's.

## App information
- **Name** (30): `Breakline` (if taken: `Breakline: Rooftop Brawl`)
- **Subtitle** (30): `3D rooftop arena brawler`
- **Primary category:** Games → Action · **Secondary:** Games → Arcade
- **Bundle ID:** `com.breaklinegame.app` · **SKU:** `breakline-ios`
- **Privacy Policy URL:** https://breakline.live/privacy.html
- **Support URL:** https://breakline.live/support.html
- **Marketing URL** (optional): https://breakline.live/
- **Copyright:** App Store Connect requires this field: the year and the developer's own name (not the game's name)
- **Price:** Free · no in-app purchases

## Promotional text (170, can change any time without review)
16 fighters, 7 arenas, fights that break the scenery. Climb the Arcade ladder, survive the waves, or take your rank online.

## Description (4000)
Breakline is a fast 3D arena brawler set on city rooftops, foundries, markets and labs, where every fight can smash
through the scenery.

Pick from 16 fighters, each with their own powers: freeze opponents, set them on fire, glide over the
skyline, stretch across the arena, throw cars, teleport, shock, swing and more. Every fighter has quick attacks,
grabs and throws, a guard, a dash, a special move with a charged version, and a finisher.

MODES
• Arcade: climb a ladder of 7 fights and beat the boss to unlock new colours
• Survival: how many opponents can you take down in a row?
• Versus: two players on one device, or you against the computer at three difficulty levels
• Free-for-all and 2v2 Tag
• Play Online: quick match, private rooms with a code, and a friends list with invites
• Ranked: every online 1v1 counts. Climb from Bronze to Diamond across 8-week seasons
• Training and Trials: practise combos and learn each fighter
• How to Play: a short guided lesson to get you started

MADE FOR YOUR PHONE
Touch controls designed for landscape play, full controller support (Xbox, PlayStation and MFi), adjustable graphics,
colour-blind options, and voiced fighters.

No ads. No accounts. No tracking. Just fights.

## Keywords (100, comma-separated, no spaces needed)
brawler,fighting,arena,fight,superpower,beat em up,multiplayer,pvp,online,ranked,versus,arcade,3d,action

## What's New (first version)
First release.

## Age rating questionnaire (suggested answers)
- Cartoon or Fantasy Violence: **Frequent / Intense** (it's a fighting game; no blood or gore)
- Realistic Violence: None · Blood/Gore: None or Infrequent/Mild (Vanta's "Bloodletting" makes targets "bleed" as a damage-over-time effect; answer Mild if it shows red drops)
- Profanity, Sexual content, Nudity, Horror, Drugs/Alcohol/Tobacco, Gambling, Contests: None
- Medical/Treatment info: None
- Unrestricted web access: No
- Messaging and chat: No (there is no chat; players only see each other's chosen display names)
- User-generated content: Yes: display names shown on the leaderboard and to opponents (filtered; hide and report built in)
- Advertising: No · In-app purchases: No
- Apple works out the rating from these; expect around 9+ to 13+.

## App Privacy ("nutrition label") — suggested
- **Does the app collect data?** Yes.
- **Identifiers → User ID** (the random friend/player code): App Functionality · linked to the user · not tracking
- **User Content → Other User Content** (display name): App Functionality · linked · not tracking
- **User Content → Gameplay Content** (online match results and rating): App Functionality · linked · not tracking
- Nothing is used for tracking, advertising or analytics.

## Review notes (App Review Information → Notes)
No account or sign-in is needed. Everything can be tested offline: Arcade, Survival, Versus (vs CPU), Training and How to Play.
Online modes pair two devices through Play Online → Create room → share the code. The game is landscape only.
Contact for review questions: (your name, phone and email go in the fields above the notes).

## Screenshots
- `store/screenshots/iphone/` — 2868×1320 (iPhone 6.9", landscape). Apple scales these for smaller iPhones.
- `store/screenshots/ipad/` — 2752×2064 (iPad 13", landscape). Only needed once the app supports iPad.
- Upload order: 1 rooftop, 2 foundry, 3 market, 4 lab, 5 title, 6 select.
- Remake (dev server on :5173): `node tools/appstore-shots.cjs` and
  `node tools/appstore-shots.cjs --size 1376x1032 --scale 2 --dir ipad`.

## iPad
The app is iPhone-only for now (`TARGETED_DEVICE_FAMILY = 1`; iPads run it in iPhone mode). Done for iPad so far:
the keyboard hint is hidden on touch screens and the touch buttons/stick are 1.3× on tablet-sized screens. To turn
iPad on: set `TARGETED_DEVICE_FAMILY = "1,2"` in `ios/App/App.xcodeproj/project.pbxproj` (Info.plist already limits iPad to
landscape), test on an iPad through TestFlight, and upload the
iPad screenshots.

## Display names (App Review guideline 1.2: user-generated content)
Covered: a bad-word filter on names (src/names.ts, same list in api/_rankcore.js), **Hide their name** + **Report**
after online matches and under ⋯ on the leaderboard, Settings → Hidden players (show again) and Contact (email), and
the support page explains it. If App Review asks, point them to these. There is no chat.

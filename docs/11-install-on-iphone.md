# 11 – Install the app on your iPhone/iPad from Xcode (free Apple account)

This is a **standalone Release build** installed straight from Xcode onto your own
device with a free ("Personal Team") Apple ID. No App Store, no paid developer
account, no Metro dev server running on your laptop while the app is in use.

This is separate from the normal demo workflow (`npx expo start`, scanned into
Expo Go). Use Expo Go for day-to-day development; use this when you want the app
installed as its own icon that launches on its own.

## 1. One-time setup already done for you

- `app.json` → `expo.ios.bundleIdentifier` is set to `com.saikumar.recruitingquest`
  (must be unique per Apple ID on your device; already unique to this project).
- `app.json`'s `expo-notifications` plugin entry sets `"enableRemoteNotifications": false`.
  **Why this matters for a free Apple ID:** the Coffee chat follow-up reminders
  feature (Step 12) only uses *local* scheduled notifications (reminders the
  phone itself fires at a chosen time) — it never registers for remote/push
  notifications. But `expo-notifications`'s iOS config plugin defaults to
  `enableRemoteNotifications: true`, which adds the `aps-environment`
  entitlement (the Push Notifications capability) to the generated Xcode
  project whether or not the app actually needs push. A free Personal Team
  cannot sign an app that requests that capability — Xcode's automatic
  signing fails on it. Setting this option to `false` stops `prebuild` from
  adding that entitlement at all; follow-up reminders still work exactly the
  same, since they never needed it. See `docs/02-data-model.md`/`PROGRESS.md`
  for the reminders feature itself — nothing about it changed, only how its
  plugin configures iOS signing.
- `npx expo prebuild --platform ios` generated the `ios/` folder and ran
  `pod install`. **`ios/` is gitignored on purpose** — it's a generated artifact,
  not source. If you pull new JS/TS changes later, or change `app.json`,
  `app.config.js`, or any native config, re-run:

  ```
  npx expo prebuild --platform ios
  ```

  This regenerates `ios/` from scratch and re-runs CocoaPods. Safe to run anytime;
  it does not touch your `.env`, your database, or any JS/TS source file.

- `.env` has `EXPO_PUBLIC_DEV_TOOLS=false`. **Important:** `EXPO_PUBLIC_*` values
  are baked into the JavaScript bundle at *build* time, not read live on the
  phone. If you flip `EXPO_PUBLIC_DEV_TOOLS` (or any other `EXPO_PUBLIC_*` value)
  back to `true` for local Expo Go development, that change does **not** reach
  an already-installed native build — you'd need to rebuild from Xcode (step 5
  below) again to pick it up. The copy on your phone from this build has Dev
  tools hidden.

## 2. Tool versions checked on this Mac

| Tool | Installed | Needed for Expo SDK 58 | OK? |
|---|---|---|---|
| Xcode | 27.2 (build 27B52) | 16.1+ | ✅ |
| CocoaPods | 1.17.0 | 1.13+ | ✅ |
| iOS Simulator runtime | 27.2 | matches Xcode | ✅ |

Nothing to install — your Xcode and CocoaPods are already newer than SDK 58
requires. (If a future SDK bump ever needs a newer Xcode than you have, the fix
is to update Xcode from the Mac App Store or developer.apple.com; CocoaPods
updates with `sudo gem install cocoapods`.)

## 3. Open the project in Xcode

```
cd "recruiting-quest"
npx expo prebuild --platform ios   # only if you haven't already, or after pulling changes
open ios/RecruitingQuest.xcworkspace
```

**Always open the `.xcworkspace` file, never the `.xcodeproj`** — the workspace
is what wires in the CocoaPods dependencies. Xcode will index the project; this
can take a minute the first time.

## 4. Sign in with your Apple ID (Personal Team)

1. Xcode menu → **Settings…** (or **Preferences…**) → **Accounts** tab.
2. Click **+** → **Apple ID** → sign in with your regular Apple ID (the same
   one on your iPhone is fine; no paid developer account needed).
3. Close Settings.

## 5. Turn on signing for the app target

1. In the Project Navigator (left sidebar), click the top-level **RecruitingQuest**
   project, then select the **RecruitingQuest** target.
2. Open the **Signing & Capabilities** tab.
3. Check **Automatically manage signing**.
4. Under **Team**, choose your name — it will show as **(Personal Team)**.
5. Xcode will show "Signing Certificate: Apple Development" once it provisions.
   If it shows an error about the bundle identifier, it means your Apple ID
   already has an app registered with `com.saikumar.recruitingquest` under a
   different team — in that case change the identifier in `app.json`
   (e.g. `com.saikumar.recruitingquest2`), re-run `npx expo prebuild --platform ios`,
   and try again.

## 6. Connect your iPhone/iPad and select it

1. Plug your iPhone/iPad into the Mac with a cable (first time; Wi-Fi debugging
   can work after, but cable is simplest for the first pairing).
2. If your phone shows **"Trust This Computer?"**, tap **Trust** and enter your
   passcode.
3. In Xcode's toolbar (top, next to the scheme name), click the device selector
   and choose your physical device from the list (not a Simulator).

## 7. Set the scheme to Release (so it doesn't need Metro running)

By default Xcode's "Run" action uses the **Debug** configuration, which expects
a Metro dev server. To get a standalone build:

1. Menu bar → **Product → Scheme → Edit Scheme…** (or the scheme dropdown →
   **Edit Scheme…**).
2. Select **Run** in the left list.
3. Under the **Info** tab, change **Build Configuration** from `Debug` to
   `Release`.
4. Click **Close**.

A Release build embeds the JS bundle into the app at build time (via the
"Bundle React Native code and images" build phase), so the finished app does
not reach for your laptop's Metro server at all once installed.

## 8. Build and install

1. Press **Run** (▶) in Xcode, or **Cmd+R**.
2. First build is slower (a few minutes) — Xcode compiles the native project
   and embeds the JS bundle.
3. When it finishes, the app installs and launches automatically on your
   phone, showing the Recruiting Quest icon and splash.
4. You can unplug the cable once it's installed — the app stays on your phone
   like any other app icon. You do **not** need to keep Xcode or the Mac open
   to use it afterward.

## 9. Trust the developer certificate on the phone (one-time per Apple ID)

The first time you install a Personal Team build, iOS blocks it until you trust
the developer certificate:

1. On the iPhone/iPad: **Settings → General → VPN & Device Management**.
2. Under **Developer App**, tap your Apple ID (e.g. "Developer App: your@email").
3. Tap **Trust "your@email"**, then confirm **Trust** again.
4. Open the Recruiting Quest app from the Home Screen.

If **Developer Mode** is required and not yet on (iOS 16+):

1. **Settings → Privacy & Security → Developer Mode** → toggle **on**.
2. The phone will prompt to restart. Restart it.
3. After restart, unlock the phone and tap **Turn On** on the Developer Mode
   confirmation prompt.
4. Re-open the app from the Home Screen (or re-run from Xcode if it didn't
   install before the restart).

## 10. The 7-day expiry (free Apple ID limitation)

A **free, non-paid** Apple Developer account's app signature **expires after
7 days**. After that, the app on your phone will refuse to open ("Unable to
Verify App" or similar).

- This is an Apple limitation, not a bug in this project — a paid ($99/year)
  Apple Developer Program membership extends this to 1 year; a free account
  cannot.
- **To reinstall after it expires:** repeat steps 6–9 above — connect the
  phone, select it in Xcode's device list, press **Run** again. This
  re-signs and reinstalls the app with a fresh 7-day certificate. No need to
  re-run `prebuild` or redo the signing setup; it's remembered.
- Plan your demo and rehearsals inside that 7-day window from whenever you
  last pressed Run.

## 11. If something goes wrong

| Symptom | Likely fix |
|---|---|
| "Unable to install" / signing error | Re-check Signing & Capabilities → your Personal Team is selected; try a different bundle identifier if it's claimed elsewhere on your Apple ID. |
| App opens but shows a red error screen | You're likely still on the `Debug` build configuration — redo step 7. |
| Pods fail to install / red errors in Xcode about missing pods | Run `cd ios && pod install && cd ..`, or just re-run `npx expo prebuild --platform ios` from the project root to regenerate `ios/` cleanly. |
| App behaves like it has stale config after editing `.env` | Rebuild from Xcode (step 8) — `.env` values are baked in at build time, not reloaded at runtime. |
| "Unable to Verify App" after about a week | Expected — see the 7-day expiry note above. Reinstall via Xcode. |
| Signing fails and Xcode mentions "Push Notifications" / "aps-environment" / "doesn't support capability" | Something re-added the Push Notifications capability — check `app.json`'s `expo-notifications` plugin entry still has `"enableRemoteNotifications": false`, then re-run `npx expo prebuild --platform ios` and confirm `ios/RecruitingQuest/RecruitingQuest.entitlements` has no `aps-environment` key. A free Personal Team cannot sign that entitlement at all. |

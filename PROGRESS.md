# PROGRESS.md

> The coding agent updates this file at the end of **every** step, before committing.
> A new agent must be able to continue from this file + AGENTS.md + docs/ alone.

## Current status
- **Last completed step:** Step 1 – Project scaffold, theme, navigation shell
- **Next step:** Step 2 – Database, Supabase client, auth, launch gate
- **Overall state:** 🟢 working (navigation shell only; no data layer yet)

## Environment
| Item | Value |
|---|---|
| Expo SDK (must match Expo Go on the iPhone) | **58.0.0** — `expo` pinned at `~58.1.0`, created from template `default@sdk-58`; `npx expo install` reports "SDK 58.0.0 compatible" |
| Node.js version | **26.7.0** (npm 11.19.0) |
| React Native / React | 0.88.1 / 19.3.0 |
| Supabase project URL set in .env | **no** — `.env` not created yet (Step 2 needs it); `.env.example` is committed |
| AI provider in .env | **none** (no key yet; `src/config.ts` falls back to `none` automatically) |
| DEV_TOOLS | **false** (unset = off; turn on at Step 4, set false before the demo) |
| schema.sql last run in Supabase | not yet — Step 2 |

## Step checklist
| Step | Title | Status | Commit |
|---|---|---|---|
| 0 | Accounts and setup (user) | ⬜ | – |
| 1 | Scaffold, theme, navigation shell | ✅ | `a75005b` |
| 2 | Database, Supabase client, auth, launch gate | ⬜ | |
| 3 | Onboarding + squad create/join | ⬜ | |
| 4 | Catalog, Journey map, link missions, Dev tools | ⬜ | |
| 5 | Log tab, entries, log_count missions | ⬜ | |
| 6 | XP, levels, streaks, badges, reward overlay | ⬜ | |
| 7 | Approvals + Realtime + feed | ⬜ | |
| 8 | Mission engine + recommendations | ⬜ | |
| 9 | AI provider + toggle + fallback | ⬜ | |
| 10 | Squad tab + Stats tab | ⬜ | |
| 11 | Sample history + reset | ⬜ | |
| 12 | Polish + demo rehearsal | ⬜ | |

Legend: ⬜ not started · 🔄 in progress · ✅ done · ⚠️ done with known issues

## Known issues (open)
- [Step 1] The 14 route files are placeholders that only print their own name. Each one is replaced by the step noted on screen (and in `docs/08`).
- [Step 1] `src/components/PlaceholderScreen.tsx` is temporary scaffolding, not one of the components in `docs/07` §2. Delete it once every route has a real screen.

## Decisions made during the build
- [Step 1] Added `app/index.tsx` (a one-line `<Redirect href="/journey" />`), which is **not** in the `docs/07` §2 tree — why: every route in `docs/03` §6 lives inside a group (`(auth)`, `(setup)`, `(tabs)`), so the address `/` that Expo Go opens had nothing to match. Step 2 can put the launch gate either here or in `app/_layout.tsx`.
- [Step 1] Routes live in a **root** `app/` folder, not the `src/app/` the `default@sdk-58` template ships — why: `docs/07` §2 puts `app/` and `src/` side by side. Expo Router supports both.
- [Step 1] Installed `@expo/vector-icons` with `npx expo install` — why: `docs/07` §4 lists it as part of the template, but the SDK 58 template no longer bundles it, and Step 1 requires it for the tab icons. It is on the allowed list, so no new dependency was added beyond it.
- [Step 1] `Tabs` is imported from `expo-router/js-tabs` — why: in SDK 58 the `Tabs` export from `expo-router` is deprecated in favour of that path. The alternative, `NativeTabs`, cannot take `@expo/vector-icons` components, which Step 1 asks for.
- [Step 1] Kept the template's extra packages (`@expo/ui`, `expo-glass-effect`, `expo-image`, `expo-symbols`, `expo-device`, `expo-web-browser`, reanimated, gesture-handler) even though the example screens that used them were deleted — why: they are template baseline, `expo-doctor` is happy, and removing them risks breaking the SDK 58 defaults.
- [Step 1] `userInterfaceStyle` is `"dark"` (not `"automatic"`) and the splash/background colors are `#0E0F12` — why: the app is dark-only by design (`docs/01` §4.1).

## Step log
<!-- Copy this block for each step, newest at the top. -->

### Step 1 – Project scaffold, theme, navigation shell (2026-11-27)
**Status:** ✅
**What was built:**
- Expo + TypeScript + Expo Router app created from `npx create-expo-app@latest --template default@sdk-58` in a temp folder, then moved into this repo so `docs/`, `AGENTS.md`, `CLAUDE.md` and `PROGRESS.md` survived. All template example screens, components, hooks, constants and images were deleted.
- TypeScript **strict mode** on (`tsconfig.json`), with the `@/*` → `./src/*` path alias.
- Folder structure from `docs/07` §2: root `app/`, plus `src/{theme,lib,components,context,repo,game,ai,utils}`, `supabase/` and `__tests__/`. Still-empty folders hold a `.gitkeep`.
- `src/theme/index.ts`: dark palette (`#0E0F12` background), burnt orange accent `#BF5700`, text colors, mission status colors, spacing scale, radii, font sizes and weights.
- All 14 route files from `docs/03` §6 as placeholder screens that print their own name, their route and the step that fills them in. `app/(tabs)/_layout.tsx` has the 5 tabs (Journey, Log, Squad, Stats, Me) with Ionicons and burnt orange on the active tab. `app/_layout.tsx` sets the dark navigation theme and the stack (Mission detail and Settings push; Log entry and Review open as modals) and goes straight to the tabs — the launch gate is Step 2.
- `src/config.ts` reads every `EXPO_PUBLIC_*` value from `docs/01` §6 in one place. The AI provider degrades to `none` when the name is unknown **or** there is no key, and `DEV_TOOLS` is off unless the value is literally `true`.
- `.env.example` with all seven keys blank; `.gitignore` ignores `.env` and `.env.*` but keeps `.env.example`.
- `app.json`: name "Recruiting Quest", slug `recruiting-quest`, `userInterfaceStyle: "dark"`, `primaryColor: "#BF5700"`, dark splash and Android icon background.
- `README.md` with setup and run instructions.
**Files added/changed:** `package.json`, `package-lock.json`, `tsconfig.json`, `app.json`, `.gitignore`, `.env.example`, `README.md`, `PROGRESS.md`, `assets/`, `.vscode/`, all of `app/`, `src/config.ts`, `src/theme/index.ts`, `src/components/PlaceholderScreen.tsx`, `.gitkeep` files.
**Packages installed:** the `default@sdk-58` template dependencies, plus `@expo/vector-icons` via `npx expo install` (allowed by `docs/07` §4).
**Schema changes:** none.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` — no tests yet (Step 4) · `npx expo-doctor` ✅ 20/20 checks passed · `npx expo export --platform ios` ✅ bundles clean (2.9 MB) · `.env` confirmed ignored by Git.
**How the user verifies on the phone:**
1. `npx expo start` (add `--tunnel` if the iPhone can't reach the laptop), then scan the QR code with the iPhone Camera app.
2. The app opens on the **Journey** placeholder with a dark background and no red error screen.
3. Tap through all 5 tabs. The active tab's icon and label are burnt orange `#BF5700`; the others are grey.
4. Each tab shows its own name and route (e.g. "Log" / `app/(tabs)/log.tsx`).
**Next step:** Step 2 – Database, Supabase client, sign-up/login, launch gate
**Notes for the next agent:**
- The auth, setup, mission, review, log-entry and settings routes exist but are unreachable by tapping — there is no navigation into them yet. Reach them in the dev build by typing the path, or wire them up in Step 2/3 as the gate and buttons land.
- `app/index.tsx` is where the launch gate naturally goes (logged in? → profile filled in? → in a squad?), with `app/_layout.tsx` holding the providers and global overlays as `docs/03` §6 describes.
- `src/config.ts` already exposes `config.supabase.isConfigured`, `config.ai.timeoutMs` (8 s, per AGENTS.md rule 5) and `config.devTools`. Use them rather than reading `process.env` again.
- The user must create `.env` from `.env.example` before Step 2 can talk to Supabase.

<!--
### Step N – <title> (<date>)
**Status:** ✅ / ⚠️
**What was built:**
- …
**Files added/changed:**
- …
**Packages installed:** none / list
**Schema changes:** none / describe + "user ran SQL: yes/no"
**Checks:** tsc ✅ · tests ✅ (N passed) · expo-doctor ✅
**How the user verifies on the phone:**
1. …
**Next step:** Step N+1 – <title>
**Notes for the next agent:**
- …
-->

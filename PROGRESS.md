# PROGRESS.md

> The coding agent updates this file at the end of **every** step, before committing.
> A new agent must be able to continue from this file + AGENTS.md + docs/ alone.

## Current status
- **Last completed step:** Step 2 – Database, Supabase client, sign-up/login, launch gate
- **Next step:** Step 3 – Onboarding + squad create/join
- **Overall state:** 🟡 partly working — code is done and typechecks, but **you must run `supabase/schema.sql` in the Supabase SQL editor** before sign-up will work (see the Step 2 log entry below for the exact steps)

## Environment
| Item | Value |
|---|---|
| Expo SDK (must match Expo Go on the iPhone) | **58.0.0** — `expo` pinned at `~58.1.0`, created from template `default@sdk-58`; `npx expo install` reports "SDK 58.0.0 compatible" |
| Node.js version | **26.7.0** (npm 11.19.0) |
| React Native / React | 0.88.1 / 19.3.0 |
| Supabase project URL set in .env | **yes** — `.env` exists with real values (not committed; `.env.example` is) |
| AI provider in .env | **gemini** (a key is present; not used until Step 9) |
| DEV_TOOLS | **true** in the current `.env` — remember to set this **false before the demo** (AGENTS.md §7) |
| schema.sql last run in Supabase | **not yet** — you must run `supabase/schema.sql` once (see Step 2 log entry) before sign-up/login will work |

## Step checklist
| Step | Title | Status | Commit |
|---|---|---|---|
| 0 | Accounts and setup (user) | ⬜ | – |
| 1 | Scaffold, theme, navigation shell | ✅ | `a75005b` |
| 2 | Database, Supabase client, auth, launch gate | ✅ | *(filled in after commit)* |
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
- [Step 1] The remaining route files (`(setup)/*`, `(tabs)/*` except the ones listed below, `mission/[id]`, `log-entry`, `settings`, `review/[requestId]`) are still placeholders that only print their own name. Each one is replaced by the step noted on screen (and in `docs/08`).
- [Step 1] `src/components/PlaceholderScreen.tsx` is temporary scaffolding, not one of the components in `docs/07` §2. Delete it once every route has a real screen.
- [Step 2] **The database is empty until you run `supabase/schema.sql`.** Sign-up will succeed (it only touches Supabase Auth), but the launch gate's profile lookup will fail with a friendly error, since the `profiles` table doesn't exist yet. See the exact steps in the Step 2 log entry below.
- [Step 2] `profiles` write policies don't yet cover bot squad members (`is_bot = true`, the Should item in `docs/08` Step 11) — a bot has no `auth.uid()` of its own, so a real squadmate will need a policy letting them write bot rows in their own squad. Deferred until bots are actually built; noted in `supabase/schema.sql` with a comment.
- [Step 2] The Should item in `docs/02` §6 ("any squad member except the requester and reviewer can flag/challenge an approval") has no RLS policy yet — only the base approve/reject flow is implemented. Add it when the Challenge feature (docs/03 #13 Should item) is built.
- [Step 2] `npx expo start` followed by opening the dev server's web URL in a browser fails to bundle (`expo-sqlite`'s web implementation can't resolve its `.wasm` file under Metro's web SSR output). This does **not** affect the iPhone: the real native bundle Expo Go loads (verified via `npx expo export --platform ios` and by fetching the dev server's actual iOS bundle URL) compiles cleanly. Web was never in scope for this project (docs/01 §1, §7) — leaving this unfixed unless the user asks for web support.
- [Step 2] The Onboarding placeholder has a temporary **Log out** button that doesn't belong to the final Onboarding screen (docs/03 #4) — it exists only so `docs/08` Step 2's "Log out → Welcome" phone check is testable before Settings (Step 9) exists. Remove it when Step 3 builds the real Onboarding form.

## Decisions made during the build
- [Step 1] Added `app/index.tsx` (a one-line `<Redirect href="/journey" />`), which is **not** in the `docs/07` §2 tree — why: every route in `docs/03` §6 lives inside a group (`(auth)`, `(setup)`, `(tabs)`), so the address `/` that Expo Go opens had nothing to match. Step 2 can put the launch gate either here or in `app/_layout.tsx`.
- [Step 1] Routes live in a **root** `app/` folder, not the `src/app/` the `default@sdk-58` template ships — why: `docs/07` §2 puts `app/` and `src/` side by side. Expo Router supports both.
- [Step 1] Installed `@expo/vector-icons` with `npx expo install` — why: `docs/07` §4 lists it as part of the template, but the SDK 58 template no longer bundles it, and Step 1 requires it for the tab icons. It is on the allowed list, so no new dependency was added beyond it.
- [Step 1] `Tabs` is imported from `expo-router/js-tabs` — why: in SDK 58 the `Tabs` export from `expo-router` is deprecated in favour of that path. The alternative, `NativeTabs`, cannot take `@expo/vector-icons` components, which Step 1 asks for.
- [Step 1] Kept the template's extra packages (`@expo/ui`, `expo-glass-effect`, `expo-image`, `expo-symbols`, `expo-device`, `expo-web-browser`, reanimated, gesture-handler) even though the example screens that used them were deleted — why: they are template baseline, `expo-doctor` is happy, and removing them risks breaking the SDK 58 defaults.
- [Step 1] `userInterfaceStyle` is `"dark"` (not `"automatic"`) and the splash/background colors are `#0E0F12` — why: the app is dark-only by design (`docs/01` §4.1).
- [Step 2] **Table creation order in `schema.sql` breaks the profiles/squads circular reference**: `profiles` is created first without a foreign key on `squad_id`, then `squads` is created (its `created_by` references `profiles.id`), then an `ALTER TABLE` (guarded by a `pg_constraint` check so it's safe to re-run) adds the `squad_id` foreign key — why: `squads.created_by` → `profiles.id` and `profiles.squad_id` → `squads.id` each need the other table to exist first.
- [Step 2] `xp_events.user_mission_id` has **no foreign key**, even though it logically points at `user_missions.id` — why: `docs/02` §4.9 lists it as plain `uuid, nullable` without the "FK" marker other columns get, unlike every other cross-table column in that doc. Followed the doc literally rather than guessing.
- [Step 2] Added a few things `docs/02` doesn't spell out, all additive and reversible: a `confirmation_requests` CHECK that `reviewer_id <> requester_id` (docs/02 §4.5 says "never the requester" in prose); `DEFAULT current_date` on `applications.applied_on` and `coffee_chats.chat_date` (mirrors the Add/edit modal's stated UI default, docs/03 #12); an `applications_set_updated_at` trigger so `updated_at` actually updates; a regex CHECK on `squads.invite_code` (`^[A-Z0-9]{6}$`, matching the "6 characters, uppercase" description); and indexes on every foreign-key column. None of these add or remove a column.
- [Step 2] RLS write policies for `applications`, `coffee_chats`, `interviews` include **DELETE** (not just insert/update) — why: `docs/03` #12 explicitly requires delete in the Add/edit log entry modal (Step 5). `user_missions`, `evidence`, `xp_events`, `user_badges` only got insert/update (or insert-only for the log-like tables) since nothing in the docs deletes them.
- [Step 2] `my_squad_id()` is used directly in squadmate-read policies as `user_id in (select id from profiles where squad_id = my_squad_id())` rather than inventing a second helper function — why: the task asked for exactly one SECURITY DEFINER helper. This subquery re-runs `profiles`' own (non-recursive) SELECT policy, which is fine; it's not the self-referential recursion the helper exists to avoid.
- [Step 2] `src/lib/supabase.ts` falls back to a placeholder URL/key when `.env` isn't filled in, instead of letting `createClient()` throw at import time — why: AGENTS.md rule 7 ("no crashes"). Real calls still fail fast with a friendly message via `config.supabase.isConfigured` checks in `AuthContext`.
- [Step 2] `profilesRepo.getMyProfile(userId)` takes the id explicitly rather than calling `supabase.auth.getUser()` itself — why: every caller (the launch gate) already has the session from `AuthContext`, so this avoids a redundant auth round-trip and keeps the repo function a pure "look up this id" call.
- [Step 2] The launch gate's logic lives in `app/_layout.tsx` as asked, but the very first route Expo Router opens (`app/index.tsx`) is a plain loading spinner rather than a full screen — why: the gate needs *some* mounted route to redirect away from; a spinner avoids flashing Welcome (or any other screen) for a frame before the redirect fires.
- [Step 2] Welcome's buttons call `router.push(...)` directly instead of wrapping them in `<Link asChild>` — why: `asChild` clones the child via `@radix-ui/react-slot`, which forwards a `ref` that our plain (non-`forwardRef`) `Button` component can't accept without a React warning. Calling the router directly is simpler and avoids that.
- [Step 2] Added a temporary **Log out** button to the Onboarding placeholder (not asked for explicitly) — why: `docs/08` Step 2's own acceptance criteria requires testing "Log out → back to Welcome" on the phone, and there's no Settings screen (where the real log-out lives, Step 9) yet. Remove this button once Step 9 builds Settings.

## Step log
<!-- Copy this block for each step, newest at the top. -->

### Step 2 – Database, Supabase client, sign-up/login, launch gate (2026-11-27)
**Status:** ⚠️ (code complete and typechecks; **the user still needs to run the SQL once** — see below)
**What was built:**
- `supabase/schema.sql`: all 11 tables from `docs/02` §4 with exact columns, types, defaults and CHECK constraints; `profiles.id` has no foreign key to `auth.users` (bots can get a random id; RLS ties real users via `auth.uid()`); RLS enabled on every table with the policies from `docs/02` §6; a `my_squad_id()` SECURITY DEFINER helper so no policy on `profiles` has to query `profiles` itself (which Postgres rejects as recursive); a `join_squad(code)` SECURITY DEFINER RPC that checks the code and squad capacity and raises `CODE_NOT_FOUND` / `SQUAD_FULL`; `confirmation_requests`'s CHECK that an `approved`/`rejected` row needs a ≥10-character comment, and an RLS UPDATE policy restricting changes to the assigned reviewer while `status = 'pending'`; `confirmation_requests`, `activity_feed`, `applications` and `profiles` added to the `supabase_realtime` publication. Every statement is written to be safe to re-run.
- `npx expo install @supabase/supabase-js expo-sqlite`.
- `src/lib/supabase.ts`: the single Supabase client, session persisted with `expo-sqlite/kv-store` (Supabase's current Expo quickstart), auto-refresh started/stopped on `AppState` changes.
- `src/context/AuthContext.tsx`: session state via `supabase.auth.onAuthStateChange`, `signUp`/`signIn`/`signOut`, each raw Supabase/network error turned into one of the three friendly messages `docs/03` #2 asks for (email already used, password too short, no internet) plus a couple of other common cases.
- `src/components/Button.tsx` and `src/components/TextField.tsx`: the first two reusable components from `docs/07` §2, built from `src/theme`.
- `app/(auth)/welcome.tsx`, `sign-up.tsx`, `log-in.tsx`: built per `docs/03` #1–3 (email/password, inline errors, "Have an account? Log in" link). Sign up navigates straight to Onboarding on success; Log in navigates to `/` and lets the gate decide.
- The launch gate in `app/_layout.tsx` (a `LaunchGate` component wrapping the `Stack`): watches session + profile state with `useSegments`/`useRouter` and redirects to `(auth)/welcome` → `(setup)/onboarding` → `(setup)/squad-setup` → `(tabs)/journey`, in that order, per `docs/03` §3. `app/index.tsx` is now a loading spinner (the route the gate redirects away from) instead of the Step 1 placeholder.
- `src/repo/profilesRepo.ts`: `getMyProfile(userId)`, converting the `profiles` row to camelCase; returns `null` (not an error) when the row doesn't exist yet, which is the normal pre-onboarding state the gate relies on.
- The Onboarding placeholder got a temporary **Log out** button (see Known issues) so the Step 2 phone checks are fully testable without waiting for Settings (Step 9).
**Files added/changed:** `supabase/schema.sql` (new), `src/lib/supabase.ts`, `src/context/AuthContext.tsx`, `src/repo/profilesRepo.ts`, `src/components/Button.tsx`, `src/components/TextField.tsx`, `app/(auth)/welcome.tsx`, `app/(auth)/sign-up.tsx`, `app/(auth)/log-in.tsx`, `app/_layout.tsx`, `app/index.tsx`, `app/(setup)/onboarding.tsx`, `package.json`, `package-lock.json`, `app.json` (expo-sqlite config plugin added automatically by `npx expo install`).
**Packages installed:** `@supabase/supabase-js`, `expo-sqlite` — both via `npx expo install` (on the allowed list, `docs/07` §4).
**Schema changes:** yes — this step *creates* the schema for the first time (see `supabase/schema.sql`; it mirrors `docs/02` exactly, so that doc did not need edits). **You must run it**, see below.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` — no tests yet (Step 4) · `npx expo-doctor` ✅ 20/20 checks passed · `npx expo export --platform ios` ✅ bundles clean · fetched the dev server's real iOS entry bundle directly and confirmed it compiles with 0 errors (1458 modules) · `.env` confirmed still ignored by Git.
**How to run `supabase/schema.sql` (do this once, before testing sign-up):**
1. Open your Supabase project dashboard → **SQL Editor** → **New query**.
2. Open `supabase/schema.sql` in this repo, copy the whole file, and paste it into the editor.
3. Click **Run**. It should finish with no errors (a "Success" message).
4. Check **Table Editor** → you should see 11 new tables: `profiles`, `squads`, `user_missions`, `evidence`, `confirmation_requests`, `applications`, `coffee_chats`, `interviews`, `xp_events`, `user_badges`, `activity_feed`.
5. Check **Database** → **Replication** → the `supabase_realtime` publication should list `confirmation_requests`, `activity_feed`, `applications` and `profiles`.
6. If you ever edit `schema.sql` later, just re-run the whole file in the SQL Editor again — every statement is written to be safe to re-run.
**How the user verifies on the phone (docs/08 Step 2 acceptance criteria):**
1. Run `supabase/schema.sql` first (above) — sign-up needs the `profiles` table to exist for the launch gate to work past the first screen.
2. `npx expo start` (add `--tunnel` if the iPhone can't reach the laptop), scan the QR code. The app should open on **Welcome** (burnt-orange "Create account" button, outlined "Log in" button) with no red error screen.
3. Tap **Create account** → enter an email and a password of 6+ characters → tap **Create account**. You should land on the **Onboarding** placeholder screen.
4. In the Supabase dashboard → **Authentication** → **Users**, the new email should appear.
5. Fully close the Expo Go app and reopen it. You should still be logged in, and it should land back on **Onboarding** (a placeholder screen is fine — Step 3 builds the real one).
6. On the Onboarding placeholder, tap **Log out** (a temporary button added just for this check — Settings, with the real log-out, is Step 9). You should land back on **Welcome**.
7. Tap **Log in**, enter the same email with the **wrong** password. You should see "Wrong email or password." inline, with no crash.
**Next step:** Step 3 – Onboarding + squad create/join
**Notes for the next agent:**
- The Supabase schema is written but **unverified against a live database** — I could not run it myself (no access to the user's Supabase dashboard, per AGENTS.md §8). Confirm with the user that they've run it before building further on top of it.
- Onboarding (Step 3) is the first thing that will actually `INSERT` into `profiles`. Use `profilesRepo.ts`'s snake_case/camelCase conversion pattern for any new repo functions, and remember the RLS insert policy requires `id = auth.uid()`.
- Squad setup (Step 3) will need a `squadsRepo.ts`: creating a squad is a plain `INSERT` (RLS requires `created_by = auth.uid()`) followed by an `UPDATE` on your own profile's `squad_id`; joining one calls the `join_squad(code)` RPC already written in `schema.sql` and must handle its two named errors (`CODE_NOT_FOUND`, `SQUAD_FULL`) with friendly messages, the same pattern `AuthContext.tsx`'s `friendlyAuthError` uses.
- The launch gate currently re-fetches the profile on every change to `session?.user.id` via a plain `useState`/`useEffect` in `app/_layout.tsx` — there's no `GameContext` yet (that's listed in `docs/07` §2 but not asked for until later). Once Step 3+ needs the profile in more than one place, that's the natural point to introduce it, rather than fetching it again here.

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

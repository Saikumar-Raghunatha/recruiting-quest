# 10 – Ready-to-Paste Prompts for the Coding Agent

How to use:
- Paste **one prompt per step** into the coding agent (Claude Code, Codex, or any other), in order.
- Wait until the step's phone checks pass (docs/08) before pasting the next one.
- Every prompt starts the same way on purpose: the agent re-reads the rules each time, so switching tools mid-build is safe.
- Text in `<angle brackets>` is for you to fill in.

---

## Handover prompt (new tool, new session, or after a break)

```
You are continuing an in-progress project. Before writing any code:
1. Read AGENTS.md completely and follow its rules.
2. Read PROGRESS.md: note the last completed step, the next step, Environment, Known issues and Decisions.
3. Read docs/08-build-plan.md and every doc listed for the next step.
4. Run `git status` and `git log --oneline -5` and `npx tsc --noEmit`, and tell me if anything is uncommitted or broken.
Then give me a 5-line summary: what's done, what's next, any open issues, and anything in PROGRESS.md that looks inconsistent with the code.
Do NOT start building until I reply "go".
```

---

## Step 1 – Scaffold, theme, navigation shell

```
Read AGENTS.md, PROGRESS.md, docs/01-architecture.md, docs/03-screens-navigation.md (§2, §6), docs/07-project-structure.md and docs/08-build-plan.md (Step 1). Follow AGENTS.md rules.

Do ONLY Step 1:
1. Create an Expo + TypeScript + Expo Router app IN THE CURRENT REPO FOLDER (it already contains docs/, AGENTS.md, CLAUDE.md, PROGRESS.md — keep them). The Expo SDK must be 58 (Expo Go on my iPhone supports SDK 58.0.0). The default create-expo-app template may be an older SDK, so use the versioned template: `npx create-expo-app@latest --template default@sdk-58`, then confirm package.json shows expo ~58. If the folder isn't empty, create in a temp folder and move the files in, keeping docs/, AGENTS.md, CLAUDE.md, PROGRESS.md. Remove the template's example screens/components we don't need.
2. Turn on TypeScript strict mode.
3. Create the folder structure from docs/07 §2 (empty folders can hold a placeholder index or .gitkeep).
4. src/theme/index.ts: dark background, burnt orange #BF5700 accent, text colors, spacing scale, radii, font sizes.
5. Create every route file from docs/03 §6 as a simple placeholder screen showing its name. (tabs)/_layout.tsx: 5 tabs — Journey, Log, Squad, Stats, Me — with @expo/vector-icons icons and the accent color on the active tab. For now, app/_layout.tsx opens straight into the tabs (the launch gate comes in Step 2).
6. src/config.ts reading all EXPO_PUBLIC_* values listed in docs/01 §6, with safe defaults (AI provider "none" if no key, DEV_TOOLS false if missing).
7. .env.example with every key (blank values) and .gitignore that includes .env.
8. app.json: name "Recruiting Quest", dark user interface style, primary color #BF5700.
9. Fill PROGRESS.md → Environment with the SDK and Node versions.

Finish per AGENTS.md "Definition of done" (no tests yet), then tell me exactly how to run it on my iPhone and what I should see.
```

---

## Step 2 – Database, Supabase client, auth, launch gate

```
Read AGENTS.md, PROGRESS.md, docs/01 (§4.8, §6, §7), docs/02-data-model.md (all), docs/03 (§3, screens 1–3) and docs/08 (Step 2). Follow AGENTS.md rules.

Do ONLY Step 2:
1. Write supabase/schema.sql that I will paste into the Supabase SQL editor once. It must:
   - create every table in docs/02 §4 with the exact columns, types, defaults, allowed values (CHECK constraints) and foreign keys;
   - profiles.id is a uuid primary key WITHOUT a foreign key to auth.users (bots need random ids); RLS ties real users via auth.uid();
   - enable RLS on every table and create the policies in docs/02 §6, using a SECURITY DEFINER helper function my_squad_id() to avoid recursive policies;
   - confirmation_requests: only the assigned reviewer can update status while it is 'pending'; CHECK that status in ('approved','rejected') requires char_length(comment) >= 10;
   - a SECURITY DEFINER function join_squad(code text) that checks the code exists and the squad isn't full (count of profiles < max_size), sets the caller's squad_id, and returns the squad row; raise clear errors 'CODE_NOT_FOUND' and 'SQUAD_FULL';
   - add confirmation_requests, activity_feed, applications and profiles to the supabase_realtime publication;
   - be safe to re-run (use IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS).
2. npx expo install @supabase/supabase-js expo-sqlite. Create src/lib/supabase.ts following Supabase's current Expo quickstart (session persisted on device, auto-refresh paused when the app is in background).
3. src/context/AuthContext.tsx: session state, signUp, signIn, signOut, friendly error messages.
4. Screens: Welcome, Sign up, Log in (docs/03 #1–3) using the theme and reusable Button/TextField components.
5. Launch gate in app/_layout.tsx (docs/03 §3): not logged in → (auth)/welcome; logged in but no profile row → (setup)/onboarding; profile but squad_id null → (setup)/squad-setup; else → tabs. Onboarding/squad-setup stay placeholders.
6. src/repo/profilesRepo.ts with getMyProfile().

When done, give me: (a) the exact steps to run schema.sql in Supabase, (b) the phone checks from docs/08 Step 2. Then finish per Definition of done.
```

---

## Step 3 – Onboarding + squad create/join

```
Read AGENTS.md, PROGRESS.md, docs/02 (§4.1–4.3, §6), docs/03 (screens 4–5), docs/04 §2 and docs/08 (Step 3). Follow AGENTS.md rules.

Do ONLY Step 3:
1. npx expo install @react-native-community/datetimepicker expo-clipboard.
2. Onboarding screen (docs/03 #4): display name, target role chips, target date picker, hours/week stepper (1–40, default 8). Validate all fields.
3. On "Start my quest": create the profile row (id = auth user id) and create the base missions from docs/04 §2 as user_missions rows (Stage 1 'available', Stages 2–5 'locked'). Put the base mission templates in src/game/catalog.ts now (only what's needed: key, stage, title, description, evidence type, log kind, target, difficulty, built-in tip).
4. Squad setup screen (docs/03 #5): Create (name → generate a unique 6-char uppercase code without confusing characters 0/O/1/I, insert squad, set my squad_id, show code + Copy + Continue) and Join (code → call join_squad RPC; show "Code not found" / "Squad is full (n/n)").
5. src/repo/squadsRepo.ts and missionsRepo.ts (createBaseMissions, listMyMissions).
6. Write an activity_feed item 'joined_squad' when someone creates or joins.
7. The launch gate now routes correctly through these screens.

Finish per Definition of done and list the TWO-PHONE checks from docs/08 Step 3.
```

---

## Step 4 – Catalog, Journey map, link missions, Dev tools

```
Read AGENTS.md, PROGRESS.md, docs/03 (Journey #6, Mission detail #11, Me #10), docs/04 §2, docs/05 (§2, §3, §5, §6.2, §6.4) and docs/08 (Step 4). Follow AGENTS.md rules.

Do ONLY Step 4:
1. Complete src/game/catalog.ts: stages (name + icon), ALL mission templates (base + recommendation, docs/04 §2 and §4) with XP per docs/05 §2, approval checklists (docs/05 §6.2), allowed link sites (docs/05 §6.4), badge definitions (docs/05 §5), level table (docs/05 §3). Data only, no logic.
2. src/game/links.ts: validateLink(templateKey, url) per docs/05 §6.4. Set up Jest with jest-expo (npx expo install jest-expo jest @types/jest -- --save-dev, plus "test" script) and write __tests__/links.test.ts (the link cases in docs/05 §9).
3. Journey screen: stage "islands" with mission nodes in 4 states (locked / available / pending_approval / completed) using StageIsland and MissionNode components. Tap → mission/[id].
4. Mission detail: title, stage, difficulty stars, XP reward, description, built-in tip, and evidence UI for type 'link' (validate → save evidence row → mark completed). For 'log_count' and 'approval' show a "Coming in a later step" placeholder.
5. Stage unlock rule (docs/04 §2): after any completion, if all base missions in the current stage are completed, unlock the next stage and update profiles.current_stage.
6. Me tab: basic profile info + a "Dev tools" section only when config DEV_TOOLS is true, with "Unlock all stages".
Do NOT award XP yet (Step 6).

Finish per Definition of done and list the phone checks.
```

---

## Step 5 – Log tab, entries, log_count missions

```
Read AGENTS.md, PROGRESS.md, docs/02 (§4.6–4.8, §5), docs/03 (Log #7, Add/edit #12), docs/04 (§2 counting rules, §3) and docs/08 (Step 5). Follow AGENTS.md rules.

Do ONLY Step 5:
1. src/repo/logsRepo.ts: CRUD for applications, coffee_chats, interviews (own rows only).
2. Log tab: segmented control Applications | Coffee chats | Interviews; lists newest first; status chip on applications; empty states; floating + button.
3. log-entry modal (route params: kind, optional id): add/edit/delete for all three kinds with validation; application status selector; interview optional link to an application.
4. src/game/stats.ts: buildUserStats(rows, profile, today) → UserStats exactly as docs/04 §3 (pure). Add __tests__/stats.test.ts (response rate incl. 0 applications, this-week count with Monday start).
5. log_count missions: after any log change, recompute counts (base = all entries; recommended = entries created at/after mission.created_at; 'offer' = applications with status 'offer') and auto-complete missions that reached target (save an evidence row with note "Count reached N"). Mission detail shows "7 / 10" progress and an "Add …" button that opens the modal.
6. src/utils/dates.ts: localDay, mondayOf, isThisWeek, daysAgo.
Still no XP (Step 6).

Finish per Definition of done and list the phone checks.
```

---

## Step 6 – XP, levels, streaks, badges, reward overlay

```
Read AGENTS.md, PROGRESS.md, docs/05 (all except §6.1, §6.5) and docs/08 (Step 6). Follow AGENTS.md rules.

Do ONLY Step 6:
1. Pure logic in src/game: xp.ts (mission XP from catalog, per-entry XP with 60/day cap, levelFor(xp), progress within level), streaks.ts (update rule table docs/05 §4 + display rule + milestone detection), badges.ts (newBadges), raid.ts (progress + "already paid this week?" check by reason RAID_<year>-W<week>).
2. Tests: __tests__/xp.test.ts, streaks.test.ts, badges.test.ts, raid.test.ts covering every row in docs/05 §9 for those areas.
3. src/repo/xpRepo.ts and badgesRepo.ts.
4. processEvent() in GameContext following docs/05 §8 steps 1–7 (step 8, the engine, comes in Step 8 — leave a clearly marked hook). Call it on: mission completed, log entry added. recomputeProfile(userId) per docs/05 §4.
5. HeaderBar component (level + title, XP bar, 🔥 daily, 📅 weekly) shown on all tabs.
6. RewardOverlay (+XP, LEVEL UP, badge card; ~2 s, tap to dismiss) with expo-haptics (npx expo install expo-haptics). Use React Native's built-in Animated API.
7. Me tab: badges grid (earned in color, unearned grey).
8. Feed items for mission_completed, level_up, badge_earned.

Finish per Definition of done and list the phone checks.
```

---

## Step 7 – Approvals + Realtime + feed

```
Read AGENTS.md, PROGRESS.md, docs/01 §5C, docs/02 §4.5, docs/03 (Mission detail approval part, Squad #8 feed + pending reviews, Review #13, Banner O2), docs/05 (§2 review XP, §6.1–6.3) and docs/08 (Step 7). Follow AGENTS.md rules.

Do ONLY Step 7:
1. src/game/reviewer.ts: pickReviewer(requesterId, members, history) per docs/05 §6.1 (pure) + __tests__/reviewer.test.ts.
2. src/repo/approvalsRepo.ts: createRequest (assigns reviewer), respond(approve/reject, comment), listForSquad. src/repo/feedRepo.ts.
3. Mission detail for 'approval': optional link (validated if the template has allowed sites), "Ask squad to confirm" (disabled with "Invite a squadmate first" if no eligible reviewer), states: waiting for <name> / approved by <name> + comment / rejected + comment + retry.
4. SquadContext: load squad, members, feed, requests; subscribe with Supabase Realtime to confirmation_requests and activity_feed for my squad; clean up subscriptions on logout/unmount. On app foreground, re-fetch (catches missed events).
5. ApprovalBanner (global, in app/_layout.tsx): reviewer sees "<name> asks you to confirm: <mission>" → opens review modal; requester sees "<name> approved/rejected your <mission>". Auto-hide after 6 s.
6. Review modal: mission, requester, Open link, catalog checklist (all must be ticked to Approve), comment ≥10 chars (required for both), Approve/Reject. Only the assigned reviewer can act; others see read-only.
7. When the requester's phone receives 'approved': complete the mission and run processEvent (XP, badges, feed). If 'rejected': mission back to 'available'. On app open, process any answered requests not yet handled. Reviewer gets +15 review XP (max 3/day) via processEvent.
8. Squad tab: pending reviews for me + live activity feed (newest first, relative times), with pull-to-refresh as a manual backup for missed Realtime events.

Finish per Definition of done and list the TWO-PHONE checks from docs/08 Step 7, including the reject path and "can't review own request".
```

---

## Step 8 – Mission engine + recommendations

```
Read AGENTS.md, PROGRESS.md, docs/04 (§3–§5, §8 T1–T9) and docs/08 (Step 8). Follow AGENTS.md rules.

Do ONLY Step 8:
1. src/game/engine.ts: recommend(stats, existingMissions, now) with rules R1–R5 in priority order, weeklyPace, reason strings exactly as docs/04 §4, guard rails (no duplicates, 7-day cooldown, max 3 open). Pure.
2. __tests__/engine.test.ts implementing T1–T9 exactly.
3. Run the engine at the trigger points in docs/04 §5 (connect the Step 6 hook in processEvent; also after log edits/deletes and on app foreground). Save results as user_missions (source 'recommended', status 'available', reason filled, title/description/tip from the catalog).
4. Journey: "Recommended for you" section above the stages, cards with title + reason line; tap → mission detail (which shows the reason).
5. Dev tools: "Add 15 test applications" (status 'applied', dated today).

Finish per Definition of done and list the phone checks.
```

---

## Step 9 – AI provider + toggle + fallback

```
Read AGENTS.md, PROGRESS.md, docs/01 (§4.6, §6), docs/04 (§6, §7, §8 T10–T11), docs/03 Settings #14 and docs/08 (Step 9). Follow AGENTS.md rules.

Do ONLY Step 9:
1. src/ai/types.ts (AIProvider, PersonalizeInput, PersonalizeOutput exactly as docs/04 §6.3).
2. src/ai/openaiCompatible.ts: POST {baseUrl}/chat/completions with plain fetch, Bearer key, model from config, the system + user messages from docs/04 §6.4, temperature 0.7, max_tokens 600, response_format json_object (retry once without it if the provider returns 400 for that option), 8-second timeout via AbortController. Throws on any failure.
3. src/ai/noAI.ts; src/ai/index.ts getProvider() from config (none if no key).
4. src/ai/parse.ts: extract first "{" to last "}", JSON.parse, validate per docs/04 §6.6, and trim lengths. Discard the entire reply if any mission ID was not sent, including mixed replies. Keep the engine's selected missions and use their built-in titles and tips. __tests__/aiParse.test.ts with T10, T11, a valid case, a garbage case, and a mixed-ID case that verifies the full fallback and unchanged mission selection.
5. personalizeMissions(missions): one batch call when the engine creates recommendations and when a stage unlocks; send ONLY the fields in docs/04 §6.3 (no names, emails, companies); save ai_title/ai_tip; never throws to the caller (log + fallback). Skip if profile.ai_enabled is false, no key, or offline.
6. Display rule from docs/04 §7 everywhere titles/tips appear, with a ✨ tag when AI text is shown.
7. Settings screen: AI toggle (saves profiles.ai_enabled, UI switches instantly), provider status line ("Provider: gemini · ✓ key found" or "No key – using built-in missions"), Log out. Link from the Me tab gear icon.

Finish per Definition of done and list the phone checks, including running with the key removed.
```

---

## Step 10 – Squad tab + Stats tab

```
Read AGENTS.md, PROGRESS.md, docs/02 §5, docs/03 (Squad #8, Stats #9), docs/05 §7 and docs/08 (Step 10). Follow AGENTS.md rules.

Do ONLY Step 10:
1. Squad tab: squad card (name, invite code tap-to-copy, members n/max), weekly raid card (target, progress bar, days left), members list (avatar initial, name, level, applications this week, daily streak), then the existing pending reviews and feed.
2. Raid progress updates live: subscribe to applications changes for my squad members (Realtime) and re-compute; raid completion payout via processEvent (once per week, docs/05 §7) + "🏁 Raid complete!" feed item.
3. Stats tab: StatTile grid (applications, response rate %, interviews, coffee chats, missions completed, total XP) and "this week vs last week" applications with ↑/↓.
All numbers come from src/game/stats.ts — no new formulas in screens.

Finish per Definition of done and list the TWO-PHONE checks.
```

---

## Step 11 – Sample history + reset

```
Read AGENTS.md, PROGRESS.md, docs/06-sample-data.md (all), docs/05 §4 recomputeProfile, and docs/08 (Step 11). Follow AGENTS.md rules.

Do ONLY Step 11:
1. src/game/sampleData.ts: pure generators buildVariantA(userId, today) and buildVariantB(userId, today) returning rows (applications, coffee chats, interviews, mission completions with evidence, xp events, feed items) with RELATIVE dates exactly as docs/06 §4–§7. Variant choice: squad creator → A, else → B. XP events are produced by replaying the real XP rules (docs/06 §6), with guaranteed activity on day −2, −1, 0 and every one of the last 4 weeks.
2. Tests: __tests__/sampleData.test.ts — Variant A gives 18 apps / 1 response, B gives 12 / 3 interviews / 0 offers; no date in the future; recommend() on the result gives the missions listed in docs/06 §4 and §5.
3. loadSampleHistory(userId): only fills missions not already completed; then recomputeProfile, newBadges, stage update, run the engine. Allowed once per account (store a flag, e.g. an xp_events row with reason 'SAMPLE_LOADED', or a profile column if you add it to schema + docs).
4. resetMyProgress(userId) per docs/06 §8.
5. Settings: "Load sample history" and "Reset my progress", each with a confirmation dialog, a loading state, and a success message.

Finish per Definition of done and list the TWO-PHONE checks.
```

---

## Step 12 – Polish + demo rehearsal

```
Read AGENTS.md, PROGRESS.md, docs/03 §5 (demo script), docs/09-risks.md and docs/08 (Step 12). Follow AGENTS.md rules.

Do ONLY Step 12:
1. Review every screen for: loading indicators on slow calls, friendly error messages (no raw error text), empty states, nothing cut off on a small iPhone screen, keyboard not covering inputs (KeyboardAvoidingView / ScrollView).
2. Search for unhandled promises and missing try/catch around repo and AI calls; fix them.
3. app.json: name, slug, icon background #BF5700, splash background dark.
4. README.md: what the app is, setup (.env keys, run schema.sql, npx expo start [--tunnel]), the demo script, the backup-account plan.
5. Go through docs/09-risks.md "Demo-day checklist" and tell me which items I must do by hand.
6. Do not add new features.

Then I will run the demo script twice. Finish per Definition of done.
```

---

## Utility prompt – something is broken

```
Read AGENTS.md and PROGRESS.md. Something is broken: <describe what you did, what you expected, what happened, and paste the exact error text or describe the red screen>.
1. Explain the most likely cause in plain words before changing code.
2. Make the smallest fix that solves it; don't refactor unrelated code.
3. Run tsc, tests and expo-doctor.
4. Add the issue + fix to PROGRESS.md (Known issues → mark resolved) and commit "Fix: <summary>".
```

## Utility prompt – Should items (only after Step 12 passes)

```
Read AGENTS.md, PROGRESS.md, docs/01 §8 (Should list) and the relevant docs section. Build ONLY Should item #<N>: <photo evidence | challenge an approval | XP chart | bots>. List any package to install (must be on the docs/07 allowed list) and any SQL I must run (e.g. a Storage bucket + policies) BEFORE writing code, and wait for my "go". Finish per Definition of done.
```

# PROGRESS.md

> The coding agent updates this file at the end of **every** step, before committing.
> A new agent must be able to continue from this file + AGENTS.md + docs/ alone.

## Current status
- **Last completed step:** Step 11 – Sample history and account reset. Automated checks passed. The authenticated two-phone checks are pending.
- **Next step:** Check Settings and both themes on the demo phones and run the full Step 12 script twice. Verify live account flows, sync, keyboard behavior, and that Dev tools are hidden.
- **Overall state:** Step 12 code and README are ready for rehearsal. The user confirmed the iPhone header issue is fixed. TypeScript, all 98 Jest tests, Expo Doctor (20/20), both mobile bundles, the local database integration checks, and a synthetic Gemini request passed. One simulator run passed the core two-account demo using the live Supabase project. The remaining simulator checks and the two physical-phone rehearsals are pending.
- **Supabase SQL:** Use `supabase/schema.sql` for a new project. For the existing demo project, apply [the application tailoring migration](supabase/migrations/20261129_application_tailoring.sql) after the weekly raid and sample history migrations. The tailoring migration passed local PostgreSQL checks and is pending on hosted Supabase. The hosted app could read squad settings in the simulator. Run [the optional squad size migration](supabase/migrations/20261129_squad_size_optional.sql) after [squad settings](supabase/migrations/20261129_squad_settings.sql) to enable unlimited squads, then run [the multiple squads migration](supabase/migrations/20261129_squads_multiple.sql) and [the streak rules migration](supabase/migrations/20261129_streak_rules.sql). Then run [the squad encouragements migration](supabase/migrations/20261130_squad_encouragements.sql) (Nudge & Cheer) — it needs `squad_members`/`in_active_squad()` from the multiple-squads migration. Finally, run [the shared job leads migration](supabase/migrations/20261201_shared_job_leads.sql) (job leads and referrals, also needs `in_active_squad()` and replaces `capture_squad_mission_credit()`).

### Step 12 follow-up – Sponsorship Board (2026-12-01)

- **Built:** Squad opens a searchable, filterable board. Company cards show the latest report, confirmations, stale evidence, and conflicting yes/no reports. Application and coffee chat company fields link to the matching card or a prefilled report. The board and cards display the community disclaimer, and each card has a copyable recruiter question.
- **Privacy and XP:** Reports are anonymous by default and visible only within their active squad. The raw tables are private. A report earns 15 XP and a confirmation earns 5 XP, with a combined three-award cap per member and squad per local day. The zone that starts an award day applies through that day.
- **Schema:** Apply [20261201_sponsorship_board.sql](supabase/migrations/20261201_sponsorship_board.sql) in the hosted Supabase SQL Editor after pending earlier migrations. Fresh projects use `supabase/schema.sql`.
- **Checks:** TypeScript, 273 Jest tests, Expo Doctor (20/20), both mobile exports, 12 local SQL suites, migration replay, and schema replay passed.
- **Known issues:** The hosted migration and [physical-phone checks](docs/08-build-plan.md#step-12-follow-up--sponsorship-board), including card navigation, clipboard and the live cross-squad flow, remain pending.

### Step 12 follow-up – Personal streak chip (2026-12-01)

- **Built:** The shared header shows one daily streak chip and a streak details sheet. Best week counts distinct saved local activity dates in a Monday–Sunday week, using the active membership’s existing streak history. The sheet retains the available one-day freeze action. The Squad tab displays individual member streaks.
- **Checks:** TypeScript, 270 Jest tests, Expo Doctor (20/20), and both mobile exports passed. The dark Journey header rendered with one chip and its adjacent info icon in iOS Expo Go.
- **Known issues:** Tapping through the sheet, including light mode, small-screen layout and enlarged text, still needs the [phone checks](docs/08-build-plan.md#step-12-follow-up--personal-streak-chip).

### Step 12 follow-up – Pending request nudges (2026-12-01)

- **Built:** The active squad’s **Requests you sent** cards show a requester-only Nudge action, relative send time and 24-hour cooldown. The server accepts a maximum of three sends per pending request. The reviewer gets one latest private notice per request in the banner and **Nudges for you**, with a direct link to the review. Nudge sends do not post to the squad feed or grant XP.
- **Schema:** Run [20261201_request_nudges.sql](supabase/migrations/20261201_request_nudges.sql) after the mock interview brief migration and any earlier pending squad migrations. Fresh projects use `supabase/schema.sql`. The migration adds separate sender timing and reviewer notice rows plus optional native push registrations.
- **Delivery:** The Expo Go and Personal Team builds use the in-app notices. A credentialed development build can optionally use the scoped Expo push setup in the [build plan](docs/08-build-plan.md#optional-native-push-setup). The Follow-up reminders switch disables the device’s push registration while preserving the in-app notice.
- **Checks:** TypeScript, 269 Jest tests, 11 local SQL suites including simulated push, schema and migration replay, Expo Doctor (20/20), and both mobile exports passed.
- **Known issues:** The hosted migration, Supabase Realtime delivery, and the [physical two-phone checks](docs/08-build-plan.md#step-12-follow-up--pending-request-nudges), including live push on a credentialed build, remain pending.

### Step 12 follow-up – Mock Interview Quest brief (2026-12-01)

- **Built:** The requester selects a squadmate and sends an interview brief. The reviewer gets nine static questions, can save question picks on the device, and submits a strongest answer, one improvement and a 1–5 score. The optional comment stays private with the other feedback. The existing approval transaction completes the mock for 60 XP. A solo squad can copy its invite link.
- **Schema:** Run [20261201_mock_interview_brief.sql](supabase/migrations/20261201_mock_interview_brief.sql) in the hosted Supabase SQL Editor after [20261201_interview_stage.sql](supabase/migrations/20261201_interview_stage.sql). Fresh projects use `supabase/schema.sql`. The private review table references the existing request. The designated reviewer can still open a valid old attachment and submit private feedback on a legacy pending request.
- **Checks:** TypeScript, 239 Jest tests, Expo Doctor (20/20), both mobile exports, ten local SQL suites, migration replay, and schema replay passed.
- **Known issues:** The hosted migration and the [two-phone acceptance checks](docs/08-build-plan.md#step-12-follow-up--mock-interview-quest-brief), including the invite clipboard, live request, job link, and reward overlay, remain pending.

### Step 12 follow-up – Interview stage (2026-12-01)

- **Built:** Mock Interview Quest appears first, uses squad feedback and unlocks the real interview in the same membership. The real mission uses a self-reported log for its one-time 250 XP reward. The existing capped per-entry interview XP still applies. Each real round has an owner-only log, and its squad feed celebration shares the company and role.
- **Reminders:** A timed interview can schedule **Log how it went** one minute after the selected time. Prep can be scheduled 24 hours before, 2 hours before or both under the existing Follow-up reminders switch. Date-only interviews use the saved default reminder time when prep is selected. Taps open the saved round.
- **Schema:** Run [20261201_interview_stage.sql](supabase/migrations/20261201_interview_stage.sql) in the hosted Supabase SQL Editor after [20261201_membership_progress.sql](supabase/migrations/20261201_membership_progress.sql). Fresh projects use `supabase/schema.sql`. The migration backfills linked roles, retains existing completions, clears pending real-interview confirmations, and restricts interview reads to owners.
- **Checks:** TypeScript, 227 Jest tests, Expo Doctor (20/20), both mobile exports, and nine local SQL suites passed. The interview suite passed on a fresh schema, an upgrade, migration replay, and full schema replay.
- **Known issues:** The hosted migration and [two-phone checks](docs/08-build-plan.md#step-12-follow-up--interview-stage), including live squad feed, native alert delivery and cold-start notification taps, are pending. The extra web export stopped on an unresolved `expo-sqlite` WebAssembly asset.

### Step 12 follow-up – Schema replay with legacy feed rows (2026-12-01)

- **Fix:** The weekly raid section can replay on a database with historical feed types outside the current list. It preserves those rows and continues to reject unsupported types on new writes.
- **Checks:** Reproduced the hosted `23514` error locally, then passed the schema replay and standalone weekly raid migration with a legacy row. The eight current PostgreSQL suites also passed.
- **Hosted follow-up:** Replace the SQL Editor contents with the updated [schema.sql](supabase/schema.sql) and rerun it. Confirm it finishes, then follow the existing [two-phone acceptance checks](docs/08-build-plan.md#step-12-follow-up--membership-progress-isolation).

### Step 12 follow-up – Membership progress isolation (2026-12-01)

- **Built:** The active squad controls Journey, mission and stage progress, XP and caps, streaks, badges, Stats, and follow-up nudges. The application and coffee-chat forms default to the active squad and allow explicit additional tags. A shared application earns status XP once per status per membership. Removing a tagged log affects only the selected membership. Leaving archives the membership, and rejoining restores it.
- **Privacy and migration:** Legacy history is assigned to the stored selected membership or the only membership. With an invalid or missing pointer and several memberships, the most recently joined active squad is used. Legacy history feeds individual progress. Its logs and derived totals are excluded from peer visibility and the shared weekly meter. History without a roster membership is retained in legacy storage. Apply [20261201_membership_progress.sql](supabase/migrations/20261201_membership_progress.sql) after [20261201_log_duplicates.sql](supabase/migrations/20261201_log_duplicates.sql), then run the updated app. Fresh projects use `supabase/schema.sql`.
- **Checks:** TypeScript, 223 Jest tests, Expo Doctor (20/20), iOS and Android exports, eight local PostgreSQL suites, and an upgrade test with migration replay passed.
- **Known issues:** The hosted migration, authenticated Supabase Realtime, and the [two-phone acceptance checks](docs/08-build-plan.md#step-12-follow-up--membership-progress-isolation), including native notification behavior, are pending.

### Step 12 follow-up – Duplicate log entries (2026-12-01)

- **Root cause:** The former coffee-chat trigger grouped by person and date, ignoring company. The application RPC also used the date. Two same-pair rows on different dates reproduced the report against the pre-fix schema. The reported hosted rows were unavailable for inspection.
- **Built:** Trimmed, case-insensitive pairs drive duplicate warnings, per-entry XP, mission progress, and stage unlocks. A confirmed repeat can stay in Log. The Save lock stays held through confirmation and the network write. Log offers a review with explicit confirmations for merges and deletions.
- **Merge:** Keeps the most complete entry, fills missing fields, and retains the earliest pending reminder. Historic XP remains in the ledger. Application interview links move to the surviving entry. Coffee chat notification transfers use the schedule stored on the device performing the merge.
- **Schema:** Apply [20261201_log_duplicates.sql](supabase/migrations/20261201_log_duplicates.sql) in Supabase SQL Editor after the application details and coffee-chat details migrations. Fresh projects use `supabase/schema.sql`.
- **Checks:** TypeScript, 225 Jest tests, Expo Doctor (20/20), and both mobile bundles passed. Local PostgreSQL passed fresh schema, upgrade, migration replay, and duplicate merge tests. Log rendered in headless iPhone Expo Go.
- **Known issues:** Hosted migration, the [phone acceptance checks](docs/08-build-plan.md#step-12-follow-up--review-duplicate-entries), and actual notification delivery after a merge remain pending.

### Step 12 follow-up – Stage unlock rules (2026-11-30)

- **Built:** Finishing Foundation still opens Network. Two saved coffee chats open Apply. A saved application opens Interview after Apply, including applications logged earlier. Finishing the Interview base missions still opens Offer.
- **Persistence and copy:** Unlocks use the existing mission statuses and profile stage. Deleting the logs that qualified leaves the stage open. Existing histories are caught up on load. Journey displays the saved counts and celebrates a newly earned log unlock once. Both logging missions explain their respective unlocks and keep their completion goals and rewards.
- **Checks:** TypeScript, 221 Jest tests, Expo Doctor (20/20), and both mobile bundles passed. Journey rendered in Expo Go on a headless iPhone simulator started from the command line.
- **Known issues:** The interactive [phone acceptance checks](docs/08-build-plan.md#step-12-follow-up--stage-unlock-rules), including the live celebration and existing-account catch-up on the hosted project, remain pending.

### Step 12 follow-up – Launch 10 Applications (2026-11-30)

- **Built:** The Stage 3 detail page uses the fixed title and general guidance, the collapsed **Mission tip**, and two progress bars using `applicationCounts`. The card explains what is left, checks off met targets, and retains **Add application** as the primary action until completion.
- **Completion:** An unlocked mission that already meets both targets completes when opened through the existing one-time 120 XP award. Completed missions still show live counts when reopened. The mission remains complete when those counts fall. No migration is needed.
- **Checks:** TypeScript, 207 Jest tests, Expo Doctor (20/20), both mobile bundles, and both fresh and upgraded local SQL suites passed. iPhone Expo Go with a local fixture showed the exact tip, form link, progress, completion, and lower live counts after reopening.
- **Known issues:** The [physical-device checks](docs/08-build-plan.md#step-12-follow-up--launch-10-applications) and an end-to-end save and delete on the hosted project remain unverified for this mission.

### Step 12 follow-up – Application logging (2026-11-30)

- **Built:** Add and Edit application validate the required fields and local application date, normalize optional HTTPS links, warn on duplicates, and support source, contact, deadline, and tailoring notes. Log shows saved links and follow-up status. After saving, the confirmation reports the current application count for a new log and the XP earned. `applicationCounts` exposes total and tailored application counts without UI.
- **Rewards and reminders:** Changing a saved application to Responded, Interviewing, or Offer pays 10, 40, or 100 XP outside the per-entry cap. Rejected pays 0. Status claims survive deletion and re-adding the same normalized company, role, and applied date. Application reminders use the coffee chat scheduler, permission flow, existing setting value, and local-time picker.
- **Schema:** Run all of [20261130_application_details.sql](supabase/migrations/20261130_application_details.sql) in Supabase SQL Editor after earlier pending migrations. Fresh projects use `supabase/schema.sql`. Active squadmates read application summaries through the existing squad policy. The owner view serves private fields.
- **Checks:** TypeScript, 203 Jest tests, Expo Doctor (20/20), and local PostgreSQL checks passed. SQL verification covered both a fresh schema and existing records across two runs of the migration. The Add application form rendered in Expo Go on the booted iPhone simulator.
- **Known issues:** Hosted migration, authenticated save and edit on the hosted project, and [iPhone and Android acceptance checks](docs/08-build-plan.md#step-12-follow-up--application-logging) remain pending, including physical-device alert delivery.

### Step 12 follow-up – Coffee chat logging (2026-11-30)

- **Built:** Required name and company with inline validation, local chat date limits, role/title, how you met, notes, follow-up date, and Thank-you sent. New drafts autosave on the device per account. Saved entries can be edited or deleted from Log. The coffee chat confirmation shows actual XP, mission progress, and any badges or level earned.
- **Schema:** For the existing project, run [the coffee chat details migration](supabase/migrations/20261130_coffee_chat_details.sql) in Supabase SQL Editor before using this form. It adds four fields and rejects new same-person/date duplicates while preserving old entries. Hosted application is pending. Fresh projects use `supabase/schema.sql`.
- **Checks:** TypeScript passed, 175 Jest tests passed, Expo Doctor passed 20/20, and iOS and Android bundles exported. Local PostgreSQL passed fresh schema, migration re-run, and authenticated CRUD and duplicate checks.
- **Known issues:** Hosted migration and [phone acceptance checks](docs/08-build-plan.md#step-12-follow-up--coffee-chat-logging) remain pending. The sandbox couldn’t connect to CoreSimulator.
- **Tip and note follow-up:** The three-coffee-chat mission uses the new fixed tip with either title. The optional “Something that stuck with you” note appears on the Log row and beside the existing follow-up date. TypeScript and all 177 Jest tests passed. On the phone, expand the mission tip with AI on and off, then save a chat with a note and follow-up date and check both places.

### Step 12 follow-up – Coffee chat reminders (2026-11-30)

- **Built:** Local date and time shortcuts, a themed reminder sheet, edit/snooze/done actions, notification permissions with a Settings recovery action, and a date-sorted Follow-ups due list. A notification tap opens the chat with a copyable draft. Settings controls alerts and the default time.
- **Storage:** Reminders and preferences persist in SQLite per account and device. Existing date-only follow-ups are available as picker starting dates. No Supabase schema change. Installed `expo-notifications` with `npx expo install` and kept SDK 58.
- **Checks:** TypeScript passed, all 189 Jest tests passed, Expo Doctor passed 20/20, and iOS and Android bundles exported. Tests cover scheduling, rescheduling, cancellation, account isolation, permission, and notification tap data.
- **Known issues:** [Real-device notification checks](docs/08-build-plan.md#step-12-follow-up--coffee-chat-reminders) are pending. Local notifications work in Expo Go, which uses the Expo Go identity and system settings. Verify cold-launch taps and app-specific settings in a development build if using one. Android delivery is best-effort.

### Step 12 follow-up – Journey follow-up nudges (2026-11-30)

- **Built:** Phone alerts use the contact’s name and the saved note, and taps open Journey. Journey shows the oldest due reminder, a due-count greeting, and a link to the remaining follow-ups in Log. Users can draft, snooze to tomorrow at the original local time, mark done, or dismiss that occurrence. The reminders toggle suppresses phone alerts and Journey nudges. No package or schema changes.
- **Checks:** TypeScript passed, all 195 Jest tests passed, Expo Doctor passed 20/20, and iOS and Android bundles exported. Tests cover notification content and replacement, delivery at the deadline without duplication, tab and stack tap routing, and due reminder selection.
- **Known issues:** [Real-device checks](docs/08-build-plan.md#step-12-follow-up--journey-follow-up-nudges) are pending, including notification taps from a closed app, multiple due reminders, and actions in both themes.

## Environment
| Item | Value |
|---|---|
| Expo SDK (must match Expo Go on the iPhone) | **58.0.0** — `expo` pinned at `~58.1.0`, created from template `default@sdk-58`; `npx expo install` reports "SDK 58.0.0 compatible" |
| Node.js version | **26.7.0** (npm 11.19.0) |
| React Native / React | 0.88.1 / 19.3.0 |
| Supabase project URL set in .env | **yes** — `.env` exists with real values (not committed; `.env.example` is the committed, blank-values template). Confirmed `.env` is **not tracked by git** (`git ls-files` shows only `.env.example`). |
| AI provider in .env | **gemini** (a key is present; Step 9 reads the provider, endpoint and model from `.env`) |
| DEV_TOOLS | **false** in the local `.env`. Restart Expo with `-c` and check that the Me tab has no Dev tools section. |
| Supabase schema | The live API recognizes the raid table and sample load/reset functions. Authenticated device tests will verify the live workflows. |

## Step checklist
| Step | Title | Status | Commit |
|---|---|---|---|
| 0 | Accounts and setup (user) | ⬜ | – |
| 1 | Scaffold, theme, navigation shell | ✅ | `a75005b` |
| 2 | Database, Supabase client, auth, launch gate | ✅ | `d3b9ba7` |
| 3 | Onboarding + squad create/join | ✅ | `0a8cda8` |
| 4 | Catalog, Journey map, link missions, Dev tools | ✅ | `21df4d6` |
| 5 | Log tab, entries, log_count missions | ✅ | `94fda17` |
| 6 | XP, levels, streaks, badges, reward overlay | ✅ | `aa5c771` |
| 7 | Approvals + Realtime + feed | ✅ | `a9f6b51` |
| 8 | Mission engine + recommendations | ✅ | `efded5d` |
| 9 | AI provider + toggle + fallback | ✅ | Step 9 commit |
| 10 | Squad tab + Stats tab + atomic weekly raid rewards | ✅ | Step 10 commit |
| 11 | Sample history + reset | ✅ | Step 11 commit |
| 12 | Polish + demo rehearsal | 🔄 | Step 12 WIP commit |

Legend: ⬜ not started · 🔄 in progress · ✅ done · ⚠️ done with known issues

## Known issues (open)
- [Step 12, shared job leads] Apply [the shared job leads migration](supabase/migrations/20261201_shared_job_leads.sql) on the hosted project, then run the two-phone checks (see the Step log entry). Same caveat as the two migrations below it: never run against any Postgres this session (no `psql`/Docker in this sandbox) — read it over before pasting it into the SQL Editor.
- [Step 12, nudge and cheer] Apply [the squad encouragements migration](supabase/migrations/20261130_squad_encouragements.sql) on the hosted project, then run the two-phone checks (see the Step log entry). Its SQL was never run against any Postgres this session — this sandbox has neither `psql` nor Docker, unlike some earlier migrations' "local PostgreSQL checks" — so read it over before pasting it into the SQL Editor.
- [Pre-existing, found while folding the encouragements migration into schema.sql] [The coffee chat details migration](supabase/migrations/20261130_coffee_chat_details.sql) (role/how-we-met/follow-up/thank-you columns, plus the duplicate-chat trigger) was never folded into `supabase/schema.sql` — `coffee_chats` in that file still lacks all four columns. A brand-new project started from `schema.sql` alone would be missing the fields the coffee chat form and its reminders feature (`follow_up_date`) depend on. Not fixed here (out of scope for this task, and not mine to fold without checking first); flag to the user before anyone runs a fresh `schema.sql` setup.
- [Step 12, streak rules] Apply the hosted migration before testing live qualifying actions and freezes on the demo phones.
- [Step 12, multiple squads] Apply the hosted migration, then run the two-phone checks. The simulator opened the updated app and a warm invite prefilled its code. A cold Expo Go launch started on Journey in two simulator attempts. Reopening the link while the app is running prefills the form, and the shared message also includes the invite code.
- [Step 12, optional squad size] The hosted migration and authenticated two-phone create, cap, and join checks are pending. The simulator reached the Squad tab and still showed the legacy limit.
- [Step 12, application tailoring] The hosted migration and the phone check for saving notes and earning the mission reward are pending.
- [Step 12] The user confirmed the header fix on iPhone. Xcode 27.2 and its iOS 27.2 runtime are installed. One core run passed in two simulators. Full small-iPhone checks and two consecutive runs on physical phones are pending.
- [Step 11] Authenticated sample load and reset passed in the simulators using the live Supabase project. The physical-phone checks remain pending.
- [Step 10] Invite copying and live raid progress passed in the simulators. The physical-phone checks remain pending.
- [Step 8, follow-up] **Recommendations are never deleted or dismissable.** Guard rail 4 (docs/04 §4) intentionally never auto-deletes a recommended mission, and there's no UI to manually dismiss/archive one either — if its rule stops firing, its reason just freezes in place ("Recommended `<date>`: ..."), and it sits in the "Recommended for you" section forever until the user completes it. With the 3-mission cap this can't grow unbounded, but a long-idle frozen recommendation sitting next to live ones could read as clutter or confuse a user. Not asked for in any step so far; flag to the user before Step 10/12 polish in case they want a "dismiss" action added.
- [Step 2] `profiles` write policies don't yet cover bot squad members (`is_bot = true`, the Should item in `docs/08` Step 11) — a bot has no `auth.uid()` of its own, so a real squadmate will need a policy letting them write bot rows in their own squad. Deferred until bots are actually built; noted in `supabase/schema.sql` with a comment.
- [Step 2] The Should item in `docs/02` §6 ("any squad member except the requester and reviewer can flag/challenge an approval") has no RLS policy yet — only the base approve/reject flow is implemented. Add it when the Challenge feature (docs/03 #13 Should item) is built.
- [Step 2] `npx expo start` followed by opening the dev server's web URL in a browser fails to bundle (`expo-sqlite`'s web implementation can't resolve its `.wasm` file under Metro's web SSR output). This does **not** affect the iPhone: the real native bundle Expo Go loads (verified via `npx expo export --platform ios`) compiles cleanly. Web was never in scope for this project (docs/01 §1, §7) — leaving this unfixed unless the user asks for web support.
- [Step 3] `src/game/catalog.ts`'s `description` text for each base mission (e.g. "Share a link to your résumé so your squad and the app can see it.") is **not** given verbatim anywhere in the docs — `docs/04` §2's base-missions table only has Title and Built-in tip columns, no Description column, even though `docs/02` §4.3/§7 requires `user_missions.description`/`MissionTemplate.description` to exist. I wrote one short, factual sentence per mission in the same style as the one example description `docs/04` §6.4 does give (for a *recommended* mission: "Revise your résumé and get a squadmate to approve it."). If these should read differently, they're only in one file to edit.
- [Step 3] `createSquad`/`joinSquad` post to `activity_feed` as a **best-effort** step after the real work (creating the squad row, or the `join_squad` RPC) already succeeded — a feed-post failure is logged with `console.warn` and swallowed, not thrown, so it can't undo a squad you already created or joined. This means it's possible (though unlikely) to end up in a squad with no "joined_squad" feed item for that join. Acceptable for now since the feed itself isn't rendered until Step 7/10.
- [Step 3] Onboarding's target date picker requires a date **strictly after today** (`minimumDate` = tomorrow) — not stated explicitly in the docs, but a "days to target" of 0 or negative didn't seem like a sensible thing to let someone pick. Relax this in Onboarding if the user wants today allowed.
- [Fix, resolved] Onboarding's "Start my quest" showed "Could not save your profile. Check your connection and try again." and left `profiles`/`user_missions` empty. Investigated by comparing every field Onboarding sends (display name, target role, target date, hours/week) against `supabase/schema.sql`'s columns, types, CHECK constraints (`target_role`'s allowed strings, `weekly_hours` 1–40) and the `profiles_insert`/`user_missions_insert` RLS policies (`id = auth.uid()` / `user_id = auth.uid()`) — **no mismatch found**; the code and schema agree exactly. Given that, and that `PROGRESS.md` already flagged `schema.sql` as possibly not (re-)run on the live project, the most likely cause is the live database missing/out-of-date RLS policies, not a code bug — see "Overall state" above. Fixed what's fixable from the code side: (1) every repo function and `AuthContext`'s `signUp`/`signIn` now log the raw Supabase error (message, code, details, hint) via `src/utils/devLog.ts` in dev, so the next failure shows the real Postgres error instead of only the friendly message; (2) `profilesRepo.createProfile` now `upsert`s instead of `insert`s, and `missionsRepo.createBaseMissions` now checks for existing rows first — so retrying "Start my quest" after a failed attempt (or a 2nd tap) can't fail on a duplicate-key error for a row that already saved. **Still needs from the user:** confirm `supabase/schema.sql` has been run on the live project; if the bug recurs, the new dev logs will show the exact error to act on.
- [Fix, resolved] "Create squad" failed the same way, and this time the cause **was** a real gap in `supabase/schema.sql`: `squads_select` only lets a member read a squad (`id = my_squad_id()`), but a plain client-side `INSERT ... .select().single()` runs that SELECT immediately after the insert, while the creator's own `profiles.squad_id` is still null — so the read-back always saw zero rows, even though the INSERT itself was allowed by `squads_insert`. `docs/02` §6 never actually defined this (it only said "anyone signed in may INSERT a new squad", which is true but incomplete — it doesn't mention the row has to be read back too). Fixed the same way `join_squad()` already solves the identical problem for joining: added a `create_squad(name)` SECURITY DEFINER RPC that does the whole create flow — generate the invite code, insert the squad, set the caller's `squad_id`, post the `joined_squad` feed item, return the row — server-side in one step, and removed the now-unnecessary (and now-insufficient on its own) `squads_insert` policy. `squadsRepo.createSquad` calls the RPC instead of inserting directly; all client-side invite-code generation is gone.
- [Step 4] `docs/04` §4's recommendation-mission table has no Description column (same gap Step 3 already found for base missions) and no `stage` column at all — recommendations show in their own "Recommended for you" section, not inside a stage island (`docs/03` #6), so no stage really applies. I authored one factual description per mission (reusing `docs/04` §6.4's own example text verbatim for `REC_REWORK_RESUME`: "Revise your résumé and get a squadmate to approve it."), and picked the stage each is thematically closest to (résumé → 1, networking/referrals → 2, applying → 3, interviewing → 4) purely so `user_missions.stage` (`NOT NULL`) has a sane value once Step 8 starts inserting these rows. None of this is reachable yet — nothing creates a recommended mission until Step 8 — so it's a forward-looking guess, not a tested behavior. Revisit when Step 8 actually inserts these.
- [Step 4] Journey disables tapping a **locked** mission node entirely (no navigation to Mission detail) — not stated explicitly in `docs/03` #6 ("Tap a mission to open Mission detail"), but letting a locked mission open its evidence UI would let someone submit evidence before the stage unlock rule says they're allowed to. Mission detail still handles a locked mission defensively (shows "🔒 Locked…" instead of the link form) in case it's ever reached another way (e.g. a future deep link).
- [Step 4, resolved Step 5] Journey, Mission detail and Me used to fetch their own data straight from `missionsRepo`/`profilesRepo`. Fixed by adding `src/context/GameContext.tsx` (profile, missions, refresh functions, plus the mission-mutating actions those three screens need) and moving all three onto `useGame()` — see Step 5 below. **Scope note:** the Log tab and the log-entry modal still call `logsRepo` directly (same precedent Onboarding/Squad setup set in Step 3) — `GameContext` only covers profile + missions, not log entries, so this wasn't part of what moved. The launch gate (`app/_layout.tsx`) also still has its own separate `getMyProfile` call — kept deliberately separate, since it answers a different question (can the user reach the tabs at all) at a different time (before `GameProvider`'s data is necessarily fresh) than `GameContext` does.
- [Step 5] Right after Squad setup hands off to the tabs, `GameContext`'s own mount-time load can fire *before* Onboarding's `profile`/`missions` rows exist (session appears first), then never re-fires on its own since the signed-in user doesn't change. Journey/Me/Mission detail each still call their own `refreshProfile`/`refreshMissions` on focus (same as Step 4), so they self-correct within one round trip — but there's a brief possible flash of empty content on that very first tab visit. Not a functional bug (nothing shows wrong data, it just can take one extra frame to show the right data); not worth the complexity of fixing given how brief it is.
- [Step 5] "Newest first" (`docs/03` #7) isn't defined precisely — ordered every list by the entry's own date (`applied_on` / `chat_date` / `interview_date`) descending, `created_at` descending as a tiebreaker, rather than purely by when it was logged. This means a backdated entry sorts where its date says, not at the top just because it was added most recently. Revisit if the demo script expects insertion order instead.
- [Step 5] Empty-state text for coffee chats ("No coffee chats yet. Tap + to log your first one.") and interviews ("No interviews yet...") is authored, not given verbatim — only the applications wording is in `docs/03` #7. Same situation as Step 3's mission descriptions.
- [Step 5] `docs/03` #7 only says "Tapping an application opens the edit modal"; coffee chat and interview rows are also tappable to edit here, since item 3 explicitly asked for edit support on all three kinds and leaving two of them edit-only-by-deletion made no sense.
- [Step 5] The interview form's optional "linked application" field (`docs/03` #12) is a horizontal row of `Chip`s (one per application, plus "None"), not a native dropdown/picker — `docs/07` §4's allowed-dependency list has no picker library, and this reuses an existing component instead of adding one.
- [Step 5] `recomputeLogCountMissions` only re-checks missions with `status = 'available'` — a `locked` log_count mission's entries don't silently auto-complete it before its stage unlocks, matching the same reasoning Step 4 used for locked `link` missions.
- [Step 5] The `offer` `logKind` counting rule (docs/04 §2) uses an application row's own `created_at` as its "entry" timestamp, not `updated_at` (when its status actually changed to `offer`) — docs/04 §2 says "entry created_at", taken literally. This is currently unreachable either way: no base or recommendation template in the catalog uses `logKind: 'offer'` yet.
- [Step 6] `badgesRepo`'s `SQUAD_HELPER` badge condition (`reviewsCompleted >= 3`) is always checked with `reviewsCompleted: 0` — nothing counts reviews yet (Step 7 builds approvals). Likewise `FIRST_INTERVIEW`/`OFFER_UNLOCKED` check `missions.some(... && status === 'completed')` for `S4_REAL_INTERVIEW`/`S5_LOG_OUTCOME`, which are `approval`-type missions that can't actually reach `completed` until Step 7 either. The conditions are correctly wired; they just can't fire yet. `game/badges.ts`'s own tests exercise all 8 conditions directly so this isn't hidden by a lack of coverage.
- [Step 6] If `processEvent` throws partway through (after writing some `xp_events` rows but before its own final `profiles.xp_total` update), the profile's displayed XP can fall out of sync with the sum of `xp_events` — there's no database transaction wrapping the whole sequence. `xpRepo.recomputeProfile(userId)` (built this step, docs/05 §4) is the fix for exactly this kind of drift, but nothing calls it automatically; it's wired to a button in Step 11 ("Reset"/"Load sample history"). Narrow risk (a specific step must fail mid-sequence), consistent with this app's existing non-transactional repo calls elsewhere (e.g. Step 4's `completeLinkMission`).
- [Step 6] Both `GameContext.completeLinkMission` and the log-entry modal's save/delete handlers were restructured so a `processEvent` failure **after** the real save already succeeded can't show the user an error for something that actually worked (which would invite a retry that re-saves evidence/log rows and double-pays XP). The critical save stays inside a blocking `try`/`catch`; `processEvent` runs afterward as fire-and-forget, logged to the console in `__DEV__` on failure rather than shown to the user. See `recomputeAndProcessXp` in `app/log-entry.tsx` and the comment in `completeLinkMission`.
- [Step 6, resolved Step 7] `badgesRepo`'s `SQUAD_HELPER` condition and `FIRST_INTERVIEW`/`OFFER_UNLOCKED` can now actually fire: `reviewsCompleted` comes from the real `approvalsRepo.countMyReviews(userId)`, and `S4_REAL_INTERVIEW`/`S5_LOG_OUTCOME` can reach `completed` through the new approval flow. No change was needed in `game/badges.ts` itself, as that note predicted.
- [Step 7] Reviewer rotation (docs/05 §6.1's "remove the last reviewer, then fewest pending, then fewest total, then random") is fully built and unit-tested (`__tests__/reviewer.test.ts`), but with only 2 phones in the demo there is always exactly 1 eligible reviewer — the rotation branch never actually executes live. Verify it by hand (3+ squad members in Supabase, or the unit tests) rather than by watching the demo.
- [Step 7] "Can't review own request" (the two-phone check) is enforced in the Review screen's own `isReviewer` check, not by a new RLS policy — the existing `confirmation_requests_update` policy (Step 2) already blocks the actual write (`reviewer_id = auth.uid()`), so a requester who somehow opened the route would see the read-only view and couldn't act even if the UI check were bypassed.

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
- [Step 2] Added a temporary **Log out** button to the Onboarding placeholder (not asked for explicitly) — why: `docs/08` Step 2's own acceptance criteria requires testing "Log out → back to Welcome" on the phone, and there's no Settings screen (where the real log-out lives, Step 9) yet. **Removed in Step 3** now that Onboarding is a real screen (see Step 3 below).
- [Step 3] **Changed `join_squad()`'s `SQUAD_FULL` exception to `'SQUAD_FULL:%'` (embedding `max_size`)** — a genuine, intentional schema change, per AGENTS.md rule 9. Why: the client can't `SELECT` a squad it isn't a member of (that's the whole reason this RPC exists), so there's no way for it to learn `max_size` to show `docs/03` #5's exact "Squad is full (4/4)" wording without the RPC supplying the number itself. **The user must re-run `supabase/schema.sql`** (just the `join_squad` function changed; re-running the whole file is safe, see Step 3 log entry for a trimmed snippet).
- [Step 3] The launch gate in `app/_layout.tsx` now also refetches the profile whenever the screen **inside** `(setup)` changes (`segments[1]`, e.g. `onboarding` → `squad-setup`), not only when the signed-in user changes — why: Onboarding and Squad setup each write to the profile row and then call `router.replace(...)` themselves to move forward (matching `docs/03`'s "Goes to: ..." wording for each screen); without this, the gate's cached profile would still be the pre-write version for one render, and could bounce the user straight back to the screen they just left. The refetch key collapses to `null` outside `(setup)`, so it does **not** refetch on every tab switch.
- [Step 3, superseded Step 4] `src/game/catalog.ts`'s `MissionTemplate` type omitted `isRecommendation` from `docs/02` §7's full shape, deferred to "Step 8 when the mission engine introduces recommended templates" — in fact Step 4 added all 7 `REC_*` templates itself (the task asked for "base + recommendation" templates this step), so `isRecommendation` was added in Step 4 instead, a step earlier than this note expected.
- [Step 3] `createSquad`/`joinSquad` in `squadsRepo.ts` fetch the acting user's `display_name` via `profilesRepo.getMyProfile()` to build the feed message — why: a repo file calling another repo file isn't restricted by `docs/07` §3's layering rules (those only constrain `screens`, `game/`, and `ai/`), and it keeps the public signature simple (`createSquad(name, creatorId)` / `joinSquad(code, userId)`) instead of making every caller pass a display name it would otherwise have to fetch separately.
- [Step 3] Squad setup's "Create a squad" card **replaces the whole screen** with the invite-code view once a squad is created, rather than showing the code alongside the still-visible "Join a squad" card — why: `docs/03` #5 says "the screen **then** shows the big invite code", and once you've created a squad there's nothing left to join.
- [Step 3] The invite-code alphabet (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`) drops the digit `0`, the letter `O`, the digit `1` and the letter `I` as asked, leaving 33 characters; `createSquad` retries up to 5 times on a rare invite-code collision (Postgres unique-violation `23505`) before giving up with a friendly error.
- [Step 4] `npx expo install jest-expo jest @types/jest -- --save-dev` put all three under `dependencies`, not `devDependencies`, in `package.json` — moved them by hand to match `docs/07` §4's explicit "(dev)" marking. `expo install`'s `-- --save-dev` passthrough apparently doesn't do what the flag name implies on this Expo/npm version; worth noticing if a future step installs another dev-only package the same way.
- [Step 4] Added `"types": ["jest"]` to `tsconfig.json`'s `compilerOptions` — without it, `@types/jest`'s ambient globals (`describe`, `it`, `expect`, …) weren't being picked up at all (`tsc` reported `Cannot find name 'describe'`) even though the package was installed; TypeScript's automatic `@types/*` ambient inclusion wasn't kicking in for this project for any package (confirmed via `tsc --showConfig`, which listed none). Scoping `"types"` to just `["jest"]` doesn't remove anything that was already working, since nothing was being auto-included before.
- [Step 4] `missionsRepo.ts` owns evidence-row inserts and the Stage-unlock rule (`completeLinkMission`, `unlockNextStageIfComplete`, `devUnlockAllStages`) rather than a separate `evidenceRepo.ts` — why: `docs/07` §2's repo list doesn't include an `evidenceRepo.ts` at all, and submitting evidence is never a standalone action in this app — it always happens as part of completing the one mission it's proof for, which is already `missionsRepo`'s job.
- [Step 4] `completeLinkMission` calls `unlockNextStageIfComplete`, which calls `profilesRepo.setCurrentStage` — a repo file calling another repo file, same precedent as Step 3's `squadsRepo` → `profilesRepo` call, allowed since `docs/07` §3's layering rule only restricts `screens`, `game/` and `ai/`.
- [Step 4, superseded Step 5] Journey, Mission detail and Me called `missionsRepo`/`profilesRepo` directly from the screen instead of through a context hook — Step 5 added `GameContext` and moved all three onto it, as asked.
- [Step 4] A **locked** mission node on Journey can't be tapped at all (see Known issues) — a deliberate interpretation of `docs/03` #6's "Tap a mission to open Mission detail," since letting a locked mission's evidence UI open would let someone bypass the stage unlock rule.
- [Step 4] Dev tools' **Unlock all stages** only flips `locked` base missions to `available` and sets `profiles.current_stage` to 5 — it does **not** mark anything `completed` or touch recommended missions, so it stays a pure "let me see further ahead" shortcut rather than a way to fake progress or XP (none is awarded by it, matching "Do NOT award XP yet").
- [Step 5] `GameContext` is scoped to exactly what was asked — profile, missions, and the mission-mutating actions (`completeLinkMission`, `recomputeLogCountMissions`, `getLogCountProgress`, `unlockAllStages`) those three screens need — not log entries. The Log tab and log-entry modal call `logsRepo` directly instead (see Known issues); `GameContext` only exposes `recomputeLogCountMissions()` for them to call afterward, since that part **is** mission state.
- [Step 5] `src/game/missionProgress.ts` (new) holds the pure base/recommended log_count counting rule (`docs/04` §2) as its own small file, even though `docs/07` §2's file list doesn't name one — it's used by both `missionsRepo.getLogCountProgress` (Mission detail's "7 / 10" display) and `recomputeLogCountMissions` (the auto-complete check), and factoring it out was simpler and more testable than duplicating the base-vs-recommended branch in both places. It's unit-tested (`__tests__/missionProgress.test.ts`), which wasn't explicitly asked for but is cheap and covers the exact mechanism item 5 depends on.
- [Step 5] `missionsRepo.getMission(id)` (added in Step 4) was deleted — once Mission detail reads its mission from `GameContext`'s `missions` array instead of fetching it by id, nothing called it anymore. Removed rather than left as dead code.
- [Step 5] `src/utils/dates.ts`'s private `parseLocalDateString` is now exported — the log-entry modal and the Log tab both need "parse a `YYYY-MM-DD` string as a local-day `Date`" for prefilling/formatting, and duplicating that split-and-construct logic a third time (Me's `formatTargetDate` already had its own copy, now also switched to the shared one) wasn't worth it.
- [Step 5] `buildUserStats`'s `profile`/`rows` parameter types are declared locally in `src/game/stats.ts` (`StatsProfile`, `StatsApplicationRow`) rather than imported from `profilesRepo`/`logsRepo` — `docs/07` §3 keeps `game/` from depending on `repo/` (they're sibling layers, both resting on `lib/supabase`/`config`/`utils`), so `game/stats.ts` defines just the handful of fields it actually needs instead of importing the repo's full row types.
- [Step 6] `newBadges(stats, profile, alreadyEarned)`'s 3-argument shape splits inputs the same way docs/05 §5's own argument names suggest: `stats` (counts + mission-completion flags + review count) and `profile` (the two streak fields, which really do live on `profiles`), rather than one combined object.
- [Step 6] `src/game/streaks.ts`'s `updateStreaks` returns **all** milestones crossed in one update (`Milestone[]`, not a single nullable value) — a daily and a weekly milestone can both fire from the same update (e.g. the first active day of a new week that also happens to be someone's 3rd consecutive active day), and returning just one would silently drop XP. Two daily or two weekly milestones firing at once isn't reachable (each only ever moves by 0 or +1 per update), so the array is never longer than 2 in practice.
- [Step 6] `postActivityFeedItem` (the one shared `activity_feed` writer for `mission_completed`/`level_up`/`badge_earned`) lives in `xpRepo.ts`, not a new `feedRepo.ts` — item 3 of this step's instructions named only `xpRepo.ts` and `badgesRepo.ts`; `docs/07` §2's own `feedRepo.ts` stays for whenever Step 7/10 need to **read** the feed (Realtime subscriptions, the Squad tab), which is a bigger, different piece of work than one more insert. `badgesRepo.ts` imports it from `xpRepo.ts` for the `badge_earned` item rather than duplicating it.
- [Step 6] `HeaderBar` is rendered inside each of the three real tab screens (Journey, Log, Me) individually, not once via the `(tabs)` layout's shared header — `expo-router/js-tabs` (the Step 1 decision that put `Tabs` on this import path) wasn't confirmed to support a custom shared header cleanly, and three explicit, identical lines is simple and certain to work. `squad.tsx`/`stats.tsx` will need the same line added when Step 10 builds them.
- [Step 6] `RewardOverlay` is rendered once at the root (`app/_layout.tsx`, as a sibling to the `LaunchGate`/`RootNavigator`, both inside `ThemeProvider`) rather than per-screen — this is the standard React Native pattern for a global, always-on-top overlay (later JSX siblings paint over earlier ones; `position: 'absolute'` with full inset resolves against whatever full-screen container Expo Router's entry point provides), and it means the overlay keeps showing correctly even while the screen underneath changes (e.g. the log-entry modal closing back to Mission detail).
- [Step 7] `src/context/SquadContext.tsx` is deliberately independent of `GameContext` — neither imports the other, so there's no provider-order requirement and no circular-import risk. It resolves its own squad id via `profilesRepo.getMyProfile`, and polls every 3s *only* while that id is still null (stopping for good once found) — needed because a brand-new account signs up, onboards and creates/joins a squad all inside one session, with no sign-out in between to re-trigger a plain "on user change" effect. Anything that needs both squad data and game data (`ApprovalBanner`, Mission detail's "Ask squad to confirm", the Review screen) calls both `useGame()` and `useSquad()` itself instead.
- [Step 7, updated in housekeeping] The banner uses cached mission status to decide whether to process an answer. The approval write also requires the database row to still be pending, and XP writes deduplicate by mission or request ID.
- [Step 7] `game/reviewer.ts`'s `pickReviewer` takes an optional `random` parameter (defaulting to `Math.random`) purely so the full-tie case is deterministic in tests — no other pure function in this codebase needed randomness before, so there was no existing pattern to follow.
- [Step 7] The reviewer's "+15 XP, max 3/day" cap (docs/05 §2) reuses a new generic `xpRepo.countTodayXpEventsWithReason(userId, reason, today)` rather than a dedicated review-specific query — it's the same "how many of today's xp_events match X" shape `sumTodayPerEntryXp` already has, just counting rows instead of summing `amount`, so one small generic helper covers both the per-entry XP cap and this one.
- [Step 7] Mission detail always renders the optional link field for `evidenceType: 'approval'`, even for templates with no `ALLOWED_LINK_SITES` entry (e.g. `S4_MOCK_INTERVIEW`) — `game/links.ts`'s `validateLink` already treats "no entry" as "only check https://", so leaving a link blank or pasting any `https://` link both work with no special-casing in the screen.
- [Step 7] `missionsRepo.getMissionById(id)` — removed in Step 5 as dead code once `GameContext` stopped needing a by-id lookup — is back, because the approval flow is the first place a user's phone needs a *squadmate's* mission (the reviewer looking up the requester's mission title). RLS already allows this (same squad); it just hadn't been needed since Step 4.
- [Step 8] `src/game/engine.ts`'s `ExistingMission` type is a small local shape (`templateKey`, `status`, `completedAt`) instead of importing `UserMission` from `missionsRepo.ts` — same reasoning Step 5 used for `game/stats.ts`'s own local `StatsProfile`/`StatsApplicationRow` types (`docs/07` §3 keeps `game/` from depending on `repo/`). A real `UserMission` has strictly more fields than this, so `GameContext` passes its `UserMission[]` straight into `recommend()` with no conversion — TypeScript's structural typing accepts it.
- [Step 8] `GameContext.runRecommendationEngine()` re-fetches the profile, missions and all three log tables itself on every call, rather than trusting the context's own `profile`/`missions` state — it's called from inside `processEvent` (whose own `profile`/`missions` closures can be one event stale) and from a fire-and-forget path in `app/log-entry.tsx`, so trusting component state risked recommending off of numbers that don't reflect what was just saved. The extra round trip is cheap next to a Postgres call, and this mirrors `SquadContext`'s precedent (Step 7) of not trusting another context's state either.
- [Step 8] A second, independent `AppState` "app came to the foreground" listener was added inside `GameContext`, alongside `SquadContext`'s existing one (Step 7) — not merged into one shared listener, since the two contexts are deliberately independent of each other (Step 7's decision) and each only needs to re-run its own trigger (`SquadContext` refetches squad data; `GameContext` re-runs the recommendation engine).
- [Step 8] The "Recommended for you" section (Journey) and Mission detail's reason line show a recommended mission whenever its status isn't `completed` — including `pending_approval` (e.g. `REC_GET_REFERRALS` waiting on a squadmate's review) — not only `available`. `docs/03` #6 just says "shown only when the engine has suggestions"; hiding an awaiting-approval recommendation would make it disappear from the user's view entirely until approved or rejected, which seemed like the wrong read of "suggestions" the user is actively working on.
- [Step 8] Dev tools' **Add 15 test applications** does the same follow-up a real logged application does (`recomputeLogCountMissions` → `processEvent` if something completed, else `runRecommendationEngine()` directly) rather than only inserting rows — the Step 8 acceptance criteria expects tapping it to make `REC_REWORK_RESUME`/`REC_GET_REFERRALS` show up immediately, which needs the engine to actually run, not just the rows to exist.
- [Fix: refresh recommendation reasons, superseded by the next fix below] **No `rule_id` column was added** — judged unnecessary at the time, since every `REC_*` template belongs to exactly one rule and that's derivable from `template_key` alone. A real bug report (see the next fix) showed this call was wrong in one respect: deriving `ruleId` purely in code gives no stored signal to tell "this mission predates the column" apart from "this mission's rule genuinely stopped firing," which matters once a related bug needs debugging. The column was added in the next fix.
- [Fix: refresh recommendation reasons] A frozen reason ("Recommended Jun 15: ...") **un-freezes automatically** if its rule starts firing again later (checked unconditionally before the frozen-check in `refreshReasons`) — the request didn't address this case explicitly, but leaving a stale freeze in place while the same problem recurs (e.g. response rate drops below 10% again after recovering) seemed clearly wrong for a mission that's supposed to reflect the user's *current* numbers. Still true after the next fix.
- [Fix: recommendation reason refresh for older missions] Investigated the user's hypothesis ("missions created before the fix have no `rule_id`, so they're treated as rule-no-longer-fires") against the actual code from the prior fix: there was **no `rule_id` column at all** at that point — `template_key` → rule was a pure, static, always-correct code map, so a stale frozen reason could not have been caused by a missing/unresolvable rule lookup. The reproducible gap was instead in **when the engine re-runs**: `app/(tabs)/journey.tsx` only called `refreshMissions()` on focus, not the engine itself, so a fire-and-forget engine call from `app/log-entry.tsx` (started right before `router.back()`) racing with the navigation back to Journey could leave the screen showing a reason from before the user's edit/delete landed, with nothing forcing a correction until some other trigger fired. Added the `rule_id` column anyway, per the request, since it also closes a real (if currently unobserved) robustness gap: if a future template is ever shared by two rules, a purely template-key-derived lookup could no longer disambiguate, while a stored `rule_id` always can.
- [Fix: recommendation reason refresh for older missions] `refreshReasons`'s `ReasonUpdate` now carries `reason` and/or `ruleId` independently (both optional) rather than requiring a reason to also exist — a mission whose stored `rule_id` is missing but whose reason doesn't otherwise need to change (either because it's correct, or because it's already frozen) still gets a `rule_id`-only update, so every uncompleted recommended mission is fully backfilled within one engine run instead of only the ones that happened to also need a reason change.

- [Step 9] Personalization retries on a later engine run for eligible missions with empty AI fields. Each unlocked stage gets its own batch, and eligible recommendations share one batch. The native app relies on fresh Supabase reads as its connectivity check. Shared activity history keeps its recorded built-in titles.

## Step log
<!-- Copy this block for each step, newest at the top. -->

### Step 12 follow-up – Squad: shared job leads and referrals (2026-12-01)
**What changed:** The Squad tab's new **Leads** card lets any member **+ Share a lead** (company, role required; job link optional, https only; note optional, ≤200 characters; a toggle **I can refer for this role**). Leads older than 30 days are hidden by default. Each lead card shows company, role, poster, a "Can refer 🎯" badge, age, the job link (tap to open), and an **I'm interested** toggle with the interested count (hidden on your own lead). On your own lead offering a referral, you see the interested members with a **Referral sent** button per person. You can soft-delete your own lead (referrals already given are kept). Sharing a lead and marking a referral post to the activity feed ("Sai shared a lead: Dell — Data Analyst Intern" / "Sai referred Priya to Dell"); "I'm interested" never does, and neither posting nor "I'm interested" award XP. Marking a referral pays the poster **+15 XP, capped at 3 rewarded per local day**. A global banner ("Sai referred you to Dell 🎯", same no-push-notification Realtime pattern as Nudge & Cheer's banners) tells the receiver when it happens while the app is open; Stats shows a "Referrals received" tile once there's at least one.
**REC_GET_REFERRALS now has two independent completion paths:** the original squadmate-approval flow, or 2 squad referrals received at/after the mission's own creation (docs/04 §2's "recommended missions count only entries created after the mission was created" rule) — either one completes it, for its usual 250 XP, exactly once. The referral path is checked client-side (`GameContext.recomputeReferralMission`, called whenever Squad's lead data refreshes) and completes through the *same* existing path every other mission uses (`completeReferralMission` flips `user_missions.status` the way `completeLinkMission` does, then `processEvent` claims the XP receipt) — the database trigger `capture_squad_mission_credit()` re-validates the referral count authoritatively before paying anything, so this can't be spoofed from the client and can't double-pay.
**New files:** `src/game/leads.ts` (pure referral-counting + lead-validation rules, unit-tested), `src/repo/leadsRepo.ts`, `src/context/LeadsContext.tsx` (`useLeads()` — independent of GameContext/SquadContext, same reasoning as SquadContext's own header comment, except it does call `useGame().recomputeReferralMission()` after every refresh), `src/components/LeadReferralBanner.tsx`. Small additions: `missionsRepo.completeReferralMission`, `GameContext.recomputeReferralMission`, `xpRepo`'s `ActivityFeedType` gained `lead_shared`/`referral_sent` (and, closing a small gap from the Nudge & Cheer session, `postActivityFeedItem`'s type now also excludes `'cheer'`, matching its existing exclusion of `'raid_complete'`/`'referral_sent'` — all three are RPC/trigger-only feed types).
**Schema:** New tables `squad_leads`, `lead_interests`, `lead_referrals` (docs/02 §4.15) and a new SECURITY DEFINER RPC `mark_referral(lead, member, local_zone)` — the only way a referral is ever written (poster-only, `can_refer` must be true, can't refer yourself, both must be squad members, idempotent per lead+member, pays the poster's capped XP, posts the feed row). `activity_feed.type`'s CHECK constraint gained `'lead_shared'` (client-postable) and `'referral_sent'` (RPC-only, restrictive policy blocks a direct client insert, same pattern as `'raid_complete'`/`'cheer'`). `capture_squad_mission_credit()` (the trigger that completes *every* mission and pays its XP) was replaced with a version that accepts "2+ qualifying squad referrals" as an alternate proof source specifically for `REC_GET_REFERRALS`, alongside its original evidence/confirmation_requests check — an "or", not a replacement, so the manual squadmate-approval flow still works unchanged for this mission too. **Run the exact SQL in [supabase/migrations/20261201_shared_job_leads.sql](supabase/migrations/20261201_shared_job_leads.sql)** in the Supabase SQL Editor, after the multiple-squads migration (needs `in_active_squad()`). Also folded into `supabase/schema.sql` for a fresh project. No packages installed, no SDK change.
**Checks:** `npx tsc --noEmit` 0 errors. All 214 Jest tests pass (17 new, in `__tests__/leads.test.ts`: referral counting toward the mission — including the "before the mission existed doesn't count" and "a never-100%-active receiver" edge cases — lead input validation, lead-age visibility, and the referral XP daily cap including repeated-call idempotency). `npx expo-doctor` 20/20. **Not checked this session:** the migration's SQL was never run against any live or local Postgres — this sandbox still has no `psql`/Docker, same caveat as the two most recent migrations. Read it over before running it, and tell me if anything errors.
**Decisions:** (1) `mark_referral()` pays the poster's XP and writes the feed row atomically with the referral insert (same transaction) since that's fundamentally the poster's own action on their own lead — but the *receiver's* mission completion is deliberately **not** done inside that RPC. A poster marking a referral has no business flipping another member's `user_missions` row from their own RPC call in a way that bypasses that member's own client checking in; instead the receiver's own device (or a future squadmate's) re-checks and completes it the normal way the next time Squad's lead data loads, exactly mirroring how `completeLinkMission` works today, per the request's explicit instruction to reuse `processEvent`. The practical effect: completion can lag very slightly behind the referral being marked, until the receiver's own app re-checks — acceptable, same as every other "recompute on next relevant load" pattern already in this codebase (e.g. `recomputeLogCountMissions`). (2) `lead_interests`/`lead_referrals` have no `squad_id` column, so their Realtime subscriptions in `LeadsContext` can't be filtered to one squad server-side — the channel watches those two tables unfiltered and just re-reads (RLS-scoped, so nothing leaks) whenever anything changes anywhere, the same classroom-scale tradeoff `SquadContext` already documents for its 100-member Realtime filter limit. (3) "I'm interested" is technically allowed on your own lead at the database level (simpler RLS, and harmless either way) — the UI alone hides the button on your own lead, same precedent as Nudge & Cheer hiding Cheer/Nudge on your own row.
**Phone checks:** On Phone A (in a shared squad with B), share a lead with a company/role, a job link, a note, and **I can refer** on. Confirm it shows in the Activity feed and on B's Squad tab live without refreshing. On B, tap **I'm interested** and confirm the count updates live on A's copy of the same card. On A, mark B's referral — confirm the feed shows "A referred B to <company>", B sees a banner (if B's app is open) or the Squad tab otherwise, and Stats on B shows a "Referrals received" tile. Have A mark one more interested member's referral (a 3rd squadmate, or re-use a test account) so B reaches 2 total; confirm B's Journey shows **Get 2 referrals** completed with +250 XP, and that re-opening Squad afterward doesn't pay it again. On A, mark referrals to 4 different people in one day and confirm only the first 3 show the usual XP bump (check `profiles.xp_total` doesn't jump on the 4th). Delete a lead as its poster and confirm it disappears for everyone but the already-given referral and its mission credit remain. Confirm a squadmate who already completed "Get 2 referrals" the old manual-approval way can't complete it again.
**Next step:** Run the migration on the hosted Supabase project and complete the two-phone checks above.

### Fix – missing base-table grants (2026-11-30)
**Status:** ✅ code/docs complete; **the user must run the SQL below on the hosted project**
**What happened:** The Log tab showed "Could not load your applications. Check your connection and try again." The Metro console (`[logsRepo.listLogRows (applications)]`) showed the real cause: Postgres error `42501`, `"permission denied for table applications"`, with Postgres's own hint `"Grant the required privileges to the current role with: GRANT SELECT ON public.applications TO authenticated;"`. This is **not** an RLS problem — RLS enabled with no matching policy just returns 0 rows silently for a SELECT; `permission denied for table` is a pre-RLS check that the `authenticated` role can run this kind of statement on this table *at all*. Confirmed by reading `schema.sql`'s RLS section: it `enable row level security`s all 11 original base tables (`profiles`, `squads`, `user_missions`, `evidence`, `confirmation_requests`, `applications`, `coffee_chats`, `interviews`, `xp_events`, `user_badges`, `activity_feed`) but never explicitly `GRANT`s any of them — only the *later*, explicitly-added tables (`squad_members`, `squad_weekly_goals`, `squad_missions`, `squad_mission_credits`, `weekly_raid_payouts`, `squad_catalog`, `squad_encouragements`) have their own explicit grants. The original 11 always relied on a new Supabase project's default privileges, which aren't guaranteed and evidently aren't in effect for this project — so likely **every one of those 11 tables** has this same gap, not just `applications`; the user just hit `applications` first.
**What changed:** `supabase/schema.sql`'s RLS section now explicitly `GRANT`s the `authenticated` role exactly the operations each base table's own repo code uses (matching docs/02 §6's read/write scope — RLS still restricts *which* rows, same as before): `profiles` (select/insert/update), `squads` (select only — writes go through RPCs), `user_missions` (select/insert/update), `evidence` (select/insert), `confirmation_requests` (select/insert/update), `applications`/`coffee_chats`/`interviews` (select/insert/update/delete), `xp_events`/`user_badges`/`activity_feed` (select/insert). `docs/02-data-model.md` §6 now opens with a short explanation of the grant-vs-RLS distinction and this exact incident.
**Schema changes:** Additive only (grants, not structural). **Run this now on the hosted project** — either re-run the whole `supabase/schema.sql` file (safe to re-run) or just this:
  ```sql
  grant select, insert, update on profiles to authenticated;
  grant select on squads to authenticated;
  grant select, insert, update on user_missions to authenticated;
  grant select, insert on evidence to authenticated;
  grant select, insert, update on confirmation_requests to authenticated;
  grant select, insert, update, delete on applications to authenticated;
  grant select, insert, update, delete on coffee_chats to authenticated;
  grant select, insert, update, delete on interviews to authenticated;
  grant select, insert on xp_events to authenticated;
  grant select, insert on user_badges to authenticated;
  grant select, insert on activity_feed to authenticated;
  ```
**Checks:** SQL-only plus one doc edit — no TypeScript changed. `npx tsc --noEmit`, `npm test`, and `npx expo-doctor` were re-run anyway and still pass (0 errors / all tests / 20/20), confirming nothing else was disturbed. The grant statements themselves were not run against any live or local Postgres this session (no `psql`/Docker in this sandbox, same caveat as the Nudge & Cheer migration) — their syntax is plain, ordinary Postgres `GRANT` statements, but please confirm the SQL Editor reports success.
**Next step:** Run the SQL above (or the whole `schema.sql`) on the hosted project, then reload the app and confirm the Log tab (and ideally Journey/Squad/Stats/Me too) load without the generic connection error.

### Step 12 follow-up – Squad: nudge and cheer (2026-11-30)
**What changed:** The Squad tab's leaderboard row for every other human member (not yourself, not a bot) now shows **👏 Cheer** and **👋 Nudge** buttons. Cheer is allowed any time, up to 3 per sender/receiver per local day, with optional preset message chips ("Great work!", "Keep going!", "Proud of you!") or "Just cheer" for none. Nudge is only enabled when that person has had no XP-earning activity (`xp_events`) for 2+ local days, capped at 1 per sender/receiver per local day; a blocked Nudge button explains why ("Active today" / "Already nudged today"). A cheer also posts one `activity_feed` row ("Sai cheered Priya 👏"); a nudge never does, so it stays private (no public shaming). Neither awards any XP. While the app is open, the receiver sees the existing-pattern global banner ("Sai cheered you 👏" / "Priya nudged you — time to log something 👋") through Supabase Realtime; tapping it opens the new **Encouragements** screen (`app/encouragements.tsx`), which lists received cheers/nudges newest-first and marks them read on open. If the app was closed, the Squad tab icon shows an unread-count badge instead — **no push notifications anywhere** (this app's free Apple Personal Team can't sign the Push Notifications capability, see the "Disable push capability" entry below; this feature was designed around that from the start, using Realtime + an unread list per the request).
**New files:** `src/game/encouragements.ts` (pure cheer/nudge disabled-reason rules, unit-tested), `src/repo/encouragementsRepo.ts`, `src/context/EncouragementContext.tsx` (`useEncouragements()` — independent of GameContext/SquadContext, same reasoning as SquadContext's own header comment), `src/components/EncouragementBanner.tsx`, `app/encouragements.tsx`. Small additions: `profilesRepo.listProfilesByIds` (sender names for the list) and `utils/dates.timeAgo` (extracted from `squad.tsx`'s private copy so Encouragements could reuse it).
**Schema:** New table `squad_encouragements` (docs/02 §4.13) plus a new SECURITY DEFINER RPC `send_encouragement(squad, receiver, kind, message, local_zone)` that enforces every rule server-side (not just in the UI): can't target yourself or a bot, both people must be members of that squad, the 3/day cheer and 1/day nudge caps, and the 2-local-day inactivity check for a nudge. `activity_feed.type`'s CHECK constraint gained `'cheer'`, with a restrictive policy blocking any client-side insert of that type (same pattern as `'raid_complete'`) — only the RPC may write it. **Run the exact SQL in [supabase/migrations/20261130_squad_encouragements.sql](supabase/migrations/20261130_squad_encouragements.sql) in the Supabase SQL Editor**, after the multiple-squads migration (needs `squad_members`/`in_active_squad()`). It's also folded into `supabase/schema.sql` for a fresh project. No packages installed, no SDK change.
**Checks:** `npx tsc --noEmit` 0 errors. All 197 Jest tests pass (8 new, in `__tests__/encouragements.test.ts`, covering the cheer cap and every nudge disabled-reason branch including a never-active receiver). `npx expo-doctor` 20/20. **Not checked this session:** the migration's SQL was not run against any live or local Postgres — this sandbox has neither `psql` nor Docker available, unlike some earlier steps' "local PostgreSQL checks." Read it carefully before running it, and tell me if anything errors.
**Decisions:** (1) The daily cheer/nudge caps and the nudge inactivity rule are **not** squad-scoped — "the same sender to the same receiver" per the request, matching how `send_encouragement()` counts rows (no `squad_id` filter). (2) A nudge's inactivity check uses `xp_events` directly (per the request), not `profiles.last_active_date` (the streak's own, slightly different definition) — the two usually agree but aren't the same signal. (3) The Cheer button also gets a proactive disabled reason (reusing the same "sent today" data already needed for Nudge) even though the request only asked for this on Nudge — a small, low-risk consistency extension, not a new rule. (4) A `pg_advisory_xact_lock` in `send_encouragement()` closes a double-tap race on the daily caps, the same technique already used for the coffee-chat duplicate check. (5) While updating docs/03's screen table for the new Encouragements screen, also added the pre-existing but previously undocumented **Archived squads** screen and both screens to the route list — a small, directly-adjacent doc gap, not a new feature.
**Phone checks:** On Phone A (in a shared squad with B), tap 👏 Cheer on B's row, pick a preset chip, and confirm it sends, shows "Cheer sent!", and appears in the Activity feed below as "A cheered B 👏". Repeat 3 times today and confirm the 4th attempt shows a friendly limit error. On B, confirm a banner appeared while the app was open ("A cheered you 👏"), tap it, and confirm it opens Encouragements showing the cheer with A's name and the message. Background B's app, have A send one more cheer, then reopen B's app from the Home Screen and confirm the Squad tab icon shows an unread badge instead of a banner; open Encouragements and confirm the badge clears. On A, confirm 👋 Nudge is disabled ("Active today") for anyone active today (including via a raid or logged application), and that the feed never shows a nudge. Use Dev tools / a day with no activity (or a fresh test account) to get a squadmate past 2 inactive days, confirm Nudge becomes enabled, send it, confirm it shows no activity-feed entry, and confirm sending a 2nd nudge the same day is blocked ("Already nudged today"). Confirm neither action changes anyone's XP total.
**Next step:** Run the migration on the hosted Supabase project and complete the two-phone checks above.

### Step 12 follow-up – Disable push capability for Personal Team builds (2026-11-30)
**What changed:** Xcode signing failed on the device build because `npx expo prebuild --platform ios` added the Push Notifications capability (`aps-environment` entitlement) to the generated Xcode project, and a free Apple ID (Personal Team) cannot sign an app that requests that capability. Traced the cause: `app.json`'s `expo-notifications` plugin entry had no `enableRemoteNotifications` option set, so the plugin used its own default of `true`, which always adds `aps-environment` to `ios/RecruitingQuest/RecruitingQuest.entitlements` — regardless of whether the app ever registers for remote push. Checked `src/reminders/nativeNotifications.ts` (the only file importing `expo-notifications`) and confirmed the Coffee chat follow-up reminders feature (Step 12) only calls local-notification APIs (`scheduleNotificationAsync`, `getAllScheduledNotificationsAsync`, `cancelScheduledNotificationAsync`, permission requests) — a repo-wide search found zero calls to `getExpoPushTokenAsync`/`getDevicePushTokenAsync`/any remote-push registration anywhere in the app. So no feature actually needs the capability. Fixed by adding `"enableRemoteNotifications": false` to the plugin's config in `app.json` (the plugin's own supported option — no custom config plugin needed, no entitlements file hand-edited, since `prebuild` regenerates `ios/` from scratch and would re-add it otherwise).
**Friend's feature impact, in plain words:** none. Coffee chat follow-up reminders — the "remind me to follow up with this contact" notifications your friend built — still work exactly the same: scheduling, editing, snoozing, marking done, and tapping a notification to open the chat. That feature was never using push notifications (push would mean a server sending someone a notification while the app isn't running at all); it only ever used on-device local notifications, which don't need or use this capability. Nothing about expo-notifications itself was removed — only the one plugin option that was requesting a capability the app never used.
**Packages and schema:** No new packages, no schema changes. No SDK change.
**Checks:** Re-ran `npx expo prebuild --platform ios` (full clean, `rm -rf ios` first) and confirmed `ios/RecruitingQuest/RecruitingQuest.entitlements` is an empty `<dict/>` — no `aps-environment` key — and `Info.plist` has no `remote-notification` `UIBackgroundModes` entry. Also grepped the regenerated `ios/RecruitingQuest.xcodeproj/project.pbxproj` for any leftover push-capability reference — none found. `npx tsc --noEmit` passes with 0 errors, all 189 Jest tests pass, `npx expo-doctor` passed 20/20.
**Phone checks:** None required for this fix itself (no JS/TS behavior changed — this is purely an iOS signing/entitlements change). The next real check is simply that Xcode's Signing & Capabilities tab no longer shows a Push Notifications error, and that the Release build signs and installs with the Personal Team as in `docs/11-install-on-iphone.md`.
**Next step:** Continue the Xcode install per `docs/11-install-on-iphone.md`; it now has a troubleshooting row for this exact symptom in case anything ever re-adds the capability (e.g. a future notifications-related change that omits the plugin option).

### Step 12 follow-up – Re-apply iOS install setup (2026-11-30)
**What changed:** `sas_changes` was reset to `origin/sas_changes`, which dropped an earlier local-only commit with the native iOS install setup (saved on branch `backup-ios-setup`). Re-applied only the iOS-specific parts on top of the current code, without touching any of the squad-mate's since-added work: re-added `ios.bundleIdentifier` (`com.saikumar.recruitingquest`) to `app.json`, leaving the `expo-notifications` plugin entry and everything else in `app.json` untouched, and restored `docs/11-install-on-iphone.md` (its content didn't reference anything that changed, so it was carried over as-is). `.env`'s `EXPO_PUBLIC_DEV_TOOLS=false` was already in place (`.env` is gitignored and untracked, so the branch reset never touched it).
**Packages and schema:** No new packages added. `npm install` was run once to sync local `node_modules` with `package-lock.json` — the squad-mate's `expo-notifications` dependency (Step 12 coffee chat reminders) was already committed in `package-lock.json` but not yet installed locally; this only installed what was already locked, nothing new was added or changed. Re-ran `npx expo prebuild --platform ios`, which regenerated the gitignored `ios/` folder (confirmed still untracked via `git check-ignore`) and ran `pod install` cleanly. As before, `prebuild` rewrote `package.json`'s `ios`/`android` scripts from `expo start --ios`/`--android` to `expo run:ios`/`expo run:android` — left as-is, same reasoning as the original setup. No SDK change.
**Checks:** `npx tsc --noEmit` now reports **0 errors** — the previously-flagged, unrelated `SquadSwitcher.tsx` typed-routes error is gone on this code (resolved by the squad-mate's subsequent commits, not touched here). All 189 Jest tests pass. `npx expo-doctor` passed 20/20.
**Phone checks:** None required for this step itself — same as the original setup, the actual Xcode signing/install is a manual one-time process per `docs/11-install-on-iphone.md`.
**Next step:** Follow `docs/11-install-on-iphone.md` to sign and install the Release build on the iPhone/iPad. Consider deleting `backup-ios-setup` once this is confirmed merged/pushed so it doesn't linger as a stale backup.

### Step 12 follow-up – Reuse the uploaded résumé in squad reviews (2026-11-30)
**What changed:** **Get résumé feedback from your squad** previews the URL from **Upload your résumé**. **Request feedback** attaches that URL to the review. The assigned reviewer opens it with **Open résumé**. Older pending feedback requests with an empty attachment can also show a saved résumé. Removed the separate LinkedIn action from Review.
**Packages and schema:** No changes.
**Checks:** TypeScript, 163 Jest tests, and Expo Doctor passed. The added tests cover the saved attachment on the review request and the case where no valid résumé was saved.
**Phone checks:** On Phone A, open **Get résumé feedback** before uploading and confirm **Add your résumé first** opens the upload mission. Save a URL, return, and request feedback. On Phone B, open **Review → Open résumé** and verify it opens the saved URL. See the [build plan](docs/08-build-plan.md#step-7--approvals--realtime--feed-the-two-phone-moment-60-min).
**Next step:** Confirm the saved-link flow on both demo phones.

### Step 12 follow-up – Settings and appearance (2026-11-30)
**What changed:** Settings groups profile, goals, notifications, squads, appearance, data, help, and personalization. Profile edits and password changes use the existing account backend. Squad owners can schedule next-week goals, and members can view invite codes and leave from their membership list. Appearance is stored per signed-in account on the device. Dark is the default. Sample loading and AI diagnostics are behind `EXPO_PUBLIC_DEV_TOOLS`.
**Coming soon:** Notification delivery and scheduling, squad privacy choices, data export, account deletion, and feedback submission have UI states and TODOs. The phone supplies the display time zone. Squad weeks use the existing Austin calendar.
**Checks:** TypeScript, 158 Jest tests, Expo Doctor (20/20), and the iOS and Android exports passed. In iOS Expo Go, Light persisted across reopening, System changed with the simulator’s appearance on the open screen, and the status bar used the appropriate ink. Journey, Squad, and Settings were captured in both palettes. Light primary and disabled button labels measured 4.78:1 and 4.62:1.
**Phone checks:** Verify profile saves and a password change on a test account. Check next-week goal scheduling as a squad owner, invite and leave actions, both palettes and System behavior, reset confirmation, Coming soon states, and dev-only controls. Run the two-phone rehearsal with dev tools off. See the [Settings phone checklist](docs/08-build-plan.md#step-12-follow-up--settings).
**Next step:** Run the Settings checklist and full Step 12 rehearsal on the demo phones.

### Step 12 follow-up – Warm dark restyle (2026-11-30)
**What changed:** One theme module supplies the warm palettes, spacing, radii, and Nunito typography. Dark is active for this release. Light tokens are available in code and the prior Appearance selector is hidden. Ember accents mark primary actions, active tabs, and progress. Journey shows a local-time greeting, a separate streak line, and one hero for the existing first-application shortcut or the first available mission. Mission tips expand inline, and empty states and progress use shorter copy.
**Packages and schema:** Nunito is bundled with its license and loads through the existing Expo Font dependency. The Expo SDK and Supabase schema are unchanged.
**Checks:** TypeScript, 157 Jest tests, Expo Doctor (20/20), and iOS and Android exports passed. Expo Go on iOS rendered Log in, Create Account, Journey, Log, Squad, Stats, Mission detail, and Create Squad. The simulator also showed the optional size field, the inline mission tip, and Settings. Contrast tests cover both palettes and the 44-point minimum.
**Phone checks:** Open all eight restyled screens. On Journey, check the greeting, streak details, and the hero action on a fresh account and an account with progress. Confirm the header shortcut and Me settings target are easy to tap on the smaller phone. Check readable disabled controls and 44-point targets on chips, icons, and toggles. Run the full four-minute demo twice on both phones with `EXPO_PUBLIC_DEV_TOOLS=false` and confirm the Me tab has no Dev tools section and neither run crashes or shows a red screen. See the [build plan](docs/08-build-plan.md).
**Next step:** Complete the two physical-phone rehearsals.

### Step 12 follow-up – Accessibility and contrast (2026-11-30)
**What changed:** Disabled actions use their own surface, border, and text tokens, with a visible explanation for the blocked action. Their labels measure 7.21:1 in Light and 7.25:1 in Dark. Buttons keep their names while loading. Inputs expose labels and errors. Shared focusable controls use a visible focus outline and a 44-point minimum target. Tabs, switches, and review checkboxes expose their state to screen readers.
**Packages and schema:** No changes.
**Checks:** TypeScript, 157 Jest tests, and Expo Doctor (20/20) passed. The iOS simulator displayed the updated Settings layout in Light and Dark. Automated checks cover color pairs, the minimum target token, and the accessible names, roles, and disabled explanations sent to native controls.
**Phone checks:** Open a pending review in both themes and verify the disabled buttons explain their prerequisites. Use a hardware keyboard to move focus through Settings, Log, and Review. Check 44-point targets and use VoiceOver or TalkBack to verify field labels and tab, switch, and checkbox state. See [the build plan](docs/08-build-plan.md).
**Next step:** Verify hardware keyboard focus and screen-reader navigation on the demo phones.

### Step 12 follow-up – Streak rules (2026-11-29)
**What changed:** One verified completion or one newly saved application, coffee chat, or interview makes a day active in the device’s local timezone. Replaying actual timestamps handles late approvals, same-day duplicates, and XP caps. Reviews, log edits, and reward-only events do not create active days. The header shows the rules beside the flame and offers **Log an application** when it says **Start your streak today**.
**Freeze:** One manual freeze per run can bridge yesterday’s single missed day before today’s first qualifying action. It adds no activity day or XP. A broken run can earn another freeze. Progress reset clears old freezes.
**Packages and schema:** No packages installed. Apply the entire [streak rules migration](supabase/migrations/20261129_streak_rules.sql) in the Supabase SQL Editor. It adds the freeze history and the streak RPCs. The next qualifying action updates cached profile summaries.
**Checks:** TypeScript, 146 Jest tests, Expo Doctor (20/20), and the iOS bundle passed. Streak tests passed in Central and Pacific time. Fresh and upgraded local PostgreSQL schemas passed the streak, multi-squad, raid, and squad settings SQL tests. The iOS simulator opened Journey with the new flame control.
**Phone checks:** On a fresh account, tap the flame to see the rule, then log an application from the start prompt. Check that the flame advances to 1 and a second action on the same local day leaves it at 1. With a test account whose last action was two days ago, apply the optional freeze, then log today and verify one increment. A longer gap starts a new run, and a review by itself adds no activity day. See [the build plan](docs/08-build-plan.md).
**Next step:** Apply the hosted migration and run the phone checks.

### Step 12 follow-up – Appearance (2026-11-29)
**What changed:** **Me → Settings → Appearance** offers Light, Dark, and System. System is the default and updates with the device. Explicit choices are saved locally with the existing Expo SQLite storage and restored when the app opens. Screens, navigation, status bars, controls, and Expo branding use shared semantic palette tokens.
**Packages and schema:** No changes.
**Checks:** TypeScript, 140 Jest tests, Expo Doctor (20/20), and the Android bundle passed. The iOS simulator displayed Settings in both palettes and updated the open screen when its system appearance changed. The provider test covered storing and restoring each preference across fresh mounts. The color audit found runtime and configuration color literals only in `src/theme/palettes.json`.
**Phone checks:** Choose Light and Dark in **Me → Settings → Appearance** and check Settings, tab and stack navigation, inputs, and dialogs. Close and reopen the app to verify the explicit option persists. Choose System, change the phone’s appearance, and verify Recruiting Quest updates. See the [build plan](docs/08-build-plan.md).
**Next step:** Run the appearance checks on both demo phones.

### Step 12 follow-up – Multiple squads (2026-11-29)
**What changed:** One account can create and join several squads and switch the active squad from the header. The Squad tab shows the selected squad’s catalog missions, weekly goal, weekly application leaderboard, members, and activity. The owner can transfer ownership and remove members. An owner with remaining members transfers before leaving. A sole owner can archive, and **Archived squads** shows its read-only snapshot. Account deletion promotes the longest-standing current human member or archives the squad if none remains.
**Mission credit:** The server writes one credit per active, eligible squad and one personal XP award per verified mission completion. A reviewed mission completes when its reviewer approves. The same personal completion appears once with its credited squads in **My week**. Past assignments and credits are preserved.
**Schema changes:** Run all of [20261129_squads_multiple.sql](supabase/migrations/20261129_squads_multiple.sql) in the Supabase SQL Editor after the application tailoring, squad settings, and optional-size migrations. Existing profile squad pointers become memberships. The migration installs the Auth user deletion trigger. No new packages or SDK changes.
**Checks:** TypeScript, 130 Jest tests, and Expo Doctor passed. The multiple-squads, weekly raid, and squad settings SQL suites passed on fresh and upgraded PostgreSQL schemas. SQL coverage includes double credit without double XP, instant offline approval, ownership transfer, owner deletion, member removal, and archive restrictions. The iOS Expo Go simulator reached Journey and opened the prefilled join form from a warm invite.
**Phone checks:** A creates two squads and shares both invites. B joins both and switches between them. Check the selected missions, goal, leaderboard, and roster. Assign one mission in both squads and complete it once. Verify it credits both squads, pays XP once, and appears once in **My week** with both squad names. Check that a late assignment yields no retroactive credit. Transfer ownership before leaving, verify that the new owner can remove a member, then archive a one-member squad and view it read-only. Finally, delete a creator test account in Supabase and verify the longest-standing current human member becomes owner. See the [build plan](docs/08-build-plan.md) for the full checklist.
**Next step:** Apply the hosted migration and complete the two-phone checks.

### Step 12 follow-up – Optional squad size (2026-11-29)
**What changed:** Squad creation defaults to unlimited members. The creator can turn on **Limit squad size** during creation or in squad settings. When enabled, the size must be a whole number of at least 2 and fit the live roster. Joining enforces enabled limits and shows “Squad is full.” The Squad tab shows the member count and any enabled limit. Invite sharing, raid progress, and weekly goal scheduling use the existing flows.
**Packages installed:** None.
**Schema changes:** Run the entire [optional squad size migration](supabase/migrations/20261129_squad_size_optional.sql) in the Supabase SQL Editor after the squad settings migration. The old schema did not distinguish saved limits of four from the preset, so the migration clears them once. Other saved limits, membership, and goals are preserved.
**Checks:** TypeScript passed, all 130 Jest tests passed, and Expo Doctor passed 20/20. Local SQL tests passed on a fresh schema and upgrades from both earlier schemas. The tests cover the five-member unlimited roster, enforcement and removal of the cap, the live roster floor, existing goals, and migration replay. The updated app opened the Squad tab in iOS Expo Go.
**Phone checks:** On Phone A, create a squad with a weekly goal and the toggle off, then copy its invite. Turn on the switch before creating another test squad to confirm the number input appears and rejects 1. On Phone B, first try a wrong code, then use the copied invite and confirm Journey opens. On A, enable a limit of 2 and schedule a new goal. Confirm B sees the limit and upcoming goal but lacks the edit button. A third account should see “Squad is full.” Turn the limit off and verify the same invite works. With three members, verify setting a limit of 2 fails. Log an application on B and verify raid progress syncs to A. Confirm the current goal stays the same and the Stats response rate matches the logs.
**Next step:** Apply the optional-size migration to hosted Supabase and run the phone checks.

### Step 12 follow-up – Creator-managed squad settings (2026-11-29)
**What changed:** Squad setup requires a positive whole-number weekly application goal and a capacity of at least 2. Only the creator can edit either setting. Capacity changes immediately and the database checks the live member count under the same lock as joins. The active goal and past goals stay in place when an edit schedules a new target for the next shared Austin week. Members see upcoming changes through Realtime.
**Packages installed:** None.
**Schema changes:** Run the entire [squad settings migration](supabase/migrations/20261129_squad_settings.sql) in the Supabase SQL Editor after the weekly raid migration. New projects can use `supabase/schema.sql`. Existing squads keep their stored settings.
**Checks:** `npx tsc --noEmit` passed. All 129 Jest tests passed, including the Austin cutoff checks from a Tokyo process timezone. Expo Doctor passed 20/20. Fresh and upgraded local PostgreSQL schemas passed the settings and raid SQL tests. The app opened to Journey on the iOS simulator.
**Phone checks:** On A, create a squad with goal 5 and capacity 2 and copy its invite code. On B, try a wrong code, then join with the correct code and confirm Journey opens. Confirm the two profiles share a squad. On A, try a blank or fractional goal and a capacity of 1, then save capacity 6 and goal 12. On B, verify 2/6 members, no edit button, and the same current goal with a dated upcoming goal. Log an application on B, verify it increments A’s raid progress live, and compare the Stats response rate against the logs. At the Austin Monday rollover, verify 12 is the active target.
**Next step:** Apply the hosted migration and run the phone checks.

### Step 12 follow-up – Tips for the selected recruiting role (2026-11-29)

**What changed:** Mission detail uses the onboarding role for résumé feedback, LinkedIn, application and interview tips. Data Analyst advice uses dashboards and metrics, Data Scientist uses models and validation, and Product Analyst uses experiments and product decisions. Other and missing roles get guidance based on the job description. AI still personalizes titles and general mission tips when enabled. No database or dependency changes.

**Checks:** TypeScript, all 113 Jest tests, Expo Doctor (20/20), and the iOS export passed. On the iPhone simulator, the Data Analyst test profile saw dashboard advice on its résumé feedback mission. Automated coverage verifies the other role variants and that a saved generic AI tip does not override a role-specific tip.

**Phone check:** On accounts with different onboarding roles, open **Journey → Get résumé feedback from your squad** and compare the tips. Toggle AI in **Me → Settings**, reopen the mission, and confirm the tip stays relevant to the selected role. On a general mission, confirm saved AI copy returns when AI is on. The two Step 12 physical-phone demo rehearsals remain pending.

### Step 12 follow-up – Reward résumé tailoring (2026-11-29)

**What changed:** Add and Edit application offer an optional résumé tailoring note. The Stage 3 mission awards 120 XP when at least 10 applications are logged and at least 3 have a nonblank note. Mission detail shows both counts and links to Log once the application count is met. Previously completed missions keep their progress and XP. Both demo histories include three example notes.

**Database:** In the existing Supabase project, run [the application tailoring migration](supabase/migrations/20261129_application_tailoring.sql) in SQL Editor. A fresh setup uses `supabase/schema.sql`. The new nullable column follows the application row's existing access policies.

**Checks:** TypeScript, all 106 Jest tests, Expo Doctor (20/20), and the iOS export passed. Local PostgreSQL verified the fresh schema, repeatable upgrade, existing applications, permissions on the sample-history function, and persistence of example notes when loading sample history.

**Phone check:** With an available Stage 3 application mission, log 10 applications with only 2 notes. Verify Mission detail shows 10 applications and 2 notes, with the mission still available. Edit a third existing application, save a note, confirm the mission awards 120 XP once, then reopen the application to confirm the note persists. The two Step 12 physical-phone demo rehearsals are still pending.

### Step 12 follow-up – Faster application and interview logging (2026-11-29)

**What changed:** Application status chips are at the top of the form. **Fill from link** reads blank company and role fields from direct Greenhouse jobs or pages with Schema.org JobPosting JSON-LD. Both fields stay editable, and unreadable postings give a manual-entry message. The interview form shows the linked application picker first and prefills company from the selected application. It keeps a manually entered company when changing links. Existing dependencies and database columns cover the change.

**Checks:** TypeScript, 103 Jest tests, Expo Doctor (20/20), and the iOS export passed. In Expo Go on the iPhone simulator, a live Greenhouse link populated both fields, a single tap selected Responded, and the saved application showed that status. Selecting it in Add interview prefilled the company, and reopening the saved interview showed the selected link. A page without job data showed the manual-entry message.

**Phone check:** Paste a public Greenhouse posting into Add application and tap **Fill from link**. Confirm the editable company and role, tap **Responded**, and save. In **Log → Interviews → +**, select that application, verify the company, save, and reopen to verify the link. Try a page without job data and verify manual entry is still available. The two physical-phone demo rehearsals in Step 12 remain pending.

### Step 12 follow-up – Rejection reflection and XP (2026-11-29)

**What changed:** Selecting **Rejected** on Add or Edit application shows a brief **What did you learn?** prompt for personal reflection. A rejected save can earn up to 5 XP under the shared 60 XP daily limit for logging. The XP event uses the application ID so subsequent saves cannot award the rejection twice. A new application saved as Rejected can earn both rewards. The existing Supabase schema supports this.

**Checks:** TypeScript, all 99 Jest tests, Expo Doctor (20/20), and the iOS bundle export passed. In Expo Go on the iPhone simulator, selecting Rejected showed the prompt, saving a new rejected application brought a test account to 10 XP, and saving it again kept the total at 10 XP.

**Phone check:** With room under the daily XP limit, open an application currently marked Applied and select **Rejected**. Verify the reflection prompt appears above Save. Save and verify the status and 5 XP, then reopen and save the same rejection and verify the XP total stays the same. The two physical-phone demo rehearsals in Step 12 are still pending.

### Step 12 follow-up – Share an invite from Mission detail (2026-11-29)

**What changed:** An approval mission with no eligible reviewer now offers **Share squad invite** directly on Mission detail. The native share sheet contains the link to the running Expo project and the squad’s six-character code. The teammate uses the existing **Join a squad** flow. When a reviewer is available, the usual link field and **Ask squad to confirm** are shown.

**Checks:** TypeScript passed, all 98 tests passed, Expo Doctor passed 20/20, and the iOS bundle exported. A screen smoke check covered the share payload, roster loading, reviewer availability, and pending approval. The iOS simulator opened the native share sheet with the expected link and code for a standalone synthetic account.

**Phone check:** With a one-person squad, open **Get résumé feedback from your squad**, tap **Share squad invite**, and send the invite to a second test phone that can reach the same Expo server. On the second phone, open the link and join using the code. On the first phone, return to the mission and confirm **Ask squad to confirm** is available.

**Open decision:** A reduced-XP solo completion path is pending approval for the database change. The invite uses the existing schema and dependencies.

### Step 12 follow-up – First-session experience (2026-11-29)

**What changed:** Journey and an empty Stats tab point to the existing Add application form and explain the First Application badge. Empty Applications has a labeled action. The header introduces the Rookie rank before showing XP progress and streaks. Stats waits for application data before showing a response rate or weekly comparison. A raid at zero shows how to contribute. Me refreshes earned badges if XP arrives while it is open.

**Scope:** The first product feedback item changes presentation and the path to an existing action. The existing badge, XP, mission, and raid rules still apply. No dependency or schema changes.

**Checks:** TypeScript passed, all 98 tests passed, Expo Doctor passed 20/20, and the iOS bundle exported. On the iOS simulator, a reset test account saw the Journey, Log, and Stats prompts, opened the application form, and saved an application. Stats displayed a 0% response rate after the save, and Journey hid its starting card. After a second reset and save, Me displayed First Application without switching away and back. The zero-raid state still needs a device check with a squad that has no current-week applications.

**Phone checks:** With a fresh or reset test account, verify that Journey shows the first-application card, Log has a labeled application button, Stats offers a first action, and a squad at zero weekly applications shows the starting prompt. Save the first application through Journey. Look for the First Application badge, updated XP and streaks, and the response-rate tiles. Return to Journey and check that the starting card has cleared.

### Step 12 follow-up – Two-simulator interaction testing (2026-11-27)

**Environment:** Xcode 27.2 with its iOS 27.2 iPhone Duo runtime. Both disposable QA simulators used Expo Go 58.0.7, a localhost Metro server, and independent synthetic Supabase accounts and one test squad. The app still targets Expo SDK 58.

**Passed in the UI:** Sign-up and onboarding on both simulators. Squad creation and invite-copy feedback. Friendly error for an invalid code and successful join with the real code. The other simulator received the roster, join feed item, approval request banner, approval result, and weekly application count without refreshing. The pending review link opened the modal, and a swipe brought Approve above the keyboard. An application earned the First Application badge. Both sample-history loads succeeded and disabled duplicate loading. Journey showed Gemini wording, then built-in wording after switching AI off. Stats showed 19 applications and a 5% response rate for the creator. Reset returned the creator to 0 XP while keeping the squad and the teammate's 625 XP. Mission, log entry, review, and Settings headers appeared above the content.

**Still pending:** A direct tap on the approval banner and rejection submission with the keyboard open. The simulator controller flagged the banner as covered by an Expo toolbar, and the rejection form actions did not come into view in the two attempted swipes. Opening Review from the Squad pending list works. Expo dev logs also report two unmatched root Stack declarations for `(auth)` and `(setup)`, although signup and onboarding navigated successfully. Restarted login persistence, the additional log forms, a second fresh simulator run, and both required physical-phone rehearsals remain pending.

### Step 12 follow-up – Integration testing (2026-11-27)

**Automated checks:** `npx tsc --noEmit` passed, `npm test -- --runInBand` passed all 98 tests, Expo Doctor passed 20/20, and the iOS and Android bundles exported with Dev tools disabled.

**Database checks:** A disposable PostgreSQL instance passed fresh schema setup, upgrade and re-run of both migrations from the Step 9 schema, the weekly raid SQL regression, and checks for the four Realtime publication tables. Synthetic authenticated roles passed profile setup, squad create/join, invalid invite handling, review permissions and comment validation, and create/edit/delete for all three log types. The app's sample-history payloads loaded both variants with 600 and 610 XP respectively, Stage 4, four badges each, and the expected streaks. Duplicate loading was blocked. Reset preserved the squad and teammate's XP and allowed the caller to reload.

**Live read-only checks:** Supabase Auth responded and reported email auto-confirm enabled. The live REST API recognized the raid table and sample load/reset functions while denying anonymous use. A synthetic request through the configured Gemini provider returned validated mission copy. These checks used no demo account or demo data.

**Device checks pending:** Sign-up, login persistence, invite copying, the approval and rejection branches, cross-phone raid/feed updates, the AI toggle and fallback, sample load/reset against the live project, and the full README demo twice with Dev tools hidden. The user confirmed the header fix on iPhone.

### Step 12 follow-up – Navigation headers and safe areas (2026-11-27)

**What changed:** The root Expo Router Stack explicitly uses opaque themed headers and chevron-only Back buttons. Expo Router can default to a translucent system header on iOS with Liquid Glass when the app leaves the background unspecified. The native stack lays out content below its header. The shared scene applies side and bottom safe areas, and a shared scroll view handles the iOS keyboard for Mission, Settings, Log entry, and Review. Log entry and Review share a Close control. The approval banner displays within the focused scene, below the header on stack screens and modals. Headerless auth and setup screens keep their safe areas. The tab bar owns the bottom inset for all five tabs. The Dev tools section stays in the Me scroll view and is disabled in the local demo configuration.

**Checks:** `npx tsc --noEmit` passed with 0 errors. `npm test` passed all 98 tests. `npx expo-doctor` passed 20/20. The iOS bundle exported. Device validation is pending.

**How the user verifies on the phone:**
1. Open **Upload your résumé** from Journey and **Settings** from Me. Verify the mission title and AI toggle sit below opaque headers without an extra gap. The Back chevron returns to the originating tab.
2. Open Add and Edit for an application, coffee chat, and interview. Check the form title below the nav bar, open the keyboard on the lowest text field, and scroll to Save. Verify the Close button and swipe-to-dismiss both return to the previous screen.
3. Open Review on the second phone. Check the mission title, comment field, and Approve/Reject actions with the keyboard open. When a banner arrives on a headered screen, check that Back or Close stays accessible.
4. Check Welcome, sign-up, login, onboarding, squad setup, and all five tabs for the status bar and tab bar spacing. Confirm that **Me** has no **Dev tools** section and run the full demo twice with no crashes or red screens, as required by Step 12.

### Step 12 – Polish and demo rehearsal (2026-11-27)

**Status:** 🔄 Code and automated checks complete. Live rehearsal pending.

**What was built:** Reviewed every route and the global overlays. The launch gate reports session and profile lookup failures with a retry action. Forms scroll with the keyboard open, and the log date picker sits next to its field. Slow loads and missing data get clearer feedback. Screens display actionable app errors and use friendly fallback text for unexpected errors. Realtime cleanup, clipboard, and other background operations handle rejections. The icon uses a burnt-orange background and a target mark based on the welcome screen, and the splash stays dark. The README covers setup, the two-phone script, and the backup accounts. Per the user’s choice, the demo shows approval XP first, then logs an application live to show the First Application badge.

**Files added/changed:** App screens and config, icon and splash assets, shared components, contexts and repositories, the screen error helper and its two regression tests, and the README.

**Packages installed:** None. The Expo SDK remains 58.

**Schema changes:** None. Apply the existing Step 10 and Step 11 migrations to the live project if pending.

**Checks:** `npx tsc --noEmit` passed with 0 errors. `npm test` passed all 98 tests. `npx expo-doctor` passed 20/20. The iOS bundle exported with Dev tools disabled. The local `.env` is ignored and its Dev tools flag is off.

**How the user verifies on the phone (docs/08 Step 12):**
1. Run the full [four-minute demo script](docs/03-screens-navigation.md#5-two-phone-demo-path-how-the-screens-connect-live) twice in a row, start to finish, on both phones. Use the [README sequence](README.md#two-phone-demo) to show the First Application badge after approval XP. Confirm neither run crashes or shows a red screen.
2. Restart Expo with `npx expo start -c --tunnel` and check that **Dev tools** is gone from **Me** on both phones with `EXPO_PUBLIC_DEV_TOOLS=false`.
3. On the small iPhone, open the keyboard on auth, setup, mission evidence, all three log forms, and review. Scroll to the final field and confirm the action buttons are reachable. Check the date picker and invite code screens as well.

**Next step:** Rehearse on both phones and record the results.

### Step 11 – Sample history and account reset (2026-11-27)

**Status:** ✅ Implementation and automated checks complete. Live migration and two-phone checks pending.

**What was built:** Settings confirms and runs the load and reset actions with loading and success feedback. The squad creator gets Variant A and a joiner gets Variant B. Both replay normal log, mission, and streak XP. The 10-applications mission completes in week −1 at the later of the 10th application and the third coffee chat, as documented in `docs/06`. Load preserves completed missions and their evidence and XP, rebuilds the profile and badges, and runs the recommendation engine. Reset preserves onboarding, AI preference, squad membership, and the other account's logs and rewards.

**Files added/changed:** `app/settings.tsx`, `src/context/GameContext.tsx`, `src/game/sampleData.ts`, `src/game/xp.ts`, the missions, sample history, and XP repos, `__tests__/sampleData.test.ts`, schema and migration SQL, and `docs/02-data-model.md` and `docs/06-sample-data.md`.

**Packages installed:** None.

**Schema changes:** Run the exact [Step 11 incremental SQL](supabase/migrations/20261128_sample_history.sql) after the Step 10 migration. The authenticated load and reset RPCs share a per-account profile lock. Load records one zero-XP marker and reset clears it with the caller's progress. Live SQL is pending.

**Checks:** `npx tsc --noEmit` passed. `npm test` passed all 96 tests. `npx expo-doctor` passed 20/20. The iOS bundle exported. Local PostgreSQL verified fresh install, re-running the migration on Step 10 data, transactional rollback, two simultaneous loads yielding one successful load, both variants' balances and stages, preservation of a live mission and its evidence and XP, and reset isolation across two accounts. The Step 10 raid SQL regression also passed with the Step 11 schema.

**Two-phone checks (pending):**
1. Create two fresh accounts with 8 hours per week. Create the squad on Phone A and join it on Phone B.
2. On Phone A, use **Me → Settings → Load sample history**. Verify Stage 4, Level 4, 600 XP, a 3-day streak, a 4-week streak, four badges, and the Rework résumé, Get referrals, and Application push recommendations. Reopen Settings and confirm Load sample history is disabled.
3. Load sample history on Phone B. Verify Stage 4, Level 4, 610 XP, the same streak and badge counts, and the Practice behavioral, Case mock, and Application push recommendations. Confirm the shared raid shows 5 / 40 with a fresh squad and the default target.
4. Reset Phone A in Settings. Verify Stage 1, Level 1, 0 XP, and that the account remains in its squad. Check that Phone A can load again and that Phone B keeps its own history and rewards.

**Next step:** Step 12 – Polish and demo rehearsal.

### Step 10 follow-up – Members visibility (2026-11-27)

**What changed:** Squad displays the member roster and goal as soon as the roster loads. Weekly applications, activity, and reviews can fail independently. The screen identifies unavailable counts and lets the user pull down to retry.

**Checks:** TypeScript passed, all 81 Jest tests passed, Expo Doctor passed 20/20, and the running Expo server served the updated iOS bundle. The Expo Go device check is pending.

**Phone check:** Reload in Expo Go and open Squad. Verify that Members appears below Weekly raid and that each squadmate has a weekly application count. For a failed counts request, verify that the goal and roster remain visible.

### Step 10 – Squad, Stats, and atomic weekly raid rewards (2026-11-27)

**Status:** ✅ Implementation and automated checks complete. Live migration and phone checks pending.

**What was built:** Squad details with tap-to-copy invite code, weekly applications and raid progress, member streaks, existing reviews, and the live feed. Stats shows six metrics and compares this week with last week. Both screens use `src/game/stats.ts` for calculations. Application and profile changes refresh the squad without a manual reload.

**Packages installed:** None.

**Schema changes:** Run the exact [Step 10 incremental SQL](supabase/migrations/20261127_weekly_raid.sql) on the existing Supabase database. `processEvent` calls the authenticated raid RPC, which validates eligibility against the server’s Austin week and atomically credits each member and writes one feed item. Matching legacy awards are credited toward the same week’s claim. The existing RLS policies remain in place, with extra guards on squad membership and server-owned raid awards. Individual XP totals sync under the same profile lock.

**Checks:** `npx tsc --noEmit` passed. `npm test` passed all 80 tests. Expo Doctor passed 20/20. The iOS bundle exported successfully. Local PostgreSQL passed `supabase/tests/weekly_raid.sql` on both a new database and one with the incremental migration applied twice. Two concurrent PostgreSQL requests produced one claim, one XP award per member, and one feed item.

**Two-phone checks (pending):**
1. Join the same squad. Keep Phone A on Squad and log an application on Phone B. Phone A’s raid bar and B’s weekly count should go up without refreshing.
2. On Stats, check all six tiles against the logs, missions, and profile. Calculate the response rate by dividing every application whose status is anything other than Applied by all applications. Check this week versus last week using Monday–Sunday dates.
3. Bring the squad to one application short of its goal. Close Phone A, log the final application on Phone B, then reopen A. Check that both accounts received one 100-XP raid award and that the feed shows one “🏁 Raid complete!” item. Log another application that week and confirm that neither award repeats.

**Next step:** Step 11 – Sample history + reset.

### Step 9 – AI provider + settings toggle + fallback (2026-11-27)
**Status:** ✅
**What was built:** Added the OpenAI-compatible provider, strict batch validation, background mission personalization, and Settings from the Me tab. The settings toggle updates the display immediately and saves the preference. Replies containing any unknown mission ID are discarded across the batch. The recommendation engine selects and saves the missions before AI runs. Updated the Step 9 agent prompt to match.
**Packages installed:** none.
**Schema changes:** none. Reused `profiles.ai_enabled` and `user_missions.ai_title` / `ai_tip`.
**Checks:** `npx tsc --noEmit` passed. `npm test` passed all 79 tests, including mixed IDs and a rejected key. Expo Doctor passed 20/20. The iOS bundle exported successfully.
**Phone checks (pending):**
1. With the Gemini key present, trigger new recommendations. Verify that built-in wording appears immediately and switches to ✨ AI wording within a few seconds. Unlock the next stage and check its mission copy too.
2. Go to Me → Settings. Turn AI off and verify that titles and tips switch instantly to built-in wording. Turn AI back on and verify that the saved titles and tips return. Reopen Settings to verify that the switch state persisted.
3. Remove the AI key from `.env` and restart Expo. Verify that Settings shows “No key – using built-in missions” and that new and existing missions are usable with built-in titles and tips.
4. Tap Log out and verify that the Welcome screen opens.
**Next step:** Step 10 – Squad tab (raid, members) + Stats tab.

### Housekeeping – idempotent approval payout + docs sync (2026-11-27)
**Status:** ✅
**What was built:** Guarded the approval completion write on the current database status. Retried evidence and XP writes reuse the existing primary keys with the mission or request UUID. Existing mission XP rows with older random IDs are checked by user and mission before insertion. Synced the Step 7 screen notes and recommendation rule tracking docs.
**Packages installed:** none.
**Schema changes:** none.
**Checks:** `npx tsc --noEmit` passed with no errors and `npm test` passed all 73 tests. The regression tests cover concurrent payouts, legacy mission XP, and distinct review requests.
**Phone check:** Approve a request on Phone B while Phone A is closed, then reopen Phone A and refresh Squad on both phones. Verify one mission completion and one requester payout, and at most one +15 reviewer payout (subject to the daily cap).
**Next step:** Step 9 – AI provider + settings toggle + fallback.

### Fix – recommendation reason refresh for older missions (2026-11-27)
**Status:** ✅
**What was built:** A bug report: after deleting an application, "Rework your résumé"'s reason stayed frozen in past tense even though R1 should still have been firing, and it never corrected itself. See Decisions for the investigation (the prior fix had no `rule_id` column at all, so the user's exact hypothesis didn't apply literally — the real gap was that returning to Journey never re-ran the engine itself, only refetched missions, so a fire-and-forget engine call racing with navigation could leave a stale reason on screen with nothing to correct it). Fixed by closing that trigger gap and adding the `rule_id` column anyway, since it was a reasonable ask and closes a separate latent robustness gap:
- `supabase/schema.sql` / `docs/02-data-model.md` §4.3: added `user_missions.rule_id` (`text`, nullable, `check (rule_id is null or rule_id in ('R1','R2','R3','R4','R5'))`), via a guarded `alter table ... add column if not exists` so re-running the whole file stays safe on an already-migrated database. **Exact SQL to run** (the `alter table` line is all that's new/needed; re-running the whole `schema.sql` file also works):
  ```sql
  alter table user_missions add column if not exists rule_id text;
  ```
  Optional one-off backfill (the app also backfills this automatically, mission by mission, the next time the engine runs for each user — this just does it immediately for everyone instead of waiting):
  ```sql
  update user_missions
  set rule_id = case template_key
    when 'REC_REWORK_RESUME' then 'R1'
    when 'REC_GET_REFERRALS' then 'R1'
    when 'REC_PRACTICE_BEHAVIORAL' then 'R2'
    when 'REC_PRACTICE_CASE' then 'R2'
    when 'REC_NETWORK_SPRINT' then 'R3'
    when 'REC_APPLICATION_PUSH' then 'R4'
    when 'REC_STRETCH_ROLES' then 'R5'
    else rule_id
  end
  where source = 'recommended' and rule_id is null;
  ```
- `src/game/engine.ts`: `ExistingMission` gained `ruleId: RuleId | null` (from the new column); `ReasonUpdate` now carries `reason` and/or `ruleId` independently (either, both, or — implicitly, by omission — neither). `refreshReasons` now resolves each mission's rule as `mission.ruleId ?? TEMPLATE_RULE[mission.templateKey]` (the same static map as before, now a fallback instead of the only source) and includes a `ruleId` backfill in its output whenever `mission.ruleId` was null, independent of whether the reason text itself also changed.
- `src/repo/missionsRepo.ts`: `UserMission`/`UserMissionRow` gained `ruleId`/`rule_id`; `createRecommendedMissions` now saves `recommendation.ruleId` (already available, unused until now) on every new row; `updateMissionReasons` builds a partial patch (`reason` and/or `rule_id`, whichever `ReasonUpdate` actually set) instead of always writing `reason`.
- `app/(tabs)/journey.tsx`: focus effect now calls `runRecommendationEngine()` alongside `refreshMissions()` — the "after returning to Journey" guarantee the bug report asked for, independent of whether an earlier fire-and-forget call from the Log tab has finished.
- `__tests__/engine.test.ts`: T8/T9 and the existing `refreshReasons` tests updated for the new required `ruleId` field; replaced the old single-shot "resumes live updates" test with a true two-step freeze-then-refire cycle (`un-freezes once the rule fires again, after having frozen when it stopped firing`); added a `missing rule_id` describe block (3 new tests: backfill alongside a live update, backfill-only on an already-frozen reason, no-op on a completed mission).
**Files added/changed:** `supabase/schema.sql`, `docs/02-data-model.md`, `src/game/engine.ts`, `src/repo/missionsRepo.ts`, `app/(tabs)/journey.tsx`, `__tests__/engine.test.ts`, `PROGRESS.md`.
**Packages installed:** none.
**Schema changes:** yes — see the `alter table` SQL above. **You must run it** (or the whole updated `schema.sql`) before `rule_id` backfilling/storage works; until then the code-level `TEMPLATE_RULE` fallback keeps everything working off `template_key` alone, exactly as before this fix, so nothing breaks in the meantime.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` ✅ 70/70 passed (67 + 3 new) · `npx expo-doctor` showed 19/20 (a network-dependent package-version check failed to fetch Expo's module list; no packages were touched by this fix — see "Overall state" above).
**How the user verifies on the phone:**
1. Run the `alter table` SQL above (or the whole `schema.sql`) in the Supabase SQL editor.
2. Get a live "Rework your résumé" recommendation on screen, then edit/delete applications until its rule should no longer fire (response rate climbs to 10%+) — go back to Journey (or just let the tab regain focus) → the reason freezes to "Recommended `<date>`: ... below 10%." in past tense.
3. Edit/delete again so the response rate drops back below 10% with 15+ applications → return to Journey → the reason goes back to live wording with current numbers, not stuck on the frozen text.
4. `npm test` passes (70 tests).
**Next step:** Step 9 – AI provider + settings toggle + fallback

### Fix – refresh recommendation reasons (2026-11-27)
**Status:** ✅
**What was built:** docs/04 §4 guard rail 4 said a recommendation's reason line never changes once set, which left stale numbers on screen once the underlying stats moved on — confusing for a live demo. Guard rail 4 now also keeps each uncompleted recommended mission's reason current without ever deleting the mission:
- `src/game/engine.ts`: `ExistingMission` gained `id` and `reason` fields (both already present on a real `UserMission`, so no caller conversion was needed). Rule evaluation was factored into a shared `evaluateRules(stats)` (used by both `recommend()` and the new function, so the two can never disagree on a rule's current reason text) plus a static `TEMPLATE_RULE` map (template key → the one rule that ever creates it — see Decisions for why this replaces a `rule_id` column). New `refreshReasons(stats, existing, now)`: for every uncompleted recommended mission, replaces the reason with current numbers if its rule still fires, or freezes it once as `"Recommended <short date>: <original reason, past tense>"` if not (already-frozen reasons are left alone; a later refire un-freezes automatically).
- `__tests__/engine.test.ts`: 4 new tests — still-fires (reason updates), no-longer-fires (reason freezes once, and freezing twice is a no-op), a refire resuming live updates, and completed missions being left alone.
- `src/repo/missionsRepo.ts`: added `updateMissionReasons(updates)` — applies `refreshReasons`'s output as individual `reason` column updates.
- `src/context/GameContext.tsx`: `runRecommendationEngine()` now also calls `refreshReasons()` alongside `recommend()` on every run (same trigger points as Step 8: the `processEvent` hook, log edits/deletes, app foreground, and the Dev tools button) and saves its output via `updateMissionReasons`.
- `docs/04-mission-engine.md` §4: guard rail 4 rewritten to describe the refresh/freeze/un-freeze behavior above.
**Files added/changed:** `src/game/engine.ts`, `__tests__/engine.test.ts`, `src/repo/missionsRepo.ts`, `src/context/GameContext.tsx`, `docs/04-mission-engine.md`, `PROGRESS.md`.
**Packages installed:** none.
**Schema changes:** none — see Decisions for why a `rule_id` column wasn't needed.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` ✅ 67/67 passed (63 + 4 new) · `npx expo-doctor` ✅ 20/20 checks passed.
**How the user verifies on the phone:**
1. Get a "Rework your résumé" recommendation on screen (e.g. Dev tools → Add 15 test applications), note its reason line.
2. Log a few more test applications or edit some to `responded` so the response rate climbs to 10%+, then background and reopen the app (or revisit Journey) → the reason line changes to "Recommended `<today's date>`: Response rate was ...% ... below 10%." and doesn't keep changing on further app opens.
3. If the response rate drops back below 10% again, the reason line goes back to live numbers.
4. `npm test` passes (67 tests).
**Next step:** Step 9 – AI provider + settings toggle + fallback

### Step 8 – Mission engine + recommendations (2026-11-27)
**Status:** ✅
**What was built:**
- `src/game/engine.ts` (new): `recommend(stats, existing, now)` — docs/04 §4's R1–R5 rules in priority order, `weeklyPace(weeklyHours)` (`max(3, round(hours/2))`), reason strings copied verbatim from docs/04 §4 with the numbers filled in, and all three guard rails (no duplicate uncompleted template; 7-day cooldown after completion; cap of 3 uncompleted recommended missions at once, higher-priority rules filling the cap first). Pure — no Supabase, no React, and no import of `missionsRepo`'s `UserMission` (see Decisions for why).
- `__tests__/engine.test.ts` (new): docs/04 §8's T1–T9, 9 new tests (T10/T11 are AI-reply parsing cases — Step 9's `ai/parse.ts`, not this file).
- `src/repo/missionsRepo.ts`: added `createRecommendedMissions(userId, recommendations)` — saves the engine's output as `user_missions` rows (`source: 'recommended'`, `status: 'available'`, `reason` filled in, title/description/evidence shape copied from the catalog template).
- `src/repo/logsRepo.ts`: added `createTestApplications(userId, count)` for the new Dev tools button — one batched insert of `count` `applied` applications dated today.
- `src/context/GameContext.tsx`: added `runRecommendationEngine()` — the mission-engine trigger (docs/04 §5): fetches a fresh profile/missions/applications/coffee chats/interviews, builds `UserStats` (`game/stats.ts`), calls `recommend()`, and saves any results. Wired to all four trigger points docs/04 §5 asks for this step: the Step 6 hook inside `processEvent` (covers "any mission completed" and "any log entry added" via its existing XP sources), a direct call from `app/log-entry.tsx` for edits/deletes that don't go through `processEvent`, a new `AppState` "foreground" listener (alongside `SquadContext`'s own, independent one), and the new Dev tools button. (Onboarding and "Load sample history" are the other two docs/04 §5 triggers — out of scope: onboarding already existed before this step and wasn't touched, and sample history is Step 11's job.)
- `app/log-entry.tsx`: `recomputeAndProcessXp`'s no-XP-source branch (a plain edit or delete) now calls `runRecommendationEngine()` directly, since `processEvent` never runs for it.
- `app/(tabs)/journey.tsx`: new "Recommended for you" section above the stage islands — a `Card` per non-completed recommended mission with its title and reason line, tap → Mission detail.
- `app/mission/[id].tsx`: shows a recommended mission's reason line (💡) under the description.
- `app/(tabs)/me.tsx`: Dev tools gained **Add 15 test applications** — inserts the rows, then the same completion/engine follow-up a real log entry gets (see Decisions).
**Files added/changed:** `src/game/engine.ts` (new), `__tests__/engine.test.ts` (new), `src/repo/missionsRepo.ts`, `src/repo/logsRepo.ts`, `src/context/GameContext.tsx`, `app/log-entry.tsx`, `app/(tabs)/journey.tsx`, `app/mission/[id].tsx`, `app/(tabs)/me.tsx`, `PROGRESS.md`.
**Packages installed:** none.
**Schema changes:** none — `user_missions.reason`/`source`/`status` already existed (docs/02 §4.3, Step 2's schema.sql).
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` ✅ 63/63 passed (54 + 9 new engine tests) · `npx expo-doctor` ✅ 20/20 checks passed.
**How the user verifies on the phone:**
1. Me tab → Dev tools → **Add 15 test applications** → go to Journey → a new "Recommended for you" section appears above Stage 1, showing "Rework your résumé" and "Get 2 referrals" (R1: 15 applications, 0% response rate), each with a reason line like "Response rate 0% from 15 applications – below 10%." (Depending on existing coffee-chat count, "Networking sprint: 2 more coffee chats" may also appear — R3 fires independently and the cap is 3.)
2. Tap one of those cards → Mission detail opens and shows the same reason line (💡) under the description.
3. Edit or delete a logged application's status (e.g. mark it `responded`) → background the app and reopen it (or just revisit Journey) → the recommendations update to match the new numbers within one engine run.
4. `npm test` passes (63 tests, including the new T1–T9 engine cases).
**Next step:** Step 9 – AI provider + settings toggle + fallback

### Fix – review checklist wording + modal title overlap (2026-11-27)
**Status:** ✅
**What was built:**
- `src/game/catalog.ts` / `docs/05-gamification.md` §6.2: reworded two `APPROVAL_CHECKLISTS` items — `S1_RESUME_FEEDBACK`'s "My comment has at least 3 specific edits" → "My comment is specific: what works well, and what to change (or why no changes are needed)"; `S4_MOCK_INTERVIEW`'s "My comment names 1 strength and 1 improvement" → "My comment names specific strengths and what to improve". The Approve rule itself (every box ticked + comment ≥10 characters) is unchanged.
- `app/review/[requestId].tsx`: the mission title was `fontSizes.xxl`/bold, rendering oversized and blurred right behind the screen's native "Review request" header (set in `app/_layout.tsx`) and overlapping it. Dropped it to normal text (`fontSizes.md`/semibold) below the header.
**Files added/changed:** `src/game/catalog.ts`, `docs/05-gamification.md`, `app/review/[requestId].tsx`, `PROGRESS.md`.
**Packages installed:** none.
**Schema changes:** none.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` ✅ 54/54 passed · `npx expo-doctor` ✅ 20/20 checks passed.
**How the user verifies on the phone:**
1. Open a résumé-feedback or mock-interview review request → the checklist shows the new wording.
2. The mission title now sits as plain text under the "Review request" header, no overlap/blur.
**Next step:** Step 8 – Mission engine + recommendations

### Step 7 – Approvals + Realtime + feed (2026-11-27)
**Status:** ✅
**What was built:**
- `src/game/reviewer.ts` (new): `pickReviewer(requesterId, members, history, random?)` and `eligibleReviewers(requesterId, members)`, the full docs/05 §6.1 rotation rule (not the requester, not a bot; exclude this requester's last reviewer; fewest pending reviews; then fewest total reviews of this requester; then random).
- `__tests__/reviewer.test.ts` (new): the docs/05 §9 cases (1 eligible, 3 eligible excludes the last reviewer, bots never picked) plus the pending-count and total-reviews tiebreaks. 7 new tests.
- `src/game/xp.ts`: `REVIEW_XP` (15), `REVIEW_DAILY_CAP` (3), `REVIEW_REASON`, `reviewXp(reviewsAlreadyRewardedToday)` (docs/05 §2's "max 3 rewarded reviews per day"). `__tests__/xp.test.ts` got 3 new cases for it.
- `src/repo/approvalsRepo.ts` (new): `createRequest` (assigns the reviewer via `game/reviewer.ts`, flips the mission to `pending_approval`, posts the `approval_requested` feed item), `respond` (records approve/reject + comment, posts the `approved`/`rejected` feed item), `listForSquad`, `getRequest`, `countMyReviews` (the SQUAD_HELPER badge stat).
- `src/repo/feedRepo.ts` (new): `listActivityFeed(squadId)` — the read side of the feed; writes stay in `xpRepo.postActivityFeedItem` (Step 6's decision, reused as-is).
- `src/repo/missionsRepo.ts`: added `getMissionById` (any mission visible via RLS, yours or a squadmate's — needed to look up the *requester's* mission on the *reviewer's* phone), `markMissionPendingApproval`, `completeApprovalMission` (evidence + completed + stage-unlock check, mirrors `completeLinkMission`), `revertApprovalMission` (back to `available` after a rejection).
- `src/repo/profilesRepo.ts`: added `listSquadMembers(squadId)`.
- `src/repo/xpRepo.ts`: added `countTodayXpEventsWithReason` (generic daily-count helper, used for the review XP cap).
- `src/context/SquadContext.tsx` (new): `squad`, `members`, `feed`, `requests`, `isLoading`, `error`, `refresh()`, `respondToRequest()`. Subscribes to Supabase Realtime on `confirmation_requests` and `activity_feed` for the user's squad (full refetch on any change — simpler than patching one row, still well inside the ~2s demo target), re-fetches on app foreground, and cleans up its channel on unmount/squad change. Deliberately has no dependency on `GameContext` (see Decisions) — polls for its own squad id every 3s until the user actually has one.
- `src/context/GameContext.tsx`: `XpSource` gained a `{ kind: 'review' }` case, handled in `processEvent` with the new review XP cap; the SQUAD_HELPER badge stat now comes from `approvalsRepo.countMyReviews` instead of a hardcoded 0. Added `getMissionById`, `requestApproval` (the "Ask squad to confirm" action), `completeApprovalMission` (approve path: evidence + complete + XP), `revertApprovalMission` (reject path: back to available, no XP) — same "best-effort XP after an already-successful save" pattern as `completeLinkMission`.
- `src/components/ApprovalBanner.tsx` (new): global banner, rendered in `app/_layout.tsx`. Diffs `SquadContext`'s live `requests` against its own previous snapshot to detect (a) a brand-new pending request assigned to me (reviewer banner, tap -> Review) and (b) one of my own requests just leaving `pending` (requester banner). It's also where the requester-side processing from docs/08 Step 7 item 7 lives — see Decisions for why this one component, not either context, owns that.
- `app/mission/[id].tsx`: the `approval` evidence branch is real now — locked / waiting-for-X / approved-by-X-with-comment / rejected-with-comment-and-retry, an optional link field (validated against `ALLOWED_LINK_SITES` when the template has one), and "Ask squad to confirm" (disabled with "Invite a squadmate first" when `game/reviewer.ts`'s `eligibleReviewers` is empty).
- `app/review/[requestId].tsx`: real modal — mission + requester, Open link, the catalog checklist (`APPROVAL_CHECKLISTS`), a required 10+ character comment, Approve/Reject (Approve also needs every box ticked). Only the assigned reviewer sees the interactive form; anyone else (including the requester) sees a read-only "waiting for" or "resolved" view.
- `app/(tabs)/squad.tsx`: real screen — a small squad-name/invite-code/member-count line, "Pending reviews for you" (tap -> Review), and the live activity feed with relative times ("2m ago"), pull-to-refresh as the manual Realtime backup. The member list with streaks and the weekly raid bar are still Step 10.
- `app/_layout.tsx`: added `<SquadProvider>` (nested inside `GameProvider`) and `<ApprovalBanner />` (rendered after `<RewardOverlay />` so it stays visible on top when both show at once, per the demo script).
**Files added/changed:** `src/game/reviewer.ts` (new), `__tests__/reviewer.test.ts` (new), `src/game/xp.ts`, `__tests__/xp.test.ts`, `src/repo/approvalsRepo.ts` (new), `src/repo/feedRepo.ts` (new), `src/repo/missionsRepo.ts`, `src/repo/profilesRepo.ts`, `src/repo/xpRepo.ts`, `src/context/SquadContext.tsx` (new), `src/context/GameContext.tsx`, `src/components/ApprovalBanner.tsx` (new), `app/mission/[id].tsx`, `app/review/[requestId].tsx`, `app/(tabs)/squad.tsx`, `app/_layout.tsx`, `PROGRESS.md`.
**Packages installed:** none.
**Schema changes:** none — `confirmation_requests` and `activity_feed` already had Realtime enabled and the RLS this step relies on (requester creates, only the assigned reviewer can resolve while pending, 10+ character comment) since Step 2's `supabase/schema.sql`.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` ✅ 54/54 passed · `npx expo-doctor` ✅ 20/20 checks passed · `npx expo export --platform ios` ✅ bundles clean.
**How the user verifies on the phone (docs/08 Step 7 acceptance criteria) — TWO PHONES:**
1. Both phones already in the same squad (from Step 3), past Stage 1 (Me tab → Dev tools → Unlock all stages if needed).
2. **Phone A:** Journey → "Get résumé feedback from your squad" → paste a Drive link in the optional link field → **Ask squad to confirm** → Mission detail now shows "⏳ Waiting for `<B's name>` to review."
3. **Phone B:** within ~2 seconds, a banner slides down: "`<A's name>` asks you to confirm: Get résumé feedback from your squad · Review." Tap it → opens the Review screen → **Approve ✅** is disabled until every checklist box is ticked **and** a comment is written (try tapping it first with nothing filled in — stays disabled). Tick all boxes, write a 10+ character comment → **Approve ✅**.
4. **Phone A:** within ~2 seconds, a banner appears ("`<B's name>` approved your Get résumé feedback from your squad ✅") alongside the **+60 XP** reward overlay; Mission detail now shows "✅ Approved by `<B's name>` · "`<comment>`"". **Phone B's** Squad tab feed and **Phone A's** Squad tab feed both show the approval.
5. **Reject path:** repeat with a different approval mission (e.g. a `REC_*` one, or retry the same template after unlocking more stages) — on Phone B's Review screen, write a comment and tap **Reject ✕** instead. Phone A's banner shows "...rejected your..."; Mission detail shows "❌ Rejected by `<B's name>` · "`<comment>`"" and the link field + **Ask squad to confirm** button are back (retry).
6. **Can't review own request:** on Phone A, try opening `review/<the request's id>` directly (or just note that no banner/Review link for *this* request ever appears on Phone A) — Phone A is the requester, not the assigned reviewer, so it only ever gets the read-only/requester view, never the checklist+Approve/Reject form.
7. `npm test` passes (54 tests, including the new reviewer/review-XP cases).
**Next step:** Step 8 – Mission engine + recommendations
**Notes for the next agent:**
- The Step 8 hook is still the same marked comment inside `GameContext.processEvent` — nothing from this step changed where that goes.
- `approvalsRepo.countMyReviews` and `SquadContext`'s `requests` are both squad-wide reads (RLS already allows it) — Step 10's Squad tab member list (this-week applications + streaks) and the weekly raid bar can reuse the same `members`/`squad` data `SquadContext` already loads, no new repo calls needed for those pieces.
- See Known issues for: the rotation branch being unverified in the live 2-phone demo (only unit-tested), and a narrow double-processing race in `ApprovalBanner` if two Realtime events for the same request arrive faster than the first one's `refreshMissions()` resolves.

### Step 6 – XP, levels, streaks, badges, reward overlay (2026-11-27)
**Status:** ✅
**What was built:**
- `src/game/xp.ts` (new): `perEntryXp` (the 60/day cap on "Logged a(n)..." XP, docs/05 §2), `xpForMission` (catalog lookup), `levelFor` and `progressWithinLevel` (docs/05 §3).
- `src/game/streaks.ts` (new): `updateStreaks` (the full docs/05 §4 table, including milestone detection — returns every milestone crossed, not just one, see Decisions), `displayStreaks` (the "stale streak shows 0" display rule), and `recomputeStreaksFromActiveDays` (replays `updateStreaks` over a sorted list of active days — the pure half of `recomputeProfile`).
- `src/game/badges.ts` (new): `newBadges(stats, profile, alreadyEarned)`, all 8 conditions from docs/05 §5.
- `src/game/raid.ts` (new): `raidReason` (the `RAID_<year>-W<week>` dedup key, our own Monday-anchored numbering, see Decisions), `raidProgress`, `hasAlreadyPaidRaid`.
- `__tests__/xp.test.ts`, `streaks.test.ts`, `badges.test.ts`, `raid.test.ts` (new): every row of docs/05 §9 for these four areas, plus direct coverage of the new pure functions (`progressWithinLevel`, milestone detection, `recomputeStreaksFromActiveDays`, all 8 badge conditions, `raidReason`'s week boundaries). 30 new tests, 44 total.
- `src/repo/xpRepo.ts` (new): `insertXpEvent`, `updateXpAndLevel`, `updateStreakFields`, `sumTodayPerEntryXp` (today's per-entry XP so far, for the cap), `listMyXpReasons` (the raid "already paid" check), `recomputeProfile(userId)` (docs/05 §4 — rebuilds `xp_total`/`level`/both streaks from every `xp_events` row; not wired to a button yet, Step 11's job), and `postActivityFeedItem` (shared with `badgesRepo`, see Decisions).
- `src/repo/badgesRepo.ts` (new): `listMyBadgeKeys`, `awardBadge` (duplicate-safe on the `(user_id, badge_key)` primary key).
- `src/repo/squadsRepo.ts`: added `getSquad(id)` and `getSquadWeeklyApplicationCount(squadId, today)` for the raid check — RLS already lets any squad member read every squadmate's `applications` row, no RPC needed.
- `src/repo/missionsRepo.ts`: `recomputeLogCountMissions` now **returns** the missions it just auto-completed (was `void`) so `processEvent` knows to award their XP; removed the now-fully-unused `getMission(id)` (dead since Step 5's `GameContext` migration).
- `src/context/GameContext.tsx`: added `processEvent(sources: XpSource[])` — runs docs/05 §8 steps 1–7 for a batch of `{kind:'mission', mission}` / `{kind:'log_entry', entryKind}` sources as one combined event (one overlay, one streak update, one badge check), with a clearly marked **Step 8 hook** comment for where the recommendation engine plugs in. Added `rewardPayload`/`dismissReward` (read by the global overlay). `completeLinkMission` now calls `processEvent` after saving, with `processEvent` failures swallowed (best-effort) so a gamification hiccup can't make an already-successful completion look failed (see Decisions).
- `app/log-entry.tsx`: `handleSave`/`handleDeleteConfirmed` now separate the critical save (blocking, shows errors) from XP processing (fire-and-forget via a new `recomputeAndProcessXp` helper, logged to the console in dev on failure) — same reasoning as `completeLinkMission` above. Calls `processEvent` with a `log_entry` source only when a **new** entry was created, not on edits.
- `src/components/HeaderBar.tsx` (new): level + title, an XP progress bar, 🔥/📅 streaks (via `displayStreaks`). Added to the top of Journey, Log and Me (see Decisions re: `squad`/`stats` placeholders).
- `src/components/RewardOverlay.tsx` (new): "+XP", "LEVEL UP!" if it applies, then any badge cards; fades/scales in with `Animated`, a success haptic (`expo-haptics`) on appearance, auto-dismisses after 2s or on tap. Rendered once in `app/_layout.tsx`.
- `app/(tabs)/me.tsx`: added the badges grid — all 8 from the catalog, earned ones in color, unearned ones greyed with the name replaced by "?" (docs/03 #10).
**Files added/changed:** `src/game/xp.ts` (new), `src/game/streaks.ts` (new), `src/game/badges.ts` (new), `src/game/raid.ts` (new), `__tests__/xp.test.ts` (new), `__tests__/streaks.test.ts` (new), `__tests__/badges.test.ts` (new), `__tests__/raid.test.ts` (new), `src/repo/xpRepo.ts` (new), `src/repo/badgesRepo.ts` (new), `src/repo/squadsRepo.ts`, `src/repo/missionsRepo.ts`, `src/context/GameContext.tsx`, `src/components/HeaderBar.tsx` (new), `src/components/RewardOverlay.tsx` (new), `src/game/catalog.ts` (added `getBadgeDef`), `app/_layout.tsx`, `app/(tabs)/journey.tsx`, `app/(tabs)/log.tsx`, `app/(tabs)/me.tsx`, `app/log-entry.tsx`, `package.json`, `package-lock.json`, `PROGRESS.md`.
**Packages installed:** `expo-haptics` — via `npx expo install` (on the allowed list, `docs/07` §4).
**Schema changes:** none.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` ✅ 44/44 passed · `npx expo-doctor` ✅ 20/20 checks passed · `npx expo export --platform ios` ✅ bundles clean.
**How the user verifies on the phone (docs/08 Step 6 acceptance criteria):**
1. On an account past Onboarding, check **Me tab** → Dev tools → **Unlock all stages** if you want to test past Stage 1.
2. **Journey**: every tab (Journey/Log/Me) now shows a header bar under the status bar — "Lv 1 Rookie", an empty-ish XP bar, 🔥 0, 📅 0.
3. Tap **"Upload your résumé"** → submit a valid Drive link → mission completes → a **"+30 XP"** overlay appears (with a light haptic buzz) and auto-dismisses after ~2s (or tap it) → back on Journey/any tab, the header's XP bar has visibly moved.
4. **Log tab** → Applications → **+** → log your first application (any valid company/role) → **Save**. Within a moment (fire-and-forget), go back to **Me tab** → the Badges grid now shows **📨 First Application** in color; the rest stay grey with "?" instead of a name.
5. Keep logging/completing things on the same day — the header's 🔥 shows **1** once any XP event has been saved today (check `last_active_date` in Supabase if you want to confirm it's today's date).
6. Log 15 applications in one day (Dev tools doesn't have a shortcut for this — use the Log tab's + repeatedly, or check `xp_events` in Supabase afterward) → sum of "Logged an application" `xp_events.amount` for today should total **60**, not 75.
7. `npm test` passes (XP, level, streak, badge, raid tests, 44 total).
**Next step:** Step 7 – Approvals + Realtime + feed
**Notes for the next agent:**
- Step 7's reviewer XP (+15, cap 3/day) isn't wired into `game/xp.ts` yet — add it there alongside `PER_ENTRY_XP` when approvals land, and remember `badgesRepo`'s `SQUAD_HELPER` condition is waiting on a real `reviewsCompleted` count (currently hardcoded to 0 in `GameContext.processEvent`).
- `FIRST_INTERVIEW`/`OFFER_UNLOCKED` badges and their XP are correctly wired to `S4_REAL_INTERVIEW`/`S5_LOG_OUTCOME` reaching `status: 'completed'` — once Step 7 makes `approval`-type missions completable, these should start firing with no further changes needed in `game/badges.ts` or `processEvent`.
- The squad raid payout is best-effort/per-user only (see Known issues) — Step 10's Squad tab should show the live raid progress bar regardless of who's been paid, since `squadsRepo.getSquadWeeklyApplicationCount` already computes exactly that number.
- `xpRepo.recomputeProfile(userId)` is correct and tested but has no caller yet — Step 11's "Reset"/"Load sample history" buttons are its first real use.
- The Step 8 hook is a plain comment inside `GameContext.processEvent` (search for "Step 8 hook") — when `src/game/engine.ts` exists, call it there with a freshly-built `UserStats` and save any `source: 'recommended'` missions it returns.

### Step 5 – Log tab, entries, log_count missions (2026-11-27)
**Status:** ✅
**What was built:**
- `src/context/GameContext.tsx` (new): `profile`, `missions`, `isLoading`, `error`, `refreshProfile`/`refreshMissions`/`refresh`, and the mission-mutating actions Journey/Mission detail/Me need — `completeLinkMission`, `recomputeLogCountMissions`, `getLogCountProgress`, `unlockAllStages` — each a thin wrapper over `missionsRepo` that updates context state afterward. `app/_layout.tsx` wraps the app in `<GameProvider>` (inside `AuthProvider`). `app/(tabs)/journey.tsx`, `app/(tabs)/me.tsx` and `app/mission/[id].tsx` were rewritten to call `useGame()` instead of `profilesRepo`/`missionsRepo` directly — behavior kept identical (same focus-triggered refetch pattern as Step 4, just reading from shared context state now).
- `src/repo/logsRepo.ts` (new): full CRUD (`listMy*`, `get*`, `create*`, `update*`, `delete*`) for `applications`, `coffee_chats`, `interviews` (docs/02 §4.6–4.8). Lists are ordered by the entry's own date field descending, `created_at` descending as a tiebreaker (see Decisions).
- `app/(tabs)/log.tsx`: real screen — a 3-way segmented control, newest-first lists (status chip on applications, outcome chip on interviews), the exact "No applications yet. Tap + to log your first one." empty state (plus authored equivalents for the other two), and a floating **+** button that opens the log-entry modal for whichever segment is showing. Every row is tappable to edit.
- `app/log-entry.tsx`: real modal — one form per `kind` route param (application / coffee_chat / interview), prefilled from the row when an `id` param is also present. Application: company, role, optional job link (any `https://`), date, status chips. Coffee chat: person's name, company, date, optional notes. Interview: company, date, round chips, outcome chips, and an optional "linked application" picked from a row of `Chip`s (no picker library available, docs/07 §4). **Save** validates required fields and the job-link's `https://` prefix; **Delete** (edit mode only) confirms via `Alert.alert` first. Both call `useGame().recomputeLogCountMissions()` after the repo call succeeds, then `router.back()`.
- `src/game/missionProgress.ts` (new) + `__tests__/missionProgress.test.ts` (new): `countQualifyingEntries`/`hasReachedTarget`, the pure base-counts-all / recommended-counts-only-new-entries rule (docs/04 §2).
- `src/repo/missionsRepo.ts`: added `getLogCountProgress(mission)` (read-only, for Mission detail's "7 / 10") and `recomputeLogCountMissions(userId)` (re-checks every `available` `log_count` mission, and for any that reached its target: inserts an evidence row with note `"Count reached N"`, marks it `completed`, and runs the Step 4 stage-unlock check for base missions). Removed the now-unused `getMission(id)` (see Decisions).
- `app/mission/[id].tsx`: the `log_count` branch of the evidence section is no longer a placeholder — shows live "`N / target`" progress (via `getLogCountProgress`) and an "Add {kind}" button that opens the log-entry modal; `approval` still shows "Coming in a later step." (Step 7).
- `src/game/stats.ts` (new): `buildUserStats(rows, profile, today)` → `UserStats`, copied field-for-field from docs/04 §3. Pure — its own local `StatsProfile`/`StatsApplicationRow` input types, no import from `repo/` (see Decisions).
- `src/utils/dates.ts`: added `localDay`, `mondayOf` (Monday-start week, docs/02 §5), `isThisWeek`, `daysAgo`; exported the previously-private `parseLocalDateString` for reuse by the Log tab, log-entry modal and Me.
- `__tests__/stats.test.ts` (new): response rate with 0 applications (no `NaN`), response rate counting every non-`applied` status, this-week counting with a fixed Monday-start week (including a last-Sunday and a next-Monday entry that must **not** count), profile fields passed through, and `daysToTarget` with and without a target date.
**Files added/changed:** `src/context/GameContext.tsx` (new), `src/repo/logsRepo.ts` (new), `src/game/missionProgress.ts` (new), `src/game/stats.ts` (new), `__tests__/missionProgress.test.ts` (new), `__tests__/stats.test.ts` (new), `app/(tabs)/log.tsx`, `app/log-entry.tsx`, `app/(tabs)/journey.tsx`, `app/(tabs)/me.tsx`, `app/mission/[id].tsx`, `app/_layout.tsx`, `src/repo/missionsRepo.ts`, `src/utils/dates.ts`, `PROGRESS.md`.
**Packages installed:** none.
**Schema changes:** none.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` ✅ 14/14 passed · `npx expo-doctor` ✅ 20/20 checks passed · `npx expo export --platform ios` ✅ bundles clean.
**How the user verifies on the phone (docs/08 Step 5 acceptance criteria):**
1. Log in, go to **Me tab** → Dev tools → **Unlock all stages** (so Stage 2's "Log 3 coffee chats" becomes available).
2. Go to **Journey** → tap "Log 3 coffee chats" → shows "0 / 3" and an **Add coffee chat** button → tap it, opens the log-entry modal pre-filled to today.
3. Fill in a name + company, **Save** → lands back on Mission detail. Repeat 2 more times (3 total coffee chats).
4. After the 3rd save, Mission detail shows "✅ Completed" — "Log 3 coffee chats" auto-completed itself with no extra tap.
5. Go to **Log tab** → **Coffee chats** segment → all 3 entries show, newest first.
6. **Applications** segment (empty on a fresh account) shows "No applications yet. Tap + to log your first one." Tap **+** → fill in company/role → **Save** → appears in the list with an "Applied" status chip.
7. Tap that application row → change **Status** to "Responded" → **Save** → the list shows the updated "Responded" chip.
8. Tap it again → **Delete** → confirm in the alert → it's gone from the list.
9. `npm test` passes (stats + mission-progress tests included).
**Next step:** Step 6 – XP, levels, streaks, badges, reward overlay
**Notes for the next agent:**
- No XP is awarded anywhere yet, including by `recomputeLogCountMissions`/`completeLinkMission` — Step 6's `processEvent()` is where completing a mission (link or log_count) and saving a log entry both need to start writing `xp_events` rows. `GameContext` is the natural place to call into it, per the task's own note that Step 6 "adds processEvent/XP into this same context."
- `game/stats.ts`'s `buildUserStats` has no caller yet — Step 8 (the recommendation engine) and Step 10 (Stats tab) are its first real callers; `logsRepo`'s `list*` functions already return everything `buildUserStats` needs, just convert each row down to the `Stats*Row` shape it expects.
- `GameContext` doesn't know about log entries at all (see Decisions) — if a later step needs applications/coffee_chats/interviews shared across screens (e.g. the Squad tab's weekly raid), that's a new concern, not something to bolt onto `GameContext` as-is.

### Step 4 – Catalog, Journey map, link missions, Dev tools (2026-11-27)
**Status:** ✅
**What was built:**
- `src/game/catalog.ts`: completed — `Stage` type + `STAGES` (5 stages, name + icon, docs/03 #6) and `getStage()`; `MissionTemplate` gained `isRecommendation` and `xp` (docs/05 §2); `RECOMMENDATION_MISSIONS`, all 7 `REC_*` templates from `docs/04` §4; `ALL_MISSION_TEMPLATES` + `getMissionTemplate()` for lookup by key; `APPROVAL_CHECKLISTS` (docs/05 §6.2); `ALLOWED_LINK_SITES` (docs/05 §6.4); `BADGES` (docs/05 §5); `LEVELS` (docs/05 §3). Still pure data + trivial lookups, no React/Supabase/AI imports, no game rules.
- `src/game/links.ts` (new): `validateLink(templateKey, url)` — https:// check + hostname match against `ALLOWED_LINK_SITES`, with the exact "This doesn't look like a LinkedIn link." wording from `docs/05` §6.4 for LinkedIn and an authored equivalent for résumé links.
- `npx expo install jest-expo jest @types/jest -- --save-dev` (moved to `devDependencies` by hand, see Decisions); `package.json` got a `"test": "jest"` script and a `"jest": {"preset": "jest-expo"}` block; `tsconfig.json` got `"types": ["jest"]` (see Decisions — without it `@types/jest`'s globals weren't found at all).
- `__tests__/links.test.ts` (new): the link cases from `docs/05` §9, plus two résumé-link cases for basic coverage of the per-template site table. 5/5 pass.
- `src/components/MissionNode.tsx` (new) and `src/components/StageIsland.tsx` (new): a mission node (🔒/●/⏳/✅ by status, pulsing via `Animated.loop` while `available`, untappable while `locked`) and a stage island (icon + name header, dimmed when every mission in it is locked, docs/03 #6).
- `app/(tabs)/journey.tsx`: replaced the placeholder — fetches the signed-in user's missions (`missionsRepo.listMyMissions`, refetched on focus) and renders one `StageIsland` per `STAGES` entry, filtered to that stage's `source: 'base'` missions; tapping a node pushes `/mission/{id}`.
- `app/mission/[id].tsx`: replaced the placeholder — title (rule-based for now, see Known issues), stage name/icon, difficulty stars, `+{xp} XP`, description, tip box, and the evidence section: `link` type shows a URL field + Submit (validates with `game/links.ts`, then `missionsRepo.completeLinkMission`) or "✅ Completed" / a locked note; `log_count` and `approval` show "Coming in a later step." No XP is written anywhere.
- `src/repo/missionsRepo.ts`: added `getMission(id)`, `completeLinkMission(mission, url)` (inserts the `evidence` row, marks the mission `completed`, then checks the stage-unlock rule for base missions), the private `unlockNextStageIfComplete(userId, stage)` (docs/04 §2: when every base mission in a stage is `completed`, flip the next stage's locked base missions to `available` and bump `profiles.current_stage`), and `devUnlockAllStages(userId)` for the Me tab's Dev tools button.
- `src/repo/profilesRepo.ts`: added `setCurrentStage(userId, stage)`.
- `src/utils/dates.ts`: added `daysUntil(targetDate)` (local-day diff, can be negative, docs/04 §3 / docs/03 #10) and the `parseLocalDateString` helper it needs to avoid the UTC-midnight parsing bug.
- `app/(tabs)/me.tsx`: replaced the placeholder — avatar initial, display name, target role, target date + "N days to target" (basic profile info only, per this step's scope — level/XP/badges/Settings are Step 6/9); a **Dev tools** card shown only when `config.devTools` is true, with an **Unlock all stages** button (`missionsRepo.devUnlockAllStages`) and a result message.
**Files added/changed:** `src/game/catalog.ts`, `src/game/links.ts` (new), `__tests__/links.test.ts` (new), `src/components/MissionNode.tsx` (new), `src/components/StageIsland.tsx` (new), `app/(tabs)/journey.tsx`, `app/mission/[id].tsx`, `app/(tabs)/me.tsx`, `src/repo/missionsRepo.ts`, `src/repo/profilesRepo.ts`, `src/utils/dates.ts`, `package.json`, `package-lock.json`, `tsconfig.json`, `PROGRESS.md`.
**Packages installed:** `jest-expo`, `jest`, `@types/jest` (dev) — via `npx expo install ... -- --save-dev` (allowed list, `docs/07` §4).
**Schema changes:** none.
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` ✅ 5/5 passed · `npx expo-doctor` ✅ 20/20 checks passed · `npx expo export --platform ios` ✅ bundles clean.
**How the user verifies on the phone (docs/08 Step 4 acceptance criteria):**
1. Sign up/log in through an account that's already completed Onboarding + Squad setup (or make a new one). Land on **Journey**.
2. **Stage 1 (Foundation)** shows 3 missions **available** (burnt-orange ● pulsing): "Upload your résumé", "Get résumé feedback from your squad", "Update your LinkedIn". **Stages 2–5** show their missions 🔒 **locked** (grey), and can't be tapped.
3. Tap **"Update your LinkedIn"** → Mission detail shows its stage, difficulty stars, `+30 XP`, description, tip. Type `https://google.com` → Submit → inline error (doesn't look like a LinkedIn link). Clear it, type `https://www.linkedin.com/in/test` → Submit → shows "✅ Completed". Go back to Journey → that node is now ✅.
4. Tap **"Upload your résumé"** → try a non-Drive/OneDrive/Dropbox link → error; a `https://drive.google.com/...` link → completes.
5. Tap **"Get résumé feedback from your squad"** (an `approval` mission) → shows "Coming in a later step." instead of an input.
6. **Me tab** shows your display name, target role, target date and a days-to-target line. With `EXPO_PUBLIC_DEV_TOOLS=true` in `.env` (already set, per Environment above), a **Dev tools** card appears with **Unlock all stages** — tap it, go back to Journey, and Stages 2–5's base missions are now available (not locked). Set `EXPO_PUBLIC_DEV_TOOLS=false` before the demo (AGENTS.md §7) — the card disappears.
**Next step:** Step 5 – Log tab, entries, log_count missions
**Notes for the next agent:**
- `missionsRepo.completeLinkMission`/`unlockNextStageIfComplete`/`devUnlockAllStages` never write XP — Step 6 is where completing a mission needs to also call into `game/xp.ts`/`processEvent()` and show the Reward overlay. Don't forget to wire that in when Mission detail's "Submit" succeeds.
- `game/catalog.ts`'s `APPROVAL_CHECKLISTS` is written but unused until the Review screen (Step 7); `BADGES`/`LEVELS` are unused until Step 6.
- Mission detail's evidence section only branches on `evidenceType`, not `mission.status`, for `log_count`/`approval` (always shows the placeholder regardless of status) — Step 5 (log_count) and Step 7 (approval) will need to replace that placeholder branch with real status-aware UI (progress counter / "⏳ waiting" / "Ask squad to confirm", per docs/03 #11).
- See Known issues for: recommendation templates' authored descriptions/stages (unverified — nothing creates them until Step 8), Journey's locked-node tap-disabling decision, the deferred `ai_enabled` gate on Mission detail's title/tip, and the growing case for introducing `GameContext` (candidate: Step 6).

### Fix – create squad via RPC (2026-11-27)
**Status:** ✅ (code complete and typechecks; **the user must re-run `supabase/schema.sql`** — see below)
**What was built:**
- `supabase/schema.sql`: added `create_squad(squad_name text)`, a SECURITY DEFINER RPC (same pattern as `join_squad`): raises `ALREADY_IN_SQUAD` if the caller already has a `squad_id`; generates a unique 6-char invite code (same alphabet as before, no `0`/`O`/`1`/`I`), retrying up to 5 times on a rare collision; inserts the squad with `created_by = auth.uid()`; sets the caller's `profiles.squad_id`; inserts the `joined_squad` `activity_feed` row; returns the new squad row. Removed the `squads_insert` RLS policy — it allowed the INSERT but could never fix the real problem (the creator's own follow-up SELECT, blocked by `squads_select` until `squad_id` was set), so it's both insufficient alone and unnecessary now that `create_squad()` runs with elevated rights.
- `src/repo/squadsRepo.ts`: `createSquad(name)` now calls the `create_squad` RPC instead of inserting into `squads` directly; all client-side invite-code generation (`CODE_ALPHABET`, `randomInviteCode`, the 5-attempt retry loop) is gone — the database generates and retries the code now. Translates `ALREADY_IN_SQUAD` into "You're already in a squad." `createSquad` dropped its now-unused `creatorId` parameter (the RPC uses `auth.uid()` server-side); `postJoinedSquadActivity` dropped its `verb` parameter since it's now only ever called for "joined" (create's feed post moved into the RPC itself).
- `app/(setup)/squad-setup.tsx`: updated its one call site, `createSquad(trimmedName)`.
- `docs/02-data-model.md` §6: documents that squads are created and joined only through `create_squad`/`join_squad` — no direct INSERT policy exists.
**Files added/changed:** `supabase/schema.sql`, `src/repo/squadsRepo.ts`, `app/(setup)/squad-setup.tsx`, `docs/02-data-model.md`, `PROGRESS.md`.
**Packages installed:** none.
**Schema changes:** yes — added `create_squad(text)` and removed the `squads_insert` policy. **Re-run the whole `supabase/schema.sql` file** in the Supabase SQL editor (safe to re-run) — or, if you'd rather apply just the change, run:
  ```sql
  create or replace function create_squad(squad_name text)
  returns squads
  language plpgsql
  security definer
  set search_path = public
  as $$
  declare
    new_squad squads;
    code text;
    code_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    attempt int := 0;
    max_attempts int := 5;
    actor_name text;
  begin
    if exists (select 1 from profiles where id = auth.uid() and squad_id is not null) then
      raise exception 'ALREADY_IN_SQUAD';
    end if;

    loop
      attempt := attempt + 1;
      code := '';
      for i in 1..6 loop
        code := code || substr(code_alphabet, 1 + floor(random() * length(code_alphabet))::int, 1);
      end loop;

      begin
        insert into squads (name, invite_code, created_by)
        values (squad_name, code, auth.uid())
        returning * into new_squad;
        exit;
      exception when unique_violation then
        if attempt >= max_attempts then
          raise exception 'COULD_NOT_CREATE_CODE';
        end if;
      end;
    end loop;

    update profiles set squad_id = new_squad.id where id = auth.uid();

    select p.display_name into actor_name from profiles p where p.id = auth.uid();

    insert into activity_feed (squad_id, actor_id, type, message)
    values (
      new_squad.id,
      auth.uid(),
      'joined_squad',
      coalesce(actor_name, 'A new squadmate') || ' started the squad 🎉'
    );

    return new_squad;
  end;
  $$;

  grant execute on function create_squad(text) to authenticated;

  drop policy if exists squads_insert on squads;
  ```
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` — no tests yet (Step 4) · `npx expo-doctor` ✅ 20/20 checks passed.
**How the user verifies — TWO PHONES:**
1. Re-run `supabase/schema.sql` (whole file, or the snippet above) in the Supabase SQL editor first.
2. **Phone A:** Onboarding → Squad setup → **Create a squad** → enter a name → **Create**. A 6-character code should show (no more "Could not create your squad").
3. In Supabase **Table Editor → squads**, the new row's `created_by` should be Phone A's user id; **Table Editor → profiles**, Phone A's `squad_id` should already be set to that squad; **Table Editor → activity_feed**, one `joined_squad` row ("... started the squad 🎉").
4. **Phone B:** Squad setup → **Join a squad** → Phone A's code → **Join** → lands on Journey. Confirms `join_squad()` still works unchanged.
5. On Phone A, try **Create a squad** again from a second account already in a squad (e.g. reuse Phone B after joining) — should show "You're already in a squad." inline, not a crash.
**Next step:** Step 4 – Catalog, Journey map, link missions, Dev tools (unchanged)
**Notes for the next agent:**
- `squads` now has no INSERT policy at all — any future feature that needs to insert a squad row (there shouldn't be one) must go through a SECURITY DEFINER function, the same as `create_squad`/`join_squad`.
- `squadsRepo.createSquad(name)` no longer takes a `creatorId` parameter — it relies on the RPC's own `auth.uid()`. If a caller ever needs to create a squad for someone other than the signed-in user (unlikely — bots are a Should item with no login), this RPC can't be reused as-is.

### Fix – onboarding profile save (2026-11-27)
**Status:** ✅ (code fix complete and typechecks; root cause is most likely a live-database/schema issue, not code — see Known issues and Current status above)
**What was built:**
- `src/utils/devLog.ts` (new): `logSupabaseError(label, error)` — in `__DEV__` only, logs the raw error's `message`, `code`, `details`, `hint` to the console, instead of only the one-sentence friendly message the user sees.
- Wired `logSupabaseError` into every place that currently turns a raw Supabase error into a friendly message: `profilesRepo.getMyProfile`/`createProfile`, `missionsRepo.createBaseMissions`/`listMyMissions`, `squadsRepo.createSquad`/`joinSquad`/`postJoinedSquadActivity`, `AuthContext.signUp`/`signIn`, and the launch gate's profile-lookup catch in `app/_layout.tsx`.
- `profilesRepo.createProfile` changed from `.insert(...)` to `.upsert(...)` — retrying "Start my quest" (after a transient failure, or a double tap) now re-saves the same row instead of failing on a duplicate primary key. Works under the existing RLS: an upsert's conflict path is an UPDATE, and `profiles_update`'s policy (`id = auth.uid()`) already allows it.
- `missionsRepo.createBaseMissions` now does a `select(..., { count: 'exact', head: true })` for the user's existing `user_missions` rows first, and only inserts the 8 base missions if there are none yet — so a retry can't create duplicate mission rows.
- Compared every value Onboarding/`createBaseMissions` send against `supabase/schema.sql`: table/column names, types (`target_date` as `"YYYY-MM-DD"` via `toLocalDateString`, matching Postgres `date`), every CHECK constraint's allowed values (`target_role`, `weekly_hours` 1–40, `evidence_type`, `log_kind`, `difficulty`, `status`, `source`), and the `profiles_insert`/`user_missions_insert` RLS policies. **Found no mismatch** — see Known issues for what this means for root cause.
**Files added/changed:** `src/utils/devLog.ts` (new), `src/repo/profilesRepo.ts`, `src/repo/missionsRepo.ts`, `src/repo/squadsRepo.ts`, `src/context/AuthContext.tsx`, `app/_layout.tsx`, `PROGRESS.md`.
**Packages installed:** none.
**Schema changes:** none — no mismatch was found between the onboarding code and `supabase/schema.sql`; see Known issues for the likely actual cause (the live project needs `schema.sql` (re-)run).
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` — no tests yet (Step 4) · `npx expo-doctor` ✅ 20/20 checks passed.
**How the user verifies:**
1. Confirm (or re-run) `supabase/schema.sql` in the Supabase SQL editor — Table Editor should show `profiles` and `user_missions` with RLS enabled and the policies from section 4 of the file.
2. Repeat the original repro: sign up → Onboarding → fill in display name, a role chip, a future target date, hours/week → **Start my quest**.
3. If it still fails, open the Metro/Expo terminal (or the in-app dev log if you have one) right after tapping — you'll now see a `[profilesRepo.createProfile]` (or similar) line with the real `message`/`code`/`details`/`hint` from Postgres. Share that if it's still unclear.
4. If it succeeds, check Supabase Table Editor: one `profiles` row for the new user, and 8 `user_missions` rows (3 `available` in Stage 1, the rest `locked`).
5. Tap **Start my quest** a second time on the same account (simulating a retry) — it should succeed again without creating duplicate missions or erroring on the profile row.
**Next step:** Step 4 – Catalog, Journey map, link missions, Dev tools (unchanged)
**Notes for the next agent:**
- The root cause of the original bug was not found in the application code or `supabase/schema.sql` — every field, type, CHECK value and RLS policy Onboarding relies on matches the schema exactly. If this bug is reported again after confirming `schema.sql` has been run, read the new dev-log output first; don't re-guess at schema/code mismatches without it.
- `profilesRepo.createProfile` and `missionsRepo.createBaseMissions` are now idempotent for a given user — safe to call again from anywhere, not just Onboarding's retry path.

### Step 3 – Onboarding + squad create/join (2026-11-27)
**Status:** ⚠️ (code complete and typechecks; **the user must re-run `supabase/schema.sql`** — see below)
**What was built:**
- `npx expo install @react-native-community/datetimepicker expo-clipboard`.
- `src/game/catalog.ts`: the `MissionTemplate` type and `BASE_MISSIONS`, all 8 base missions from `docs/04` §2 (key, stage, title, description, evidence type, log kind, target, difficulty, built-in tip) — titles and tips copied verbatim from the doc; descriptions authored (see Known issues).
- `src/utils/dates.ts`: `toLocalDateString(date)`, the phone's local calendar day as `"YYYY-MM-DD"` (AGENTS.md §7) — just enough for Onboarding's target date; Monday-of-week etc. come when Log/Stats need them.
- `src/components/Chip.tsx` and `src/components/Card.tsx`: two more reusable components from `docs/07` §2, needed by Onboarding's role chips and Squad setup's two cards.
- `src/repo/profilesRepo.ts`: added `createProfile(input)` — inserts the profile row (`id = auth.uid()`, per the RLS insert policy).
- `src/repo/missionsRepo.ts` (new): `createBaseMissions(userId)` (inserts all 8 `BASE_MISSIONS` as `user_missions` rows — Stage 1 `available`, Stages 2–5 `locked`) and `listMyMissions(userId)`.
- `src/repo/squadsRepo.ts` (new): `createSquad(name, creatorId)` (generates a unique 6-char invite code — alphabet excludes `0`/`O`/`1`/`I` — inserts the squad, sets the creator's `profiles.squad_id`, posts a `joined_squad` activity-feed item, retries on a rare code collision) and `joinSquad(code, userId)` (calls the `join_squad` RPC, translates its two named errors into "Code not found." / "Squad is full (n/n).", posts the feed item).
- `app/(setup)/onboarding.tsx`: the real form — display name, target role chips, a date picker (`@react-native-community/datetimepicker`, future dates only), an hours/week +/− stepper (1–40, default 8) — validates all four fields, and on **Start my quest** creates the profile, creates the base missions, and goes to Squad setup. The Step 2 temporary **Log out** button is gone.
- `app/(setup)/squad-setup.tsx`: the real screen — a "Create a squad" card and a "Join a squad" card (`src/components/Card.tsx`), each with inline validation and errors. Create shows the invite code with **Copy** (`expo-clipboard`, with a "Copied!" confirmation) and **Continue**; Join shows "Code not found." or "Squad is full (n/n)." inline. Both go to the Journey tab on success.
- `app/_layout.tsx`: the launch gate now refetches the profile when the screen inside `(setup)` changes (see Known issues/Decisions), so it routes correctly through Onboarding → Squad setup → Journey without bouncing back.
- `supabase/schema.sql`: `join_squad()`'s `SQUAD_FULL` exception now carries `max_size` (`'SQUAD_FULL:%'`) — a real schema change, see Decisions and the SQL to re-run below.
**Files added/changed:** `supabase/schema.sql`, `src/game/catalog.ts` (new), `src/utils/dates.ts` (new), `src/components/Chip.tsx` (new), `src/components/Card.tsx` (new), `src/repo/profilesRepo.ts`, `src/repo/missionsRepo.ts` (new), `src/repo/squadsRepo.ts` (new), `app/(setup)/onboarding.tsx`, `app/(setup)/squad-setup.tsx`, `app/_layout.tsx`, `package.json`, `package-lock.json`, `app.json` (datetimepicker config plugin added automatically by `npx expo install`).
**Packages installed:** `@react-native-community/datetimepicker`, `expo-clipboard` — both via `npx expo install` (on the allowed list, `docs/07` §4).
**Schema changes:** yes — `join_squad()`'s `SQUAD_FULL` exception changed from `raise exception 'SQUAD_FULL';` to `raise exception 'SQUAD_FULL:%', target_squad.max_size;` (see Decisions for why). **Re-run the whole `supabase/schema.sql` file** in the Supabase SQL editor (safe to re-run; every table/policy statement is a no-op if unchanged) — or, if you'd rather apply just the one changed statement, run:
  ```sql
  create or replace function join_squad(code text)
  returns squads
  language plpgsql
  security definer
  set search_path = public
  as $$
  declare
    target_squad squads;
    member_count int;
  begin
    select * into target_squad from squads where invite_code = upper(code);
    if target_squad.id is null then
      raise exception 'CODE_NOT_FOUND';
    end if;
    select count(*) into member_count from profiles where squad_id = target_squad.id;
    if member_count >= target_squad.max_size then
      raise exception 'SQUAD_FULL:%', target_squad.max_size;
    end if;
    update profiles set squad_id = target_squad.id where id = auth.uid();
    return target_squad;
  end;
  $$;
  ```
**Checks:** `npx tsc --noEmit` ✅ 0 errors · `npm test` — no tests yet (Step 4) · `npx expo-doctor` ✅ 20/20 checks passed · `npx expo export --platform ios` ✅ bundles clean.
**How the user verifies — TWO PHONES (docs/08 Step 3 acceptance criteria):**
1. In the Supabase SQL editor, re-run `supabase/schema.sql` (whole file, or just the snippet above) — do this before testing, or Squad setup's "full" error will show the old, numberless message.
2. **Phone A:** sign up → Onboarding (name, pick a role chip, pick a future date, leave hours at 8 or adjust) → **Start my quest** → lands on Squad setup → **Create a squad** → enter a name → **Create**. A 6-character code shows. Tap **Copy code** — it should briefly say "Copied!".
3. **Phone B:** sign up (a different email) → Onboarding (fill it in) → **Start my quest** → Squad setup → **Join a squad** → type Phone A's code → **Join**. Phone B lands on the **Journey** tab placeholder.
4. On Phone A, tap **Continue** on the code screen — it also lands on **Journey**.
5. Try joining with a made-up 6-character code — should show "Code not found." inline, no crash.
6. In the Supabase dashboard → **Table Editor → profiles**, both accounts should show the **same `squad_id`**, and **Table Editor → squads** should show one row with that squad's invite code.
**Next step:** Step 4 – Catalog, Journey map, link missions, Dev tools
**Notes for the next agent:**
- `supabase/schema.sql` was changed this step (`join_squad`'s error message) — **confirm with the user that they've re-run it** before relying on "Squad is full (n/n)" showing real numbers.
- `src/game/catalog.ts` only has `BASE_MISSIONS` so far. Step 4's Journey map will need `Stage` data (names/icons, `docs/02` §7's `Stage` type) — add it to this same file rather than a new one.
- `missionsRepo.listMyMissions(userId)` exists but nothing calls it yet — Step 4's Journey screen is its first real caller.
- The launch gate's `setupScreen` refetch key (`app/_layout.tsx`) only watches `(setup)`. If a later step adds another screen that mutates the profile/squad from outside `(setup)` or `(auth)` (unlikely, but e.g. a hypothetical "leave squad" in Settings), that screen should either navigate through a route-group change the gate already watches, or the gate's dependency will need widening again.
- Two still-untouched repo files mentioned in `docs/07` §2 that later steps will need: nothing from Step 3 blocks them, but `missionsRepo.ts` currently only has the two functions this step asked for (`createBaseMissions`, `listMyMissions`) — updating a mission's `status` (e.g. unlocking Stage 2) is Step 4/5's job.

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

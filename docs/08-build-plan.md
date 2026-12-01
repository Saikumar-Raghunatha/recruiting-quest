# 08 – Phased Build Plan: Recruiting Quest

Status: DRAFT for review (Round 1, topic 8 of 8)

---

## 1. How to use this plan

- Build **one step at a time**. Each step ends with **acceptance criteria**: checks *you* do on the iPhone (and the second phone where noted). Don't start the next step until every check passes.
- After each step the coding agent must:
  1. run `npx tsc --noEmit` and `npm test` (once tests exist) with **zero errors**
  2. update `PROGRESS.md`
  3. make a Git commit, e.g. `git commit -m "Step 4: journey map + link missions"`
- **Time:** about 9 hours in total if every step works first time, which is over the 8-hour target. The **cut line** (section 4) tells you what to drop if you fall behind.
- Step 0 is done **by you**, not the agent, because it needs accounts and passwords.

---

## 2. The steps

### Step 0 – Accounts and setup (you, ~25 min)
1. Create an empty **GitHub repo** `recruiting-quest`, then clone it to your Mac.
2. **Supabase:** create a free project and note the **Project URL** and **publishable key** (Settings → API). Turn **off** "Confirm email" (Authentication → Sign In / Providers → Email).
3. **Gemini key:** sign in at Google AI Studio → Get API key → create a key.
4. Install **Expo Go** on both phones from the App Store / Play Store. Open it and note the **SDK version** it supports.
5. Put the three values into `.env` (after Step 1 creates `.env.example`).

✅ Accept: you have the repo URL, Supabase URL + key, Gemini key, and the Expo Go SDK number written down.

### Step 1 – Project scaffold, theme, navigation shell (~30 min)
The agent creates the Expo TypeScript app with Expo Router at **the SDK version Expo Go supports on your iPhone**. It also sets up the folder structure (topic 7), theme, all route files as placeholder screens, the bottom tab bar (5 tabs with icons), `.env.example`, `.gitignore`, AGENTS.md/CLAUDE.md/PROGRESS.md, and the docs folder.

✅ Accept:
- `npx expo start` → scan QR → app opens on the iPhone with **no red error screen**.
- You can tap through all 5 tabs. The burnt orange accent shows on the active tab.
- `npx expo-doctor` reports no version problems.
- `.env` is **not** in the Git commit.

### Step 2 – Database, Supabase client, sign-up/login, launch gate (~45 min)
The agent writes `supabase/schema.sql` (all tables from topic 2, RLS, `join_squad()`, realtime on `confirmation_requests`, `activity_feed`, `applications`, `profiles`, and the comment check). **You** paste it into the Supabase SQL editor and run it. The agent then builds `lib/supabase.ts`, AuthContext, and the Welcome, Sign up and Log in screens, plus the launch gate (logged in? → profile? → squad?).

✅ Accept:
- The SQL runs with no errors, and the tables appear in the Supabase Table Editor.
- Sign up on the iPhone → the new user appears under Supabase → Authentication.
- Close and reopen the app → you're still logged in, and it lands on Onboarding (a placeholder is fine).
- Log out → back to Welcome. A wrong password shows a friendly error.

### Step 3 – Onboarding + squad create/join (~40 min)
Build the Onboarding form (topic 3, #4), saving the profile, creating base missions, and the Squad setup screen (create with invite code + copy; join by code with errors).

✅ Accept (**two phones**):
- Phone A: onboarding → create with a weekly goal and the size toggle off → copy the 6-character invite code. Enable the toggle to verify it reveals the max-size input and rejects invalid sizes.
- Phone B: new account → onboarding → join with that code → lands on Journey.
- A wrong code shows "Code not found". Supabase shows both accounts in the same `squad_members` roster.

### Step 4 – Catalog, Journey map, Mission detail with link evidence (~50 min)
Build `game/catalog.ts` (all templates, checklists, allowed sites, badges, levels), `game/links.ts` + tests, the Journey screen (stage islands, mission nodes, status colors), and the Mission detail screen with **link** evidence and stage unlocking. Also add a **Dev tools** section on the Me tab, shown only when `EXPO_PUBLIC_DEV_TOOLS=true`, with an **Unlock all stages** button. Approval missions can't be completed until Step 7, so this is how later steps get tested. Set it to `false` before the demo.

✅ Accept:
- Stage 1 shows 3 missions available; Stages 2–5 show locked.
- "Update your LinkedIn": `https://google.com` → error; `https://www.linkedin.com/in/test` → mission turns ✅.
- `npm test` passes (link tests).

### Step 5 – Log tab, add/edit entries, log_count missions (~45 min)
Build the Log tab (3 segments, lists, empty states, + button), the Add/edit modal (application, coffee chat, interview, including status changes and delete), `game/stats.ts`, and auto-completion of log_count missions.

✅ Accept:
- Tap Dev tools → Unlock all stages, then add 3 coffee chats → "Log 3 coffee chats" completes on its own.
- Edit an application's status to "responded" → it shows in the list.
- Delete works. Empty states show on a fresh account.

### Step 6 – Gamification: XP, levels, streaks, badges, reward overlay (~50 min)
Build `game/xp.ts`, `streaks.ts`, `badges.ts`, `raid.ts` + their unit tests, `processEvent()` (topic 5, section 8), HeaderBar (level, XP bar, streaks), RewardOverlay with haptics, and the Me tab (badges grid).

✅ Accept:
- Completing a mission → "+30 XP" overlay → the header XP bar moves.
- The first application → 📨 badge appears in the overlay and on the Me tab.
- The daily streak shows 🔥 1 after the first activity today.
- `npm test` passes (XP, level, streak, badge, raid tests).

### Step 7 – Approvals + Realtime + feed (the two-phone moment) (~60 min)
Build `game/reviewer.ts` + tests, `approvalsRepo`, SquadContext with Realtime subscriptions, the ApprovalBanner, the Review modal (checklist + required comment), the approval states on Mission detail, the activity feed on the Squad tab, and review XP.

✅ Accept (**two phones**):
- Phone A: Open **Get résumé feedback** before saving a link. Check **Add your résumé first** and use the button to open **Upload your résumé**. Submit a Drive link, return to feedback, and tap **Request feedback**. Check **Waiting for feedback**.
- Phone B: **the banner appears within ~2 seconds**. Open **Review**, then **Open résumé**. Check that it opens A’s saved upload URL. Approve is disabled until all boxes are ticked and a comment is written.
- Phone A: the banner + reward overlay appear, and the mission shows "Approved by <B> · comment". Both feeds show the item.
- Reject path: a new request → Reject with comment → Phone A shows the comment, and the mission is available again.
- Phone A can't open the review screen for its own request.

### Step 8 – Mission engine + recommendations UI (~40 min)
Build `game/engine.ts` (R1–R5, guard rails) + all 11 test cases from topic 4, the engine trigger points (topic 4, section 5), and the "Recommended for you" section with reason lines.

✅ Accept:
- `npm test` passes T1–T9.
- Add a Dev tools button **Add 15 test applications** (status `applied`). Tap it → "Rework your résumé" + "Get 2 referrals" appear with the reason line.

### Step 9 – AI provider + settings toggle + fallback (~40 min)
Build `ai/types.ts`, `openaiCompatible.ts`, `noAI.ts`, `parse.ts` + tests (T10, T11), `index.ts`, the personalization call after the engine creates missions, the ✨ tag, and the Settings screen (AI toggle, provider status, log out).

✅ Accept:
- With the Gemini key → new recommendations switch to ✨ AI wording within a few seconds.
- AI toggle off → the text instantly switches to the built-in version; back on → AI text returns.
- Remove the key from `.env` and restart → Settings says "No key – using built-in missions", and nothing breaks.
- `npm test` passes.

### Step 10 – Squad tab (raid, members) + Stats tab (~40 min)
Build the squad card with the invite code, the weekly raid progress bar, the members list with this week’s applications and streaks, the pending reviews list, and the Stats tiles and weekly comparison. Subscribe to squad application changes. Apply [the incremental weekly raid migration](../supabase/migrations/20261127_weekly_raid.sql) before testing on an existing Supabase project. It adds the atomic payout function and the weekly claim key from topic 5, section 7.

✅ Accept (**two phones**):
- Log an application on Phone B → Phone A's raid bar goes up without refreshing.
- The Stats numbers match what you logged (check response rate by hand once).
- On Phone A, enable a limit equal to the current roster and edit the goal. Confirm the limit syncs to Phone B, the current goal stays in place, and the upcoming goal shows its Monday date. Phone B has no edit button.
- With at least three members, try a limit below the roster and verify the form rejects it. When the enabled limit is reached, confirm another account sees “Squad is full.” Turn off the limit and retry the same invite successfully.

### Step 11 – Sample history + reset (~40 min)
Build `game/sampleData.ts` (variants A/B, relative dates, XP replay), `recomputeProfile()`, and the Load sample history and Reset buttons in Settings.

✅ Accept (**two phones**):
- Phone A (creator) loads → Stage 4, Lv ~4, 🔥 3, 📅 4, 4 badges, recommendations: Rework résumé, Get referrals, Application push.
- Phone B (joiner) loads → recommendations: Practice behavioral, Case mock, (Application push).
- Reset on Phone A → back to Stage 1, 0 XP, and still in the squad.

### Step 12 – Polish + demo rehearsal (~30 min)
Loading spinners, friendly error toasts, app name and icon color in `app.json`, and a README with run instructions. Then run the full demo script (topic 3, section 5) twice on both phones and fix anything that breaks.

✅ Accept: the full 4-minute two-phone demo runs twice in a row with no crash and no red screen. `EXPO_PUBLIC_DEV_TOOLS=false`, and the Dev tools section is gone.

### Step 12 follow-up – Multiple squads

Apply [the multiple squads migration](../supabase/migrations/20261129_squads_multiple.sql) after the earlier migrations.

✅ Accept (**two phones, a third test account for succession**):
- A creates two squads. B opens a shared invite link and confirms the prefilled join on each. Switch between squads and verify their missions, goals, leaderboards, and rosters differ.
- Assign the same available catalog mission in both squads. B completes it in A. Check a credit and XP in A, and separate unfinished progress in B. **My week** follows the selected squad. An assignment made later does not earn retroactive credit.
- A cannot leave with B still enrolled until A transfers ownership. Confirm B can then update the squad and remove a member. A can leave while keeping other memberships.
- Archive a squad as its sole owner. It disappears from the switcher, opens read-only from **Archived squads**, and rejects invite joins. Delete a creator test account in Supabase and verify the longest-standing current human member becomes owner.

### Step 12 follow-up – Appearance

✅ Accept on the demo phones:
- In **Me → Settings → Appearance**, choose **Light** and **Dark**. Check that Settings, tab and stack navigation, inputs, and dialogs use the selected palette.
- Close and reopen the app. Check that the explicit selection remains in effect.
- Choose **System** and switch the phone’s appearance. Check that Recruiting Quest updates while open or when returning from the device settings.

### Step 12 follow-up – Settings

✅ Accept on the demo phones:
- In **Me → Settings**, edit the name and target role, reopen Settings, and check the saved values and read-only email. On a test account, change its password and sign in again.
- As a squad owner, schedule a weekly goal. Verify this week’s goal stays in effect, the scheduled value shows the next Monday, and another member sees it. Check invite codes for active and inactive memberships, then confirm a leave on a test membership.
- Choose Light and Dark and check Journey, Squad, Settings, and the status bar. Reopen the app and check the saved appearance. Choose System and switch the phone’s appearance.
- Confirm reset and verify it keeps the account and squad membership. Check Coming soon states for notifications, squad privacy, export, deletion, and feedback. With Dev tools off, verify sample history and provider diagnostics are absent.

### Step 12 follow-up – Streak rules

Apply [the streak rules migration](../supabase/migrations/20261129_streak_rules.sql) before checking the new rule against a hosted project.

✅ Accept on the demo phones:
- Open a fresh account. The flame shows **Start your streak today**. Tap it for the rules, then tap **Log an application** and save a log. Check that the flame shows 1 and a second qualifying action on the same local date leaves it at 1.
- Use a test account with activity two local days ago and no activity yesterday or today. Open the flame’s info and use the one-day freeze. The former count returns. Add a new log today and verify the count increases by one. Confirm a second freeze in that run is unavailable.
- Check a test account with a longer inactive gap. The header shows the start prompt, and the next qualifying action starts at 1. Check that approving another user’s request by itself leaves your own streak unchanged.

### Step 12 follow-up – Accessibility and contrast

✅ Accept on the demo phones:
- In Light and Dark, open a review with an empty checklist and comment. Verify that **Approve** and **Reject** stay readable while disabled and explain their requirements. Complete the prerequisites and verify the corresponding buttons enable.
- Use the hardware keyboard to move focus through Settings, Log, and Review. Verify that custom controls show a visible focus outline and the active target is clear. Check the 44-point targets on chips, toolbar icons, checklist rows, and toggles.
- With VoiceOver or TalkBack, verify that inputs announce their visible names, icon controls announce their actions, and tabs, switches, and checkboxes announce their selected or checked state.

---

## 3. Time summary

| Steps | What | Time |
|---|---|---|
| 0 | Accounts (you) | 0:25 |
| 1–3 | Shell, auth, squads | 1:55 |
| 4–6 | Journey, logs, gamification | 2:25 |
| 7 | Approvals + Realtime | 1:00 |
| 8–9 | Engine + AI | 1:20 |
| 10–11 | Squad/Stats + sample data | 1:20 |
| 12 | Polish + rehearsal | 0:30 |
| **Total** | | **≈ 8:55** |

---

## 4. Cut line (if you're behind)

Check the clock after Step 7. If more than 5h30m have passed:
1. **Step 10:** build Stats tiles only (skip "this week vs last week") and the members list without streaks. Saves ~15 min.
2. **Step 9:** skip the provider status line in Settings; just the toggle. Saves ~10 min.
3. **Step 11:** build **Variant A only**, and Phone B shows its own live data. Saves ~15 min.
4. **Never cut:** Steps 2, 3, 7 and 12. The two-phone approval and a rehearsed demo are what get graded.

Should items (photo evidence, challenge, XP chart, bots) start only after Step 12 passes.

### Step 12 follow-up – Coffee chat logging

✅ Accept:
- In Log → Coffee chats, tap **+**, then **Save** with blank name and company. Both fields show errors. The chat date picker blocks tomorrow. A follow-up date may be in the future.
- Use the keyboard’s **Next** key from name through company and role to notes. Every focused input stays above the keyboard. Tap a blank area to dismiss it. Check both device themes.
- Fill or toggle every optional field. Close and reopen **Add coffee chat** to verify the draft. Save and check the XP and mission count on the confirmation, then open **Add coffee chat** again to confirm it starts blank.
- Try the same person and company with different case or spaces, on the same date and a different date. Check the duplicate confirmation with the original chat date. A different company is a separate match. Open the original from the list, edit its details, reopen it, then delete it.
- With Dev tools enabled on a demo account, tap **Unlock all stages** and add three distinct qualifying chats. Check that **Log 3 coffee chats** completes on its own.

### Step 12 follow-up – Coffee chat reminders

Run on a real iPhone and Android phone. Expo Go supports local alerts. Also test a development build if it will be used for the demo, especially cold-start taps and the app-specific notification settings. Android best-effort delivery can be delayed by system settings.

✅ Accept:
- Open a coffee chat and choose a shortcut. On first use, read the explanation and allow alerts. Verify tomorrow uses 9 AM and the longer shortcuts use the Settings default. Open the custom picker and verify the themed sheet, local date, presets, and custom time.
- Save a new chat with a short note and a reminder a few minutes ahead. Fully close and reopen the app before it fires. Check the pill and the date-sorted Log section. Background or close the app and verify one notification titled “Time to follow up with [Name]” with the saved note as the body. Tap it and check that Journey opens at the nudge. Use **Draft a note** to check the correct entry and copyable starter. Repeat with the app open.
- On a device with denied permissions, open **Follow-ups due**, verify the entry still appears, then tap **Open settings**. After granting access and returning to the app, verify a future reminder can deliver.
- Edit an entry’s name or note and save before the reminder fires. Verify the notification uses the updated details. Snooze a second reminder by 1 or 3 days and verify only the new reminder remains. Mark another done or delete its entry and verify its original alert does not fire.
- Turn off coffee chat alerts in Settings and verify reminders still appear in Log. Turn alerts back on and verify future reminders resume without duplicates. Leave an expired, unfinished reminder in Log and verify the overdue highlight.

### Step 12 follow-up – Journey follow-up nudges

✅ Accept:
- On a real iPhone and Android phone, tap a due reminder notification from the background and after closing the app. Journey opens at the top, with the oldest due chat and a matching greeting line. Leave Journey open for another reminder to come due and check that the card updates.
- With three due chats, check that only the oldest card appears and **+2 more** opens **Follow-ups due** in Log. Check the warm card in both themes and the overdue highlight in Log.
- Tap **Draft a note** and verify the starter includes the saved note. Snooze the reminder and confirm the new local time is tomorrow. Use **Done** on another reminder and verify Thank-you sent and no nudge. Delete a chat and verify it disappears.
- Dismiss a nudge and reopen the app to verify it stays hidden on Journey while its entry remains in Log. Turn off follow-up reminders in Settings and verify Journey shows neither a nudge nor its greeting line.

### Step 12 follow-up – Application logging

Apply [the application details migration](../supabase/migrations/20261130_application_details.sql) before checking an existing project.

✅ Accept on iPhone and Android

- Open **Log → Applications → Add application**. Tap **Save** with blank company and role and verify both inline errors. Use **Next** through company, role, link, contact and tailoring note. Tap a blank area to dismiss the keyboard. Check both device themes and verify tomorrow is unavailable for **Applied on**.
- Enter a job link without a scheme and save all optional fields. Confirm **Application N logged** and XP, tap **Done**, and reopen the row. Check the saved values and test **Open job link** in Log. Enter `http://example.com` and verify the inline HTTPS error. Tap a source twice to clear it.
- Add the same company and role with different capitalization, spacing, or applied date. Cancel the first duplicate warning, then confirm it on a second attempt. Change a saved entry to Responded (+10 XP), Interviewing (+40 XP), Offer (+100 XP), then Rejected (+0 XP). Re-save, toggle back, and delete and re-add the same application, then verify earned milestone XP is never paid again.
- Choose each reminder shortcut and confirm the local date and default time. Use the custom sheet to verify Morning, Afternoon, Evening and a custom time. Set a reminder a few minutes ahead, background the app and check that one alert says **Time to follow up on [Role] at [Company]**. Edit the role and snooze another alert and verify only the updated notification arrives. Mark one reminder done and delete another application, and verify neither original alert arrives.
- On an account with the old reminder setting off, confirm the renamed **Follow-up reminders** switch stays off and both kinds of phone alerts are suppressed. Turn it on and verify both schedule without duplicates. On a squadmate’s phone, verify that a newly logged application still counts toward squad progress.

### Step 12 follow-up – Launch 10 Applications

✅ Accept on iPhone and Android

- Open the Stage 3 application mission in both themes. Check **Launch 10 Applications**, Stage 3 · Apply, two stars, +120 XP, and the motivation line. The **Mission tip** starts collapsed. Expand it and verify the general résumé guidance with AI on and off.
- With an unlocked mission and no logs, check two empty bars and **10 more applications and 3 tailoring notes to go**. Tap **Add application**, save one entry without a note, and return. Check **1 of 10 applications logged**, **0 of 3 résumé tailoring notes**, and **9 more applications and 3 tailoring notes to go**.
- Reach 10 applications with fewer than 3 nonblank notes. The application bar fills and shows a check. The mission stays available and **Add application** stays primary. Add a third nonblank note and verify **Mission complete** and a single +120 XP award.
- Delete a tailored application, then reopen the mission. Both live counts drop, and **Mission complete** stays visible. Re-add the entry and reopen again. Check that the XP does not increase by another 120. If the application total exceeds 10, check that the true count is visible and the bar stays full.

### Step 12 follow-up – Stage unlock rules

✅ Accept on a demo phone

- With Foundation unfinished, save two coffee chats and an application. Stage 2 remains locked and the log-gated cards show their prerequisites. Complete the three Foundation missions and confirm Network, Apply, and Interview open in order with the saved logs counted.
- On a fresh Stage 2 account, check **Log 2 coffee chats to unlock (0 of 2)**. Save one chat and check **1 of 2**. Save a second and check that Apply opens immediately, Journey celebrates once, and **Log 3 coffee chats** still has one chat to go.
- With Apply open and no applications, check **Log 1 application to unlock (0 of 1)**. Save an application and verify Interview opens while **Launch 10 Applications** still has its own targets. In a separate run, save the application first and check it counts as soon as Apply opens.
- Delete the logs that earned the unlocks. Reopen Journey and verify Apply and Interview stay open without another celebration. Finish both logging missions and verify their existing rewards. On an account with an eligible saved history, open Journey and confirm the appropriate stages are already open.

### Step 12 follow-up – Review duplicate entries

Apply [the log duplicates migration](../supabase/migrations/20261201_log_duplicates.sql) after the application and coffee-chat details migrations.

✅ Accept on a demo phone

- Try the same trimmed, case-insensitive person and company on the same date and a different date. Verify **Cancel** leaves the log unchanged and **Add anyway** saves a visible repeat with no extra per-entry XP or mission progress. Repeat for an application using the same company and role.
- Tap **Save** twice rapidly, including during a duplicate warning. Verify one save and one reward at most.
- Open **Review duplicate entries** in Log. Cancel a delete and a merge, then merge a group with notes and a pending reminder. Verify the most complete entry remains with missing details filled, and verify the reminder follows it. Delete another duplicate after confirming and check the remaining record and its progress.


### Step 12 follow-up – Membership progress isolation

Apply [the membership progress migration](../supabase/migrations/20261201_membership_progress.sql) after the log duplicates migration.

✅ Accept on two demo phones

- On Phone B, join two squads. In Squad A, complete Foundation and log two distinct coffee chats followed by an application. Check Apply opens after the chats and Interview opens after the application. Switch to Squad B. Check its Journey, mission labels and counts, stage locks, XP, streak, Me badges, Stats, and follow-up nudge. Switch back and check A’s progress is still there.
- In A, save an application and a coffee chat with the default tag. Check they appear in A only. Then explicitly tick both squads for new entries. Check both memberships count each entry once. Change the application to Interviewing, toggle away, and change back. Check one +40 XP award in each membership. Reach the daily cap in one squad and verify another tagged log can still earn XP in the other.
- On Phone A, use a squadmate account that only shares one squad with Phone B. Check that only the logs explicitly tagged to the shared squad feed its roster and goal meter. On an upgraded test account, verify legacy logs still count privately and do not add to the shared meter.
- Leave one squad from Phone B, switch to the remaining squad, and confirm its progress is unchanged. Rejoin using the invite and check the previous membership’s progress returns. Remove a multi-tagged log from one squad and check the other still has it.

### Step 12 follow-up – Interview stage

Accept on two demo phones after running the Interview migration.

1. Open Stage 4 on Phone A. Check **Mock Interview Quest** is first and the real mission shows **Finish your mock interview first.** Verify the mock tip reads **Send your squadmate the role and a link so they can ask questions that actually fit it.**
2. Send a brief to Phone B and submit mock feedback there. Check that Phone A can now open **Log my interview** and has no real-interview confirmation action. Verify the real tip reads **Write down the questions while they're fresh.**
3. Save a round with only company, role, round type and date. Check the log XP and one-time real mission XP, then check Offer opens. Edit the round, fill all optional fields, and add a second round linked to the same application. Reopen each round and check that its details persisted and the mission reward did not repeat.
4. On Phone B, check the feed shows who got an interview, the company and the role. Check there is no real-interview review request or way to open the interview notes or link from the feed.
5. Turn **Follow-up reminders** off and verify the form shows the prompt and sends no alerts. Turn it back on. Test each prep choice with a future interview and confirm the checklist and alert times. Verify an interview scheduled a few minutes ahead sends **Log how it went** after the saved time. Tap the nudge while backgrounded and from a cold launch, and check it opens that round, including when a different squad is selected. Edit and delete scheduled rounds and check old alerts do not fire.

### Step 12 follow-up – Mock Interview Quest brief

Accept on two demo phones after running the mock interview migration.

1. On Phone A, open Mock Interview Quest alone in a squad. Tap **Copy invite link** and open the copied link on Phone B. Verify it opens Join a squad with the correct code.
2. With Phone B in A’s active squad, expand the new tip and check that **Interview brief** replaces the evidence box. Try sending without a squadmate, company or role, then try an HTTP link. Verify the form explains what to fix. Send a valid brief to B.
3. On B, open the request from the banner or Squad. Verify the company, role, type, topics and note match the brief. Tap **Open job description**. Check that nine questions appear, including three using the supplied company or role. Tick questions, close the review, and reopen it to verify the picks persist.
4. On B, enter the strongest answer, an improvement and a score. Submit with the comment blank. On A, verify one 60 XP award, the real interview unlock, and the feedback on the completed mock mission. Reopen the review on B and confirm the saved feedback is absent. Check the squad feed shows only the brief and feedback events.

### Step 12 follow-up – Pending request nudges

Apply `20261201_request_nudges.sql` after the mock interview brief migration.

1. On Phone A, send a review request. Open **Squad → Requests you sent** and tap **Nudge**. Verify the relative send time and 24-hour countdown. Reopen the app and check that the cooldown persists.
2. On Phone B, turn **Follow-up reminders** off and verify the private banner and **Nudges for you** card still arrive. Tap the card and verify it opens the exact request. Check that the squad feed has no nudge entry and that XP remains the same.
3. Switch squads and check that each Squad tab shows only its own sent cards and notices. Close a request, then check that A’s Nudge action and B’s in-app notice disappear. The local SQL test advances time to check exactly three sends in total.
4. With a credentialed development build, turn **Follow-up reminders** on and grant phone notification permission. Background B and verify a push opens the exact request. Turn the switch off and repeat on a different pending request to verify the in-app notice still arrives and no push is delivered.

#### Optional native push setup

Configure an Expo project and its iOS or Android push credentials for a development build. For an iOS build with paid-team credentials, enable the `expo-notifications` remote notification capability for that build. The checked-in setting remains disabled for Personal Team signing. The app reads the build’s EAS project ID. In Supabase SQL Editor, enable `pg_net` and protect the queue and response tables.

```sql
create extension if not exists pg_net with schema extensions;
revoke all on table net.http_request_queue, net._http_response from public, anon, authenticated;
revoke select on table vault.decrypted_secrets from public, anon, authenticated;
```

Enable enhanced push security on the Expo project and add its access token to Supabase Vault with the name `request_nudge_expo_access_token`. The server skips push while that secret or the protected queue is unavailable. The device registers only when Follow-up reminders and OS permission allow notifications. [Expo push setup](https://docs.expo.dev/push-notifications/push-notifications-setup/) · [Expo push security](https://docs.expo.dev/push-notifications/sending-notifications/#additional-security) · [Supabase pg_net](https://supabase.com/docs/guides/database/extensions/pg_net)


### Step 12 follow-up – Personal streak chip

- In Journey, verify one daily streak chip with no weekly chip. Start with a fresh account, then log one and two consecutive active days and check the labels.
- On a small phone in both themes, tap the info icon. Check **Current streak**, **Best streak**, **Best week**, the activity rule, and **Close** at a large text size. Multiple actions on one local date count once toward the best Monday–Sunday week. A freeze carries a daily run without adding an active day.

### Step 12 follow-up – Sponsorship Board

Apply `20261201_sponsorship_board.sql` in Supabase SQL Editor. On the demo phones:

1. In Squad, open **Sponsorship Board**. Add a yes report with two visa types. Check that company, status and evidence type are required, **Other** requires a note, HTTP links are rejected, and the date defaults to today. Verify the first valid report awards 15 XP.
2. In the same squad on another phone, verify the report shows **a squadmate**. Add a no report with an older date for the same company, then verify **Mixed reports**, the latest status and date, and both reports. Try company, status, and visa filters. Add a report older than 12 months for another company and check **Stale**.
3. Confirm the first report on the second phone and check the 5 XP award, incremented count, and disabled repeat action. Verify the original reporter cannot confirm. Use four qualifying board actions in one day and check that all save, with XP on the first three only.
4. Type the company in the application and coffee chat forms and follow the badge to the matching card. Try an unreported company and follow **Add what you know** to the prefilled form. Verify back navigation preserves the log draft.
5. Check the disclaimer on the board and every card. Copy the **Ask the recruiter** question. Switch to another squad and verify its board and log badge do not show the first squad’s reports.

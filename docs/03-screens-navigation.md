# 03 – Screens and Navigation: Recruiting Quest

Status: DRAFT for review (Round 1, topic 3 of 8)

---

## 1. Terms used in this document

- **Screen:** one full page of the app.
- **Tab bar:** the row of icons at the bottom of the phone. Tapping one switches to that main area, like Instagram's bottom bar.
- **Stack navigation:** a screen slides in on top of the current one, with a back arrow (‹) to return.
- **Modal:** a screen that slides up from the bottom for a short task (like "Add application") and is closed with ✕ or Save.
- **Overlay / toast:** a small pop-up drawn on top of whatever screen you're on, such as a "+50 XP" celebration or an approval banner. It isn't a separate screen.
- **Route:** the internal address of a screen. With Expo Router, each route is a file in the `app/` folder.
- **Empty state:** what a screen shows when there's no data yet, for example "No applications yet. Tap + to log your first one."

---

## 2. Screen map (16 screens + 4 overlays)

| # | Screen | Type | Group |
|---|---|---|---|
| 1 | Welcome | screen | Auth |
| 2 | Sign up | screen | Auth |
| 3 | Log in | screen | Auth |
| 4 | Onboarding | screen | Setup |
| 5 | Squad setup (create / join) | screen | Setup |
| 6 | Journey | **tab** | Main |
| 7 | Log | **tab** | Main |
| 8 | Squad | **tab** | Main |
| 9 | Stats | **tab** | Main |
| 10 | Me | **tab** | Main |
| 11 | Mission detail | stack | Main |
| 12 | Add / edit log entry (application, coffee chat, interview) | modal | Main |
| 13 | Review approval request | modal | Main |
| 14 | Settings | stack (from Me) | Main |
| 15 | Archived squads | stack (from the squad switcher) | Main |
| 16 | Encouragements (received cheers and nudges) | stack (from the banner or Squad) | Main |
| O1 | Reward overlay (XP, level-up, badge) | overlay | Global |
| O2 | Approval banner ("Sai asks you to confirm…") | overlay | Global |
| O3 | Encouragement banner ("Sai cheered you 👏") | overlay | Global |
| O4 | Lead referral banner ("Sai referred you to Dell 🎯") | overlay | Global |

---

## 3. Navigation diagram

```mermaid
flowchart TD
  Start([App opens]) --> Q1{Logged in?}
  Q1 -- No --> Welcome --> SignUp & LogIn
  SignUp --> Onboarding
  LogIn --> Q2
  Q1 -- Yes --> Q2{Profile filled in?}
  Q2 -- No --> Onboarding
  Q2 -- Yes --> Q3{In a squad?}
  Onboarding --> Q3
  Q3 -- No --> SquadSetup[Squad setup]
  Q3 -- Yes --> Tabs
  SquadSetup --> Tabs

  subgraph Tabs["Bottom tab bar"]
    Journey
    Log
    Squad
    Stats
    Me
  end

  Journey --> MissionDetail[Mission detail]
  MissionDetail --> AddLog[Add log entry modal]
  Log --> AddLog
  Squad --> Review[Review approval modal]
  Banner([Approval banner — any screen]) --> Review
  Me --> Settings
```

**Launch rule (the "gate"):** every time the app opens, it checks three questions in order: logged in? → profile filled in? → in a squad? It sends the user to the first step that isn't done. That way a half-finished sign-up never gets stuck.

---

## 4. Screens in detail

### Auth group (not logged in)

**1. Welcome**
- Contents: app logo and name, tagline ("Recruiting, but it's a quest"), and two buttons: **Create account** and **Log in**.
- Goes to: Sign up, Log in.

**2. Sign up**
- Contents: email, password (min 6 characters), **Create account** button, and a link: "Have an account? Log in".
- Errors shown inline: email already used, password too short, no internet.
- On success, goes to Onboarding.

**3. Log in**
- Contents: email, password, **Log in** button.
- On success, the launch gate decides where to go.

### Setup group

**4. Onboarding** (one scrollable screen, so the demo stays fast)
- Fields:
  - Display name
  - Target role (chips: Data Analyst · Data Scientist · Product Analyst · Other)
  - Target date (date picker)
  - Hours per week (stepper, 1–40, default 8)
- Button: **Start my quest**. This saves the profile and creates the starting missions (Stage 1 available, Stages 2–5 locked).
- Goes to: Squad setup.

**5. Squad setup**
- Two cards:
  - **Create a squad:** enter a squad name and a positive whole-number weekly application goal. **Limit squad size** is off by default. Turning it on reveals a max-size input that accepts whole numbers of at least 2. Tap **Create**. The screen then shows the big invite code (e.g. `K7QX2M`) with a **Copy** button and a "Continue" button.
  - **Join a squad:** a 6-character code box, then **Join**. Errors: "Code not found", "Squad is full" when an enabled limit has been reached.
- Goes to: Journey tab.

### Main tabs

**6. Journey** (home tab)
- **Header** (also shown on every tab): active squad switcher with create/join and archived squads, avatar, level badge (e.g. "Lv 3"), XP progress bar ("240 / 400 XP"), and one 🔥 personal daily streak chip.
- The streak chip and adjacent info icon open a sheet with the current and best daily streaks, the most active days in a Monday–Sunday week, and how an activity counts. The sheet offers a one-day freeze when it is available. With no active daily streak, the header shows **Start your streak today** and **Log an application**.
- With 0 XP, the header shows the starting rank and Journey offers a shortcut to log an application and earn the First Application badge. The progress bar and streak counters appear after XP is earned.
- With coffee chat follow-up reminders enabled, Journey shows one warm nudge for the oldest due or overdue reminder above the stages. The greeting includes the due count. The card offers a draft based on the saved note, a snooze to tomorrow at the original local time, and Done. Dismissing hides that occurrence from Journey while keeping it in Log. The more link opens **Follow-ups due** in Log.
- **"Recommended for you"** section, shown only when the engine has suggestions:
  - Cards with the mission title, a ✨ tag if the wording came from AI, and the reason line (e.g. "Your response rate is 6%, below 10%").
- **Journey path:** 5 stage "islands" stacked vertically (Foundation → Network → Apply → Interview → Offer).
  - Each stage shows its missions as nodes: 🔒 locked (grey), ● available (burnt orange, pulsing), ⏳ waiting for approval (amber), ✅ completed (filled).
  - Stages unlock in order. Completing Foundation unlocks Network. Two saved coffee chats unlock Apply, and one saved application unlocks Interview once Apply opens. Completing Interview unlocks Offer. Within Interview, **Mock Interview Quest** comes first. The real interview uses the locked card and shows **Finish your mock interview first.** Locked log-gated stages show the saved count toward their target. A new log unlock is celebrated once on Journey.
- Tap a mission to open Mission detail.

**7. Log** (quick-add tab)
- Segmented control at the top: **Applications | Coffee chats | Interviews**.
- A list of entries, newest first. Each application row shows company, role, date and a status chip.
- **Follow-ups due** appears above the entries when this account has reminders on the device. It sorts by reminder time, highlights overdue chats and opens each chat with a draft follow-up note. It also works when phone alerts are disabled or blocked.
- Tapping an application opens the edit modal. That's where you change its status (applied → responded → interviewing → offer/rejected). **This matters:** response rate and the recommendation rules depend on statuses being updated.
- The floating **+** button opens the Add log entry modal for the current segment. An empty Applications list uses a labeled **Log an application** button.

**8. Squad**
- **Encouragements entry point:** a row near the top ("🎉 Encouragements") always visible, showing the unread count when there is one. Tap to open screen 16.
- **Squad card:** name, invite code (tap to copy), member count and any enabled size limit. The current owner can edit the goal or turn the size limit on or off. A new limit applies immediately and must fit the roster.
- **Weekly raid:** the current week’s goal, progress, and days left. A scheduled change shows its new goal and effective date.
- At zero applications for the current week, the raid card shows how to make the first contribution. The progress bar and countdown appear after the first qualifying application.
- **Squad missions:** the current owner can assign or remove missions from the existing catalog. Members open the personal mission from this list and see their credit and the squad’s completion count.
- **Leads:** a board of job leads the squad shares. **+ Share a lead** opens a small form: company (required), role (required), job link (optional, https only), note (optional, ≤200 characters), and a toggle **I can refer for this role**. Leads older than 30 days are hidden by default. Each lead card shows company, role, poster, a "Can refer 🎯" badge when offered, age, the job link (tap to open), and an **I'm interested** toggle with the interested count (hidden on your own lead). On your own lead that offers a referral, you also see the list of interested members with a **Referral sent** button per person — marking one is a one-way action (it can't be undone from here) and counts toward that person's "Get 2 referrals" mission. You can delete your own lead (soft delete — referrals already given are kept). Sharing a lead and marking a referral both post to the activity feed below ("Sai shared a lead: Dell — Data Analyst Intern" / "Sai referred Priya to Dell"); "I'm interested" never does. No XP for posting or for "I'm interested"; marking a referral pays the poster, capped per day (topic 5, section 2).
- **Sponsorship Board** opens the active squad’s reports. Search by company or filter by status and visa type. Company cards show the newest evidence, confirmation count, and a **Stale** tag after 12 months. Opposite yes/no reports appear together as **Mixed reports**. The report form supports named or anonymous sharing, and each company has an **Ask the recruiter** copy action.
- **Leaderboard:** members ranked by weekly applications in the shared Austin week, with level and daily streak. Each **other human member's** row (not yourself, not a bot) gets two buttons:
  - **👏 Cheer** — allowed any time, up to 3 per day from you to that person. Opens preset message chips ("Great work!", "Keep going!", "Proud of you!") plus "Just cheer" for no message; tapping one sends it immediately.
  - **👋 Nudge** — only enabled when that person has had no XP-earning activity for 2+ days. Sends immediately, no message. A blocked button explains why ("Active today", "Already nudged today").
  - A cheer also posts to the activity feed below ("Sai cheered Priya 👏"). A nudge never does — it's private, so it never reads as public shaming. Neither awards XP.
- **Membership:** share an invite link, leave the active squad, or manage members as owner. An owner transfers ownership before leaving with teammates remaining. A sole owner archives the squad and can view it from **Archived squads**.
- **Pending approvals for you** (only if there are any): rows like "Sai · Résumé feedback · Review". Tap to open Review approval.
- **Requests you sent** lists the active squad’s pending requests. Each has a **Nudge** action and shows when it was last nudged. After a send, the cooldown has a remaining time. The action reaches its limit after three sends and the card disappears when the request closes.
- **Nudges for you** keeps the latest unread nudge for each pending request. The reviewer also gets a private banner. Either opens the review directly. The Follow-up reminders switch controls optional native push on that device. Native push uses a generic lock-screen preview. The named message stays in the in-app nudge, which is available with the switch off.
- **Activity feed:** live list, newest first, e.g. "Priya approved Sai's résumé feedback ✅ · 2m ago". New items slide in automatically through Realtime.

**9. Stats** (dashboard)
- Stat tiles (2×3 grid): Applications sent · Response rate % · Interviews · Coffee chats · Missions completed · Total XP.
- **Referrals received:** an extra tile, shown only once at least one squad referral has been received (Shared job leads).
- A fresh account sees a shortcut to log an application. Once activity exists, a response rate and weekly comparison appear when there is at least one application. Other totals can appear earlier.
- **My week:** personal applications, coffee chats, interviews, and mission completions for the phone’s current local week. A completion displays once with its credited squads. The applications comparison still shows this week vs last week.
- Should item: a simple XP-over-time line chart (last 4 weeks).
- These are also the "metrics we can show" for the course deliverable.

**10. Me** (profile)
- Avatar, name, target role, target date, and a countdown ("47 days to target").
- Level and XP and best streaks.
- **Badges grid:** earned badges in color, unearned in grey with "?" names hidden.
- **Settings** button (gear icon).

### Main stack / modal screens

**11. Mission detail** (stack, opened from Journey)
- Title (AI version if available and AI is on), stage, difficulty stars, XP reward (e.g. "+100 XP").
- Description, plus an AI tip box (✨) or a built-in tip when AI is off.
- If recommended, it shows the reason line.
- **Evidence section, which changes by type:**
  - **link:** a URL text box and a **Submit** button. The link must start with `https://` **and match the mission's allowed sites** (topic 5, section 6.4). A LinkedIn mission only accepts linkedin.com, and a résumé only accepts Google Drive/Docs, OneDrive or Dropbox.
  - **log_count:** The coffee-chat and application missions explain which stage their logs unlock. The mission also has a progress counter ("7 / 10 applications") and an **Add application** button that opens modal 12. It completes automatically when the target is reached.
  - **Launch 10 Applications** shows separate progress bars for 10 applications and 3 résumé tailoring notes. The card states the remaining work and checks off each goal as it is met. **Add application** stays primary while the mission is available. **Open Log to add notes** appears once the application target is met and notes are still needed. Once earned, **Mission complete** stays visible even if deleting an entry lowers the live counts.
  - **approval:** **Get résumé feedback from your squad** previews the saved URL from **Upload your résumé** and attaches it when the user taps **Request feedback**. Until the résumé is uploaded, a shortcut opens that mission. Other approval missions use the existing attachment field and **Ask squad to confirm**. The app assigns the reviewer, so after tapping it shows "⏳ Waiting for Priya to review". If rejected, it shows the reviewer's name and comment and lets you try again. If approved, it shows "Approved by Priya · comment". While there is no eligible reviewer, **Share squad invite** opens the phone's share sheet with the running app link and the six-character code. The teammate enters that code in **Join a squad**.
- When a mission completes, the Reward overlay appears.

- **Mock Interview Quest:** the **Interview brief** form asks for a squadmate, company, role, and interview type. The HTTPS job description link, three topics, and short note are optional. **Send brief to squadmate** routes it to the selected person. If you are alone in the squad, use **Copy invite link**.

**12. Add / edit log entry** (modal)
- **Application** requires a company and role. **Applied on** defaults to the local date and allows earlier dates. Choose a status with the chips. Source, contact, deadline, job link, and résumé tailoring note are optional. The note asks, “What did you change for this role?” Notes on 3 distinct applications satisfy the tailoring requirement for the Stage 3 mission.
- Paste a public HTTPS posting into **Job link** and tap **Fill from link** to fill blank company and role fields. Links entered without a scheme get `https://`. Open the saved link from the application form or Log.
- A matching company and role triggers duplicate confirmation across all dates. Selecting **Rejected** shows a short reflection prompt. Changing a saved entry to Interviewing or Offer displays a celebration. Application confirmations show the count for a new entry and the XP earned. Tap **Done** to return.
- **Application follow-up reminders** offer 3-day, 1-week, and 2-week shortcuts using the Settings default time, plus a local date and time sheet. Mark done, snooze, edit, or remove reminders from the saved application. The shared **Follow-up reminders** switch controls both application and coffee chat alerts. Application reminder status is shown in Log.
- **Coffee chat:** person name and company are required with inline errors. The chat date defaults to today and accepts past dates. Role or title, how you met (Alumni, Referral, Event, Cold outreach), notes, the follow-up reminder, and Thank-you sent are optional. The optional note is labeled **Something that stuck with you**, with the placeholder “e.g. They mentioned how they moved from analytics into strategy”. The saved note appears on the Log row and beside the reminder pill.
- **Remind me to follow up:** Tomorrow morning is 9 AM. The three longer shortcuts use the default time from Settings. The custom sheet uses a local date plus Morning (9 AM), Afternoon (2 PM), Evening (6 PM), or a custom time. Saving a new chat starts its reminder. Setting, editing, snoozing or removing a reminder on a saved chat takes effect immediately. **Mark thank-you sent / done** records the thank-you and cancels the phone alert. The notification uses the person’s name in the title and the saved note in the body. Tapping opens Journey, where **Draft a note** opens the saved chat with a copyable starter.
- A new coffee chat draft autosaves on this device for the signed-in account and clears after a successful save. Saved rows can be edited or deleted from Log. A matching person and company opens **Cancel** and **Add anyway** with the earlier chat date. A confirmed repeat remains in Log, while XP and goals count the pair once. After a coffee chat save, the confirmation shows XP earned and coffee chat mission progress, with **Done** to close.
- **Review duplicate entries** in Log lets the owner compare matches and confirm each merge or deletion. A merge keeps the most complete entry, fills empty fields, and retains the earliest pending reminder.
- **Interview:** after the mock is complete, the real mission opens this form with **Log my interview**. The Log tab can also open it directly. Company, role, round type and date are required. An optional linked application prefills company and role. Save a separate entry for each round. Time, format, interviewer names and titles, outcome, an evidence link, up to three questions, the question you struggled with, an example you used, changes for next time, confidence, thank-you status and next steps are optional. Squadmates see a celebration with company and role in the feed.
- **Interview alerts:** **Remind me to prep** offers 1 day before, 2 hours before or both. It uses the shared **Follow-up reminders** setting. A date-only log with prep selected uses the default reminder time. A scheduled interview can send **Log how it went** one minute after its selected time. Tapping the alert opens the saved interview form. The prep alert asks you to research the company, prepare two stories, bring three questions and test your video or route.
- Buttons: **Save** and ✕ to close. Edit mode also has **Delete**.
- After saving: the app re-checks log_count missions, badges and recommendations. Coffee chat and application confirmations include any new level or badges from logging activity. Interviews use the Reward overlay.

- Application and coffee chat company fields check the active squad’s board. Tap the status chip to open the matching company, or **Add what you know** to start a report for a company without reports.

**13. Review approval request** (modal, opened from the banner or the Squad tab)
- Shows "Sai asks you to confirm", the mission name and when it was asked.
- **Mock Interview Quest:** the reviewer opens an interview brief card with the **Open job description** button when a link was provided. **Suggested questions** lists nine static prompts for the interview type, including three that use the company or role. The reviewer can tick their plan and reopen those choices on the same device. **Submit feedback** requires the strongest answer, one improvement, and a 1–5 score. The comment is optional. The requester sees the submitted feedback privately on the completed mission.
- **Open résumé** opens the saved résumé for a résumé feedback review. Other review attachments use **Open link**.
- **Checklist** for this mission (from the catalog), e.g. "☐ I opened the résumé link ☐ I gave at least 3 specific edits".
- **Comment box (required, ≥ 10 characters).**
- Two big buttons: **Approve ✅**, enabled only when every checklist item is ticked and a comment is written, and **Reject ✕**, which needs only the comment.
- Only the **assigned reviewer** can open this. Other squadmates see the request read-only ("Waiting for Priya").
- Should item: on an approved request, other squadmates see **Challenge ⚠**, which takes a comment and marks the approval as challenged in the feed.

**14. Settings** (stack, from Me)
- **Profile:** edit the name and target role, view the sign-in email, and change the account password.
- **Goals:** view the phone’s time zone and the active squad’s weekly application goal. The squad owner can schedule a new goal for next Monday in Austin time.
- **Notifications:** a coffee chat follow-up toggle and default time apply to this device. Turning off follow-up reminders suppresses alerts and Journey nudges while keeping the list in Log. Daily reminders, squad activity, and weekly summary are marked Coming soon.
- **Squads:** list current memberships, show invite codes, and confirm a leave. Squad visibility choices are Coming soon.
- **Appearance:** Dark by default, plus Light and System. The choice applies immediately and is stored on this device per signed-in account.
- **Data and account:** Reset my progress requires confirmation and keeps the account and squads. Export and account deletion are Coming soon.
- **About:** app usage help, version, and log out. Feedback submission is Coming soon.
- **Personalization:** the AI on/off toggle continues to save to the profile.
- **Dev tools:** with `EXPO_PUBLIC_DEV_TOOLS=true`, show the AI provider status and sample history loading.

**16. Encouragements** (stack, opened from the banner or the Squad tab's entry point)
- Received cheers and nudges, newest first: who sent it, the preset message if a cheer had one, and how long ago.
- Opening this screen marks every unread row read — the Squad tab's unread badge (below) clears once it's been opened.
- Sent cheers/nudges aren't shown here — this is only what you received.

### Global overlays

**O1. Reward overlay**
- A short celebration (about 2 seconds, tap to dismiss): "+100 XP", then "LEVEL UP! Lv 4" if it applies, then the badge card if one was earned.
- Burnt orange glow and a simple scale/fade animation using React Native's built-in animation tools, so no extra library is needed.

**O2. Approval banner**
- Slides down from the top on **any** screen when a squadmate's request arrives through Realtime: "Sai asks you to confirm: Résumé feedback · Review".
- Tap it to open Review approval. It disappears after 6 seconds, and the request still waits on the Squad tab.
- The requester gets a similar banner when the answer arrives: "Priya approved your résumé feedback ✅".

**O3. Encouragement banner**
- Slides down from the top on **any** screen, through Realtime, when the app is open: "Sai cheered you 👏" or "Priya nudged you — time to log something 👋".
- Tap it to open Encouragements (screen 16). It disappears after 6 seconds either way.
- If the app was closed when it arrived, there's no push notification (this app uses a free Apple Personal Team, which can't sign the Push Notifications capability) — instead, the Squad tab shows an unread count badge next time the app opens. No push notifications anywhere in this app; everything live-updates through Supabase Realtime while the app is open.

**O4. Lead referral banner**
- Slides down from the top on **any** screen, through Realtime, when the app is open: "Sai referred you to Dell 🎯".
- Tap it to open the Squad tab. It disappears after 6 seconds either way. Same no-push-notification reasoning as O3 — if the app was closed, the receiver simply sees it the next time they open Squad (and, once it completes "Get 2 referrals", the mission itself shows completed on Journey).

---

## 5. Two-phone demo path (how the screens connect live)

| Time | Phone A (Sai) | Phone B (teammate) |
|---|---|---|
| 0:00 | Welcome → Sign up → Onboarding → Create squad → shows code | — |
| 1:00 | Journey (Stage 1 available) | Sign up → Onboarding → Join squad with code |
| 1:45 | Squad tab: sees teammate joined (feed item appears live) | Journey |
| 2:15 | Submit a link in **Upload your résumé** → **Get résumé feedback** → **Request feedback** | **Banner appears** → Review → comment → Approve |
| 2:45 | **Banner + Reward overlay**: +XP, badge | Squad feed shows the approval |
| 3:15 | Journey on a preloaded backup account shows "Recommended: Rework your résumé" with the reason | — |
| 3:45 | Settings → AI off → recommendation text switches to the built-in version (shows the fallback) | — |
| 4:15 | Stats tab: response rate, applications per week, streaks | — |

---

## 6. Route list (for Expo Router)

The folder layout is covered fully in topic 7. This is just the screen addresses.

```
app/
  _layout.tsx               ← root: providers + launch gate + global overlays
  (auth)/welcome.tsx
  (auth)/sign-up.tsx
  (auth)/log-in.tsx
  (setup)/onboarding.tsx
  (setup)/squad-setup.tsx
  (tabs)/_layout.tsx        ← bottom tab bar
  (tabs)/journey.tsx
  (tabs)/log.tsx
  (tabs)/squad.tsx
  (tabs)/stats.tsx
  (tabs)/me.tsx
  mission/[id].tsx          ← stack
  log-entry.tsx             ← modal (params: kind, id?)
  review/[requestId].tsx    ← modal
  settings.tsx              ← stack
  archived-squads.tsx       ← stack
  encouragements.tsx        ← stack
```

Folder names in parentheses, like `(tabs)`, are **groups**: they organize files without changing the address. `[id]` means the screen receives an ID, so `mission/abc123` opens mission abc123.

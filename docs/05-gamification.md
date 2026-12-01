# 05 – Gamification Rules and Review Integrity: Recruiting Quest

Status: DRAFT for review (Round 1, topic 5 of 8)

---

## 1. Terms used in this document

- **XP (experience points):** points earned for doing things. They add up to your **level**.
- **Streak:** consecutive active days or weeks. One optional freeze can protect a missed day in a daily run.
- **Badge:** a one-time achievement, e.g. "10 Apps Club".
- **Raid:** the squad's shared weekly goal, e.g. 40 applications together.
- **Verification strength:** how hard it is to fake a mission. The harder to fake, the more XP it's worth.
- **Rubric / checklist:** the specific things a reviewer must confirm before approving.

---

## 2. XP values, weighted by verification strength

The guiding rule: **XP follows proof, not effort claims.** A mission that anyone could fake by pasting a link earns little. An offer or another externally evidenced outcome earns a higher reward. The first real interview keeps its 250 XP reward when self-reported after the mock.

| Tier | Verification | Missions | XP |
|---|---|---|---|
| **T1 Self + format check** | App checks the link format and site | S1_UPLOAD_RESUME, S1_UPDATE_LINKEDIN | **30** each |
| **T2 Counted logs** | Counted from log entries (self-reported, but each entry has details) | S2_COFFEE_CHATS_3 **80** · S3_APPLICATIONS_10 **120** · S4_REAL_INTERVIEW **250** · REC_NETWORK_SPRINT **60** · REC_APPLICATION_PUSH **80** · REC_STRETCH_ROLES **100** | as listed |
| **T3 Peer-verified effort** | Squadmate gives feedback or approves with checklist + comment | S1_RESUME_FEEDBACK, S4_MOCK_INTERVIEW, REC_REWORK_RESUME, REC_PRACTICE_BEHAVIORAL, REC_PRACTICE_CASE | **60** each |
| **T4 Externally evidenced outcome** | Squadmate approves after seeing the email from the company or contact | REC_GET_REFERRALS **250** · S5_LOG_OUTCOME **500** | as listed |

T3 (peer-verified) earns less than T2 count missions on purpose. A friend approving your effort is the easiest thing to inflate, while T4 needs something from outside the squad.

The 120 XP Stage 3 application mission requires at least 10 logged applications and 3 distinct applications with a résumé tailoring note. The notes are self-reported.

**Honest limitation (say this in the presentation):** T4 is still checked by a squadmate looking at an email on your phone. It's stronger than a checkbox, but it isn't real external verification. The Future items (AI screenshot check, cross-squad review) are how a real product would close that gap.

### Small per-action XP

| Action | XP | Limit |
|---|---|---|
| Log an application | 5 | One credit per saved company and role pair. Per-entry XP is capped at **60 per day** in total. |
| Log a coffee chat | 10 | One credit per saved person and company pair. Same cap. |
| Log an interview | 10 | same cap |
| Change a saved application to Responded | 10 | once per application, outside the per-entry cap |
| Change a saved application to Interviewing | 40 | once per application, outside the per-entry cap |
| Change a saved application to Offer | 100 | once per application, outside the per-entry cap |
| Change a saved application to Rejected | 0 | |
| Review a request (approve **or** reject) | 15 | max 3 rewarded reviews per day. The same XP either way, so approving isn't rewarded over rejecting. |
| Squad raid completed (each member) | 100 | once per squad per week |
| Daily streak reaches 3 / 7 | 20 / 50 | once per streak run |
| Weekly streak reaches 2 / 4 | 40 / 100 | once per streak run |
| Cheer or nudge a squadmate (Nudge & Cheer) | **0** | no XP for sending or receiving either one — max 3 cheers / 1 nudge per sender-receiver pair per local day; a nudge also needs the receiver to have had no XP-earning activity for 2+ local days |
| Share a job lead, or mark "I'm interested" (Shared job leads) | **0** | no XP for either action |
| Mark a referral sent (Shared job leads) | 15 | per-poster cap of 3 rewarded referrals per local day. Receiving 2 referrals also completes REC_GET_REFERRALS for its usual 250 XP (above) — a separate reward, to the receiver, not the poster. |

Every XP gain is written as one `xp_events` row with a readable `reason`. `membership_progress.xp_total` summarizes that membership’s ledger. The per-entry and review caps apply independently in each membership. Application status awards persist within each membership across edits, status changes, and deletion followed by re-adding the same normalized company and role. Duplicate review keeps the historical XP ledger. Previously earned rejection XP remains in the ledger.

---

## 3. Levels

| Level | Title | Total XP needed |
|---|---|---|
| 1 | Rookie | 0 |
| 2 | Explorer | 100 |
| 3 | Connector | 250 |
| 4 | Applicant | 450 |
| 5 | Contender | 700 |
| 6 | Interviewer | 1,000 |
| 7 | Finalist | 1,400 |
| 8 | Closer | 1,900 |
| 9 | Offer Hunter | 2,500 |
| 10 | Legend | 3,200 |

- The header bar shows progress inside the current level, e.g. "Lv 3 Connector · 120 / 200 XP to Lv 4".
- Levelling up shows the "LEVEL UP!" reward overlay and writes a `level_up` item to the squad feed.
- Sizing check: finishing Stages 1–3 with normal logging earns about 450–550 XP (Level 4). Sample history puts the demo user at about Level 4–5, with room to level up live.

---

Sponsorship Board contributions award 15 XP for a new report and 5 XP for confirming another member’s report. A shared cap of three board awards applies per membership per local day. Entries and confirmations can still be saved after the cap. The awards are private and use the existing membership XP ledger.

## 4. Streaks

- An **active day** has at least one completed mission or one newly saved application, coffee chat, or interview. Use the completion or creation timestamp in the device’s current local timezone. The date entered on a log can be earlier. An XP cap has no effect on eligibility.
- A review, edit, status-only rejection, milestone reward, or squad raid reward does not create an active day. Multiple qualifying actions on one day count once. Replay the saved actions chronologically so an approval can count on its verification day even if the requester was offline.
- The **daily streak** grows by one on each consecutive active day. A gap breaks the run. While the current local day is still open, activity yesterday keeps the number visible. With no live run, the header displays **Start your streak today** and a shortcut to log an application.
- The flame’s info control shows the rule and offers **Use one-day freeze** when exactly yesterday was missed and the current run has an unused freeze. Apply it before the next qualifying action. It preserves the run without incrementing the count or awarding XP. After two consecutive missed days, the run breaks. A new run has its own optional freeze.
- An **active week** is a Monday–Sunday week with at least one real active day. An optional daily freeze has no effect on weekly streaks. A whole inactive week breaks the weekly run.
- The app derives current streaks from saved actions and freezes. If the only qualifying action on a date is deleted, that date no longer counts. Profile summaries keep the best recorded counts. Progress reset clears streaks and freezes. A milestone pays once per run.

---

## 5. Badges

Checked after individual XP events by a pure function: `newBadges(stats, profile, alreadyEarned) → badgeKey[]`.

| Key | Name | Icon | Earned when |
|---|---|---|---|
| FIRST_APPLICATION | First Application | 📨 | ≥ 1 application logged |
| NETWORKER | Networker | ☕ | ≥ 3 coffee chats logged |
| TEN_APPS_CLUB | 10 Apps Club | 🔟 | ≥ 10 applications logged |
| FIRST_INTERVIEW | Foot in the Door | 🎤 | S4_REAL_INTERVIEW completed |
| SQUAD_HELPER | Squad Helper | 🤝 | reviewed ≥ 3 requests (approve or reject) |
| ON_FIRE | On Fire | 🔥 | daily streak ≥ 7 |
| STEADY | Steady Climber | 📅 | weekly streak ≥ 4 |
| OFFER_UNLOCKED | Offer Unlocked | 🏆 | S5_LOG_OUTCOME approved |

Earning a badge writes a `user_badges` row and a `badge_earned` feed item, and it shows the badge card in the reward overlay. Badges don't give XP, which keeps the XP table simple.

---

## 6. Review integrity (anti-favoritism)

### 6.1 Reviewer assignment (Must)
The app picks the reviewer for standard approvals. For Mock Interview Quest, the requester selects a human teammate in the active squad. Standard approval routing works as follows:
1. **Eligible** = squad members who aren't the requester and aren't bots.
2. If 0 are eligible: the request can't be created ("Invite a squadmate first").
3. If 1 is eligible: assign them. With 2 phones in the demo, this is always the case. Say so in the presentation: rotation only kicks in with 3+ people.
4. If more than 1 is eligible:
   - Remove whoever reviewed this requester's **previous** request (no back-to-back reviews of the same person).
   - From the rest, pick whoever has the **fewest pending reviews** right now.
   - Break ties by who has reviewed this requester the **fewest times in total**, then pick at random.

### 6.2 Checklist + required comment (Must)
Standard approval missions have a checklist in the catalog. **Approve** is enabled only when every item is ticked **and** a comment of 10+ characters is written. **Reject** needs only the comment.

| Mission | Checklist items |
|---|---|
| S1_RESUME_FEEDBACK | I opened the résumé link · My comment is specific: what works well, and what to change (or why no changes are needed) · The résumé targets the stated role |
| S5_LOG_OUTCOME | I saw the offer or final decision email · The company matches what was logged |
| REC_REWORK_RESUME | I opened the new résumé link · The top bullets now show measurable results |
| REC_GET_REFERRALS | I saw 2 messages where someone agreed to refer · They are from 2 different people |
| REC_PRACTICE_BEHAVIORAL | We practiced 3+ behavioral questions · I gave feedback using STAR |
| REC_PRACTICE_CASE | We ran a full case or product-sense question · I gave feedback on structure |

For Mock Interview Quest, checking suggested questions is optional. The selected reviewer submits the strongest answer, one improvement, and a score from 1 to 5. The optional comment and all other feedback are visible only to the requester. Submission completes the mock and pays its existing 60 XP once.

### 6.3 Transparency (Must)
- For standard approvals, the reviewer's name and comment show on the mission ("Approved by Priya · 'Add metrics to bullet 2'") and in the squad feed.

### 6.4 Link checks (Must, the cheap replacement for an AI pre-check)
Before a link is accepted, the app checks it starts with `https://` and is on an allowed site:

| Mission | Allowed sites |
|---|---|
| S1_UPDATE_LINKEDIN | linkedin.com |
| Résumé links (S1_UPLOAD_RESUME, S1_RESUME_FEEDBACK, REC_REWORK_RESUME) | drive.google.com, docs.google.com, onedrive.live.com, 1drv.ms, dropbox.com |
| Job link on an application (optional field) | any `https://` |

If the check fails: "This doesn't look like a LinkedIn link."

### 6.5 Challenge an approval (Should item #2)
Any squad member other than the requester and the reviewer can tap **Challenge ⚠** on an approved request and must add a comment. The feed shows "⚠ Jordan challenged Sai's mock interview: 'We never did this'". In the MVP, a challenge doesn't remove XP; it only makes the challenge visible.

### 6.6 Future (documented only, not built)
- **AI pre-check of uploaded evidence:** needs photo upload first. A vision-capable model would answer "Is this a résumé?" or "Does this screenshot show an interview invite?" before a human reviews it. It isn't possible with links, because private Drive or OneDrive files can't be read by the AI.
- **Mutual-approval pattern detection:** flag pairs who approve each other far more than they reject.
- **Reviewer reputation score:** reviewers whose approvals are often challenged count for less.
- **Cross-squad review** for T4 missions (offers, referrals).

---

## 7. Squad raid

- **Target:** the creator sets the initial applications-per-week goal. Edits take effect the following Monday at the shared Austin cutoff. Each past week keeps its effective goal.
- **Progress:** the squad’s human members’ applications dated Monday through Sunday. The raid display and payout use the same shared Austin week.
- `processEvent` calls `claim_weekly_raid` after individual events or when the live squad progress reaches its target. The function verifies membership and counts eligible applications on the server.
- The first eligible claim in a week awards **+100 XP** to every member, including members who are offline, updates their totals and levels, and writes one “🏁 Raid complete!” feed item. Awards use the reason `RAID_<year>-W<week>`. The database commits all effects together, with one claim per squad and Monday date.
- Progress resets on Monday. The function can be retried after a failure or a lost response.
---

### Shared mission XP

A verified mission pays its catalog XP once in its own membership. The completion transaction can credit only that squad. Log-count missions earn shared credit when the squad’s shared logs meet the target. Approved missions complete when the assigned reviewer approves in the request’s squad. **My week** shows the selected membership. Each raid pays into the membership that achieved it.

## 8. Order of operations (one function: `processEvent`)

Whenever something XP-worthy happens:

1. Write the `xp_events` row(s).
2. Update `xp_total` and `level`.
3. Rebuild streaks from saved qualifying actions and freezes. Award each reached milestone once for its run. Individual action XP and streak eligibility are independent.
4. Check badges.
5. Check the squad raid.
6. Write individual feed items (mission completed, level up, badges). The raid transaction writes its own feed item.
7. Show the reward overlay with everything earned at once, e.g. "+60 XP · LEVEL UP Lv 4 · 🎤 badge".
8. Run the mission engine (topic 4, section 5).

Individual events run on the recipient’s phone. When an approval arrives through Realtime, the requester’s phone runs `processEvent`, and the reviewer’s phone runs it separately for the +15 review XP. Any online squad member’s phone can trigger the weekly raid RPC for the whole squad.

---

## 9. Unit tests (the coding agent writes these)

| Area | Test |
|---|---|
| Levels | 0 → Lv 1; 99 → Lv 1; 100 → Lv 2; 3,200 → Lv 10; 9,999 → Lv 10 |
| Daily streak | consecutive days 1→2→3, missed days, same-day deduplication, and a one-day freeze once per run |
| Weekly streak | Monday after an active Sunday → +1; skipping a whole week → reset to 1 |
| Display | last active 2 days ago → shows 0 |
| Cap | 15 applications in one day → per-entry XP = 60, not 75 |
| Badges | 10th application → TEN_APPS_CLUB once; 11th → no duplicate |
| Reviewer pick | 1 eligible → them; 3 eligible → excludes the last reviewer of this requester; bots never picked |
| Link check | `https://www.linkedin.com/in/x` OK for LinkedIn; `https://google.com` rejected; `http://linkedin.com` rejected |
| Raid | reaching the target pays +100 per member once. SQL tests cover retries, authorization, incomplete raids, and weekly rollover. |
| Nudge & Cheer | cheer allowed below 3 sent today, blocked at 3; nudge blocked while the receiver was active today or yesterday ("Active today"), allowed once inactive 2+ local days, blocked again once already nudged today ("Already nudged today"); a never-active receiver is always nudge-eligible |
| Shared job leads | a referral before the mission existed doesn't count; 2 referrals at/after the mission's creation reaches it, a 3rd+ still counts as reached; the +15 referral XP rule pays the first 3 marked today, 0 after that, idempotently on repeat calls with the same count |

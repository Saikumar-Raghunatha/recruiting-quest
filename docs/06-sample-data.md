# 06 – Sample (Demo) Data Spec: Recruiting Quest

Status: DRAFT for review (Round 1, topic 6 of 8)

---

## 1. Terms used in this document

- **Sample history:** realistic past activity inserted into the **current user's own account** at the tap of a button, so the app looks "lived-in" during a 5-minute demo.
- **Relative dates:** dates written as "N days ago" instead of fixed calendar dates. Every time sample history is loaded, it looks fresh, so the demo works whether you present next week or next month.
- **Variant:** one of two prepared "stories". Each phone loads a different one, so the two phones show **different** adaptive recommendations.

---

## 2. Where it's triggered

- **Me → Settings → Dev tools → Load sample history** (when `EXPO_PUBLIC_DEV_TOOLS=true`) asks: "This adds about 4 weeks of sample activity to your account. Continue?" On Yes it runs `loadSampleHistory(userId)`.
- It's allowed only **once per account**. The button is disabled afterwards until **Reset my progress** is used.
- It's written in code (`src/game/sampleData.ts`), not as a database script, so it works on any account created live.

---

## 3. Choosing the variant

| If the user… | Variant | The story it tells |
|---|---|---|
| created the squad | **A – "Low response"** | Lots of applications, almost no replies, so the app says rework your résumé and get referrals |
| joined the squad | **B – "Interview stall"** | A decent response rate and several interviews, but no offer, so the app says practice interviews |

The two phones show the brief's two main adaptive rules side by side. That makes it clear the path depends on **real results**, not story choices.

---

## 4. Variant A – "Low response" (Phone A)

Both sample variants include example résumé tailoring notes on their first 3 applications.

All dates are relative to **today** (day 0). "Wk −3" means three weeks before the current Monday-to-Sunday week.

**Applications – 18 total, 1 response (≈ 6%)**

| Week | Count | Companies (company · role) |
|---|---|---|
| Wk −3 | 4 | Dell · Data Analyst Intern; Indeed · Product Analyst Intern; H-E-B · Data Analyst Intern; Oracle · Business Analyst Intern |
| Wk −2 | 5 | Tesla · Data Analyst Intern; USAA · Data Analyst Intern; Charles Schwab · Analytics Intern; Whole Foods Market · BI Intern; Visa · Data Science Intern |
| Wk −1 | 6 | Apple · Data Analyst Intern; Expedia · Product Analyst Intern; Atlassian · Data Analyst Intern; Bumble · Data Analyst Intern; Q2 · Analytics Intern; Spotify · Data Analyst Intern |
| This week | 3 | Amazon · Business Analyst Intern; Meta · Data Science Intern; Salesforce · Data Analyst Intern |

- Status: **1 `responded`** (H-E-B), the rest `applied`.
- `applied_on`: spread across the days of each week, never in the future.
- `job_url`: `https://careers.example.com/<company-slug>`. These are clearly fake links, so nothing real is clicked during the demo.

**Coffee chats – 3:** Wk −3 (alumna at Dell), Wk −2 (manager at H-E-B), Wk −1 (classmate at Indeed). Names are fictional first names plus a last initial (e.g. "Ana R.").
**Interviews – 0. Offers – 0.**

**Missions (all base missions of Stages 1–3 completed):**

| Mission | Completed | Evidence stored |
|---|---|---|
| S1_UPLOAD_RESUME | Wk −3 | `https://drive.google.com/sample-resume` |
| S1_UPDATE_LINKEDIN | Wk −3 | `https://www.linkedin.com/in/sample` |
| S1_RESUME_FEEDBACK | Wk −3 | approval note: "Sample data" (no request row needed) |
| S2_COFFEE_CHATS_3 | Wk −1 | count reached 3 |
| S3_APPLICATIONS_10 | Wk −1 | count reached 10 |

Date the 10-applications completion to the later of the 10th application timestamp and the third coffee chat timestamp. The chat completes Stage 2 and unlocks Stage 3, so both the unlock and the counted proof are in place at completion. This rule applies to both variants.

If any of these missions were already completed **live** (e.g. the résumé-feedback approval in the demo), they're left untouched. Sample history only fills gaps.

**Result after loading:** current stage = **4 (Interview)**, with Stage 4 missions available.

**Engine result (topic 4):** R1 fires (18 applications, 6% < 10%) → **Rework your résumé** + **Get 2 referrals**. R4 fires (3 applications this week; pace for 8 hours = 4) → **Application push**. The cap of 3 is reached.

---

## 5. Variant B – "Interview stall" (Phone B)

**Applications – 12 total, 3 responses (25%)**, spread over Wk −3 … this week (3 / 3 / 4 / 2), using a different set of companies (Microsoft, IBM, Google, Capital One, Deloitte, Accenture, Walmart, Target, PayPal, Intuit, Adobe, Airbnb).
- Statuses: 3 `interviewing` (Microsoft, Capital One, Intuit), the rest `applied`.

**Coffee chats – 4** (one per week).
**Interviews – 3** (real): Microsoft (screen, Wk −2, failed), Capital One (behavioral, Wk −1, failed), Intuit (technical, this week, pending).
**Offers – 0.**

**Missions:** the same Stage 1–3 base missions completed as in Variant A. **S4_REAL_INTERVIEW stays available**, because it needs a live squad approval, so it can be shown live if time allows.

**Result:** current stage = **4**.

**Engine result:** R2 fires (3 interviews, 0 offers) → **Practice 3 behavioral questions** + **Run a case mock**. R4 fires if this week's 2 applications are under pace (8 hours → 4) → **Application push**. That's 3 recommendations.

---

## 6. XP events, streaks and badges (both variants)

Instead of inventing a total, sample history **replays** the actions through the same XP rules (topic 5), using the historical dates:
- Per-entry XP for every application, chat and interview, on its date. The 60/day cap applies.
- Mission XP on each mission's completion date.
- No review XP, no raid XP.

Then **activity is guaranteed on the last 3 days** (day −2, −1, 0), plus at least one day in each of the last 4 weeks. After `recomputeProfile` (topic 5, section 4):

| | Variant A | Variant B |
|---|---|---|
| Approx. XP total | 600 (Lv 4 Applicant) | 610 (Lv 4 Applicant) |
| Daily streak | 3 | 3 |
| Weekly streak | 4 (→ STEADY badge) | 4 (→ STEADY badge) |
| Badges | FIRST_APPLICATION, NETWORKER, TEN_APPS_CLUB, STEADY | FIRST_APPLICATION, NETWORKER, TEN_APPS_CLUB, STEADY |

The exact XP comes from the replay. The numbers above are just a sanity check, so the agent should accept ±100.

---

## 7. Squad feed and raid

- Sample history adds 3 backdated feed items for the user, e.g. "Sai completed Log 10 applications · 9d ago", "Sai earned 🔟 10 Apps Club", "Sai reached Lv 4".
- Raid this week after both phones load: A has 3 + B has 2 = **5 / 40**. That leaves room to show progress live: each new application on either phone moves the bar on **both** phones.
- Optional demo trick: to show a raid completing, create the demo squad with a weekly goal of 7 applications. A goal edit on an existing squad takes effect the following Monday.

---

## 8. Reset my progress

`resetMyProgress(userId)` deletes **only this user's** rows in: `user_missions`, `evidence`, `applications`, `coffee_chats`, `interviews`, `xp_events`, `user_badges`, `confirmation_requests` (where they're the requester), and `activity_feed` (where they're the actor).

Then it:
- resets the profile counters (XP 0, level 1, streaks 0, `last_active_date` empty, stage 1)
- recreates the base missions (Stage 1 available)
- re-enables "Load sample history"

It keeps the account, the onboarding answers and the squad membership. It needs one confirmation: "Erase all your progress? Your account and squad stay."

---

## 9. Bots (Should item #4, only if time)

- Two bot profiles: **"Maya (bot)"** and **"Jordan (bot)"**, `is_bot = true`, added to the squad by **Settings → Add 2 demo squadmates** (squad creator only, while the squad has free slots).
- Each bot gets 4–6 applications this week and a level of 3–5, so the member list and raid look like a squad of 4.
- Bots **never** review or challenge, never trigger recommendations, and are excluded from reviewer assignment.

---

## 10. Before demo day: backup accounts

Create two accounts in advance (e.g. `demo.a@…` and `demo.b@…`) in the same squad, with sample history loaded. If live sign-up fails on campus Wi-Fi, log in with these instead. More on this in the risks section (Round 2).

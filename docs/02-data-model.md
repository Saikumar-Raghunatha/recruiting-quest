# 02 – Data Model: Recruiting Quest

Status: DRAFT for review (Round 1, topic 2 of 8)

---

## 1. Terms used in this document

- **Table:** like one sheet in a spreadsheet. Each **row** is one record (one application, one user), and each **column** is a field.
- **Primary key (PK):** the column that uniquely identifies a row, usually `id`.
- **Foreign key (FK):** a column that points to a row in another table. For example, `applications.user_id` points to the user who applied.
- **uuid:** a long random ID such as `3f2a…`. Supabase generates these automatically.
- **Enum / allowed values:** the column may only hold one of a fixed list of words, such as `pending | approved | rejected`.
- **timestamptz:** a date and time with time zone. **date** is just a calendar day.
- **RLS (Row Level Security):** database rules that decide which rows each logged-in user can see or change.
- **Catalog (in code):** fixed reference data that never changes per user, such as the list of stages, mission templates and badges. It lives in a TypeScript file, not in the database.

---

## 2. Key design choice: what lives in code vs the database

Section 4.15 defines the current ownership and visibility rules for progress. Account-wide progress fields in the original table descriptions are retained for migration history.

| In **code** (TypeScript constants, versioned in Git) | In the **database** (Supabase, per user, synced) |
|---|---|
| Stages (5) | Profiles, squads |
| Mission templates (the starting set + recommendation missions) | Each user's mission instances and their status |
| Badge definitions | Badges a user has earned |
| XP values, level thresholds | XP events, streak counters |

**Why:** stages, templates and badges are the same for everyone and change only when we change the game. Keeping them in code means no extra tables, no setup data to load, and the coding agent can read the whole game design in one file (`src/game/catalog.ts`). The database stores only what each user *did*.

---

## 3. Entity diagram

```mermaid
erDiagram
  SQUADS ||--o{ SQUAD_MEMBERS : "has roster"
  PROFILES ||--o{ SQUAD_MEMBERS : "joins"
  SQUADS ||--o{ SQUAD_MISSIONS : "assigns catalog templates"
  SQUADS ||--o{ SQUAD_MISSION_CREDITS : "receives credit"
  PROFILES ||--o{ USER_MISSIONS : "works on"
  USER_MISSIONS ||--o{ EVIDENCE : "proved by"
  USER_MISSIONS ||--o{ CONFIRMATION_REQUESTS : "needs approval"
  PROFILES ||--o{ APPLICATIONS : logs
  PROFILES ||--o{ COFFEE_CHATS : logs
  PROFILES ||--o{ INTERVIEWS : logs
  APPLICATIONS ||--o{ INTERVIEWS : "may lead to"
  PROFILES ||--o{ XP_EVENTS : earns
  PROFILES ||--o{ USER_BADGES : earns
  SQUADS ||--o{ ACTIVITY_FEED : shows
  SQUADS ||--o{ CONFIRMATION_REQUESTS : "routes to"
```

---

## 4. Tables (database)

### 4.1 `squads`
A group of people recruiting together.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| name | text | e.g. "Longhorn Analysts" |
| invite_code | text, unique | 6 characters, uppercase, e.g. `K7QX2M`. Others type it to join. |
| max_size | int nullable | `null` allows unlimited members. A creator-set limit must be at least 2 and fit the current roster. |
| weekly_raid_target | int | starting applications-per-week goal, supplied by the creator at creation |
| created_by | uuid FK → profiles.id | original creator |
| owner_id | uuid FK → profiles.id, nullable | current owner. An archived squad can have no owner after account deletion. |
| archived_at | timestamptz nullable | archive time |
| archive_summary | jsonb nullable | frozen weekly goal and member application counts |
| created_at | timestamptz | default now() |

**Weekly goal history:** `squad_weekly_goals` records each scheduled change. Its primary key is `(squad_id, week_start)`. `squad_id` references `squads`, `week_start` is a Monday, and `target` is a positive integer. A week uses the latest goal effective on or before that Monday, falling back to the squad’s starting target. Existing squads keep their stored starting target. Multiple edits for the same upcoming Monday replace that upcoming entry.

### 4.2 `profiles`
One row per user. Created right after sign-up. `id` is the same as the Supabase Auth user id.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | = `auth.uid()` for real users; random uuid for bot members |
| display_name | text | |
| target_role | text | `Data Analyst` \| `Data Scientist` \| `Product Analyst` \| `Other` |
| target_date | date | when they want an offer by |
| weekly_hours | int | hours per week available (1–40) |
| squad_id | uuid FK → squads.id, nullable | active squad selection. Roster membership comes from `squad_members`. |
| current_stage | int | 1–5, default 1 |
| xp_total | int | default 0 (sum of xp_events, stored for fast display) |
| level | int | default 1 (derived from xp_total, stored for display) |
| daily_streak | int | current run of consecutive active days |
| best_daily_streak | int | |
| weekly_streak | int | current run of consecutive active weeks |
| best_weekly_streak | int | |
| last_active_date | date, nullable | most recent local day with saved qualifying activity |
| streak_frozen_on | date, nullable | frozen date associated with the current daily run |
| ai_enabled | boolean | default true (the live demo toggle) |
| is_bot | boolean | default false (Should-item bot members) |
| created_at | timestamptz | |

A completed mission or newly saved application, coffee chat, or interview supplies a streak day via its timestamp. The app reads the date in the device’s local timezone. The `streak_freezes` table records explicit manual freezes by `(user_id, frozen_on)`. Authenticated users use their own streak RPCs for these records and for keeping profile summaries current.

### 4.3 `user_missions`
One row per mission a user can see on their journey map. They're created from catalog templates, either at onboarding (the starting set) or by the mission engine (recommendations).

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → profiles.id | |
| template_key | text | points to the catalog, e.g. `S1_UPLOAD_RESUME`, `REC_REWORK_RESUME` |
| stage | int | 1–5 |
| title | text | rule-based title (always present) |
| description | text | rule-based description |
| ai_title | text, nullable | AI-personalized version, shown if present and AI is on |
| ai_tip | text, nullable | AI tip |
| evidence_type | text | `link` \| `log_count` \| `approval` |
| log_kind | text, nullable | for `log_count`: `application` \| `coffee_chat` \| `interview` \| `offer` |
| target_count | int | e.g. 10 for "Log 10 applications"; 1 for others |
| difficulty | int | 1 easy, 2 medium, 3 hard (scales XP) |
| status | text | `locked` \| `available` \| `pending_approval` \| `completed` |
| source | text | `base` (starting set) \| `recommended` (from engine) |
| reason | text, nullable | why it was recommended. Refreshed while the rule fires and dated when the rule stops (topic 4 §4). |
| rule_id | text, nullable | creating rule (`R1`–`R5`). Null for base missions. The engine backfills older uncompleted recommendations from `template_key` (topic 4 §4). |
| xp_awarded | int, nullable | filled when completed |
| completed_at | timestamptz, nullable | |
| created_at | timestamptz | |

**How `log_count` missions complete:** the app checks the log tables after a log addition, edit, or deletion. "Log 10 applications" completes once there are at least 10 distinct company and role pairs and at least 3 pairs have a nonblank résumé tailoring note. Coffee chat missions count distinct person and company pairs.

### 4.4 `evidence`
What the user submitted as proof. One row per submission.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_mission_id | uuid FK → user_missions.id | |
| user_id | uuid FK → profiles.id | |
| type | text | `link` \| `log_count` \| `approval` \| `photo` (photo = Should item) |
| url | text, nullable | the link (résumé, LinkedIn, job post) |
| note | text, nullable | free text, e.g. "Count reached 10" |
| created_at | timestamptz | |

### 4.5 `confirmation_requests`
The approval flow between two phones. **Realtime enabled.**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| squad_id | uuid FK → squads.id | which squad sees it |
| user_mission_id | uuid FK → user_missions.id | |
| requester_id | uuid FK → profiles.id | who asked |
| reviewer_id | uuid FK → profiles.id | Assigned by rotation except for Mock Interview Quest, where the requester chooses an active squadmate. Never the requester; mock briefs also exclude bots. |
| attachment_url | text, nullable | link for the reviewer to open. A new Stage 1 résumé feedback request copies the latest saved upload URL into this field. |
| status | text | `pending` \| `approved` \| `rejected` |
| comment | text, nullable | Generic reviewer's comment. Mock Interview Quest writes a fixed completion message here and stores feedback privately. |
| flagged_by | uuid FK → profiles.id, nullable | Should item: a squadmate who challenged an approval |
| flag_comment | text, nullable | Should item: why they challenged it |
| created_at | timestamptz | |
| responded_at | timestamptz, nullable | |

Rules, enforced in RLS and a database check rather than just hidden in the UI:
- Only the **assigned reviewer** can change `status`, and only while it's `pending`.
- A request can't be approved or rejected without a comment of at least 10 characters.
- The reviewer must tick every checklist item before **Approve** is enabled. The checklist lives in the catalog (topic 5, section 6), and the app enforces it.

#### `mock_interview_reviews`

| Column | Type | Notes |
|---|---|---|
| request_id | uuid PK and FK → confirmation_requests.id | Cascades when the request is deleted. |
| brief | jsonb, nullable for earlier requests | Company, role, interview type, optional HTTPS job URL, up to three topics, and optional note of up to 280 characters. |
| feedback | jsonb, nullable until submitted | Strongest answer, one improvement, integer score 1–5, and optional comment. |

The table has RLS and no direct app access. `send_mock_interview_brief` checks ownership and validates the selected squadmate and brief. `get_mock_interview_review` returns the brief to the requester and designated reviewer, and feedback to the requester only. `submit_mock_interview_feedback` lets the designated reviewer save feedback and complete the review in one transaction. The existing approval trigger awards the mock’s 60 XP. The Realtime request and squad feed carry status messages without brief or feedback content.


#### Request nudges

| Table | Stored fields | Access |
|---|---|---|
| `request_nudge_state` | Request, squad, requester, count, and last send time. | The requester can read timing and count for pending requests. |
| `request_nudge_notices` | Request, squad, reviewer, latest notice ID, message, and sent/seen times. | Only the reviewer can read or mark their pending-request notice seen. A new send replaces the previous notice. |
| `request_nudge_push_devices` | Expo push token, user, and Auth session. | Private. The signed-in account can register or unregister its installation via RPC. Push delivery requires a current session. |

The request foreign keys cascade on deletion. Both Realtime tables have independent primary keys so a delete event cannot identify the request. `send_request_nudge` locks the squad and request, checks the participants and pending status, and enforces 24 hours between sends and a maximum of three. It atomically records the sender’s timing and the reviewer’s notice. The state and notice tables use RLS with Realtime. The activity feed and XP ledger receive no nudge entries. `see_request_nudge` uses the latest notice ID so tapping an older notification cannot mark a newer one seen.

### 4.6 `applications`
Each job or internship application. **Realtime enabled** (so squad raid progress updates live).

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → profiles.id | |
| company | text | Required |
| role | text | Required |
| job_url | text, nullable | Owner only. HTTPS job link. |
| tailoring_note | text, nullable | Owner only. What changed for this role. |
| source | text, nullable | Owner only. `linkedin` \| `company_site` \| `referral` \| `event` \| `other` |
| contact | text, nullable | Owner only. Free text. |
| deadline | date, nullable | Owner only. |
| follow_up_at | timestamptz, nullable | Owner only. Chosen in the phone’s local timezone. |
| follow_up_done | boolean | Owner only. Defaults to false. |
| applied_on | date | Defaults to today. The form and save RPC reject dates after today in the device’s timezone. |
| status | text | Defaults to `applied`. `applied` \| `responded` \| `interviewing` \| `rejected` \| `offer` |
| created_at / updated_at | timestamptz | Owner only. |

The `my_applications` view returns full rows for the signed-in owner. The base table grants clients read access to the row identifiers, company, role, status, and applied date. Its row policy limits these reads to owners and active squadmates. Owners save through `save_my_application`, which confirms duplicates by trimmed, case-insensitive company and role across dates. The RPC awards each status milestone once per pair in the save transaction. The internal `application_milestone_claims` table retains each claim after a log entry is deleted. Deleting an application clears its link from any interview and keeps the interview row.

**Response rate** = applications whose status is anything other than `applied` ÷ all applications. A rejection email counts as a response, because the company replied.
**Offers** are applications with status `offer`, so there's no separate offers table. That keeps the model smaller.

### 4.7 `coffee_chats`

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → profiles.id | |
| person_name | text | Required in the form |
| company | text | Required in the form |
| chat_date | date | The form accepts today or earlier on the phone |
| role_title | text, nullable | Role or title |
| how_we_met | text, nullable | `alumni` \| `referral` \| `event` \| `cold_outreach` |
| follow_up_date | date, nullable | Legacy date-only follow-up. It can be cleared or used to start choosing a reminder. |
| thank_you_sent | boolean | Default `false` |
| notes | text, nullable | |
| created_at | timestamptz | |

The owner saves through `save_my_coffee_chat`. A matching trimmed, case-insensitive person name and company returns the earliest saved matching date for confirmation. A confirmed repeat remains visible in the log. Entry XP, log-count missions, and stage unlocks count each matching pair once.

The owner can call `merge_my_log_entries` through duplicate review. The transaction fills empty fields on the selected keeper, retains the earliest pending reminder stored in the database, and removes the selected duplicate rows. Application merges preserve links from interviews. Coffee chat notification scheduling is reconciled on the device that performs the merge.

Coffee chat reminders and default notification times are stored in SQLite on the device, keyed by account. Active reminders store the chat ID and selected instant, plus the display details needed for the local alert. The app schedules an OS notification with a stable account-and-chat identifier and reconciles saved chat changes when it returns to the foreground. Existing dates alone do not schedule alerts.

### 4.8 `interviews`
Real-interview rounds are owner-only. One application can link to multiple rounds. The mock interview uses mission review.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → profiles.id | |
| application_id | uuid FK → applications.id, nullable | an optional application owned by the same user |
| company | text | required |
| role | text, nullable for legacy rows | required on new saves and edits. Existing linked logs inherit their application role. |
| interview_date | date | required, local calendar date |
| interview_time | time, nullable | optional local time |
| round | text | required. `screen` (recruiter screen) \| `case` \| `technical` \| `behavioral` \| `final` \| `other` |
| outcome | text | `pending` (default) \| `passed` \| `failed` |
| prep | text, nullable | `day` \| `hours` \| `both`. Null skips prep alerts. |
| reminder_at | timestamptz, nullable | absolute interview time for scheduling. With prep selected and no time entered, this uses the device’s default reminder time at save. |
| notes | jsonb | defaults to an empty object. Stores the optional format, interviewer names and titles, questions, reflections, confidence, thank-you status, next steps and evidence link. |
| created_at | timestamptz | |

The `create_my_interview` function saves the entry, applies the existing per-entry XP cap and posts an `interview_logged` celebration to the selected squad. The entry contributes to the squad’s existing aggregate progress calculations. The feed item shares company, role and that the member got an interview. The entire log is available only to its owner. The real mission counts one interview in the same membership after the mock is complete. Existing completed missions retain their completion and XP. The migration removes pending confirmations for the real mission.

### 4.9 `xp_events`
Every XP gain is a row. This drives the level and the XP-over-time chart. Streaks use the saved actions and optional freeze records.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | New mission payouts reuse the mission UUID and review payouts reuse the request UUID so retries cannot insert a second event. Other events use generated IDs. |
| user_id | uuid FK → profiles.id | |
| amount | int | |
| reason | text | e.g. "Completed: Log 10 applications" |
| user_mission_id | uuid, nullable | |
| raid_squad_id | uuid FK → squads.id, nullable | squad credited by the raid RPC |
| mission_receipt_claimed | boolean | the client can display a server-paid mission reward once |
| created_at | timestamptz | time of the XP award |

A partial unique index allows one `SAMPLE_LOADED` event per account. The load RPC owns this zero-XP marker. It marks a successful load, carries no reward, and never counts toward a streak. Reset deletes it with the caller's XP history.

### 4.10 `user_badges`

| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK → profiles.id | PK part 1 |
| badge_key | text | PK part 2; points to the badge catalog, e.g. `FIRST_APPLICATION` |
| earned_at | timestamptz | |

The primary key is (user_id, badge_key), so a badge can't be earned twice.

### 4.11 `activity_feed`
The squad's live feed. **Realtime enabled.**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| squad_id | uuid FK → squads.id | |
| actor_id | uuid FK → profiles.id | who did it |
| type | text | `mission_completed` \| `badge_earned` \| `level_up` \| `approval_requested` \| `approved` \| `rejected` \| `joined_squad` \| `application_logged` \| `interview_logged` \| `raid_complete` |
| message | text | ready-to-show text, e.g. "Priya approved Sai's résumé feedback ✅" |
| created_at | timestamptz | |

### 4.12 `weekly_raid_payouts`

One row per squad and Monday-start week. The primary key `(squad_id, week_start)` prevents duplicate payout transactions.

| Column | Type | Notes |
|---|---|---|
| squad_id | uuid FK → squads.id | PK part 1 |
| week_start | date | PK part 2, Monday in Austin |

### 4.13 `squad_encouragements`

Nudge & Cheer: in-app squad encouragements. No push notifications — the free Apple Personal Team used for iOS builds can't sign the Push Notifications capability, so this uses Supabase Realtime for the banner plus an unread list instead. **Realtime enabled.**

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| squad_id | uuid FK → squads.id | |
| sender_id | uuid FK → profiles.id | |
| receiver_id | uuid FK → profiles.id | can't equal sender_id |
| kind | text | `cheer` \| `nudge` |
| message | text, nullable | optional preset chip text for a cheer ("Great work!", "Keep going!", "Proud of you!"); always null for a nudge |
| created_at | timestamptz | |
| read_at | timestamptz, nullable | set when the receiver opens the Encouragements list |

Sent through `send_encouragement(squad, receiver, kind, message, local_zone)`, which enforces every rule server-side, not just in the UI: can't target yourself or a bot, both people must be members of that squad, max **3 cheers** or **1 nudge** per local day from the same sender to the same receiver, and a nudge only when the receiver has had no `xp_events` at all for the last **2 local days**. A cheer also posts one `activity_feed` row (e.g. "Sai cheered Priya 👏"); a nudge never does, to avoid public shaming. No XP for sending or receiving either one (docs/05 §2).

### 4.14 Multi-squad membership and mission credit

| Table | Key and purpose |
|---|---|
| `squad_members` | `(squad_id, user_id)` with `joined_at` for ownership succession. Active rosters are independent of the profile’s active-squad selection. |
| `squad_catalog` | Server copy of the existing app catalog. `template_key` identifies the template, evidence rules, and mission XP. |
| `squad_missions` | `(squad_id, template_key)` with `assigned_at`. Only the current owner can assign or remove catalog missions. |
| `squad_mission_credits` | `(squad_id, mission_id)` with the member, template, and server completion time. A credit is a historical receipt. Removing an assignment or membership preserves it. |

A verified completion updates only the membership that owns the mission instance. The same transaction posts mission XP and gives the squad credit when the mission was assigned and the submitted proof qualifies for sharing. An approval is verified in the request’s squad. **My week** reads the selected membership only. Old cross-squad credit receipts are retained as legacy records and excluded from live counts.

### 4.15 Membership progress and explicit log sharing

| Model | Key and behavior |
|---|---|
| `membership_progress` | `(user_id, squad_id)` holds XP, level, highest unlocked stage, current and best streaks, and an archive timestamp. It is private to the member and survives roster removal. Rejoining clears the archive timestamp. |
| `user_missions`, `evidence`, `confirmation_requests` | A mission belongs to one user and squad. Evidence inherits that scope from its mission. A review uses the same squad as the mission it updates. |
| `xp_events`, `user_badges`, `streak_freezes`, `application_milestone_claims` | Each is scoped by user and squad. The log and review caps are calculated from that membership’s ledger on the phone’s local date. Status claims deduplicate by normalized application identity and status within a membership, even if a log is deleted and re-added. |
| `applications`, `coffee_chats`, `interviews` | `squad_ids` determines personal attribution. `shared_squad_ids` determines the subset shared with current squadmates. Application and coffee chat saves apply the finite set of explicit tags in one transaction. Interviews use the selected squad. Deleting a log detaches it from the selected squad and retains other tags. |
| `squad_mission_credits`, `activity_feed` | Existing progress receipts/feed rows retain their historical data with legacy flags. Active credit is issued only in the mission’s own squad and only when a log-count mission also qualifies using shared logs. |
| Squad roster and goal | The roster projection uses shared XP and activities. The scheduled goal remains squad-owned. Its weekly application count and payout use explicitly shared applications for current squad members in the Austin week. |
| Device follow-up data | Keep one phone notification per saved log. Journey filters to the active membership and stores nudge dismissals and snoozes by squad. The underlying follow-up and its completion are properties of the physical log. |

**Access:** Personal progress and ledger rows are owner-readable. The assigned reviewer can read the mission routed for their review. Log visibility requires a matching shared tag and current shared membership. Private application details remain accessible through the owner view. Use the scoped save and payout functions to update progress.

**Existing project:** In SQL Editor, apply [20261201_membership_progress.sql](../supabase/migrations/20261201_membership_progress.sql) after [20261201_log_duplicates.sql](../supabase/migrations/20261201_log_duplicates.sql). The migration assigns prior personal history to the selected roster membership, or the only membership. If an account has several memberships and the stored pointer is missing or invalid, it uses the most recently joined active membership, breaking ties by squad ID. There is no past selection history in the old schema. Rows for accounts without a roster membership are retained in legacy storage. Other memberships start at Stage 1 with no XP, streaks, or log progress. Legacy logs have empty sharing tags. Replays leave the first attribution in place. A pending review outside the receiving squad remains a historical row, and the receiving mission becomes available for a new review.

**New project:** Run `supabase/schema.sql` once. The migration is included. Use the updated app with the upgraded database because scoped RPCs replace the account-wide endpoints.

### 4.15 Shared job leads

A squad-wide board of job leads, "I'm interested" toggles, and referrals. **Realtime enabled** on all three tables.

| Table | Key columns | Notes |
|---|---|---|
| `squad_leads` | `squad_id`, `poster_id`, `company`, `role`, `job_url` (nullable, https only), `note` (nullable, ≤200 chars), `can_refer`, `created_at`, `deleted_at` | One row per shared lead. A deleted lead (`deleted_at` set) is a soft delete — referrals already given stay in place. Leads older than 30 days are hidden by default in the UI, not deleted. |
| `lead_interests` | `(lead_id, member_id)` PK, `created_at` | One row per member who tapped "I'm interested". A member can remove their own row to un-toggle. |
| `lead_referrals` | `id` PK, `(lead_id, member_id)` unique, `poster_id`, `created_at` | One row per referral the poster marks for an interested member. `member_id ≠ poster_id` (can't refer yourself). |

Sent through `mark_referral(lead, member, local_zone)`, a SECURITY DEFINER RPC (the only way a referral is ever written — there's no client-side INSERT policy): checks the caller is the lead's own poster, the lead's `can_refer` is true, the member isn't the poster, and both are members of the lead's (non-archived) squad; it's idempotent per `(lead_id, member_id)` — a retried call returns the existing row instead of erroring or double-paying. It also pays the poster's own **+15 XP, capped at 3 referrals rewarded per local day** (docs/05 §2), and posts one `activity_feed` row ("Sai referred Priya to Dell"). Sharing a lead posts its own feed row ("Sai shared a lead: Dell — Data Analyst Intern") directly from the client, the same way most other feed items are posted.

A referral also counts toward the receiver's `REC_GET_REFERRALS` mission (docs/04 §4): once a receiver has 2 referrals received at/after that mission's own creation (the same "recommended missions count only entries created after the mission was created" rule, docs/04 §2), the existing `capture_squad_mission_credit()` trigger accepts that as an alternate, equally valid proof — alongside the original squadmate-approval flow, not instead of it — and pays the mission's usual XP exactly as any other mission completion. The client checks this (`GameContext.recomputeReferralMission`) whenever squad leads data refreshes, then flips the mission to `completed` the same way `completeLinkMission` does; the database trigger re-validates the count authoritatively before paying anything.

If the receiver doesn't currently have that mission open, the referral is still stored and simply doesn't complete anything — it shows up on Stats as "Referrals received" once there is at least one.

---

### Sponsorship Board

| Table | Data |
|---|---|
| `sponsorship_reports` | Squad, company and normalized company key, optional role type, reporter, sponsorship status, visa types, evidence type, note and optional HTTPS link, report date, name visibility (off by default), creation time, awarded XP, and the award’s time zone. |
| `sponsorship_confirmations` | One row per report and confirmer, with creation time, awarded XP, and the award’s time zone. The report foreign key cascades. |

App clients use RPCs. Active squad members can list summaries with each confirmation count and their own confirmation flag. Anonymous reports omit the reporter’s identity from peer responses. The raw tables and confirmation user IDs have no direct client access. Writes verify active membership, and confirmation rejects the reporter and a repeat returns success without another award. Identical report retries reuse the original report. Both award types use one three-award cap per member and squad per local calendar day. The first award’s time zone governs that award day until it ends.

## 5. Things the app calculates (not stored)

| Value | How |
|---|---|
| Response rate | see 4.6 |
| Applications this week | count of `applications.applied_on` from this Monday through Sunday |
| Squad raid progress | sum of "applications this week" over all human squad members, ÷ the goal effective for that week |
| Interviews without offer | count of interviews where the user has 0 offers |
| Dashboard numbers | simple counts from the log tables |

Weeks start on Monday. Personal stats use the phone’s local date. Squad raid progress and payouts use the shared Austin week.

---

## 6. Security rules (RLS) in plain words

Every table below also needs a plain Postgres `GRANT` to the `authenticated` role for the operations it uses (`schema.sql`'s RLS section does this explicitly for all of them) — RLS alone only restricts *which rows* a query can see or touch, not whether the operation is allowed on the table at all. Without the grant, a query fails with "permission denied for table X" (Postgres error `42501`) before RLS is ever evaluated, which reads very differently from an RLS-driven "0 rows" result. This came up for real: an existing project missed these grants on the original base tables (never explicit before, only relying on a new-project default) and `applications` reads failed with exactly that error.

| Table | Read | Write |
|---|---|---|
| squads | members of that squad, including its archive | mutate through active-squad RPCs |
| squad_members | members of that squad | through membership RPCs |
| squad_missions | members of that squad | owner through the assignment RPC |
| squad_mission_credits | the credited member and squad members | written by the completion transaction |
| squad_weekly_goals | members of that squad | current owner schedules changes through the settings function |
| profiles | account identity and preferences for yourself and your squadmates | edit your own identity and preferences. Squad selection uses membership RPCs. |
| user_missions, evidence, user_badges | yourself, plus the assigned reviewer’s specific mission and proof | only your own rows in an active membership or an authorized review transaction |
| coffee_chats | yourself and current squadmates in explicitly tagged squads | scoped log operations |
| interviews | yourself | scoped log operations |
| applications | yourself and active squadmates can read identifiers, company, role, status, and applied date. Owners read full rows through `my_applications`. | only your own rows |
| confirmation_requests | your squad | requester creates; **only the assigned reviewer** can set approved/rejected (with comment); any squad member except the requester and reviewer can set the flag (Should item). Mock Interview Quest uses its dedicated RPCs. |
| mock_interview_reviews | participant brief and requester-only feedback through the read RPC | requester sends brief; selected squadmate submits feedback |
| xp_events | yourself | scoped server award functions |
| activity_feed | your squad | any squad member can add a row for their own activity. The payout function writes `raid_complete`; `send_encouragement()` writes `cheer` for a cheer (never for a nudge). |
| weekly_raid_payouts | database only | database only |
| squad_encouragements | the sender or the receiver | no direct insert — only through `send_encouragement()`, which enforces the daily limits and the nudge inactivity rule. The receiver can update only `read_at`, on their own received rows. |
| squad_leads | members of that squad | the poster inserts their own lead directly; the poster can update only `deleted_at`, on their own leads |
| lead_interests | members of that squad | a member can insert/delete only their own interest row |
| lead_referrals | members of that squad, the sender, or the receiver | no direct insert — only through `mark_referral()`, which checks poster-only, `can_refer`, not-self, and squad membership |

**Creating, joining, and switching.** `create_squad` adds a squad and its creator’s membership. `join_squad` checks the invite and capacity, then adds another membership. Both select the resulting squad and leave other memberships in place. Repeat joins select an existing membership. `select_active_squad` selects an active membership. An invite link opens the join form with its code filled in and follows the same capacity check.

**Ownership and archives.** The current owner can change settings, remove another member, and transfer ownership to a current human member. An owner with remaining members transfers before leaving. A sole owner can archive the squad. It keeps a read-only snapshot accessible from **Archived squads** and drops out of the switcher. Deleting a login through Supabase promotes the earliest current human member, breaking equal join times by user ID. If none remain, the database archives the squad. Remaining members with another membership retain access to their other squads.

**Editing squad settings.** `update_squad_settings` locks the squad alongside joins. A limit applies immediately if it fits the roster, and `null` removes it. Goals still take effect the following Monday in Austin time.

**Weekly raid payout:** `claim_weekly_raid(raid_squad_id)` uses the signed-in caller’s membership, the effective goal, and applications logged for the server’s current Austin week. It records the weekly claim, credits every current member, refreshes their XP totals and levels, and posts one raid feed item in one transaction. It preserves existing raid claims. `sync_my_xp(target_squad)` keeps individual event writes consistent with raid credits by refreshing the signed-in member’s total under the same profile row lock.

**Sample history and reset:** `load_my_sample_history` and `reset_my_progress` require the authenticated account to match the requested account. Both lock its profile before writing. Load atomically saves the history, skips existing completed missions, and persists the rebuilt counters and badges with the marker. Reset clears the caller’s selected membership and recreates its base missions in the same transaction. Squad membership, settings, and other members' personal history and rewards stay in place.

Use `supabase/schema.sql` for a new project — it already has every migration below folded in, in the right order. On an existing project, run any pending migrations in order in the Supabase SQL Editor. Apply [weekly raid](../supabase/migrations/20261127_weekly_raid.sql), then [sample history](../supabase/migrations/20261128_sample_history.sql), then [application tailoring](../supabase/migrations/20261129_application_tailoring.sql) and [squad settings](../supabase/migrations/20261129_squad_settings.sql), followed by [optional squad size](../supabase/migrations/20261129_squad_size_optional.sql). Then run [multiple squads](../supabase/migrations/20261129_squads_multiple.sql) and [streak rules](../supabase/migrations/20261129_streak_rules.sql). It backfills the existing squad pointers as memberships, using the earliest recorded join activity when available. The optional-size migration clears existing limits of four once because the old schema did not record whether four was a preset or a chosen value. It preserves other limits and all weekly goals. Apply [application details](../supabase/migrations/20261130_application_details.sql) after the earlier migrations to upgrade application reads and enable the new form, then [coffee chat details](../supabase/migrations/20261130_coffee_chat_details.sql), [log duplicates](../supabase/migrations/20261201_log_duplicates.sql), and [membership progress](../supabase/migrations/20261201_membership_progress.sql) (which moves per-squad XP/level/stage/streak tracking off `profiles` and onto `membership_progress`, and must come after log duplicates).

**Do not run the old `20261130_squad_encouragements.sql` or `20261201_shared_job_leads.sql` files directly on a project that also runs `membership_progress`** — both write `capture_squad_mission_credit()` and the `activity_feed` type check, and either ordering leaves the other's model stale. Instead, once `membership_progress` is applied, run [merge squad leads with membership progress](../supabase/migrations/20261201_merge_squad_leads_with_membership_progress.sql) — it creates the same `squad_encouragements`/`squad_leads`/`lead_interests`/`lead_referrals` tables and `send_encouragement()`/`mark_referral()` functions, restores the direct-table GRANTs the `membership_progress` rewrite dropped (still needed by `missionsRepo.ts`/`badgesRepo.ts`/`xpRepo.ts`/`logsRepo.ts`, never converted to RPCs), and redefines `capture_squad_mission_credit()` one final time: the log-duplicate-aware, squad-scoped version plus `REC_GET_REFERRALS`'s referral proof path, scoped to the mission's own squad, crediting XP through `membership_progress` instead of `profiles`.

---

## 7. Catalog (in code) – shape only

Contents are defined in topics 4 and 5.

```ts
type Stage = { id: 1|2|3|4|5; name: string; icon: string };

type MissionTemplate = {
  key: string;                 // e.g. 'S2_COFFEE_CHATS_3'
  stage: 1|2|3|4|5;
  title: string;
  description: string;
  evidenceType: 'link' | 'log_count' | 'approval';
  logKind?: 'application' | 'coffee_chat' | 'interview' | 'offer';
  targetCount: number;
  difficulty: 1|2|3;
  isRecommendation: boolean;   // true = only created by the mission engine
};

type BadgeDef = { key: string; name: string; icon: string; description: string };
```

---

## 8. Changes from the brief's suggested entities

| Brief | Here | Why |
|---|---|---|
| User | `profiles` | Supabase Auth already has a users table; profiles holds our game fields |
| Stage, Badge | catalog in code | same for every user (section 2) |
| Mission | catalog template + `user_missions` | template = definition; user_missions = one user's copy and progress |
| SquadMember | `squad_members` | a user can have several memberships |
| Offer | `applications.status = 'offer'` | fewer tables |
| (new) | `confirmation_requests`, `activity_feed` | needed for real two-phone approval and the live feed |

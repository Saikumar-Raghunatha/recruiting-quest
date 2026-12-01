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

**How `log_count` missions complete:** the app checks the log tables after a log addition, edit, or deletion. "Log 10 applications" completes once there are at least 10 applications and at least 3 distinct applications have a nonblank résumé tailoring note.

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
| reviewer_id | uuid FK → profiles.id | **assigned by the app** when the request is created (rotation rules in topic 5, section 6). Never the requester, never a bot. |
| attachment_url | text, nullable | link for the reviewer to open. A new Stage 1 résumé feedback request copies the latest saved upload URL into this field. |
| status | text | `pending` \| `approved` \| `rejected` |
| comment | text, nullable | reviewer's feedback. **Required** (≥ 10 characters) to approve or reject. |
| flagged_by | uuid FK → profiles.id, nullable | Should item: a squadmate who challenged an approval |
| flag_comment | text, nullable | Should item: why they challenged it |
| created_at | timestamptz | |
| responded_at | timestamptz, nullable | |

Rules, enforced in RLS and a database check rather than just hidden in the UI:
- Only the **assigned reviewer** can change `status`, and only while it's `pending`.
- A request can't be approved or rejected without a comment of at least 10 characters.
- The reviewer must tick every checklist item before **Approve** is enabled. The checklist lives in the catalog (topic 5, section 6), and the app enforces it.

### 4.6 `applications`
Each job or internship application. **Realtime enabled** (so squad raid progress updates live).

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → profiles.id | |
| company | text | |
| role | text | |
| job_url | text, nullable | |
| tailoring_note | text, nullable | Optional sentence about changes made for this role. Follows the application row's existing read and write policies. |
| applied_on | date | |
| status | text | `applied` \| `responded` \| `interviewing` \| `rejected` \| `offer` |
| created_at / updated_at | timestamptz | |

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

The database blocks new duplicate entries for the same account, person name, and chat date. Name matching ignores case and normalizes whitespace, regardless of company. Existing rows stay intact and can be edited without changing their duplicate key.

Coffee chat reminders and default notification times are stored in SQLite on the device, keyed by account. Active reminders store the chat ID and selected instant, plus the display details needed for the local alert. The app schedules an OS notification with a stable account-and-chat identifier and reconciles saved chat changes when it returns to the foreground. Existing dates alone do not schedule alerts.

### 4.8 `interviews`
Real interviews only. Mock interviews are proved by squad approval on the mission instead.

| Column | Type | Notes |
|---|---|---|
| id | uuid PK | |
| user_id | uuid FK → profiles.id | |
| application_id | uuid FK → applications.id, nullable | link to the application if there is one |
| company | text | |
| interview_date | date | |
| round | text | `screen` \| `technical` \| `behavioral` \| `case` \| `final` |
| outcome | text | `pending` \| `passed` \| `failed` |
| created_at | timestamptz | |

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
| type | text | `mission_completed` \| `badge_earned` \| `level_up` \| `approval_requested` \| `approved` \| `rejected` \| `joined_squad` \| `application_logged` \| `raid_complete` |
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

A verified personal mission completion resolves against the active squads the user belongs to and their assignments at the time the server accepts completion. For a reviewed mission that time is the approval transaction. Each eligible squad receives one credit. The same transaction writes one personal mission XP event keyed by the personal mission ID and updates the profile totals. The app can display that reward once. The combined **My week** view returns one row per personal completion with the names of its credited squads. Later assignments, joins, and squad switches leave past credits in place. The existing demo sample loader supplies synthetic history and skips squad credit.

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
| profiles | yourself + your squadmates | only your own row. Squad membership is assigned by the create/join functions. |
| user_missions, evidence, applications, coffee_chats, interviews, user_badges | yourself + squadmates (needed for squad progress) | only your own rows |
| confirmation_requests | your squad | requester creates; **only the assigned reviewer** can set approved/rejected (with comment); any squad member except the requester and reviewer can set the flag (Should item) |
| xp_events | yourself + squadmates | only your own 1–500 XP individual awards. Raid awards are reserved for the payout function. |
| activity_feed | your squad | any squad member can add a row for their own activity. The payout function writes `raid_complete`; `send_encouragement()` writes `cheer` for a cheer (never for a nudge). |
| weekly_raid_payouts | database only | database only |
| squad_encouragements | the sender or the receiver | no direct insert — only through `send_encouragement()`, which enforces the daily limits and the nudge inactivity rule. The receiver can update only `read_at`, on their own received rows. |
| squad_leads | members of that squad | the poster inserts their own lead directly; the poster can update only `deleted_at`, on their own leads |
| lead_interests | members of that squad | a member can insert/delete only their own interest row |
| lead_referrals | members of that squad, the sender, or the receiver | no direct insert — only through `mark_referral()`, which checks poster-only, `can_refer`, not-self, and squad membership |

**Creating, joining, and switching.** `create_squad` adds a squad and its creator’s membership. `join_squad` checks the invite and capacity, then adds another membership. Both select the resulting squad and leave other memberships in place. Repeat joins select an existing membership. `select_active_squad` selects an active membership. An invite link opens the join form with its code filled in and follows the same capacity check.

**Ownership and archives.** The current owner can change settings, remove another member, and transfer ownership to a current human member. An owner with remaining members transfers before leaving. A sole owner can archive the squad. It keeps a read-only snapshot accessible from **Archived squads** and drops out of the switcher. Deleting a login through Supabase promotes the earliest current human member, breaking equal join times by user ID. If none remain, the database archives the squad. Remaining members with another membership retain access to their other squads.

**Editing squad settings.** `update_squad_settings` locks the squad alongside joins. A limit applies immediately if it fits the roster, and `null` removes it. Goals still take effect the following Monday in Austin time.

**Weekly raid payout:** `claim_weekly_raid(raid_squad_id)` uses the signed-in caller’s membership, the effective goal, and applications logged for the server’s current Austin week. It records the weekly claim, credits every current member, refreshes their XP totals and levels, and posts one raid feed item in one transaction. It reuses a matching legacy +100 XP award once when it can attribute it to the member’s current squad. `sync_my_xp()` keeps individual event writes consistent with raid credits by refreshing the signed-in member’s total under the same profile row lock.

**Sample history and reset:** `load_my_sample_history` and `reset_my_progress` require the authenticated account to match the requested account. Both lock its profile before writing. Load atomically saves the history, skips existing completed missions, and persists the rebuilt counters and badges with the marker. Reset deletes only the caller's progress and recreates their base missions in the same transaction. Squad membership, settings, and other members' personal history and rewards stay in place.

Use `supabase/schema.sql` for a new project. On an existing project, run any pending migrations in order in the Supabase SQL Editor. Apply [weekly raid](../supabase/migrations/20261127_weekly_raid.sql), then [sample history](../supabase/migrations/20261128_sample_history.sql), then [application tailoring](../supabase/migrations/20261129_application_tailoring.sql) and [squad settings](../supabase/migrations/20261129_squad_settings.sql), followed by [optional squad size](../supabase/migrations/20261129_squad_size_optional.sql). Then run [multiple squads](../supabase/migrations/20261129_squads_multiple.sql) and [streak rules](../supabase/migrations/20261129_streak_rules.sql). It backfills the existing squad pointers as memberships, using the earliest recorded join activity when available. The optional-size migration clears existing limits of four once because the old schema did not record whether four was a preset or a chosen value. It preserves other limits and all weekly goals. Then run [squad encouragements](../supabase/migrations/20261130_squad_encouragements.sql) — it needs `squad_members` and `in_active_squad()` from the multiple-squads migration, so it must come after that one. Finally, run [shared job leads](../supabase/migrations/20261201_shared_job_leads.sql) — it also needs `in_active_squad()`, and it replaces `capture_squad_mission_credit()` with a version that additionally accepts squad referrals as proof for `REC_GET_REFERRALS`.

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

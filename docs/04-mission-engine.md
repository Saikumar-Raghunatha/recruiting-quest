# 04 – Mission Engine: Recruiting Quest

Status: DRAFT for review (Round 1, topic 4 of 8)

---

## 1. Terms used in this document

- **Mission engine:** the code that decides which missions a user sees next. It has two layers:
  1. **Rules layer:** plain "if this, then that" logic using the user's real numbers. It always runs, needs no internet, and is the source of truth.
  2. **AI layer:** optional. It only **rewrites the wording** (title + tip) of missions the rules already picked. It never decides which missions exist.
- **Threshold:** the number a rule compares against, e.g. "response rate below **10%**".
- **Pure function:** a function whose output depends only on its inputs, with no database or internet calls. It's easy to test: same input, same output.
- **Prompt:** the text instructions we send to the AI.
- **JSON:** a standard text format for structured data, e.g. `{"title": "Fix your résumé"}`. We ask the AI to reply in JSON so the app can read it reliably.
- **Schema / validation:** the exact shape the JSON must have. Validation checks the reply matches that shape before we use it.
- **Timeout:** the maximum time we wait for the AI (8 seconds) before giving up.
- **Fallback:** what happens when the AI can't be used. The rule-based text is shown instead.

---

## 2. Base missions (the starting journey)

Created for every user at onboarding. Stage 1 is `available`; Stages 2–5 are `locked`.

| Key | Stage | Title | Evidence | Target | Difficulty | Built-in tip (used when AI is off) |
|---|---|---|---|---|---|---|
| S1_UPLOAD_RESUME | 1 Foundation | Upload your résumé | link | 1 | 1 | Share a Google Drive or OneDrive link set to "anyone with the link can view". |
| S1_RESUME_FEEDBACK | 1 Foundation | Get résumé feedback from your squad | approval | 1 | 2 | Ask a squadmate for 3 concrete edits, not "looks good". |
| S1_UPDATE_LINKEDIN | 1 Foundation | Update your LinkedIn | link | 1 | 1 | Match your headline to your target role and add your program. |
| S2_COFFEE_CHATS_3 | 2 Network | Log 3 coffee chats | log_count (coffee_chat) | 3 | 2 | After each chat, jot down one thing they said that stuck with you. You'll want it for your follow-up note, and it makes your next ask feel personal. |
| S3_APPLICATIONS_10 | 3 Apply | Log 10 applications | log_count (application) | 10 | 2 | Tailor the top third of your résumé to each posting's keywords. |
| S4_MOCK_INTERVIEW | 4 Interview | Mock Interview Quest | approval | 1 | 2 | Send your squadmate the role and a link so they can ask questions that actually fit it. |
| S4_REAL_INTERVIEW | 4 Interview | Land your first real interview | log_count (interview) | 1 | 3 | Write down the questions while they're fresh. |
| S5_LOG_OUTCOME | 5 Offer | Get an offer or final decision | approval (squadmate sees the offer/decision email) | 1 | 3 | Ask for the offer in writing and the decision deadline. |

S4_MOCK_INTERVIEW is first in Stage 4. Its reviewer receives an interview brief and nine static questions, then completes the review by submitting private feedback. Completing the mock unlocks S4_REAL_INTERVIEW, which counts one real interview logged in that membership. S5_LOG_OUTCOME still uses squad approval. Logging interviews and offers in the Log tab feeds stats and recommendation rules.

**Stage unlock rules:** Stage 1 starts open. Completing all Stage 1 base missions unlocks Stage 2. While Stage 2 is open, 2 saved coffee chats unlock Stage 3. Once Stage 3 is open, 1 saved application unlocks Stage 4. An earlier saved application counts immediately when Stage 3 opens. Completing all Stage 4 base missions unlocks Stage 5.

Saved log thresholds are configured in `src/game/stageUnlocks.ts`. Opening a stage makes its locked base missions available and advances `membership_progress.current_stage` for the selected squad. The app catches up each membership on load using only its attributed logs. Deleting logs after an unlock leaves the stage open. The coffee-chat and application missions use their own completion targets and XP.

**How log_count progress is counted:**
- **Base missions** count saved entries of the required kind. Applications count once per trimmed, case-insensitive company and role. Coffee chats count once per matching person and company. A tailored application pair counts toward the tailoring goal if any saved record in the pair has a nonblank note.
- **Log 10 applications** also requires nonblank tailoring notes on at least 3 distinct applications. Adding a note to an existing application counts. Previously completed missions remain complete.
- Coffee chats dated after the phone’s local today are excluded from current mission progress. The Add coffee chat form prevents new future-dated chats.
- **Recommended missions** count only entries created **after the mission was created** (`entry.created_at ≥ mission.created_at`). "Log 2 more coffee chats" means 2 new ones, not old ones. No new database column is needed.
- `offer` counts applications whose status is `offer` (topic 2, section 4.6). No base mission uses it now, but it's kept for future templates.

---

## 3. Inputs: the `UserStats` object

Before the rules run, the app builds this object from the database:

```ts
type UserStats = {
  totalApplications: number;
  responses: number;              // applications with status ≠ 'applied'
  responseRate: number;           // responses / totalApplications (0 if no applications)
  applicationsThisWeek: number;   // applied_on ≥ this Monday
  interviews: number;             // real interviews logged
  offers: number;                 // applications with status 'offer'
  coffeeChats: number;
  currentStage: 1 | 2 | 3 | 4 | 5;
  weeklyHours: number;            // from onboarding
  targetRole: string;
  daysToTarget: number;           // target_date − today (can be negative)
};
```

---

## 4. Recommendation rules (exact)

Checked **in this priority order**. A rule "fires" when its condition is true.

| ID | Condition (all must be true) | Missions created | Reason line shown to user |
|---|---|---|---|
| **R1 Low response** | totalApplications ≥ 15 **and** responseRate < 0.10 | `REC_REWORK_RESUME` + `REC_GET_REFERRALS` | "Response rate {rate}% from {n} applications – below 10%." |
| **R2 Interviews, no offers** | interviews ≥ 3 **and** offers = 0 | `REC_PRACTICE_BEHAVIORAL` + `REC_PRACTICE_CASE` | "{n} interviews, no offer yet – time to sharpen interview skills." |
| **R3 Low networking** | coffeeChats < 2 **and** (currentStage ≥ 2 **or** totalApplications ≥ 5) | `REC_NETWORK_SPRINT` | "Only {n} coffee chats logged – referrals come from conversations." |
| **R4 Behind weekly pace** | currentStage ≥ 3 **and** applicationsThisWeek < weeklyPace (see below) | `REC_APPLICATION_PUSH` | "{n} applications this week; your pace is {pace}." |
| **R5 On track → level up** | totalApplications ≥ 15 **and** responseRate ≥ 0.10 **and** R1–R4 did not fire | `REC_STRETCH_ROLES` | "You're on track at {rate}% response rate – aim higher." |

- **weeklyPace** = `max(3, round(weeklyHours / 2))`. The assumption is one application takes about 2 hours, so someone with 8 hours per week should send 4 a week.
- R3 needs the extra condition: without it, a brand-new user at Stage 1 with 0 chats would immediately see "Networking sprint", which feels like nagging.
- Percentages are shown rounded to whole numbers.

### Recommendation mission templates

| Key | Title | Evidence | Target | Difficulty | Built-in tip |
|---|---|---|---|---|---|
| REC_REWORK_RESUME | Rework your résumé | approval (attach new résumé link) | 1 | 2 | Put measurable results in your top 3 bullets. |
| REC_GET_REFERRALS | Get 2 referrals | approval (squadmate checks the referral messages) **or** 2 Shared job leads referrals | 1 | 3 | Ask people you've had coffee chats with first. |
| REC_PRACTICE_BEHAVIORAL | Practice 3 behavioral questions with your squad | approval | 1 | 2 | Prepare one story each for conflict, failure and leadership. |
| REC_PRACTICE_CASE | Run a case/product-sense mock | approval | 1 | 3 | Say your structure out loud before diving in. |
| REC_NETWORK_SPRINT | Networking sprint: 2 more coffee chats | log_count (coffee_chat) | 2 | 2 | Send 5 short messages to get 2 replies. |
| REC_APPLICATION_PUSH | Application push: 5 more this week | log_count (application) | 5 | 2 | Batch 5 similar roles in one sitting to save tailoring time. |
| REC_STRETCH_ROLES | Apply to 3 stretch roles | log_count (application) | 3 | 3 | Pick roles one level above your target. 60% match is enough to apply. |

**REC_GET_REFERRALS has two independent proof paths**, either one completes it (docs/02 §4.15): the original squadmate-approval flow above, or Shared job leads (docs/03 Squad tab) — once a squadmate marks 2 referrals for you, counting only referrals received at/after this mission's own creation (the same "recommended missions count only entries created after the mission was created" rule, below). The second path never needs a squadmate to open a review; it completes automatically the next time the app checks.

### Guard rails (so recommendations don't pile up)

1. **No duplicates:** don't create a template if the user already has an uncompleted mission with the same key.
2. **Cooldown:** don't re-create a template that was completed in the last 7 days.
3. **Cap:** at most **3** uncompleted recommended missions at once. Higher-priority rules fill the slots first.
4. Recommendations are never deleted automatically. If the condition stops being true (e.g. response rate improves), the mission stays until done. That's simpler, and it rewards finishing.

   Its **reason line** is kept honest instead, on every engine run, for every uncompleted recommended mission:
   - New recommendations store the creating rule (R1–R5) in `user_missions.rule_id`. Base missions leave it null. For older uncompleted recommendations without a rule ID, the engine looks up the rule by `template_key` and backfills `rule_id` even if the reason does not change. Completed missions are left alone.
   - If that rule **still fires**, the mission's `reason` is replaced with the current numbers (same wording as the "Reason line shown to user" column above, recomputed).
   - If the rule **no longer fires**, `reason` is frozen **exactly once**, as `"Recommended <short date>: <original reason, in past tense>"` — e.g. `"Recommended Jun 15: Response rate was 6% from 18 applications, below 10%."`. An already-frozen reason (one that already starts with `"Recommended "`) is left untouched on later runs, so the freeze date doesn't keep moving.
   - If a frozen mission's rule starts firing again later (e.g. the response rate drops back below 10%), its reason resumes live updates.

---

## 5. When the engine runs

The function is pure:

```ts
function recommend(stats: UserStats, existing: UserMission[], now: Date): Recommendation[]

type Recommendation = {
  templateKey: string;
  ruleId: 'R1' | 'R2' | 'R3' | 'R4' | 'R5';
  reason: string;          // already filled in, e.g. "Response rate 6% from 18 applications – below 10%."
};
```

The app calls it and saves any results as new `user_missions` rows (`source = 'recommended'`, `status = 'available'`) after:
- onboarding is saved
- any log entry is added, edited or deleted (including application status changes)
- any mission is completed
- "Load sample history" finishes
- the app comes to the foreground (cheap, catches anything missed)
- the Journey tab gains focus (refreshes reasons against the latest stats)

---

## 6. AI layer

### 6.1 What the AI does and doesn't do
- **Does:** writes a personalized title (≤ 60 characters) and tip (≤ 160 characters) for missions the rules already created.
- **Doesn't:** invent missions, change targets, XP or evidence type, or see names, emails, company names or résumé contents. Only role, stage, numbers and the mission list are sent. That keeps it private, and it means a strange AI reply can't break the game.

### 6.2 When it's called
- **One call per batch**, not per mission. For example, all new recommendations from one engine run, or all missions of a stage when it unlocks.
- Results are **saved** into `user_missions.ai_title` / `ai_tip`, so each mission is personalized once and never re-requested. That keeps us far inside free-tier limits.
- Not called if: AI toggle is off, no API key, or no internet.

### 6.3 Provider interface

```ts
interface AIProvider {
  name: 'gemini' | 'openai' | 'claude' | 'none';
  isConfigured(): boolean;     // key present?
  personalize(input: PersonalizeInput): Promise<PersonalizeOutput>;  // throws on any failure
}

type PersonalizeInput = {
  targetRole: string;
  currentStage: number;
  daysToTarget: number;
  weeklyHours: number;
  stats: { totalApplications: number; responseRatePct: number; interviews: number; offers: number; coffeeChats: number };
  missions: { id: string; templateKey: string; title: string; description: string; reason?: string }[];
};

type PersonalizeOutput = {
  missions: { id: string; title: string; tip: string }[];
};
```

`OpenAICompatibleProvider` sends a standard "chat completions" request to `EXPO_PUBLIC_AI_BASE_URL`. Gemini, OpenAI and Groq all accept this format. Plain `fetch` is used, with no AI SDK library, which keeps dependencies minimal.

### 6.4 The prompt

**System message** (sets the AI's role and rules):

```
You are a supportive recruiting coach inside a gamified job-search app for graduate students.
You rewrite mission titles and give one practical tip per mission.
Rules:
- Keep each mission's meaning and target number exactly the same.
- title: max 60 characters, energetic, game-like, no emojis.
- tip: max 160 characters, specific and actionable for the user's target role.
- Suggest tools only when they fit the role and mission. For Other or an empty role, use the job description as a guide.
- Use the user's numbers when helpful (e.g. response rate).
- Reply with ONLY valid JSON matching the schema. No markdown, no extra text.
Schema: {"missions":[{"id":"string","title":"string","tip":"string"}]}
Return exactly one entry for every input mission id, using the same ids.
```

**User message** (the data, as JSON):

```json
{
  "targetRole": "Data Analyst",
  "currentStage": 3,
  "daysToTarget": 47,
  "weeklyHours": 8,
  "stats": { "totalApplications": 18, "responseRatePct": 6, "interviews": 1, "offers": 0, "coffeeChats": 1 },
  "missions": [
    { "id": "m_91", "templateKey": "REC_REWORK_RESUME", "title": "Rework your résumé",
      "description": "Revise your résumé and get a squadmate to approve it.",
      "reason": "Response rate 6% from 18 applications – below 10%." }
  ]
}
```

**Expected reply:**

```json
{
  "missions": [
    { "id": "m_91",
      "title": "Résumé Rebuild: Break the 6% Barrier",
      "tip": "Lead each bullet with a metric (SQL, dashboards, % impact). Analyst screeners skim the top third in seconds." }
  ]
}
```

### 6.5 Request settings
- `temperature: 0.7`. Temperature controls creativity: 0 = predictable, 1 = more varied.
- `max_tokens: 600`. Tokens are word pieces, so this caps the reply length (and cost).
- Ask for JSON mode (`response_format: { type: "json_object" }`). If the provider rejects that option, retry once without it. The parser below handles both.

### 6.6 Validating the reply
Applied in order. If any check fails, the whole reply is discarded and the fallback is used:
1. Extract the text from the first `{` to the last `}`. This removes markdown code fences (```json … ```) and any chatty text like "Sure! Here you go:" that some models add.
2. `JSON.parse` must succeed.
3. Must have a `missions` array.
4. Each item must have `id`, `title` and `tip` as non-empty strings, and the `id` must be one we sent.
5. Trim `title` to 60 and `tip` to 160 characters if they're longer (don't reject for length).
6. Missing ids get no AI text. Those missions just keep the rule text.

---

## 7. Fallback behavior

| Situation | What the app does | What the user sees |
|---|---|---|
| AI toggle off | Skip AI | Rule title + built-in tip. Saved AI text is hidden, not deleted, so toggling back on shows it instantly. |
| No API key | `NoAIProvider` is used | Same as above. Settings → Dev tools shows "Using built-in missions · no key configured" when `EXPO_PUBLIC_DEV_TOOLS=true`. |
| No internet | Skip AI call | Same as above. Retries on the next engine run. |
| Timeout (> 8 s) | Abort request | Rule text. Nothing blocks. |
| HTTP error (e.g. 429 rate limit, 401 bad key) | Log to console, don't retry immediately | Rule text. A bad key shows a hint in Settings. |
| Invalid JSON / failed validation | Discard reply | Rule text. |

Missions appear immediately with rule text. When enabled, saved AI titles and tips for general missions replace their built-in copy when available. Résumé feedback, LinkedIn, applications and interview practice recommendations can show built-in tips based on the onboarding role. The two Stage 4 missions always use their own catalog tips, including when AI is enabled. Data Analyst examples focus on dashboards and metrics, Data Scientist on models and validation, and Product Analyst on experiments and product decisions. Other or a missing role uses guidance based on the job description. The three-coffee-chat mission always shows its catalog tip, even when its title is personalized. The ✨ tag appears on each displayed AI field.

---

## 8. Test cases (the coding agent writes these as unit tests)

| # | Stats (only fields that matter) | Existing missions | Expected recommendations |
|---|---|---|---|
| T1 | apps 0, chats 0, stage 1 | base only | none |
| T2 | apps 18, responses 1 (6%), chats 4, stage 3, appsThisWeek 5, weeklyHours 8 | base | R1 → REWORK_RESUME, GET_REFERRALS |
| T3 | apps 18, 6%, chats 1, stage 3 | base | R1 (2 missions) + R3 NETWORK_SPRINT = 3 (cap reached) |
| T4 | interviews 3, offers 0, apps 12, 25%, chats 5, stage 4, appsThisWeek 5, weeklyHours 8 | base | R2 → PRACTICE_BEHAVIORAL, PRACTICE_CASE |
| T5 | apps 5, chats 0, stage 2 | base | R3 → NETWORK_SPRINT |
| T6 | stage 3, weeklyHours 8 (pace 4), appsThisWeek 1, apps 8, chats 3 | base | R4 → APPLICATION_PUSH |
| T7 | apps 20, 15%, chats 4, stage 3, appsThisWeek 5, weeklyHours 8 | base | R5 → STRETCH_ROLES |
| T8 | same as T2 | REWORK_RESUME already available | only GET_REFERRALS (no duplicate) |
| T9 | same as T2 | REWORK_RESUME completed 2 days ago | only GET_REFERRALS (cooldown) |
| T10 | AI reply `"Sure! ```json {…}```"` | — | extra text and fences removed, parsed OK |
| T11 | AI reply `{"missions":[{"id":"unknown"…}]}` | — | discarded → rule text |

# 01 – Architecture Overview: Recruiting Quest

Status: DRAFT for review (Round 1, topic 1 of 8)

---

## 1. Decisions that changed from the original brief

| # | Brief said | Now | Why |
|---|---|---|---|
| D1 | Data on the device (SQLite), no server, simulated squad | **Supabase** (free cloud backend) for accounts, data and live sync between phones | Two real phones have to see each other's data. SQLite lives on one phone only, so it can't do that. |
| D2 | Simulated squad members | **Real squad members**: a second phone joins with an invite code. Optional "bot" members fill the squad up to 4. | You'll demo with two phones, and the confirmation feature only makes sense between two people. |
| D3 | Claude or OpenAI API | **Free Google Gemini API key** for now, behind an "OpenAI-compatible" provider. You can switch to OpenAI later by editing the config only. | Claude and OpenAI have no free API tier, and Gemini does. |
| D4 | Android APK for the professor | **Dropped** | The demo phone is an iPhone, and an APK only runs on Android. |
| D5 | Full feature list | **Cut to fit 8 hours** (see section 8) | Time. |

**Glossary**
- **Backend:** the part of an app that runs on a server rather than the phone. It stores shared data and lets phones talk to each other.
- **Supabase:** a free hosted backend. It gives you a Postgres (SQL) database, user sign-up/login ("Auth"), and "Realtime", which pushes database changes to every connected phone instantly. You don't write or run any server code yourself.
- **ChatGPT Pro vs API key:** a ChatGPT Pro subscription covers the ChatGPT app and Codex, so you can use it to *build* this app. It does **not** give you an API key the app can call. An OpenAI API key comes from platform.openai.com and is billed separately to whoever owns the key.

---

## 2. Big picture (one paragraph)

Each phone runs the same Expo app inside **Expo Go**. When a user signs up, Supabase Auth creates their account. Everything else (profile, squad, missions, applications, coffee chats, XP) is stored in the Supabase database. Users only read and write data their squad is allowed to see. When one phone changes something, like logging an application or confirming a squadmate's mission, Supabase Realtime tells the other phone within about a second, and its screen updates. Recommending missions happens **on the phone**. A rule engine picks missions from the user's real numbers. Then the AI, if a key is set and the phone is online, rewrites the wording to feel personal. If the AI is missing, slow, or fails, the rule text is shown as-is, so the app never waits on the AI.

---

## 3. Component diagram

```mermaid
flowchart TB
  subgraph Phone["📱 Each phone (Expo Go)"]
    UI["Screens<br/>(Expo Router)"]
    State["App state + hooks<br/>(React Context)"]
    subgraph Services["Services (plain TypeScript)"]
      Repo["Data repository<br/>(all DB reads/writes)"]
      RT["Realtime listener"]
      Engine["Mission engine<br/>(rules)"]
      Gami["Gamification<br/>(XP, levels, streaks, badges)"]
      AI["AI provider interface"]
    end
    UI --> State --> Repo
    State --> Engine
    State --> Gami
    Engine --> AI
    RT --> State
  end

  subgraph AIProviders["AI providers (pick one in config)"]
    Gem["Gemini (free key)<br/>OpenAI-compatible"]
    OAI["OpenAI (later)<br/>same code, new URL+key"]
    Cl["Claude (optional)"]
    None["None → rules only"]
  end
  AI --> Gem & OAI & Cl & None

  subgraph Supabase["☁️ Supabase (free tier)"]
    Auth["Auth<br/>(email + password)"]
    DB["Postgres DB<br/>+ Row Level Security"]
    Live["Realtime<br/>(push changes)"]
  end
  Repo --> Auth
  Repo --> DB
  DB --> Live --> RT
```

---

## 4. The components, one at a time

### 4.1 Screens (UI layer)
- Built with **Expo Router**. It's "file-based routing": each file in the `app/` folder becomes a screen. That keeps navigation easy to see and explain.
- Screens only display data and react to taps. They never talk to Supabase or the AI directly. They call hooks and services instead.
- Theme: Light, Dark, and System appearances share the **UT burnt orange (#BF5700)** accent. Settings stores the choice on the device. System follows the device’s appearance.

### 4.2 App state (React Context + hooks)
- **State** is the data the screen is currently showing.
- **React Context** is a built-in React feature that shares that data across all screens, so there's no extra library.
- A few hooks such as `useProfile()`, `useSquad()` and `useMissions()` load data through the repository and refresh when the Realtime listener reports a change.

### 4.3 Data repository
- One file per data area (for example `missionsRepo.ts`) holds **every** database call.
- Why: if you ever change the backend, you only change these files. It also gives the coding agent one obvious place to look.

### 4.4 Realtime listener
- Subscribes to changes on the tables the squad shares: activity feed, confirmation requests, and members' weekly progress.
- When a change arrives, the listener tells the hooks to reload. That's what produces the "wow" moment in the demo: Phone A asks for confirmation, Phone B gets a pop-up, Phone B taps Confirm, and Phone A gets its XP.

### 4.5 Mission engine (rules, on the phone)
- **Input:** the user's real numbers (applications, responses, interviews, offers, coffee chats, current stage).
- **Output:** a short list of recommended missions, each with a **reason** (for example "Response rate 6% < 10%").
- This is pure TypeScript with no internet needed, and it's fully testable. The exact rules come in topic 4.

### 4.6 AI provider interface
- An **interface** is a contract: "anything that has a `generateMissionText(input)` function returning this JSON shape counts as a provider." Swapping providers is a config change, not a code change.
- Implementations:
  1. `OpenAICompatibleProvider`: one piece of code that works with **Gemini** (free) today and **OpenAI** later. Only the base URL, key and model name change. Groq works too.
  2. `ClaudeProvider`: optional, if you get a Claude key.
  3. `NoAIProvider`: returns the rule text unchanged. It's the default, and it's what runs when there's no key.
- **Safety rules:** 8-second timeout, the response must match the expected JSON shape, and any error falls back to the rule text silently. The UI shows the rule text first and swaps in the AI text when it arrives.
- A settings toggle turns AI on or off **live**, so you can show the fallback during the demo.

### 4.7 Gamification
- Pure functions: given a completed mission, return XP earned, new level, streak update and any badges unlocked. The results are saved as rows (`xp_events`, `user_badges`) so squadmates can see them. The numbers come in topic 5.

### 4.8 Supabase
- **Auth:** email and password sign-up. Email confirmation will be **turned off** in Supabase settings, so a new account works immediately during the demo.
- **Database:** tables listed in topic 2.
- **Row Level Security (RLS):** database rules saying "you can only read rows from your own squad and only edit your own rows." This is what makes it safe to put the Supabase *publishable* key inside the app.
- **Realtime:** enabled only on the shared tables.
- **Storage (first "Should" item):** for photo evidence, if time allows. Until then, files are shared as **links** (Google Drive or OneDrive share links).

---

## 5. Three key flows

**A. Sign up and join a squad**
1. Phone A signs up, onboards (name, role, target date, hours per week), and taps **Create squad**. It gets a 6-character invite code.
2. Phone B signs up, onboards, and taps **Join squad** with that code.
3. Both phones now see each other on the Squad screen.

**B. Complete a mission with evidence**
1. User opens a mission, submits evidence (link, number/log entry, or squad confirmation).
2. The app saves the evidence and marks the mission complete.
3. Gamification awards XP and badges, and the app writes an activity-feed item.
4. Realtime pushes the feed item to squadmates.

**C. Squad approval (the two-phone moment)**
1. Phone A opens, for example, "Get résumé feedback", pastes the résumé link and taps **Ask squad to confirm**. This creates a `confirmation_request` with status `pending`, and the mission shows "⏳ Waiting for approval".
2. Realtime pushes it to Phone B, which shows a banner: "Sai asks you to confirm: Résumé feedback". The attached link can be tapped to open it.
3. Phone B taps **Approve** or **Reject** and can add an optional comment (for example "Add metrics to bullet 2").
4. Phone A receives the change:
   - **Approved:** the mission is completed, an XP animation plays, and the feed shows "Priya approved Sai's résumé feedback ✅".
   - **Rejected:** the mission goes back to "available" and shows the comment.
   - If Phone A's app was closed, it checks for answered requests the next time it opens.

**Evidence per mission (no photos needed)**

| Mission | Evidence | Approved by |
|---|---|---|
| Upload résumé | Résumé share link | Automatic (link must start with `https://`) |
| Get résumé feedback | Squad approval + résumé link | Squadmate |
| Update LinkedIn | LinkedIn profile link | Automatic |
| Log 3 coffee chats | Log entries (name, company, date) | Automatic |
| Log 10 applications | Log entries (company, role, job link, date) | Automatic |
| Mock interview | Squad approval | Squadmate who did the interview |
| Log real interviews / offers | Log entries | Automatic |

---

## 6. Configuration and secrets

All settings live in a `.env` file. It's never committed to Git. A `.env.example` file with blank values is committed instead.

```
EXPO_PUBLIC_SUPABASE_URL=...
EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...   # safe in app because of RLS
EXPO_PUBLIC_AI_PROVIDER=gemini             # gemini | openai | claude | none
EXPO_PUBLIC_AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
EXPO_PUBLIC_AI_MODEL=<a current Gemini Flash model>
EXPO_PUBLIC_AI_API_KEY=...                 # ⚠ visible to anyone with the app
EXPO_PUBLIC_DEV_TOOLS=true                 # shows testing shortcuts; set false before the demo
```

**Security trade-off:** anything starting with `EXPO_PUBLIC_` gets baked into the app. That's fine for a private class demo with a free key. A real app would move the AI call to a server, such as a Supabase Edge Function, so the key never reaches the phone. We'll note this in the risks section rather than build it. Also, free-tier Gemini may use your prompts to improve Google's models, so we only send role, numbers and stage, never names or résumé text.

---

## 7. Running it on two phones (iPhone constraint)

- On a physical iPhone, Expo Go from the App Store supports **only one Expo SDK version**: the newest one Expo has released to the store. Our project must match it exactly.
- **Rule for Step 1:** create the project, then check the SDK version Expo Go shows on your iPhone. If they don't match, change the project's SDK to the version on your phone.
- **Before demo day:** turn off automatic App Store updates on **both** phones, so an Expo Go update can't break the demo overnight.
- Campus Wi-Fi often blocks phones from reaching your laptop. If scanning the QR code fails, start with `npx expo start --tunnel`. "Tunnel" sends the connection over the internet instead of local Wi-Fi.
- **The demo needs internet**, because Supabase is in the cloud. Backup plan: use a phone hotspot. The AI fallback still works offline, but logging in and syncing don't.
- Supabase free projects pause after a period of no activity. Open the app or the dashboard the day before the demo.

---

## 8. Scope for 8 hours

| Priority | Feature |
|---|---|
| **Must (demo-ready)** | Sign up/login · onboarding · create/join squad with code · journey map (5 stages, locked/available/done) · missions with evidence: link, log entry, squad approval (**approve/reject + comment**) · logging applications and coffee chats · rule-based recommendations with "why" · AI wording with fallback and toggle · XP, levels, **daily and weekly streaks**, 5 badges · squad screen with weekly raid goal and live activity feed · dashboard with stat tiles · "Load sample history" button |
| **Must – review integrity** | Reviewer **assigned** by the app (rotating) · approval **checklist** + required comment · reviewer name shown on every approval · XP weighted by how strongly a mission is verified · link domain check (e.g. LinkedIn link must be linkedin.com) |
| **Should (if time, in this order)** | 1. **Photo evidence** (photo picker + Supabase Storage) · 2. **Challenge an approval** (flag + comment) · 3. one simple XP-over-time chart · 4. 2 bot squad members to fill a squad of 4 |
| **Future (documented only)** | AI pre-check of uploaded evidence · mutual-approval pattern detection · reviewer reputation score · cross-squad review for high-value missions |
| **Cut** | General notifications · APK · Claude provider (the interface stays, so it's easy to add later) |

Pending squad requests can receive a private in-app nudge through Realtime. Remote delivery is optional for request nudges on credentialed development builds. The Expo Go demo uses the in-app banner and inbox.

Why weekly streaks are a Must: recruiting isn't a daily activity, so a daily streak alone punishes normal behavior. "Active 4 weeks in a row" rewards real consistency, and the sample history makes it visible in the demo. "Load sample history" moved to Must because the recommendation rules (for example "≥15 applications and <10% response rate") need data to fire during a 5-minute demo.

Rough time budget: about 1 hour of setup (Supabase project, Expo app, first run on both phones), about 6 hours across roughly 10 build steps of 30–45 minutes each, and 1 hour to polish and rehearse the demo. The detailed steps come in topic 8.

---

## 9. Course "process" angle (keep in mind for later topics)

- **Current process:** a spreadsheet or nothing, self-reported to-dos, invisible progress, recruiting alone.
- **New process:** missions backed by proof, rules that react to real response rates, and squad accountability with live confirmation.
- Metrics come straight from the database: missions completed, applications per week, response rate, and streak length.

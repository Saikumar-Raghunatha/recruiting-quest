# 07 – Folder / Project Structure: Recruiting Quest

Status: DRAFT for review (Round 1, topic 7 of 8)

---

## 1. Terms used in this document

- **Repo (repository):** the project folder tracked by Git and pushed to GitHub.
- **Dependency / package:** a library someone else wrote that our app installs from npm, the public JavaScript package registry.
- **`npx expo install <pkg>`:** installs a package **at the version that matches our Expo SDK**. Always use this instead of `npm install` for app libraries, because it avoids version conflicts.
- **Dev dependency:** a package used only while developing (e.g. for tests), not inside the app.
- **Layer:** a group of files with one job. A file may only import from layers **below** it (section 3).

---

## 2. Full tree

```
recruiting-quest/
├── AGENTS.md                ← project rules for any coding agent (identical to CLAUDE.md)
├── CLAUDE.md                ← same content as AGENTS.md
├── PROGRESS.md              ← updated after every build step
├── README.md                ← how to run the app (for teammates/professor)
├── .env                     ← real secrets — NEVER committed (in .gitignore)
├── .env.example             ← same keys, blank values — committed
├── .gitignore
├── app.json                 ← Expo config (name, icon, system appearance)
├── app.config.js            ← Shared palette tokens for native accent, icon and splash
├── package.json
├── tsconfig.json
│
├── docs/                    ← all design documents (topics 1–8 + Round 2)
│   ├── 01-architecture.md
│   ├── 02-data-model.md
│   ├── 03-screens-navigation.md
│   ├── 04-mission-engine.md
│   ├── 05-gamification.md
│   ├── 06-sample-data.md
│   ├── 07-project-structure.md
│   ├── 08-build-plan.md
│   ├── 09-risks.md
│   └── 10-agent-prompts.md
│
├── supabase/
│   └── schema.sql           ← tables + RLS + join_squad() + realtime; pasted into Supabase once
│
├── app/                     ← SCREENS ONLY (Expo Router: file = screen)
│   ├── _layout.tsx          ← providers, launch gate, global overlays
│   ├── (auth)/welcome.tsx · sign-up.tsx · log-in.tsx
│   ├── (setup)/onboarding.tsx · squad-setup.tsx
│   ├── (tabs)/_layout.tsx   ← bottom tab bar
│   ├── (tabs)/journey.tsx · log.tsx · squad.tsx · stats.tsx · me.tsx
│   ├── mission/[id].tsx
│   ├── review/[requestId].tsx
│   ├── log-entry.tsx
│   └── settings.tsx
│
└── src/
    ├── config.ts            ← reads EXPO_PUBLIC_* env values in one place
    ├── lib/
    │   └── supabase.ts      ← creates the single Supabase client
    ├── theme/
    │   ├── ThemeProvider.tsx ← active palette, local fonts, and theme-aware styles
    │   ├── preference.ts    ← preference and system appearance resolution
    │   └── index.ts         ← palettes, spacing, typography, and radii
    ├── components/          ← reusable UI pieces, no data fetching
    │   ├── Button.tsx · TextField.tsx · Card.tsx · Chip.tsx · EmptyState.tsx
    │   ├── AccessiblePressable.tsx · AccessibleSwitch.tsx
    │   ├── HeaderBar.tsx    ← level, XP bar, streaks
    │   ├── MissionNode.tsx · StageIsland.tsx
    │   ├── StatTile.tsx · ProgressBar.tsx
    │   ├── ApprovalBanner.tsx
    │   └── RewardOverlay.tsx
    ├── context/
    │   ├── AuthContext.tsx  ← session, sign up / in / out
    │   ├── GameContext.tsx  ← profile, missions, stats, processEvent()
    │   └── SquadContext.tsx ← squad, members, feed, approvals + Realtime subscriptions
    ├── repo/                ← EVERY Supabase call lives here
    │   ├── profilesRepo.ts · squadsRepo.ts · missionsRepo.ts
    │   ├── logsRepo.ts      ← applications, coffee chats, interviews
    │   ├── approvalsRepo.ts · feedRepo.ts · xpRepo.ts · badgesRepo.ts
    ├── game/                ← PURE game logic: no Supabase, no React → unit-tested
    │   ├── catalog.ts       ← stages, mission templates, checklists, allowed sites, badges, levels
    │   ├── stats.ts         ← builds UserStats from raw rows
    │   ├── engine.ts        ← recommend() rules R1–R5 + guard rails
    │   ├── xp.ts            ← XP per action, daily cap, levels
    │   ├── streaks.ts       ← streak update + display rules
    │   ├── badges.ts        ← newBadges()
    │   ├── reviewer.ts      ← pickReviewer()
    │   ├── links.ts         ← link/site checks
    │   ├── raid.ts          ← raid progress + payout check
    │   └── sampleData.ts    ← variant A / B generators (returns rows; repo saves them)
    ├── ai/
    │   ├── types.ts         ← AIProvider interface, PersonalizeInput/Output
    │   ├── openaiCompatible.ts ← Gemini / OpenAI / Groq via fetch
    │   ├── noAI.ts          ← fallback provider
    │   ├── parse.ts         ← extract + validate JSON reply (pure, unit-tested)
    │   └── index.ts         ← getProvider() based on config
    └── utils/
        └── dates.ts         ← local day, Monday-of-week, "N days ago", week label
```

Unit tests sit in a root-level `__tests__/` folder, next to `src/`:

```
__tests__/                   ← unit tests for src/game and src/ai/parse
├── engine.test.ts · xp.test.ts · streaks.test.ts · badges.test.ts
└── reviewer.test.ts · links.test.ts · raid.test.ts · aiParse.test.ts
```

---

## 3. Layers and import rules

```
app/ (screens)
   ↓ may use
components/  context/
   ↓              ↓
              repo/   game/   ai/
                 ↓
              lib/supabase, config, utils
```

| Rule | Why |
|---|---|
| Screens never import `repo/` or `lib/supabase` directly. They use context hooks. | One place for data logic; screens stay simple. |
| `game/` imports nothing from React, Supabase or `ai/`. | It's pure, so it can be tested fast without a phone. |
| `ai/` never imports `repo/`. It receives data and returns text. | The AI can't touch the database. |
| Components take data as props and never fetch. | Easy to reuse and preview. |

---

## 4. Dependencies (complete allowed list)

Everything beyond the default `create-expo-app` template must be on this list. The agent must ask before adding anything else.

| Package | Purpose | Install with |
|---|---|---|
| (template) expo, expo-router, react-native, @expo/vector-icons, expo-status-bar … | base app, navigation, icons | already in template |
| @supabase/supabase-js | database, auth, realtime | `npx expo install` |
| expo-sqlite | Supabase session storage on the phone, as in Supabase's current Expo quickstart | `npx expo install` |
| @react-native-community/datetimepicker | date fields | `npx expo install` |
| expo-clipboard | copy invite code | `npx expo install` |
| expo-haptics | small vibration on rewards (nice in a live demo) | `npx expo install` |
| expo-notifications | local follow-up alerts, notification taps, and opt-in native request-nudge push | `npx expo install` |
| jest-expo, jest, @types/jest (dev) | unit tests | `npx expo install -- --save-dev` |
| *Should #1 only:* expo-image-picker | photo evidence | `npx expo install` |
| *Should #3 only:* react-native-svg | hand-drawn XP line chart (no chart library) | `npx expo install` |

**Not used, on purpose:** state libraries (Redux, Zustand), UI kits, chart libraries, AI SDKs, date libraries. Built-in React, React Native and plain `fetch` cover everything here, and each extra library is another chance of an Expo version conflict.

The demo runs inside **Expo Go**, including its private in-app request nudges. Optional remote request-nudge push uses a credentialed development build with Expo project credentials.

---

## 5. Conventions

- **TypeScript strict mode** on. No `any` unless commented why.
- **File names:** components `PascalCase.tsx`, everything else `camelCase.ts`. Route files follow Expo Router (`kebab-case.tsx`).
- **Database names** are `snake_case` (e.g. `user_id`). TypeScript names are `camelCase` (e.g. `userId`). The repo layer converts between them.
- **Errors:** repo functions throw. Context catches the error and shows a friendly message (a toast or inline text). The app should never show a blank or crashed screen.
- **Styling:** Use `createThemedStyles` for palette-dependent style sheets, `useAppTheme` for runtime color props, and tokens from `theme/index.ts`.
- **Controls:** Use `AccessiblePressable` for custom tappable actions and `AccessibleSwitch` for labeled toggles. Custom targets are at least 44 points in both dimensions. Use `disabledReason` for a blocked button so the reason appears below it and is available to assistive technology. Use palette tokens for focused, disabled, and normal states.
- **Commands:**
  - `npx expo start` (add `--tunnel` if the phone can't connect)
  - `npm test` (unit tests)
  - `npx tsc --noEmit` (type check: finds type errors without building)
  - `npx expo-doctor` (checks package versions match the SDK)

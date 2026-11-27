# AGENTS.md – Project Instructions for Coding Agents

> This file and `CLAUDE.md` are **identical**. If you change one, copy the change to the other.

## 1. What this project is
**Recruiting Quest** is a gamified recruiting app for graduate students, built for a **live class demo** on two phones (an iPhone plus a second phone). Users complete recruiting missions by submitting **proof** (links, logged entries, squad approval), earn XP, levels, streaks and badges, and work in **squads** that sync live between phones.

It will not be published to any app store.

## 2. Read before doing anything
1. `PROGRESS.md`: what is done, what is next, known issues.
2. The docs for the current step (`docs/08-build-plan.md` lists them):

| File | Contents |
|---|---|
| docs/01-architecture.md | components, flows, config, scope (Must / Should / Future) |
| docs/02-data-model.md | tables, columns, RLS rules |
| docs/03-screens-navigation.md | every screen, routes, the demo script |
| docs/04-mission-engine.md | base missions, rules R1–R5, AI prompt + JSON, fallback, tests |
| docs/05-gamification.md | XP, levels, streaks, badges, reviewer rotation, raid, tests |
| docs/06-sample-data.md | sample history variants A/B, reset |
| docs/07-project-structure.md | folder tree, layers, **allowed dependencies**, conventions |
| docs/08-build-plan.md | Steps 0–12 with acceptance criteria |

**The docs are the source of truth.** If the docs and your own idea differ, follow the docs. If the docs contradict each other or are missing something you need, **stop and ask the user**. Don't guess.

## 3. Stack
- **Expo** (React Native) + **TypeScript (strict)** + **Expo Router**, run on phones through **Expo Go**.
- **Supabase** for auth (email/password), the Postgres database with Row Level Security, and Realtime.
- **AI:** an OpenAI-compatible chat-completions endpoint called with plain `fetch` (Gemini free tier by default). The rule-based fallback must always work.
- **Tests:** Jest via `jest-expo`, for the pure logic in `src/game/` and `src/ai/parse.ts`.

## 4. Golden rules
1. **One step at a time.** Do only the step the user asked for. Don't start the next step or add features from later steps.
2. **No unrequested dependencies.** Only the packages listed in `docs/07-project-structure.md` §4. Install app packages with `npx expo install <pkg>`, never plain `npm install`. Ask before adding anything else.
3. **Never change the Expo SDK version** unless the user asks. The SDK must match the Expo Go app on the user's iPhone (see PROGRESS.md → Environment).
4. **Respect the layers** (docs/07 §3): screens never call Supabase directly; `src/game/` is pure (no React, Supabase or AI imports); `src/ai/` never touches the database.
5. **Never block the UI on the AI.** Show rule-based text first, use an 8-second timeout, and any AI failure falls back silently.
6. **Never commit secrets.** `.env` stays in `.gitignore`. Only `.env.example` (blank values) is committed. Never print key values in chat or logs.
7. **No crashes during a demo.** Every database or network call has error handling and a friendly message. No unhandled promise rejections.
8. **Keep it explainable.** Prefer simple, readable code over clever code. A student team must be able to explain every file. Add a one-line comment at the top of each file saying what it does.
9. **Don't change the database schema silently.** If a step needs a schema change, update `supabase/schema.sql` **and** `docs/02-data-model.md`, and tell the user the exact SQL to run in the Supabase SQL editor.

## 5. Definition of done (every step)
A step is done only when **all** of these are true:
1. `npx tsc --noEmit` reports **0 errors**.
2. `npm test` passes (once tests exist, from Step 4 on).
3. `npx expo-doctor` reports no dependency version problems (run it after installing anything).
4. You have listed for the user the **exact phone checks** from the step's acceptance criteria in docs/08.
5. `PROGRESS.md` is updated (template in that file).
6. A Git commit is made:
   ```
   git add -A
   git commit -m "Step N: <short summary>"
   ```
   Commit only when 1–3 pass. If something is unfinished, commit anyway with `WIP Step N: …` and record it under Known issues.

## 6. Commands
| Task | Command |
|---|---|
| Start dev server | `npx expo start` (if the phone can't connect: `npx expo start --tunnel`) |
| Clear cache + start | `npx expo start -c` |
| Type check | `npx tsc --noEmit` |
| Unit tests | `npm test` |
| Check package versions | `npx expo-doctor` |
| Install an app package | `npx expo install <package>` |

## 7. Conventions
- Components `PascalCase.tsx`; other files `camelCase.ts`; route files follow Expo Router.
- Database columns `snake_case`, TypeScript `camelCase`; the repo layer converts between them.
- Colors, spacing and font sizes come only from `src/theme/index.ts`. Accent color = UT burnt orange `#BF5700` on a dark background.
- Dates use the phone's **local** calendar day; weeks start **Monday** (`src/utils/dates.ts`).
- Testing shortcuts go in the **Dev tools** section (Me tab), visible only when `EXPO_PUBLIC_DEV_TOOLS=true`.

## 8. When to stop and ask the user
- A doc is unclear or contradicts another doc.
- You need a package, a schema change or an SDK change not covered by the docs.
- Something requires the user's accounts (Supabase dashboard, API keys, GitHub).
- A fix would mean rewriting work from an earlier step.
- The same error persists after 2 serious attempts. Explain what you tried.

## 9. Tool-agnostic
This project may switch between coding agents (e.g. Claude Code → ChatGPT Codex). Everything an agent needs is in this file, `PROGRESS.md` and `docs/`. Keep PROGRESS.md accurate enough that a brand-new agent could continue from it alone.

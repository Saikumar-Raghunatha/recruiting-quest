# 09 – Risks and Mitigations: Recruiting Quest

Ordered by how likely each risk is to hurt the demo. "Owner" = who acts: **You** (Sai) or **Agent** (the coding agent).

## 1. Risk table

| # | Risk | What it looks like | Mitigation | Owner |
|---|---|---|---|---|
| R1 | **Expo Go / SDK mismatch on iPhone** | QR scan shows "Project is incompatible with this version of Expo Go" | Build on the SDK that Expo Go on *your* iPhone supports (Step 1). **Turn off automatic App Store updates on both phones now** (Settings → App Store → App Updates off) so Expo Go can't change before the demo. Never let the agent upgrade the SDK. | You + Agent |
| R2 | **Campus Wi-Fi blocks phone ↔ laptop** | Phone spins forever after scanning the QR code | Use `npx expo start --tunnel` (connection goes through the internet). Backup: put the laptop and both phones on your phone's hotspot. | You |
| R3 | **No internet in the classroom** | Login/sync fails | Supabase needs internet, so carry a hotspot. The AI fallback works offline, but accounts and sync don't. Be honest about it if asked: "accounts and sync need a connection; the coaching works offline." | You |
| R4 | **Supabase free project paused** | Every call fails, "project paused" in the dashboard | Free projects pause after a period of inactivity. Open the dashboard and use the app the **day before** and **morning of** the demo. | You |
| R5 | **Live sign-up fails** (email rule, typo, slow network) | Error on the Sign up screen in front of the class | Turn off "Confirm email" in Supabase (Step 0). Prepare **two backup accounts** in one squad with sample history loaded (docs/06 §10). If sign-up fails, say "here's one I made earlier" and log in. | You |
| R6 | **Realtime event missed** | Phone B doesn't show the approval banner | The app re-fetches when it returns to the foreground (Step 7), so switching apps briefly and coming back fixes it. During the demo, keep both phones awake and on the app. Pull-to-refresh on the Squad tab is the manual backup. | Agent (build), You (demo) |
| R7 | **Running out of AI coding credits mid-build** | Claude Code stops partway through a step | Commit after every step (AGENTS.md rule). Use the **handover prompt** (docs/10) in Codex. Everything needed is in AGENTS.md + PROGRESS.md + docs/. If a step was half-done, the new agent finds it via `git status` and the WIP note. | You |
| R8 | **8 hours isn't enough** | Behind schedule at Step 7 | Plan is ~9 h; use the cut line in docs/08 §4. Do Step 0 tonight. Never cut Steps 2, 3, 7, 12. | You |
| R9 | **AI key exposed** | Anyone with the app bundle could read `EXPO_PUBLIC_AI_API_KEY` | Acceptable for a private demo with a **free** Gemini key. Don't use a paid key you can't afford to lose; delete or rotate the key after the course. The real fix (documented, not built) is to move AI calls to a server, e.g. a Supabase Edge Function. Mention it as a known trade-off in the presentation. | You |
| R10 | **Using a friend's OpenAI key** | Their account is billed for every call; key visible in the app | Only with their explicit OK, set a low monthly spending limit on their OpenAI account, and rotate it after the demo. Note: a ChatGPT Pro subscription is **not** an API key. | You |
| R11 | **Free AI rate limit hit (HTTP 429)** | AI text doesn't appear | Already handled: falls back to rule text. One batched call per event keeps usage tiny. The live AI toggle shows the fallback on purpose anyway. | Agent |
| R12 | **AI returns odd or bad text** | Weird mission title on screen | AI only rewrites wording; validation + length trimming (docs/04 §6.6). Toggle AI off live if something looks off. | Agent |
| R13 | **Dependency version conflicts** | Red screen about native modules after an install | Only `npx expo install`; only the allowed list (docs/07 §4); run `npx expo-doctor` after every install. | Agent |
| R14 | **Agent drifts from the design** | Extra features, different folder layout, new libraries | AGENTS.md golden rules + "do ONLY Step N" in every prompt + phone checks before moving on. If it drifts, use `git` to roll back: `git restore .` (undo uncommitted changes). | You |
| R15 | **RLS too strict or too loose** | Squadmate's data invisible (too strict) or one user can edit another's rows (too loose) | Two-phone checks in Steps 3, 7, 10 test both directions. "Can't review own request" is an explicit check. | Agent + You |
| R16 | **Secrets committed to GitHub** | `.env` visible in the repo | `.env` in `.gitignore` from Step 1; Step 1 check confirms. If it ever happens: rotate the keys immediately (deleting the file from Git isn't enough). | You |
| R17 | **Dev tools visible during demo** | "Unlock all stages" button on screen | Set `EXPO_PUBLIC_DEV_TOOLS=false` and restart Expo with `-c` before the demo (Step 12 check). | You |
| R18 | **Laptop sleeps / dev server stops mid-demo** | App freezes or reloads | Plug in the laptop; macOS: Battery settings → prevent sleep while display off, or run `caffeinate -d` in a terminal. Don't close the terminal running Expo. | You |
| R19 | **Grader asks "how is this different from Habitica?"** | Weak answer | Prepared answer: proof-based completion (links, counted logs, peer approval with checklist), rules that adapt to real response rates, squad accountability with assigned reviewers, and XP weighted by verification strength. | You |

## 2. Demo-day checklist

**The night before**
- [ ] App Store automatic updates **off** on both phones; Expo Go opens.
- [ ] Supabase dashboard opened (project not paused).
- [ ] Two backup accounts exist, same squad, sample history loaded.
- [ ] `EXPO_PUBLIC_DEV_TOOLS=false` in `.env`.
- [ ] Gemini key works (one recommendation shows ✨).
- [ ] Full demo script (docs/03 §5) run twice, start to finish, on both phones.
- [ ] Latest code committed and pushed to GitHub.

**30 minutes before**
- [ ] Laptop charged/plugged in, sleep disabled (`caffeinate -d`).
- [ ] Hotspot ready on a phone.
- [ ] `npx expo start -c --tunnel` running; both phones loaded the app.
- [ ] Both phones: brightness up, Do Not Disturb on, auto-lock set to "Never".
- [ ] Optional: set a low goal when creating the demo squad if you want to show a raid completing live (docs/06 §7).

**If something breaks live**
1. Approval banner didn't appear → switch apps and come back, or pull to refresh on the Squad tab.
2. Sign-up fails → log in with a backup account.
3. App frozen → shake phone → Reload (Expo Go menu).
4. Internet gone → switch to hotspot; meanwhile show the offline fallback with the AI toggle.

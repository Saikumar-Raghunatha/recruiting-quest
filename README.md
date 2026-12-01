# Recruiting Quest

Recruiting Quest helps graduate students build momentum in their job search. Complete missions with links, recruiting logs, or squad approval to earn XP, advance through stages, and build streaks. The app uses Expo Go for the two-phone class demo and Supabase for accounts, data, and live squad updates.

## Setup

1. Use the Node version recorded in [PROGRESS.md](PROGRESS.md) and Expo Go builds that support Expo SDK 58 on both phones. Install the locked dependencies and copy the environment template.

   ```bash
   npm ci
   cp .env.example .env
   ```

2. In a new Supabase project, run [supabase/schema.sql](supabase/schema.sql) in the SQL Editor. Turn off **Confirm email** in the Email provider settings so demo sign-up can open the app immediately. For an existing project, apply any pending migrations in order. Run [weekly raid](supabase/migrations/20261127_weekly_raid.sql), then [sample history](supabase/migrations/20261128_sample_history.sql), then [application tailoring](supabase/migrations/20261129_application_tailoring.sql) and [squad settings](supabase/migrations/20261129_squad_settings.sql), followed by [optional squad size](supabase/migrations/20261129_squad_size_optional.sql) and [multiple squads](supabase/migrations/20261129_squads_multiple.sql), then [streak rules](supabase/migrations/20261129_streak_rules.sql).
3. Fill in `.env` using the keys below. Keep the file local.

| Key | Value |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | Your Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Your project's publishable client key |
| `EXPO_PUBLIC_AI_PROVIDER` | `gemini` for Gemini or `none` for built-in wording |
| `EXPO_PUBLIC_AI_BASE_URL` | For Gemini, `https://generativelanguage.googleapis.com/v1beta/openai/` |
| `EXPO_PUBLIC_AI_MODEL` | A Gemini Flash model enabled for your key |
| `EXPO_PUBLIC_AI_API_KEY` | An optional free API key for the private demo. Expo bundles this value into the app. |
| `EXPO_PUBLIC_DEV_TOOLS` | `false` for the rehearsal and class demo |

4. Start Expo and scan the QR code on both phones. Use the iPhone Camera app on iOS and the Expo Go scanner on Android.

   ```bash
   npx expo start
   ```

   If the phones cannot reach the laptop on the local network, use `npx expo start --tunnel`. For the demo, start with `npx expo start -c --tunnel` so the app loads the current configuration. Check that **Me** has no **Dev tools** section.

## Two-phone demo

Use a fresh pair of accounts for each run and have an accessible résumé link ready. Run the sequence below twice from start to finish. It follows the [two-phone demo path](docs/03-screens-navigation.md#5-two-phone-demo-path-how-the-screens-connect-live) and includes a live application to earn the First Application badge. Check for crashes or red error screens throughout.

| Time | Phone A | Phone B |
|---|---|---|
| 0:00 | Sign up, finish onboarding, create a squad, and share its invite code. | |
| 1:00 | Continue to Journey and show Stage 1. | Sign up, finish onboarding, and join with the code. |
| 1:45 | Open Squad and watch the teammate's join appear in the activity feed. | Open Journey. |
| 2:15 | Save the link in **Upload your résumé**, then open **Get résumé feedback from your squad** and tap **Request feedback**. | Open **Review** from the banner, tap **Open résumé**, check the document and checklist, enter specific feedback of at least 10 characters, and approve. |
| 2:45 | Look for the approval banner and **+60 XP** reward overlay. | Check that the approval appears in the Squad feed. |
| After approval | Go to **Log → Applications → Log an application**, enter a company and role, and tap **Save** with status **Applied**. Show the **First Application** badge in the reward overlay. | |
| 3:15 | Open Journey on a backup account with sample history preloaded and show **Rework your résumé** and its reason. | |
| 3:45 | Turn off **AI personalization** in Settings and return to Journey to show the built-in wording. | |
| 4:15 | Open Stats and show the response rate, weekly applications, and streaks. | |

## Backup accounts

Before class, create two backup accounts in one squad, enable `EXPO_PUBLIC_DEV_TOOLS=true` for setup, load sample history from **Me → Settings → Dev tools** on both accounts, then turn Dev tools off and test both logins. Keep their credentials available privately and use separate accounts for the rehearsals. If live sign-up fails, sign in to those backups on the two phones and continue from their existing squad and sample progress. If an approval banner is missed, switch out of Expo Go and back, or pull down on the Squad tab to refresh. If the classroom network fails, switch the laptop and both phones to the hotspot. [Demo-day checklist](docs/09-risks.md#2-demo-day-checklist)

## Checks

```bash
npx tsc --noEmit
npm test
npx expo-doctor
```

For a link to another phone running Expo Go, start Expo in tunnel mode so both phones can reach the project. In the Squad tab, use **Share invite link**. The link opens the join form with the code filled in. The shared message also includes the code for manual entry.

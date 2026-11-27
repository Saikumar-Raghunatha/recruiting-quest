# Recruiting Quest

A gamified recruiting app for graduate students, built with Expo (React Native) + TypeScript +
Expo Router, with Supabase for accounts, data and live sync. It runs on phones through **Expo Go**
and is built for a live two-phone class demo. It is not published to any app store.

## Requirements

- Node.js 20 or newer (built on Node 26.7.0)
- **Expo Go** on the phone, supporting **Expo SDK 58**
- A Supabase project and (optionally) a Gemini API key — see `.env.example`

## Setup

```bash
npm install
cp .env.example .env     # then fill in the values
```

## Run it

```bash
npx expo start           # add --tunnel if the phone can't reach your laptop
```

Scan the QR code with the iPhone Camera app (or from inside Expo Go on Android).

## Checks

```bash
npx tsc --noEmit         # type check
npm test                 # unit tests (from Step 4 on)
npx expo-doctor          # package versions match the SDK
```

## Where things live

`app/` is screens only (Expo Router). `src/` holds the theme, config, data repositories, pure game
logic and the AI provider. The full layout and the import rules are in `docs/07-project-structure.md`.
Build progress is tracked in `PROGRESS.md`; the rules for coding agents are in `AGENTS.md`.

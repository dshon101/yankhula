# Yankhula

English ↔ Nyanja voice and text translator. Speak or type a phrase, get a
translation, and hear it read back. Built with Expo Router for iOS, Android and
web.

## Architecture

```
Expo app (this repo)  ──HTTPS──▶  yankhula-server  ──▶  Google Gemini
  speech → text                     auth, limits,
  text → translation                validation
  translation → speech
```

- **App:** `src/` — Expo Router screens and components.
- **Secure API client:** `src/lib/translate.ts` — the only place that talks to the network.
- **API server:** `../yankhula-server` — Express proxy that holds the Gemini key.

## Getting started

```bash
npm install
cp .env.example .env   # PowerShell: Copy-Item .env.example .env
npx expo start
```

Set at minimum:

```env
EXPO_PUBLIC_API_URL=https://yankhula-server.onrender.com
EXPO_PUBLIC_API_KEY=            # must match API_KEY on the server
```

`EXPO_PUBLIC_*` values are embedded in the app bundle at build time. They are
**public** — never put a real secret there. See [SECURITY.md](./SECURITY.md).

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Start the Expo dev server |
| `npm run android` / `npm run ios` / `npm run web` | Open a target |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | `expo lint` |
| `npm test` | Unit tests for the API client |
| `npm run verify` | Typecheck + lint + tests |

Run `npx expo-doctor` to check dependency and config health.

## Adding packages

Always let Expo resolve SDK-compatible versions:

```bash
npx expo install <package>
```

Do not install native libraries with plain `npm install`; after adding one, use
a development build (`npx expo run:ios|android` or `eas build --profile development`).

## Backend

The server lives in `../yankhula-server`. Start it with:

```bash
cd ../yankhula-server
npm install
npm test
npm start
```

It requires `GEMINI_API_KEY` and, in production, `API_KEY` and
`ALLOWED_ORIGINS`. See `../yankhula-server/SECURITY.md`.

## Deploying

1. Deploy the server with `NODE_ENV=production`, `API_KEY`, and
   `ALLOWED_ORIGINS` configured.
2. Set `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_API_KEY` in the EAS build
   environment (or a local `.env` for internal builds).
3. Build with EAS: `npx eas-cli@latest build --profile production`.
4. Work through the production checklist in [SECURITY.md](./SECURITY.md).

## License

See [LICENSE](./LICENSE).

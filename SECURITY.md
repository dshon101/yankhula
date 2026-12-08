# Security policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

- Use GitHub's private vulnerability reporting: **Security → Report a vulnerability** on this repository.
- Or email the maintainers with steps to reproduce and impact.

We aim to acknowledge reports within 3 business days and to ship a fix or mitigation within 30 days for confirmed issues.

## Security model

Yankhula is split into two parts:

| Part | Location | Trust boundary |
| --- | --- | --- |
| Mobile / web client | this repository (`src/`) | Untrusted device. Assume everything in the bundle is public. |
| Translation API | `../yankhula-server` | Trusted. Holds the Gemini key and enforces access control. |

The client never holds a real secret. It only holds an optional shared API key that acts as a speed bump, plus a public API URL.

## Controls implemented

### Client

- **HTTPS enforced:** `src/lib/translate.ts` refuses non-HTTPS API URLs (except loopback during local development) and rejects URLs with embedded credentials.
- **Input bounded:** text is normalised and capped at 1000 characters before it leaves the device. Control characters are stripped.
- **Request hardening:** 20-second timeout, `AbortController` cancellation, double-submit guard, and in-flight request cancellation when switching direction.
- **Response validation:** HTTP status is checked; the body must be JSON with a non-empty `translation` string under 4000 characters. Errors are shown as friendly messages, never raw server output.
- **Crash containment:** a top-level `ErrorBoundary` prevents a render error from taking down the whole app.
- **OS backup disabled:** `android.allowBackup = false` in `app.json` keeps app data out of device backups.
- **No secrets in the repository:** `.env` is git-ignored; only `.env.example` is committed.

### Server

- API key required on `POST /translate` (timing-safe comparison).
- Per-IP rate limit (20/min) plus a global ceiling (240/min).
- CORS allow-list; browser origins not on the list receive no CORS headers.
- Helmet security headers, `X-Powered-By` disabled.
- 16 KB JSON body limit, strict content type, 1000-character text limit, language allow-list.
- Generic error responses; details stay in server logs.
- 45-second request timeout and graceful shutdown.
- User text is delimited and the model is instructed to treat it as data only.

## Residual risks

No application can be guaranteed "unhackable". These are the known, accepted risks:

1. **The API key is extractable.** `EXPO_PUBLIC_API_KEY` is compiled into the app bundle. It stops opportunistic scanners, not a motivated attacker. Real protection needs user accounts or platform attestation (Apple App Attest / Google Play Integrity).
2. **Prompt injection is not fully preventable.** A crafted input can try to make the model ignore its instructions. The server mitigates this with delimiters and a data-only system prompt, but LLM behaviour cannot be guaranteed.
3. **Third-party processing.** Speech recognition and text-to-speech are handled by the device OS; translation text is sent to Google Gemini via your server. Review Google's data-processing terms before handling sensitive content.
4. **Client-side tampering.** A determined user can modify their own device or intercept their own traffic. Certificate pinning raises the bar but is not a substitute for server-side authorization.
5. **Build-time dependency advisories.** `npm audit` currently reports moderate issues in `@expo/fingerprint`/`minimatch`, which run at build time only. They are not shipped in the app. Track upstream fixes.

## Production checklist

- [ ] `API_KEY` set on the server to a 32-byte random value.
- [ ] `EXPO_PUBLIC_API_KEY` set to the same value in the EAS build environment.
- [ ] `ALLOWED_ORIGINS` set to the real web origin(s); empty if mobile-only.
- [ ] `NODE_ENV=production` on the server.
- [ ] HTTPS only; no HTTP URL in `EXPO_PUBLIC_API_URL`.
- [ ] A spending cap configured on the Gemini API key in Google Cloud.
- [ ] Server logs monitored for 401/429 spikes.
- [ ] If shipping the web build, set `Content-Security-Policy`, HSTS and
      `frame-ancestors` at the host/CDN (Expo's server output does not add them).
- [ ] `npm run verify` and `npm test` (server) pass in CI.
- [ ] Keys rotated if a device/build is lost or a leak is suspected.

## Incident response

1. Rotate `API_KEY` on the server, then ship a client update with the new `EXPO_PUBLIC_API_KEY`.
2. If the Gemini key leaked, rotate it in Google Cloud immediately and review usage/costs.
3. If user content may have been exposed, follow applicable privacy-notification requirements.
4. Record the timeline, root cause, and the controls added to prevent recurrence.

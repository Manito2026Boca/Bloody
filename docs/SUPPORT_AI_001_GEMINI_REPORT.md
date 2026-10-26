# SUPPORT-AI-001 - Google Gemini provider follow-up

Date: 2026-10-26. Base: d843255. Owner selected Gemini after initial delivery.
Scope: direct provider adapter, environment documentation and focused tests only.

## Changes

- @ai-sdk/google 4.0.105 pinned, compatible with existing AI SDK 7.0.153.
- Direct createGoogle adapter, explicit gemini-* model ID and server-only
  GOOGLE_GENERATIVE_AI_API_KEY; no Gateway, OIDC or alternate-provider fallback.
- Existing disabled flag, auth/RLS/RPCs, quotas, context whitelist, redaction,
  no-tool behavior, output/time limits and Admin escalation remain unchanged.
- No model selected silently; no key or real provider call; no remote configuration,
  migrations, push, deployment or paid billing enabled.
- API/model/credential/quota failures preserve the existing human-support path.

## Evidence

29 focused server/client tests passed. Two additional tests use the actual installed
Google adapter and AI SDK with intercepted HTTP: correct Google host/model, key in
header rather than prompt, sanitized payload, bounded output, no tools, and one call
on HTTP 429 without retry/fallback. These are not live Google acceptance tests.
Final regression: 66 test files / 477 tests passed, TypeScript passed and
vercel-build passed with the existing public application origin supplied locally.
No frontend, SQL, PWA lifecycle or marketplace behavior changed in this follow-up.

## Activation blocker

Free-tier branding is not a privacy guarantee. Google's Unpaid Services terms ask
not to submit sensitive, confidential or personal information and permit processing
for product improvement. Free QA must use fictional nonpersonal inputs only.
Arbitrary real support messages can contain such data despite redaction. Do not
enable real conversations until provider privacy conditions are reviewed and the
necessary production decision is approved. No paid upgrade has been authorized.

Next Ops step: create a restricted key in a free-tier Google AI Studio project,
without linking paid billing, and store it securely server-side. Do not paste it
in chat. Then run synthetic QA with an explicitly selected available free model.
See SUPPORT_AI_001_OPERATIONS.md for current setup references and release checklist.

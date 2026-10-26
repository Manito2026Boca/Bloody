# SUPPORT-AI-001 operations

## Release state

Current privacy contract: SUPPORT_AI_001_FREE_HELP_MASTER_TASK.md supersedes the
initial contextual assistant. Google receives only a fixed general-help topic,
never free text, order context or conversation history. Human cases stay private.
The owner authorized a controlled production release with AI OFF. Consult the
latest FREE_HELP_REPORT for the verified deployment state, not historical reports.

The existing real Admin capability authorizes the support inbox. No new Admin
membership, email allowlist or client-editable authorization was introduced.

## Access and behavior

- Account: Ayuda y consultas lists the owner's consultations.
- Work detail: Consultar a MANITO opens a private consultation for that work.
- Admin: /admin -> Soporte shows explicitly escalated consultations only.
- A customer and professional get separate private threads for the same work.
- Human review remains available when AI is disabled, unavailable or exhausted.
- Admin can respond, take review, resolve and explicitly reopen with a reply.
- Resolution records support status only. It changes no order, contract, payment,
  PIN, cancellation, extra approval, sanction or Protection MANITO decision.
- No emergency or immediate-human-response service is promised.

## Controlled activation checklist

1. Check current remote migration history, schema and Admin helper signature again.
   Migration `20261026150357_support_ai_001.sql` was applied in this release. The
   local filename was aligned to the tool-assigned remote version without changing
   SQL or reapplying it. Inspect actual RLS/grants/publication before future changes.
2. Obtain release authorization and apply the single incremental migration through
   the normal migration mechanism; never execute the isolated fixture on production.
3. Validate owner, counterparty, unrelated user, anon, real Admin and revoked Admin
   with disposable authorized QA cases; preserve existing QA and real-user data.
4. Deploy frontend/server with AI disabled. Test private owner -> human escalation
   -> Admin reply -> resolution -> explicit reopen and live Realtime delivery.
5. Select a direct Google Gemini model and verify its availability/quota in the
   actual AI Studio project. For free experiments use only fictional, nonpersonal
   inputs. Google's Unpaid Services terms prohibit sensitive/confidential/personal
   information; arbitrary user support text is not safe merely because a regex
   sanitized it. Production support processing remains blocked until suitable
   provider terms/privacy review and operating conditions are approved.
   No billing upgrade or spend is authorized by the provider choice. Local limits
   are not a global cost ceiling or an anti-Sybil system.
6. Store the server-only values below in the environment secret manager. Never
   commit actual values or prefix privileged secrets with NEXT_PUBLIC_. Existing
   public Supabase URL/publishable key remain the normal user-client configuration.
7. Explicitly enable AI, then test a real answer, provider outage, timeout, replay,
   escalation during inference, late completion, quota and prompt-injection cases.
8. Run a real multisession concurrency test on a disposable Postgres/Supabase
   environment. PGlite is not evidence of independent simultaneous transactions.
9. Complete Human Test at 360/390 and on installed PWA before calling this live-ready.

Server-only settings:

| Variable | Purpose |
| --- | --- |
| MANITO_SUPPORT_AI_ENABLED | `false` by default; explicit `true` enables inference |
| MANITO_SUPPORT_AI_MODEL | Explicit Gemini model ID, without google/ prefix |
| SUPABASE_SERVICE_ROLE_KEY | Trusted reserve/finish RPCs, never sent to browser |
| GOOGLE_GENERATIVE_AI_API_KEY | Restricted server-only Google Gemini API key |

No model is silently selected. No Gateway, OIDC or alternate-provider fallback is
used. A missing setting keeps human support available
but reports AI unavailable. The feature never invokes Claude Code or requires a
Claude Pro subscription. Free quota and billing are properties of the Google
project, not something an SDK flag can guarantee; never enable billing without
the owner's explicit approval.

## Google setup (not yet executed)

Use https://aistudio.google.com/api-keys to create a key for a project kept on the
free tier for synthetic QA. Restrict it to the Gemini API and store it only in the
server secret manager, never a chat message or NEXT_PUBLIC_ variable. Verify the
project is not linked to paid billing. Inspect actual available models/limits;
gemini-2.5-flash-lite is a documented free-tier candidate as of this review, not a
silently selected production default. No quota or receipt of a key is assumed.

References checked 2026-10-26:
- https://ai.google.dev/gemini-api/docs/pricing
- https://ai.google.dev/gemini-api/terms
- https://ai.google.dev/gemini-api/docs/api-key
- https://ai-sdk.dev/providers/ai-sdk-providers/google

The free-tier test does not authorize sending real private support conversations.
If that restriction conflicts with the planned support experience, escalate the
production choice rather than replacing the approved experience or accepting
privacy conditions on behalf of users.

## Boundaries and defaults

- Five reservations per owner per UTC day; one pending reservation per owner;
  120-second pending expiry; failed reservations still consume quota.
- Technical user-message bound: 30 new messages/minute/owner, separate from AI quota.
- Limits live in private.support_ai_limits(), not in client controls. Changes require
  a reviewed backend migration. They are abuse controls, not a paid product tier.
- Messages: maximum 2,000 characters. Provider: only static system instructions and
  one of the three exact source-controlled FAQ questions, 500 output tokens,
  18-second model timeout, no retries. No message history is queried for generation.
- The existing reservation RPC still returns limited order context to the backend
  for compatibility. Generation ignores it. No order fields, PIN, address, KYC,
  photos, description, contract text, identity, payout, Workroom or support messages
  are forwarded. Sanitization is not used to authorize arbitrary provider input.
- SQL redacts recognizable secrets before storage, and server sanitizes again.
  Redaction is deliberately conservative and can hide numeric amounts; it cannot
  guarantee detection of arbitrary personal data. UI warns against sharing secrets.
- Assistant text is untrusted escaped plaintext with no model tools or business
  action executor. Prompt instructions are not an authorization boundary.
- Admin reply/status commands and AI completions are idempotent. Escalation and
  human intervention supersede pending inference; late AI cannot append afterward.
- Browser listeners unsubscribe on exit/identity change. Pending initialization is
  invalidated; drafts and active writes protect navigation/PWA reload where used.

## Tests and limits

Focused tests: `pnpm test -- tests/support-ai-client.test.ts tests/support-ai-server.test.ts`.
SQL: set MANITO_PGLITE_MODULE to an installed external PGlite entrypoint, then run
`node scripts/test-support-ai-local.mjs`. The runner creates only disposable local
databases and substitutes the minimal existing schema/Admin helper. It does not
prove full migration-chain compatibility, remote Realtime or multisession locking.
Browser: `node scripts/qa-support/run.mjs`; optional external Playwright location
via MANITO_PLAYWRIGHT_MODULE. Synthetic API, actual components/CSS/PWA safety port;
network restricted to loopback. Evidence is local ignored output, not release data.

## Rollback and follow-ups

Disable MANITO_SUPPORT_AI_ENABLED to stop new provider calls without removing human
support. For a frontend rollback preserve tables/history; do not drop support data.
Drain/expire already reserved calls; never weaken grants to make a rollback work.

Before public operation: approve retention/deletion/access policy for support text,
provider privacy terms, budget and human-review coverage. No automatic deletion or
new response-time promise has been introduced. Optional email/push alerts for Admin,
attachments, general non-order support, pagination beyond recent history and richer
case identity/context are separate follow-ups, not included in this release.

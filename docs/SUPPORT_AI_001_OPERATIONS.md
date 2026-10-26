# SUPPORT-AI-001 operations

## Release state

Local implementation only. No push, deployment, remote migration, model call or
production configuration change is implied by this document.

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
   Confirm no collision with `20261026011818_support_ai_001.sql` and inspect actual
   RLS/grants/publication. This release has not applied that migration remotely.
2. Obtain release authorization and apply the single incremental migration through
   the normal migration mechanism; never execute the isolated fixture on production.
3. Validate owner, counterparty, unrelated user, anon, real Admin and revoked Admin
   with disposable authorized QA cases; preserve existing QA and real-user data.
4. Deploy frontend/server with AI disabled. Test private owner -> human escalation
   -> Admin reply -> resolution -> explicit reopen and live Realtime delivery.
5. Select a Gateway `provider/model`, approve external processing of sanitized
   support text, provider retention terms and an operating budget. Configure a
   provider-side spend cap/alerts before enabling paid inference. Per-owner limits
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
| MANITO_SUPPORT_AI_MODEL | Approved Gateway provider/model identifier |
| SUPABASE_SERVICE_ROLE_KEY | Trusted reserve/finish RPCs, never sent to browser |
| AI_GATEWAY_API_KEY | Gateway secret, or existing server VERCEL_OIDC_TOKEN |

No model is silently selected. A missing setting keeps human support available
but reports AI unavailable. The feature never invokes Claude Code or requires a
Claude Pro subscription; provider inference, if activated, has its own billing.

## Boundaries and defaults

- Five reservations per owner per UTC day; one pending reservation per owner;
  120-second pending expiry; failed reservations still consume quota.
- Technical user-message bound: 30 new messages/minute/owner, separate from AI quota.
- Limits live in private.support_ai_limits(), not in client controls. Changes require
  a reviewed backend migration. They are abuse controls, not a paid product tier.
- Messages: maximum 2,000 characters. Provider: eight recent user/assistant messages,
  maximum 6,000 characters, 500 output tokens, 18-second model timeout, no retries.
- Context whitelist: service, mode, state, agreed price/currency, approved extras,
  scheduled time and contract time. No PIN, address, KYC, photos, description,
  contract free text, payout credentials or Workroom messages are automatically sent.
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

# SUPPORT-AI-001 REPORT

Current scope: SUPPORT_AI_001_FREE_HELP_MASTER_TASK.md and FREE_HELP_REPORT supersede
the initial contextual forwarding below. The initial test evidence is historical.
Provider follow-up: the owner subsequently selected direct Google Gemini. See
SUPPORT_AI_001_GEMINI_REPORT.md for that bounded change; Gateway references below
describe the initial implementation, not the current provider configuration.

Date: 2026-10-26. Base: 91534224580e37870955f476d62e18c6f87d8b56.
Branch: codex/support-ai-001/integration.
Result: implemented and validated locally; remote activation and Human Test pending.

## Implemented

- Asistente MANITO identified as AI, limited to orientation about a particular work.
- Private owner/work threads, independent from the counterparty's thread and Workroom.
- Human escalation available without waiting for AI or depending on provider secrets.
- Account consultation history and contextual work-detail entry, including work in progress.
- Existing real Admin authorization, /admin Support inbox, reply/review/resolve/reopen.
- Admin sees only expressly escalated cases. No additional Admin permissions assigned.
- Persistent messages and AI reservations; idempotent send/Admin commands/completion.
- Five daily AI reservations per owner, one pending, expiry and technical message bound.
- Trusted service-only assistant writes, owner/counterparty isolation, no direct DML.
- Minimal context whitelist and conservative secret redaction before storage/provider.
- AI has no tools and cannot change orders, contracts, payments, PINs or Protection.
- No fabricated replies when disabled/failing; readable fallback and human-review action.
- Escalation supersedes late inference; busy AI does not block human help.
- Session initialization invalidation, listener cleanup and protected unsent drafts.
- Scoped mobile dialog with safe areas, keyboard viewport sizing and visible close action.

## Verification

- Focused server/client tests: 28 passed.
- Complete suite, once on the completed functional candidate: 65 files / 474 tests passed.
- pnpm exec tsc --noEmit: passed.
- pnpm run vercel-build: passed with NEXT_PUBLIC_APP_URL=https://app.manitoapp.com.ar.
  First attempt lacked that required public environment variable; no functional fix
  or production configuration change was needed. Build-generated PWA identity files
  were restored, preserving the existing PWA implementation.
- Disposable local PGlite: 117 SQL assertions passed; installation without a Realtime
  publication also passed. Real SQL roles/RLS, not source-string checks alone.
- Browser QA: nine scenarios passed using actual components, current CSS and synthetic
  API; 360x800, 390x844 and 1280x900. No external requests or console/page errors.
- Browser scenarios include AI pending -> immediate escalation, user draft/error/retry
  nonce, PWA dirty protection, Admin reply/resolve/reopen, section-change/busy guards,
  and session change before a deferred open completes.
- Screenshots inspected. Fixed an update-notice overlay intercepting support actions
  by correcting only the new dialog layer; improved close/refresh contrast.
- Independent static SQL/security review found no actionable issues in scoped RPCs.
- Earlier independent UI review findings were fixed and exercised in Browser QA:
  human escalation blocked by inference, lost Admin tab drafts and stale initialization.

## Files

- Architecture/types: docs/SUPPORT_AI_001_MASTER_TASK.md; app/lib/support/types.ts.
- DB: supabase/migrations/20261026150357_support_ai_001.sql (filename aligned to
  remote tool-assigned version during controlled release; SQL unchanged).
- SQL: supabase/tests/support_ai_001_fixture.sql; supabase/tests/support_ai_001.sql;
  scripts/test-support-ai-local.mjs.
- Backend/client boundary: app/lib/support/{safety,server,api}.ts;
  app/api/support/assist/route.ts.
- UI: app/components/SupportManito.tsx; app/components/support.css;
  app/components/ManitoV6App.tsx; app/admin/AdminPageClient.tsx; app/globals.css.
- Tests: tests/support-ai-server.test.ts; tests/support-ai-client.test.ts;
  scripts/qa-support/{entry.tsx,fixture.ts,run.mjs,README.md,.gitignore}.
- Configuration: .env.example; package.json; pnpm-lock.yaml. AI SDK 7.0.153 and
  server-only 0.0.1 pinned; no real secrets added.
- Activation/rollback: docs/SUPPORT_AI_001_OPERATIONS.md.

## Remaining limits and decisions

NOT deployed; migration NOT applied remotely; no paid provider calls or real-user
mutations. Existing Admin owner and all other users remain unchanged.

PGlite substitutes minimal existing schema/Admin helper and is single-session. It
does not prove full remote schema compatibility, simultaneous independent transactions,
live Supabase Realtime or end-to-end real-account behavior. Human Test is pending.

OPS ACTION REQUIRED: controlled migration/release authorization; approved model,
secret-manager configuration, provider processing/retention terms and global budget.
AI stays disabled by default. Human support can operate after DB/frontend activation
without enabling inference. Claude Code Pro is neither invoked nor required.

PRODUCT DECISION REQUIRED before broad operation: support retention/deletion policy
and human-review coverage. No new SLA or emergency response promise was introduced.

RECOMMENDED: provider-side spend caps and alerts, disposable multisession SQL stress
test, live two-account owner/Admin test, adversarial model evaluation and installed
PWA test before enabling inference publicly.

ACCEPTED DEBT for this local iteration: no Admin push/email alerts, attachments,
general non-order support, richer case identity/context or pagination beyond recent
100 threads/messages. Admin must open the support inbox; no notification promise.

No push, deployment or remote configuration change performed. Do not mark this as
production-ready until the controlled activation checklist has been completed.

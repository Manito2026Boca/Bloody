# SUPPORT-AI-001 - Free general help and human support release

Date: 2026-10-26. Amendment base ff470c0; production/main base 9153422.
Owner explicitly authorized migration and production deployment with Gemini OFF.
Contract: SUPPORT_AI_001_FREE_HELP_MASTER_TASK.md, reviewed by Architect.

## Implemented

- Three fixed general-help topics: assistant capabilities, human review, privacy.
- Exact saved canonical-question check before reservation; arbitrary text rejected.
- Generator receives one topic ID, independently checks membership and reconstructs
  static input. No support history query, order context, identity, free text, Admin
  replies or previous model answers are included in Google requests.
- Free-text submission always saves and escalates to existing Admin, even if its
  text is identical to an FAQ. Human support works while AI is unavailable or pending.
- Any draft, including whitespace, disables topic buttons without consuming it.
- Save failure retains draft/nonce. Partial handoff failure shows explicit recovery.
  Retrying handoff never resaves the message or sends a newer unsubmitted draft.
- Save/handoff continuations check identity epoch and selected thread. Late results
  cannot overwrite a new identity or clear its operation state.
- Existing quotas, RLS, no direct client DML, private case isolation, Admin capability,
  idempotency and escalation-winning finish remain unchanged.

## Remote operations completed

- Rechecked remote main, current production metadata, schema columns, Admin helper,
  selective Realtime publication and migration history before release.
- Applied support_ai_001 once using apply_migration. Remote version is 20261026150357.
  Renamed the previously unapplied local file to that exact version; SQL unchanged.
  No marker, second application or edits to previously applied business migrations.
- Verified RPC search paths and actual grants: anon denied; user RPCs authenticated
  with internal owner/Admin authorization; reserve/finish service_role only.
- Real SQL transaction smoke: owner visibility, unrelated QA privacy, nonadmin denial.
- Real SQL roundtrip: QA owner -> escalation -> existing real Admin capability ->
  reply -> resolve -> explicit human reopen. All smoke writes rolled back; no order,
  account, role, password or membership changed. This is not real browser-login proof.
- Verified MANITO_SUPPORT_AI_ENABLED=false in production configuration. Google key
  metadata is present as a sensitive variable; its value was not read or logged.
- The project environment listing lacked the required public application origin and
  public Supabase configuration. Added only those production public values, reusing
  the existing origin/project and an enabled publishable key. No Auth settings,
  domains, DNS, SMTP or billing changes; no privileged key retrieved or exposed.

## Verification

- 46 focused support/provider tests passed, including actual SDK + intercepted HTTP.
- Final full suite: 66 files / 492 tests passed; TypeScript and vercel-build passed.
- Isolated Postgres/PGlite: 117 assertions passed; optional-publication path passed.
- Browser: 18 scenarios passed at 360x800, 390x844 and desktop using actual components
  and synthetic API. Screenshots inspected; no external requests or console errors.
- Independent boundary review: no arbitrary data reaches Google. Two recovery/session
  findings were fixed and rechecked; browser tests cover handoff retry/draft protection.
- No paid or live Google calls, real account mutations, or Human Test approval.
- Security advisor warnings about intentional authenticated SECURITY DEFINER RPCs
  were reviewed against internal authorization/grants, not blindly removed. Existing
  unrelated notices are not a new general security audit or a claim of zero advisories.

## Deployment and remaining gate

Release target: project bloody, app.manitoapp.com.ar. Push/deployment outcome and
verified exact commit are reported separately after this document's source commit.
Preserve tables/history on rollback; disable inference rather than dropping data.

AI is intentionally OFF. Activation still requires explicit approval, an explicit
available free Gemini model, verified Google project billing/quota status and a
server-only Supabase service credential for reserve/finish. No billing upgrade or
paid fallback is authorized. Never paste either secret into chat or commit it.

Human Test pending: user sends a private case; existing Admin opens /admin -> Soporte,
replies/resolves; user sees the response. Live Realtime delivery, installed PWA and
independent simultaneous transaction stress remain separate evidence gates.

Changed areas: support topics/server/safety/UI/CSS, focused tests/browser harness,
amendment/operations/report docs, migration filename alignment and rollback-only SQL
smoke. No marketplace, economic, PIN, Workroom, branding or Auth logic changed.

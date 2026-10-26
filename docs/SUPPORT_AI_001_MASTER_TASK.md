# SUPPORT-AI-001 - Asistente MANITO

Architect: Astra Medium (Wegener). Base: `91534224580e37870955f476d62e18c6f87d8b56`.
Owner approved contextual AI orientation plus escalation to existing real Admin.
No new Admin assignment. No paid Claude dependency, model calls, remote migration,
production configuration or deployment authorized by this development block.

## Frozen behavior

Order-linked private conversation for either participant, one thread per owner/order.
The counterparty cannot read it. Admin sees a thread only after explicit escalation.
AI never changes orders, PIN, contracts, additional approvals, payments, cancellations,
matching, protection or permissions. Plaintext suggestions, not arbitration or promises.
No attachments, internal notes, notifications, anonymous support or new main navigation.
Entry in the work detail and existing Account; human inbox in existing `/admin`.

Status: `ai | awaiting_admin | in_review | resolved`.
Message role: `user | assistant | admin`.
Request state: `pending | completed | failed | superseded`.
Explicit owner intent: `escalate | reopen`. Escalation is sticky. Resolved requires
explicit reopen, which goes to human review rather than back to the AI.

## Persistence and authorization

Four tables, RLS and no direct client writes: support_threads, support_messages,
support_ai_requests, support_ai_daily. Threads unique(owner_id,order_id); messages
unique(thread_id,client_key), unique(request_id); requests unique(user_message_id).
Daily reservations primary key(owner_id,day). Existing private.is_manito_admin is
the sole Admin authorization source; preserve its independent capability model.
Owner/Admin reads obey escalation visibility. Requests/quota reads owner-only.
All exposed RPCs revoke PUBLIC/anon; authenticated receives only user/Admin RPCs.
No private schema exposure or broad private grants. SD where required for controlled
mutations uses explicit auth checks, fixed safe search_path and qualified references.

## Frozen JSON / RPC contracts

Shared TypeScript types: `app/lib/support/types.ts`.
Thread: id,order_id,status,escalated_at,created_at,updated_at; optional owner_id on
authorized direct reads. Message: id,thread_id,role,body,created_at.
Result: `{thread,message}`; message may be null except Admin commands always log one.

Authenticated RPCs:
- support_open(p_order_id uuid) -> {thread}; participant-only, idempotent.
- support_send(p_thread_id uuid,p_client_key uuid,p_body text) -> Result; owner user
  author derived, resolved rejected. Identical nonce/body replays, changed replay fails.
- support_intent(p_thread_id uuid,p_intent text) -> {thread}; owner escalation/reopen.
- support_admin_update(p_thread_id uuid,p_client_key uuid,p_body text default null,
  p_status text default null) -> Result; escalated real Admin only. Status accepts
  in_review/resolved. Reply without status goes in_review. Reply on resolved requires
  explicit in_review. Persist nullable normalized command_status/command_body in the
  message for exact replay; status-only derives a visible Admin status message.
  Replays return original message/current thread without reapplying transitions.

Service-role-only PUBLIC RPC wrappers (private is NOT exposed):
- support_ai_reserve(p_owner_id uuid,p_user_message_id uuid) ->
  {request_id,state,execute,context}; state also allows unavailable/quota_exceeded/busy.
- support_ai_finish(p_request_id uuid,p_body text default null,
  p_failure_code text default null) -> {state,message}.
Explicitly revoke these two signatures from PUBLIC,anon,authenticated. Backend derives
owner from verified bearer session, never request body or client metadata.

Thread locks serialize mutations. Owner reservation lock serializes quota/concurrency:
one pending request per owner, 120s expiry, five reservations per UTC day. Failed calls
consume quota; duplicate request replay never consumes or executes twice. Escalation
or Admin intervention supersedes pending AI. Late/expired finish cannot append.
Finish accepts exactly body or failure, idempotently inserts trusted assistant only.

Context is exactly `{service,mode,status,agreed_price,currency,approved_extras_total,
scheduled_at,contracted_at}`. Whitelist only, built by SQL from authorized current
state/frozen agreement. Never expose other order fields, PIN, address, description,
free scope, chat, identity/KYC documents, photos/URLs or payout credentials.
Messages max 2000 chars; SQL removes controls/recognizable secrets; server sanitizes
again before provider. Do not claim perfect redaction; UI warns not to enter secrets.

## Packages and boundaries

Package A: DB migration, SQL fixtures/assertions and isolated runner, SQL-focused tests.
Package B (integrator): shared types/API, server route/provider, frontend and Admin
integration, scoped CSS, runtime/security tests and component Browser QA.
One writer per file; A never edits App, API, package.json or shared types. B never edits
A migrations until reviewed handoff. All start at the C0 commit containing this freeze.
Remote-state operator is integrator only, currently read-only.

## Provider / fallback

Owner provider amendment (2026-10-26): direct Google Gemini replaces Gateway.
Only provider wiring changes; frozen RPCs, data, permissions and UI remain unchanged.
Pinned AI SDK 7.0.153 and @ai-sdk/google 4.0.105, established Next stack (no new agent
framework). Explicit Gemini model and enabled flag configured server-side; disabled by default until Ops approves
external processing and cost. Credentials server-only. Verified auth, bounded input,
history/output, timeout, no model tools and no generated actions. User may request
Admin review without provider/service key. Failure is visible, not a fabricated reply.
History supplied to model is only private owner/user+assistant support messages,
bounded and sanitized, not the marketplace Workroom. No paid live calls in this task.

## Acceptance / delivery

Test owner/counterparty/foreign/anon/Admin-by-membership/revoked Admin, direct-write
and assistant-forgery denial, nonce replay/conflicts, quota/idempotency/concurrency,
escalation-winning completion, provider outage, explicit reopen, malicious model text,
auth spoofing and context exclusions. Isolated Postgres tests do not prove multiserver
concurrency or live Supabase Realtime. Browser QA 360x800,390x844 and desktop.
Focused tests during implementation; final suite once, TypeScript/build, independent
security review. Human and real provider tests pending until actually completed.
No push/deploy/remote schema application as an implicit consequence of development.

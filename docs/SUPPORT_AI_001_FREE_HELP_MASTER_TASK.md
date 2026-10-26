# SUPPORT-AI-001 — Free Gemini general-help amendment

Status: FROZEN for implementation, 2026-10-26.
Design authority: Architect for this bounded amendment.
Base commit: `ff470c0dd3316ef6677712a1417513be1a97e717` (verified locally).
Worktree: `C:/Users/JereR/.codex/worktrees/support-ai-001/parallel-cycle-001-a`.

## Objective and precedence

Provide general help from a fixed FAQ allowlist using free Gemini; send private cases
exclusively to the existing real Admin workflow. No arbitrary input, including
"sanitized" input, may be sent to Google. This amendment supersedes the contextual
AI, history forwarding, and free-text AI provisions of `SUPPORT_AI_001_MASTER_TASK.md`.
All other persistence, authorization, marketplace, quota, concurrency, and human
review invariants of that master remain in force.

This freeze changes only the specification. Implementation is now unblocked.
No broad audit, new support architecture, new RPC, or migration is required.

## Frozen shared contracts

Single source: new `app/lib/support/topics.ts`, a source-controlled, immutable FAQ
catalog shared by UI and server. Export `SupportTopicId` as a finite literal union,
canonical questions, and exact lookup helpers. No database/configuration/remote
content may extend this catalog at runtime. Freeze the initial catalog as follows:

| Topic ID | Exact canonical question |
| --- | --- |
| `general_help` | `¿Qué puede hacer la ayuda general de MANITO?` |
| `human_review` | `¿Cómo solicito revisión del equipo MANITO?` |
| `privacy` | `¿Qué datos debo evitar compartir en soporte?` |

Keep this initial catalog deliberately limited to the support behavior approved here.
General-help answers explain that AI gives general orientation, cannot inspect or
resolve a private case or take actions; review is requested through the existing
MANITO control and is not immediate; users should not provide PINs, passwords,
credentials, or identity documents. Do not invent response deadlines or guarantees.
Adding marketplace-policy FAQs or new topics requires a subsequent scoped decision.

Existing client and HTTP contracts remain unchanged:
- Topic click persists its catalog question through existing `support_send`, with
  existing client-key replay semantics. Never combine it with textarea content.
- POST `/api/support/assist` still accepts only `{ message_id }`; no topic, text,
  history, context, identity, order fields, or extra properties are accepted.
- Authenticate as now. Load the durable message with the authenticated client/RLS;
  require a user message. Compare its stored `body` by exact string equality against
  canonical questions, before `reserve` or provider invocation. No trimming,
  normalization, fuzzy matching, prefix matching, parsing, or sanitization to obtain
  a match. Noncanonical body: HTTP 400 `unsupported_topic`, no quota reservation,
  no generation, no assistant append. Missing/non-user retains existing 404 behavior.
- Derive the topic ID locally from that equality check. A client assertion is never
  authoritative. Existing reservation RPC remains the final owner and thread-state
  authorization gate even if another authorized reader can load the message.
- `SupportGenerator = (topicId: SupportTopicId) => Promise<string>`.
  `runSupportAi` invokes the generator with that one argument only.
- Remove the history method/query from `SupportAiPort` and its implementation.
  No support history is read for generation. UI/Admin history reads remain intact.
- Preserve `support_ai_reserve` and `support_ai_finish` signatures and semantics.
  The reserve RPC may continue building/returning its existing context to the
  backend for compatibility; it is ignored for generation, never serialized into
  prompts, provider options, telemetry, logs, or errors. Do not claim the current
  RPC keeps context exclusively inside the database.
- `googleSupportGenerator(topicId)` independently validates membership at runtime
  and looks up the static canonical question; reject unknown IDs before any SDK
  call. Do not rely only on the TypeScript union or caller validation. Own-property
  lookup or equivalent must reject prototype keys and arbitrary runtime values.

## Provider boundary

Gemini receives only source-controlled static system instructions and the static
question selected from the catalog. Reconstruct the question inside the generator;
never pass the stored message body itself onward, even after an exact match.
No user text, identity, thread/message/order IDs, private order data, reservation
context, database labels, support history, Admin replies, or previous model outputs
may enter provider requests, metadata, tracing, headers, or telemetry. Do not add
request-derived provider configuration or tools. Credentials and explicit model
configuration remain server-only, as now; telemetry remains disabled.

Replace contextual instructions with general-help instructions reflecting the catalog
and existing limits: AI cannot access a private case, change marketplace state, decide
payments/compensation or activate Proteccion MANITO. Never imply case-specific
knowledge. Keep plaintext rendering, bounded output, existing output sanitization,
timeout, zero retries, failure handling, and durable finish as the reply source of
truth. Output sanitization is not permission to send arbitrary input to Google.
Existing context/history helper exports may remain for compatibility only if unused
by the production generation path; removing them is optional and strictly scoped.

No paid fallback or automatic model substitution. Free Gemini is the approved
provider intent, not a claim that a model name or an API key proves free billing.
The designated operator must verify the selected project's/model's free eligibility
before any future enablement; that verification is not part of this document edit.

## UI and human handoff

Within the existing order-linked support surface, distinguish "Ayuda general · IA"
from "Enviar consulta al equipo MANITO". Explain before submission that fixed topics
provide general guidance and private messages go to the human team. Preserve existing
Account entry, thread list, Admin inbox, membership authorization, and privacy.
No anonymous/general-purpose chat, detached threads, new navigation, or new Admin role.

Topic buttons:
- Available only while status is `ai`, `escalated_at` is null, AI availability is
  true, and existing loading/busy/in-flight/session guards allow submission.
- Disabled whenever the textarea contains any unsubmitted content (including
  whitespace); clicking a topic never clears, sends, or incorporates that draft.
- Save the canonical question, then use the returned durable user message ID for
  assist. Respect returned thread state and existing server reservation gate.
- No assist after a failed/unconfirmed save; preserve nonce/idempotency on retry.

Free-text submit, including text identical to a catalog question, uses a separate
human path: save through `support_send`, then call `support_intent('escalate')`.
It never calls assist and never dispatches based on the typed text's content.
Already escalated threads remain human; sending subsequent messages preserves that
state. Resolved threads require explicit reopen before sending; reopen stays human.
Free-text/human submission must remain possible during an AI response and when AI
is disabled, unavailable, exhausted, or missing provider credentials.

Save and escalation are two existing RPCs, not an atomic new operation. On save
failure retain the draft and nonce and do not claim delivery. If save succeeds but
escalation fails or its result is uncertain, show "Mensaje guardado; no pudimos
confirmar el envío a revisión" with an explicit retry of escalation. Do not duplicate
the saved message, clear away recovery, or silently fall back to AI. Refresh durable
thread state before claiming successful handoff; do not auto-escalate unrelated
historical messages merely on opening the screen. Existing explicit review control
can retry escalation without retyping a saved message.

Keep sticky escalation and escalation-winning finish behavior: no new AI generation
reservation after human handoff; pending responses superseded by escalation cannot
append. An already in-flight provider call may finish with static FAQ input, but its
late result cannot become a reply. No promise of cancelling an already sent network
request. Preserve draft protection, identity-change guards, subscriptions, and PWA
lifecycle without changing Auth or PWA subsystems.

The unchanged schema does not attest that a canonical stored body came from a button.
A direct authenticated caller can save an exact catalog question and request assist;
this is acceptable because it yields only a static allowlisted topic and remains
subject to owner/state/quota checks. It cannot send arbitrary/private content to
Google. The UI's free-text path always goes to human review regardless of equality.

## Ownership and implementation order

Architect owns this file only. Parent coordinator/integrator owns the shared contract
and release coordination; one Sol Medium implementer owns the bounded implementation
sequentially. No Package B or parallel edits to central files are needed.

Implementation scope: `app/lib/support/topics.ts`, `app/lib/support/server.ts`,
`app/lib/support/safety.ts`, `app/components/SupportManito.tsx`, focused support tests,
and minimal support CSS/API error wording only if needed. Preserve HTTP body shape
and shared RPC types; no changes to `v6Api.ts`, central app entry points, database,
Admin authorization, Auth, PWA, or marketplace behavior are required.

Order: consume this freeze; implement catalog/server/provider boundary; implement
separate UI paths; focused tests; independent read-only boundary review; integration
checks. Parent's current test/readiness review remains independent. If existing
behavior invalidates this contract, stop that part and report
`ARCHITECT_DECISION_REQUIRED` with evidence, rather than adding a new RPC or redesign.

## Acceptance and delivery gates

Focused tests must establish:
1. Every canonical stored user question maps exactly to its topic. Noncanonical,
   case/spacing variants, appended private data, injection text, and non-user messages
   never reserve quota or call the generator. HTTP extra fields stay rejected.
2. Generator gets exactly one topic argument. There is no generation-history query.
   Captured mocked SDK payload contains only approved static instructions/question;
   synthetic private sentinels in message/context/history never reach any provider
   argument. Direct generator calls with invalid runtime IDs reject before SDK use.
3. Owner/state authorization, quota, duplicate replay, concurrent pending requests,
   timeout/failure, and late finish after escalation retain existing semantics.
4. Topic button saves then assists; dirty draft disables it and is preserved. Free
   text (including an exact FAQ) saves then escalates and makes zero assist calls.
   Cover save failure, escalation failure/retry without duplicate save, AI disabled,
   pending AI, sticky human state, resolved/reopen, and account changes.
5. Browser QA verifies both paths at 360x800, 390x844, and desktop, plaintext output,
   truthful human delivery status, and unchanged draft protection/Admin review.

Implementer runs focused tests. Integrator runs cross-flow checks, final full suite
once, TypeScript/build, relevant smoke and Browser QA on the final candidate.
Independent security review is required for the provider data boundary. Human Test
and any real provider test remain pending until actually performed; mocks/build do
not establish them. Report limits and deployed commit/environment separately.

## Release authorization and this handoff

Latest user direction explicitly authorizes remote release with AI OFF. Parent is
the sole remote-operations owner and must coordinate the authorized release target,
verify deployed commit and AI-disabled state, and preserve shared QA accounts.
This amendment does not enable AI or authorize live provider calls. Any later AI
activation requires explicit authorization and verified free-provider readiness.
The Architect makes no remote writes, provider calls, commits, pushes, or deployments.

This handoff: documentation only; local base and narrow server/API/UI inspected.
No implementation or runtime tests performed, no migration changed or applied, no
preview/production verification claimed. Human Test: pending. Remote readiness and
release execution remain with the parent; no dependent implementation need wait
beyond this frozen contract.

# Isolated Support Browser QA

Run from the repository root: `node scripts/qa-support/run.mjs`.
Use `node scripts/qa-support/run.mjs --serve` for a local synthetic interactive
preview instead of running tests. Stop that process when finished. It never uses
real accounts, credentials or a provider.

Uses installed esbuild through Vite, repository PostCSS/Tailwind, and the external
Playwright runtime at the user-approved ManitoCoordination path with Edge. Override
only the runtime location with `MANITO_PLAYWRIGHT_MODULE` when necessary. Installs
nothing and starts an ephemeral loopback HTTP server that closes after the run.

Mounts actual SupportCenter with the real PwaUpdateProvider and existing synthetic
PWA port fixture; mounts actual AdminSupportInbox without a PWA provider. Also mounts
actual AdminPageClient, stubbing unrelated verification/protection panels and backend
capability/session reads. SupportApi is synthetic in all cases. Browser requests
outside the exact loopback origin are blocked and fail the run. Service workers are
blocked. No credentials, provider calls, SQL, remote migrations, or deployments.

Evidence stays under this directory: timestamped reports, source hashes, compiled
bundle/CSS, screenshots. Screenshots and hashes identify the dirty source snapshot;
this is not proof of a committed or deployed version. Tests cover 360x800, 390x844,
1280x900, pending AI escalation, error/retry nonce preservation, draft PWA safety,
Admin status/reply/reopen, deferred-open identity invalidation, and parent Admin
draft/busy navigation guards. Synthetic API behavior does not validate backend
authorization, RLS, provider behavior, genuine cross-account flows, or Human Test.

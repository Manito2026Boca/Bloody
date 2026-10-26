import type { SupportApi } from '../../app/lib/support/api';
import type { SupportMessage, SupportThread, SupportStatus } from '../../app/lib/support/types';
import { createPwaUpdatePortFixture } from '../../tests/fixtures/pwaUpdatePort';

const params = new URLSearchParams(location.search);
const admin = params.get('view') !== 'owner';
const now = '2026-10-25T12:00:00Z';
export const owner = '11111111-1111-4111-8111-111111111111';
export const order = '22222222-2222-4222-8222-222222222222';
const thread: SupportThread = { id: '33333333-3333-4333-8333-333333333333', owner_id: owner, order_id: order, status: admin ? 'awaiting_admin' : 'ai', escalated_at: admin ? now : null, created_at: now, updated_at: now };
if (params.has('resolved')) { thread.status = 'resolved'; thread.escalated_at = now; }
const messages: SupportMessage[] = [];
const copy = <T,>(value: T): T => structuredClone(value);
function deferred() { let release!: () => void; const promise = new Promise<void>(done => { release = done; }); return { promise, release }; }
const openGate = deferred(), aiGate = deferred(), adminGate = deferred(), sendGate = deferred();
const listeners = new Set<{ refresh: () => void; identity?: () => void }>();
const calls: Array<{ name: string; args: unknown[] }> = [];
const nonceMessages = new Map<string, SupportMessage>();
const controls = { failSend: params.has('failSend'), failIntent: params.has('failIntent'), failAdmin: false, holdAdmin: false, identityValid: true, aiPending: false, closed: false };
const call = (name: string, ...args: unknown[]) => { calls.push({ name, args: copy(args) }); };
function append(role: SupportMessage['role'], body: string) {
  const message: SupportMessage = { id: crypto.randomUUID(), thread_id: thread.id, role, body, created_at: now };
  messages.push(message); return message;
}
if (admin) append('user', 'Necesito ayuda con este trabajo.');
export const supportPending = (status: SupportStatus) => status === 'awaiting_admin' || status === 'in_review';
export const supportApi: SupportApi = {
  async open(id) { call('open', id); if (params.has('deferOpen')) await openGate.promise; return { thread: copy(thread) }; },
  async threads(id, isAdmin) { call('threads', id, isAdmin); return controls.identityValid ? [copy(thread)] : []; },
  async messages(id) { call('messages', id); return controls.identityValid ? copy(messages) : []; },
  async send(id, key, body) {
    call('send', id, key, body);
    if (params.has('holdSend')) await sendGate.promise;
    if (thread.status === 'resolved') throw new Error('Synthetic resolved thread requires reopen.');
    if (controls.failSend) { controls.failSend = false; throw new Error('Synthetic send failure; retry is safe.'); }
    const message = nonceMessages.get(key) || append('user', body); nonceMessages.set(key, message);
    return { thread: copy(thread), message: copy(message) };
  },
  async intent(id, intent) { call('intent', id, intent); if (controls.failIntent) { controls.failIntent = false; throw new Error('Synthetic escalation failure; retry is safe.'); } thread.status = 'awaiting_admin'; thread.escalated_at = now; return { thread: copy(thread) }; },
  async available() { call('available'); return !params.has('unavailable'); },
  async assist(id) {
    call('assist', id);
    if (thread.status !== 'ai' || thread.escalated_at) return { state: 'superseded' };
    if (params.has('unavailable')) return { state: 'unavailable' };
    controls.aiPending = true; await aiGate.promise; controls.aiPending = false;
    if (thread.status !== 'ai') return { state: 'superseded' };
    append('assistant', 'Orientacion sintetica. Podes pedir revision humana.'); return { state: 'completed' };
  },
  async adminUpdate(id, key, body, status) {
    call('adminUpdate', id, key, body, status);
    if (controls.holdAdmin) await adminGate.promise;
    if (controls.failAdmin) { controls.failAdmin = false; throw new Error('Synthetic admin failure; retry is safe.'); }
    const message = nonceMessages.get(key) || append('admin', body || `Estado: ${status}`); nonceMessages.set(key, message);
    thread.status = status || 'in_review'; return { thread: copy(thread), message: copy(message) };
  },
  subscribe(id, threadId, isAdmin, refresh, identity) { call('subscribe', id, threadId, isAdmin); const item = { refresh, identity }; listeners.add(item); return () => { listeners.delete(item); }; },
};
const build = { schemaVersion: 1 as const, protocolVersion: 1 as const, appVersion: 'qa-support', buildId: 'qa-support', commit: 'synthetic', builtAt: now };
export const pwa = createPwaUpdatePortFixture({ phase: 'idle', runningBuild: build, publishedBuild: null, activeWorkerBuildId: null, waitingWorkerBuildId: null, lastCheckedAt: null, error: null });
export const qa = {
  controls, calls, messages, thread, pwa, registry: null as null | { level(): string },
  releaseSend: () => sendGate.release(), releaseOpen: () => openGate.release(), releaseAi: () => aiGate.release(), releaseAdmin: () => adminGate.release(),
  identityChange() { controls.identityValid = false; [...listeners].forEach(item => item.identity?.()); },
  refresh() { [...listeners].forEach(item => item.refresh()); },
  waitingUpdate() { pwa.publish({ ...pwa.port.snapshot(), phase: 'waiting', publishedBuild: { ...build, buildId: 'qa-support-next' }, waitingWorkerBuildId: 'qa-support-next' }); },
};
declare global { interface Window { __supportQa: typeof qa } }
window.__supportQa = qa;

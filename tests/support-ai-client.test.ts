import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fixture = vi.hoisted(() => ({ client: null as any }));
vi.mock('../app/lib/v6Supabase', () => ({ getV6Supabase: () => fixture.client }));
import { supportApi } from '../app/lib/support/api';

beforeEach(() => {
  fixture.client = { auth: { getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'synthetic-token', user: { id: 'owner' } } } }) }, rpc: vi.fn() };
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('support client boundary', () => {
  it('only sends message id, never client-selected identity, with bounded waiting', async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ state: 'completed' }));
    vi.stubGlobal('fetch', fetcher);
    expect(await supportApi.assist('message')).toEqual({ state: 'completed' });
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe('/api/support/assist');
    expect(JSON.parse(options.body)).toEqual({ message_id: 'message' });
    expect(options.cache).toBe('no-store');
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });
  it('does not call server without a session', async () => {
    fixture.client.auth.getSession.mockResolvedValue({ data: { session: null } });
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    await expect(supportApi.available()).rejects.toThrow('Ingresá nuevamente');
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('does not surface raw server errors or unknown assistant states', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ secret: 'DO_NOT_SHOW' }, { status: 500 })));
    await expect(supportApi.assist('message')).rejects.toThrow('Tu consulta sigue guardada');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ state: 'refund_complete' })));
    await expect(supportApi.assist('message')).rejects.toThrow('No pudimos confirmar');
  });
  it('exposes human escalation independently of assistant endpoint', async () => {
    fixture.client.rpc.mockResolvedValue({ data: { thread: { status: 'awaiting_admin' } }, error: null });
    const fetcher = vi.fn(); vi.stubGlobal('fetch', fetcher);
    await supportApi.intent('thread', 'escalate');
    expect(fixture.client.rpc).toHaveBeenCalledExactlyOnceWith('support_intent', { p_thread_id: 'thread', p_intent: 'escalate' });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it('uses the supplied retry nonce, not a new one after an ambiguous response', async () => {
    fixture.client.rpc.mockResolvedValue({ data: { thread: {}, message: {} }, error: null });
    await supportApi.send('thread', 'same-key', 'Consulta');
    await supportApi.send('thread', 'same-key', 'Consulta');
    expect(fixture.client.rpc.mock.calls[0]).toEqual(fixture.client.rpc.mock.calls[1]);
  });
  it('filters own threads, selected messages and cleans listeners', () => {
    const channel = { on: vi.fn().mockReturnThis(), subscribe: vi.fn() };
    const unsubscribe = vi.fn(); let callback: any;
    fixture.client.channel = vi.fn().mockReturnValue(channel);
    fixture.client.removeChannel = vi.fn();
    fixture.client.auth.onAuthStateChange = vi.fn(fn => { callback = fn; return { data: { subscription: { unsubscribe } } }; });
    const identityChanged = vi.fn(), refresh = vi.fn();
    const cleanup = supportApi.subscribe('owner', 'thread', false, refresh, identityChanged);
    expect(channel.on.mock.calls[0][1].filter).toBe('owner_id=eq.owner');
    expect(channel.on.mock.calls[1][1].filter).toBe('thread_id=eq.thread');
    callback('TOKEN_REFRESHED', { user: { id: 'owner' } });
    expect(identityChanged).not.toHaveBeenCalled();
    callback('SIGNED_OUT', null);
    expect(identityChanged).toHaveBeenCalledOnce();
    cleanup();
    expect(unsubscribe).toHaveBeenCalledOnce();
    expect(fixture.client.removeChannel).toHaveBeenCalledWith(channel);
  });
});

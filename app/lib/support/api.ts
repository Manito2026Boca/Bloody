'use client';

import type { ActivityFilter } from '../activityCircuits';
import { getV6Supabase } from '../v6Supabase';
import type { SupportAiOutcome, SupportIntent, SupportMessage, SupportResult, SupportStatus, SupportThread } from './types';

const THREAD_FIELDS = 'id,order_id,owner_id,status,escalated_at,created_at,updated_at';
const MESSAGE_FIELDS = 'id,thread_id,role,body,created_at';

function failure(error: { code?: string } | null) {
  if (!error) return;
  if (['42P01', '42883', 'PGRST202', 'PGRST205'].includes(error.code || '')) {
    throw new Error('El soporte todavía no está habilitado. Probá más tarde.');
  }
  throw new Error('No pudimos completar la consulta. Revisá tu conexión y volvé a intentar.');
}

async function rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await getV6Supabase().rpc(name, args);
  failure(error);
  if (!data) throw new Error('No pudimos confirmar el resultado. Revisá la consulta antes de reintentar.');
  return data as T;
}

async function assistRequest(body?: { message_id: string }) {
  const { data } = await getV6Supabase().auth.getSession();
  if (!data.session) throw new Error('Ingresá nuevamente para consultar a MANITO.');
  const response = await fetch('/api/support/assist', {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${data.session.access_token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error('La IA no pudo responder. Tu consulta sigue guardada y podés pedir revisión de MANITO.');
  const payload: unknown = await response.json();
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('No pudimos confirmar la respuesta del asistente.');
  return payload as { available?: boolean; state?: SupportAiOutcome['state'] };
}

export const supportApi = {
  open: (orderId: string) => rpc<{ thread: SupportThread }>('support_open', { p_order_id: orderId }),
  send: (threadId: string, clientKey: string, body: string) => rpc<SupportResult>('support_send', {
    p_thread_id: threadId, p_client_key: clientKey, p_body: body,
  }),
  intent: (threadId: string, intent: SupportIntent) => rpc<{ thread: SupportThread }>('support_intent', { p_thread_id: threadId, p_intent: intent }),
  adminUpdate: (threadId: string, clientKey: string, body: string | null, status: 'in_review' | 'resolved' | null) => rpc<SupportResult>('support_admin_update', {
    p_thread_id: threadId, p_client_key: clientKey, p_body: body, p_status: status,
  }),
  async threads(accountId: string, admin = false, filter: ActivityFilter = 'all'): Promise<SupportThread[]> {
    // Filter before the 100-thread limit so activity in another circuit cannot displace cases.
    const scoped = admin && filter !== 'all';
    const table = getV6Supabase().from('support_threads');
    let query = scoped
      ? table.select(`${THREAD_FIELDS},orders!inner(activity_origin)`).eq('orders.activity_origin', filter)
      : table.select(THREAD_FIELDS);
    query = admin ? query.not('escalated_at', 'is', null) : query.eq('owner_id', accountId);
    const { data, error } = await query.order('updated_at', { ascending: false }).limit(100);
    failure(error);
    return (data || []) as SupportThread[];
  },
  async messages(threadId: string): Promise<SupportMessage[]> {
    const { data, error } = await getV6Supabase().from('support_messages').select(MESSAGE_FIELDS)
      .eq('thread_id', threadId).order('created_at', { ascending: false }).limit(100);
    failure(error);
    return [...(data || [])].reverse() as SupportMessage[];
  },
  available: async (): Promise<boolean> => (await assistRequest()).available === true,
  assist: async (messageId: string): Promise<SupportAiOutcome> => {
    const outcome = await assistRequest({ message_id: messageId });
    if (!outcome.state || !['pending','completed','failed','superseded','unavailable','quota_exceeded','busy'].includes(outcome.state)) throw new Error('No pudimos confirmar la respuesta del asistente.');
    return { state: outcome.state };
  },
  subscribe(accountId: string, threadId: string | null, admin: boolean, refresh: () => void, identityChanged?: () => void) {
    const client = getV6Supabase();
    const channel = client.channel(`support-${accountId}-${threadId || 'inbox'}-${crypto.randomUUID()}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'support_threads',
        ...(!admin ? { filter: `owner_id=eq.${accountId}` } : {}),
      }, refresh);
    if (threadId) channel.on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages', filter: `thread_id=eq.${threadId}` }, refresh);
    channel.subscribe();
    const listener = client.auth.onAuthStateChange((_event, session) => { if (session?.user.id !== accountId) identityChanged?.(); });
    return () => { listener.data.subscription.unsubscribe(); void client.removeChannel(channel); };
  },
};
export type SupportApi = typeof supportApi;
export const supportPending = (status: SupportStatus) => status === 'awaiting_admin' || status === 'in_review';

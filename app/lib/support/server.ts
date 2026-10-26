import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { generateText } from 'ai';
import { createGoogle } from '@ai-sdk/google';
import { resolveSupabaseConfig } from '../supabaseConfig';
import { safeSupportContext, sanitizeSupportText, supportModelHistory, SUPPORT_INSTRUCTIONS, SUPPORT_RULES_VERSION } from './safety';
import type { SupportAiOutcome, SupportFinishResult, SupportMessage, SupportReservation } from './types';

type Environment = Record<string, string | undefined>;
export class SupportHttpError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export function supportAiConfigured(env: Environment): boolean {
  return env.MANITO_SUPPORT_AI_ENABLED === 'true'
    && /^gemini-[a-z0-9][a-z0-9.-]{0,79}$/.test(env.MANITO_SUPPORT_AI_MODEL || '')
    && Boolean(env.SUPABASE_SERVICE_ROLE_KEY)
    && Boolean(env.GOOGLE_GENERATIVE_AI_API_KEY?.trim());
}

export async function authenticateSupport(request: Request, env: Environment = process.env) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) throw new SupportHttpError(403, 'origin_rejected');
  const token = request.headers.get('authorization')?.match(/^Bearer ([A-Za-z0-9._~-]{10,8192})$/)?.[1];
  if (!token) throw new SupportHttpError(401, 'authentication_required');
  const config = resolveSupabaseConfig({ url: env.NEXT_PUBLIC_SUPABASE_URL, key: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY }, null);
  if (!config) throw new SupportHttpError(503, 'support_unavailable');
  const client = createClient(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new SupportHttpError(401, 'authentication_required');
  return { client, userId: data.user.id, url: config.url };
}

export async function boundedSupportJson(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) throw new SupportHttpError(415, 'json_required');
  const reader = request.body?.getReader();
  if (!reader) throw new SupportHttpError(400, 'invalid_request');
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 4096) { await reader.cancel(); throw new SupportHttpError(413, 'request_too_large'); }
      chunks.push(chunk.value);
    }
  } finally { reader.releaseLock(); }
  try {
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    const body = JSON.parse(new TextDecoder().decode(bytes));
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some(key => key !== 'message_id')
      || typeof body.message_id !== 'string'
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.message_id)) {
      throw new Error('invalid');
    }
    return { message_id: body.message_id as string };
  } catch { throw new SupportHttpError(400, 'invalid_request'); }
}

type UserMessage = Pick<SupportMessage, 'id' | 'thread_id' | 'role' | 'body' | 'created_at'>;
export interface SupportAiPort {
  loadMessage(id: string): Promise<UserMessage | null>;
  reserve(ownerId: string, messageId: string): Promise<SupportReservation>;
  history(message: UserMessage): Promise<Array<Pick<SupportMessage, 'role' | 'body'>>>;
  finish(requestId: string, body: string | null, failure: string | null): Promise<SupportFinishResult>;
}
export type SupportGenerator = (context: unknown, history: Array<Pick<SupportMessage, 'role' | 'body'>>) => Promise<string>;

export function supportAiPort(userClient: SupabaseClient, serviceClient: SupabaseClient): SupportAiPort {
  return {
    async loadMessage(id) {
      const { data, error } = await userClient.from('support_messages').select('id,thread_id,role,body,created_at').eq('id', id).maybeSingle();
      if (error) throw new SupportHttpError(503, 'support_unavailable');
      return data as UserMessage | null;
    },
    async reserve(ownerId, messageId) {
      const { data, error } = await serviceClient.rpc('support_ai_reserve', { p_owner_id: ownerId, p_user_message_id: messageId });
      if (error || !data) throw new SupportHttpError(503, 'support_unavailable');
      return data as SupportReservation;
    },
    async history(message) {
      const { data, error } = await userClient.from('support_messages').select('role,body')
        .eq('thread_id', message.thread_id).lte('created_at', message.created_at)
        .order('created_at', { ascending: false }).limit(8);
      if (error) throw new SupportHttpError(503, 'support_unavailable');
      return [...(data || [])].reverse() as Array<Pick<SupportMessage, 'role' | 'body'>>;
    },
    async finish(requestId, body, failure) {
      const { data, error } = await serviceClient.rpc('support_ai_finish', {
        p_request_id: requestId, p_body: body, p_failure_code: failure,
      });
      if (error || !data) throw new SupportHttpError(503, 'support_unavailable');
      return data as SupportFinishResult;
    },
  };
}

export async function runSupportAi(input: { ownerId: string; messageId: string; enabled: boolean; port: SupportAiPort; generate: SupportGenerator }): Promise<SupportAiOutcome> {
  if (!input.enabled) return { state: 'unavailable' };
  const message = await input.port.loadMessage(input.messageId);
  if (!message || message.role !== 'user') throw new SupportHttpError(404, 'message_unavailable');
  const reservation = await input.port.reserve(input.ownerId, message.id);
  if (!reservation.execute || !reservation.request_id) return { state: reservation.state };
  let text: string;
  try {
    const history = supportModelHistory(await input.port.history(message)).map(item => ({ role: item.role, body: item.content }));
    text = sanitizeSupportText(await input.generate(safeSupportContext(reservation.context), history));
  } catch (caught) {
    const failure = caught instanceof Error && ['TimeoutError', 'AbortError'].includes(caught.name) ? 'provider_timeout' : 'provider_error';
    return await input.port.finish(reservation.request_id, null, failure);
  }
  // A persisted reply, not merely provider success, is the source of truth.
  if (!text) return input.port.finish(reservation.request_id, null, 'empty_response');
  return input.port.finish(reservation.request_id, text, null);
}

export async function googleSupportGenerator(context: unknown, history: Array<Pick<SupportMessage, 'role' | 'body'>>) {
  if (!supportAiConfigured(process.env)) throw new SupportHttpError(503, 'support_unavailable');
  const google = createGoogle({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY });
  const { text } = await generateText({
    model: google(process.env.MANITO_SUPPORT_AI_MODEL!),
    system: `${SUPPORT_INSTRUCTIONS}\nVersion de reglas: ${SUPPORT_RULES_VERSION}\nContexto verificado: ${JSON.stringify(safeSupportContext(context))}`,
    messages: supportModelHistory(history),
    maxOutputTokens: 500,
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(18000),
    telemetry: { isEnabled: false },
  });
  return text;
}

export function supportServiceClient(url: string, env: Environment = process.env) {
  if (!env.SUPABASE_SERVICE_ROLE_KEY) throw new SupportHttpError(503, 'support_unavailable');
  return createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

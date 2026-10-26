import { afterEach, beforeEach, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { googleSupportGenerator } from '../app/lib/support/server';
import { SUPPORT_HELP_TOPICS } from '../app/lib/support/topics';

beforeEach(() => {
  vi.stubEnv('MANITO_SUPPORT_AI_ENABLED', 'true');
  vi.stubEnv('MANITO_SUPPORT_AI_MODEL', 'gemini-fixture');
  vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'fixture-google-not-a-real-key');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fixture-service-not-used');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('uses the real SDK Google adapter with intercepted HTTP, not Gateway', async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({
    candidates: [{ content: { role: 'model', parts: [{ text: 'Podés solicitar revisión de MANITO.' }] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 8, totalTokenCount: 18 },
  }));
  vi.stubGlobal('fetch', fetcher);
  const reply = await Reflect.apply(googleSupportGenerator, null, ['general_help',
    { service: 'PRIVATE_SERVICE', end_pin: '1234', address: 'PRIVATE_ADDRESS' },
    [{ role: 'user', body: 'PRIVATE_HISTORY PIN 4567' }],
  ]);
  expect(reply).toBe('Podés solicitar revisión de MANITO.');
  expect(fetcher).toHaveBeenCalledOnce();
  const [input, init] = fetcher.mock.calls[0];
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  expect(url.origin).toBe('https://generativelanguage.googleapis.com');
  expect(url.pathname).toContain('/models/gemini-fixture:generateContent');
  expect(new Headers(init.headers).get('x-goog-api-key')).toBe('fixture-google-not-a-real-key');
  const payload = JSON.parse(init.body);
  expect(payload.generationConfig.maxOutputTokens).toBe(500);
  expect(payload.tools).toBeUndefined();
  expect(JSON.stringify(payload)).not.toMatch(/1234|4567|PRIVATE_|fixture-google/);
  expect(payload.contents).toEqual([{ role: 'user', parts: [{ text: SUPPORT_HELP_TOPICS[0].question }] }]);
});

it('does not retry or switch providers when Google quota is exhausted', async () => {
  const fetcher = vi.fn().mockImplementation(async () => Response.json({ error: { code: 429, message: 'Synthetic quota limit', status: 'RESOURCE_EXHAUSTED' } }, { status: 429 }));
  vi.stubGlobal('fetch', fetcher);
  await expect(googleSupportGenerator('privacy')).rejects.toThrow();
  expect(fetcher).toHaveBeenCalledOnce();
});

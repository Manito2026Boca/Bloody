import { authenticateSupport, boundedSupportJson, gatewaySupportGenerator, runSupportAi, supportAiConfigured, supportAiPort, SupportHttpError, supportServiceClient } from '../../../lib/support/server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 30;
const reply = (body: unknown, status = 200) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
});
function failed(caught: unknown) {
  return caught instanceof SupportHttpError
    ? reply({ error: caught.code }, caught.status)
    : reply({ error: 'support_unavailable' }, 503);
}

export async function GET(request: Request) {
  try {
    await authenticateSupport(request);
    return reply({ available: supportAiConfigured(process.env) });
  } catch (caught) { return failed(caught); }
}

export async function POST(request: Request) {
  try {
    const auth = await authenticateSupport(request);
    const body = await boundedSupportJson(request);
    if (!supportAiConfigured(process.env)) return reply({ state: 'unavailable' });
    return reply(await runSupportAi({
      ownerId: auth.userId,
      messageId: body.message_id,
      enabled: true,
      port: supportAiPort(auth.client, supportServiceClient(auth.url)),
      generate: gatewaySupportGenerator,
    }));
  } catch (caught) { return failed(caught); }
}

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const dependency = (name, anchor) => { try { return require(name); } catch (error) { if (!anchor) throw error; return createRequire(require.resolve(anchor))(name); } };
const { build } = dependency('esbuild', 'vite');
const sources = {};
const fixture = resolve(root, 'scripts/qa-support/fixture.ts');
const bundle = await build({ absWorkingDir: root, entryPoints: ['scripts/qa-support/entry.tsx'], outfile: 'scripts/qa-support/evidence/bundle.js', bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' }, plugins: [{ name: 'synthetic-support-only', setup(builder) {
  builder.onResolve({ filter: /(?:lib\/support\/api|\.\/api)$/ }, args => args.importer.includes('SupportManito') ? { path: fixture } : undefined);
  builder.onResolve({ filter: /(?:v6Api|v6Supabase|AdminVerificationInbox|ProtectionManito)$/ }, args => ({ path: args.path.split('/').at(-1), namespace: 'stub' }));
  builder.onLoad({ filter: /.*/, namespace: 'stub' }, args => ({ contents: {
    v6Api: 'export async function getV6MyCapabilities(){return {admin:true}}; export async function listV6AdminComplaintReviews(){return []}',
    v6Supabase: `export function getV6Supabase(){return {auth:{getSession:async()=>({data:{session:{user:{id:"11111111-1111-4111-8111-111111111111"}}}})}}}`,
    AdminVerificationInbox: 'export function AdminVerificationInbox(){return null}',
    ProtectionManito: 'export function ProtectionAdminCase(){return null}',
  }[args.path], loader: 'js' }));
  builder.onResolve({ filter: /^(?:@supabase\/supabase-js|ai|server-only)$/ }, args => { throw new Error(`Forbidden live dependency: ${args.path}`); });
  builder.onLoad({ filter: /\.(tsx?|css)$/ }, args => {
    if (args.path.includes('node_modules')) return;
    const source = readFileSync(args.path, 'utf8'); sources[args.path] = source;
    return { contents: source, loader: extname(args.path).slice(1) };
  });
} }] });
const cssPath = resolve(root, 'app/globals.css');
sources[cssPath] = readFileSync(cssPath, 'utf8');
sources[resolve(root, 'app/components/support.css')] = readFileSync(resolve(root, 'app/components/support.css'), 'utf8');
const postcss = dependency('postcss', '@tailwindcss/postcss');
const css = (await postcss([dependency('@tailwindcss/postcss')({ base: root, optimize: false })]).process(sources[cssPath], { from: cssPath })).css;
const manifest = { mounted: ['SupportCenter + actual PwaUpdateProvider', 'AdminSupportInbox without PWA provider', 'actual AdminPageClient with unrelated panels stubbed'], backend: 'synthetic SupportApi; no SQL/provider/auth enforcement claimed', network: 'exact loopback origin only; service workers blocked', sources: Object.fromEntries(Object.entries(sources).map(([path, content]) => [path.slice(root.length + 1).replaceAll('\\', '/'), createHash('sha256').update(content).digest('hex')])) };
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const output = resolve(root, 'scripts/qa-support/evidence', stamp); mkdirSync(output, { recursive: true });
writeFileSync(resolve(output, 'manifest.json'), JSON.stringify(manifest, null, 2));
const js = bundle.outputFiles.find(file => file.path.endsWith('.js')).text;
writeFileSync(resolve(output, 'bundle.js'), js); writeFileSync(resolve(output, 'style.css'), css);
const server = createServer((request, response) => {
  response.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'self'; img-src 'self' data:; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; worker-src 'none'; frame-src 'none'; form-action 'self'; base-uri 'none'");
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  if (path === '/bundle.js') { response.setHeader('Content-Type', 'text/javascript'); response.end(js); }
  else if (path === '/style.css') { response.setHeader('Content-Type', 'text/css'); response.end(css); }
  else if (path === '/') { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/style.css"></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>'); }
  else { response.statusCode = 404; response.end('Unknown isolated resource'); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
if (process.argv.includes('--serve')) {
  console.log(`Synthetic support preview: ${base}/?view=owner`);
  console.log(`Synthetic Admin preview: ${base}/?view=parent`);
  await new Promise(done => server.once('close', done));
  process.exit(0);
}
const settle = page => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
const wait = (page, predicate) => page.waitForFunction(predicate);
const visible = async locator => { await locator.waitFor({ state: 'visible' }); };
async function geometry(page) {
  const issues = await page.evaluate(() => {
    const issues = [];
    if (document.documentElement.scrollWidth > innerWidth + 1) issues.push('document horizontal overflow');
    for (const element of document.querySelectorAll('button,textarea,.support-panel,.support-panel__header,.support-panel__footer')) {
      const rect = element.getBoundingClientRect(); if (!rect.width || !rect.height) continue;
      if (rect.left < -1 || rect.right > innerWidth + 1) issues.push(`${element.tagName}: horizontal overflow`);
      if (element.tagName === 'BUTTON' && element.scrollWidth > element.clientWidth + 2) issues.push(`button text clipped: ${element.textContent}`);
    }
    const header = document.querySelector('.support-panel__header')?.getBoundingClientRect();
    const footer = document.querySelector('.support-panel__footer')?.getBoundingClientRect();
    if (header && footer && (header.bottom > footer.top || footer.bottom > innerHeight + 1)) issues.push('dialog header/footer overlap or footer below viewport');
    return issues;
  }); assert.deepEqual(issues, []);
}
const topics = [
  { label: 'Qué puede hacer la IA', question: '¿Qué puede hacer la ayuda general de MANITO?' },
  { label: 'Revisión de MANITO', question: '¿Cómo solicito revisión del equipo MANITO?' },
  { label: 'Cuidar mis datos', question: '¿Qué datos debo evitar compartir en soporte?' },
];
const humanSubmit = page => page.getByRole('button', { name: 'Enviar al equipo MANITO', exact: true });
async function assertTopicsDisabled(page) {
  for (const topic of topics) assert.equal(await page.getByRole('button', { name: topic.label, exact: true }).isDisabled(), true);
}
async function assertNoAssist(page) {
  assert.equal(await page.evaluate(() => window.__supportQa.calls.filter(row => row.name === 'assist').length), 0);
}
const cases = [];
for (const width of [360, 390, 1280]) {
  cases.push({ name: `owner-pending-escalation-${width}`, width, query: { view: 'owner' }, async run(page, shot) {
    await visible(page.getByRole('textbox'));
    const topic = topics[[360, 390, 1280].indexOf(width)];
    await page.getByRole('button', { name: topic.label, exact: true }).click();
    await wait(page, () => window.__supportQa.controls.aiPending);
    await assertTopicsDisabled(page);
    const calls = await page.evaluate(() => window.__supportQa.calls.filter(row => ['send', 'assist'].includes(row.name)));
    assert.equal(calls.length, 2); assert.equal(calls[0].name, 'send'); assert.equal(calls[0].args[2], topic.question);
    const savedId = await page.evaluate(() => window.__supportQa.messages[0].id);
    assert.deepEqual(calls[1], { name: 'assist', args: [savedId] });
    await page.getByRole('button', { name: 'Necesito revisión de MANITO', exact: true }).waitFor();
    await geometry(page); await shot('ai-pending');
    await page.getByRole('button', { name: 'Necesito revisión de MANITO', exact: true }).click();
    await wait(page, () => window.__supportQa.thread.status === 'awaiting_admin');
    assert.equal(await page.evaluate(() => window.__supportQa.controls.aiPending), true);
    await visible(page.getByText('Tu consulta está con el equipo MANITO.', { exact: false }));
    await page.evaluate(() => window.__supportQa.releaseAi()); await settle(page);
    assert.equal(await page.evaluate(() => window.__supportQa.messages.some(row => row.role === 'assistant')), false);
    await geometry(page); await shot('escalated');
  } });
  cases.push({ name: `admin-flow-${width}`, width, query: { view: 'admin' }, async run(page, shot) {
    await page.locator('.support-thread-row').click();
    await page.getByRole('button', { name: 'Tomar revisión', exact: true }).click();
    await wait(page, () => window.__supportQa.thread.status === 'in_review');
    await page.getByRole('textbox').fill('Estamos revisando la consulta.');
    await page.getByRole('button', { name: 'Enviar respuesta', exact: true }).click();
    await visible(page.locator('.support-message').getByText('Estamos revisando la consulta.', { exact: true }));
    await page.getByRole('button', { name: 'Resolver consulta', exact: true }).click();
    await visible(page.getByRole('button', { name: 'Reabrir y responder', exact: true }));
    await geometry(page); await shot('resolved');
    await page.getByRole('textbox').fill('Revisamos nuevamente tu consulta.');
    await page.getByRole('button', { name: 'Reabrir y responder', exact: true }).click();
    await wait(page, () => window.__supportQa.thread.status === 'in_review');
    await geometry(page);
  } });
}
cases.push({ name: 'owner-error-retry-pwa', width: 390, query: { view: 'owner', failSend: '1', unavailable: '1' }, async run(page, shot) {
  const draft = 'Consulta sintetica que no debe perderse.';
  await visible(page.getByRole('textbox')); await page.getByRole('textbox').fill(draft);
  await page.evaluate(() => window.__supportQa.waitingUpdate());
  await wait(page, () => window.__supportQa.registry?.level() === 'dirty');
  assert.equal(await page.evaluate(() => window.__supportQa.pwa.activations.length), 0);
  page.once('dialog', dialog => dialog.dismiss()); await page.getByRole('button', { name: 'Cerrar soporte', exact: true }).click();
  assert.equal(await page.getByRole('textbox').inputValue(), draft);
  await humanSubmit(page).click();
  await visible(page.getByText('Synthetic send failure; retry is safe.', { exact: true }));
  assert.equal(await page.getByRole('textbox').inputValue(), draft);
  await wait(page, () => window.__supportQa.registry?.level() === 'dirty');
  assert.equal(await page.evaluate(() => window.__supportQa.pwa.activations.length), 0);
  await shot('failed-draft-protected');
  await humanSubmit(page).click();
  await wait(page, () => window.__supportQa.messages.length === 1);
  const keys = await page.evaluate(() => window.__supportQa.calls.filter(row => row.name === 'send').map(row => row.args[1])); assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
  await wait(page, () => window.__supportQa.thread.status === 'awaiting_admin');
  await assertNoAssist(page);
} });
cases.push({ name: 'owner-stale-deferred-open', width: 360, query: { view: 'owner', deferOpen: '1' }, async run(page, shot) {
  await wait(page, () => window.__supportQa.calls.some(row => row.name === 'subscribe'));
  await page.evaluate(() => { window.__supportQa.identityChange(); window.__supportQa.releaseOpen(); }); await settle(page);
  await visible(page.getByText('La sesión cambió. Cerrá soporte e ingresá nuevamente.', { exact: true }));
  assert.equal(await page.getByRole('textbox').count(), 0);
  assert.equal(await page.getByRole('heading', { name: 'Soporte de este trabajo', exact: true }).count(), 0);
  assert.equal(await page.evaluate(() => window.__supportQa.calls.filter(row => ['send', 'intent', 'messages', 'assist'].includes(row.name)).length), 0);
  await shot('identity-cleared');
} });
cases.push({ name: 'parent-admin-draft-and-busy-guards', width: 1280, query: { view: 'parent' }, async run(page, shot) {
  await page.getByRole('button', { name: 'Soporte', exact: true }).click(); await page.locator('.support-thread-row').click();
  await page.getByRole('textbox').fill('Borrador administrativo pendiente.'); await settle(page);
  page.once('dialog', dialog => dialog.dismiss()); await page.getByRole('button', { name: 'Verificaciones', exact: true }).click();
  assert.equal(await page.getByRole('textbox').inputValue(), 'Borrador administrativo pendiente.');
  page.once('dialog', dialog => dialog.dismiss()); await page.getByRole('link', { name: 'Volver a la app', exact: true }).click();
  assert.equal(await page.getByRole('textbox').inputValue(), 'Borrador administrativo pendiente.');
  await page.evaluate(() => { window.__supportQa.controls.holdAdmin = true; });
  await page.getByRole('button', { name: 'Enviar respuesta', exact: true }).click();
  await wait(page, () => window.__supportQa.calls.some(row => row.name === 'adminUpdate'));
  await page.getByRole('button', { name: 'Verificaciones', exact: true }).click();
  await visible(page.getByText('Esperá a que termine de guardarse la respuesta.', { exact: true }));
  assert.equal(await page.getByRole('textbox').count(), 1); await shot('busy-navigation-blocked');
  await page.evaluate(() => window.__supportQa.releaseAdmin());
  await visible(page.locator('.support-message').getByText('Borrador administrativo pendiente.', { exact: true }));
  await page.getByRole('textbox').fill('Descartar este borrador.'); await settle(page);
  page.once('dialog', dialog => dialog.accept()); await page.getByRole('button', { name: 'Verificaciones', exact: true }).click();
  await page.locator('.support-admin').waitFor({ state: 'detached' });
} });
for (const width of [360, 390, 1280]) {
  cases.push({ name: 'owner-private-human-' + width, width, query: { view: 'owner' }, async run(page, shot) {
    await visible(page.getByRole('textbox'));
    for (const body of [' ', 'SYNTHETIC_PRIVATE_CASE dirección inventada 123; referencia QA-PRIVATE.']) {
      await page.getByRole('textbox').fill(body); await settle(page); await assertTopicsDisabled(page);
      assert.equal(await page.getByRole('textbox').inputValue(), body);
    }
    await shot('draft-topics-disabled');
    await humanSubmit(page).click();
    await wait(page, () => window.__supportQa.thread.status === 'awaiting_admin');
    await assertNoAssist(page);
    const calls = await page.evaluate(() => window.__supportQa.calls.filter(row => ['send', 'intent'].includes(row.name)));
    assert.deepEqual(calls.map(row => row.name), ['send', 'intent']);
    assert.match(calls[0].args[2], /SYNTHETIC_PRIVATE_CASE/); assert.equal(calls[1].args[1], 'escalate');
    for (const topic of topics) assert.equal(await page.getByRole('button', { name: topic.label, exact: true }).count(), 0);
    await page.getByRole('textbox').fill('Seguimiento privado sintetico.'); await humanSubmit(page).click();
    await wait(page, () => window.__supportQa.messages.length === 2); await assertNoAssist(page);
    await geometry(page); await shot('private-human');
  } });
}
cases.push({ name: 'owner-typed-canonical-is-human', width: 390, query: { view: 'owner' }, async run(page, shot) {
  await visible(page.getByRole('textbox')); await page.getByRole('textbox').fill(topics[0].question);
  await assertTopicsDisabled(page); await humanSubmit(page).click();
  await wait(page, () => window.__supportQa.thread.status === 'awaiting_admin');
  await assertNoAssist(page); await shot('canonical-typed-human');
} });
cases.push({ name: 'owner-pending-ai-private-submit', width: 390, query: { view: 'owner' }, async run(page, shot) {
  await page.getByRole('button', { name: topics[0].label, exact: true }).click();
  await wait(page, () => window.__supportQa.controls.aiPending);
  await page.getByRole('textbox').fill('SYNTHETIC_PRIVATE_PENDING consulta para el equipo.');
  await assertTopicsDisabled(page); assert.equal(await humanSubmit(page).isEnabled(), true);
  await humanSubmit(page).click(); await wait(page, () => window.__supportQa.thread.status === 'awaiting_admin');
  assert.equal(await page.evaluate(() => window.__supportQa.calls.filter(row => row.name === 'assist').length), 1);
  await page.evaluate(() => window.__supportQa.releaseAi());
  await wait(page, () => !window.__supportQa.controls.aiPending); await settle(page);
  assert.equal(await page.evaluate(() => window.__supportQa.messages.some(row => row.role === 'assistant')), false);
  await shot('private-escalation-wins');
} });
for (const preserveDraft of [false, true]) {
cases.push({ name: preserveDraft ? 'owner-escalation-retry-preserves-new-draft' : 'owner-escalation-retry-no-duplicate', width: 390, query: { view: 'owner', failIntent: '1' }, async run(page, shot) {
  await visible(page.getByRole('textbox')); await page.getByRole('textbox').fill('SYNTHETIC_PRIVATE_RETRY');
  await humanSubmit(page).click();
  await wait(page, () => window.__supportQa.calls.some(row => row.name === 'intent'));
  await visible(page.getByText('Mensaje guardado; no pudimos confirmar el envío a revisión', { exact: false }));
  assert.equal(await page.evaluate(() => window.__supportQa.thread.status), 'ai'); await assertNoAssist(page);
  if (preserveDraft) {
    await page.getByRole('textbox').fill('NEVER_SEND_DRAFT');
    await wait(page, () => window.__supportQa.registry?.level() === 'dirty');
  }
  await shot('saved-handoff-unconfirmed');
  await page.getByRole('button', { name: 'Reintentar revisión', exact: true }).click();
  await wait(page, () => window.__supportQa.thread.status === 'awaiting_admin');
  const calls = await page.evaluate(() => window.__supportQa.calls);
  assert.equal(calls.filter(row => row.name === 'send').length, 1);
  assert.equal(calls.filter(row => row.name === 'intent').length, 2);
  assert.equal(await page.evaluate(() => window.__supportQa.messages.length), 1); await assertNoAssist(page);
  if (preserveDraft) {
    assert.equal(await page.getByRole('textbox').inputValue(), 'NEVER_SEND_DRAFT');
    assert.equal(calls.filter(row => row.name === 'send')[0].args[2], 'SYNTHETIC_PRIVATE_RETRY');
    assert.equal(await page.evaluate(() => window.__supportQa.messages.some(row => row.body.includes('NEVER_SEND_DRAFT'))), false);
    await wait(page, () => window.__supportQa.registry?.level() === 'dirty');
    await page.evaluate(() => window.__supportQa.waitingUpdate()); await settle(page);
    assert.equal(await page.evaluate(() => window.__supportQa.pwa.activations.length), 0);
    page.once('dialog', dialog => dialog.dismiss());
    await page.getByRole('button', { name: 'Cerrar soporte', exact: true }).click();
    assert.equal(await page.getByRole('textbox').inputValue(), 'NEVER_SEND_DRAFT');
    await shot('retry-preserved-unsent-draft');
  }
} });
}
cases.push({ name: 'owner-topic-busy-save-retry', width: 360, query: { view: 'owner', failSend: '1', holdSend: '1' }, async run(page, shot) {
  await page.getByRole('button', { name: topics[0].label, exact: true }).click();
  await wait(page, () => window.__supportQa.calls.some(row => row.name === 'send'));
  await assertTopicsDisabled(page); await assertNoAssist(page); await shot('save-busy');
  await page.evaluate(() => window.__supportQa.releaseSend());
  await visible(page.getByText('Synthetic send failure; retry is safe.', { exact: true })); await assertNoAssist(page);
  await page.getByRole('button', { name: topics[0].label, exact: true }).click();
  await wait(page, () => window.__supportQa.controls.aiPending);
  const keys = await page.evaluate(() => window.__supportQa.calls.filter(row => row.name === 'send').map(row => row.args[1]));
  assert.equal(keys.length, 2); assert.equal(keys[0], keys[1]);
  await page.evaluate(() => window.__supportQa.releaseAi());
  await visible(page.locator('.support-message').getByText('Orientacion sintetica. Podes pedir revision humana.', { exact: true }));
  assert.equal(await page.evaluate(() => window.__supportQa.messages.length), 2); await shot('static-reply');
} });
cases.push({ name: 'owner-resolved-reopen-stays-human', width: 390, query: { view: 'owner', resolved: '1' }, async run(page, shot) {
  await page.getByRole('button', { name: 'Solicitar nueva revisión', exact: true }).click();
  await wait(page, () => window.__supportQa.thread.status === 'awaiting_admin');
  await page.getByRole('textbox').fill('Consulta reabierta sintetica.'); await humanSubmit(page).click();
  await wait(page, () => window.__supportQa.messages.length === 1); await assertNoAssist(page);
  for (const topic of topics) assert.equal(await page.getByRole('button', { name: topic.label, exact: true }).count(), 0);
  await shot('reopened-human');
} });
let browser; const results = [];
try {
  const { chromium } = await import(pathToFileURL(process.env.MANITO_PLAYWRIGHT_MODULE || 'C:/Users/JereR/AppData/Local/ManitoCoordination/browser-runtime/node_modules/playwright/index.mjs').href);
  browser = await chromium.launch({ headless: true, channel: 'msedge' });
  for (const test of cases) {
    const context = await browser.newContext({ viewport: { width: test.width, height: test.width === 360 ? 800 : test.width === 390 ? 844 : 900 }, serviceWorkers: 'block' });
    const errors = [], external = []; const result = { name: test.name, status: 'PASS', screenshots: [], errors, external };
    await context.route('**/*', route => { if (new URL(route.request().url()).origin === base) return route.continue(); external.push(route.request().url()); return route.abort(); });
    const page = await context.newPage(); page.setDefaultTimeout(8000);
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    const shot = async label => { const name = `${test.name}-${label}.png`; await page.screenshot({ path: resolve(output, name), fullPage: true }); result.screenshots.push(name); };
    try { await page.goto(`${base}/?${new URLSearchParams(test.query)}`); await test.run(page, shot); }
    catch (error) { result.status = 'FAIL'; result.error = error.message; }
    finally {
      await shot('final'); result.calls = await page.evaluate(() => window.__supportQa?.calls || []).catch(() => []);
      if (errors.length || external.length) result.status = 'HARNESS_ERROR';
      results.push(result); console.log(JSON.stringify({ name: result.name, status: result.status, error: result.error, errors, external })); await context.close();
    }
  }
} finally {
  if (browser) await browser.close(); await new Promise(done => server.close(done));
  writeFileSync(resolve(output, 'results.json'), JSON.stringify(results, null, 2)); console.log(`Evidence: ${output}`);
}
if (results.some(result => result.status !== 'PASS')) process.exitCode = 1;

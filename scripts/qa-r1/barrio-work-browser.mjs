import assert from 'node:assert/strict';
import { runCases, openJobs, settle } from './harness.mjs';

const cases = [];
for (const [status, extra, payment, actor] of [
  ['accepted','','','professional'], ['en_camino'], ['en_sitio'], ['en_sitio','','','professional'],
  ['trabajando','pending'], ['trabajando','approved'], ['trabajando','approved','','professional'], ['completed','approved','pending'],
  ['completed','approved','reported','professional'], ['completed','approved','confirmed'],
]) {
  const key = [status,extra,payment,actor].filter(Boolean).join('-');
  const complete = status === 'completed';
  const query = { scenario: complete ? 'completed' : 'accepted', barrioWork:'yes', status, actor:actor || 'client',
    ...(extra && { extra }), ...(payment && {payment}), ...(payment === 'confirmed' && {paid:'yes'}) };
  cases.push({name: 'barrio-work-' + key, query, async run(page) {
    await openJobs(page);
    if (complete) await page.getByRole('tab',{name:'Historial',exact:true}).click();
    const card = page.locator('article.v6-order');
    await card.waitFor();
    await settle(page);
    assert.equal(await card.locator('.v6-pin-callout').count(), !actor && ['en_sitio','trabajando'].includes(status) ? 1 : 0);
    const target = extra === 'pending' ? '.v6-agreement-changes' : complete ?
      (payment === 'confirmed' ? '.v6-closure-summary' : '.v6-payment-box.action') :
      status === 'trabajando' ? '.v6-closure-checkpoint' : '.barrio-work-status';
    const section = card.locator(target).first();
    await section.evaluate(el => el.scrollIntoView({block:'start',behavior:'instant'}));
    await page.screenshot({path:'outputs/qa-r1/work-' + key + '.png'});
    if (actor && status === 'trabajando') {
      const panel = card.locator('.v6-evidence-details');
      await panel.locator('summary').click();
      await panel.evaluate(el => el.scrollIntoView({block:'start',behavior:'instant'}));
      await page.screenshot({path:'outputs/qa-r1/work-evidence.png'});
    }
    if (extra === 'pending') {
      assert.match(await section.innerText(), /18[.]000/);
      assert.match(await section.innerText(), /19[.]250/);
      await section.getByRole('button',{name:'Aprobar modificación'}).click();
      await card.locator('.v6-closure-checkpoint .total').filter({hasText:/19[.]250/}).waitFor();
      assert.equal(await card.locator('.barrio-extra-total').count(),0);
    }
    if (complete) assert.match(await section.innerText(), /19[.]250/);
    if (actor) assert.doesNotMatch(await card.innerText(), /1234|9876/);
  }});
}
await runCases(cases);

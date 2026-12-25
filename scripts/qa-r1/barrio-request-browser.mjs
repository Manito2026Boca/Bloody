import assert from 'node:assert/strict';
import { runCases, calls, settle } from './harness.mjs';

const cases = [360,390,1280].map(width => ({
  name: 'barrio-request-' + width, width, height: width === 360 ? 800 : 844, touch: true,
  query: { scenario: 'recommendations', tasks: 'yes', catalog: 'barrio', clientCircuit: 'real' },
  async run(page) {
    const stage = page.locator('.v6-request-stage');
    const next = () => page.locator('.v6-request-actions button').last().tap();
    const shot = async name => {
      await settle(page);
      await page.screenshot({ path: 'outputs/qa-r1/request-' + width + '-' + name + '.png' });
      assert(await stage.evaluate(el => el.scrollWidth <= el.clientWidth + 1), name);
    };
    const checkLast = async selector => {
      const el = stage.locator(selector).last();
      await el.evaluate(node => node.scrollIntoView({block:'center',behavior:'instant'}));
      assert(await el.evaluate(node => {
        const box = node.getBoundingClientRect();
        const bottom = Math.min(...['.v6-request-actions','.v6-bottom'].map(s => document.querySelector(s).getBoundingClientRect().top));
        return box.bottom <= bottom + 1 && node.contains(document.elementFromPoint(box.left + box.width/2, box.top + box.height/2));
      }), selector);
    };
    await page.locator('.v6-service').first().tap();
    await stage.getByText('Pérdidas de agua').tap();
    await stage.locator('textarea').fill('Pierde agua debajo de la pileta de la cocina.');
    await stage.locator('textarea').blur();
    await shot('need');
    await checkLast('.v6-upload-field');
    await next();
    await shot('place');
    await next();
    await shot('mode');
    await checkLast('.v6-mode-row');
    await stage.getByText('Ahora', { exact:true }).tap();
    await next();
    await stage.getByRole('button',{name:/Elegir profesional/}).tap();
    await stage.locator('.v6-pro-card').tap();
    await shot('pro');
    assert.match(await stage.locator('.barrio-candidate-price').innerText(), /18[.]?000/);
    await checkLast('.v6-choice-grid.three button');
    await stage.getByRole('button',{name:/Efectivo/}).tap();
    await shot('payment');
    await next();
    await shot('review');
    const review = await stage.locator('.v6-review-list').innerText();
    for (const value of [/Pérdidas de agua/, /Profesional sintetico R1/, /Efectivo/, /18[.]?000/, /todavía no es un precio acordado/]) assert.match(review,value);
    const rows = stage.locator('.v6-review-list > div');
    for (const row of await rows.all()) {
      await row.evaluate(node => node.scrollIntoView({block:'center',behavior:'instant'}));
      assert(await row.evaluate(node => {
        const { top, bottom, left, width } = node.getBoundingClientRect();
        return [top + 3, bottom - 3].every(y => node.contains(document.elementFromPoint(left + width/2, y)));
      }), 'Every review row must be readable, including the estimate');
    }
    await checkLast('.v6-next-step');
    await shot('summary');
    await page.locator('.v6-request-actions button').first().tap();
    assert.equal(await stage.locator('.v6-pro-card').getAttribute('aria-pressed'),'true');
    await next();
    assert.equal((await calls(page,'createV6Order')).length,0);
  }
}));
await runCases(cases);

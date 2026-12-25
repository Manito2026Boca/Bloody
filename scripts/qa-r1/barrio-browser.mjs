import assert from 'node:assert/strict';
import { runCases, calls } from './harness.mjs';

const cases = [360,390,1280].map(width => ({
  name: 'barrio-home-' + width, width, height: width === 360 ? 800 : 844,
  query: { scenario: 'completed', catalog: 'barrio', clientCircuit: 'real' },
  async run(page) {
    await page.locator('.barrio-repeat').waitFor();
    assert.equal(await page.locator('.barrio-grid .v6-service').count(), 5);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: 'outputs/qa-r1/barrio-' + width + '.png' });
    await page.getByRole('button', { name: 'Ver todos los servicios' }).click();
    assert.equal(await page.locator('.barrio-list .v6-service').count(), 7);
    await page.getByRole('button', { name: 'Ver menos servicios' }).click();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(() => document.querySelector('.barrio-repeat button').getBoundingClientRect().bottom <= document.querySelector('.v6-bottom').getBoundingClientRect().top);
    await page.locator('.barrio-repeat button').click();
    assert.match(await page.locator('.v6-request-stage textarea').inputValue(), /Reparacion sintetica/);
    assert.equal((await calls(page, 'createV6Order')).length, 0);
  }
}));
cases.push({
  name: 'barrio-qa-360', width: 360, height: 800, query: { scenario: 'completed', catalog: 'barrio' },
  async run(page) {
    await page.getByText('Modo de prueba · QA').waitFor();
    await page.locator('.barrio-repeat button').scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(() => document.querySelector('.barrio-repeat button').getBoundingClientRect().bottom <= document.querySelector('.v6-bottom').getBoundingClientRect().top);
  }
}, {
  name: 'barrio-search', query: { catalog: 'barrio' },
  async run(page) {
    assert.equal(await page.locator('.barrio-repeat').count(), 0);
    const q = page.locator('.barrio-search textarea');
    await q.fill('zzzzzzz');
    await page.locator('.barrio-list .v6-service').first().click();
    assert.equal(await page.locator('.v6-request-stage textarea').inputValue(), 'zzzzzzz');
    await page.locator('.v6-request-actions').getByText('Atrás').click();
    await page.getByLabel('Borrar búsqueda').click();
    await q.fill('plomero');
    await page.locator('.v6-recommendation').waitFor();
  }
}, {
  name: 'barrio-active', query: { scenario: 'active', catalog: 'barrio' },
  async run(page) {
    await page.locator('.v6-focus-card').waitFor();
    assert(await page.evaluate(() => document.querySelector('.v6-focus-card').getBoundingClientRect().top < document.querySelector('.barrio-search').getBoundingClientRect().top));
  }
});
await runCases(cases);

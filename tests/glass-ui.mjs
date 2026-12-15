// Desktop Chromium viewports approximate Android WebView geometry; not a device performance test.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createReadStream, mkdirSync, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { chromium } from 'playwright';

const mime = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2' };
const root = resolve('www');
const server = createServer((req, res) => {
  const relative = new URL(req.url, 'http://localhost').pathname.replace(/^\//, '') || 'index.html';
  const file = resolve(root, relative);
  if (!file.startsWith(root + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
    res.writeHead(404).end();
    return;
  }
  res.setHeader('content-type', mime[extname(file)] || 'application/octet-stream');
  createReadStream(file).pipe(res);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch({ headless: true });
const out = 'glass-preview';
mkdirSync(out, { recursive: true });

async function context(w, h) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
  await c.route('**/*', (route) => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  await c.addInitScript(() => {
    if (!localStorage.getItem('glass-ui-seeded')) {
      localStorage.setItem('glass-ui-seeded', '1');
      localStorage.setItem('rez.settings', JSON.stringify({ theme: 'glass-violet', intro: false, fullscreen: false }));
      localStorage.setItem('rez.journal', JSON.stringify([{ at: 1760000000000, where: 'Тест', msg: 'Контрольная запись журнала' }]));
    }
    window.themeSnapshots = 0;
    document.startViewTransition = () => { window.themeSnapshots++; throw new Error('Glass theme must not use a screenshot transition'); };
  });
  const page = await c.newPage();
  await page.goto(origin);
  await page.getByRole('button', { name: 'Профиль', exact: true }).click();
  await page.locator('[data-pick-theme="glass-violet"]').waitFor();
  return { c, page };
}

const checkChrome = (page) => page.evaluate(() => {
  const header = document.querySelector('.tab-pane:not([hidden]) .page-head');
  const sidebar = document.querySelector('.tabbar');
  const headStyle = getComputedStyle(header);
  const sideStyle = getComputedStyle(sidebar);
  const rect = header.getBoundingClientRect();
  return {
    radius: headStyle.borderTopLeftRadius,
    sideRadius: sideStyle.borderTopLeftRadius,
    headerBlur: headStyle.backdropFilter,
    navBlur: sideStyle.backdropFilter,
    top: rect.top,
    left: rect.left,
    bottom: rect.bottom,
    right: rect.right,
    sideRight: sidebar.getBoundingClientRect().right,
    width: innerWidth,
    mode: document.documentElement.dataset.glassFinish,
  };
});

try {
  const { c, page } = await context(1280, 800);
  const initial = await checkChrome(page);
  assert.equal(initial.radius, '28px');
  assert.equal(initial.sideRadius, initial.radius);
  assert.ok(initial.left > initial.sideRight && initial.right < initial.width, 'header floats clear of the sidebar and viewport edge');
  assert.equal(initial.mode, 'frosted');
  assert.match(initial.navBlur, /blur\(13px\)/);
  assert.equal(initial.headerBlur, 'none', 'no filter above the list at rest');

  const finish = (kind) => page.locator('.glass-finish[data-finish="' + kind + '"]');
  await finish('frosted').scrollIntoViewIfNeeded();
  await page.locator('.tab-pane:not([hidden]) .page').evaluate((p) => { if (p.scrollTop < 16) p.scrollTop = 90; });
  await page.locator('.tab-pane:not([hidden]) .page-head.scrolled').waitFor();
  assert.match((await checkChrome(page)).headerBlur, /blur\(13px\)/);
  await page.screenshot({ path: out + '/tablet-frosted.png' });
  await finish('clear').click();
  const clear = await checkChrome(page);
  assert.equal(clear.mode, 'clear');
  assert.match(clear.navBlur, /blur\(6px\)/);
  assert.equal(clear.radius, clear.sideRadius);
  await page.screenshot({ path: out + '/tablet-clear.png' });

  for (const id of ['glass-light', 'glass-black', 'dark', 'glass-violet']) {
    await page.locator('[data-pick-theme="' + id + '"]').click();
    assert.equal(await page.locator('html').getAttribute('data-theme'), id);
  }
  assert.equal(await page.evaluate(() => window.themeSnapshots), 0);
  assert.equal(await page.locator('html').getAttribute('data-glass-finish'), 'clear');
  const effects = page.getByRole('checkbox', { name: /Живое размытие стекла/ });
  await effects.uncheck();
  assert.equal((await checkChrome(page)).navBlur, 'none');
  await page.reload();
  await page.getByRole('button', { name: 'Профиль', exact: true }).click();
  await page.locator('[data-pick-theme="glass-violet"]').waitFor();
  assert.equal((await checkChrome(page)).mode, 'clear');
  assert.equal((await checkChrome(page)).navBlur, 'none');
  await effects.check();

  const journal = page.locator('#profile-error-journal');
  await page.getByRole('button', { name: 'Показать журнал ошибок' }).waitFor();
  assert.equal(await journal.isVisible(), false);
  await page.getByRole('button', { name: 'Показать журнал ошибок' }).click();
  assert.equal(await journal.getByText('Контрольная запись журнала').isVisible(), true);
  await page.getByRole('button', { name: 'Свернуть журнал ошибок' }).click();
  assert.equal(await journal.isVisible(), false);
  await page.reload();
  await page.getByRole('button', { name: 'Профиль', exact: true }).click();
  await page.getByRole('button', { name: 'Показать журнал ошибок' }).waitFor();
  assert.equal(await journal.isVisible(), false);
  await c.close();

  const phone = await context(390, 844);
  const info = await checkChrome(phone.page);
  assert.equal(info.radius, '24px');
  assert.ok(info.left > 0 && info.right < info.width);
  await phone.page.screenshot({ path: out + '/phone-frosted.png' });
  await phone.c.close();
  console.log('Tablet and phone glass layout, controls, persistence and diagnostic collapse passed.');
} finally {
  await browser.close();
  server.close();
}

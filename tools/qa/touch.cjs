// Real multi-touch input on phone-sized screens, both ways up. Usage: node tools/qa/touch.cjs [url]
const { chromium } = require('playwright');
const fs = require('fs');
const URL_ = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = process.env.QA_OUT || '/tmp/dino-qa';
fs.mkdirSync(OUT, { recursive: true });

async function run(browser, name, viewport) {
  const problems = [];
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text().slice(0, 160)); });
  const step = async (n, f) => { try { await f(); console.log('OK  ', name, n); } catch (e) { console.log('FAIL', name, n, '-', e.message.split('\n')[0]); problems.push(n); } };
  const ok = (v, m) => { if (!v) throw new Error(m); };
  await page.goto(`${URL_}?quick=1&seed=2024&neutrals=0&fog=0`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__dk && window.__dk.game, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, ...pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
  const tap = async (x, y) => { await touch('touchStart', [x, y]); await touch('touchEnd'); };
  const shot = (n) => page.screenshot({ path: `${OUT}/touch-${name}-${n}.png` });
  const cam = () => page.evaluate(() => { const v = window.__dk.view; return { x: v.world.x, y: v.world.y, z: v.zoom }; });
  const sel = () => page.evaluate(() => [...window.__dk.game.selected].map((id) => window.__dk.game.world.entities.get(id).defId));
  const unitAt = (def) => page.evaluate((def) => {
    const { game, view } = window.__dk; const e = [...game.world.entities.values()].find((e) => e.owner === 0 && e.defId === def);
    return { id: e.id, x: view.world.x + (e.x / 1000) * 64 * view.zoom, y: view.world.y + (e.y / 1000 - 0.8) * 64 * view.zoom };
  }, def);
  const order = (id) => page.evaluate((id) => window.__dk.game.world.entities.get(id).order.type, id);
  const btn = (n) => page.getByRole('button', { name: n, exact: true });
  const mid = { x: viewport.width / 2, y: viewport.height * 0.4 };
  /** A spot with no unit near it and no HUD over it. */
  const openGround = () => page.evaluate(() => {
    const { game, view } = window.__dk;
    const at = [...game.world.entities.values()].map((e) => [view.world.x + (e.x / 1000) * 64 * view.zoom, view.world.y + (e.y / 1000 - 1) * 64 * view.zoom]);
    for (let y = 110; y < innerHeight * 0.5; y += 10) for (let x = 20; x < innerWidth - 20; x += 10) {
      // Fingers snap to nearby buttons, so keep clear of the HUD on every side.
      const clear = [[0, 0], [-25, 0], [25, 0], [0, -25], [0, 25]].every(([dx, dy]) => (document.elementFromPoint(x + dx, y + dy) || {}).tagName === 'CANVAS');
      if (clear && at.every(([a, b]) => Math.hypot(a - x, b - y) > 100)) return [x, y];
    }
    return null;
  });

  await step('nothing in the HUD is off screen or overlapping', async () => {
    const bad = await page.evaluate(() => {
      const els = ['.hud-top__panel', '.hud-ctl', '.hud-hero', '.hud-touch', '.hud-mm', '.hud-sel', '.hud-card'].map((s) => [s, document.querySelector(s).getBoundingClientRect()]).filter(([, r]) => r.width > 0);
      const out = [];
      els.forEach(([s, r], i) => {
        if (r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push(`${s} off screen`);
        for (const [t, q] of els.slice(i + 1)) if (r.left < q.right - 1 && q.left < r.right - 1 && r.top < q.bottom - 1 && q.top < r.bottom - 1) out.push(`${s} over ${t}`);
      });
      return out;
    });
    ok(bad.length === 0, bad.join(', '));
  });
  await step('drag pans the camera', async () => {
    const a = await cam();
    await touch('touchStart', [mid.x, mid.y]);
    for (let i = 1; i <= 3; i++) await touch('touchMove', [mid.x - i * 20, mid.y]);
    await touch('touchEnd');
    const b = await cam();
    ok(Math.abs(b.x - a.x + 60) < 12, `moved ${b.x - a.x}`);
    ok((await sel()).length === 1, 'selection changed');
  });
  await step('pinch zooms', async () => {
    const a = await cam();
    await touch('touchStart', [mid.x - 30, mid.y], [mid.x + 30, mid.y]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [mid.x - 30 - i * 3, mid.y], [mid.x + 30 + i * 3, mid.y]);
    await touch('touchEnd');
    const b = await cam();
    ok(b.z > a.z * 1.3, `zoom ${a.z} to ${b.z}`);
    await page.evaluate(() => { window.__dk.view.zoom = 0.5; });
  });
  await step('Base button returns to the base', async () => { await btn('Go to your next base').tap(); await page.waitForTimeout(1200); ok((await sel()).join() === 'siege_corps', await sel()); });
  await step('tap selects a unit, then tap on ground sends it there', async () => {
    await page.evaluate(() => { const { game, view } = window.__dk; const e = [...game.world.entities.values()].find((e) => e.owner === 0 && e.defId === 'royal_guard'); view.centerOnTile(e.x / 1000, e.y / 1000 + 1, game); });
    const u = await unitAt('royal_guard');
    await tap(u.x, u.y);
    ok((await sel()).join() === 'royal_guard', `selected ${await sel()}`);
    const free = await openGround();
    ok(free, 'no empty ground in view');
    await tap(...free);
    await page.waitForTimeout(250);
    const u2 = await page.evaluate(() => [...window.__dk.game.selected][0]);
    ok((await order(u2)) === 'attackMove', `order ${await order(u2)}`);
  });
  await step('Army selects every unit; Attack then tap attack-moves', async () => {
    await btn('Select all your units').tap();
    ok((await sel()).length >= 3, `selected ${(await sel()).length}`);
    await page.waitForTimeout(250);
    await shot('army');
    await page.locator('.cmd', { hasText: 'Attack' }).tap();
    await tap(mid.x, mid.y - 20);
    await page.waitForTimeout(250);
    const o = await page.evaluate(() => { const g = window.__dk.game; return [...g.selected].map((id) => g.world.entities.get(id).order.type); });
    ok(o.includes('attackMove') || o.includes('attack'), `orders ${o}`);
  });
  await step('Queue, then two taps, gives two orders in turn', async () => {
    await btn('Queue orders').tap();
    const spot = await openGround();
    ok(spot, 'no empty ground in view');
    await tap(...spot);
    await page.waitForTimeout(400);
    // The army is on its way to the first spot, so look again for open ground.
    await tap(...(await openGround()));
    await page.waitForTimeout(250);
    const n = await page.evaluate(() => { const g = window.__dk.game; return Math.max(...[...g.selected].map((id) => g.world.entities.get(id).plan.length)); });
    await shot('queue');
    await btn('Queue orders').tap();
    ok(n >= 1, `${n} queued`);
  });
  await step('Box, then drag, selects several', async () => {
    await btn('Clear the selection').tap();
    ok((await sel()).length === 0, 'not cleared');
    await page.waitForTimeout(150);
    await shot('empty');
    await btn('Draw a selection box').tap();
    await touch('touchStart', [6, 60]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [6 + ((viewport.width - 12) * i) / 5, 60 + ((viewport.height * 0.6 - 60) * i) / 5]);
    await touch('touchEnd');
    ok((await sel()).length > 1, `selected ${(await sel()).length}`);
  });
  await step('hold and drag also draws a box', async () => {
    await btn('Clear the selection').tap();
    await touch('touchStart', [6, 60]);
    await page.waitForTimeout(700);
    await touch('touchMove', [viewport.width / 2, viewport.height / 3]);
    await touch('touchMove', [viewport.width - 6, viewport.height * 0.6]);
    await touch('touchEnd');
    ok((await sel()).length > 1, `selected ${(await sel()).length}`);
  });
  await step('plant, then train a unit', async () => {
    await btn('Go to your next base').tap();
    await page.locator('.cmd', { hasText: 'Occupy' }).tap();
    await page.waitForFunction(() => window.__dk.game.carriers()[0].state === 'planted', null, { timeout: 25000 });
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^Train Flanker/ }).tap();
    await page.waitForFunction(() => window.__dk.game.carriers()[0].queue.length > 0, null, { timeout: 5000 });
    await page.waitForTimeout(300);
    await shot('base');
  });
  await step('holding a button explains it without pressing it', async () => {
    const n = await page.evaluate(() => window.__dk.game.carriers()[0].queue.length);
    const b = await page.getByRole('button', { name: /^Train Flanker/ }).boundingBox();
    await touch('touchStart', [b.x + b.width / 2, b.y + b.height / 2]);
    await page.waitForTimeout(900);
    const on = await page.evaluate(() => { const t = document.querySelector('.dk-tip.is-on'); const r = t && t.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0; });
    await shot('tip');
    await touch('touchEnd');
    ok(on, 'no tooltip on screen');
    await page.waitForTimeout(300);
    ok((await page.evaluate(() => window.__dk.game.carriers()[0].queue.length)) <= n, 'the hold also trained a unit');
    ok(!(await page.evaluate(() => document.querySelector('.dk-tip.is-on'))), 'tooltip stuck');
  });
  await step('menu opens and resumes', async () => {
    await btn('Menu').tap();
    await page.waitForTimeout(500);
    await shot('menu');
    await page.locator('.dk-pause__box').getByRole('button', { name: /Resume/ }).tap({ timeout: 5000 });
    await page.waitForTimeout(400);
    ok(!(await page.evaluate(() => window.__dk.game.paused)), 'still paused');
  });
  await step('the first mission starts and words its hint for touch', async () => {
    await page.evaluate(() => window.__dkHooks.startMission('first-roots'));
    // The opening scene: the chapter card, then every line, by tapping alone.
    await btn('Begin chapter').tap();
    await page.waitForTimeout(500);
    const q = await page.locator('.dk-story__box').boundingBox();
    ok(q.x >= 0 && q.x + q.width <= viewport.width && q.y >= 0 && q.y + q.height <= viewport.height, 'dialogue off screen');
    await shot('scene');
    for (let i = 0; i < 40 && (await page.locator('.dk-story').count()); i++) {
      await page.touchscreen.tap(q.x + q.width / 2, q.y + q.height / 3);
      await page.waitForTimeout(150);
    }
    ok((await page.locator('.dk-story').count()) === 0, 'tapping did not finish the scene');
    await page.waitForSelector('.dk-modal__box');
    await page.waitForTimeout(500);
    await shot('brief');
    const r = await page.locator('.dk-modal__box').boundingBox();
    ok(r.x >= 0 && r.x + r.width <= viewport.width && r.y >= 0 && r.y + r.height <= viewport.height, 'briefing off screen');
    await page.locator('.dk-modal__box').getByRole('button', { name: 'Start mission' }).tap();
    await page.waitForFunction(() => window.__dk.game.mission && window.__dk.game.guide, null, { timeout: 30000 });
    await page.waitForTimeout(400);
    await shot('mission');
    const t = await page.locator('.hud-note').innerText();
    ok(/tap/i.test(t) && !/press|click/i.test(t), t);
  });
  await ctx.close();
  return problems;
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const all = (await Promise.all([run(browser, 'portrait', { width: 390, height: 844 }), run(browser, 'landscape', { width: 740, height: 360 })])).flat();
  console.log('problems:', all.length ? all : 'none');
  await browser.close();
  process.exit(all.length ? 1 : 0);
})();

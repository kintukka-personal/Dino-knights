// Queued orders, holding a position, champion powers, and saving a battle and resuming it. Usage: node tools/qa/orders.cjs [url]
const { chromium } = require('playwright');
const fs = require('fs');
const URL_ = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = process.env.QA_OUT || '/tmp/dino-qa';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => problems.push(e.message));
  const step = async (n, f) => { try { await f(); console.log('OK  ', n); } catch (e) { console.log('FAIL', n, '-', e.message.split('\n')[0]); problems.push(n); } };
  const ok = (v, m) => { if (!v) throw new Error(m); };
  const shot = (n) => page.screenshot({ path: `${OUT}/orders-${n}.png` });
  const inGame = () => page.waitForFunction(() => window.__dk && window.__dk.game, null, { timeout: 60000 });
  const guard = () => page.evaluate(() => { const g = window.__dk.game; const e = [...g.world.entities.values()].find((e) => e.owner === 0 && e.defId === 'royal_guard'); return { id: e.id, order: e.order.type, plan: e.plan.map((o) => o.type) }; });
  const pick = (def) => page.evaluate((def) => { const g = window.__dk.game; g.selected.clear(); for (const e of g.world.entities.values()) if (e.owner === 0 && e.defId === def) { g.selected.add(e.id); break; } }, def);

  await page.goto(`${URL_}?quick=1&seed=2024&neutrals=0&fog=0`, { waitUntil: 'load' });
  await inGame();
  await page.waitForTimeout(1500);

  await step('Shift and right-click queues stops, drawn on the ground', async () => {
    await pick('royal_guard');
    await page.mouse.click(420, 300, { button: 'right' });
    await page.keyboard.down('Shift');
    await page.mouse.click(700, 220, { button: 'right' });
    await page.mouse.click(900, 330, { button: 'right' });
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    const g = await guard();
    ok(g.plan.length === 2, `plan ${g.plan}`);
    await shot('route');
  });
  await step('Shift+D holds at the last stop', async () => {
    await page.keyboard.press('Shift+D');
    await page.waitForTimeout(200);
    const g = await guard();
    ok(g.plan.at(-1) === 'hold', `plan ${g.plan}`);
  });
  await step('D drops the plan and holds now', async () => {
    await page.keyboard.press('d');
    await page.waitForTimeout(200);
    const g = await guard();
    ok(g.order === 'hold' && g.plan.length === 0, `order ${g.order}, plan ${g.plan}`);
    await shot('hold');
  });
  await step('a base walks to a stop, then occupies it', async () => {
    await pick('siege_corps');
    await page.mouse.click(700, 330, { button: 'right' });
    await page.keyboard.press('Shift+P');
    await page.waitForTimeout(200);
    const plan = await page.evaluate(() => window.__dk.game.carriers()[0].plan.map((o) => o.type));
    ok(plan.join() === 'plant', `plan ${plan}`);
    await shot('plan-base');
    await page.evaluate(() => { window.__dk.game.speed = 8; });
    await page.waitForFunction(() => window.__dk.game.carriers()[0].state === 'planted', null, { timeout: 30000 });
  });
  let before;
  await step('quitting keeps the battle and says so', async () => {
    await page.waitForFunction(() => window.__dk.game.world.tick > 1500, null, { timeout: 30000 });
    await pick('royal_guard');
    await page.keyboard.press('Control+2');
    for (let i = 0; i < 4 && !(await page.evaluate(() => window.__dk.game.paused)); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    before = await page.evaluate(() => { const g = window.__dk.game; return { tick: g.world.tick, feed: g.world.players[0].feed, units: g.world.entities.size }; });
    await page.locator('.dk-pause__box').getByRole('button', { name: /quit/i }).click();
    await page.waitForTimeout(500);
    await shot('quit');
  });
  await step('the title offers it after a reload', async () => {
    await page.goto(URL_, { waitUntil: 'load' });
    await page.getByRole('button', { name: /^resume battle/i }).waitFor({ timeout: 20000 });
    await page.waitForTimeout(1200);
    await shot('title');
  });
  await step('resuming rebuilds the same battle, paused', async () => {
    await page.getByRole('button', { name: /^resume battle/i }).click();
    await inGame();
    await page.waitForFunction((t) => window.__dk.game.world.tick >= t, before.tick, { timeout: 60000 });
    await page.waitForTimeout(800);
    const now = await page.evaluate(() => { const g = window.__dk.game; return { tick: g.world.tick, feed: g.world.players[0].feed, units: g.world.entities.size, paused: g.paused, group: (g.groups.get(2) || []).length }; });
    ok(now.tick === before.tick && now.feed === before.feed && now.units === before.units, `${JSON.stringify(before)} became ${JSON.stringify(now)}`);
    ok(now.paused, 'not paused');
    ok(now.group === 1, `group 2 holds ${now.group}`);
    await shot('resumed');
    await page.keyboard.press('b');
    await page.waitForTimeout(600);
    ok((await page.evaluate(() => window.__dk.game.world.tick)) > before.tick, 'the clock did not start');
  });
  for (const realm of ['crown', 'horde', 'marsh']) {
    await step(`the ${realm} champion casts Q, W and E`, async () => {
      await page.goto(`${URL_}?quick=1&seed=2024&neutrals=0&fog=0&realm=${realm}`, { waitUntil: 'load' });
      await inGame();
      await page.waitForTimeout(1200);
      await page.evaluate(() => { const g = window.__dk.game; const c = [...g.world.entities.values()].find((e) => e.owner === 0 && e.defId === 'champion'); window.__dkHero = c.id; g.world.players[0].champion.level = 6; g.selected.clear(); g.selected.add(c.id); window.__dk.view.centerOnTile(c.x / 1000, c.y / 1000 + 1, g); });
      await page.waitForTimeout(400);
      const names = await page.locator('.hud-pow__name').allInnerTexts();
      const cut = await page.evaluate(() => [...document.querySelectorAll('.hud-pow__name')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
      for (const k of ['q', 'w', 'e']) { await page.keyboard.press(k); await page.waitForTimeout(250); await page.screenshot({ path: `${OUT}/power-${realm}-${k}.png` }); }
      const cds = await page.evaluate(() => document.querySelectorAll('.hud-pow').length && [...document.querySelectorAll('.hud-pow__cd')].map((e) => e.textContent));
      console.log('      ', names.join(' / '), '| cooldowns', cds.join(' '));
      ok(cut.length === 0, `cut off: ${cut}`);
      ok(cds.length === 3 && cds.every((t) => Number(t) > 0), `cooldowns ${cds}`);
    });
  }
  console.log('problems:', problems.length ? problems : 'none');
  await browser.close();
  process.exit(problems.length ? 1 : 0);
})();

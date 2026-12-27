const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:5173/';
const out = process.env.QA_OUT || '/tmp/dino-qa'; require('fs').mkdirSync(out, { recursive: true });
const log = (...a) => console.log(...a);
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push('[console] ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => problems.push('[pageerror] ' + e.message));
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  const step = async (name, fn) => { try { await fn(); log('OK  ', name); } catch (e) { log('FAIL', name, '-', e.message.split('\n')[0]); problems.push('[step] ' + name); } };
  await page.goto(base, { waitUntil: 'load' });
  await page.addInitScript(() => localStorage.removeItem('dino-knights.campaign.v1'));
  await page.evaluate(() => localStorage.removeItem('dino-knights.campaign.v1'));
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.dk-shell'); await page.waitForTimeout(1000);

  await step('campaign screen lists twelve missions, only the first unlocked', async () => {
    await page.getByRole('button', { name: /^campaign/i }).first().click();
    await page.waitForTimeout(800);
    await shot('20-campaign');
    const n = await page.evaluate(() => [document.querySelectorAll('.dk-mission').length, document.querySelectorAll('.dk-mission.is-locked').length]);
    if (n.join() !== '12,11') throw new Error('missions, locked: ' + n);
  });
  await step('mission 1 opens with a chapter card and a scene, then the briefing', async () => {
    await page.getByRole('button', { name: /start mission/i }).first().click();
    await page.waitForSelector('.dk-story__card', { timeout: 10000 });
    await page.waitForTimeout(500);
    await shot('20b-chapter');
    await page.getByRole('button', { name: /begin/i }).click();
    await page.waitForTimeout(1200);
    await shot('20c-scene');
    await page.keyboard.press('Space'); // finish the line
    await page.keyboard.press('Space'); // next line
    await page.waitForFunction(() => /vane/i.test(document.querySelector('.dk-story__name').textContent), null, { timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dk-brief', { timeout: 10000 });
    await page.waitForTimeout(500);
    await shot('21-briefing');
  });
  await step('starting the mission loads the game with objectives and fog off', async () => {
    await page.locator('.dk-modal').getByRole('button', { name: /start mission/i }).click();
    await page.waitForFunction(() => window.__dk && window.__dk.game && window.__dk.game.mission, null, { timeout: 60000 });
    await page.waitForTimeout(2500);
    const s = await page.evaluate(() => { const g = window.__dk.game; return { id: g.mission.id, objectives: g.objectives.length, fog: g.world.fog, mode: g.config.mode, enemyAi: g.mission.enemyAi }; });
    log('     ', JSON.stringify(s));
    if (s.id !== 'first-roots' || s.objectives < 3) throw new Error('bad mission state');
    await shot('22-mission1');
  });
  await step('mission victory shows the outro, saves progress and unlocks mission 2', async () => {
    await page.evaluate(() => { const g = window.__dk.game; g.mission.objectives.forEach((o) => { o.check = () => true; }); });
    await page.waitForSelector('.dk-story', { timeout: 20000 });
    await page.waitForTimeout(500);
    await shot('23-outro');
    await page.getByRole('button', { name: /^skip/i }).click();
    await page.waitForSelector('.dk-story', { state: 'detached' });
    await page.waitForSelector('text=/victory/i', { timeout: 15000 });
    await page.waitForTimeout(600);
    await shot('24-victory');
    const saved = await page.evaluate(() => localStorage.getItem('dino-knights.campaign.v1'));
    log('     ', saved);
    if (!saved || !saved.includes('first-roots')) throw new Error('progress not saved');
  });
  await step('Next mission opens the second briefing', async () => {
    await page.getByRole('button', { name: /next mission/i }).click();
    await page.waitForSelector('.dk-story', { timeout: 10000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dk-brief', { timeout: 10000 });
    if (!/hold the line/i.test(await page.locator('.dk-modal').innerText())) throw new Error('wrong briefing');
  });
  const win = async () => { await page.waitForTimeout(1200); await page.evaluate(() => { window.__dk.game.mission.objectives.forEach((o) => { o.check = () => true; }); }); };
  const begin = async (id) => {
    await page.evaluate((x) => { window.__dk = undefined; window.__dkHooks.startMission(x); }, id);
    await page.waitForSelector('.dk-story'); await page.keyboard.press('Escape');
    await page.waitForSelector('.dk-brief'); await page.locator('.dk-modal').getByRole('button', { name: /start mission/i }).click();
    await page.waitForFunction(() => window.__dk && window.__dk.game && window.__dk.game.mission, null, { timeout: 60000 });
  };
  await step('a scene choice cannot be skipped and is remembered', async () => {
    await page.locator('.dk-modal').getByRole('button', { name: /start mission/i }).click();
    await page.waitForFunction(() => window.__dk.game.mission.id === 'hold-the-line', null, { timeout: 60000 });
    await win();
    await page.waitForSelector('.dk-story', { timeout: 20000 });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.dk-story__ask');
    await shot('25-choice');
    await page.keyboard.press('Escape');
    if (!(await page.locator('.dk-story__ask').isVisible())) throw new Error('the choice was skipped');
    await page.getByRole('button', { name: /keep their mounts/i }).click();
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.waitForSelector('text=/victory/i', { timeout: 15000 });
    const c = await page.evaluate(() => JSON.parse(localStorage.getItem('dino-knights.campaign.v1')).choices);
    if (c.riders !== 'keep') throw new Error(JSON.stringify(c));
  });
  await step('the war chest spends stars and the mission starts with the upgrade', async () => {
    await page.getByRole('button', { name: /main menu/i }).click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: /^campaign/i }).first().click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: /war chest/i }).click();
    await page.waitForTimeout(400);
    await page.locator('[data-perk="granary"]').click();
    await shot('26-chest');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await shot('27-campaign-later');
    await begin('the-long-road');
    const s = await page.evaluate(() => { const w = window.__dk.game.world; return [w.players[0].feed, [...w.entities.values()].filter((e) => e.owner === 0 && ['flanker', 'ravager'].includes(e.defId)).length, window.__dk.game.markers.length]; });
    if (s[0] < 900 || s[1] !== 5 || s[2] < 1) throw new Error('feed, riders, markers: ' + s);
  });
  await step('characters speak during a mission with no base', async () => {
    await begin('a-loud-night');
    await page.waitForSelector('.hud-say:not([hidden])', { timeout: 15000 });
    await page.waitForTimeout(400);
    await shot('28-loud-night');
    const seen = await page.evaluate(() => { const g = window.__dk.game; const h = [...g.world.entities.values()].find((e) => e.owner === 0 && e.defId === 'champion'); const r = g.camera.viewRectTiles(); return h.x / 1000 > r.x0 && h.x / 1000 < r.x1 && h.y / 1000 > r.y0 && h.y / 1000 < r.y1; });
    if (!seen) throw new Error('the camera did not start on the champion');
  });
  await step('a lost mission offers Easy and starts it', async () => {
    await page.evaluate(() => window.__dk.game.issue({ type: 'resign', player: 0 }));
    await page.waitForSelector('.dk-over__outcome:text("Defeat")', { timeout: 15000 });
    await page.waitForTimeout(900);
    await shot('29-defeat');
    await page.getByRole('button', { name: /try on easy/i }).click();
    await page.waitForFunction(() => window.__dk.game.config.campaign.challenge === 'easy' && !window.__dk.game.world.over, null, { timeout: 60000 });
  });
  log('\nconsole/page problems:', problems.length ? '\n' + problems.join('\n') : 'none');
  await browser.close();
})().catch((e) => { console.error('FAILED', e); process.exit(1); });

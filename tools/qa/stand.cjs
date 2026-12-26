// Last Stand: the menu, choosing boons, saving with boons, medals, and the weekly challenge. Usage: node tools/qa/stand.cjs [url]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const URL_ = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = process.env.QA_OUT || '/tmp/dino-qa';
fs.mkdirSync(OUT, { recursive: true });

async function run(browser, name, options) {
  // The game words its tips for a mouse or for fingers, depending on what it was last used with.
  const press = (loc) => (options.hasTouch ? loc.tap() : loc.click());
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name}: ${m.text().slice(0, 160)}`); });
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  const step = async (n, f) => { try { await f(); console.log('OK  ', name, n); } catch (e) { console.log('FAIL', name, n, '-', e.message.split('\n')[0]); problems.push(`${name}: ${n}`); } };
  const ok = (v, m) => { if (!v) throw new Error(m); };
  const shot = (n) => page.screenshot({ path: `${OUT}/stand-${name}-${n}.png` });
  const inGame = () => page.waitForFunction(() => window.__dk && window.__dk.game && window.__dk.game.world.stand, null, { timeout: 60000 });
  /** Pretend waves were beaten, and give the clock a second to notice. */
  const beat = async (n, last = false) => {
    await page.evaluate(([n, last]) => { const g = window.__dk.game; const s = g.world.siege; if (last) g.world.stand.given = 99; for (const e of [...g.world.entities.values()]) if (e.owner === s.player) g.world.entities.delete(e.id); s.wave = s.cleared = n; s.timer = 1200; g.paused = false; }, [n, last]);
  };
  const fits = () => page.evaluate(() => { const r = [...document.querySelectorAll('.hud-decree__card')].map((e) => e.getBoundingClientRect()); const box = document.querySelector('.hud-decree'); return r.length > 0 && r.every((q) => q.left >= 0 && q.right <= innerWidth) && (box.scrollHeight <= box.clientHeight + 1 || getComputedStyle(box).overflowY === 'auto'); });

  await step('the menu shows the weekly challenge, medals and boons', async () => {
    await page.goto(URL_, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.setItem('dino-knights.campaign.v1', JSON.stringify({ bestWave: 11, stands: { crown: 11, horde: 5 } })));
    await page.goto(URL_, { waitUntil: 'load' });
    await press(page.getByRole('button', { name: /^last stand/i }).first());
    await page.locator('.dk-week__twists li').first().waitFor();
    await page.waitForTimeout(700);
    ok((await page.locator('.dk-medal.is-won').count()) === 3, 'medals');
    ok((await page.locator('.dk-boons__one').count()) === 22, 'boons');
    const wide = await page.evaluate(() => { const m = document.querySelector('.dk-stand .dk-screen__main'); return m.scrollWidth - m.clientWidth; });
    ok(wide <= 1, `scrolls sideways by ${wide}`);
    await shot('menu');
    await page.locator('.dk-boons').scrollIntoViewIfNeeded();
    await page.evaluate(() => document.querySelector('.dk-boons').scrollIntoView({ block: 'start' }));
    await page.waitForTimeout(300);
    await shot('boons');
  });
  await step('a beaten wave offers three boons, and the choice counts', async () => {
    await press(page.getByRole('button', { name: 'Start as the Crown' }));
    await inGame();
    await page.waitForTimeout(800);
    for (const [i, n] of [2, 4, 6].entries()) {
      await beat(n);
      await page.locator('.hud-decree__card').first().waitFor({ timeout: 10000 });
      await page.waitForTimeout(600);
      ok(await fits(), 'cards off screen');
      await shot(`choice${i + 1}`);
      await press(page.locator('.hud-decree__card').first());
      await page.waitForFunction((k) => window.__dk.game.world.stand.boons.length === k, i + 1, { timeout: 5000 });
    }
    ok((await page.locator('.hud-boons__one').count()) === 3, 'boon row');
    await page.waitForTimeout(400);
    const over = await page.evaluate(() => { const a = document.querySelector('.hud-siege').getBoundingClientRect(); return [...document.querySelectorAll('.hud-note, .hud-tools, .hud-ctl')].some((n) => { const b = n.getBoundingClientRect(); return b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }); });
    ok(!over, 'the wave counter covers a tip or buttons');
    await shot('row');
  });
  await step('a run saves the boons that can turn up', async () => {
    const before = await page.evaluate(() => { const g = window.__dk.game; g.world.tick; return g.world.stand.boons.join(); });
    // The waves above were forced, so only the settings can be checked from a real save.
    ok(await page.evaluate(() => window.__dkHooks.saveNow()), 'not saved');
    const pool = await page.evaluate(() => JSON.parse(localStorage.getItem('dino-knights.battle.v1')).config.stand.pool.length);
    ok(pool === 17, `pool ${pool}`);
    ok(before.length > 0, 'no boons');
  });
  await step('losing shows the boons and the medals won', async () => {
    await beat(16, true);
    await page.evaluate(() => { const g = window.__dk.game; g.issue({ type: 'resign', player: 0 }); });
    await page.locator('.dk-over.is-on').waitFor({ timeout: 15000 });
    await page.waitForTimeout(1500);
    const t = await page.locator('.dk-over__box').innerText();
    ok(/gold medal won/i.test(t), t.slice(0, 200));
    ok((await page.locator('.dk-over__boons li').count()) === 3, 'boon list');
    await shot('over');
  });
  await step('the weekly challenge starts with its twists and gives a score to share', async () => {
    await page.goto(URL_, { waitUntil: 'load' });
    await press(page.getByRole('button', { name: /^last stand/i }).first());
    await press(page.getByRole('button', { name: 'Start weekly challenge' }));
    await inGame();
    await page.waitForTimeout(1000);
    const st = await page.evaluate(() => window.__dk.game.config.stand);
    ok(st.week && st.twists.length >= 2 && st.pool.length === 22, JSON.stringify(st));
    await shot('weekly');
    // Reload in the middle, then pick the battle up again.
    ok(await page.evaluate(() => window.__dkHooks.saveNow()), 'not saved');
    await page.goto(URL_, { waitUntil: 'load' });
    await press(page.getByRole('button', { name: /^resume battle/i }).first());
    await inGame();
    const back = await page.evaluate(() => window.__dk.game.config.stand);
    ok(JSON.stringify(back) === JSON.stringify(st), 'the resumed run lost its setup');
    await beat(3, true);
    await page.evaluate(() => { const g = window.__dk.game; g.issue({ type: 'resign', player: 0 }); });
    await page.locator('.dk-over.is-on').waitFor({ timeout: 15000 });
    await page.waitForTimeout(1200);
    ok(/300 points/i.test(await page.locator('.dk-over__outcome').innerText()), 'score');
    await shot('weekly-over');
    if (!options.hasTouch) {
      await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
      await press(page.getByRole('button', { name: 'Share result' }));
      const text = await page.evaluate(() => navigator.clipboard.readText());
      ok(/weekly challenge, week \d+ of \d{4}\n300 points/.test(text), text);
    }
  });
  await ctx.close();
  return problems;
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const phone = (n) => { const d = { ...devices[n] }; delete d.defaultBrowserType; return d; };
  const all = (await Promise.all([run(browser, 'desktop', { viewport: { width: 1280, height: 800 } }), run(browser, 'phone', phone('iPhone 13'))])).flat();
  all.push(...(await run(browser, 'flat', phone('iPhone 13 landscape'))));
  console.log('problems:', all.length ? all : 'none');
  await browser.close();
  process.exit(all.length ? 1 : 0);
})();

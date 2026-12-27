// Conquest: start a run, read the map, fight, take a reward, lose, resume, and see the end. Also relics in the HUD and a named warlord in a custom battle.
// Usage: node tools/qa/conquest.cjs [url]
const { chromium, devices } = require('playwright');
const fs = require('fs');
const URL_ = (process.argv[2] || 'http://localhost:5173/').replace(/\/?$/, '/');
const OUT = process.env.QA_OUT || '/tmp/dino-qa';
fs.mkdirSync(OUT, { recursive: true });
const KEY = 'dino-knights.conquest.v1';

async function run(browser, name, options) {
  const press = (loc) => (options.hasTouch ? loc.tap() : loc.click());
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${name}: ${m.text().slice(0, 160)}`); });
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  const step = async (n, f) => { try { await f(); console.log('OK  ', name, n); } catch (e) { console.log('FAIL', name, n, '-', e.message.split('\n')[0]); problems.push(`${name}: ${n}`); await shot(`fail-${n.replace(/\W+/g, '-').slice(0, 30)}`).catch(() => {}); } };
  const ok = (v, m) => { if (!v) throw new Error(m); };
  const shot = (n) => page.screenshot({ path: `${OUT}/conquest-${name}-${n}.png` });
  const stored = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), KEY);
  const inGame = () => page.waitForFunction(() => window.__dk && window.__dk.game && window.__dk.game.config.conquest && !window.__dk.game.world.over, null, { timeout: 60000 });
  const wide = () => page.evaluate(() => { const m = document.querySelector('.dk-conquest .dk-screen__main'); return m.scrollWidth - m.clientWidth; });
  const title = async () => { await page.goto(URL_, { waitUntil: 'load' }); await page.locator('.dk-title.is-active').waitFor(); await page.waitForTimeout(500); };
  const open = async () => { await title(); await press(page.getByRole('button', { name: /^conquest/i }).first()); await page.locator('.dk-conquest.is-active').waitFor(); await page.waitForTimeout(600); };
  /** End the battle at once: every enemy, wave and camp is gone. */
  const win = () => page.evaluate(() => { const g = window.__dk.game; const w = g.world; for (const e of [...w.entities.values()]) if (e.owner !== 0) w.entities.delete(e.id); if (w.siege) { w.siege.wave = w.siege.cleared = w.siege.total; } });
  const over = async () => { await page.locator('.dk-over.is-on').waitFor({ timeout: 20000 }); await page.waitForTimeout(1300); };

  await step('the title fits on the screen and leads to Conquest', async () => {
    await title();
    await shot('title');
    const cut = await page.evaluate(() => { const b = [...document.querySelectorAll('.dk-title button')].map((x) => x.getBoundingClientRect()); const s = document.querySelector('.dk-title'); return b.some((r) => r.bottom > innerHeight) && s.scrollHeight <= s.clientHeight + 1 && ![...s.querySelectorAll('*')].some((x) => /auto|scroll/.test(getComputedStyle(x).overflowY)) && !/auto|scroll/.test(getComputedStyle(s).overflowY); });
    ok(!cut, 'menu items are cut off');
    await open();
    ok((await page.locator('.dk-cq__realm').count()) === 3, 'realms');
    ok((await wide()) <= 1, 'scrolls sideways');
    await shot('new');
    const flip = page.getByRole('switch', { name: 'Hardcore mode' });
    await press(flip);
    ok((await page.getByRole('button', { name: 'Start hardcore Conquest' }).count()) === 1, 'the button ignores hardcore mode');
    await page.waitForTimeout(900);
    ok((await wide()) <= 1, 'scrolls sideways in hardcore mode');
    ok(await page.locator('.dk-cq__go .dk-btn__label').evaluate((e) => e.scrollWidth <= e.clientWidth), 'the button label is cut off');
    await page.locator('.dk-cq__start').scrollIntoViewIfNeeded();
    await shot('hardcore');
    await press(flip);
    ok((await page.getByRole('button', { name: 'Start Conquest' }).count()) === 1, 'the button stays hardcore');
  });
  await step('a new run shows the map, and locked places say why', async () => {
    await press(page.locator('.dk-cq__realm[data-realm="horde"]'));
    await press(page.getByRole('button', { name: 'Start Conquest' }));
    await page.locator('.dk-cq__place').first().waitFor();
    await page.waitForTimeout(500);
    ok((await page.locator('.dk-cq__place').count()) === 8, 'places');
    ok((await page.locator('.dk-cq__stage').count()) === 3, 'stages');
    ok((await page.locator('.dk-cq__place.is-open').count()) === 2, 'open places');
    ok((await wide()) <= 1, 'scrolls sideways');
    const bad = await page.evaluate(() => { const f = document.querySelector('.dk-cq__map').getBoundingClientRect(); const r = [...document.querySelectorAll('.dk-cq__place')].map((e) => ({ id: e.dataset.place, r: e.getBoundingClientRect() })); const out = r.filter((q) => q.r.left < f.left - 1 || q.r.right > f.right + 1 || q.r.top < f.top || q.r.bottom > f.bottom).map((q) => `${q.id} leaves the map`); r.forEach((a, i) => r.slice(i + 1).forEach((b) => { if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) out.push(`${a.id} covers ${b.id}`); })); return out; });
    ok(bad.length === 0, bad.join(', '));
    await shot('map');
    for (const n of ['2', '3']) {
      await press(page.locator(`[data-stage="${n}"]`));
      await page.waitForTimeout(300);
      const cover = await page.evaluate(() => { const r = [...document.querySelectorAll('.dk-cq__place')].map((e) => ({ id: e.dataset.place, r: e.getBoundingClientRect() })); const out = []; r.forEach((a, i) => r.slice(i + 1).forEach((b) => { if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom && b.r.top < a.r.bottom) out.push(`${a.id} covers ${b.id}`); })); return out; });
      ok(cover.length === 0, cover.join(', '));
      ok((await page.locator('.dk-cq__place.is-open').count()) === 0, 'a later stage is open');
      ok((await wide()) <= 1, 'scrolls sideways');
      await page.evaluate(() => document.querySelector('.dk-conquest .dk-screen__main').scrollTo(0, 0));
      await shot(`stage${n}`);
    }
    await press(page.locator('[data-place="blackspire"]'));
    ok(/You haven't reached this battle yet/.test(await page.locator('.dk-cq__side').innerText()), 'lock text');
    await page.locator('.dk-cq__side').scrollIntoViewIfNeeded();
    await shot('boss');
  });
  await step('a battle starts with the company, and a win pays a reward', async () => {
    await press(page.locator('[data-stage="1"]'));
    await press(page.locator('[data-place="borderkeep"]'));
    ok(/Watch out/.test(await page.locator('.dk-cq__side').innerText()), 'the boss keeps its trick a secret');
    await page.evaluate(() => document.querySelector('.dk-conquest .dk-screen__main').scrollTo(0, 0));
    await shot('boss1');
    await press(page.locator('[data-place="oxbridge"]'));
    await press(page.getByRole('button', { name: 'Fight for Oxbridge' }));
    await inGame();
    await page.waitForTimeout(1500);
    await shot('start');
    await win();
    await over();
    await shot('won');
    await press(page.getByRole('button', { name: 'Choose a reward' }));
    await page.locator('.dk-cq__reward').first().waitFor();
    await page.waitForTimeout(600);
    ok((await page.locator('.dk-cq__reward').count()) === 3, 'rewards');
    ok((await wide()) <= 1, 'scrolls sideways');
    await shot('reward');
    await press(page.locator('.dk-cq__reward').first());
    await page.locator('.dk-cq__map').waitFor();
    const r = await stored();
    ok(r.won.join() === 'oxbridge' && !r.pending, JSON.stringify(r));
    await page.waitForTimeout(300);
    ok((await page.locator('.dk-cq__place.is-open').evaluateAll((l) => l.map((e) => e.dataset.place).sort().join())) === 'mudflats,watchtower', 'open after Oxbridge');
    await press(page.locator('[data-place="wolfden"]'));
    ok(/You took another road/.test(await page.locator('.dk-cq__side').innerText()), 'the other start is still open');
    ok((await page.getByRole('button', { name: /^Fight for/ }).count()) === 0, 'the other start can be fought');
    await shot('map2');
  });
  await step('relics show next to the champion and can be dropped', async () => {
    await page.evaluate((k) => { const r = JSON.parse(localStorage.getItem(k)); r.relics = ['horn', 'scale', 'plow']; localStorage.setItem(k, JSON.stringify(r)); }, KEY);
    await open();
    await press(page.locator('[data-place="mudflats"]'));
    await press(page.getByRole('button', { name: 'Fight for Mudflats' }));
    await inGame();
    await page.waitForTimeout(1500);
    ok((await page.locator('.hud-relic').count()) === 3, 'relic buttons');
    const clash = await page.evaluate(() => { const a = document.querySelector('.hud-relics').getBoundingClientRect(); return a.left < 0 || a.right > innerWidth || a.bottom > innerHeight || [...document.querySelectorAll('.hud-hero, .hud-mm, .hud-selcol, .hud-cardcol, .hud-obj, .hud-ctl, .hud-tbtn')].some((n) => { const b = n.getBoundingClientRect(); return b.width && b.height && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1 && !n.contains(document.querySelector('.hud-relics')); }); });
    ok(!clash, 'the relics cover something');
    await shot('relics');
    // The second press has three seconds to land. A tap can take longer than that on a machine with no graphics card, so it's made from inside the page.
    const again = page.evaluate(() => new Promise((done, fail) => {
      const end = performance.now() + 15000;
      const look = () => { const b = document.querySelector('.hud-relic.is-armed'); if (b) { b.click(); done(true); } else if (performance.now() > end) fail(new Error('never armed')); else requestAnimationFrame(look); };
      look();
    }));
    await Promise.all([press(page.locator('.hud-relic').first()), again]);
    await page.waitForFunction(() => window.__dk.game.world.relics.length === 1 && window.__dk.game.world.players[0].relics.length === 2, null, { timeout: 5000 });
    await page.waitForTimeout(500);
    await shot('dropped');
  });
  await step('an unfinished battle can be resumed from the map', async () => {
    ok(await page.evaluate(() => window.__dkHooks.saveNow()), 'not saved');
    const tick = await page.evaluate(() => JSON.parse(localStorage.getItem('dino-knights.battle.v1')).tick);
    await open();
    await press(page.locator('.dk-cq__side').getByRole('button', { name: 'Resume battle' }));
    await inGame();
    ok((await page.evaluate(() => window.__dk.game.world.tick)) >= tick, 'started over');
    ok((await page.evaluate(() => window.__dk.game.world.players[0].relics.length)) === 2, 'relics changed');
  });
  await step('losing offers another try, and the map keeps its places', async () => {
    await page.evaluate(() => { const g = window.__dk.game; g.paused = false; g.issue({ type: 'resign', player: 0 }); });
    await over();
    ok((await page.getByRole('button', { name: 'Try again' }).count()) === 1, 'no retry');
    await shot('lost');
    await press(page.getByRole('button', { name: 'Return to map' }));
    await page.locator('.dk-cq__map').waitFor();
    const r = await stored();
    ok(r.defeats === 1 && r.won.length === 1 && r.relics.length === 3, JSON.stringify(r));
  });
  await step('in hardcore mode a restart costs a defeat', async () => {
    await page.evaluate((k) => { const r = JSON.parse(localStorage.getItem(k)); r.lasting = true; localStorage.setItem(k, JSON.stringify(r)); }, KEY);
    await open();
    await press(page.locator('[data-place="mudflats"]'));
    await press(page.getByRole('button', { name: 'Fight for Mudflats' }));
    await inGame();
    await page.evaluate(() => { const w = window.__dk.game.world; const e = [...w.entities.values()].find((x) => x.owner === 0 && x.defId === 'skullcracker'); w.entities.delete(e.id); });
    await page.waitForTimeout(600);
    // The first Escape clears the selection.
    await page.evaluate(() => window.__dk.game.selected.clear());
    await page.keyboard.press('Escape');
    await page.locator('.dk-pause.is-on').waitFor();
    await press(page.locator('.dk-pause').getByRole('button', { name: 'Restart battle' }));
    ok(/counts as a defeat/.test(await page.locator('.dk-modal').innerText()), 'dialog');
    await shot('restart');
    const had = (await stored()).army.length;
    // Loading takes a moment, and until it's done the page still holds the old battle.
    await page.evaluate(() => { window.__dk.old = true; });
    await press(page.locator('.dk-modal').getByRole('button', { name: 'Restart battle' }));
    await page.waitForFunction(([k, n]) => JSON.parse(localStorage.getItem(k)).defeats === n, [KEY, 2]);
    await page.waitForFunction(() => window.__dk && !window.__dk.old, null, { timeout: 60000 });
    await inGame();
    ok((await stored()).army.length === had - 1, 'the dead came back');
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__dk.game.issue({ type: 'resign', player: 0 }));
    await over();
    ok((await page.getByRole('button', { name: 'Try again' }).count()) === 0, 'a lost battle can be retried');
    await shot('last');
    await press(page.getByRole('button', { name: 'Return to map' }));
    await page.locator('.dk-cq__end').waitFor();
    await page.waitForTimeout(500);
    await shot('end');
  });
  await step('a boss pays three rewards, asks which relic to leave, and opens the next stage', async () => {
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, seed: 7, realm: 'horde', staged: true, lasting: true, won: ['wolfden', 'mudflats', 'saltcreek'], army: ['royal_guard', 'royal_guard', 'tyrant_rider', 'flanker', 'flanker'], decrees: ['sharp'], relics: ['horn', 'bell', 'sword'], purse: { feed: 0, iron: 0 }, defeats: 2, pending: null, status: 'active' })), KEY);
    await open();
    await press(page.getByRole('button', { name: 'Fight for Border Keep' }));
    await inGame();
    await page.locator('.hud-say:not([hidden])').waitFor({ timeout: 40000 });
    await page.waitForTimeout(400);
    await shot('taunt');
    await win();
    await over();
    await shot('bosswon');
    await press(page.getByRole('button', { name: 'Choose a reward' }));
    await page.locator('.dk-cq__reward').first().waitFor();
    ok(/Reward 1 of 3/.test(await page.locator('.dk-cq__spoils').innerText()), 'first reward');
    await press(page.locator('.dk-cq__reward').first());
    ok((await page.locator('[data-leave]').count()) === 3, 'no choice of relic to leave');
    await page.waitForTimeout(400);
    ok((await wide()) <= 1, 'scrolls sideways');
    await shot('leave');
    await press(page.locator('[data-leave="bell"]'));
    ok(!(await stored()).relics.includes('bell') && (await stored()).relics.length === 3, 'wrong relic left');
    ok(/Reward 2 of 3/.test(await page.locator('.dk-cq__spoils').innerText()), 'second reward');
    await page.reload();
    await open();
    ok(/Reward 2 of 3/.test(await page.locator('.dk-cq__spoils').innerText()), 'a reload loses a reward');
    await press(page.locator('.dk-cq__reward').first());
    await press(page.locator('.dk-cq__reward').first());
    await page.locator('.dk-cq__map.is-stage2').waitFor();
    ok((await page.locator('.dk-cq__place.is-open').count()) === 2, 'the next stage has no starts');
    ok((await stored()).defeats === 1, 'the boss took no defeat away');
    await page.waitForTimeout(400);
    await shot('nextstage');
  });
  await step('new rewards: a fourth relic, supplies, training, and four relics in battle', async () => {
    const set = (over) => page.evaluate(([k, o]) => localStorage.setItem(k, JSON.stringify({ v: 1, seed: 7, realm: 'crown', staged: true, lasting: true, won: ['wolfden', 'mudflats', 'saltcreek', 'borderkeep'], army: ['royal_guard', 'royal_guard', 'flanker'], decrees: ['drill', 'pikes', 'fury', 'feast', 'engineers', 'veterans', 'camps', 'builders', 'caravans', 'towers', 'oath'], relics: ['torch', 'collar', 'ruby', 'ram'], pouch: true, levels: 1, purse: { feed: 400, iron: 0 }, defeats: 1, pending: null, status: 'active', ...o })), [KEY, over]);
    // Every kind of troop reward turns up on some seed. Look at the ones without a unit on the card.
    const seen = new Set();
    for (let seed = 1; seed <= 60 && seen.size < 6; seed++) {
      await set({ seed, pouch: false, relics: ['mask'], pending: { place: 'borderkeep', step: 2 } });
      await open();
      const ids = await page.locator('.dk-cq__reward').evaluateAll((l) => l.map((e) => e.dataset.reward));
      const fresh = ids.filter((i) => ['training', 'pouch', 'pardon', 'recruits', 'grain', 'ore'].includes(i) && !seen.has(i));
      if (fresh.length < (seen.size < 4 ? 2 : 1)) continue;
      fresh.forEach((i) => seen.add(i));
      ok((await wide()) <= 1, 'scrolls sideways');
      await shot(`extra${seen.size}`);
    }
    ok(seen.size >= 5, `only saw ${[...seen].join()}`);
    await set({ pending: { place: 'borderkeep', step: 0 } });
    await open();
    await shot('newrelics');
    await press(page.locator('.dk-cq__reward').first());
    ok((await page.locator('[data-leave]').count()) === 4, 'four relics to choose from');
    ok((await wide()) <= 1, 'scrolls sideways');
    await page.waitForTimeout(400);
    await shot('leavefour');
    await set({});
    await open();
    ok(/Relics, 4 of 4/i.test(await page.locator('.dk-cq__company').innerText()), 'the fourth relic is missing');
    ok(/400 extra feed every battle/.test(await page.locator('.dk-cq__company').innerText()), 'supplies');
    await page.locator('.dk-cq__company').scrollIntoViewIfNeeded();
    await shot('company4');
    await press(page.getByRole('button', { name: /^Fight for/ }));
    await inGame();
    await page.waitForTimeout(1500);
    ok((await page.locator('.hud-relic').count()) === 4, 'relic buttons');
    const clash = await page.evaluate(() => { const a = document.querySelector('.hud-relics').getBoundingClientRect(); return a.left < 0 || a.right > innerWidth || a.bottom > innerHeight || [...document.querySelectorAll('.hud-hero, .hud-mm, .hud-selcol, .hud-cardcol, .hud-obj, .hud-ctl, .hud-tbtn')].some((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1; }); });
    ok(!clash, 'four relics cover something');
    await shot('relics4');
  });
  await step('a Conquest from before there were stages keeps its one map', async () => {
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, seed: 7, realm: 'crown', lasting: false, won: ['redmill'], army: ['flanker'], decrees: [], relics: [], purse: { feed: 0, iron: 0 }, defeats: 0, pending: null, status: 'active' })), KEY);
    await open();
    ok((await page.locator('.dk-cq__stage').count()) === 0, 'it shows stages');
    ok((await page.locator('.dk-cq__place').count()) === 10, 'places');
    await shot('oldrun');
  });
  await step('beating Mordane wins the Conquest', async () => {
    await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ v: 1, seed: 7, realm: 'marsh', staged: true, lasting: false, won: ['wolfden', 'mudflats', 'saltcreek', 'borderkeep', 'millpond', 'ashford', 'abbey', 'highcastle', 'redmill', 'gallow', 'stonebridge', 'caves'], army: ['marsh_ranger', 'marsh_ranger', 'marsh_ranger', 'royal_guard', 'royal_guard', 'tyrant_rider', 'tyrant_rider', 'flanker', 'flanker', 'powderback', 'powderback'], decrees: ['sharp', 'hides'], relics: ['horn', 'bell', 'sword'], purse: { feed: 200, iron: 150 }, defeats: 1, pending: null, status: 'active' })), KEY);
    await open();
    await shot('late');
    await press(page.locator('[data-place="blackspire"]'));
    await press(page.getByRole('button', { name: 'Fight for Blackspire' }));
    await inGame();
    ok((await page.evaluate(() => window.__dk.game.world.players[1].relics.length)) === 3, 'boss relics');
    await page.waitForTimeout(800);
    await win();
    await over();
    await press(page.getByRole('button', { name: 'Return to map' }));
    await page.locator('.dk-cq__end.is-won').waitFor();
    await page.waitForTimeout(500);
    await shot('victory');
    ok((await page.evaluate(() => JSON.parse(localStorage.getItem('dino-knights.campaign.v1')).conquests.marsh)) === 1, 'not recorded');
    await press(page.getByRole('button', { name: 'New Conquest' }));
    await page.locator('.dk-cq__realm').first().waitFor();
  });
  await step('a custom battle can have a named warlord', async () => {
    await title();
    await press(page.getByRole('button', { name: /^custom battle/i }).first());
    await page.locator('.dk-rivalpick select').selectOption('skye');
    await page.waitForTimeout(500);
    ok(/Captain Skye/.test(await page.locator('.dk-summary').innerText()), 'summary');
    await page.locator('.dk-rivalpick').scrollIntoViewIfNeeded();
    await shot('custom');
    await press(page.getByRole('button', { name: 'Start battle' }));
    await page.waitForFunction(() => window.__dk && window.__dk.game && window.__dk.game.world.players[1].rival === 'skye', null, { timeout: 60000 });
    await page.waitForFunction(() => window.__dk.game.said.length > 0, null, { timeout: 15000 });
  });
  await ctx.close();
  return problems;
}

(async () => {
  const browser = await chromium.launch();
  const all = await Promise.all([
    run(browser, 'desktop', { viewport: { width: 1440, height: 900 } }),
    run(browser, 'phone', { ...devices['iPhone 13'] }),
    run(browser, 'landscape', { ...devices['iPhone 13 landscape'] }),
  ]);
  await browser.close();
  const problems = all.flat();
  console.log(problems.length ? `\n${problems.length} problem(s):\n${problems.join('\n')}` : '\nNo problems.');
  process.exit(problems.length ? 1 : 0);
})();

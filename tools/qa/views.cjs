const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:5173/';
const out = process.env.QA_OUT || '/tmp/dino-qa'; require('fs').mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const problems = [];
  async function run(name, url, vp, fn) {
    const page = await browser.newPage({ viewport: vp });
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`[${name}] ` + m.text().slice(0, 160)); });
    page.on('pageerror', (e) => problems.push(`[${name}] pageerror ` + e.message));
    try {
      const t0 = Date.now();
      await page.goto(url, { waitUntil: 'load' });
      await fn(page);
      console.log('OK  ', name, `(${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    } catch (e) { console.log('FAIL', name, '-', e.message.split('\n')[0]); problems.push(`[${name}] ${e.message.split('\n')[0]}`); }
    await page.close();
  }
  const inGame = async (page, file) => {
    await page.waitForFunction(() => window.__dk && window.__dk.game, null, { timeout: 90000 });
    await page.waitForTimeout(2500);
    await page.keyboard.press('p'); await page.waitForTimeout(3800);
    await page.screenshot({ path: `${out}/${file}.png` });
  };
  await run('horde vs marsh', base + '?quick=1&realm=horde&enemy=marsh&seed=77', { width: 1280, height: 800 }, (p) => inGame(p, '30-horde'));
  await run('marsh vs crown, small viewport', base + '?quick=1&realm=marsh&enemy=crown&seed=31', { width: 1100, height: 680 }, (p) => inGame(p, '31-marsh-1100'));
  await run('large map', base + '?quick=1&realm=crown&enemy=horde&size=large&seed=9', { width: 1280, height: 800 }, async (p) => {
    await inGame(p, '32-large');
    const m = await p.evaluate(() => ({ w: window.__dk.game.world.map.width, camps: window.__dk.game.world.map.camps.length }));
    console.log('      map', JSON.stringify(m));
  });
  for (const [label, btn] of [['help', /^how to play/i], ['settings', /^settings/i], ['credits', /^credits/i], ['codex', /^codex/i]]) {
    await run(`screen: ${label}`, base, { width: 1280, height: 800 }, async (p) => {
      await p.waitForSelector('.dk-shell'); await p.waitForTimeout(900);
      await p.getByRole('button', { name: btn }).first().click(); await p.waitForTimeout(900);
      await p.screenshot({ path: `${out}/4-${label}.png` });
      const tabs = p.getByRole('tab');
      for (let i = 1; i < (await tabs.count()); i++) {
        await tabs.nth(i).click(); await p.waitForTimeout(400);
        await p.screenshot({ path: `${out}/4-${label}-${i + 1}.png` });
      }
    });
  }
  console.log('\nproblems:', problems.length ? '\n' + problems.join('\n') : 'none');
  await browser.close();
})();

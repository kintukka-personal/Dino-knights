# Browser QA

End-to-end checks that drive the real game in Chromium with real mouse and keyboard input. They found bugs that unit
tests cannot, such as a transparent layer swallowing every click on the map.

```bash
npm run dev                      # in one terminal: serves http://localhost:5173
node tools/qa/flow.cjs           # title, skirmish setup, plant, train, upgrade, AI, pause, resign, replay
node tools/qa/campaign.cjs       # mission list, briefing, objectives, victory, outro, saved progress
node tools/qa/mouse.cjs          # click-select, box-select, right-click, attack-move, minimap, command card, groups
node tools/qa/orders.cjs         # queued orders, hold, every champion's powers, save, reload and resume
node tools/qa/views.cjs          # every realm, the large map, a small viewport, and the info screens
node tools/qa/touch.cjs           # phone sizes, both ways up: tap, drag, pinch, hold, box, train, menus, first mission
node tools/qa/stand.cjs          # Last Stand on three screen sizes: boons, medals, weekly challenge, score
node tools/qa/conquest.cjs       # Conquest on three screen sizes: map, rewards, relics, defeats, stages, bosses, one-way roads, hardcore mode, a fourth relic, the last battle
node tools/qa/battle.cjs         # stages a fight and screenshots it
```

Pass a different server as the first argument, e.g. `node tools/qa/flow.cjs http://localhost:5180/`.
Screenshots go to `$QA_OUT` (default `/tmp/dino-qa`). Playwright must be resolvable from Node (`require('playwright')`).
These use `window.__dk` and `window.__dkHooks`, which the app exposes for testing.

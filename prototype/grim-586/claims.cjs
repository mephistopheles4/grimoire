// Claims 1, 2, 3 and 7 of the spec, on what is inside the panel alone.
const { chromium } = require(process.env.PLAYWRIGHT_CORE);
const url = 'file:///' + __dirname.replaceAll('\\', '/') + '/local.html';
(async () => {
  const b = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'] });
  await Promise.all([390, 890, 1440, 1920].map(async width => {
    const p = await (await b.newContext({ viewport: { width, height: 900 } })).newPage();
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    await p.goto(url);
    await p.waitForTimeout(800);
    const click = name => p.evaluate(n => [...document.querySelectorAll('#chips button')].find(x => x.textContent === n).click(), name);
    await p.evaluate(() => {
      window.seen = new Map();
      window.moving = () => document.getAnimations().filter(a => a.animationName !== 'trace' && a.effect.target?.closest('#panel'));
      (function f() { for (const a of window.moving()) window.seen.set(a, a.effect.getKeyframes().some(k => (k.transform ?? 'none') !== 'none' || (k.clipPath ?? 'none') !== 'none')); requestAnimationFrame(f); })();
    });
    const take = () => p.evaluate(() => { const all = [...window.seen.values()]; window.seen.clear(); return { animations: all.length, travelling: all.filter(Boolean).length }; });
    const left = () => p.evaluate(() => document.querySelectorAll('[data-ghost], .skin, [data-skinned]').length + window.moving().length);
    const ALL = ['Card arrives', 'Card leaves', 'State', 'Open card', 'Open card', 'Fold section', 'Fold section', 'Tick', 'Chat', 'Message', 'Now line', 'Chat'];
    const out = {};
    await p.evaluate(async () => { for (let i = 0; i < 5; i++) { dispatchEvent(new Event('resize')); await new Promise(requestAnimationFrame); } });
    await p.waitForTimeout(80);
    out.redraw = await take();
    for (const n of ALL) { await click(n); await p.waitForTimeout(650); }
    out.withMotion = await take();
    out.leftAfterAll = await left();
    for (let i = 0; i < 9; i++) { await click('Open card'); await p.waitForTimeout(70); }
    for (let i = 0; i < 7; i++) { await click('Chat'); await p.waitForTimeout(90); }
    await p.waitForTimeout(1200);
    out.leftAfterFast = await left();
    if (!await p.evaluate(() => document.querySelector('#chat-box'))) { await click('Chat'); await p.waitForTimeout(700); }
    await p.locator('#chat-box').focus();
    const before = await p.evaluate(() => document.querySelectorAll('.theirs').length);
    for (const c of 'hello there') { await p.keyboard.type(c); if (c === 'h') await click('Message'); await p.waitForTimeout(30); }
    out.typed = await p.evaluate(n => [document.activeElement.id, document.activeElement.value, document.activeElement.selectionStart, document.querySelectorAll('.theirs').length - n], before);
    await click('Chat');
    await p.waitForTimeout(700);
    await p.evaluate(() => document.querySelector('#reduced').click());
    await take();
    for (const n of ALL) { await click(n); await p.waitForTimeout(650); }
    out.lessMotion = await take();
    console.log(width, JSON.stringify(out), errors);
  }));
  await b.close();
})();

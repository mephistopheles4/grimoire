const { chromium } = require(process.env.PLAYWRIGHT_CORE);
const url = 'file:///' + __dirname.replaceAll('\\', '/') + '/local.html';
const sizes = { beside: { viewport: { width: 890, height: 700 } }, wide: { viewport: { width: 1440, height: 900 } }, phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } };
(async () => {
  const b = await chromium.launch({ channel: 'chrome', ignoreDefaultArgs: ['--hide-scrollbars'] });
  await Promise.all(Object.entries(sizes).map(async ([name, o]) => {
    const out = [], errors = [];
    const p = await (await b.newContext(o)).newPage(); p.on('pageerror', e => errors.push(e.stack.slice(0, 300)));
    await p.goto(url); await p.waitForTimeout(800);
    const isSide = name === 'wide';
    const play = async n => p.locator(isSide ? '#rows button' : '#chips button', { hasText: new RegExp(`^${n[isSide ? 1 : 0]}$`) }).click();
    const CARD = ['Open card', 'Card'], CHAT = ['Chat', 'Open or close'], MSG = ['Message', 'Send one'], NOW = ['Now line', 'Next step'], NEW = ['Card arrives', 'New session'], STATE = ['State', 'Change'];
    // Watches each frame for a sideways overflow or a move of the panel's right edge.
    await p.evaluate(() => { window.bad = 0; const w = document.querySelector('#stage').getBoundingClientRect().right; (function f() { if (document.documentElement.scrollWidth > document.documentElement.clientWidth || Math.abs(document.querySelector('#stage').getBoundingClientRect().right - w) > .5) window.bad++; requestAnimationFrame(f); })(); });
    const end = () => p.evaluate(() => { const c = document.querySelector('.chat-view:not([data-ghost])') ?? document.scrollingElement; return Math.round(c.scrollHeight - c.clientHeight - c.scrollTop); });
    await play(CARD);
    await p.waitForTimeout(700);
    // The content of a folding card stays in its column.
    const x0 = await p.evaluate(() => document.querySelector('.card.picked .figures')?.getBoundingClientRect().x);
    await play(CARD); await p.waitForTimeout(150);
    out.push(['fold drift px', await p.evaluate(x => (document.querySelector('[data-ghost] .figures')?.getBoundingClientRect().x ?? NaN) - x, x0)]);
    await p.waitForTimeout(500);
    await play(CHAT); await p.waitForTimeout(900); out.push(['from newest, opened', await end()]);
    await play(MSG); await p.waitForTimeout(700); out.push(['after a message', await end()]);
    // Typing while things move keeps the words, the focus and the caret.
    await p.locator('#chat-box').focus();
    for (const c of 'hello there') { await p.keyboard.type(c); if (c === 'l' || c === 'r') await p.evaluate(() => [...document.querySelectorAll('#chips button')].find(x => x.textContent === 'Now line').click()); await p.waitForTimeout(25); }
    out.push(['typed', await p.evaluate(() => [document.activeElement.id, document.activeElement.value, document.activeElement.selectionStart])]);
    await p.waitForTimeout(500);
    await play(CHAT); await p.waitForTimeout(700);
    await play(NEW); await p.waitForTimeout(100); await play(STATE); await p.waitForTimeout(700);
    out.push(['frames shifted sideways', await p.evaluate(() => window.bad)]);
    // As it is today: nothing moves. Less motion asked for: only fades.
    const seen = () => p.evaluate(() => document.getAnimations().filter(a => a.animationName !== 'trace').flatMap(a => a.effect.getKeyframes()).map(k => [k.transform, k.clipPath].filter(v => v && v !== 'none').join()).reduce((n, v) => [n[0] + 1, n[1] + (v ? 1 : 0)], [0, 0]));
    if (!isSide) await p.locator('#more').click();
    await p.locator('#whole button').nth(1).click(); if (!isSide) await p.locator('#more').click();
    await play(CARD); await p.waitForTimeout(90); out.push(['as today [frames, moving]', await seen()]); await p.waitForTimeout(300);
    if (!isSide) await p.locator('#more').click();
    await p.locator('#whole button').nth(0).click(); await p.locator('#reduced').click(); if (!isSide) { await p.screenshot({ path: __dirname + `/sheet-open-${name}.png` }); await p.locator('#more').click(); }
    await play(NEW); await p.waitForTimeout(120); out.push(['less motion [frames, moving]', await seen()]);
    // The permission's buttons work soon after it came.
    if (!isSide) await p.locator('#more').click(); await p.locator('#reduced').click(); if (!isSide) await p.locator('#more').click();
    await play(['Permission', 'Permission']); await p.waitForTimeout(1100);
    await p.locator('#panel .request button.main').click(); await p.waitForTimeout(500);
    out.push(['requests left after Allow', await p.evaluate(() => document.querySelectorAll('.request').length)]);
    console.log(name, out.map(([a, v]) => `\n  ${a}: ${JSON.stringify(v)}`).join(''), '\n  errors', errors);
  }));
  await b.close();
})();

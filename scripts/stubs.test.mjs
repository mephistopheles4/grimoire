// The redirect stubs (spec S3.8, claim 4): each old address sends its reader to the same page on the new site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stubFiles } from './stubs.mjs';

test('each gallery page gets a stub to the same page under /gallery/, and the rest go home', () => {
  const files = stubFiles(['index.html', 'a-page.html', 'plate.webp']);
  assert.deepEqual(Object.keys(files).sort(), ['.nojekyll', '404.html', 'a-page.html', 'index.html']);
  const target = 'https://grimoire.aymandiab.com/gallery/a-page.html';
  for (const needle of [
    `<meta http-equiv="refresh" content="0; url=${target}">`,
    `<link rel="canonical" href="${target}">`,
    `<a href="${target}">`,
    '<meta name="robots" content="noindex">',
    `content="default-src 'none'"`,
  ]) assert.ok(files['a-page.html'].includes(needle), needle);
  for (const home of ['index.html', '404.html']) {
    assert.ok(files[home].includes('url=https://grimoire.aymandiab.com/"'), home);
  }
  assert.ok(!/<script/i.test(Object.values(files).join('')));
});

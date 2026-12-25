import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Vellum's dark scheme is for the screen: a page printed from dark comes out on
// light paper. A page's own dark rule outside `@media screen` would still apply
// there, and would print the light-coloured mark on that paper.
for (const page of ['contract/assets', 'eagle-eye/lib', 'groundtrack/assets']) {
  test(`${page}: the page's own dark rules apply on screen only`, () => {
    const html = readFileSync(new URL(`../skills/${page}/template.html`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
    const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
    assert.ok(css.includes('[data-vl-scheme'), 'the page has dark rules to check');
    const elsewhere = css.replace(/@media screen \{\n(?: {2}.*\n)*\}/g, '');
    assert.doesNotMatch(elsewhere, /\[data-vl-scheme/, 'a dark rule sits outside @media screen');
  });
}

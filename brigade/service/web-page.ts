// The page that web.ts serves until the Brigade panel takes its place (docs/spec/0021-brigade-panel-browser.md,
// S11, ticket 3). It signs in and says so. Its token is in this page's memory alone (S3.2).

import { createHash } from 'node:crypto'

const SCRIPT = `
'use strict';
const code = location.hash.slice(1);
history.replaceState(null, '', '/');
const WORDS = {
  used: 'This link was used already. If you did not just use it yourself, open the panel again from your lead: that ends the other page.',
  ended: 'This page has ended. To go on, open the panel again from your lead.',
};
let token;
const say = text => { document.getElementById('said').textContent = text; };
const post = (path, options) => fetch(path, { method: 'POST', ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });

async function signIn() {
  if (!code) return say(WORDS.ended);
  try {
    const answer = await post('/sign-in', { body: JSON.stringify({ code }) });
    if (!answer.ok) return say(WORDS[await answer.text()] ?? WORDS.ended);
    ({ token } = await answer.json());
    say('Signed in.');
  } catch {
    say(WORDS.ended);
  }
}

addEventListener('pagehide', () => {
  if (!token) return;
  post('/sign-out', { headers: { Authorization: 'Bearer ' + token }, keepalive: true }).catch(() => {});
  token = undefined;
  say(WORDS.ended);
});
signIn();
`

const hash = createHash('sha256').update(SCRIPT).digest('base64')

export const SIGNED_IN_PAGE = {
  html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Brigade</title>
</head>
<body>
<p id="said" role="status"></p>
<script>${SCRIPT}</script>
</body>
</html>
`,
  policy: `default-src 'none'; script-src 'sha256-${hash}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'`,
}

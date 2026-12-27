// Parity tests between skills/incantation/scripts/lib.mjs and brigade/voice/settings.ts
// (incantation C56).
// brigade/ cannot import from skills/ (scripts/check.mjs rule 6b), so this test holds both copies identical.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_NAME,
  FAMILIAR_PRESETS,
  SETTINGS_KEYS,
  VOICES,
  WISP_CUES,
  WISP_PATCH_KEYS,
  cleanCueText,
  readWispSettings as libReadWispSettings,
  settingsPath,
} from '../skills/incantation/scripts/lib.mjs';
import { SPINNERS } from '../skills/incantation/scripts/listen.mjs';
import {
  DEFAULT_NAME as B_DEFAULT_NAME,
  FAMILIAR_PRESETS as B_FAMILIAR_PRESETS,
  SETTINGS_KEY_NAMES as B_SETTINGS_KEY_NAMES,
  VOICE_IDS as B_VOICE_IDS,
  WISP_CUES as B_WISP_CUES,
  WISP_PATCH_KEYS as B_WISP_PATCH_KEYS,
  cleanCueText as bCleanCueText,
  invalidateWispSettingsCache,
  readWispSettings as bReadWispSettings,
} from '../brigade/voice/settings.ts';

// Holds incantation C56.
test('brigade/voice/settings.ts matches lib.mjs constants, presets, and cleanCueText', () => {
  assert.equal(B_DEFAULT_NAME, DEFAULT_NAME);
  assert.deepEqual(B_WISP_CUES, WISP_CUES);
  assert.deepEqual(B_FAMILIAR_PRESETS, FAMILIAR_PRESETS);
  assert.deepEqual(B_WISP_PATCH_KEYS, WISP_PATCH_KEYS);
  assert.deepEqual(B_VOICE_IDS, Object.keys(VOICES));
  // GRIM-423: a key lib.mjs writes that settings.ts does not know reads as a corrupt file there.
  assert.deepEqual([...B_SETTINGS_KEY_NAMES].sort(), Object.keys(SETTINGS_KEYS).sort());
  // GRIM-326: a hum is no longer offered, and the listener still knows it as its own echo.
  assert.ok(!WISP_CUES.includes('Mm-hmm.'));
  assert.deepEqual(SPINNERS, [...WISP_CUES, 'Mm-hmm.']);
  for (const retired of ['Combobulating.', 'Clauding.', 'Julienning.']) {
    assert.ok(!WISP_CUES.includes(retired), `retired cue absent: ${retired}`);
  }
  for (const sample of [
    '  Hello   world  ',
    '\u202EHi\u200B\x07there',
    'a'.repeat(40),
    '   ',
    '\uD800hi',
  ]) {
    assert.equal(bCleanCueText(sample), cleanCueText(sample), JSON.stringify(sample));
  }
});

// Holds incantation C56.
test('readWispSettings handles pre-install, valid, corrupt, and stat-cached updates identically', t => {
  const home = mkdtempSync(join(tmpdir(), 'incantation-parity-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));

  // Pre-install: ENOENT returns installed: false + defaults, without creating any directory.
  const preLib = libReadWispSettings(home);
  const preBrigade = bReadWispSettings(home);
  assert.equal(existsSync(join(home, '.grimoire')), false, 'pre-install read creates no directory');
  assert.deepEqual(preBrigade, preLib);
  assert.equal(preBrigade.installed, false);
  assert.equal(preBrigade.name, 'Wisp');
  assert.equal(preBrigade.preset, 'wisp');
  assert.equal(preBrigade.nameGatedCues, true);
  assert.equal(preBrigade.proactiveGroup, false);
  assert.equal(preBrigade.debugTrace, false, 'GRIM-429 claim 12: debug mode is off by default');

  // Valid installed settings with custom fields.
  const dir = join(home, '.grimoire', 'incantation');
  mkdirSync(dir, { recursive: true });
  const path = settingsPath(home);
  const base = {
    engine: 'sherpa',
    profile: 'everly',
    device: { index: 0, stamp: '0123456789abcdef' },
    recorder: process.platform === 'win32' ? 'C:\\fake\\ffmpeg.exe' : '/fake/ffmpeg',
    name: 'Pip',
    preset: 'crisp',
    cues: ['One sec.', 'On it.'],
    customCues: [{ text: 'Right on it.', on: true }],
    nameGatedCues: false,
    proactiveGroup: true,
    debugTrace: true,
  };
  writeFileSync(path, JSON.stringify(base));
  // No manual invalidateWispSettingsCache: stat-cache must detect creation from ENOENT.
  assert.deepEqual(bReadWispSettings(home), libReadWispSettings(home));
  assert.equal(bReadWispSettings(home).installed, true);
  assert.equal(bReadWispSettings(home).name, 'Pip');
  assert.equal(bReadWispSettings(home).preset, 'crisp');
  assert.equal(bReadWispSettings(home).debugTrace, true, 'GRIM-429 claim 12: a key both sides know');

  // GRIM-423: a file that names Cohere hearing reads the same on both sides, not as corrupt.
  writeFileSync(path, JSON.stringify({ ...base, hearing: 'cohere' }));
  assert.deepEqual(bReadWispSettings(home), libReadWispSettings(home));
  assert.equal(bReadWispSettings(home).corrupt, undefined, 'hearing is a key settings.ts knows');
  assert.equal(bReadWispSettings(home).name, 'Pip');
  // Any other hearing value is corrupt on both sides: no key means Parakeet.
  writeFileSync(path, JSON.stringify({ ...base, hearing: 'parakeet' }));
  assert.deepEqual(bReadWispSettings(home), libReadWispSettings(home));
  assert.equal(bReadWispSettings(home).corrupt, true);

  // GRIM-826: an older file that still holds the page-mic setting, on or off, stays valid.
  for (const pageMic of [false, true]) {
    writeFileSync(path, JSON.stringify({ ...base, pageMic }));
    assert.deepEqual(bReadWispSettings(home), libReadWispSettings(home));
    assert.equal(bReadWispSettings(home).corrupt, undefined, `pageMic ${pageMic} is still valid`);
    assert.equal(bReadWispSettings(home).name, 'Pip');
  }

  // GRIM-326: an older file that still holds the retired hum stays valid, and both sides leave the hum out.
  writeFileSync(path, JSON.stringify({ ...base, name: 'Hum', cues: ['Mm-hmm.', 'One sec.'] }));
  assert.deepEqual(bReadWispSettings(home), libReadWispSettings(home));
  assert.equal((libReadWispSettings(home) as { corrupt?: boolean }).corrupt, undefined, 'still valid');
  assert.deepEqual(libReadWispSettings(home).cues, ['One sec.']);

  // GRIM-814: a file that holds cues the Wisp preset had before stays valid, and both sides keep them.
  const before = ['Listening.', 'Let me see.', 'Pondering.'];
  writeFileSync(path, JSON.stringify({ ...base, preset: 'wisp', cues: before }));
  assert.deepEqual(bReadWispSettings(home), libReadWispSettings(home));
  assert.equal((libReadWispSettings(home) as { corrupt?: boolean }).corrupt, undefined, 'still valid');
  assert.deepEqual(libReadWispSettings(home).cues, before);

  // Every preset's own cues can be saved as they are.
  for (const [preset, { cues }] of Object.entries(FAMILIAR_PRESETS)) {
    writeFileSync(path, JSON.stringify({ ...base, preset, cues }));
    assert.deepEqual(bReadWispSettings(home), libReadWispSettings(home));
    assert.equal((libReadWispSettings(home) as { corrupt?: boolean }).corrupt, undefined, `${preset} is valid`);
  }

  // Overwrite with different size WITHOUT invalidating cache: stat-cache must refresh automatically.
  writeFileSync(path, JSON.stringify({ ...base, name: 'Nova', preset: 'playful' }));
  assert.equal(bReadWispSettings(home).name, 'Nova');
  assert.equal(bReadWispSettings(home).preset, 'playful');

  // Corrupt JSON returns installed: true, corrupt: true + defaults without throwing (still without manual invalidate).
  writeFileSync(path, '{bad json');
  const corruptBrigade = bReadWispSettings(home);
  const corruptLib = libReadWispSettings(home);
  assert.deepEqual(corruptBrigade, corruptLib);
  assert.equal(corruptBrigade.installed, true);
  assert.equal(corruptBrigade.corrupt, true);
  assert.equal(corruptBrigade.name, 'Wisp');
  // Explicit invalidation still works cleanly.
  invalidateWispSettingsCache(home);
  assert.equal(bReadWispSettings(home).corrupt, true);
});

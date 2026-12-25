// The stand-in document lets go of each page it opened (GRIM-730). The page tests open hundreds in one process, at
// about 7 MB each, and pages that stayed took the whole check past its container's 4 GB.

import { test } from 'node:test';
import { getHeapStatistics, setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { until } from '../brigade/service/wait.mts';
import { openDocument } from './page-stand-in.mts';

setFlagsFromString('--expose-gc');
const collect: () => void = runInNewContext('gc');
const pagesHeld = () => {
  collect();
  return getHeapStatistics().number_of_native_contexts;
};

test('GRIM-730: a page that wrote its own objects to the console is freed after its test', async () => {
  const before = pagesHeld();
  const script = "for (const kind of ['debug', 'info', 'log', 'warn', 'error']) console[kind](kind, { window });";
  for (let i = 0; i < 5; i++) await openDocument({ script, roots: ['panel'], data: {} });
  await until(() => pagesHeld() <= before, 'the pages are freed');
});

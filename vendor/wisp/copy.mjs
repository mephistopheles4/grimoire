// Copies the shader and helpers of grimoire's creature.js, line for line, into skin.js beside this file.
// From the site folder: node vendor/wisp/copy.mjs <grimoire checkout>/brigade/voice/creature.js vendor/wisp/skin.js <commit>
// <commit> is the grimoire commit the file is read at, which skin.js names in its header.
import { readFile, writeFile } from 'node:fs/promises';

const [from, to, commit] = process.argv.slice(2);
const lines = (await readFile(from, 'utf8')).split('\n');
const take = (a, b) => lines.slice(a - 1, b).map(l => l.replace(/^  /, ''));
const at = (re) => lines.findIndex(l => re.test(l)) + 1;
const fragment = at(/^  const FRAGMENT = `/);
const strength = at(/^  function strengthUnder\(/);
const strengthEnd = lines.findIndex((l, i) => i >= strength && l === '  }') + 1;
const whim = at(/^  \/\*\* A whim: /);
const whimEnd = lines.findIndex((l, i) => i >= whim && l === '  }') + 1;
const consts = ['LUMPS', 'RINGS', 'FULL'].map(n => lines.find(l => l.startsWith(`  const ${n} = `)).replace(/^  /, ''));

const out = [
  `// Wisp's skin: the shader, palettes and helpers of grimoire's creature, copied line for line from`,
  `// mephistopheles4/grimoire brigade/voice/creature.js at commit ${commit}. Only these lines are taken: the file's`,
  `// own director and its ear stay in grimoire. To bring in a newer creature, run copy.mjs beside this file`,
  `// again; never edit the copied lines here.`,
  '',
  ...consts,
  '',
  ...take(fragment, strengthEnd),
  '',
  ...take(whim, whimEnd),
  '',
  'export { LUMPS, RINGS, FULL, VERTEX, FRAGMENT, UNIFORMS, PALETTES, SKINS, BY_PROCESSOR, brush, inkOf, light, strengthUnder, createWhim, clamp, mix, ease };',
  '',
];
await writeFile(to, out.join('\n'));
console.log(`fragment ${fragment}, strengthUnder ${strength}-${strengthEnd}, whim ${whim}-${whimEnd}`);

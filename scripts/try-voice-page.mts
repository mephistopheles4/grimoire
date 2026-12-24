// Serves the Incantation voice page from this checkout's code, for a live try in
// any browser or Claude Desktop's Browser pane, apart from the installed Brigade
// service. It starts a service of this checkout in this process, on a pipe and in
// a data folder of its own, as Claude Code's mod would, asks it for the page as
// the mod does for the Browser pane, and prints the page's one-time link. The
// service runs from the data folder and runs the wizard with the home folder as
// its working folder, as the installed service does.
//
//   node scripts/try-voice-page.mts [--setup]
//
// Open the printed link within 60 seconds; it works once. `--setup` opens the
// page on its setup, as `/incantation install` does. Ctrl+C ends the service and
// removes its data folder. Setup writes to ~/.grimoire/incantation, the real one.

import { randomUUID } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULTS } from '../brigade/service/names.ts';
import { startService } from '../brigade/service/service.ts';
import { connect } from '../brigade/service/stand-in.mts';
import { shortTmp } from '../brigade/service/wait.mts';

const USAGE = 'Refused: try-voice-page takes --setup or nothing.\nNEXT: Run node scripts/try-voice-page.mts, or add --setup to open the page on its setup.';
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== '--setup')) {
  console.error(USAGE);
  process.exit(2);
}

const folder = realpathSync.native(mkdtempSync(join(shortTmp(), 'gvp-')));
const address = process.platform === 'win32' ? `\\\\.\\pipe\\grimoire-try-voice-page-${process.pid}` : join(folder, 's');
// The mod names the chat's Claude config folder; this service's own empty one stands in for it.
process.env.CLAUDE_CONFIG_DIR = folder;
process.chdir(folder);

const service = await startService({ place: { folder, address }, version: '0.0.0-try', settings: DEFAULTS });
const end: (code: number) => never = code => {
  service?.close();
  process.chdir(shortTmp());
  rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  process.exit(code);
};
if (!service) {
  console.error('Refused: the service of this checkout did not start.\nNEXT: Run it again; if it fails again, read its log in the folder it names on start.');
  end(1);
}
process.on('SIGINT', () => end(0));
process.on('SIGTERM', () => end(0));

const mod = await connect({ address }, { folder });
const open = { session: randomUUID(), isInPane: true, ...(args[0] === '--setup' && { setup: true }) };
const said = await mod.call('status', { engine: { config: folder, voice: { open } } });
const answer = said.startsWith('{') ? JSON.parse(said) : { refused: said };
if (!answer.link) {
  console.error(`Refused: the service gave no page: ${answer.refused ?? said}\nNEXT: Run it again; with voice on in another chat, stop voice there first.`);
  end(1);
}
console.log(answer.link);
console.log('Open it within 60 seconds; it works once. Ctrl+C ends this service.');

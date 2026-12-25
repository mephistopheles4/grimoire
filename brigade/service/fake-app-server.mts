// A stand-in for `codex app-server` in the usage tests (GRIM-250). It answers on stdin and
// stdout, one JSON object a line, as the real one does. FAKE_CODEX picks what it does:
// `ok` answers the rate-limit read; `empty` answers the first read with no figures;
// `refuse` answers `initialize` with an error; `exit` ends at once; `hang` answers and
// then stays, whatever happens to its input, until it is killed; `flood` writes 300 KiB of
// whole lines before it answers. It writes its process id to FAKE_PID when that is set.
// It ends when the arguments are not the fixed ones, or when the read comes before `initialized`.
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { stayOpen } from './wait.mts';

const mode = process.env.FAKE_CODEX ?? 'ok';
if (process.argv.slice(2).join(' ') !== '-s read-only -a never app-server' || mode === 'exit') process.exit(3);

if (process.env.FAKE_PID) writeFileSync(process.env.FAKE_PID, String(process.pid));
if (mode === 'hang') stayOpen();
const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
const window = (usedPercent: number, windowDurationMins: number, resetsAt: number) => ({ usedPercent, windowDurationMins, resetsAt });
const resets = Number(process.env.FAKE_RESETS);
const limits = { limitId: 'codex', primary: window(70, 300, resets), secondary: window(29, 10080, resets + 6000), credits: { balance: '0' } };
let initialized = false;
let reads = 0;
createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') return write(mode === 'refuse' ? { id, error: { code: -1, message: 'no' } } : { id, result: { userAgent: 'fake', codexHome: 'x' } });
  if (method === 'initialized') return void (initialized = true);
  if (method !== 'account/rateLimits/read' || !initialized || params?.excludeResetCreditDetails !== true) process.exit(4);
  write({ method: 'account/updated', params: {} });
  if (mode === 'flood') for (let i = 0; i < 300; i++) write({ method: 'noise', params: { text: 'y'.repeat(1000) } });
  const isEmpty = mode === 'empty' && reads++ === 0;
  write({ id, result: { accountId: 'someone', rateLimits: isEmpty ? { limitId: 'codex', primary: null, secondary: null } : limits, rateLimitsByLimitId: isEmpty ? null : { codex: limits } } });
});

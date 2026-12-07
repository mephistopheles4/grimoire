// A stand-in for `codex app-server` in the usage tests (GRIM-250). It answers on stdin and
// stdout, one JSON object a line, as the real one does. FAKE_CODEX picks what it does:
// `ok` answers the rate-limit read; `empty` answers the first read with no figures;
// `refuse` answers `initialize` with an error; `exit` ends at once. It ends when the
// arguments are not the fixed ones, or when the read comes before `initialized`.
import { createInterface } from 'node:readline';

const mode = process.env.FAKE_CODEX ?? 'ok';
if (process.argv.slice(2).join(' ') !== '-s read-only -a never app-server' || mode === 'exit') process.exit(3);

const write = message => process.stdout.write(`${JSON.stringify(message)}\n`);
const window = (usedPercent, windowDurationMins, resetsAt) => ({ usedPercent, windowDurationMins, resetsAt });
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
  const isEmpty = mode === 'empty' && reads++ === 0;
  write({ id, result: { accountId: 'someone', rateLimits: isEmpty ? { limitId: 'codex', primary: null, secondary: null } : limits, rateLimitsByLimitId: isEmpty ? null : { codex: limits } } });
});

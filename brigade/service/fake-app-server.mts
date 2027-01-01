// A stand-in for `codex app-server` in the usage tests (GRIM-250). It answers on stdin and
// stdout, one JSON object a line, as the real one does. FAKE_CODEX picks what it does:
// `ok` answers the rate-limit read; `empty` answers the first read with no figures;
// `refuse` answers `initialize` with an error; `exit` ends at once; `hang` answers and
// then stays, whatever happens to its input, until it is killed; `flood` writes 300 KiB of
// whole lines before it answers. It writes its process id to FAKE_PID when that is set.
// It ends when the arguments are not the fixed ones, or when the read comes before `initialized`.
//
// For the recent chats (GRIM-863) it answers `thread/list` with the rows in FAKE_CHATS. `old` knows no such call, `nonsense`
// answers with no list, and `flood` writes one line of 1,100 KiB first. `tree` starts a second program that stays, then answers
// and stays itself. `silent` never answers, and starts a second program too when FAKE_PID is set. Both ids are then in FAKE_PID. Each line it gets is added to FAKE_LOG when that is set.
//
// For a lead's own chat (GRIM-869) it answers `thread/items/list` from the file FAKE_ITEMS, which holds the entries, the oldest
// first, and is read at each ask. `flood` answers with one line of 9 MB.
import { spawn } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { stayOpen } from './wait.mts';

const mode = process.env.FAKE_CODEX ?? 'ok';
if (process.argv.slice(2).join(' ') !== '-s read-only -a never app-server' || mode === 'exit') process.exit(3);

if (process.env.FAKE_PID) writeFileSync(process.env.FAKE_PID, String(process.pid));
if (mode === 'hang' || mode === 'silent' || mode === 'tree') stayOpen();
if (mode === 'tree' || (mode === 'silent' && process.env.FAKE_PID)) {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  writeFileSync(process.env.FAKE_PID!, `${process.pid} ${child.pid}`);
}
const write = (message: object) => process.stdout.write(`${JSON.stringify(message)}\n`);
const window = (usedPercent: number, windowDurationMins: number, resetsAt: number) => ({ usedPercent, windowDurationMins, resetsAt });
const resets = Number(process.env.FAKE_RESETS);
const limits = { limitId: 'codex', primary: window(70, 300, resets), secondary: window(29, 10080, resets + 6000), credits: { balance: '0' } };
let initialized = false;
let reads = 0;
createInterface({ input: process.stdin }).on('line', line => {
  if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, `${line}\n`);
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') return write(mode === 'refuse' ? { id, error: { code: -1, message: 'no' } } : { id, result: { userAgent: 'fake', codexHome: 'x' } });
  if (method === 'initialized') return void (initialized = true);
  if (method === 'thread/list' && initialized) {
    if (mode === 'silent') return;
    if (mode === 'flood') write({ method: 'noise', params: { text: 'y'.repeat(1100 * 1024) } });
    if (mode === 'old') return write({ id, error: { code: -32601, message: 'no such method' } });
    return write({ id, result: { data: mode === 'nonsense' ? 'none' : JSON.parse(process.env.FAKE_CHATS ?? '[]'), nextCursor: null } });
  }
  if (method === 'thread/items/list' && initialized) {
    if (mode === 'silent') return;
    if (mode === 'flood') return write({ id, result: { data: [], text: 'y'.repeat(9 * 1024 * 1024) } });
    const all = JSON.parse(readFileSync(process.env.FAKE_ITEMS!, 'utf8'));
    if (!Array.isArray(all)) return write({ id, error: { code: -32601, message: 'thread/items/list is not supported yet' } });
    const to = params.cursor === undefined ? all.length : Number(params.cursor);
    const from = Math.max(0, to - params.limit);
    return write({ id, result: { data: all.slice(from, to).reverse(), nextCursor: from > 0 ? String(from) : null, backwardsCursor: null } });
  }
  if (method !== 'account/rateLimits/read' || !initialized || params?.excludeResetCreditDetails !== true) process.exit(4);
  write({ method: 'account/updated', params: {} });
  if (mode === 'flood') for (let i = 0; i < 300; i++) write({ method: 'noise', params: { text: 'y'.repeat(1000) } });
  const isEmpty = mode === 'empty' && reads++ === 0;
  write({ id, result: { accountId: 'someone', rateLimits: isEmpty ? { limitId: 'codex', primary: null, secondary: null } : limits, rateLimitsByLimitId: isEmpty ? null : { codex: limits } } });
});

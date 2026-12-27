// End of turn (docs/spec/incantation/03-modules.md). The gate ends a turn after a
// short silence, and a pause between two sentences is one too. Pipecat's Smart
// Turn (engines/turn-worker.py) hears from the voice whether the person sounds
// finished, and nobody can tell "thinking" from "done" for certain, so every
// turn it judges is held: a finished one a little, an unfinished one longer.
// Speech that follows joins it, and silence lets it go. Its text is made
// meanwhile, so the hold costs little. With no model, turns pass straight through.

import { spawn as nodeSpawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workerOptions } from './echo.mjs';
import { pythonExe, runtimeDir } from './runtime/install.mjs';

export const TURN_WORKER = fileURLToPath(new URL('./engines/turn-worker.py', import.meta.url));
const MAGIC = 'TRN1';
const LAST = 16000 * 8 * 2; // the model hears the last 8 seconds

/** The judge: `done(pcm)` resolves the chance (0 to 1) that the turn is over,
 *  or null when the model is not running. */
export function makeTurnJudge({ home = homedir(), platform = process.platform, env = process.env, python = pythonExe(home, platform), worker = TURN_WORKER, model = join(runtimeDir(home), 'smart-turn', 'smart-turn-v3.2-cpu.onnx'), spawn = nodeSpawn, exists = existsSync } = {}) {
  const off = { get active() { return false; }, done: () => Promise.resolve(null), close() {} };
  if (!exists(python) || !exists(worker) || !exists(model)) return off;
  let child;
  try {
    child = spawn(python, ['-I', worker, model], workerOptions({ home, env, platform }));
  } catch {
    return off;
  }
  let up = false;
  let dead = false;
  let buf = Buffer.alloc(0);
  const pending = [];
  const fail = () => {
    dead = true;
    up = false;
    while (pending.length) pending.shift()(null);
  };
  child.on('error', fail);
  child.on('exit', fail);
  child.stdin.on('error', fail);
  child.stdout.on('data', d => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    if (!up && !dead) {
      if (buf.length < MAGIC.length) return;
      if (buf.toString('latin1', 0, MAGIC.length) !== MAGIC) return fail();
      buf = buf.subarray(MAGIC.length);
      up = true;
    }
    while (buf.length >= 4 && pending.length) {
      const p = buf.readFloatLE(0);
      buf = buf.subarray(4);
      pending.shift()(Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : null);
    }
  });
  return {
    get active() {
      return up && !dead;
    },
    done(pcm) {
      if (!up || dead || pending.length > 4) return Promise.resolve(null);
      const tail = pcm.length > LAST ? pcm.subarray(pcm.length - LAST) : pcm;
      const head = Buffer.alloc(4);
      head.writeUInt32LE(tail.length >> 1, 0);
      return new Promise(resolve => {
        pending.push(resolve);
        child.stdin.write(Buffer.concat([head, tail.subarray(0, tail.length & ~1)]));
      });
    },
    close() {
      if (dead) return;
      try {
        child.stdin.end();
        child.kill();
      } catch {}
      fail();
    },
  };
}

const SHORT_VOICE_MS = 1500; // a turn with no more voice than this may be a command word
const msOf = pcm => pcm.length / 32; // 16 kHz, 16-bit mono

// A held turn and the one that followed it, as one turn. It keeps the first part's start and the chain that is
// still open, and its text has to be made again.
const joined = (a, b) => ({
  ...b,
  pcm: Buffer.concat([a.pcm, b.pcm]),
  openedAt: a.openedAt,
  from: a.from,
  continued: a.continued,
  chain: b.cut ? b.chain : a.chain,
  personMs: a.personMs == null && b.personMs == null ? null : Math.max(a.personMs ?? 0, b.personMs ?? 0),
  afterReply: a.afterReply,
  firstAfterReply: a.firstAfterReply,
  overlap: a.overlap || b.overlap,
  nearLine: a.nearLine || b.nearLine,
  barged: a.barged || b.barged,
  voiceOver: b.voiceOver && { ...b.voiceOver, ms: b.voiceOver.ms + (a.voiceOver?.from === b.voiceOver.from ? a.voiceOver.ms : 0) },
  joins: (a.joins ?? 0) + 1,
  traces: [...(a.traces ?? []), ...(b.traces ?? [])],
  early: undefined,
});

/** Holds one device's turns. `offer(turn, now)` with each turn its gate ends; `tick(now, hearing)` with each frame;
 *  `flush()` when nothing said later may join what was said so far. `release(turn)` gets each turn to deliver, a held
 *  one joined with what followed it. `read(turn)` starts the turn's text, once, and resolves whether the whole turn is
 *  a command word: such a turn goes at once and is never joined. `finishedWaitMs()` is how long after its last voice a
 *  turn that sounds finished goes; one that sounds unfinished goes `holdMs` after the gate ended it. */
export class TurnHold {
  constructor({ judge, release, read = async () => false, finishedWaitMs = () => 0, holdMs = 2500, threshold = 0.5, maxJoins = 6, maxHeldMs = 60_000 }) {
    Object.assign(this, { judge, release, read, finishedWaitMs, holdMs, threshold, maxJoins, maxHeldMs });
    this.held = null; // { turn, leftMs, command }
    this.judging = null; // the turn being judged now
    this.quietSince = 0;
    this.now = 0;
    this.chain = Promise.resolve();
    this.offered = 0; // turns offered and not yet released or held
    this.offers = 0; // turns offered so far
    this.flushed = 0; // the offers up to this one are not held
  }

  offer(turn, now) {
    this.offered++;
    const n = ++this.offers;
    // One failed decision must not block the turns after it.
    this.chain = this.chain.then(() => this.decide(turn, now, n)).catch(() => {}).finally(() => {
      this.judging = null;
      this.offered--;
    });
    return this.chain;
  }

  // The held turn goes. `ranOut`: its wait is over, so it needs no more proof that the person was done.
  letGo(ranOut = false) {
    const { turn } = this.held;
    this.held = null;
    turn.ranOut = ranOut;
    turn.waitedMs = (turn.waitMs ?? 0) + Math.max(0, this.now - this.quietSince);
    this.release(turn);
  }

  async decide(turn, now, n) {
    this.judging = turn;
    if (this.held) {
      await this.held.command; // a command word lets itself go
      if (this.held && !turn.cut && turn.voiceMs <= SHORT_VOICE_MS && (await this.read(turn))) {
        if (this.held) this.letGo();
        return this.release(turn);
      }
      // The held turn ended one cut chain and this one was cut into another: they are two.
      if (this.held && turn.cut && this.held.turn.chain !== undefined && this.held.turn.chain !== turn.chain) this.letGo();
    }
    const t = this.held ? joined(this.held.turn, turn) : turn;
    this.held = null;
    this.judging = t;
    // A turn the gate cut for length is unfinished by construction and is joined
    // with its continuation downstream (S5.7): it is never held here, and the
    // chain flags go through as the gate set them.
    const full = (t.joins ?? 0) >= this.maxJoins || msOf(t.pcm) >= this.maxHeldMs;
    const p = t.cut || full ? null : await this.judge.done(t.pcm);
    // The turn trace keeps the first answer each gate turn got (GRIM-429 S3.1 `hold`).
    for (const r of t.traces ?? []) if (r.hold === undefined) r.hold = p;
    if (p === null || n <= this.flushed) return this.release(t);
    const leftMs = p >= this.threshold ? this.finishedWaitMs() - (t.waitMs ?? 0) : this.holdMs;
    const held = { turn: t, leftMs, command: null };
    this.held = held;
    this.quietSince = now;
    this.now = Math.max(this.now, now);
    if (leftMs <= 0) return this.letGo(true);
    held.command = this.read(t).then(is => {
      if (is && this.held === held) this.letGo();
    });
  }

  flush() {
    this.flushed = this.offers;
    if (this.held) this.letGo();
  }

  tick(now, hearing) {
    this.now = now;
    // While the next turn is read or judged, the held one waits for it.
    if (!this.held || this.offered > 0) return;
    if (hearing) this.quietSince = now;
    else if (now - this.quietSince >= this.held.leftMs) this.letGo(true);
  }

  // A turn is held, or offered and not yet decided: either way one is on its way.
  get holding() {
    return this.held !== null || this.offered > 0;
  }

  // The turns it has now.
  get turns() {
    return [this.held?.turn, this.judging].filter(Boolean);
  }
}

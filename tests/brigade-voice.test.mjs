// The voice server's tests lie beside its code (docs/spec/0023-incantation-page.md, S13). The
// check runs the files in tests/, so this one brings them in. They are not among the service's,
// because they stop the clock of the whole process. The test below needs a file of this folder,
// which nothing in brigade/ may import.
import '../brigade/voice/server.test.mjs';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Transform } from 'node:stream';
import { bodies, connection, relay } from '../brigade/voice/stand-in.mjs';
import { heldRig, texts, until } from './incantation-listen-fixture.mjs';

const A = '0a1b2c3d-0000-4000-8000-00000000000a';

test('the skill\'s own listener, with a made-up mic, hears, speaks and ends through the server', async () => {
  mock.timers.reset();
  const rig = heldRig({ engineOptions: { text: texts('rename the file', 'stop') } });
  // As over a real pipe, an ask never comes in the same turn of the loop as the answer before it.
  const stdin = new Transform({ transform: (chunk, _, done) => setImmediate(done, null, chunk) });
  stdin.pipe(rig.pipe.input);
  const program = Object.assign(new EventEmitter(), { stdin, stdout: rig.pipe.output, kill() {} });
  const app = await connection({ listen: () => program });
  const started = rig.start();
  try {
    await app.model(A).open();
    const page = await app.page(A);
    await page.start();
    const relayed = relay(page);
    const { done } = await started;
    await until(() => relayed.lines.length === 1, 'the ready line', 5000);
    assert.match(bodies(relayed)[0], /^ready \d+ voice everly$/);
    rig.turn();
    await until(() => relayed.lines.length === 2, 'the heard line', 5000);
    assert.equal(bodies(relayed)[1], 'Heard: "rename the file" · plays 0');
    const said = app.model(A).say('Renaming it.', relayed.lines[1].id, { goOn: true });
    await until(() => rig.player.plays.length === 1, 'the line to play', 5000);
    rig.player.plays[0].end();
    assert.equal(await said, 'go on');
    rig.turn();
    await until(() => rig.player.plays.length === 2, 'the goodbye to play', 5000);
    assert.equal(rig.engine.synthesized.at(-1), 'Voice is off.');
    rig.player.plays[1].end();
    assert.equal(await done, 'stopped');
    await until(() => relayed.ended, 'the end at the page', 5000);
    assert.match(bodies(relayed)[2], /^Heard(?: \(after reply\))?: "stop" · plays 1 · voice ended: the owner said so$/);
  } finally {
    app.close();
    rig.cleanup();
  }
});

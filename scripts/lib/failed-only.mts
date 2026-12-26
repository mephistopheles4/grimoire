// A reporter for Node's test runner that prints the failed tests alone, each with its whole message, as Node's own TAP
// (GRIM-754). It prints each one as it fails, where Node's spec and dot wait for the end, which a run cut off never reaches.
//
//   node --test --test-reporter=./scripts/lib/failed-only.mts --test-reporter-destination=stderr <files>

import { tap } from 'node:test/reporters';
import type { TestEvent } from 'node:test/reporters';

async function* failures(source: AsyncIterable<TestEvent>): AsyncGenerator<TestEvent, void> {
  for await (const event of source) if (event.type === 'test:fail') yield event;
}

export default (source: AsyncIterable<TestEvent>) => tap(failures(source));

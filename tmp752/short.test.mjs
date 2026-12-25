import { test } from 'node:test';
test('short', () => {});
setTimeout(() => process.exit(), Number(process.env.D));

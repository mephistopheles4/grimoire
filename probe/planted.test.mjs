import { spawn } from 'node:child_process';
import { test } from 'node:test';
test('leaves a child', () => { console.log(`planted file runs as ${process.pid}`); spawn('ping.exe', ['-n', '600', '127.0.0.1'], { stdio: 'ignore' }); });

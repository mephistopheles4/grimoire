// A stand-in for the `tailscale` command, for the tests of ./tailscale.ts: node fake-tailscale.mts <folder> <arguments>.
// Its words, its exits and its order are those of Tailscale's own source at v1.106.7. It reaches no Tailscale.
//
// <folder>/world.json steers it (`World`), and each call is a line of <folder>/calls.log (`Call`).

import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { join } from 'node:path';
import { stayOpen, until } from './wait.mts';

export type World = {
  /** What `status` prints: an object as JSON, or `error` on its error output, with exit code 1. */
  status: object | { error: string };
  /** What `serve` says before it ends, for one that takes no route. */
  refusal?: { out?: string; error?: string; exitCode: number };
  /** `serve` prints this page of Tailscale's first, and waits until <folder>/enabled is there. */
  enable?: string;
  /** What the route serves TLS with. */
  pair?: { cert: string; key: string };
};
export type Call = { args: string[]; pid: number; holder: number; isCli: boolean };

function serve(world: World, args: string[]) {
  const port = Number(args.find(one => one.startsWith('--https='))?.slice('--https='.length));
  const target = new URL(args.at(-1)!);
  const server = https.createServer(world.pair!, (request, response) => {
    const headers = { ...request.headers, 'x-forwarded-for': request.socket.remoteAddress };
    const onward = http.request({ host: target.hostname, port: target.port, path: request.url, method: request.method, headers }, answer => {
      response.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(response);
    });
    onward.on('error', () => response.writeHead(502).end());
    request.pipe(onward);
  });
  server.on('error', () => {
    console.error(`sending serve config: updating config: listener already exists for port ${port}`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => console.log(`Available within your tailnet:\n\nhttps://my-computer.example.ts.net:${port}/\n|-- proxy ${args.at(-1)}\n\nPress Ctrl+C to exit.`));
}

async function main(folder: string, args: string[]) {
  const call: Call = { args, pid: process.pid, holder: process.ppid, isCli: process.env.TAILSCALE_BE_CLI === '1' };
  appendFileSync(join(folder, 'calls.log'), `${JSON.stringify(call)}\n`);
  const world: World = JSON.parse(readFileSync(join(folder, 'world.json'), 'utf8'));
  if (args[0] === 'status') {
    if (!('error' in world.status)) return console.log(JSON.stringify(world.status, null, 2));
    console.error(world.status.error);
    process.exitCode = 1;
    return;
  }
  // One that takes no route and stays, as a command that a killed service left.
  if (args[0] === 'stay') return stayOpen();
  if (world.refusal) {
    if (world.refusal.out) console.log(world.refusal.out);
    if (world.refusal.error) console.error(world.refusal.error);
    process.exitCode = world.refusal.exitCode;
    return;
  }
  if (world.enable) {
    console.log(`\nServe is not enabled on your tailnet.\nTo enable, visit:\n\n         ${world.enable}\n`);
    await until(() => existsSync(join(folder, 'enabled')), 'the person allows it');
    console.log('Success.');
  }
  serve(world, args);
}

await main(process.argv[2], process.argv.slice(3));

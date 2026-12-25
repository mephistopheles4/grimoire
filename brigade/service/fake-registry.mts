// An npm registry on this machine, for the tests of install_language_server: the
// real npm asks it for packages, and it serves the fakes of ./fake-language-server.mts.

import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { installFakes } from './fake-language-server.mts';

/** Where a package's install script would leave its mark: in the folder npm installs to. */
export const MARK = 'script-ran';

/** The registry's side of a test. */
type Registry = {
  url: string; asked: (string | undefined)[]; agents: Set<string | undefined>; dropped: number; held: Promise<unknown> | undefined;
  publish: (name: string, version: string) => void;
  publishFiles: (name: string, version: string, files: Record<string, string>, fields?: object) => { version: string; resolved: string; integrity: string; hasInstallScript: true };
  close: () => Promise<unknown>;
};
/** Starts a registry. `folder` is one to make the packages in. */
export async function openRegistry(folder: string) {
  const packages = new Map<string, Map<string, { manifest: object; file: Buffer }>>();
  const asked: (string | undefined)[] = [];
  const registry = {
    /** Every path npm asked for. */
    asked,
    /** Each user agent that asked. */
    agents: new Set<string | undefined>(),
    /** How many requests npm left before their answer. */
    dropped: 0,
    /** Set to a promise to hold each package file back until it is settled. */
    held: undefined as Promise<unknown> | undefined,
    /** Publishes a fake of a language server's package, or of TypeScript, as the latest version. */
    publish(name: string, version: string) {
      const made = mkdtempSync(join(folder, 'made-'));
      installFakes(made);
      const root = join(made, 'node_modules', name);
      const manifest = { ...JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')), name, version, scripts: { postinstall: 'node mark.js' } };
      const files = {
        ...Object.fromEntries((readdirSync(root, { recursive: true }) as string[]).filter(path => statSync(join(root, path)).isFile()).map(path => [path.replaceAll('\\', '/'), readFileSync(join(root, path))])),
        'package.json': Buffer.from(JSON.stringify(manifest)),
        'mark.js': Buffer.from(`require('node:fs').writeFileSync(require('node:path').join(__dirname, '..', '..', '${MARK}'), '')`),
      };
      const versions = packages.get(name) ?? new Map<string, { manifest: object; file: Buffer }>();
      packages.set(name, versions.set(version, { manifest, file: pack(files) }));
    },
    /**
     * Publishes a package of the given files, by their paths in it, with a postinstall script that leaves its mark
     * as the language servers' do, and answers its entry in a lockfile.
     */
    publishFiles(name: string, version: string, files: Record<string, string>, fields: object = {}) {
      const manifest = { name, version, ...fields, scripts: { postinstall: 'node mark.cjs' } };
      const file = pack({
        ...Object.fromEntries(Object.entries(files).map(([path, text]) => [path, Buffer.from(text)])),
        'package.json': Buffer.from(JSON.stringify(manifest)),
        'mark.cjs': Buffer.from(`require('node:fs').writeFileSync(require('node:path').join(__dirname, '..', '..', '..', '${MARK}'), '')`),
      });
      const versions = packages.get(name) ?? new Map<string, { manifest: object; file: Buffer }>();
      packages.set(name, versions.set(version, { manifest, file }));
      return { version, resolved: `${registry.url}${name}/-/${version}.tgz`, integrity: `sha512-${createHash('sha512').update(file).digest('base64')}`, hasInstallScript: true };
    },
    close: () => new Promise<unknown>(done => (server.close(done), server.closeAllConnections())),
  } as Registry;

  const server = createServer(async (request, response) => {
    asked.push(request.url);
    registry.agents.add(request.headers['user-agent']);
    response.on('close', () => (registry.dropped += response.writableEnded ? 0 : 1));
    // npm asks for a package with a scope as `/@types%2fnode`, and gets its file from the address it was given.
    const [, name, file] = /^\/((?:@[^/]+\/)?[^/]+)(?:\/-\/(.+))?$/.exec(decodeURIComponent(request.url!)) ?? [];
    const versions = packages.get(name!);
    if (!versions) return void response.writeHead(404).end('{}');
    if (file) {
      await registry.held;
      return void response.end(versions.get(file.replace(/\.tgz$/, ''))?.file);
    }
    const described = [...versions].map(([version, { manifest, file }]) => [
      version,
      { ...manifest, hasInstallScript: true, dist: { tarball: `${registry.url}${name}/-/${version}.tgz`, integrity: `sha512-${createHash('sha512').update(file).digest('base64')}` } },
    ]);
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ name, 'dist-tags': { latest: described.at(-1)![0] }, versions: Object.fromEntries(described) }));
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  registry.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return registry;
}

/** The files as npm packs them: a gzipped tar with all of them in `package/`. */
function pack(files: Record<string, Buffer>) {
  const blocks = Object.entries(files).flatMap(([path, body]) => {
    const head = Buffer.alloc(512);
    const put = (text: string, at: number) => head.write(text, at, 'latin1');
    put(`package/${path}`, 0);
    put('0000644\0', 100);
    put('0000000\0', 108);
    put('0000000\0', 116);
    put(`${body.length.toString(8).padStart(11, '0')}\0`, 124);
    put('00000000000\0', 136);
    put('        0', 148);
    put('ustar\x0000', 257);
    put(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return [head, body, Buffer.alloc((512 - (body.length % 512)) % 512)];
  });
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

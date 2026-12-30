// Holds one `tailscale serve` for the Brigade service (./tailscale.ts): it runs the command as its child, and ends it when
// its own input closes. When the service ends in any way, a crash included, that input closes, so the route goes with it.
//
//   node tailscale-hold.mts '{"file":"<program>","args":["serve", ...]}'
//
// Its first line of output is the child's process id. Then the child's output and errors pass through as they come, and it
// ends with the child's exit code.

import { spawn } from 'node:child_process'

/** How long the child has to end by itself once it is asked to. */
const ENDING_MS = 2000

const { file, args } = JSON.parse(process.argv[2]) as { file: string; args: string[] }
// Nobody reads any more once the service is gone. The child still has to be ended then.
for (const stream of [process.stdin, process.stdout, process.stderr]) stream.on('error', () => {})

const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
child.on('error', () => process.exit(1))
if (child.pid !== undefined) process.stdout.write(`${child.pid}\n`)
child.stdout.on('data', (piece: Buffer) => process.stdout.write(piece))
child.stderr.on('data', (piece: Buffer) => process.stderr.write(piece))
child.on('close', code => (process.exitCode = code ?? 1, process.stdin.destroy()))

function end(): void {
  child.kill()
  setTimeout(() => child.kill('SIGKILL'), ENDING_MS).unref()
}
process.stdin.on('end', end).on('close', end).resume()
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, end)

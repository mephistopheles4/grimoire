// The one entry file of the Brigade service (docs/spec/0017-brigade-service.md).
//
//   node main.ts [--member=<id>]            the shim, as a harness starts it
//   node main.ts launch <folder> <address>  starts the service and exits
//   node main.ts service <folder> <address> the service

import { spawn } from 'node:child_process'
import { readIdleExit, VERSION } from './names.ts'
import { startService } from './service.ts'
import { ownOptions, runShim } from './shim.ts'

const [role, folder, address] = process.argv.slice(2)

if (role === 'launch') {
  spawn(process.execPath, [import.meta.filename, 'service', folder, address], { cwd: folder, detached: true, stdio: 'ignore', windowsHide: true }).unref()
} else if (role === 'service') {
  const service = await startService({ place: { folder, address }, version: VERSION, idleExitMs: readIdleExit(folder) })
  await service?.done
  process.exit(0)
} else {
  await runShim(ownOptions(process.argv.slice(2), process.env))
  process.exit(0)
}

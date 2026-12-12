// The one entry file of the Brigade service (docs/spec/0017-brigade-service.md).
//
//   node main.ts [--member=<id>] [--host=codex]  the shim, as a harness starts it
//   node main.ts launch <folder> <address>  starts the service and exits. An older copy's shim runs it too (GRIM-227), so it keeps its meaning across versions
//   node main.ts service <folder> <address> the service
//   node main.ts edited                     what Antigravity's hook after an edit runs

import { spawn } from 'node:child_process'
import { acpHarnesses } from './acp.ts'
import { runEdited } from './edited.ts'
import { readSettings, VERSION } from './names.ts'
import { openFiles } from './files.ts'
import { logEnds, startService } from './service.ts'
import { ownOptions, runShim } from './shim.ts'
import { readAgyUsage, readCodexUsage } from './usage.ts'

const [role, folder, address] = process.argv.slice(2)

/** Starts the service from this copy, apart from the process that asks. */
const startServiceProcess = () => spawn(process.execPath, [import.meta.filename, 'service', folder, address], { cwd: folder, detached: true, stdio: 'ignore', windowsHide: true }).unref()

if (role === 'launch') {
  startServiceProcess()
} else if (role === 'service') {
  const settings = readSettings(folder)
  // A Claude Code member starts over ACP. The background sessions of before are followed by their own harness until they end (docs/spec/0043-brigade-claude-on-acp.md, S14).
  const harnesses = acpHarnesses(settings, folder)
  // Installed before the start, so a crash or a signal during it writes its line too; a signal before the service exists ends the process.
  let service: Awaited<ReturnType<typeof startService>> | undefined
  logEnds(process, openFiles(folder).error, () => (service ? service.close() : process.exit(0)))
  service = await startService({ place: { folder, address }, version: VERSION, settings, harnesses, readAgy: readAgyUsage(folder), readCodex: readCodexUsage(folder) })
  // Its own copy changed on disk at the same version, so no newer shim starts the next one: it starts from that copy (GRIM-273).
  if ((await service?.done) === 'copy') startServiceProcess()
  process.exit(0)
} else if (role === 'edited') {
  await runEdited({ env: process.env })
  process.exit(0)
} else {
  await runShim(ownOptions(process.argv.slice(2), process.env))
  process.exit(0)
}

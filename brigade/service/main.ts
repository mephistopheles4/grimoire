// The one entry file of the Brigade service (docs/spec/brigade-service/03-modules.md).
//
//   node main.ts [--member=<id>] [--host=codex]  the shim, as a harness starts it
//   node main.ts launch <folder> <address>  starts the service and exits. An older copy's shim runs it too (GRIM-227), so it keeps its meaning across versions
//   node main.ts service <folder> <address> the service
//   node main.ts terminal <ticket> [<folder> <address>]  the holder, which runs in a member's terminal window (./terminal.ts). A test gives the place
//   node main.ts edited                     what Antigravity's hook after an edit runs

import { acpHarnesses } from './acp.ts'
import { runEdited } from './edited.ts'
import { ownPlace, readSettings, VERSION } from './names.ts'
import { openFiles } from './files.ts'
import { logEnds, startService } from './service.ts'
import { appsHere, codexHere } from './recent-chats.ts'
import { ownOptions, runShim } from './shim.ts'
import { leaveOutStarter } from './service-env.ts'
import { startApart } from './start-apart.ts'
import { runHolder } from './terminal.ts'
import { readAgyUsage, readCodexUsage } from './usage.ts'

const [role, folder, address] = process.argv.slice(2)

/** Starts the service from this copy, apart from the process that asks and, on Windows, from the app it runs in. */
const startServiceProcess = () => startApart({ main: import.meta.filename, folder, address })

if (role === 'launch') {
  await startServiceProcess()
  process.exit(0)
} else if (role === 'service') {
  // Every start of a service comes through here, whoever asked for it and whichever copy ran the start.
  leaveOutStarter(process.env)
  const settings = readSettings(folder)
  // A Claude Code member starts over ACP. The background sessions of before are followed by their own harness until they end (ADR 0041).
  const harnesses = acpHarnesses(settings, folder)
  // Installed before the start, so a crash or a signal during it writes its line too; a signal before the service exists ends the process.
  let service: Awaited<ReturnType<typeof startService>> | undefined
  logEnds(process, openFiles(folder).error, () => (service ? service.close() : process.exit(0)))
  service = await startService({ place: { folder, address }, version: VERSION, settings, harnesses, readAgy: readAgyUsage(folder), readCodex: readCodexUsage(folder), recentApps: appsHere(folder), codexProgram: () => codexHere(folder) })
  // Its own copy changed on disk at the same version, so no newer shim starts the next one: it starts from that copy (GRIM-273).
  // So too when a lead restarts this same copy, or whoever would have started the next one has gone (GRIM-741).
  if ((await service?.done) === 'copy') await startServiceProcess()
  process.exit(0)
} else if (role === 'terminal') {
  const [ticket, itsFolder, itsAddress] = process.argv.slice(3)
  await runHolder(ticket, itsFolder && itsAddress ? { folder: itsFolder, address: itsAddress } : ownPlace())
  process.exit(0)
} else if (role === 'edited') {
  await runEdited({ env: process.env })
  process.exit(0)
} else {
  await runShim(ownOptions(process.argv.slice(2), process.env))
  process.exit(0)
}

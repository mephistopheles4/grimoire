// Which network the phone listener may listen on (docs/spec/incantation/03-modules.md):
// the interface of the default route with the lowest metric, when it is one Ethernet or Wi-Fi
// adapter that is not virtual, and Windows marks its network Private. One PowerShell call reads it
// all, from the classes that Get-NetRoute and its like read: loading those took most of the wait to turn the room on (GRIM-856); it takes no secret and no argument from the network. macOS and Linux have no such mark: there
// phone-place.ts reads which network it is, and room-door.ts holds to the one it was turned on for.

import { execFile } from 'node:child_process'
import { hostname, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { readLinuxNetwork, readMacNetwork } from './phone-place.ts'
import type { Network } from './room-door.ts'

/** One default route, as the script reads it. */
export type Route = { metric: number; address: string; media: string; isVirtual: boolean; isHardware: boolean; profile: string }

const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

export const NETWORK_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
  "function Read-Class($class, $where, $failing = 'Stop') { Get-CimInstance -Namespace root/StandardCimv2 -ClassName $class -Filter $where -ErrorAction $failing }",
  // The numbers are Windows' own: address family 2 is IPv4, and address state 4 is Preferred.
  "$routes = @(Read-Class MSFT_NetRoute 'AddressFamily = 2')",
  // Windows always has some, the loopback ones at least: none is a failed read.
  "if ($routes.Count -eq 0) { throw 'no routes' }",
  "$rows = foreach ($r in @($routes | Where-Object { $_.DestinationPrefix -eq '0.0.0.0/0' })) {",
  '  $on = "InterfaceIndex = $($r.InterfaceIndex)"',
  '  $i = Read-Class MSFT_NetIPInterface "$on AND AddressFamily = 2"',
  "  if ($null -eq $i) { throw 'no metric' }",
  // These three may fail alone: what is missing refuses below, and closes an open room, which a failed read does not.
  '  $a = Read-Class MSFT_NetAdapter $on SilentlyContinue | Where-Object { -not $_.Hidden }',
  '  $ip = Read-Class MSFT_NetIPAddress "$on AND AddressFamily = 2" SilentlyContinue | Where-Object { $_.AddressState -eq 4 } | Select-Object -First 1',
  '  $p = Read-Class MSFT_NetConnectionProfile $on SilentlyContinue',
  "  $media = @{ '9' = 'Native 802.11'; '14' = '802.3' }[\"$($a.NdisPhysicalMedium)\"]",
  "  $mark = @{ '0' = 'Public'; '1' = 'Private'; '2' = 'DomainAuthenticated' }[\"$($p.NetworkCategory)\"]",
  '  [pscustomobject]@{ metric = [int]$r.RouteMetric + [int]$i.InterfaceMetric; address = "$($ip.IPAddress)"; media = "$media"; isVirtual = [bool]$a.Virtual; isHardware = [bool]$a.HardwareInterface; profile = "$mark" }',
  '}',
  'ConvertTo-Json -Compress -InputObject @($rows)',
].join('\n')

const MEDIA = new Set(['802.3', 'Native 802.11'])
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/

/** This computer's name as it goes into the certificate, or undefined when it cannot be one. */
export function localNameOf(name: string): string | undefined {
  const lower = name.toLowerCase()
  return /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(lower) ? lower : undefined
}

/** The one network to listen on, from the default routes, or why there is none (S4.2, S4.4). */
export function pickNetwork(rows: unknown, name: string): Network {
  const routes = (Array.isArray(rows) ? rows : []).filter(
    (row): row is Route => typeof row === 'object' && row !== null && Number.isFinite((row as Route).metric),
  )
  const lowest = Math.min(...routes.map(({ metric }) => metric))
  const first = routes.filter(({ metric }) => metric === lowest)
  // None, or two of the same metric.
  if (first.length !== 1) return { refused: 'adapter' }
  const [route] = first
  if (!MEDIA.has(route.media) || route.isVirtual || !route.isHardware) return { refused: 'adapter' }
  if (route.profile !== 'Private') return { refused: 'public' }
  const local = localNameOf(name)
  if (!IPV4.test(route.address) || local === undefined) return { refused: 'unread' }
  return { address: route.address, name: local }
}

/** Reads the network of this computer. On a system that is none of the three there is no reader. */
export function readNetwork(platform = process.platform): Promise<Network> {
  if (platform === 'darwin') return readMacNetwork()
  if (platform === 'linux') return readLinuxNetwork()
  if (platform !== 'win32') return Promise.resolve({ refused: 'unsupported' })
  return new Promise(resolve => {
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', NETWORK_SCRIPT], { timeout: 5000, windowsHide: true }, (problem, stdout) => {
      if (problem) return resolve({ refused: 'unread' })
      try {
        resolve(pickNetwork(JSON.parse(stdout), hostname()))
      } catch {
        resolve({ refused: 'unread' })
      }
    })
  })
}

/** Changes when an IPv4 address of this computer does. */
export function interfacesNow(): string {
  return JSON.stringify(
    Object.entries(networkInterfaces())
      .flatMap(([name, addresses]) => (addresses ?? []).filter(({ family }) => family === 'IPv4').map(({ address }) => `${name}=${address}`))
      .sort(),
  )
}

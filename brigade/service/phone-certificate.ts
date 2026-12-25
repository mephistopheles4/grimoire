// The phone listener's certificate (docs/spec/incantation/03-modules.md): self-signed,
// ECDSA P-256, for this computer's `.local` name and its address, for 397 days. Windows makes it, and
// it never stays in a store. The PFX and its passphrase are kept each wrapped with DPAPI for this
// user, and unwrapped into memory at each start of the listener. No secret is ever on a command
// line, in a cmdlet's parameter, in a file in the clear or in a log: the passphrase goes to the
// child on its standard input, and comes back, with the PFX, as raw bytes on its standard output.

import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Certificate } from './room-door.ts'

export const PFX_BLOB = 'phone-cert.bin'
export const PASS_BLOB = 'phone-pass.bin'
/** What is not secret: for which network, until when, and its SHA-256. */
export const CERT_FACTS = 'phone-cert.json'

const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const RUN_MS = 30 * 1000
const DAYS = 397

/** The child, as `spawn` makes it: here for the tests. */
export type Start = (program: string, args: string[], options: { windowsHide: boolean; stdio: ['pipe', 'pipe', 'ignore'] }) => {
  stdin: { end(data: string): void }
  stdout: { on(event: 'data', listener: (part: Buffer) => void): void }
  on(event: 'close', listener: (code: number | null) => void): void
  on(event: 'error', listener: (problem: Error) => void): void
  kill(): void
}

const quoted = (text: string) => `'${text.replace(/'/g, "''")}'`

/** Makes the certificate, wraps the PFX and the passphrase it reads on its standard input, and removes the store's copy with its key. */
export function makeScript(folder: string, name: string, address: string): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Security',
    '$pass = [Console]::In.ReadLine()',
    `$san = '2.5.29.17={text}DNS=${name}.local&IPAddress=${address}'`,
    "$eku = '2.5.29.37={text}1.3.6.1.5.5.7.3.1'",
    `$cert = New-SelfSignedCertificate -Subject 'CN=${name}.local' -TextExtension @($san, $eku) -KeyAlgorithm ECDSA_nistP256 -CurveExport CurveName -KeyExportPolicy Exportable -CertStoreLocation 'Cert:\\CurrentUser\\My' -NotAfter (Get-Date).AddDays(${DAYS})`,
    'try {',
    // .NET calls take the passphrase, never a cmdlet's parameter, so module logging does not record it.
    '  $pfx = $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Pfx, $pass)',
    "  $scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser",
    `  [IO.File]::WriteAllBytes((Join-Path ${quoted(folder)} '${PFX_BLOB}'), [System.Security.Cryptography.ProtectedData]::Protect($pfx, $null, $scope))`,
    `  [IO.File]::WriteAllBytes((Join-Path ${quoted(folder)} '${PASS_BLOB}'), [System.Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($pass), $null, $scope))`,
    '  $sha = [BitConverter]::ToString([System.Security.Cryptography.SHA256]::Create().ComputeHash($cert.RawData)).Replace("-", "").ToLowerInvariant()',
    '  [Console]::Out.WriteLine(([DateTimeOffset]$cert.NotAfter).ToUnixTimeMilliseconds().ToString() + " " + $sha)',
    '} finally {',
    "  Remove-Item -LiteralPath ('Cert:\\CurrentUser\\My\\' + $cert.Thumbprint) -DeleteKey",
    '}',
  ].join('\n')
}

/** Unwraps the two blobs and writes them as raw bytes to standard output: the PFX's length in 4 bytes, the PFX, then the passphrase. */
export function unwrapScript(folder: string): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Security',
    "$scope = [System.Security.Cryptography.DataProtectionScope]::CurrentUser",
    `$pfx = [System.Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes((Join-Path ${quoted(folder)} '${PFX_BLOB}')), $null, $scope)`,
    `$pass = [System.Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes((Join-Path ${quoted(folder)} '${PASS_BLOB}')), $null, $scope)`,
    '$out = [Console]::OpenStandardOutput()',
    '$length = [BitConverter]::GetBytes([int]$pfx.Length)',
    'if ([BitConverter]::IsLittleEndian) { [Array]::Reverse($length) }',
    '$out.Write($length, 0, 4)',
    '$out.Write($pfx, 0, $pfx.Length)',
    '$out.Write($pass, 0, $pass.Length)',
    '$out.Flush()',
  ].join('\n')
}

/** Runs one script, which `-EncodedCommand` carries, so no secret is in it; answers its whole output, or undefined when it failed. */
function runScript(start: Start, script: string, input: string): Promise<Buffer | undefined> {
  return new Promise(resolve => {
    const encoded = Buffer.from(script, 'utf16le').toString('base64')
    const child = start(POWERSHELL, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
    const parts: Buffer[] = []
    const timer = setTimeout(() => child.kill(), RUN_MS)
    child.stdout.on('data', part => parts.push(part))
    child.on('error', () => {
      clearTimeout(timer)
      resolve(undefined)
    })
    child.on('close', code => {
      clearTimeout(timer)
      resolve(code === 0 ? Buffer.concat(parts) : undefined)
    })
    child.stdin.end(input)
  })
}

/** What the certificate was made for, kept as a hash: no address or name of this computer stays in a file (S13, claim 8). */
export const networkMark = (network: { address: string; name: string }): string => createHash('sha256').update(`${network.address}
${network.name}`).digest('hex')

type Facts = { for: string; endsAt: number; sha256: string }

export function openPhoneCertificate(folder: string, start: Start = spawn as unknown as Start): Certificate {
  const factsFile = join(folder, CERT_FACTS)
  const readFacts = (): Facts | undefined => {
    try {
      const facts = JSON.parse(readFileSync(factsFile, 'utf8')) as Facts
      return typeof facts.for === 'string' && /^[0-9a-f]{64}$/.test(facts.for) && Number.isFinite(facts.endsAt) && /^[0-9a-f]{64}$/.test(facts.sha256) ? facts : undefined
    } catch {
      return undefined
    }
  }

  return {
    async load({ address, name }) {
      const facts = readFacts()
      if (!facts || !existsSync(join(folder, PFX_BLOB)) || !existsSync(join(folder, PASS_BLOB))) return { refused: 'none' }
      // The phone would warn of a name that is not in it: the room asks for a renew (S5.4).
      if (name === undefined || facts.for !== networkMark({ address, name })) return { refused: 'other' }
      const out = await runScript(start, unwrapScript(folder), '')
      if (!out || out.length < 4) return { refused: 'failed' }
      const length = out.readUInt32BE(0)
      if (out.length < 4 + length) return { refused: 'failed' }
      const pfx = out.subarray(4, 4 + length)
      const passphrase = out.subarray(4 + length).toString('utf8')
      return { tls: { pfx: Buffer.from(pfx), passphrase }, endsAt: facts.endsAt, sha256: facts.sha256 }
    },
    async make({ address, name }) {
      // The certificate is for a name and an address: with no name there is none to make.
      if (name === undefined) return false
      mkdirSync(folder, { recursive: true })
      const passphrase = randomBytes(24).toString('base64url')
      const out = await runScript(start, makeScript(folder, name, address), `${passphrase}\n`)
      const said = /^(\d+) ([0-9a-f]{64})\s*$/.exec(out?.toString('utf8') ?? '')
      if (!said) return false
      writeFileSync(factsFile, JSON.stringify({ for: networkMark({ address, name }), endsAt: Number(said[1]), sha256: said[2] }))
      return true
    },
    erase() {
      for (const file of [PFX_BLOB, PASS_BLOB, CERT_FACTS]) rmSync(join(folder, file), { force: true })
    },
  }
}

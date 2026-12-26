# A daily job for the phone room's certificate

The phone room can have [a name of your own](../skills/incantation/README.md#a-name-of-your-own), whose certificate your own tool
gets and renews. This page has the commands for one such tool, [lego](https://go-acme.github.io/lego/) 5, on each
system. `lego run` gets the certificate the first time, and later renews it when it is due. So run the script once by
hand, then let the job run it.

There are two ways, and you need one:

- **[With Cloudflare's `cf`](#with-cloudflares-cf-without-a-token),** if you already use it: no token to make or guard.
- **With a token,** for everybody else: [Windows](#with-a-token-on-windows), [macOS and Linux](#with-a-token-on-macos-and-linux).

What was tried: the way with `cf`, on Windows 11 with lego 5.10.3 and `cf` 1.2.0. The script below runs the same `cf`
commands, but in this form it ran only against a stand-in for `cf`. The rest, `cf` on macOS and Linux and all of the token way, follows the
tools' own pages, and nobody has reported a try of it yet.

## With Cloudflare's cf, without a token

lego calls a small script, which adds and removes the proof in your DNS with
[`cf`](https://developers.cloudflare.com/cf/). You need `cf` installed with `npm install --global cf` and signed in with
`cf auth login`. Everything runs as you, since the sign-in is yours, and stands in a folder `lego` in your home folder.

What you trade: this sign-in reaches your whole Cloudflare account, and any program you run can use it. A token can be
kept to one zone. If the sign-in ends, the renewal fails, and the phone room popup warns you before the certificate ends:
run `cf auth login` again. `cf auth logout` ends it.

Put lego's program in that folder, and beside it this as `acme-cf.mjs`, with your own domain and name at its top:

```js
#!/usr/bin/env node
// lego calls this with "present" or "cleanup", the record's name with a dot at its end, and its value.
import { execFileSync, execSync } from 'node:child_process'
import { join } from 'node:path'

const zone = 'example.com'
const name = '_acme-challenge.brigade.example.com'

const [action, fqdn, value] = process.argv.slice(2)
if (!['present', 'cleanup'].includes(action) || fqdn !== `${name}.` || !value) {
  console.error(`Refused: ${action} ${fqdn}. Check the domain and the name at the top of acme-cf.mjs.`)
  process.exit(1)
}

// Runs cf with no shell between. An error in cf ends this script with an error, and lego stops.
const cwd = import.meta.dirname
const program = join(execSync('npm root --global', { cwd, encoding: 'utf8' }).trim(), 'cf', 'bin', 'cf')
const records = (...args) =>
  execFileSync(process.execPath, [program, 'dns', 'records', ...args, '--zone', zone], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'],
  })

if (action === 'present') {
  records('create', '--body', JSON.stringify({ type: 'TXT', name, content: `"${value}"`, ttl: 60 }))
} else {
  for (const record of JSON.parse(records('list', '--type', 'TXT', '--name-exact', name))) {
    if (record.content.replaceAll('"', '') === value) records('delete', record.id, '--force')
  }
}
```

With `--accept-tos` below you accept the terms of Let's Encrypt. lego makes the account there by itself, as a key file on
your computer: it needs no email and has no password. The first run on each system below is a safe try with the
authority's test server, in a folder `try` that you can delete after. Its certificate is not a real one.

### cf on Windows

Put these two beside the script. `acme-cf.cmd`:

```bat
@node "%~dp0acme-cf.mjs" %*
```

`renew.cmd`:

```bat
@echo off
setlocal
if not defined LEGO_PATH set "LEGO_PATH=%~dp0data"
set "EXEC_PATH=%~dp0acme-cf.cmd"
set "EXEC_PROPAGATION_TIMEOUT=180"
"%~dp0lego.exe" run --accept-tos --dns exec --dns.resolvers 1.1.1.1:53 -d brigade.example.com %* >> "%~dp0renew.log" 2>&1
```

Then run these in PowerShell, as yourself. Read `renew.log` after the try and again after the real run:

```powershell
$env:LEGO_PATH = "$HOME\lego\try"; & "$HOME\lego\renew.cmd" --server letsencrypt-staging; $env:LEGO_PATH = $null
& "$HOME\lego\renew.cmd"
$job = New-ScheduledTaskAction -Execute "conhost.exe" -Argument "--headless `"$HOME\lego\renew.cmd`""
$me = New-ScheduledTaskPrincipal -UserId (whoami) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName "Brigade certificate" -Action $job -Principal $me -Trigger (New-ScheduledTaskTrigger -Daily -At 4am) -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable)
```

The job runs while you are signed in to Windows, and catches up on a time it missed. The settings name
`C:/Users/YOU/lego/data/certificates/brigade.example.com.crt` and the `.key` beside it.

### cf on macOS and Linux

Save this as `~/lego/renew`, with what `dirname "$(command -v node)"` prints for `NODE_FOLDER`, since a job doesn't know
your shell's `PATH`:

```sh
#!/bin/sh
export PATH="NODE_FOLDER:$PATH" LEGO_PATH="${LEGO_PATH:-$HOME/lego/data}"
export EXEC_PATH="$HOME/lego/acme-cf.mjs" EXEC_PROPAGATION_TIMEOUT=180
exec "$HOME/lego/lego" run --accept-tos --dns exec --dns.resolvers 1.1.1.1:53 -d brigade.example.com "$@"
```

Then run the try and the real one:

```sh
chmod 700 ~/lego ~/lego/lego ~/lego/renew ~/lego/acme-cf.mjs
LEGO_PATH=~/lego/try ~/lego/renew --server letsencrypt-staging
~/lego/renew
```

The settings name `brigade.example.com.crt` and `brigade.example.com.key` in `lego/data/certificates` in your home folder,
with the full path.

The job is the one [with a token](#with-a-token-on-macos-and-linux), but yours instead of root's:

- **On macOS** save its plist as `~/Library/LaunchAgents/brigade-certificate.plist`, with the line below in place of its
  `ProgramArguments`, and run `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/brigade-certificate.plist`. It runs
  while you are signed in.

  ```xml
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string><string>exec "$HOME/lego/renew"</string></array>
  ```

- **On Linux** save its two files in `~/.config/systemd/user`, with `ExecStart=%h/lego/renew`, and run
  `systemctl --user enable --now brigade-certificate.timer`. Then `loginctl enable-linger` lets it run while you are signed out.

## With a token on Windows

These use Cloudflare. For another provider, change `cloudflare` and the variable as
[lego's list](https://go-acme.github.io/lego/dns/) says. The first run asks you to accept the authority's terms.

Put `lego.exe` in `C:\Program Files\lego`, where only an administrator can change files, the token in `token.txt`
there, and this in `renew.cmd` there:

```bat
@echo off
set "LEGO_PATH=C:\Program Files\lego\data"
set "CLOUDFLARE_DNS_API_TOKEN_FILE=C:\Program Files\lego\token.txt"
"C:\Program Files\lego\lego.exe" run --dns cloudflare -d brigade.example.com
```

Then open PowerShell as administrator and run these, with your account's name for `YOU`. The first line gives files that you moved
there the folder's own rights. The next four keep the token from every other account, and the certificate's key from all
but yours. The last two run the script once and add the job:

```powershell
icacls "C:\Program Files\lego" /reset /T
icacls "C:\Program Files\lego\token.txt" /inheritance:r /grant "*S-1-5-18:R" "*S-1-5-32-544:F"
mkdir "C:\Program Files\lego\data\certificates"
icacls "C:\Program Files\lego\data" /inheritance:r /grant "*S-1-5-18:(OI)(CI)F" "*S-1-5-32-544:(OI)(CI)F"
icacls "C:\Program Files\lego\data\certificates" /grant "YOU:(OI)(CI)R"
& "C:\Program Files\lego\renew.cmd"
Register-ScheduledTask -TaskName "Brigade certificate" -User "SYSTEM" -Trigger (New-ScheduledTaskTrigger -Daily -At 4am) -Action (New-ScheduledTaskAction -Execute "C:\Program Files\lego\renew.cmd") -Settings (New-ScheduledTaskSettingsSet -StartWhenAvailable)
```

## With a token on macOS and Linux

The provider and the terms are as on Windows. Everything stands in `/etc/lego` and `/etc/brigade`, which root owns. Don't use `/usr/local`: on a Mac with
Homebrew your own account may change files there, and the job runs as root.

```sh
sudo mkdir -p /etc/lego /etc/brigade
sudo install -o root -m 755 lego /etc/lego/lego
sudo install -o root -m 600 /dev/null /etc/lego/token
```

Write the token into `/etc/lego/token` with an editor that you start with `sudo`. Put this in `/etc/lego/renew` the same way,
with your account's name for `YOU`, then run `sudo chmod 755 /etc/lego/renew`. It hands your account the two
files alone, so the settings name those in `/etc/brigade`:

```sh
#!/bin/sh
set -e
export LEGO_PATH=/etc/lego/data CLOUDFLARE_DNS_API_TOKEN_FILE=/etc/lego/token
/etc/lego/lego run --dns cloudflare -d brigade.example.com
install -o YOU -m 600 /etc/lego/data/certificates/brigade.example.com.crt /etc/brigade/
install -o YOU -m 600 /etc/lego/data/certificates/brigade.example.com.key /etc/brigade/
```

Run it once with `sudo /etc/lego/renew`. Then on macOS save this as `/Library/LaunchDaemons/brigade-certificate.plist`, owned by root, and run
`sudo launchctl bootstrap system /Library/LaunchDaemons/brigade-certificate.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>brigade-certificate</string>
  <key>ProgramArguments</key><array><string>/etc/lego/renew</string></array>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>0</integer></dict>
</dict></plist>
```

On Linux save these two files in `/etc/systemd/system` and run `sudo systemctl enable --now brigade-certificate.timer`:

```ini
# brigade-certificate.service
[Service]
Type=oneshot
ExecStart=/etc/lego/renew
```

```ini
# brigade-certificate.timer
[Timer]
OnCalendar=daily
Persistent=true

[Install]
WantedBy=timers.target
```

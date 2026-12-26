# A daily job for the phone room's certificate

The phone room can have [a name of your own](../skills/incantation/README.md#a-name-of-your-own), whose certificate your own tool
gets and renews. This page has the commands for one such tool, [lego](https://go-acme.github.io/lego/), on each
system. They follow lego's own pages for version 5, and nobody has reported a try of them yet.

These use lego 5 and Cloudflare. For another provider, change `cloudflare` and the variable as
[lego's list](https://go-acme.github.io/lego/dns/) says. `lego run` gets the certificate the first time, when it asks you to accept the authority's
terms, and later renews it when it is due. So run the script once by hand, then let the job run it.

## Windows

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

## macOS and Linux

Everything stands in `/etc/lego` and `/etc/brigade`, which root owns. Don't use `/usr/local`: on a Mac with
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

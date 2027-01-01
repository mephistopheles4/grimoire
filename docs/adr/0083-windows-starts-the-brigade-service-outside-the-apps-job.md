# Windows starts the Brigade service, outside the app's job

Built in GRIM-460.

**The need.** The Brigade service is meant to outlive the app that started it.
On Windows an app can hold what it starts in a job, and ending the job ends all
of it. The service used to be started by a launcher that exits, which gets it
out of the app's process tree but not out of its job. So it ended, with every
member, when Codex ended its plugin server or quit.

**Decision.** On Windows the launcher asks the system's own process service
(WMI, `Win32_Process.Create`) to start the Brigade service, through Windows
PowerShell. The new process is in no app's job. The whole environment crosses
to PowerShell on standard input. The start counts once the service's address
answers. If Windows refuses, or nothing answers within 3 seconds of the launch,
the launcher starts the service as a plain child, as before, and writes one
line to `service.log`. Linux and macOS start it as before.

**What it costs.**

- Members go on working after the app is closed, and can spend usage with no app
  open. [How long it lives](../security/brigade.md#the-brigade-service) says
  how to stop them.
- The service depends on WMI and PowerShell. Some managed machines block
  programs started through WMI. There the service starts inside the app's job and can
  still end with it.
- The 3 seconds must stay under the 10 seconds that a shim gives a launcher. After
  them, or 5 seconds after the launcher ended, the shim starts its own copy's
  service. An older copy would start it inside the job again.
- The shim counts the 5 seconds from the launcher's end (GRIM-875). Counted from
  its start, a start that hung left a slow computer 2 seconds for the plain one.

**What stays open.** A quit or an update of Claude Desktop has ended the service
too, and how is not proven. The next ones after the release show whether this
covers them.

**What was not chosen:**

- **Breaking away from the job.** It is simpler, but the job must allow it, and
  a job like Codex's does not.
- **A scheduled task.** It would work, but it changes the owner's machine.
- **Resuming the members by itself after such an end.** A crash or a Windows
  restart still ends them, and the lead resumes them by hand.

## How this was decided

- **GRIM-460.** The start through WMI.
- **GRIM-875.** The 5 seconds count from the launcher's end, and a launcher gets 10.

// Starts the stand-in on its own and names the chat's process as the one to follow.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
const child = spawn(process.execPath, [join(import.meta.dirname, 'stand-in.mjs'), process.env.CLAUDE_PID, process.argv[2]], { detached: true, stdio: 'ignore', windowsHide: true });
child.unref();
console.log(JSON.stringify({ child: child.pid, claude: process.env.CLAUDE_PID, ppid: process.ppid }));

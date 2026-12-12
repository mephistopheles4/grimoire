# A start fetches origin and installs from the lockfile

Recorded in GRIM-374 from specs 0008 and 0010, still in force.

**The need.** A member that starts from a stale local branch or with drifted
packages does work that fails review or the check for reasons of its own.

**Decision.** A start fetches origin first and makes the member's worktree from
the fetched default branch. A fetch that fails or runs out of time does not stop
the start; the answer says the member may start behind origin. The fetch turns off
git's sign-in prompts, so that it fails instead of waiting; that is no trust check.
The answer also names the commit the member starts from, read from the worktree
before the install, so nothing the member does can move it. Once the
worktree is made, the start installs the repository's packages from its
lockfile, in locked mode, before the agent opens. An install that fails does
not stop the start either: the answer says why in fixed words, and the member
starts without its packages. A worktree that cannot be made, or an agent that
does not open, ends the start in fixed words and leaves no lock.

The install passes no flag on install scripts. The repository's own settings
decide which run, as they would for a person, and the owner's npm settings
from the environment do not reach the package manager.

**What it costs.** A start can take minutes and needs the network.

**Alternatives.** A worktree from the local branch skips the fetch but starts
behind. `npm install` could change the lockfile in the member's first diff.

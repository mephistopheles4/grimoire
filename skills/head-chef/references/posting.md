# Posting

Write the free text of any act on GitHub to a new file named `head-chef-post-<random>.md` in the system's temporary folder, outside any repository, post from it, and delete it after, whatever the result. A merge takes GitHub's default subject, with only its body from that file; any other title goes inline, in quotes, holding only letters, digits, spaces and `. _ - /`, never starting with `-`.

Merge as GitHub's stacked pull requests do, never with `gh pr merge`, which
GitHub refuses on a stacked pull request. A single pull request takes the
asynchronous merge, pinned to that head: `gh api -X PUT
repos/<owner>/<repo>/pulls/<n>/merge-async -f merge_method=<method> -f
sha=<full sha> -F commit_message=@<post file>`, which answers 202 and merges in
the background. A stack takes `gh stack merge <top pr> --yes --<method>`, which
pins no head and takes no body, so read each of its heads just before. Close a
pull request another one replaces. Write the merge body yourself; the subject
is GitHub's default.

The method is one the repository allows: `squash` when it does, else `merge`,
else `rebase`, which keeps the commits as they are and takes no body. Read it
once with `gh api repos/<owner>/<repo> --jq
'{allow_squash_merge,allow_merge_commit,allow_rebase_merge}'`. The repository's
own instructions, when they name a method, come first.

Stack what is approved: Pull requests that are approved and ready to merge are
stacked on top of each other, whether or not their work began as a stack: CI
then runs on all of them in parallel, and one `gh stack merge` on the top lands
them all, in place of a merge and a wait for checks per pull request.

# Page-link claims

The tests marked *in Chrome* drive a real browser. athanor's image has one.

**C1.** `open` shows the file and prints once a tab is connected; a second `open` loads the changed file in the same tab. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L132), "claims 1, 7 and 11: open shows the file, a second open loads a changed one in…" · [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L631), "claims 1 and 7, in the tab: a second open shows the changed file, and after…" (in Chrome).

**C2.** A send ends a waiting `wait`, and sends with nobody waiting come one at a time, in order, also after the server has ended. No text in a send can pass for another line of the command. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L169), "claim 2: a send ends a waiting wait, and sends with nobody waiting come one by…" · [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L197), "claim 2: what a send holds cannot pass for another line of the command, and a…".

**C3.** A `wait` that ended before it printed a send does not use it up. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L212), "claim 3: a wait that ended before it printed a send does not use it up".

**C4.** The agent reads the page and works it by the names it shows. A name that fits no control or several changes nothing and prints the matches. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L380), "claims 4, 5 and 6, on eagle-eye: the agent reads and works the page, cannot…" · [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L447), "claim 4, on a page with every kind of control: an unclear name changes nothing…" (in Chrome).

**C5.** The agent's commands do not press the send button. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L380), "claims 4, 5 and 6, on eagle-eye: the agent reads and works the page, cannot…" · [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L520), "claims 4 and 5, on the contract skill's page: the agent agrees a term, picks an…" (in Chrome).

**C6.** In a linked tab eagle-eye's picks stay out of the address, and the contract skill's answers survive a reload, and a close and an open, until Reset. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L380), "claims 4, 5 and 6, on eagle-eye: the agent reads and works the page, cannot…" · [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L555), "claim 6, on the contract skill's page: an answer is there after a reload, and…" (in Chrome).

**C7.** `close` ends the link and leaves no files. With a send nobody took, it changes nothing until it is told to drop it. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L132), "claims 1, 7 and 11: open shows the file, a second open loads a changed one in…" · [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L228), "claim 7: with a send that nobody took, close changes nothing until it is told…".

**C8.** A wrong `Host`, `Origin` or secret and a body over 1 MiB are refused, on the page's routes and the agent's. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L242), "claim 8: a wrong Host, a wrong Origin, a wrong secret and one byte over 1 MiB…".

**C9.** No command prints the secret (the test runs `open`, `wait` and `close`). Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L286), "claim 9: the secret is not in what a command prints".

**C10.** A linked page runs its own scripts and the link's, no other script, and reaches no other address. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L717), "claim 10: the policy that a linked page gets is its own with the two changes,…" · [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L696), "claim 10, on ${name}: its own script runs, an added one does not, and a request…" (in Chrome).

**C11.** Without a link, or after `close`, the same button copies what it would have sent, and the file works as it did. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L675), "claim 11, in the tab: the file works without a link, its button copies, and its…" · [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L613), "claim 11, on the contract skill's page: the file works without a link, its…" (in Chrome).

**C12.** Every copy of `page-link.mjs` under `skills/` is the same bytes. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L297), "claim 12: every copy of page-link.mjs in this repository is the same bytes".

**C13.** An agent that follows a skill's text opens the page, waits in the background and says a send back. No test or eval.

**C14.** A tab whose stream broke connects again by itself, and one whose server was replaced says that the link has ended. Test: [`tests/page-link.test.mjs`](../../../tests/page-link.test.mjs#L651), "claim 14: a tab whose stream broke connects again by itself, and one whose…" (in Chrome).

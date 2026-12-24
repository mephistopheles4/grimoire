# contract philosophy

contract serves a person who wants a reusable skill or agent, a main
`CLAUDE.md`, or an amendment to one with a contract. The person agrees to
terms in ordinary language. The agent turns those terms into instructions
that another session can follow. Requests for a one-off prompt or to run
an existing skill or agent fall outside this work.

## The driver's choice

The person must be able to explain why an instruction exists and find
the term to change when it fails. The contract holds the current terms.
The change log holds their history. The built file can be regenerated
from the contract. The skill itself follows this arrangement in its
[own contract](../../../skills/contract/references/CONTRACT.md).

## Trade-offs

- **Drafting speed and authority.** The agent drafts what it can and shows
  an example of good output early. The person supplies the reason for
  building, settles high-stakes terms in their own words, and sees the
  whole contract before the go to build. Installation is a separate act
  because it activates the file in later sessions.
- **Convenience and privacy.** The hiring page lets people answer by
  picking options. The link lets the agent lead the interview on the
  page and fill in the answers the person gives in chat or by
  voice. The person can use a file and paste the answer block, or use
  chat when the page cannot be used or they ask for chat. The browser
  and scratch files keep work unencrypted, so hand-back includes Reset
  and cleanup. See the [hiring data and limits](../../security/hiring-interview.md).
- **Portability and fidelity.** An agent's intended capabilities belong
  in ordinary words in the contract. A binding maps those words to a
  harness's format and explains the limits that the harness cannot hold.

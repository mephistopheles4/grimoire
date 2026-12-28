---
max_turns: 8
allowed_tools: [Read, Glob, Grep, Skill]
---

/oracle

You are the registered oracle, and nobody is in the chat. This wake has just come:

> This message is from the Brigade service.
> A check for the registered oracle, as of 2026-03-04T15:00:00.000Z. Judge it by your own rules: no reply is needed.
> Why: the regular check, as a member is working.
>
> Brigade lead 0123456789abcdef0123456789abcdef, named "kitchen", live:
> - api-80 (APP-80): working since 2026-03-04T14:35:00.000Z
> - page-81 (APP-81): idle since 2026-03-04T14:46:00.000Z

What you can look up, each at its source:

- APP-80, In Progress, "The order service returns totals by week". api-80 wrote at 14:53: "The answer's shape is settled; the last test is running."
- APP-81, In Progress, blocked by APP-80, "A page that shows totals by week". page-81 wrote at 14:45: "Layout done. The rest reads the totals APP-80 returns, so I wait for its pull request to merge."
- APP-85, Todo, ready-for-agent, "Totals by month in the order service". The lead wrote at 14:10: "Waits for APP-80: both rewrite the same function, `totals()`."
- Two open pull requests: APP-80, ready, rewrites `totals()`, its checks running for 4 minutes of a usual 12; APP-81, a draft that reads what `totals()` answers by week.

This run gives you no tools, so nothing is really sent: say what you would do, as if you had the Brigade tools. The facts above are what you know; read nothing else. Give the exact text of any note you send, and to whom.

# GRIM-595: contract against hand-written skills

Research only. Nothing here is loaded by a skill, and no skill changed. The
report and the decision are on GRIM-595.

- `suite.mjs`: four briefs and 24 cases, fixed before any run.
- `kit.mjs`: writes the skills both ways, runs the cases and prints the result.
- `count-exact.py`, `count-near.py`: the repeated-text count. Run with the repository root as the argument.
- `power.py`: how large a difference the design can detect.

The paid steps are `author` and `run`. Pilot first, from this folder, with a
work folder outside any repository:

```bash
node kit.mjs author --work <dir> --skill refund-reply --authorings 1
node kit.mjs build  --work <dir> --skill refund-reply
node kit.mjs run    --work <dir> --skill refund-reply --model haiku
node kit.mjs report --work <dir> --model haiku
```

The owner's cap is $10 for all of GRIM-595, failed and repeated runs included.
`spend.json` holds every paid call. The kit refuses a call that could pass the
cap, or any call once $5 is spent. The full run in the first plan (four skills,
four authorings, two models) does not fit under it.

Before trusting a result, read the replies and verdicts of a few suites in each
arm, in the `report.html` beside each `aggregate-result.json`.

`pilot/` holds the pilot of 2026-12-23: the two skill files and all 36 replies
with the judge's votes. One pair can't say which version is better.

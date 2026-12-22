# Panel motion prototype (GRIM-586)

The prototype whose motion the owner approved. It is for reading, on this branch alone: it does not go to `main`. The spec is the document on GRIM-586.

- `motion.js`: the motion layer, with the approved durations in `DEFAULTS`.
- `build.mjs`: every change the prototype makes to `draw.js`, `panel.js` and `panel.css`, each as a pair of old and new text.
- `page.css`: the CSS half of the motion, and the scroll bar. The part from "The controls" on is the prototype's alone.
- `mock.js`, `controls.js`, `page.html`: made-up data and the controls. The build takes none of it.
- `check.cjs`, `claims.cjs`: the checks in Chrome.

Build: `node prototype/grim-586/build.mjs .`, then open `local.html` beside it. Check: set `PLAYWRIGHT_CORE` to a `playwright-core` folder and run `node prototype/grim-586/check.cjs` or `claims.cjs`.

// groundtrack page builder & validator (non-CLI). Zero dependencies.
//
// Nothing here evaluates an expression. Every expression field is text the
// page prints.

import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
export const Groundtrack = require(resolve(here, 'groundtrack.js'));

/* -- the shape, exactly as references/flightpath-file.md states it ---------- */

const CORE = ['id', 'title', 'blurb', 'env', 'nodes', 'graphs'];
const OPTIONAL = ['files', 'layers', 'sheet', 'tour'];
const TOUR_STOP = ['region', 'run', 'move', 'now'];
const TOUR_STOP_OPTIONAL = ['graph', 'tab', 'view', 'layer'];
const GRAPH = ['id', 'title', 'blurb', 'entry', 'presets'];
const NODE = ['name', 'role', 'loc', 'params', 'channels', 'steps', 'touches', 'enteredBy'];
const FILE = ['path', 'change', 'why', 'adds', 'dels'];
const PRESET = ['name', 'blurb', 'input', 'trace'];
const CHANGE = ['new', 'edit', 'delete', 'forbidden'];
/* The two kinds a failure can be. Read from the module rather than written
 * again here: the module orders a tag's kinds by this list, and a second copy
 * that drifted would refuse a cause the page then printed. */
const CAUSE = Groundtrack.KINDS;

/* -- three size limits -------------------------------------------------------
 *
 * Each limit bounds one cost that a small file can make large: a recursion
 * deep enough to overflow the call stack, a tree with more rows than a page
 * can draw, or a scan whose work grows as the product of two counts. */

/** How deep a graph's own call structure goes, counted in calls from its
 *  entry, with no trace read at all. The entry is 0 calls deep. The tree
 *  view walks this structure with an explicit stack, but three walks still
 *  recurse once per call along it: `reachable`, which picks the nodes a
 *  graph draws, and the layout's `walk` (its back edges) and `dfs` (its draw
 *  order). A call graph deep enough can overflow the call stack and crash
 *  them. A thousand calls deep is far past any real call graph. */
const MAX_GRAPH_DEPTH = 1000;

/** The tree view's own row count. `treeRows` draws one row per distinct
 *  path from a graph's entry, not one per node, so a graph that calls two
 *  nodes which each call the same two nodes draws exponentially more rows
 *  than it has nodes. */
const MAX_TREE_ROWS = 20000;

/** The most work `cutEdges` may do, in the units `Groundtrack.cutEdgesWork`
 *  counts. It also bounds how many cuts `--check` prints and the page draws. */
const MAX_CUTEDGES_WORK = 1000000;

/** A count as a reader writes it, with thousands separated: 20,000. */
const count = n => n.toLocaleString('en-US');

const STEP = {
  comment: { req: ['comment'], opt: [] },
  var: { req: ['name', 'expr'], opt: [] },
  if: { req: ['cond', 'then', 'else'], opt: [] },
  goto: { req: ['to'], opt: [] },
  call: { req: ['target'], opt: ['args', 'bind', 'onError'] },
  effect: { req: ['kind', 'desc'], opt: ['args', 'bind', 'onError'] },
  throw: { req: ['tag', 'message', 'cause'], opt: [] },
  return: { req: ['expr'], opt: [] },
};

/* The move kind is the op that ran. These eight names are the eight ops, and
 * four more move a frame rather than run a step. */
const MOVE = {
  comment: { req: ['at', 'next'], opt: [] },
  var: { req: ['at', 'next'], opt: [] },
  if: { req: ['at', 'next'], opt: [] },
  goto: { req: ['at', 'next'], opt: [] },
  call: { req: ['at', 'to', 'next'], opt: [] },
  effect: { req: ['at', 'kind', 'desc'], opt: ['next', 'raised', 'result', 'attempt'] },
  throw: { req: ['at', 'tag', 'message', 'cause'], opt: [] },
  return: { req: ['at'], opt: ['value'] },
  catch: { req: ['at', 'goto', 'next'], opt: [] },
  propagate: { req: [], opt: [] },
  done: { req: [], opt: ['result'] },
  uncaught: { req: ['tag', 'message', 'cause'], opt: [] },
};

/** The moves that name an op. `catch` is not one: it runs no step of its own. */
const OP_MOVES = new Set(['comment', 'var', 'if', 'goto', 'call', 'effect', 'throw', 'return']);

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);

/* Is this the id of a node the author actually wrote?
 *
 * `prog.nodes` comes from JSON.parse, so it carries Object.prototype and
 * answers `constructor`, `toString`, `valueOf`, `hasOwnProperty` and
 * `isPrototypeOf` with an inherited member. Read as `!prog.nodes[id]`, every
 * "is not a node" refusal below silently stops firing for those five names:
 * a graph entering at `constructor`, or a call targeting it, was accepted and
 * then crashed in the walk pass with a stack trace where a refusal belongs.
 *
 * An own-property test is the whole fix, and it belongs at the membership
 * tests rather than at one of them. */
const isNode = (prog, id) => Object.hasOwn(prog.nodes, id);

/* -- refusals -------------------------------------------------------------
 *
 * Every refusal names the file and a path into the document, always. A tool
 * locates the fault from the path without reading the prose.
 *
 * A refusal in a walk names the graph, the run and the move as words after the
 * path, because counting into two arrays to find `graphs[1].presets[0]` is
 * work a person should not have to do. A fault in the file's shape has no run
 * and no move — a top-level unknown key and an empty optional list are both
 * refused before a walk is read — so it prints the path alone rather than
 * naming a run that does not exist.
 */
function refusals(fileLabel) {
  const list = [];
  return {
    list,
    /** A fault in the document's shape: a path into the file, and a reason. */
    shape: (path, why) => list.push(`${fileLabel}: ${path}: ${why}`),
    /** A fault in a walk: the path, then the graph, the run and the move by name. */
    walk: (path, where, why) => list.push(`${fileLabel}: ${path}: ${where}: ${why}`),
  };
}

/** An unknown key is an error. Author-keyed maps never reach here. */
function keys(r, where, obj, req, opt = []) {
  if (!isObj(obj)) return r.shape(where, 'expected an object');
  const named = new Set([...req, ...opt]);
  for (const k of req) if (obj[k] === undefined) r.shape(where, `missing required key "${k}"`);
  for (const k of Object.keys(obj)) if (!named.has(k)) r.shape(where, `unknown key "${k}"`);
}

/* A list the reference calls an array of strings. The page, the findings and
 * --text join, iterate or look these up, so a string there is read one
 * character at a time and an object prints as `[object Object]` or throws.
 * One refusal per bad entry, by index, so a long list says where to look. A
 * refusal names the path and never the value: the value can be anything. */
function refuseNonStrings(r, where, list) {
  list.forEach((v, i) => {
    if (typeof v !== 'string') r.shape(`${where}[${i}]`, 'expected a string');
  });
}
function strings(r, where, v) {
  if (!Array.isArray(v)) return r.shape(where, 'expected an array of strings');
  refuseNonStrings(r, where, v);
}

/* -- pass 0: types ------------------------------------------------------------
 *
 * Every field the reference types as a string or a number, held to that type
 * before any other rule reads it. The later passes turn these values into
 * text, look them up and print them, so a value of the wrong type crashed
 * --check with a stack trace, or printed `[object Object]`, or passed and
 * broke the page (#248). A refusal names the path and never the value, for
 * the reason `refuseNonStrings` gives.
 *
 * It reads a list only when it is one and an object only when it is one, so
 * a structure of the wrong shape is skipped here and refused by the shape
 * pass. A step's and a move's fields are checked as one set whatever the op
 * or kind, so nothing here looks a name up in the step or move table.
 *
 * The three lists below copy the field names in `STEP` and `MOVE`. A field
 * added to either table goes in one of them, or is left out on purpose as
 * a value of any type, as `args`, `bind`, `onError`, `value`, `result` and
 * `raised` are. A field in neither skips the type pass without a sound. */

const STEP_TEXT = ['op', 'label', 'aside', 'comment', 'name', 'expr', 'cond', 'then', 'else', 'to', 'target', 'kind', 'desc', 'tag', 'message', 'cause'];
const MOVE_TEXT = ['k', 'to', 'goto', 'tag', 'message', 'cause', 'kind', 'desc'];
const MOVE_NUMBERS = ['at', 'next', 'attempt'];

function types(prog, r) {
  const held = (obj, where, text, numbers = []) => {
    if (!isObj(obj)) return;
    const at = k => (where ? `${where}.${k}` : k);
    for (const k of text) if (obj[k] !== undefined && typeof obj[k] !== 'string') r.shape(at(k), 'expected a string');
    for (const k of numbers) if (obj[k] !== undefined && typeof obj[k] !== 'number') r.shape(at(k), 'expected a number');
  };
  const each = (list, f) => {
    if (Array.isArray(list)) list.forEach(f);
  };

  held(prog, '', ['id', 'title', 'blurb']);
  held(prog.sheet, 'sheet', ['scopeRule']);
  each(prog.files, (f, i) => held(f, `files[${i}]`, ['path', 'change', 'why'], ['adds', 'dels']));
  if (isObj(prog.layers)) for (const [ln, layer] of Object.entries(prog.layers)) held(layer, `layers.${ln}`, ['entry']);
  if (isObj(prog.nodes))
    for (const [id, n] of Object.entries(prog.nodes)) {
      held(n, `nodes.${id}`, ['name', 'role', 'loc']);
      if (!isObj(n)) continue;
      each(n.steps, (s, i) => {
        /* The shape pass reads every step's label before it checks any
         * step, and a null one has no label to read. */
        if (s === null) r.shape(`nodes.${id}.steps[${i}]`, 'expected an object');
        held(s, `nodes.${id}.steps[${i}]`, STEP_TEXT);
        if (isObj(s)) each(s.onError, (h, j) => held(h, `nodes.${id}.steps[${i}].onError[${j}]`, ['tag', 'goto']));
      });
    }
  each(prog.graphs, (g, gi) => {
    held(g, `graphs[${gi}]`, ['id', 'title', 'blurb', 'entry']);
    if (!isObj(g)) return;
    each(g.presets, (p, pi) => {
      const w = `graphs[${gi}].presets[${pi}]`;
      held(p, w, ['name', 'blurb']);
      if (!isObj(p)) return;
      held(p.trace, `${w}.trace`, ['provenance']);
      if (!isObj(p.trace)) return;
      each(p.trace.steps, (m, j) => {
        held(m, `${w}.trace.steps[${j}]`, MOVE_TEXT, MOVE_NUMBERS);
        if (isObj(m)) held(m.raised, `${w}.trace.steps[${j}].raised`, ['tag', 'message', 'cause']);
      });
    });
  });
  each(prog.tour, (s, i) => held(s, `tour[${i}]`, ['region', 'run', 'now', 'graph', 'tab', 'view', 'layer'], ['move']));
}

/* -- pass 1 and 2: shape and links ----------------------------------------- */

function shape(prog, r) {
  /* The top level is read before anything else asks it a question. A file
   * holding `null`, a number or a list parses as JSON and is not a program,
   * and reading `prog.nodes` off it threw a stack trace where a refusal
   * belongs. */
  if (!isObj(prog)) return r.shape('file', 'expected an object — this is valid JSON and is not a flightpath file');
  /* The old one-graph shape, refused by name and refused first. Read through
   * the ordinary key check it produces `unknown key "entry"` and `missing
   * required key "graphs"` — two lines that describe the symptom and leave the
   * author to work the cure out. The fix is one reshape, so this says it and
   * stops rather than cascading. A file states one change and lists its
   * graphs; accepting both shapes would be two ways to say one thing. */
  if (prog.entry !== undefined || prog.presets !== undefined) {
    return r.shape(
      'file',
      'this is the old one-graph shape. A file now states one change and lists its graphs: move "entry" and "presets" into an entry of a "graphs" array, giving that graph its own id, title and blurb. The change facts — id, title, blurb, env, files, layers, sheet — and the one node map stay at the top level.',
    );
  }
  /* Types first, and alone: every rule below reads these values as text. */
  types(prog, r);
  if (r.list.length) return;
  keys(r, 'file', prog, CORE, OPTIONAL);
  /* Said out loud rather than returned from in silence. A `nodes` that is a
   * list or a null used to end this pass with no refusal about it, so the file
   * was accepted and the walk pass then dereferenced a node that was not
   * there. */
  if (prog.nodes !== undefined && !isObj(prog.nodes)) return r.shape('nodes', 'expected an object keyed by node id');
  if (!isObj(prog.nodes)) return;
  if (!Object.keys(prog.nodes).length) r.shape('nodes', 'state at least one node');

  /* An id reaches an HTML attribute on the page, so it is validated rather
   * than escaped. A name carries the real symbol, which is where a reader
   * looks anyway. */
  if (typeof prog.id !== 'string' || !Groundtrack.ID.test(prog.id)) {
    r.shape('id', `"${prog.id}" is not a plain letters-digits-and-hyphens id`);
  }

  if (prog.files !== undefined) {
    if (!Array.isArray(prog.files)) r.shape('files', 'expected an array');
    else if (!prog.files.length)
      r.shape('files', 'state the changed files, or leave the key out. An empty list claims a change that touched nothing, which is a different statement from saying nothing about changed files.');
    else
      prog.files.forEach((f, i) => {
        keys(r, `files[${i}]`, f, FILE);
        if (isObj(f) && !CHANGE.includes(f.change)) r.shape(`files[${i}]`, `change "${f.change}" is not one of ${CHANGE.join(', ')}`);
      });
  }

  /* `sheet` is one of the three optional fields, and the empty-list rule is
   * about those three. An empty graphsNotDrawn is not the same mistake: it
   * says the run found no other graph worth a draw, which is an ordinary thing
   * for a small change to say. */
  if (prog.sheet !== undefined) {
    keys(r, 'sheet', prog.sheet, ['scopeRule', 'graphsNotDrawn']);
    if (isObj(prog.sheet) && prog.sheet.graphsNotDrawn !== undefined) strings(r, 'sheet.graphsNotDrawn', prog.sheet.graphsNotDrawn);
  }

  if (prog.layers !== undefined) {
    if (!isObj(prog.layers)) r.shape('layers', 'expected an object');
    else if (!Object.keys(prog.layers).length) r.shape('layers', 'state at least one layer, or leave the key out');
    else
      for (const [ln, layer] of Object.entries(prog.layers)) {
        keys(r, `layers.${ln}`, layer, ['nodes'], ['entry']);
        if (!isObj(layer)) continue;
        if (layer.entry !== undefined && !isNode(prog, layer.entry)) r.shape(`layers.${ln}.entry`, `"${layer.entry}" is not a node`);
        if (isObj(layer.nodes))
          for (const [nid, ov] of Object.entries(layer.nodes)) {
            if (!isNode(prog, nid)) r.shape(`layers.${ln}.nodes.${nid}`, 'is not a node');
            keys(r, `layers.${ln}.nodes.${nid}`, ov, ['requirements']);
            if (!isObj(ov) || ov.requirements === undefined) continue;
            strings(r, `layers.${ln}.nodes.${nid}.requirements`, ov.requirements);
            if (Array.isArray(ov.requirements) && !ov.requirements.length)
              r.shape(`layers.${ln}.nodes.${nid}.requirements`, 'state the renamed tokens, or leave the node out of this layer');
          }
      }
  }

  for (const [id, n] of Object.entries(prog.nodes)) {
    if (!Groundtrack.ID.test(id)) r.shape(`nodes.${id}`, 'a node id must be plain letters, digits and hyphens — it reaches the page as an attribute');
    keys(r, `nodes.${id}`, n, NODE);
    if (!isObj(n)) continue;
    if (typeof n.role === 'string' && !n.role.trim()) r.shape(`nodes.${id}.role`, 'is blank — role is an open word, and the page prints it');
    for (const k of ['params', 'enteredBy', 'touches']) if (n[k] !== undefined) strings(r, `nodes.${id}.${k}`, n[k]);
    if (n.channels !== undefined) {
      keys(r, `nodes.${id}.channels`, n.channels, ['success', 'error', 'requirements']);
      if (isObj(n.channels)) {
        if (n.channels.error !== undefined && !Array.isArray(n.channels.error)) r.shape(`nodes.${id}.channels.error`, 'expected an array of failure tags');
        else if (n.channels.error !== undefined) refuseNonStrings(r, `nodes.${id}.channels.error`, n.channels.error);
        if (n.channels.requirements !== undefined && !Array.isArray(n.channels.requirements)) r.shape(`nodes.${id}.channels.requirements`, 'expected an array of tokens');
        else if (n.channels.requirements !== undefined) refuseNonStrings(r, `nodes.${id}.channels.requirements`, n.channels.requirements);
        if (n.channels.success !== undefined && typeof n.channels.success !== 'string') r.shape(`nodes.${id}.channels.success`, 'expected a string');
      }
    }
    if (!Array.isArray(n.steps)) {
      r.shape(`nodes.${id}.steps`, 'expected an array');
      continue;
    }

    const L = Groundtrack.labelsOf(n);
    n.steps.forEach((s, i) => {
      const w = `nodes.${id}.steps[${i}]`;
      /* An own-property test: `constructor` is not an op, though the table
       * would answer it with Object's own. */
      if (!isObj(s) || !Object.hasOwn(STEP, s.op)) return r.shape(w, `op "${s && s.op}" is not one of ${Object.keys(STEP).join(', ')}`);
      const { req, opt } = STEP[s.op];
      keys(r, `${w} (${s.op})`, s, ['op', ...req], ['label', 'aside', ...opt]);
      for (const k of ['then', 'else', 'to']) {
        if (s[k] !== undefined && L[s[k]] === undefined) r.shape(w, `${k} "${s[k]}" is not a label in ${id}`);
      }
      if (s.op === 'call' && !isNode(prog, s.target)) r.shape(w, `target "${s.target}" is not a node`);
      if (s.op === 'throw' && !CAUSE.includes(s.cause)) r.shape(w, `cause "${s.cause}" is not one of ${CAUSE.join(', ')}`);
      /* A fail is part of the node's contract, so its error list names it. A
       * die is a defect, so the list never does. An error list that is not a
       * list is already refused above, and reading it as one here would throw
       * before that refusal prints; nor is it read as empty, which would add a
       * second refusal blaming the tag. */
      const errorList = isObj(n.channels) && n.channels.error;
      if (s.op === 'throw' && CAUSE.includes(s.cause) && isObj(n.channels) && (errorList === undefined || Array.isArray(errorList))) {
        const listed = (errorList || []).includes(s.tag);
        if (s.cause === 'fail' && !listed) r.shape(w, `throws "${s.tag}" as a fail, and ${id}'s error list does not name it`);
        if (s.cause === 'die' && listed) r.shape(w, `throws "${s.tag}" as a die, and ${id}'s error list names it — a die is never in the list`);
      }
      if (s.onError !== undefined && !Array.isArray(s.onError)) r.shape(w, 'onError expected an array of { tag, goto }');
      for (const h of Array.isArray(s.onError) ? s.onError : []) {
        keys(r, `${w}.onError`, h, ['tag', 'goto'], ['bind']);
        if (isObj(h) && L[h.goto] === undefined) r.shape(w, `onError goto "${h.goto}" is not a label in ${id}`);
      }
    });
  }

  /* A graph is an entry point and the runs from it. Nothing else: the nodes,
   * the layers and the ambient values belong to the change, so a symbol two
   * graphs reach is defined once and a layer that renames a token renames it
   * on every sheet. */
  if (!Array.isArray(prog.graphs)) return r.shape('graphs', 'expected an array');
  if (!prog.graphs.length) return r.shape('graphs', 'state at least one graph — a graph is an entry point and the runs from it');
  const graphIds = new Set();
  prog.graphs.forEach((g, gi) => {
    keys(r, `graphs[${gi}]`, g, GRAPH);
    if (!isObj(g)) return;

    /* A graph id reaches the page as an attribute, the way a node id does, so
     * it is validated rather than escaped. */
    if (typeof g.id !== 'string' || !Groundtrack.ID.test(g.id)) {
      r.shape(`graphs[${gi}].id`, `"${g.id}" is not a plain letters-digits-and-hyphens id`);
    } else if (graphIds.has(g.id)) {
      r.shape(`graphs[${gi}].id`, `"${g.id}" is already the id of another graph — a graph id names one sheet`);
    } else graphIds.add(g.id);

    if (!isNode(prog, g.entry)) r.shape(`graphs[${gi}].entry`, `"${g.entry}" is not a node`);
    else {
      /* Measured here, once per graph, rather than in the tree view or
       * --text: a file built to make either one expensive must not make
       * this check expensive too. `boundedGraphWalk` counts the tree view's
       * own rows and stops at the first one past either cap. */
      const walk = Groundtrack.boundedGraphWalk(prog, g.entry, MAX_TREE_ROWS, MAX_GRAPH_DEPTH);
      if (walk.overDepth) {
        r.shape(
          `graphs[${gi}]`,
          `this graph's own call structure goes more than ${count(MAX_GRAPH_DEPTH)} calls deep from "${g.entry}", counting no trace at all. The drawing recurses once per call over this structure, to pick its nodes and to lay them out, and a call graph this deep can crash it. Shorten the deepest chain of calls. Or split the change into more than one graph.`,
        );
      } else if (walk.overRows) {
        r.shape(
          `graphs[${gi}]`,
          `this graph's tree view would draw more than ${count(MAX_TREE_ROWS)} rows from "${g.entry}". The tree view draws one row per path from the entry, not one row per node. A graph that calls the same nodes from more than one place draws more rows than it has nodes. Flatten the call graph. Or split the change into more than one graph.`,
        );
      }
    }

    /* Run names are unique per graph, not per file, so two graphs may each
     * have a happy path. */
    if (!Array.isArray(g.presets)) return r.shape(`graphs[${gi}].presets`, 'expected an array');
    if (!g.presets.length) return r.shape(`graphs[${gi}].presets`, 'state at least one run');
    /* The shape document says run names are unique per graph, and until now
     * nothing held it to that. A repeated name is not cosmetic: `--text <run>`
     * resolves by name and takes the first match, so the second run becomes
     * unreachable from the command line while still printing in the list of
     * runs not shown. A file that offers a reader a run they cannot select is
     * refused rather than shipped. Per graph, not per file — two graphs may
     * each have a happy path. */
    const runNames = new Set();
    g.presets.forEach((p, i) => {
      if (isObj(p) && typeof p.name === 'string') {
        if (runNames.has(p.name)) r.shape(`graphs[${gi}].presets[${i}].name`, `"${p.name}" is already the name of a run in graph "${g.id}" — a repeated name cannot be selected by name`);
        else runNames.add(p.name);
      }
    });
    g.presets.forEach((p, i) => {
      keys(r, `graphs[${gi}].presets[${i}]`, p, PRESET);
      /* Present and not an object: the walk would read its steps. */
      if (isObj(p) && p.trace !== undefined && !isObj(p.trace)) return r.shape(`graphs[${gi}].presets[${i}].trace`, 'expected an object');
      if (!isObj(p) || !isObj(p.trace)) return;
      keys(r, `graphs[${gi}].presets[${i}].trace`, p.trace, ['provenance', 'steps']);
      if (!['authored', 'captured'].includes(p.trace.provenance))
        r.shape(`graphs[${gi}].presets[${i}].trace.provenance`, `"${p.trace.provenance}" is not authored or captured`);
      if (!Array.isArray(p.trace.steps)) return r.shape(`graphs[${gi}].presets[${i}].trace.steps`, 'expected an array');
      if (!p.trace.steps.length) r.shape(`graphs[${gi}].presets[${i}].trace.steps`, 'a trace with no moves shows nothing');
      p.trace.steps.forEach((m, j) => {
        const w = `graphs[${gi}].presets[${i}].trace.steps[${j}]`;
        if (!isObj(m) || !Object.hasOwn(MOVE, m.k)) return r.shape(w, `k "${m && m.k}" is not a move kind`);
        keys(r, `${w} (${m.k})`, m, ['k', ...MOVE[m.k].req], MOVE[m.k].opt);
      });
    });
  });

  /* Counted here, before anything below this pass calls `cutEdges`: a file
   * that would cost too much for it to scan is refused before the scan,
   * not after it has already run long. Only once every refusal above is
   * clear: the count turns each renamed requirement into text, and an entry
   * already refused as not a string can throw doing that, before its
   * refusal prints. */
  const work = r.list.length ? 0 : Groundtrack.cutEdgesWork(prog);
  if (work > MAX_CUTEDGES_WORK) {
    r.shape('layers', `this file's layers would cost ${count(work)} units of work to find the calls they cut, more than the ${count(MAX_CUTEDGES_WORK)} groundtrack allows. A layer costs its renamed tokens times the sum of the argument characters and the call steps in the file. Rename fewer tokens. Or rename them in fewer layers. Or shorten the call arguments.`);
  }

  if (prog.tour !== undefined) tourShape(prog, r);
}

/* A tour is read after the graphs, because a stop names a graph and a run on
 * it. Whether its move is inside the run waits for the walks: that needs the
 * run folded, and a fold of a walk that is not a legal path means nothing. */
function tourShape(prog, r) {
  if (!Array.isArray(prog.tour)) return r.shape('tour', 'expected an array');
  if (!prog.tour.length) return r.shape('tour', 'state at least one stop, or leave the key out. An empty tour offers the reader a walk with nothing in it.');
  /* Graphs by id and each graph's run names, built once rather than
   * searched once per stop, so many stops over many graphs cost their sum
   * and not their product. Maps, so a name is matched and never used as an
   * object key; the first graph with an id is the one a search would find. */
  const graphById = new Map();
  for (const g of prog.graphs) if (isObj(g) && !graphById.has(g.id)) graphById.set(g.id, g);
  const runNames = new Map();
  const hasRun = (graph, name) => {
    if (!runNames.has(graph)) runNames.set(graph, new Set(graph.presets.filter(isObj).map(p => p.name)));
    return runNames.get(graph).has(name);
  };
  prog.tour.forEach((s, i) => {
    const w = `tour[${i}]`;
    keys(r, w, s, TOUR_STOP, TOUR_STOP_OPTIONAL);
    if (!isObj(s)) return;
    if (!Groundtrack.tourRegion(s.region)) r.shape(`${w}.region`, `"${s.region}" is not a region of the page — one of ${Groundtrack.TOUR_REGIONS.map(g => g.name).join(', ')}`);
    else if (s.region === 'sheet' && prog.graphs.length < 2) r.shape(`${w}.region`, 'this file states one graph, so the page has no sheet picker to frame');
    if (s.now !== undefined && (typeof s.now !== 'string' || !s.now.trim())) r.shape(`${w}.now`, 'is blank — the page prints it as what the reader sees at this stop');

    /* The graph by id and the run by name, the way --text takes them. Both are
     * matched against what the file declares and never used as keys. One
     * graph needs no naming; two need it, for the reason --text needs --graph. */
    let graph;
    if (s.graph === undefined) {
      if (prog.graphs.length > 1) r.shape(`${w}.graph`, `this file states ${prog.graphs.length} graphs, so a stop names the one it is on`);
      else graph = prog.graphs[0];
    } else {
      graph = graphById.get(s.graph);
      if (!graph) r.shape(`${w}.graph`, `"${s.graph}" is not a graph of this file`);
    }
    /* A graph whose runs are not a list is already refused above, and the
     * graphs pass goes on past it, so this reads the list only when it is one. */
    if (graph && Array.isArray(graph.presets) && !hasRun(graph, s.run))
      r.shape(`${w}.run`, `"${s.run}" is not a run of graph "${graph.id}"`);
    if (s.tab !== undefined && !Groundtrack.TOUR_TABS.includes(s.tab)) r.shape(`${w}.tab`, `"${s.tab}" is not one of ${Groundtrack.TOUR_TABS.join(', ')}`);
    if (s.view !== undefined && !Groundtrack.TOUR_VIEWS.includes(s.view)) r.shape(`${w}.view`, `"${s.view}" is not one of ${Groundtrack.TOUR_VIEWS.join(', ')}`);
    if (s.layer !== undefined && !(isObj(prog.layers) && Object.hasOwn(prog.layers, s.layer)))
      r.shape(`${w}.layer`, `"${s.layer}" is not a layer this file declares`);
    if (!Number.isInteger(s.move) || s.move < 0) r.shape(`${w}.move`, `expected a whole number from 0, the move the page shows as "n / last" — got ${JSON.stringify(s.move)}`);
  });
}

/* Is each stop's move inside its run? Counted the way the page counts: the
 * fold holds one state before the first step, so a run of n steps has moves 0
 * to n. Read only once every walk is a legal path.
 *
 * A tour can point more than one stop at the same run, and a fold is not
 * cheap to redo — so each run is folded once here and read by every stop
 * that names it, rather than once per stop. */
function tourMoves(prog, r) {
  const lastMoveOf = new Map();
  Groundtrack.tourStops(prog).forEach((t, i) => {
    const key = `${t.graphIndex}:${t.runIndex}`;
    if (!lastMoveOf.has(key)) {
      const trace = prog.graphs[t.graphIndex].presets[t.runIndex].trace;
      lastMoveOf.set(key, Groundtrack.fold(Groundtrack.graphView(prog, t.graphIndex), trace).length - 1);
    }
    const last = lastMoveOf.get(key);
    if (t.move > last) r.shape(`tour[${i}].move`, `move ${t.move} is past the end of run "${prog.tour[i].run}", whose last move is ${last}`);
  });
}

/* -- pass 3: is the walk a legal path? -------------------------------------
 *
 * This proves the walk is a legal path through the graph the file declares. It
 * evaluates nothing: which branch an `if` took and what an effect returned are
 * the author's claims, and the skill says so rather than hiding it.
 */
function path(prog, gi, pi, r) {
  const graph = prog.graphs[gi];
  const { trace: walk, name: runName } = graph.presets[pi];
  /* Every node is written before any is read, so this one cannot reach the
   * prototype today. Bare anyway: the property is one loop order away from
   * being untrue, and nothing would say so. */
  const labels = Groundtrack.bare();
  for (const [id, n] of Object.entries(prog.nodes)) labels[id] = Groundtrack.labelsOf(n);
  const frames = [];

  /* Where a refusal points. The path locates the move for a tool; the names
   * spell the same place out for a person. The two refusals that fire once the
   * tape has run out index no move, so they point at the walk itself rather
   * than at a step that is not there. */
  const base = `graphs[${gi}].presets[${pi}]`;
  const where = `graph "${graph.id}", run "${clip(runName, PRINTED)}"`;
  const pathAt = i => (i >= walk.steps.length ? `${base}.trace` : `${base}.trace.steps[${i}]`);
  const wordsAt = i => (i >= walk.steps.length ? `${where}, at the end of the trace` : `${where}, move ${i}`);
  const bad = (i, m) => r.walk(pathAt(i), wordsAt(i), m);

  /* A walk begins at its graph's entry with the cursor at zero. No move says so. */
  frames.push({ nodeId: graph.entry, pc: 0 });

  /* The move that emptied the frame stack, not the first move to notice. One
   * measured run went 34 -> 36 -> 36 -> 36 errors and finished blaming the
   * checker, when the whole fault was a spurious unwind one move earlier than
   * the refusal pointed at. */
  let emptiedAt = null;
  let emptiedBy = null;

  /* The travelling error. Three of the four frame moves exist only to carry an
   * error somewhere, and without this a walk could unwind a frame that never
   * threw, catch an error that was never raised, or claim a tag reached the
   * top when nothing produced it. Each of those is a walk that contradicts its
   * own graph, which is the class this pass exists to refuse.
   *
   * Set by a throw and by an effect that raised. Kept through an unwind, which
   * is exactly where the error is still moving. Cleared by the catch, and by
   * reaching the top. */
  let raised = null;
  /* An error leaves a frame when it propagates out, or when it reaches the top
   * with the frame still open. The node it leaves states it in its error list
   * when it is a fail, and never when it is a die. */
  const leaves = (i, nodeId) => {
    if (!raised || !CAUSE.includes(raised.cause)) return;
    const listed = ((((prog.nodes[nodeId] || {}).channels) || {}).error || []).includes(raised.tag);
    if (raised.cause === 'fail' && !listed) bad(i, `"${raised.tag}" is a fail and leaves ${nodeId}, but ${nodeId}'s error list does not name it`);
    if (raised.cause === 'die' && listed) bad(i, `"${raised.tag}" is a die and leaves ${nodeId}, but ${nodeId}'s error list names it — a die is never in the list`);
  };
  const noteEmpty = (i, kind) => {
    if (!frames.length) {
      emptiedAt = i;
      emptiedBy = kind;
    }
  };
  const blameEmpty = (i, m) => {
    if (emptiedAt === null) return bad(i, `${m.k} with no frame open`);
    return bad(emptiedAt, `${emptiedBy} emptied the frame stack, and move ${i} (${m.k}) then ran with none open`);
  };

  walk.steps.forEach((m, i) => {
    if (m.k === 'propagate') {
      if (!frames.length) return blameEmpty(i, m);
      if (!raised) bad(i, 'propagate with no error travelling — a frame is popped by a return unless something threw');
      leaves(i, frames[frames.length - 1].nodeId);
      frames.pop();
      noteEmpty(i, 'propagate');
      return;
    }
    if (m.k === 'done') {
      if (frames.length) bad(i, `done arrived with ${frames.length} frame(s) still open`);
      if (raised) bad(i, `done arrived while "${raised.tag}" was still travelling (raised at move ${raised.from}) — an error ends in a catch or at the top, and not by the trace stopping`);
      frames.length = 0;
      return;
    }
    /* A tag cannot be uncaught while a frame it is passing through declares a
     * handler for it. Nothing is evaluated: this reads the call step each open
     * frame is suspended at, which is the step whose onError guards that call.
     * Not the frame's cursor — a call advances the caller to next before
     * pushing, so the cursor sits past the guard. Not any step of the node
     * either — onError is per step, and a handler on some other call is not in
     * this error's way. */
    if (m.k === 'uncaught') {
      if (!raised) bad(i, `"${m.tag}" reached the top uncaught, and no move before it raised anything`);
      else if (raised.tag !== m.tag) bad(i, `"${m.tag}" reached the top, but the error travelling is "${raised.tag}"`);
      else if (raised.cause !== m.cause) bad(i, `"${m.tag}" reached the top as a ${m.cause}, but the error travelling is a ${raised.cause}`);
      for (const fr of frames) leaves(i, fr.nodeId);
      raised = null;
      for (const fr of frames) {
        if (fr.callAt === undefined) continue;
        const guard = ((prog.nodes[fr.nodeId] || {}).steps || [])[fr.callAt];
        for (const h of (guard && guard.onError) || []) {
          if (h.tag === m.tag) bad(i, `"${m.tag}" is uncaught, but ${fr.nodeId}[${fr.callAt}] declares onError for it`);
        }
      }
      frames.length = 0;
      return;
    }

    const f = frames[frames.length - 1];
    if (!f) return blameEmpty(i, m);

    /* While an error is travelling, only the moves that carry it may run. A
     * return here would discard the error without a catch and without it
     * reaching the top, and a step-running move would mean the frame the error
     * is leaving carried on regardless. Both are walks that contradict their
     * own graph. The three moves that carry an error — propagate, catch and
     * uncaught — never reach this line or are excepted below. */
    if (raised && m.k !== 'catch') {
      bad(i, `${m.k} ran while "${raised.tag}" was still travelling (raised at move ${raised.from}) — an error is caught, or it reaches the top`);
    }
    const node = prog.nodes[f.nodeId];
    const L = labels[f.nodeId];
    if (typeof m.at !== 'number' || !node.steps[m.at]) return bad(i, `${m.k} at ${m.at} is not a step of ${f.nodeId}`);
    const st = node.steps[m.at];

    /* `at` is always the step that ran, so it is always the cursor. A catch
     * is the one move that arrives after a propagate, so its `at` names
     * the step in this frame whose onError caught, not the cursor. */
    if (m.k !== 'catch' && m.at !== f.pc) bad(i, `${m.k} ran step ${m.at}, but the cursor sits at ${f.pc}`);

    /* `next` is always where the cursor goes, and it is never worked out. */
    if (m.next !== undefined && !node.steps[m.next]) bad(i, `next ${m.next} is not a step of ${f.nodeId}`);

    /* The move's name is the step's op, enforced in one place. */
    if (OP_MOVES.has(m.k) && st.op !== m.k) bad(i, `a "${m.k}" move ran step ${m.at}, which is a "${st.op}"`);

    switch (m.k) {
      case 'comment':
      case 'var':
      case 'if':
      case 'goto': {
        let ok = false;
        if (st.op === 'if') ok = m.next === L[st.then] || m.next === L[st.else];
        else if (st.op === 'goto') ok = m.next === L[st.to];
        else ok = m.next === m.at + 1;
        if (!ok) bad(i, `no edge from ${m.at} (${st.op}) to ${m.next}`);
        f.pc = m.next;
        break;
      }
      case 'call':
        if (st.op === 'call' && m.to !== st.target) bad(i, `call to "${m.to}", but step ${m.at} targets "${st.target}"`);
        f.pc = m.next;
        f.callAt = m.at;
        if (isNode(prog, m.to)) frames.push({ nodeId: m.to, pc: 0 });
        else bad(i, `call to unknown node "${m.to}"`);
        break;
      case 'effect':
        if (st.op === 'effect' && m.kind !== st.kind) bad(i, `effect kind "${m.kind}" does not match step kind "${st.kind}"`);
        if (m.next !== undefined && m.raised !== undefined) bad(i, 'an effect carries next or raised, never both');
        else if (m.next !== undefined) f.pc = m.next;
        else if (m.raised === undefined) bad(i, 'an effect carries next when it went on, or raised when it threw');
        else {
          /* Found while walking, so it names the graph, the run and the move
           * like every other walk refusal. `keys` reports through `shape`, so
           * it is handed a reporter that routes to the walk form instead —
           * otherwise this one fault, alone among the walk's, would print a
           * path and go quiet about which run it is in. */
          keys({ shape: (p, why) => r.walk(p, wordsAt(i), why) }, `${pathAt(i)}.raised`, m.raised, ['tag', 'message', 'cause']);
          if (isObj(m.raised) && !CAUSE.includes(m.raised.cause))
            bad(i, `raised cause "${m.raised.cause}" is not one of ${CAUSE.join(', ')}`);
          if (isObj(m.raised)) raised = { tag: m.raised.tag, from: i, cause: m.raised.cause };
        }
        break;
      case 'throw':
        if (st.op === 'throw' && m.tag !== st.tag) bad(i, `throw tag "${m.tag}" does not match step tag "${st.tag}"`);
        if (st.op === 'throw' && m.cause !== st.cause) bad(i, `throw cause "${m.cause}" does not match step cause "${st.cause}"`);
        raised = { tag: m.tag, from: i, cause: st.op === 'throw' ? st.cause : m.cause };
        break;
      case 'catch': {
        const declared = (st.onError || []).filter(h => h.goto === m.goto);
        if (!declared.length) bad(i, `catch at ${m.at} (${st.op}): its onError does not name "${m.goto}"`);
        if (!raised) bad(i, `catch at ${m.at} catches nothing — no move before it raised`);
        else if (declared.length && !declared.some(h => h.tag === raised.tag))
          bad(i, `catch at ${m.at} goes to "${m.goto}", which ${f.nodeId} declares for ${declared.map(h => `"${h.tag}"`).join(', ')}, and the error travelling is "${raised.tag}" (raised at move ${raised.from})`);
        if (L[m.goto] === undefined) bad(i, `catch goto "${m.goto}" is not a label in ${f.nodeId}`);
        else if (m.next !== L[m.goto]) bad(i, `catch lands at ${m.next}, but "${m.goto}" is step ${L[m.goto]}`);
        raised = null;
        f.pc = m.next;
        /* The frame resumed, so the call it was suspended at no longer guards
         * anything. The return path clears this for the same reason. */
        f.callAt = undefined;
        break;
      }
      case 'return':
        /* `void` says nothing flows out, so a value handed back contradicts
         * the node's own contract. Read off the frame being popped, before it
         * goes. A null is still a value handed back. The value itself is never
         * quoted: it is recorded run data, and can hold anything. */
        if (isObj(node.channels) && node.channels.success === 'void' && Object.hasOwn(m, 'value'))
          bad(i, `a return move carries a value out of ${f.nodeId}, whose success channel is void — drop the value, or name what ${f.nodeId} returns in channels.success`);
        frames.pop();
        noteEmpty(i, 'return');
        /* The caller resumed, so its call's onError is no longer in any
         * error's way. A propagate does not clear this: there the error is still
         * travelling through the frame. */
        if (frames.length) frames[frames.length - 1].callAt = undefined;
        break;
      default:
        break;
    }
  });

  if (frames.length) bad(walk.steps.length, `the trace ended with ${frames.length} frame(s) still open`);
  /* The last door in the same rule. A walk whose final move propagates the last
   * frame leaves no frame open, so the line above is content — and the error
   * is still travelling with nowhere left to go. An error is caught, or it
   * reaches the top. */
  if (raised) bad(walk.steps.length, `the trace ended while "${raised.tag}" was still travelling (raised at move ${raised.from}) — write the catch, or the uncaught that ends it`);
}

export function check(prog, fileLabel) {
  const r = refusals(fileLabel);
  shape(prog, r);
  /* A key named "__proto__" is refused at any depth, the author-keyed maps
   * included. JSON.parse keeps it as a plain field and the check reads it as
   * one, but the page reads the file as an object literal, where the same key
   * sets the prototype: a layer, an ambient value or an argument the check
   * saw is gone from the page. The walk keeps its own list rather than calling
   * itself, so depth costs memory and not the call stack, and it names a key
   * in the path only when the key is a plain word. */
  const pending = isObj(prog) ? [{ v: prog, up: null, seg: '' }] : [];
  const spell = n => { const segs = []; for (; n && n.up; n = n.up) segs.unshift(n.seg); return segs.join('').replace(/^\./, '') || 'file'; };
  while (pending.length) {
    const n = pending.pop();
    if (Object.hasOwn(n.v, '__proto__')) r.shape(spell(n), 'a key named "__proto__" is refused — the page would read it as a prototype, not a field');
    const list = Array.isArray(n.v);
    for (const [k, x] of Object.entries(n.v).reverse())
      if (x && typeof x === 'object') pending.push({ v: x, up: n, seg: list ? `[${k}]` : `.${/^[A-Za-z0-9_-]{1,64}$/.test(k) ? k : '(a key not printed)'}` });
  }
  if (r.list.length) return r.list; /* links are unreliable once the shape is wrong */
  /* Each walk is validated against the graph it belongs to, entering at that
   * graph's entry. Every rule below that is unchanged. */
  prog.graphs.forEach((g, gi) => g.presets.forEach((_, pi) => path(prog, gi, pi, r)));
  if (!r.list.length && prog.tour !== undefined) tourMoves(prog, r);
  return r.list;
}

/* Which of the tags the file declares each node can produce, itself or
 * through anything it calls, worked out for every node at once. Asking
 * node by node walks everything beneath each one again, so a long chain
 * costs the square of its length. So the nodes are grouped into cycles
 * first, callees before callers, and each group's tags are its own plus
 * its callees' groups' tags, read once.
 *
 * Tarjan's grouping, with a list of open nodes rather than a recursion:
 * this reads every node in the file, including a chain no graph's entry
 * reaches, so no limit on a graph's depth keeps a recursion here inside
 * the call stack. A group's tags are one bit per declared tag. A group
 * that adds no tag of its own and calls one other group shares that
 * group's bits rather than copying them. */
function producibleTags(prog, raisedInWalks) {
  const ids = Object.keys(prog.nodes);
  const indexOf = new Map(ids.map((id, i) => [id, i]));
  const bitOf = new Map();
  for (const id of ids) for (const t of (prog.nodes[id].channels || {}).error || []) if (!bitOf.has(t)) bitOf.set(t, bitOf.size);
  const words = Math.max(1, Math.ceil(bitOf.size / 32));
  const none = new Uint32Array(words);
  const calleesOf = i => {
    const out = [];
    for (const s of prog.nodes[ids[i]].steps || []) if (s.op === 'call' && isNode(prog, s.target)) out.push(indexOf.get(s.target));
    return out;
  };
  const ownBits = i => {
    const out = [];
    const add = t => {
      const b = bitOf.get(t);
      if (b !== undefined) out.push(b);
    };
    for (const t of raisedInWalks[ids[i]] || []) add(t);
    for (const s of prog.nodes[ids[i]].steps || []) {
      if (s.op === 'throw') add(s.tag);
      for (const h of s.onError || []) add(h.tag);
    }
    return out;
  };
  const order = new Int32Array(ids.length).fill(-1);
  const low = new Int32Array(ids.length);
  const group = new Int32Array(ids.length).fill(-1);
  const onStack = new Uint8Array(ids.length);
  const callees = new Array(ids.length);
  const groupBits = [];
  const stack = [];
  let counter = 0;
  const open = v => {
    order[v] = low[v] = counter++;
    stack.push(v);
    onStack[v] = 1;
    callees[v] = calleesOf(v);
  };
  for (let root = 0; root < ids.length; root++) {
    if (order[root] !== -1) continue;
    open(root);
    const walk = [{ v: root, next: 0 }];
    while (walk.length) {
      const top = walk[walk.length - 1];
      const v = top.v;
      if (top.next < callees[v].length) {
        const w = callees[v][top.next++];
        if (order[w] === -1) {
          open(w);
          walk.push({ v: w, next: 0 });
        } else if (onStack[w]) low[v] = Math.min(low[v], order[w]);
        continue;
      }
      walk.pop();
      if (walk.length) {
        const u = walk[walk.length - 1].v;
        low[u] = Math.min(low[u], low[v]);
      }
      if (low[v] !== order[v]) continue;
      /* v closes a group. Every callee of its members is in this group or
       * in one closed before it. */
      const g = groupBits.length;
      const members = [];
      let w;
      do {
        w = stack.pop();
        onStack[w] = 0;
        group[w] = g;
        members.push(w);
      } while (w !== v);
      const own = [];
      const below = new Set();
      for (const m of members) {
        for (const b of ownBits(m)) own.push(b);
        for (const c of callees[m]) if (group[c] !== g) below.add(group[c]);
      }
      let bits;
      if (!own.length && below.size === 0) bits = none;
      else if (!own.length && below.size === 1) bits = groupBits[below.values().next().value];
      else {
        bits = new Uint32Array(words);
        for (const c of below) {
          const cb = groupBits[c];
          for (let x = 0; x < words; x++) bits[x] |= cb[x];
        }
        for (const b of own) bits[b >>> 5] |= 1 << (b & 31);
      }
      groupBits.push(bits);
    }
  }
  return (id, tag) => {
    const b = bitOf.get(tag);
    return ((groupBits[group[indexOf.get(id)]][b >>> 5] >>> (b & 31)) & 1) === 1;
  };
}

/* A name's SHA-256 digest, taken over its UTF-16 units. Encoding it as UTF-8
 * first would turn every unpaired surrogate into U+FFFD, and two names that
 * differ only there would share a digest. */
const digest = s => createHash('sha256').update(s, 'utf16le').digest('hex');

/* A stranger's string as one quoted token on one line. JSON escapes the
 * controls below space; this escapes what it leaves raw and a terminal, a
 * line-splitting tool or a model reading the output can still act on: every
 * control character, every character Unicode says to draw as nothing (the
 * marks that reorder text, the joiners, the tag block, the variation
 * selectors), and the line and paragraph separators. */
const UNSAFE = /[\p{Cc}\p{Default_Ignorable_Code_Point}\u{2028}\u{2029}]/gu;
/* Past this many characters a name prints as its first ones, its length and
 * the start of its digest. An escape is up to six characters for one in the
 * file, so a name of 90,000,000 DEL characters escaped whole passed V8's
 * string limit and ended the command in a stack trace. This bounds what is
 * printed; it refuses nothing. */
export const PRINTED = 200;
/* Each UTF-16 unit as its own `\uXXXX`, so a character above U+FFFF prints
 * as its surrogate pair: still a well-formed JSON escape. */
/* Written out unit by unit, with no array per character: a line of 2,000
 * escapable characters, printed 10,000 times, spent most of its time there. */
const unit = u => `\\u${u.toString(16).padStart(4, '0')}`;
const escaped = s => s.replace(UNSAFE, c => (c.length === 1 ? unit(c.charCodeAt(0)) : unit(c.charCodeAt(0)) + unit(c.charCodeAt(1))));
const quoted = s => {
  const token = escaped(JSON.stringify(s.slice(0, PRINTED)));
  return s.length > PRINTED ? `${token} (the first ${PRINTED} of ${count(s.length)} characters, sha256 ${digest(s).slice(0, 16)})` : token;
};

/* One line the command prints from the file, as one line (#252). A name the
 * author chose reaches refusals, findings, the `ok:` line and the tree, and a
 * line break or a control character in it split the line or reached the
 * terminal raw. So every such line shows each character `UNSAFE` names as its
 * escape. Not through JSON.stringify: that would double every backslash in a
 * Windows file label and change every line printed today.
 *
 * Cut before it is escaped, for the reason `PRINTED` gives, and never through
 * a surrogate pair, which would print half a character. 2,000 is above every
 * line of fixed text here; a line that lists ids or names can pass it. This
 * bounds what is printed; it refuses nothing. */
const LINE = 2000;
const printable = line => {
  if (line.length <= LINE) return escaped(line);
  let kept = line.slice(0, LINE);
  const last = kept.charCodeAt(kept.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) kept = kept.slice(0, -1);
  return `${escaped(kept)} (the first ${count(kept.length)} of ${count(line.length)} characters, sha256 ${digest(line).slice(0, 16)})`;
};
/* A stranger's string where it enters a line, shortened to `n` units with
 * its full length said, and never through a surrogate pair. `printable`
 * bounds a whole line, so a long name pushed the line's own end past the
 * cut: the real counts after a title, the real reason after a run name.
 * And a name drawn on every row of a large tree made each row as long as
 * the name, which ran the reading out of memory. */
export const clip = (s, n) => {
  if (typeof s !== 'string' || s.length <= n) return s;
  let kept = s.slice(0, n);
  const last = kept.charCodeAt(kept.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) kept = kept.slice(0, -1);
  return `${kept}… (${count(s.length)} characters)`;
};

/* The file a `cannot read`, `cannot write` or `wrote` line names: as it was
 * given, with a home folder shortened to `~`, so the user name in it stays
 * off the line (#330). The error's own message is never printed, because it
 * carries the resolved path. */
export const named = file => {
  if (!isAbsolute(file)) return file;
  const home = homedir();
  /* Windows takes either slash and any case, so a forward-slash home path is home too. */
  const fold = process.platform === 'win32' ? t => t.toLowerCase().replaceAll('/', '\\') : t => t;
  if (!home) return file;
  if (fold(file) === fold(home)) return '~';
  return fold(file).startsWith(fold(home + sep)) ? `~${file.slice(home.length)}` : file;
};

/** A line to standard error: refusals, the `ok:` line, `cannot read`. */
export const say = line => console.error(printable(line));
/** A refusal: what failed, then on a `NEXT:` line what to do instead
 *  (AGENTS.md, "Refusals"). */
export const refuse = (what, next) => {
  say(what);
  say(`NEXT: ${next}`);
};
/** A line to standard output: findings and the `--text` graph list. */
export const tell = line => console.log(printable(line));

/* A Set of a stranger's names whose cost stays linear. V8 hashes a string
 * longer than 16,383 characters by its length alone, so a Set of many long
 * names of one length compares each against all the others: a 95 MB file
 * of such params took 13.5 s. Past that length a name is held by its
 * digest instead, in a Set of its own so it never meets a short name. */
const LONG_NAME = 16383;
const nameSet = () => {
  const short = new Set();
  const long = new Set();
  return {
    add: n => (n.length > LONG_NAME ? long.add(digest(n)) : short.add(n)),
    has: n => (n.length > LONG_NAME ? long.has(digest(n)) : short.has(n)),
  };
};

/* Absolute, for the paths the page prints: a drive letter's root, a leading
 * slash or backslash (POSIX, UNC, Git Bash and WSL forms), a `file:` URL, or
 * a home named by its user, as `~name`. `~/` names no one. A web URL and a
 * relative path are not flagged. Read past leading white space, which the
 * page still prints. */
const ABSOLUTE = /^(?:[A-Za-z]:[\\/]|[\\/]|file:|~[^\\/])/i;
const absolute = p => typeof p === 'string' && ABSOLUTE.test(p.trimStart());

/* -- findings -------------------------------------------------------------
 *
 * A finding is not a refusal. Each one is computed from the file alone with no
 * run, each one is a thing a reader may have meant, and none of them makes the
 * file illegal. The two the spec left unplaced are here rather than in the
 * validator for that reason: neither is a graph-versus-walk contradiction, and
 * refusing a file for one would refuse a file that says exactly what its
 * author meant.
 */
export function findings(prog) {
  const out = [];

  /* A path the page prints that is absolute (#249). A path from a home
   * folder carries the author's user name onto a page they may share, so
   * the finding names the field and never the path, which would put the
   * name in a terminal or a CI log too. A finding, not a refusal: the file
   * may be one the author keeps to themselves. */
  const flagAbsolute = (path, p) => {
    if (absolute(p)) out.push(`${path} is an absolute path, and the page prints it: write it relative to the repository root`);
  };
  (prog.files || []).forEach((f, i) => flagAbsolute(`files[${i}].path`, f.path));
  for (const [id, n] of Object.entries(prog.nodes)) {
    if (typeof n.loc === 'string') flagAbsolute(`nodes.${id}.loc`, n.loc);
    (n.touches || []).forEach((p, i) => flagAbsolute(`nodes.${id}.touches[${i}]`, p));
    (n.enteredBy || []).forEach((p, i) => flagAbsolute(`nodes.${id}.enteredBy[${i}]`, p));
  }

  /* One file edited by several nodes. Legal, and worth seeing: it is the shape
   * a change takes when one file carries two concerns. */
  /* Keyed by a changed file's path, which nothing validates. An absolute
   * path is named by the first field that holds it, for the reason above. */
  const editors = Groundtrack.bare();
  for (const [id, n] of Object.entries(prog.nodes)) {
    (n.touches || []).forEach((p, i) => {
      if (!Object.hasOwn(editors, p)) editors[p] = { first: `nodes.${id}.touches[${i}]`, ids: [] };
      editors[p].ids.push(id);
    });
  }
  for (const [p, { first, ids }] of Object.entries(editors)) {
    if (ids.length > 1) out.push(`several nodes edit ${absolute(p) ? first : p}: ${ids.join(', ')}`);
  }

  /* A node no graph's entry reaches. It is drawn by no sheet, so it is worth
   * seeing — but it is legal, because a node the author has written and not
   * yet connected is a work in progress and not a contradiction. */
  const reached = new Set();
  for (const g of prog.graphs) for (const id of Groundtrack.reachable(prog, g.entry)) reached.add(id);
  for (const id of Object.keys(prog.nodes)) {
    if (!reached.has(id)) out.push(`no graph's entry reaches ${id}, so no sheet draws it`);
  }

  /* An error list declaring a tag nothing beneath it can produce.
   *
   * A node produces a tag three ways: it throws it, a step of it declares a
   * handler for it, or one of its effects raised it in a walk this file
   * carries. The third source is why this reads the walks. A step gives an
   * effect no failure set — the shape has no field for one, on purpose — so a
   * rule that read the steps alone would report every effect that can fail,
   * which is most of them, and the finding would mean nothing.
   */
  /* Keyed by a node id, and an id is no safer here than any other author
   * string — the pattern that guards it is about attributes. */
  const raisedInWalks = Groundtrack.bare();
  prog.graphs.forEach((g, gi) => {
    const view = Groundtrack.graphView(prog, gi);
    for (const p of g.presets) {
      const states = Groundtrack.fold(view, p.trace);
      for (const l of states[states.length - 1].ledger) {
        if (l.raised) (raisedInWalks[l.nodeId] = raisedInWalks[l.nodeId] || new Set()).add(l.raised.tag);
      }
    }
  });

  const canProduce = producibleTags(prog, raisedInWalks);
  for (const [id, n] of Object.entries(prog.nodes)) {
    for (const tag of (n.channels || {}).error || []) {
      if (!canProduce(id, tag)) out.push(`${id} declares error tag "${tag}", and nothing beneath it produces that tag`);
    }
  }

  /* A handler for a tag the file throws as a die. Legal — a defect can be
   * caught — and worth seeing, because a catch of a defect should be on
   * purpose. */
  const causes = Groundtrack.failureKinds(prog);
  for (const [id, n] of Object.entries(prog.nodes)) {
    (n.steps || []).forEach((s, at) => {
      for (const h of s.onError || []) {
        if ((causes[h.tag] || []).includes('die')) out.push(`${id}[${at}] catches "${h.tag}", which the file throws as a die`);
      }
    });
  }

  /* A node whose role is exactly `pure` and whose steps run an effect. The
   * one role word anything branches on, and only here: the word claims no
   * effects, the steps say otherwise, and a reader cannot tell which is
   * wrong. The first effect is named, because one is enough to break the
   * claim. */
  for (const [id, n] of Object.entries(prog.nodes)) {
    if (n.role !== 'pure') continue;
    const at = (n.steps || []).findIndex(s => s.op === 'effect');
    if (at >= 0) {
      const s = n.steps[at];
      out.push(`${id} is marked pure, which claims no effects, and ${id}[${at}] runs one: ${s.kind} "${s.desc}"`);
    }
  }

  /* A call step passing an arg name its callee's params do not name. Often
   * meant — an options object's fields, a word naming a route — so it is a
   * finding. Only an object `args` is compared: its keys are the callee's
   * param names. A param's name is what precedes its first `=`, and a rest
   * param accepts every name.
   *
   * The shape pass refuses a `params` that is not an array of strings, and
   * findings run only on a file with no refusal. So the type test below
   * never fails from the command line, and no test reaches it; it stays so
   * the exported function holds without that guarantee, giving such a
   * callee a null verdict that skips the comparison. Each callee is worked
   * out once and its verdict kept, a null one included, so many calls into
   * one long list cost their sum and not their product. A Set (`nameSet`),
   * because a name is a stranger's string and never an object key. Each
   * name is printed quoted, so a line break in one cannot split the line,
   * and with the characters JSON leaves raw escaped too (see `quoted`). */
  const accepts = new Map();
  const acceptsOf = id => {
    if (!accepts.has(id)) {
      const ps = prog.nodes[id].params;
      let verdict = null;
      if (Array.isArray(ps) && ps.every(p => typeof p === 'string')) {
        const names = nameSet();
        let rest = false;
        for (const p of ps) {
          /* Cut at the first `=` rather than split at every one: a param
           * of a million `=` would otherwise build a list a million long. */
          const eq = p.indexOf('=');
          const name = (eq < 0 ? p : p.slice(0, eq)).trim();
          if (name.startsWith('...')) rest = true;
          else names.add(name);
        }
        verdict = { names, rest };
      }
      accepts.set(id, verdict);
    }
    return accepts.get(id);
  };
  for (const [id, n] of Object.entries(prog.nodes)) {
    (n.steps || []).forEach((s, at) => {
      if (s.op !== 'call' || !isObj(s.args) || !isNode(prog, s.target)) return;
      const callee = acceptsOf(s.target);
      if (!callee || callee.rest) return;
      const unnamed = Object.keys(s.args).filter(a => !callee.names.has(a));
      if (unnamed.length) out.push(`${id}[${at}] calls ${s.target} with args its params do not name: ${unnamed.map(quoted).join(', ')}`);
    });
  }

  /* Files in the change that no node accounts for, by name. A
   * documentation-only or config-only part of a change is not silently
   * dropped. */
  const fileAt = new Map();
  (prog.files || []).forEach((f, i) => fileAt.has(f.path) || fileAt.set(f.path, `files[${i}].path`));
  for (const p of Groundtrack.unaccountedFiles(prog)) out.push(`no node accounts for ${absolute(p) ? fileAt.get(p) : p}`);

  /* A cut edge is derived, never declared. */
  for (const c of Groundtrack.cutEdges(prog)) {
    out.push(`layer "${c.layer}" cuts ${c.from}[${c.at}] -> ${c.to} (token "${c.token}")`);
  }

  return out;
}

/* -- the text output ------------------------------------------------------
 *
 * One shared trace drives the page and the text, so the two produce the same
 * row list. One row is a call site, not a node, so a node called twice appears
 * twice. Without the run's end marks every run in a file prints the same text,
 * which would make the reader's choice of run change nothing.
 */
export function text(prog, graphIndex, runIndex) {
  const view = Groundtrack.graphView(prog, graphIndex);
  const i = runIndex === undefined ? Groundtrack.suggestRun(view) : runIndex;
  const run = view.presets[i];
  const rows = Groundtrack.treeRows(view, run.trace);
  const L = [];
  /* Each stranger's string shortened where it enters a line (see `clip`).
   * To half a line, so a row's own words after a name still print. The
   * shipped files' longest such string, a run's blurb, is 550. */
  const c = s => clip(s, LINE / 2);

  /* Read across the whole file, because the sentence says "in this file". A
   * change whose first graph was written by hand and whose second was captured
   * is mixed, and saying so on either sheet is the honest reading. */
  const kinds = [...new Set(prog.graphs.flatMap(g => g.presets.map(p => p.trace.provenance)))];
  L.push(
    kinds.length === 1 && kinds[0] === 'captured'
      ? 'The traces in this file were captured from a real run.'
      : kinds.length === 1
        ? 'The traces in this file were written by hand. They are claims about the program, not recordings of it.'
        : 'The traces in this file are mixed: some were captured from a real run, some were written by hand.',
  );
  L.push('');
  L.push(`${c(prog.title)}`);
  L.push(`run "${c(run.name)}" — ${c(run.blurb)}`);
  L.push('');

  /* One node can hold many rows — a node called from more than one place is
   * drawn once per call site — so its layer text is worked out once here,
   * by node id, rather than rescanning every layer for every row. Built in
   * the same layer order the per-row loop used to read, so a node's lines
   * print in that order either way. */
  const layerLines = Groundtrack.bare();
  for (const [ln, layer] of Object.entries(prog.layers || {})) {
    for (const [nid, ov] of Object.entries((layer && layer.nodes) || {})) {
      if (ov && ov.requirements && ov.requirements.length) {
        (layerLines[nid] = layerLines[nid] || []).push(`requirements under ${c(ln)}: ${c(ov.requirements.join(', '))}`);
      }
    }
  }
  const layerPrinted = new Set();

  for (const row of rows) {
    const pad = '  '.repeat(row.depth);
    const arrow = row.depth ? '-> ' : '';
    L.push(`${pad}${arrow}${c(row.name)}  [${c(row.role)}]  ${c(row.state)}${row.repeat ? '  (seen above — stopped)' : ''}`);
    /* Where this call site stood on the error, in the rail's words: the tag
     * beside the throw, and nothing beside the rest. Only an
     * error still live at the end of the trace shows here, because that is
     * where the text reads the trace. */
    if (row.errorPath) {
      const how = row.errorPath.how.map(h => (Groundtrack.ERROR_POSITION[h] === 'thrown' ? `${h} ${c(row.errorPath.tag)}` : h));
      L.push(`${pad}   error path: ${how.join(', ')}`);
    }
    /* The tag, then the kind the file gives it. A tag the file gives no kind
     * for prints bare, and one given two prints both. */
    const E = row.error.length ? row.error.map(t => [t, ...(row.kinds[t] || [])].join(' ')).join(' · ') : 'never';
    const R = row.requirements.length ? row.requirements.join(', ') : 'none';
    L.push(`${pad}   success ${c(row.success) || '—'}   error ${c(E)}   requirements ${c(R)}`);
    if (row.site && (row.site.label || row.site.aside)) {
      if (row.site.label) L.push(`${pad}   at "${c(row.site.label)}"`);
      if (row.site.aside) L.push(`${pad}   ${c(row.site.aside)}`);
    }
    /* Printed once per node, at the first row that draws it, never once per
     * row: a layer's requirements are a fact about the node, unchanged by
     * which call site reached it, and a node with many call sites — the
     * tree draws one row per site, not per node — would otherwise repeat
     * the same line once per site. On a node reached from thousands of
     * sites that repetition is what turned a normal-sized note into output
     * too large for one string to hold. */
    if (!layerPrinted.has(row.id)) {
      for (const line of layerLines[row.id] || []) L.push(`${pad}   ${line}`);
      layerPrinted.add(row.id);
    }
    for (const fx of row.effects) L.push(`${pad}   · ${c(fx.kind)}  ${c(fx.desc)} — ${c(fx.mark)}`);
  }

  /* The tour is the file's, not the run's, so it prints whichever run was
   * asked for. Two lines a stop: where it takes the page and what the reader
   * sees there, then what the region is, in the page's words. A tab, view or
   * layer prints once a stop has set it, because the page keeps it from then
   * on. The graph is named only when there is more than one. */
  if (prog.tour) {
    const stops = Groundtrack.tourStops(prog);
    L.push('');
    L.push(`tour of this file, ${stops.length} stop${stops.length === 1 ? '' : 's'}:`);
    stops.forEach((t, n) => {
      const graph = prog.graphs[t.graphIndex];
      const where = [
        t.region.label,
        ...(prog.graphs.length > 1 ? [`graph "${c(graph.id)}"`] : []),
        `run "${c(graph.presets[t.runIndex].name)}"`,
        `move ${t.move}`,
        ...(t.tab ? [`tab ${c(t.tab)}`] : []),
        ...(t.view ? [`view ${c(t.view)}`] : []),
        ...(t.layer ? [`layer ${c(t.layer)}`] : []),
      ];
      L.push(`  ${n + 1}. ${where.join(' · ')} — ${c(t.now)}`);
      L.push(`     what it is: ${t.region.what}`);
    });
  }

  const others = view.presets.filter((_, j) => j !== i);
  if (others.length) {
    L.push('');
    L.push('other runs in this file:');
    for (const p of others) L.push(`  "${c(p.name)}" — ${c(p.blurb)}`);
  }
  /* Each of the tree's own lines through `printable`, so a line break inside
   * a name or a blurb shows as an escape and the tree keeps its shape. */
  return L.map(printable).join('\n');
}

/* -- the page -------------------------------------------------------------- */

/* Vellum's own faces, the Latin files, under the weights and the range Vellum
 * declares for them. Each is a variable font, so one file holds every weight. A
 * glyph outside the range, such as the arrow, takes the next family the token
 * names. See assets/VELLUM.md. */
const LATIN =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, ' +
  'U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';

const FONTS = [
  ['Archivo', '600 700', 'archivo-latin.woff2'],
  ['Public Sans', '400 700', 'public-sans-latin.woff2'],
  ['Chivo Mono', '400 600', 'chivo-mono-latin.woff2'],
];

export function page(prog, titleOverride) {
  const template = readFileSync(resolve(here, '..', 'assets', 'template.html'), 'utf8');
  const moduleSource = readFileSync(resolve(here, 'groundtrack.js'), 'utf8').replace(/\nif \(typeof module[^\n]*\n?$/, '\n');

  /* Vellum, vendored whole: its styles, and the script behind its help notes,
   * tabs and scheme control. Both are inlined, because a rendered page is one
   * file and must stand on its own. Do not edit either copy in place: a test
   * holds each to the hash of the commit assets/VELLUM.md names. */
  const asset = name => readFileSync(resolve(here, '..', 'assets', name));
  const vellum = asset('vellum.bundle.css').toString('utf8');
  const behaviours = asset('vellum.behaviours.js').toString('utf8');

  /* The faces are vendored and inlined, so the page makes no network request
   * at all. A font CDN is a dependency on somebody else's uptime, some hosts
   * will not load one, and a drawing whose monospace silently degrades is a
   * worse drawing. */
  const faces = FONTS.map(([family, weights, file]) =>
    `@font-face{font-family:'${family}';font-style:normal;font-weight:${weights};font-display:block;unicode-range:${LATIN};src:url(data:font/woff2;base64,${asset(file).toString('base64')}) format('woff2')}`,
  ).join('\n');

  /* JSON inside a script block: every "<" is written as its JSON escape, so no
   * author string can close the block or open a comment in it. "</script>"
   * would end it, and a comment opener followed by "<script" puts the
   * tokenizer where the page's own "</script>" ends nothing. A script reads
   * the escape as "<". */
  const data = JSON.stringify(prog).replace(/</g, '\\u003c');

  /* Function replacements, and this is load-bearing rather than style. A
   * string replacement is interpreted: $&, $` and $' stand for the match and
   * the text on either side of it, so author text carrying one of those
   * splices a slab of the template into the middle of the page — including the
   * template's own real closing script tag, which the replace above cannot help
   * with because that tag never went through the file. A function
   * replacement is inserted literally and has no patterns at all.
   *
   * One pass, and this is load-bearing too. Filled one after another, each
   * fill took the first match in the page built so far, so a title that
   * spelled a later placeholder took that insert: the module went into the
   * title, and the page loaded with no code. One regex over the template
   * fills every slot where the template has it, and never searches what a
   * fill put in. */
  /* The sheet picker is rendered here rather than built by the page's script,
   * because a control the script creates is in no page as a string and so no
   * test can count one per graph. Same bargain as the files tab: the markup is
   * the module's, and this splices it in. A one-graph file gets nothing. */
  const picker = Groundtrack.sheetPickerMarkup(prog);
  const effectiveTitle = typeof titleOverride === 'string' && titleOverride.trim() ? titleOverride.trim() : prog.title;

  const fills = {
    '/*TITLE*/': () => String(effectiveTitle).replace(/[<>&]/g, ''),
    '/*VELLUM*/': () => vellum,
    '/*VELLUM_JS*/': () => behaviours,
    '/*FONTS*/': () => faces,
    '<!--SHEETS-->': () => picker,
    '<!--TOUR-->': () => Groundtrack.tourButtonMarkup(prog),
    '/*DATA*/': () => data,
    '/*MODULE*/': () => moduleSource,
  };
  return template.replace(/\/\*(?:TITLE|VELLUM|VELLUM_JS|FONTS|DATA|MODULE)\*\/|<!--(?:SHEETS|TOUR)-->/g, slot => fills[slot]());
}

export function renderStaticHtml({ data, title } = {}) {
  const prog = Groundtrack.hardenKeys(data);
  return page(prog, title);
}

export function buildHostedViewSpec({ data, title } = {}) {
  const prog = Groundtrack.hardenKeys(data);
  const effectiveTitle = typeof title === 'string' && title.trim() ? title.trim() : prog.title;
  const asset = name => readFileSync(resolve(here, '..', 'assets', name));
  const faces = FONTS.map(([family, weights, file]) =>
    `@font-face{font-family:'${family}';font-style:normal;font-weight:${weights};font-display:block;unicode-range:${LATIN};src:url(data:font/woff2;base64,${asset(file).toString('base64')}) format('woff2')}`,
  ).join('\n');
  return {
    kind: 'groundtrack',
    title: String(effectiveTitle).replace(/[<>&]/g, ''),
    templateHtml: readFileSync(resolve(here, '..', 'assets', 'template.html'), 'utf8'),
    moduleSource: readFileSync(resolve(here, 'groundtrack.js'), 'utf8').replace(/\nif \(typeof module[^\n]*\n?$/, '\n'),
    vellumCss: asset('vellum.bundle.css').toString('utf8'),
    behavioursJs: asset('vellum.behaviours.js').toString('utf8'),
    facesCss: faces,
    sheetPickerMarkup: Groundtrack.sheetPickerMarkup(prog),
    tourButtonMarkup: Groundtrack.tourButtonMarkup(prog),
    data: prog,
  };
}

function findProtoKey(root) {
  const pending = isObj(root) ? [{ v: root, up: null, seg: '' }] : [];
  const spell = n => { const segs = []; for (; n && n.up; n = n.up) segs.unshift(n.seg); return segs.join('').replace(/^\./, '') || 'file'; };
  while (pending.length) {
    const n = pending.pop();
    if (Object.hasOwn(n.v, '__proto__')) return spell(n);
    const list = Array.isArray(n.v);
    for (const [k, x] of Object.entries(n.v).reverse()) {
      if (x && typeof x === 'object') {
        pending.push({ v: x, up: n, seg: list ? `[${k}]` : `.${/^[A-Za-z0-9_-]{1,64}$/.test(k) ? k : '(a key not printed)'}` });
      }
    }
  }
  return null;
}

export async function loadPageInput({ sourcePath, data, title, graph } = {}) {
  let rawObj;
  let fileLabel = 'flightpath';
  if (sourcePath !== undefined) {
    if (typeof sourcePath !== 'string' || !sourcePath.trim()) {
      return { ok: false, error: 'sourcePath must be a non-empty string.', next: 'Pass a valid path to a .flightpath.json file.' };
    }
    fileLabel = sourcePath;
    let rawText;
    try {
      rawText = readFileSync(sourcePath, 'utf8');
    } catch (e) {
      return {
        ok: false,
        error: `cannot read ${named(sourcePath)}: ${e.code || e.name}`,
        next: 'Name a flightpath file that is at that path and readable.',
      };
    }
    try {
      rawObj = JSON.parse(rawText);
    } catch (e) {
      if (e instanceof SyntaxError) {
        const at = /\(line (\d+) column (\d+)\)/.exec(e.message);
        return {
          ok: false,
          error: `cannot read ${named(sourcePath)}: not valid JSON${at ? `, at line ${at[1]} column ${at[2]}` : ''}`,
          next: "Fix the file's JSON there, then open it again.",
        };
      }
      return {
        ok: false,
        error: `cannot read ${named(sourcePath)}: ${e.code || e.name}`,
        next: 'Fix the flightpath file, then open it again.',
      };
    }
  } else if (data !== undefined) {
    if (typeof data === 'string') {
      try {
        rawObj = JSON.parse(data);
      } catch (e) {
        if (e instanceof SyntaxError) {
          const at = /\(line (\d+) column (\d+)\)/.exec(e.message);
          return {
            ok: false,
            error: `cannot read flightpath: not valid JSON${at ? `, at line ${at[1]} column ${at[2]}` : ''}`,
            next: "Fix the file's JSON there, then open it again.",
          };
        }
        return { ok: false, error: `data is not valid JSON: ${e.message}`, next: 'Pass a valid flightpath object or JSON string.' };
      }
    } else if (data && typeof data === 'object' && !Array.isArray(data)) {
      rawObj = data;
    } else {
      return { ok: false, error: 'data must be a flightpath object.', next: 'Pass a valid flightpath object or a sourcePath to a .flightpath.json file.' };
    }
  } else {
    return { ok: false, error: 'No flightpath file or data was given.', next: 'Pass sourcePath to a .flightpath.json file or pass inline data.' };
  }

  const protoAt = findProtoKey(rawObj);
  if (protoAt !== null) {
    return {
      ok: false,
      error: `${fileLabel}: ${protoAt}: a key named "__proto__" is refused — the page would read it as a prototype, not a field`,
      next: 'Remove the "__proto__" key from the flightpath file, then open it again.',
    };
  }

  let prog;
  try {
    prog = Groundtrack.hardenKeys(rawObj);
  } catch (e) {
    return {
      ok: false,
      error: `${fileLabel}: failed to harden flightpath keys (${(e && e.code) || (e instanceof Error ? e.name : 'an error')})`,
      next: 'Pass a valid flightpath object without prototype or exotic properties.',
    };
  }

  const errs = check(prog, fileLabel);
  if (errs.length) {
    return {
      ok: false,
      error: `${errs.join('\n')}\n${fileLabel}: ${errs.length} refusal(s)`,
      next: 'Fix the file where each line above says, then open it again.',
    };
  }

  if (graph !== undefined && graph !== null) {
    if (typeof graph !== 'string' || !prog.graphs.some(g => g.id === graph)) {
      return {
        ok: false,
        error: `${fileLabel}: no graph called "${String(graph)}". This file has: ${prog.graphs.map(g => `"${g.id}"`).join(', ')}`,
        next: 'Name one of those graphs, or omit graph.',
      };
    }
  }

  const notes = findings(prog);
  const finalTitle = typeof title === 'string' && title.trim() ? title.trim() : prog.title;
  const templateHtml = page(prog, finalTitle);
  const runs = prog.graphs.reduce((s, g) => s + g.presets.length, 0);
  const summaryLines = [
    `ok: ${clip(finalTitle, PRINTED)} — ${Object.keys(prog.nodes).length} node(s), ${prog.graphs.length} graph(s), ${runs} run(s), ${notes.length} finding(s)`,
    ...notes,
  ];
  const keySeed = sourcePath !== undefined ? resolve(sourcePath) : `${prog.id}:${prog.title}`;
  const stateKey = `groundtrack-${createHash('sha256').update(keySeed, 'utf8').digest('hex').slice(0, 16)}`;

  return {
    ok: true,
    kind: 'groundtrack',
    title: finalTitle,
    data: prog,
    summary: summaryLines.join('\n'),
    templateHtml,
    stateKey,
    extra: {
      findings: notes,
      graphs: prog.graphs.map(g => ({
        id: g.id,
        title: g.title,
        presets: g.presets.map(p => p.name),
      })),
      graph: graph ?? null,
    },
  };
}


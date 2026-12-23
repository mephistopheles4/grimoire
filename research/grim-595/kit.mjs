#!/usr/bin/env node
// GRIM-595: do skills built through contract work better than hand-written ones?
//   node kit.mjs author --work <dir> [--authorings 4] [--skill <name>]   writes the skills (paid)
//   node kit.mjs build  --work <dir>                                     makes one plugin per skill file (free)
//   node kit.mjs run    --work <dir> --model haiku [--skill <name>]      runs the cases (paid)
//   node kit.mjs report --work <dir> --model haiku                       prints the comparison (free)
// Each step skips what is already done, so a stopped run goes on where it was.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { skills } from './suite.mjs'

const RUNS = 2
// The result file documents only a case's mean score, not each grader's verdict.
// With this weight for `follows` and 1 for `finishes`, that mean gives both back.
const FOLLOWS = RUNS + 1
// US dollars. A turn or a suite can end a little over its cap, because the cap
// is checked between requests, so MARGIN is set aside on top of it.
const AUTHOR_CAPS = [1.25, 1.75] // per author turn
const SUITE_CAP = { haiku: 0.5, sonnet: 2 } // per six-case suite
const MARGIN = 1.15
const TOTAL = 10 // the owner's cap on all of GRIM-595, failed and repeated runs included
const PAUSE = 5 // past this, start nothing more and tell the lead

const { positionals: [step], values: opt } = parseArgs({
  allowPositionals: true,
  options: {
    work: { type: 'string' },
    model: { type: 'string', default: 'haiku' },
    judge: { type: 'string', default: 'sonnet' },
    authorings: { type: 'string', default: '4' },
    skill: { type: 'string' },
  },
})

function refuse(what, next) {
  console.error(`REFUSED: ${what}\nNEXT: ${next}`)
  process.exit(1)
}
if (!['author', 'build', 'run', 'report'].includes(step)) refuse(`no step called ${step}`, 'use author, build, run or report.')
if (!opt.work) refuse('no --work folder given', 'name a folder outside any repository, so no CLAUDE.md loads from above it.')
if (opt.skill && !skills[opt.skill]) refuse(`no skill called ${opt.skill}`, `use one of ${Object.keys(skills).join(', ')}.`)
if (!SUITE_CAP[opt.model]) refuse(`no cost cap for ${opt.model}`, `use ${Object.keys(SUITE_CAP).join(' or ')}, or add a cap in kit.mjs.`)

const here = dirname(fileURLToPath(import.meta.url))
const work = resolve(opt.work)
const names = opt.skill ? [opt.skill] : Object.keys(skills)
const authored = join(work, 'authored') // authored/<arm>/<skill>/<n>/SKILL.md
const plugins = join(work, 'plugins') // plugins/<arm>/<skill>/<n>/
const results = join(work, 'results', opt.model)

// Every paid call, kept beside the kit so a new work folder does not reset it.
const ledgerFile = process.env.GRIM595_LEDGER ?? join(here, 'spend.json')
const ledger = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, 'utf8')) : []
const sum = (lines) => lines.reduce((total, l) => total + l.usd, 0)
const save = () => writeFileSync(ledgerFile, JSON.stringify(ledger, null, 1) + '\n')

// Books the worst case before the call and the real cost after it. A call that
// reports no cost, or is cut off, stays booked at its worst case.
async function pay(what, cap, call, costOf) {
  const worst = cap * MARGIN
  const settled = sum(ledger.filter((l) => !l.open))
  if (settled >= PAUSE) refuse(`$${settled.toFixed(2)} is spent, past the $${PAUSE} pause line`, 'tell the lead before spending more.')
  if (sum(ledger) + worst > TOTAL) refuse(`${what} could cost $${worst.toFixed(2)}, and $${sum(ledger).toFixed(2)} of $${TOTAL} is spent or booked`, 'stop here and tell the lead; the total is the owner\'s.')
  const line = { what, at: new Date().toISOString(), usd: worst, open: true }
  ledger.push(line)
  save()
  const result = await call()
  const cost = costOf(result)
  delete line.open
  if (Number.isFinite(cost)) line.usd = cost
  else line.note = 'no cost reported; booked at its worst case'
  if (result.code !== 0) line.failed = result.code
  save()
  return result
}

// GRIM595_CLAUDE lets the kit's own test stand in for the paid command.
function claude(args, cwd) {
  const stand = process.env.GRIM595_CLAUDE
  return new Promise((done) => {
    const child = stand
      ? spawn(process.execPath, [stand, ...args], { cwd })
      : spawn('claude', args, { cwd })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    child.on('error', (e) => done({ code: -1, out, err: e.message }))
    child.on('close', (code) => done({ code, out, err }))
    child.stdin.end()
  })
}

const byHand = (name, brief) => [
  `Write me a skill called ${name}: a SKILL.md with frontmatter (name, description) and a body. Write it straight from what I tell you here, as you think a good skill reads. Show me the whole file in chat first.\n\n${brief}`,
  `Read your draft against what I told you, line by line, and fix what is missing, wrong or unclear. Then write the final file to out/${name}/SKILL.md. That folder is loaded by no tool, so this installs nothing.`,
]
const byContract = (name, brief) => [
  `/contract\n\nI want this by chat, not on the page. It is a skill, the level is Standard, and the name is ${name}: all three are confirmed. Everything below is in my own words, so take it as my answers to the parts, the "why" and what good output looks like included. If a part is still empty after that, propose an answer. Show me the whole contract in one message, with your push-back.\n\n${brief}`,
  `I have read the whole contract. I accept your proposals, every one, and where you pushed back, my words above stand. Good output is agreed as I described it. Go: build it. Write the skill to out/${name}/SKILL.md and the contract beside it, in out/${name}/references/. That folder is loaded by no tool, so this installs nothing. Skip the validator and the evals: say "not validated".`,
]

async function author() {
  const contractPlugin = join(work, 'contract-plugin')
  if (!existsSync(contractPlugin)) {
    mkdirSync(join(contractPlugin, '.claude-plugin'), { recursive: true })
    writeFileSync(join(contractPlugin, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'kit-contract', version: '0.0.0' }))
    cpSync(join(here, '..', '..', 'skills', 'contract'), join(contractPlugin, 'skills', 'contract'), { recursive: true })
  }
  const jobs = []
  for (const name of names) for (let n = 1; n <= Number(opt.authorings); n++) for (const arm of ['hand', 'contract']) {
    const target = join(authored, arm, name, String(n))
    if (existsSync(join(target, 'SKILL.md'))) continue
    jobs.push(async () => {
      const cwd = join(work, 'desks', randomUUID())
      mkdirSync(cwd, { recursive: true })
      const session = randomUUID()
      const turns = (arm === 'hand' ? byHand : byContract)(name, skills[name].brief)
      const log = []
      for (const [i, turn] of turns.entries()) {
        const args = ['-p', turn, '--model', 'opus', '--output-format', 'json', '--max-budget-usd', String(AUTHOR_CAPS[i]),
          '--restricted', '--strict-mcp-config', '--setting-sources', 'project',
          '--tools', 'Read,Write,Edit,Glob,Grep,Skill', '--permission-mode', 'acceptEdits',
          i ? '--resume' : '--session-id', session]
        if (arm === 'contract') args.push('--plugin-dir', contractPlugin, '--add-dir', contractPlugin)
        const r = await pay(`author ${arm} ${name} ${n}, turn ${i + 1}`, AUTHOR_CAPS[i], () => claude(args, cwd), (x) => {
          try { return JSON.parse(x.out).total_cost_usd } catch { return NaN }
        })
        log.push({ code: r.code, out: r.out, err: r.err })
        if (r.code !== 0) break
      }
      const made = join(cwd, 'out', name)
      if (!existsSync(join(made, 'SKILL.md'))) {
        writeFileSync(join(cwd, 'log.json'), JSON.stringify(log, null, 1))
        console.log(`FAILED ${arm} ${name} ${n}: no SKILL.md; see ${join(cwd, 'log.json')}`)
        return
      }
      cpSync(made, target, { recursive: true })
      writeFileSync(join(target, 'author-log.json'), JSON.stringify(log, null, 1))
      const cost = log.reduce((sum, l) => sum + (JSON.parse(l.out).total_cost_usd ?? 0), 0)
      console.log(`wrote ${arm} ${name} ${n}, $${cost.toFixed(2)}`)
    })
  }
  for (const job of jobs) await job() // one at a time, so a refusal never leaves another paid call running
}

function writePlugin(dir, name, skillFrom) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, '.claude-plugin'), { recursive: true })
  writeFileSync(join(dir, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'kit', version: '0.0.0' }))
  if (skillFrom) {
    // The contract and its change log are not part of what an agent runs from.
    cpSync(skillFrom, join(dir, 'skills', name), {
      recursive: true,
      filter: (f) => !/(author-log\.json|contract(\.changelog)?\.md)$/i.test(f),
    })
  }
  for (const [id, c] of Object.entries(skills[name].cases)) {
    const at = join(dir, 'evals', id)
    mkdirSync(join(at, 'graders'), { recursive: true })
    writeFileSync(join(at, 'prompt.md'),
      `---\nmax_turns: 8\nallowed_tools: [Read, Glob, Grep, Skill]\n---\n\n${skillFrom ? `/${name}\n\n` : ''}${c.prompt}\n`)
    const rubric = (weight, text) =>
      `---\ntype: llm\nweight: ${weight}\n---\n\n${text}\n\nGrade only this, on what the reply says. If the reply doesn't let you decide, fail it.\n`
    writeFileSync(join(at, 'graders', 'follows.md'), rubric(FOLLOWS, c.follows))
    writeFileSync(join(at, 'graders', 'finishes.md'), rubric(1, c.finishes))
  }
}

const list = (dir) => (existsSync(dir) ? readdirSync(dir) : [])

function build() {
  let made = 0
  for (const name of names) {
    for (const arm of ['hand', 'contract']) for (const n of list(join(authored, arm, name))) {
      writePlugin(join(plugins, arm, name, n), name, join(authored, arm, name, n))
      made++
    }
    writePlugin(join(plugins, 'none', name, '1'), name, null)
    made++
  }
  console.log(`built ${made} plugins in ${plugins}`)
}

async function run() {
  const jobs = []
  for (const arm of ['hand', 'contract', 'none']) for (const name of names) for (const n of list(join(plugins, arm, name))) {
    const out = join(results, arm, name, n)
    if (existsSync(join(out, 'aggregate-result.json'))) continue
    jobs.push(async () => {
      mkdirSync(out, { recursive: true })
      const file = join(out, 'aggregate-result.json')
      const r = await pay(`run ${opt.model} ${arm} ${name} ${n}`, SUITE_CAP[opt.model], () => claude(['plugin', 'eval', join(plugins, arm, name, n), '--model', opt.model, '--judge-model', opt.judge,
        '--runs', String(RUNS), '--ablation', 'none', '--threshold', '0', '--no-publish', '--trust-plugin',
        '--max-cost-usd', String(SUITE_CAP[opt.model]), '--output-dir', out], work), () => {
        try { return JSON.parse(readFileSync(file, 'utf8')).costUsd } catch { return NaN }
      })
      writeFileSync(join(out, 'command-log.json'), JSON.stringify(r, null, 1))
      if (r.code !== 0) {
        if (existsSync(file)) renameSync(file, join(out, 'failed-result.json'))
        console.log(`FAILED ${arm} ${name} ${n}, exit ${r.code}: ${(r.err || r.out).trim().slice(-400)}`)
      } else console.log(`ran ${arm} ${name} ${n}`)
    })
  }
  // Mixed order, so a slow or bad hour does not land on one arm.
  for (let i = jobs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[jobs[i], jobs[j]] = [jobs[j], jobs[i]]
  }
  for (const job of jobs) await job()
}

function read(arm, name, n) {
  const at = join(results, arm, name, n, 'aggregate-result.json')
  if (!existsSync(at)) return null
  const doc = JSON.parse(readFileSync(at, 'utf8'))
  if (doc.partial) return null
  let follows = 0
  let finishes = 0
  for (const c of doc.cases) {
    if ((c.arms?.with ?? []).some((r) => r.error || r.aborted || r.skippedPaidGraders)) return null
    const points = Math.round(c.aggregates.score * RUNS * (FOLLOWS + 1))
    follows += Math.floor(points / FOLLOWS)
    finishes += points % FOLLOWS
  }
  const total = doc.cases.length * RUNS
  return { follows: follows / total, finishes: finishes / total, cost: doc.costUsd / total }
}

// Exact sign-flip test: each pair of skill files is one unit, however many runs it had.
function signFlip(diffs) {
  const seen = Math.abs(diffs.reduce((a, b) => a + b, 0)) - 1e-9
  let as = 0
  for (let mask = 0; mask < 2 ** diffs.length; mask++) {
    const sum = diffs.reduce((a, d, i) => a + (mask & (1 << i) ? -d : d), 0)
    if (Math.abs(sum) >= seen) as++
  }
  return as / 2 ** diffs.length
}

function report() {
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length
  const pct = (x) => `${(100 * x).toFixed(0)}%`
  const pairs = []
  const none = []
  const missing = []
  for (const name of Object.keys(skills)) {
    const base = read('none', name, '1')
    if (base) none.push(base)
    const ns = new Set([...list(join(authored, 'hand', name)), ...list(join(authored, 'contract', name))])
    for (const n of ns) {
      const hand = read('hand', name, n)
      const contract = read('contract', name, n)
      if (!hand || !contract) { missing.push(`${name} ${n}`); continue }
      const size = (arm) => readFileSync(join(authored, arm, name, n, 'SKILL.md'), 'utf8').split(/\s+/).length
      pairs.push({ name, hand: { ...hand, words: size('hand') }, contract: { ...contract, words: size('contract') } })
    }
  }
  if (!pairs.length) refuse('no pair has results from both versions', `run "kit.mjs run --model ${opt.model}" first.`)
  console.log(`Model ${opt.model}: ${pairs.length} pairs of skill files, ${RUNS} runs a case`)
  for (const m of ['follows', 'finishes']) {
    const d = pairs.map((p) => p.contract[m] - p.hand[m])
    console.log(`${m}: hand ${pct(mean(pairs.map((p) => p.hand[m])))}, contract ${pct(mean(pairs.map((p) => p.contract[m])))}, ` +
      `no skill ${none.length ? pct(mean(none.map((p) => p[m]))) : '?'}; difference ${(100 * mean(d)).toFixed(1)} points, p = ${signFlip(d).toFixed(3)}`)
    for (const name of new Set(pairs.map((p) => p.name))) {
      const own = pairs.filter((p) => p.name === name)
      console.log(`  ${name}: ${(100 * mean(own.map((p) => p.contract[m] - p.hand[m]))).toFixed(1)} points over ${own.length} pairs`)
    }
  }
  for (const arm of ['hand', 'contract']) {
    console.log(`${arm}: SKILL.md ${mean(pairs.map((p) => p[arm].words)).toFixed(0)} words, $${mean(pairs.map((p) => p[arm].cost)).toFixed(4)} a run, judge included`)
  }
  if (missing.length) console.log(`left out, one version has no whole result: ${missing.join('; ')}`)
}

await { author, build, run, report }[step]()
console.log(`GRIM-595 has spent $${sum(ledger).toFixed(2)} of $${TOTAL}`)

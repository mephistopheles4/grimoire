#!/usr/bin/env node
// GRIM-595: do skills built through contract work better than hand-written ones?
//   node kit.mjs author --work <dir> [--authorings 4] [--skill <name>]   writes the skills (paid)
//   node kit.mjs build  --work <dir>                                     makes one plugin per skill file (free)
//   node kit.mjs run    --work <dir> --model haiku [--skill <name>]      runs the cases (paid)
//   node kit.mjs report --work <dir> --model haiku                       prints the comparison (free)
// Each step skips what is already done, so a stopped run goes on where it was.
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { skills } from './suite.mjs'

const RUNS = 2
// The result file documents only a case's mean score, not each grader's verdict.
// With this weight for `follows` and 1 for `finishes`, that mean gives both back.
const FOLLOWS = RUNS + 1
const AUTHOR_CAP = '4' // US dollars, per author turn
const SUITE_CAP = { haiku: '1', sonnet: '4' } // US dollars, per six-case suite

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

async function pool(jobs, size) {
  const queue = [...jobs]
  await Promise.all(Array.from({ length: size }, async () => {
    while (queue.length) await queue.shift()()
  }))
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
        const args = ['-p', turn, '--model', 'opus', '--output-format', 'json', '--max-budget-usd', AUTHOR_CAP,
          '--restricted', '--strict-mcp-config', '--setting-sources', 'project',
          '--tools', 'Read,Write,Edit,Glob,Grep,Skill', '--permission-mode', 'acceptEdits',
          i ? '--resume' : '--session-id', session]
        if (arm === 'contract') args.push('--plugin-dir', contractPlugin, '--add-dir', contractPlugin)
        const r = await claude(args, cwd)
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
  await pool(jobs, 4)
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
      const r = await claude(['plugin', 'eval', join(plugins, arm, name, n), '--model', opt.model, '--judge-model', opt.judge,
        '--runs', String(RUNS), '--ablation', 'none', '--threshold', '0', '--no-publish', '--trust-plugin',
        '--max-cost-usd', SUITE_CAP[opt.model], '--output-dir', out], work)
      if (r.code !== 0) {
        rmSync(join(out, 'aggregate-result.json'), { force: true })
        console.log(`FAILED ${arm} ${name} ${n}, exit ${r.code}: ${(r.err || r.out).trim().slice(-400)}`)
      } else console.log(`ran ${arm} ${name} ${n}`)
    })
  }
  // Mixed order, so a slow or bad hour does not land on one arm.
  for (let i = jobs.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[jobs[i], jobs[j]] = [jobs[j], jobs[i]]
  }
  await pool(jobs, 3)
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

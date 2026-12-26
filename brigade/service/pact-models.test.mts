import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clampEffort, resolvePactStart } from './pact-models.ts'
import { REFUSALS } from './words.ts'
import type { PactResolution } from './pact-models.ts'

/** An answer, with the fields of each of its kinds. */
type Answer = { kind: PactResolution['kind']; model?: string; effort?: string; alternateModel?: string; why?: string; more?: string }

function withHome(fn: (home: string) => void) {
  const home = mkdtempSync(join(tmpdir(), 'pact-models-'))
  try {
    fn(home)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

function writeFile(root: string, rel: string, content: string) {
  const full = join(root, rel)
  mkdirSync(join(full, '..'), { recursive: true })
  writeFileSync(full, content, 'utf8')
}

const KNOWN = [
  { id: 'claude', models: { planning: 'opus', executor: 'sonnet', light: 'haiku' }, efforts: ['low', 'medium', 'high', 'xhigh', 'max'] },
  { id: 'antigravity', models: { planning: 'gemini-4-neon-<effort>', executor: 'gemini-4-neon-<effort>', light: 'gemini-4-hydrogen-low' }, efforts: ['low', 'medium', 'high', 'xhigh'] },
  { id: 'codex', models: { planning: 'gpt-6.2-sol', executor: 'gpt-6.2-sol', light: 'gpt-6.2-mini' }, efforts: ['low', 'medium', 'high'] },
]

const RULES_TIERS = `# Pact
<!-- pact:begin tiers -->
| Tier | Fits | Plan | Build |
| --- | --- | --- | --- |
| **Quick** | Small | none | executor model, low |
| **Standard** | Medium | planning model, medium | executor model, low |
| **Thorough** | Big | planning model, max | executor model, high |
<!-- pact:end tiers -->
`

// Holds brigade-service C83.
test('C1: absent when neither known.json nor config.json exists', () => {
  withHome((home: string) => {
    const r = resolvePactStart({ harness: 'antigravity', home })
    assert.deepEqual(r, { kind: 'absent' })
  })
})

// Holds brigade-service C88.
test('C7: fails closed when config.json exists without known.json', () => {
  withHome((home: string) => {
    writeFile(home, '.pact/config.json', JSON.stringify({ version: 1 }))
    const r = resolvePactStart({ harness: 'antigravity', home })
    assert.deepEqual(r, { kind: 'unreadable' })
  })
})

// Holds brigade-service C83.
test('C2: resolves Antigravity trailing <effort> template to baseModel + alternateModel and maps claude-code -> claude', () => {
  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/builder/pact/rules.source.md', RULES_TIERS)

    const agyPlan = resolvePactStart({ harness: 'antigravity', stage: 'plan', tier: ' Standard ', home })
    assert.deepEqual(agyPlan, {
      kind: 'resolved',
      model: 'gemini-4-neon',
      effort: 'medium',
      alternateModel: 'gemini-4-neon-medium',
      normalizedTier: 'standard',
      stage: 'plan',
    })

    const agyBuild = resolvePactStart({ harness: 'antigravity', stage: 'build', tier: 'standard', home })
    assert.deepEqual(agyBuild, {
      kind: 'resolved',
      model: 'gemini-4-neon',
      effort: 'low',
      alternateModel: 'gemini-4-neon-low',
      normalizedTier: 'standard',
      stage: 'build',
    })

    // Explicit alternateModel spelling is accepted and tried first
    const agyAlt = resolvePactStart({ harness: 'antigravity', stage: 'plan', tier: 'standard', model: 'gemini-4-neon-medium', home })
    assert.deepEqual(agyAlt, {
      kind: 'resolved',
      model: 'gemini-4-neon-medium',
      effort: 'medium',
      alternateModel: 'gemini-4-neon',
      normalizedTier: 'standard',
      stage: 'plan',
    })

    // claude-code maps to claude, plain template has no alternateModel
    const ccPlan = resolvePactStart({ harness: 'claude-code', stage: 'plan', tier: 'standard', home })
    assert.deepEqual(ccPlan, {
      kind: 'resolved',
      model: 'opus',
      effort: 'medium',
      normalizedTier: 'standard',
      stage: 'plan',
    })
  })
})

// Holds brigade-service C83.
test('C2: config.json harnesses.own overlay and blocks/<file> tiers replacement (with UTF-8 BOM)', () => {
  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(
      home,
      '.pact/config.json',
      '\uFEFF' + JSON.stringify({
        harnesses: { own: [{ id: 'codex', models: { planning: 'custom-plan', executor: 'custom-exec' } }] },
        edits: [{ mark: 'tiers', op: 'replace', file: 'tiers.md' }],
      }),
    )
    writeFile(
      home,
      '.pact/blocks/tiers.md',
      `| Tier | Fits | Plan | Build |
| --- | --- | --- | --- |
| **Quick** | Small | planning model, low | executor model, low |
`,
    )
    const r = resolvePactStart({ harness: 'codex', stage: 'plan', tier: 'Quick', home })
    assert.deepEqual(r, {
      kind: 'resolved',
      model: 'custom-plan',
      effort: 'low',
      normalizedTier: 'quick',
      stage: 'plan',
    })
  })
})

// Holds brigade-service C83.
test('C3: refuses mismatched model or effort naming expected values', () => {
  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/builder/pact/rules.source.md', RULES_TIERS)

    const badModel = resolvePactStart({ harness: 'antigravity', stage: 'plan', tier: 'standard', model: 'claude-opus-5-5', home })
    assert.equal(badModel.kind, 'refused')
    assert.equal(badModel.why, REFUSALS.pactModelMismatch)
    assert.match(badModel.more ?? '', /gemini-4-neon \(or gemini-4-neon-medium\)/)

    const badEffort = resolvePactStart({ harness: 'antigravity', stage: 'build', tier: 'standard', effort: 'high', home })
    assert.equal(badEffort.kind, 'refused')
    assert.equal(badEffort.why, REFUSALS.pactEffortMismatch)
    assert.match(badEffort.more ?? '', /Expected low/)
  })
})

// Holds brigade-service C83.
test('C4: refuses missing stage/tier, unknown tier, and stage=none', () => {
  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/builder/pact/rules.source.md', RULES_TIERS)

    const noStage = resolvePactStart({ harness: 'antigravity', model: 'gemini-4-neon', effort: 'low', home })
    assert.equal(noStage.kind, 'refused')
    assert.equal(noStage.why, REFUSALS.pactStageRequired)
    assert.match(noStage.more ?? '', /quick, standard, thorough/)

    const halfStage = resolvePactStart({ harness: 'antigravity', stage: 'plan', home })
    assert.equal(halfStage.kind, 'refused')
    assert.equal(halfStage.why, REFUSALS.pactStageRequired)

    const unknownTier = resolvePactStart({ harness: 'antigravity', stage: 'plan', tier: 'mega', home })
    assert.equal(unknownTier.kind, 'refused')
    assert.equal(unknownTier.why, REFUSALS.pactTierUnknown)
    assert.match(unknownTier.more ?? '', /quick, standard, thorough/)

    const noneStage = resolvePactStart({ harness: 'antigravity', stage: 'plan', tier: 'quick', home })
    assert.equal(noneStage.kind, 'refused')
    assert.equal(noneStage.why, REFUSALS.pactStageNone)
  })
})

// Holds brigade-service C83.
test('C5: enforces allowed models list when no tier table exists', () => {
  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))

    const noModel = resolvePactStart({ harness: 'antigravity', effort: 'medium', home })
    assert.equal(noModel.kind, 'refused')
    assert.equal(noModel.why, REFUSALS.pactModelMissing)

    const noEffort = resolvePactStart({ harness: 'antigravity', model: 'gemini-4-neon', home })
    assert.equal(noEffort.kind, 'refused')
    assert.equal(noEffort.why, REFUSALS.pactEffortMissing)

    const okBase = resolvePactStart({ harness: 'antigravity', model: 'gemini-4-neon', effort: 'medium', home })
    assert.deepEqual(okBase, { kind: 'allowed', model: 'gemini-4-neon', effort: 'medium' })

    const okExpanded = resolvePactStart({ harness: 'antigravity', model: 'gemini-4-neon-medium', effort: 'medium', home })
    assert.deepEqual(okExpanded, { kind: 'allowed', model: 'gemini-4-neon-medium', effort: 'medium' })

    const bad = resolvePactStart({ harness: 'antigravity', model: 'claude-opus-5-5', effort: 'medium', home })
    assert.equal(bad.kind, 'refused')
    assert.equal(bad.why, REFUSALS.pactModelNotAllowed)
    assert.match(bad.more ?? '', /gemini-4-neon/)
    assert.match(bad.more ?? '', /gemini-4-hydrogen-low/)
  })
})

// Holds brigade-service C83.
test('C6: unconfigured custom harness returns unconfigured', () => {
  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    const r = resolvePactStart({ harness: 'my-custom-agent', home })
    assert.deepEqual(r, { kind: 'unconfigured' })
  })
})

// Holds brigade-service C88.
test('C7: fails closed on malformed JSON, path traversal block file, oversized file, invalid model', () => {
  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', '{not json')
    assert.deepEqual(resolvePactStart({ harness: 'antigravity', home }), { kind: 'unreadable' })
  })

  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/config.json', JSON.stringify({ edits: [{ mark: 'tiers', op: 'replace', file: '../secret.md' }] }))
    writeFile(home, '.pact/secret.md', RULES_TIERS)
    assert.deepEqual(resolvePactStart({ harness: 'antigravity', home }), { kind: 'unreadable' })
  })

  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/config.json', JSON.stringify({ edits: [{ mark: 'tiers', op: 'replace', file: 'missing.md' }] }))
    assert.deepEqual(resolvePactStart({ harness: 'antigravity', home }), { kind: 'unreadable' })
  })

  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN) + ' '.repeat(256 * 1024))
    assert.deepEqual(resolvePactStart({ harness: 'antigravity', home }), { kind: 'unreadable' })
  })

  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify([{ id: 'codex', models: { planning: '1bad', executor: 'ok' } }]))
    assert.deepEqual(resolvePactStart({ harness: 'codex', home }), { kind: 'unreadable' })
  })
})

// Holds brigade-service C83.
test('C8: clampEffort clamps max to xhigh on Antigravity', () => {
  assert.equal(clampEffort('max', ['low', 'medium', 'high', 'xhigh']), 'xhigh')
  assert.equal(clampEffort('low', ['medium', 'high']), 'medium')
  withHome((home: string) => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/builder/pact/rules.source.md', RULES_TIERS)
    const r = resolvePactStart({ harness: 'antigravity', stage: 'plan', tier: 'thorough', home })
    assert.equal(r.kind, 'resolved')
    assert.equal(r.effort, 'xhigh')
    assert.equal(r.alternateModel, 'gemini-4-neon-xhigh')
  })
})

const tiersOf = (plan: string, build: string) => `| Tier | Fits | Plan | Build |
| --- | --- | --- | --- |
| **Standard** | Medium | ${plan} | ${build} |
`
const TIERS_EDIT = { mark: 'tiers', op: 'replace', file: 'tiers.md' }
const DEFAULT_CONFIG = '.pact/builder/builder/default-config'

// The source rules say medium, the pact's default configuration low, and the person's own block high.
function threeTables(home: string, config: unknown, defaultEdits = [TIERS_EDIT]) {
  writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
  writeFile(home, '.pact/builder/pact/rules.source.md', `<!-- pact:begin tiers -->\n${tiersOf('planning model, medium', 'executor model, medium')}<!-- pact:end tiers -->\n`)
  writeFile(home, `${DEFAULT_CONFIG}/config.json`, JSON.stringify({ schema: 1, edits: defaultEdits }))
  writeFile(home, `${DEFAULT_CONFIG}/blocks/tiers.md`, tiersOf('planning model, low', 'executor model, low'))
  writeFile(home, '.pact/blocks/tiers.md', tiersOf('planning model, high', 'executor model, high'))
  if (config !== undefined) writeFile(home, '.pact/config.json', JSON.stringify(config))
}

const standardBuild = (home: string) => resolvePactStart({ harness: 'claude-code', stage: 'build', tier: 'standard', home }) as Answer

// Holds brigade-service C83.
test('GRIM-472: the tier table is the one the pact renders, for each base and tiers edit', () => {
  const cases = [
    ['base default, no tiers edit', { base: 'default' }, undefined, 'low'],
    ['base default, another part edited', { base: 'default', edits: [{ mark: 'moves', op: 'remove' }] }, undefined, 'low'],
    ['base default, own tiers edit', { base: 'default', edits: [TIERS_EDIT] }, undefined, 'high'],
    ['base default that edits no tiers', { base: 'default' }, [], 'medium'],
    ['no config file', undefined, undefined, 'low'],
    ['a config file with no base', {}, undefined, 'medium'],
  ] satisfies [string, { base?: string; edits?: { mark: string; op: string; file?: string }[] } | undefined, undefined | never[], string][]
  for (const [name, config, defaultEdits, effort] of cases) {
    withHome((home: string) => {
      threeTables(home, config, defaultEdits)
      const r = standardBuild(home)
      assert.deepEqual([r.kind, r.effort], ['resolved', effort], name)
    })
  }
})

// Holds brigade-service C83.
test('GRIM-472: rows a tiers edit adds join the source table, and a removed part leaves no table', () => {
  withHome((home: string) => {
    threeTables(home, { base: 'default', edits: [{ mark: 'tiers', op: 'add-after', file: 'more.md' }] })
    writeFile(home, '.pact/blocks/more.md', '| **Huge** | Big | planning model, max | executor model, xhigh |\n')
    const r = resolvePactStart({ harness: 'claude-code', stage: 'build', tier: 'huge', home }) as Answer
    assert.deepEqual([r.kind, r.effort], ['resolved', 'xhigh'])
    assert.equal(standardBuild(home).effort, 'medium')
  })
  withHome((home: string) => {
    threeTables(home, { base: 'default', edits: [{ mark: 'tiers', op: 'remove' }] })
    const r = resolvePactStart({ harness: 'claude-code', model: 'opus', effort: 'max', home })
    assert.deepEqual(r, { kind: 'allowed', model: 'opus', effort: 'max' })
  })
})

// Holds brigade-service C88.
test('GRIM-472: fails closed on a base, a tiers edit or a default configuration it cannot follow', () => {
  const none = () => {}
  const write = (rel: string, text: string) => (home: string) => writeFile(home, rel, text)
  const gone = (rel: string) => (home: string) => rmSync(join(home, rel), { recursive: true })
  const edited = (edit: { op?: string; file?: string; mark?: string }) => ({ base: 'default', edits: [{ ...TIERS_EDIT, ...edit }] })
  const cases: [string, unknown, (home: string) => void][] = [
    ['unknown base', { base: 'other' }, none],
    ['unknown base beside an own tiers edit', { base: 'other', edits: [TIERS_EDIT] }, none],
    ['unknown operation', edited({ op: 'append' }), none],
    ['own block missing', edited({}), gone('.pact/blocks')],
    ['rows added to source rules that are missing', edited({ op: 'add-after' }), gone('.pact/builder/pact')],
    ['default configuration missing under its base', { base: 'default' }, gone(DEFAULT_CONFIG)],
  ]
  for (const [name, config] of [['base default', { base: 'default' }], ['no config file', undefined]] satisfies [string, { base: string; } | undefined][]) {
    cases.push(
      [`${name}: default is not JSON`, config!, write(`${DEFAULT_CONFIG}/config.json`, '{broken')],
      [`${name}: default is not an object`, config!, write(`${DEFAULT_CONFIG}/config.json`, '[]')],
      [`${name}: default is oversized`, config!, write(`${DEFAULT_CONFIG}/config.json`, '{}' + ' '.repeat(256 * 1024))],
      [`${name}: default's block missing`, config!, gone(`${DEFAULT_CONFIG}/blocks`)],
    )
  }
  for (const [name, config, spoil] of cases) {
    withHome((home: string) => {
      threeTables(home, config)
      spoil(home)
      assert.deepEqual(standardBuild(home), { kind: 'unreadable' }, name)
    })
  }
})

const appTable = (build: string) => `<!-- pact:begin tiers -->
| Tier | Fits | Plan | Build |
| --- | --- | --- | --- |
| **Quick** | Small | planning model, low (codex: high) | ${build} |
| **Standard** | Medium | planning model, medium | executor model, medium (claude: low, antigravity: high) |
| **Thorough** | Big | planning model, high | executor model, medium (antigravity: max) |
<!-- pact:end tiers -->
`

function appHome(home: string, build: string) {
  writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
  writeFile(home, '.pact/builder/pact/rules.source.md', appTable(build))
}

// Holds brigade-service C83.
test('GRIM-590: an app takes the effort a cell names for it, else the shared one, within its efforts list', () => {
  withHome((home: string) => {
    appHome(home, 'executor model, medium (claude: low, antigravity: high)')
    // [tier, stage, claude-code, codex, antigravity]
    const want: [string, 'plan' | 'build', ...string[]][] = [
      ['quick', 'plan', 'low', 'high', 'low'],
      ['quick', 'build', 'low', 'medium', 'high'],
      ['standard', 'plan', 'medium', 'medium', 'medium'],
      ['standard', 'build', 'low', 'medium', 'high'],
      ['thorough', 'plan', 'high', 'high', 'high'],
      ['thorough', 'build', 'medium', 'medium', 'xhigh'],
    ]
    const models: Record<string, Record<'plan' | 'build', string>> = {
      'claude-code': { plan: 'opus', build: 'sonnet' },
      codex: { plan: 'gpt-6.2-sol', build: 'gpt-6.2-sol' },
      antigravity: { plan: 'gemini-4-neon', build: 'gemini-4-neon' },
    }
    for (const [tier, stage, ...efforts] of want) {
      for (const [i, harness] of Object.keys(models).entries()) {
        const r = resolvePactStart({ harness, stage, tier, home }) as Answer
        const alternate = harness === 'antigravity' ? `${models[harness][stage]}-${efforts[i]}` : undefined
        assert.deepEqual([r.model, r.alternateModel, r.effort], [models[harness][stage], alternate, efforts[i]], `${harness} ${tier} ${stage}`)
      }
    }
  })
})

// Holds brigade-service C88.
test('GRIM-590: a cell with an unknown effort, an app named twice or an unclosed bracket is unreadable', () => {
  const cells = [
    'executor model, medium (claude: huge)',
    'executor model, medium (Claude: low, claude: high)',
    'executor model, medium (claude: low',
  ]
  for (const cell of cells) {
    withHome((home: string) => {
      appHome(home, cell)
      assert.deepEqual(resolvePactStart({ harness: 'antigravity', stage: 'plan', tier: 'standard', home }), { kind: 'unreadable' }, cell)
    })
  }
})

const LIGHT_HARNESSES = ['claude-code', 'codex', 'antigravity']
// The light model's effort is in its name on Antigravity, as the pact ships it.
const LIGHT_KNOWN = KNOWN.map(e => (e.id === 'antigravity' ? { ...e, models: { ...e.models, light: 'gemini-helium-<effort>' } } : e))
const LIGHT_MODELS: Record<string, string> = { 'claude-code': 'haiku', codex: 'gpt-6.2-mini', antigravity: 'gemini-helium' }

/** A home whose tier table has these Light cells for Quick, Standard and Thorough, or no Light column. */
function lightHome(home: string, cells?: (string|undefined)[]|undefined, known: { id: string; models: { planning: string; executor: string; light?: string } }[] = LIGHT_KNOWN) {
  const more = (cell: string|undefined) => (cells === undefined || cell === undefined ? '' : ` ${cell} |`)
  const lines = [
    `| Tier | Fits | Plan | Build |${more('Light')}`,
    `| --- | --- | --- | --- |${more('---')}`,
    `| **Quick** | Small | none | executor model, low |${more(cells?.[0])}`,
    `| **Standard** | Medium | planning model, medium (codex: high) | executor model, medium (claude: low) |${more(cells?.[1])}`,
    `| **Thorough** | Big | planning model, high | executor model, medium (antigravity: max) |${more(cells?.[2])}`,
  ]
  writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(known))
  writeFile(home, '.pact/builder/pact/rules.source.md', `<!-- pact:begin tiers -->\n${lines.join('\n')}\n<!-- pact:end tiers -->\n`)
}

const TIERS = ['quick', 'standard', 'thorough']
const PLAIN_LIGHT = ['light model, low', 'light model, low', 'light model, low']
const lightStart = (home: string, harness: string, tier: string) => resolvePactStart({ harness, stage: 'light', tier, home }) as Answer

// Holds brigade-service C83.
test('GRIM-594: a light start takes the Light cell, an app its own effort, within its efforts list', () => {
  withHome((home: string) => {
    lightHome(home, ['light model, medium', 'light model, low (claude: high, antigravity: max)', 'executor model, high'])
    const efforts = { quick: ['medium', 'medium', 'medium'], standard: ['high', 'low', 'xhigh'] }
    for (const [tier, want] of Object.entries(efforts)) {
      for (const [i, harness] of LIGHT_HARNESSES.entries()) {
        const model = LIGHT_MODELS[harness]
        const alternate = harness === 'antigravity' ? { alternateModel: `${model}-${want[i]}` } : {}
        assert.deepEqual(lightStart(home, harness, tier), { kind: 'resolved', model, effort: want[i], ...alternate, normalizedTier: tier, stage: 'light' }, `${harness} ${tier}`)
      }
    }
    const other = lightStart(home, 'claude-code', 'thorough')
    assert.deepEqual([other.model, other.effort], ['sonnet', 'high'], 'a Light cell may name another model')
  })
})

// Holds brigade-service C83.
test('GRIM-594: with no Light column a light start is the light model at low, or the executor where the app names no light model', () => {
  withHome((home: string) => {
    lightHome(home)
    for (const harness of LIGHT_HARNESSES) {
      for (const tier of TIERS) {
        const r = lightStart(home, harness, tier)
        assert.deepEqual([r.kind, r.model, r.effort], ['resolved', LIGHT_MODELS[harness], 'low'], `${harness} ${tier}`)
      }
    }
  })
  withHome((home: string) => {
    lightHome(home, undefined, [{ id: 'codex', models: { planning: 'gpt-6.2-sol', executor: 'gpt-6.2-astra' } }])
    const r = lightStart(home, 'codex', 'quick')
    assert.deepEqual([r.model, r.effort], ['gpt-6.2-astra', 'low'])
  })
})

// Holds brigade-service C83.
test('GRIM-594: plan and build starts are the same with no Light column, a plain one and a malformed one', () => {
  const answers = (cells?: (string|undefined)[]|undefined) => {
    let all: Answer[] | undefined
    withHome((home: string) => {
      lightHome(home, cells)
      all = LIGHT_HARNESSES.flatMap(harness => TIERS.flatMap(tier => (['plan', 'build'] as const).map(stage => resolvePactStart({ harness, stage, tier, home }))))
    })
    return all
  }
  const today = answers()
  assert.equal(today!.filter(r => r.kind === 'resolved').length, 15)
  assert.equal(today!.filter(r => r.why === REFUSALS.pactStageNone).length, 3)
  for (const cells of [PLAIN_LIGHT, ['light model, ultra', 'none', undefined]]) assert.deepEqual(answers(cells), today, JSON.stringify(cells))
})

// Holds brigade-service C88.
test('GRIM-594: a malformed Light cell refuses a light start at its tier, and no other', () => {
  const bad = ['light model, ultra', 'none', 'light model', '', 'light model, low (codex: low, codex: high)', 'light model, low (claude: low', undefined]
  for (const cell of bad) {
    withHome((home: string) => {
      lightHome(home, ['light model, medium', cell, 'light model, low'])
      for (const harness of LIGHT_HARNESSES) {
        const r = lightStart(home, harness, 'standard')
        assert.deepEqual([r.kind, r.why], ['refused', REFUSALS.pactUnreadable], `${harness} ${cell}`)
        assert.match(r.more!, /Light cell of tier standard/)
        assert.equal(lightStart(home, harness, 'quick').effort, 'medium', `${harness} beside ${cell}`)
      }
    })
  }
})

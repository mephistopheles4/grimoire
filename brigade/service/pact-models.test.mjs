import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { clampEffort, resolvePactStart } from './pact-models.ts'
import { REFUSALS } from './words.ts'

function withHome(fn) {
  const home = mkdtempSync(join(tmpdir(), 'pact-models-'))
  try {
    fn(home)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
}

function writeFile(root, rel, content) {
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

test('C1: absent when neither known.json nor config.json exists', () => {
  withHome(home => {
    const r = resolvePactStart({ harness: 'antigravity', home })
    assert.deepEqual(r, { kind: 'absent' })
  })
})

test('C7: fails closed when config.json exists without known.json', () => {
  withHome(home => {
    writeFile(home, '.pact/config.json', JSON.stringify({ version: 1 }))
    const r = resolvePactStart({ harness: 'antigravity', home })
    assert.deepEqual(r, { kind: 'unreadable' })
  })
})

test('C2: resolves Antigravity trailing <effort> template to baseModel + alternateModel and maps claude-code -> claude', () => {
  withHome(home => {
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

test('C2: config.json harnesses.own overlay and blocks/<file> tiers replacement (with UTF-8 BOM)', () => {
  withHome(home => {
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

test('C3: refuses mismatched model or effort naming expected values', () => {
  withHome(home => {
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

test('C4: refuses missing stage/tier, unknown tier, and stage=none', () => {
  withHome(home => {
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

test('C5: enforces allowed models list when no tier table exists', () => {
  withHome(home => {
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

test('C6: unconfigured custom harness returns unconfigured', () => {
  withHome(home => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    const r = resolvePactStart({ harness: 'my-custom-agent', home })
    assert.deepEqual(r, { kind: 'unconfigured' })
  })
})

test('C7: fails closed on malformed JSON, path traversal block file, oversized file, invalid model', () => {
  withHome(home => {
    writeFile(home, '.pact/builder/harnesses/known.json', '{not json')
    assert.deepEqual(resolvePactStart({ harness: 'antigravity', home }), { kind: 'unreadable' })
  })

  withHome(home => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/config.json', JSON.stringify({ edits: [{ mark: 'tiers', op: 'replace', file: '../secret.md' }] }))
    assert.deepEqual(resolvePactStart({ harness: 'antigravity', home }), { kind: 'unreadable' })
  })

  withHome(home => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/config.json', JSON.stringify({ edits: [{ mark: 'tiers', op: 'replace', file: 'missing.md' }] }))
    assert.deepEqual(resolvePactStart({ harness: 'antigravity', home }), { kind: 'unreadable' })
  })

  withHome(home => {
    writeFile(home, '.pact/builder/harnesses/known.json', ' '.repeat(256 * 1024 + 1))
    assert.deepEqual(resolvePactStart({ harness: 'antigravity', home }), { kind: 'unreadable' })
  })

  withHome(home => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify([{ id: 'codex', models: { planning: '1bad', executor: 'ok' } }]))
    assert.deepEqual(resolvePactStart({ harness: 'codex', home }), { kind: 'unreadable' })
  })
})

test('C8: clampEffort clamps max to xhigh on Antigravity', () => {
  assert.equal(clampEffort('max', ['low', 'medium', 'high', 'xhigh']), 'xhigh')
  assert.equal(clampEffort('low', ['medium', 'high']), 'medium')
  withHome(home => {
    writeFile(home, '.pact/builder/harnesses/known.json', JSON.stringify(KNOWN))
    writeFile(home, '.pact/builder/pact/rules.source.md', RULES_TIERS)
    const r = resolvePactStart({ harness: 'antigravity', stage: 'plan', tier: 'thorough', home })
    assert.equal(r.kind, 'resolved')
    assert.equal(r.effort, 'xhigh')
    assert.equal(r.alternateModel, 'gemini-4-neon-xhigh')
  })
})

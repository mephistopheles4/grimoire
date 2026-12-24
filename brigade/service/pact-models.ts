// Read-only reader for ~/.pact model and tier-table configuration (GRIM-448).
// Never reads any harness's own config directory.

import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { EFFORTS, MODEL, type Stage } from '../start.ts'
import { REFUSALS } from './words.ts'

const MAX_BYTES = 256 * 1024
const TEMPLATE = /^\S{1,128}$/
const TRAILING_EFFORT = /[-_]<effort>$/
const BLOCK_FILE = /^[A-Za-z0-9._-]+$/
const TIER_CELL = /^([^,]+?),\s*(low|medium|high|xhigh|max)(?:\s*\(([^()]*)\))?$/i
// One app's own effort inside a cell's brackets, named by the pact's harness id (GRIM-590).
const APP_EFFORT = /^\s*([a-z][a-z0-9-]{0,31})\s*:\s*(low|medium|high|xhigh|max)\s*$/i
const TIERS_BEGIN = '<!-- pact:begin tiers -->'
const TIERS_END = '<!-- pact:end tiers -->'

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

type ReadResult = { text: string } | { missing: true } | { unreadable: true }

function readCapped(filePath: string): ReadResult {
  let st
  try {
    st = statSync(filePath, { throwIfNoEntry: false })
  } catch {
    return { unreadable: true }
  }
  if (st === undefined) return { missing: true }
  if (!st.isFile() || st.size > MAX_BYTES) return { unreadable: true }
  try {
    const text = readFileSync(filePath, 'utf8')
    if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) return { unreadable: true }
    return { text }
  } catch {
    return { unreadable: true }
  }
}

function validTemplate(tmpl: string, efforts: readonly string[]): boolean {
  if (!TEMPLATE.test(tmpl)) return false
  const matches = tmpl.match(/<effort>/g)
  if (matches !== null && matches.length > 1) return false
  if (!tmpl.includes('<effort>')) return MODEL.test(tmpl)
  if (TRAILING_EFFORT.test(tmpl)) {
    const base = tmpl.replace(TRAILING_EFFORT, '')
    if (!MODEL.test(base)) return false
  }
  return efforts.every(e => MODEL.test(tmpl.replace('<effort>', e)))
}

type StageCell =
  | { none: true }
  | { role: 'planning' | 'executor' | 'light'; effort: string; apps: ReadonlyMap<string, string> }
  | { literal: string; effort: string; apps: ReadonlyMap<string, string> }

/** A Light cell that cannot be read is undefined, and refuses the starts that ask for it and no other (GRIM-594). */
type TierRow = { plan: StageCell; build: StageCell; light: StageCell | undefined }
/** What every tier's light effort is in a table with no Light column. The pact writes the column only when one differs or a stage uses it. */
const PLAIN_LIGHT: StageCell = { role: 'light', effort: 'low', apps: new Map() }

function splitCells(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1)
  return trimmed.split('|').map(c => c.trim())
}

function isSeparatorRow(cells: readonly string[]): boolean {
  return cells.length > 0 && cells.every(c => /^:?-{3,}:?$/.test(c))
}

function parseAppEfforts(list: string | undefined): Map<string, string> | undefined {
  const apps = new Map<string, string>()
  if (list === undefined) return apps
  for (const entry of list.split(',')) {
    const m = APP_EFFORT.exec(entry)
    if (m === null) return undefined
    const app = m[1]!.toLowerCase()
    if (apps.has(app)) return undefined
    apps.set(app, m[2]!.toLowerCase())
  }
  return apps
}

function parseStageCell(raw: string): StageCell | undefined {
  const cell = raw.trim()
  if (/^none$/i.test(cell)) return { none: true }
  const m = TIER_CELL.exec(cell)
  if (m === null) return undefined
  const rawModel = m[1]!.trim()
  const effort = m[2]!.toLowerCase()
  const apps = parseAppEfforts(m[3])
  if (apps === undefined) return undefined
  const lower = rawModel.toLowerCase()
  if (lower === 'planning model') return { role: 'planning', effort, apps }
  if (lower === 'executor model') return { role: 'executor', effort, apps }
  if (lower === 'light model') return { role: 'light', effort, apps }
  if (!MODEL.test(rawModel)) return undefined
  return { literal: rawModel, effort, apps }
}

function parseTierTable(markdown: string): Map<string, TierRow> | undefined {
  const lines = markdown.split(/\r?\n/)
  let headerIdx = -1
  let planCol = -1
  let buildCol = -1
  let lightCol = -1
  for (let i = 0; i + 1 < lines.length; i++) {
    const line = lines[i]!
    if (!line.includes('|')) continue
    const cells = splitCells(line)
    if (cells.length < 3 || cells[0] !== 'Tier') continue
    const pCol = cells.indexOf('Plan')
    const bCol = cells.indexOf('Build')
    if (pCol === -1 || bCol === -1) continue
    const sepLine = lines[i + 1]!
    if (!sepLine.includes('|')) continue
    if (!isSeparatorRow(splitCells(sepLine))) continue
    headerIdx = i
    planCol = pCol
    buildCol = bCol
    lightCol = cells.indexOf('Light')
    break
  }
  if (headerIdx === -1) return undefined
  const rows = new Map<string, TierRow>()
  for (let i = headerIdx + 2; i < lines.length; i++) {
    const line = lines[i]!
    if (!line.includes('|')) break
    const cells = splitCells(line)
    if (cells.length <= Math.max(planCol, buildCol)) return undefined
    const tierKey = cells[0]!.replace(/^\*\*(.*)\*\*$/, '$1').trim().toLowerCase()
    if (tierKey === '') return undefined
    const plan = parseStageCell(cells[planCol]!)
    const build = parseStageCell(cells[buildCol]!)
    if (plan === undefined || build === undefined) return undefined
    const light = lightCol === -1 ? PLAIN_LIGHT : parseStageCell(cells[lightCol] ?? '')
    // The pact takes no `none` for a light effort.
    rows.set(tierKey, { plan, build, light: light !== undefined && 'none' in light ? undefined : light })
  }
  return rows.size > 0 ? rows : undefined
}

export function clampEffort(rawEffort: string, allowedEfforts: readonly string[]): string {
  if (allowedEfforts.includes(rawEffort)) return rawEffort
  const target = EFFORTS.indexOf(rawEffort)
  let best: string | undefined
  let bestIdx = -1
  for (const e of allowedEfforts) {
    const idx = EFFORTS.indexOf(e)
    if (idx !== -1 && idx <= target && idx > bestIdx) {
      best = e
      bestIdx = idx
    }
  }
  return best ?? allowedEfforts[0]!
}

function expandAllowed(templates: readonly string[], efforts: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const add = (m: string) => {
    if (!seen.has(m)) {
      seen.add(m)
      out.push(m)
    }
  }
  for (const tmpl of templates) {
    if (!tmpl.includes('<effort>')) {
      add(tmpl)
    } else {
      if (TRAILING_EFFORT.test(tmpl)) add(tmpl.replace(TRAILING_EFFORT, ''))
      for (const e of efforts) add(tmpl.replace('<effort>', e))
    }
  }
  return out
}

type TiersEdit = { op: unknown; file: unknown; blocks: string }

function tiersEditIn(config: Record<string, unknown>, blocks: string): TiersEdit | undefined {
  if (!Array.isArray(config.edits)) return undefined
  const edit = config.edits.find(e => isRecord(e) && e.mark === 'tiers') as Record<string, unknown> | undefined
  return edit === undefined ? undefined : { op: edit.op, file: edit.file, blocks }
}

// The tiers part as the pact's renderer writes it, or undefined when there is none (GRIM-472).
// The person's own edit wins. Without one, the pact's default configuration edits the part
// when config.json names it as its base, or when there is no config.json.
function renderedTiers(pactDir: string, config: Record<string, unknown> | undefined): string | undefined | 'unreadable' {
  if (config !== undefined && Object.hasOwn(config, 'base') && config.base !== 'default') return 'unreadable'
  let edit = config === undefined ? undefined : tiersEditIn(config, join(pactDir, 'blocks'))
  if (edit === undefined && (config === undefined || config.base === 'default')) {
    const folder = join(pactDir, 'builder', 'builder', 'default-config')
    const read = readCapped(join(folder, 'config.json'))
    if ('unreadable' in read) return 'unreadable'
    if ('text' in read) {
      let parsed: unknown
      try {
        parsed = JSON.parse(read.text)
      } catch {
        return 'unreadable'
      }
      if (!isRecord(parsed)) return 'unreadable'
      edit = tiersEditIn(parsed, join(folder, 'blocks'))
    } else if (config !== undefined) {
      return 'unreadable'
    }
    // With no config.json either, this is a pact from before it shipped a default: its source rules hold.
  }

  if (edit?.op === 'remove') return undefined
  let block = ''
  if (edit !== undefined) {
    const { op, file, blocks } = edit
    if (op !== 'replace' && op !== 'add-after') return 'unreadable'
    if (typeof file !== 'string' || !BLOCK_FILE.test(file) || file === '.' || file.includes('..')) return 'unreadable'
    const read = readCapped(join(blocks, file))
    if (!('text' in read)) return 'unreadable'
    if (op === 'replace') return read.text
    block = read.text
  }

  const rules = readCapped(join(pactDir, 'builder', 'pact', 'rules.source.md'))
  if ('unreadable' in rules) return 'unreadable'
  if ('missing' in rules) return edit === undefined ? undefined : 'unreadable'
  const start = rules.text.indexOf(TIERS_BEGIN)
  const end = start === -1 ? -1 : rules.text.indexOf(TIERS_END, start + TIERS_BEGIN.length)
  if (end === -1) return 'unreadable'
  return rules.text.slice(start + TIERS_BEGIN.length, end) + block
}

export type PactStartRequest = {
  harness: string
  stage?: Stage
  tier?: string
  model?: string
  effort?: string
  home?: string
}

export type PactResolution =
  | { kind: 'absent' }
  | { kind: 'unconfigured' }
  | { kind: 'unreadable' }
  | { kind: 'resolved'; model: string; effort: string; alternateModel?: string; normalizedTier: string; stage: Stage }
  | { kind: 'allowed'; model: string; effort: string }
  | { kind: 'refused'; why: string; more?: string }

export function resolvePactStart(req: PactStartRequest): PactResolution {
  const home = req.home ?? homedir()
  const pactDir = join(home, '.pact')
  const knownPath = join(pactDir, 'builder', 'harnesses', 'known.json')
  const configPath = join(pactDir, 'config.json')

  const knownRead = readCapped(knownPath)
  if ('unreadable' in knownRead) return { kind: 'unreadable' }
  if ('missing' in knownRead) {
    let cfgStat
    try {
      cfgStat = statSync(configPath, { throwIfNoEntry: false })
    } catch {
      return { kind: 'unreadable' }
    }
    return cfgStat !== undefined ? { kind: 'unreadable' } : { kind: 'absent' }
  }

  let knownRaw: unknown
  try {
    knownRaw = JSON.parse(knownRead.text)
  } catch {
    return { kind: 'unreadable' }
  }
  if (!Array.isArray(knownRaw) || !knownRaw.every(e => isRecord(e) && typeof e.id === 'string')) {
    return { kind: 'unreadable' }
  }

  let config: Record<string, unknown> | undefined
  const configRead = readCapped(configPath)
  if ('unreadable' in configRead) return { kind: 'unreadable' }
  if ('text' in configRead) {
    let parsed: unknown
    try {
      parsed = JSON.parse(configRead.text.replace(/^\uFEFF/, ''))
    } catch {
      return { kind: 'unreadable' }
    }
    if (!isRecord(parsed)) return { kind: 'unreadable' }
    config = parsed
  }

  const pactId = req.harness === 'claude-code' ? 'claude' : req.harness
  const knownEntry = knownRaw.find(e => e.id === pactId) as Record<string, unknown> | undefined
  let ownEntry: Record<string, unknown> | undefined
  if (config !== undefined && isRecord(config.harnesses) && Array.isArray(config.harnesses.own)) {
    ownEntry = config.harnesses.own.find(e => isRecord(e) && e.id === pactId) as Record<string, unknown> | undefined
  }

  const merged: Record<string, unknown> | undefined =
    knownEntry !== undefined || ownEntry !== undefined
      ? {
          ...(knownEntry ?? {}),
          ...(ownEntry && 'models' in ownEntry ? { models: ownEntry.models } : {}),
          ...(ownEntry && 'efforts' in ownEntry ? { efforts: ownEntry.efforts } : {}),
        }
      : undefined

  if (merged === undefined || merged.models === undefined || merged.models === null) {
    return { kind: 'unconfigured' }
  }
  if (!isRecord(merged.models)) return { kind: 'unreadable' }
  const { planning, executor, light } = merged.models
  if (typeof planning !== 'string' || typeof executor !== 'string' || (light !== undefined && typeof light !== 'string')) {
    return { kind: 'unreadable' }
  }

  let entryEfforts: readonly string[] | undefined
  if (merged.efforts !== undefined) {
    if (!Array.isArray(merged.efforts) || merged.efforts.length === 0 || !merged.efforts.every(e => typeof e === 'string' && EFFORTS.includes(e))) {
      return { kind: 'unreadable' }
    }
    entryEfforts = merged.efforts as string[]
  }
  const validEfforts = entryEfforts ?? EFFORTS

  if (!validTemplate(planning, validEfforts) || !validTemplate(executor, validEfforts) || (light !== undefined && !validTemplate(light, validEfforts))) {
    return { kind: 'unreadable' }
  }

  const tiers = renderedTiers(pactDir, config)
  if (tiers === 'unreadable') return { kind: 'unreadable' }
  const tierTable = tiers === undefined ? undefined : parseTierTable(tiers)
  if (tiers !== undefined && tierTable === undefined) return { kind: 'unreadable' }

  // Pact configured with models but NO tier table (S3.5 / S5.1)
  if (tierTable === undefined) {
    if (req.model === undefined) return { kind: 'refused', why: REFUSALS.pactModelMissing }
    if (req.effort === undefined) return { kind: 'refused', why: REFUSALS.pactEffortMissing }
    const templates = light !== undefined ? [planning, executor, light] : [planning, executor]
    const allowed = expandAllowed(templates, validEfforts)
    if (!allowed.includes(req.model)) {
      return { kind: 'refused', why: REFUSALS.pactModelNotAllowed, more: `Allowed: ${allowed.join(', ')}.` }
    }
    return { kind: 'allowed', model: req.model, effort: req.effort }
  }

  // Pact configured with tier table (S3.4 / S5.1)
  const availableTiers = [...tierTable.keys()].join(', ')
  if (req.stage === undefined || req.tier === undefined) {
    return { kind: 'refused', why: REFUSALS.pactStageRequired, more: `Tiers: ${availableTiers}.` }
  }
  const normalizedTier = req.tier.trim().toLowerCase()
  const row = tierTable.get(normalizedTier)
  if (row === undefined) {
    return { kind: 'refused', why: REFUSALS.pactTierUnknown, more: `It has: ${availableTiers}.` }
  }
  const cell = row[req.stage]
  if (cell === undefined) {
    return { kind: 'refused', why: REFUSALS.pactUnreadable, more: `The Light cell of tier ${normalizedTier} must be a model and an effort, such as light model, low.` }
  }
  if ('none' in cell) {
    return { kind: 'refused', why: REFUSALS.pactStageNone }
  }

  const cellEffort = cell.apps.get(pactId) ?? cell.effort
  const expectedEffort = entryEfforts !== undefined ? clampEffort(cellEffort, entryEfforts) : cellEffort
  let template: string
  if ('literal' in cell) {
    template = cell.literal
  } else if (cell.role === 'planning') {
    template = planning
  } else if (cell.role === 'executor') {
    template = executor
  } else {
    template = light ?? executor
  }

  let expectedModel: string
  let alternateModel: string | undefined
  if (TRAILING_EFFORT.test(template)) {
    expectedModel = template.replace(TRAILING_EFFORT, '')
    alternateModel = template.replace('<effort>', expectedEffort)
  } else if (template.includes('<effort>')) {
    expectedModel = template.replace('<effort>', expectedEffort)
  } else {
    expectedModel = template
  }

  if (!MODEL.test(expectedModel) || (alternateModel !== undefined && !MODEL.test(alternateModel))) {
    return { kind: 'unreadable' }
  }

  if (req.model !== undefined && req.model !== expectedModel && req.model !== alternateModel) {
    const more = alternateModel !== undefined
      ? `Expected ${expectedModel} (or ${alternateModel}) for ${req.harness} ${normalizedTier} ${req.stage}.`
      : `Expected ${expectedModel} for ${req.harness} ${normalizedTier} ${req.stage}.`
    return { kind: 'refused', why: REFUSALS.pactModelMismatch, more }
  }
  if (req.effort !== undefined && req.effort !== expectedEffort) {
    return {
      kind: 'refused',
      why: REFUSALS.pactEffortMismatch,
      more: `Expected ${expectedEffort} for ${req.harness} ${normalizedTier} ${req.stage}.`,
    }
  }

  let resolvedModel = expectedModel
  let resolvedAlternate = alternateModel
  if (req.model !== undefined && alternateModel !== undefined && req.model === alternateModel) {
    resolvedModel = alternateModel
    resolvedAlternate = expectedModel
  }

  return {
    kind: 'resolved',
    model: resolvedModel,
    effort: expectedEffort,
    ...(resolvedAlternate !== undefined ? { alternateModel: resolvedAlternate } : {}),
    normalizedTier,
    stage: req.stage,
  }
}

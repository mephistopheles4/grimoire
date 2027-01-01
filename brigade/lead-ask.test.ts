import { describe, expect, mock } from 'claude-code/testing'
import type { On } from 'claude-code'

import { folderFrom } from './dispatch.ts'
import { test } from './test-kit.ts'
import { levelsFile } from './mic-view.ts'

// Make lead on the Brigade page, as an open chat's mod answers it (GRIM-859): it hears the bell, asks the service whether
// the press stands, and runs head-chef once. Runs under `claude plugin test .`.

const ON_WINDOWS = /^file:\/\/\/[A-Za-z]:/.test(import.meta.url)
const SEP = ON_WINDOWS ? '\\' : '/'
const HOME = ON_WINDOWS ? 'C:\\Work\\owner' : '/work/owner'
const CONFIG = `${HOME}${SEP}.claude`
const BELL = [HOME, '.grimoire', 'brigade-service', 'lead-asks'].join(SEP)
const SERVER = 'plugin:grimoire:brigade'
const ME = '0a1b2c3d-0000-4000-8000-00000000000a'
const OTHER = '4e5f6a7b-0000-4000-8000-00000000000b'
const LINE = 'Get the open pull requests ready'
const PLUGIN_COPY = { name: 'grimoire:head-chef', source: 'plugin', pluginName: 'grimoire' }
const BAND = {
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

function world($: any, on: On) {
  const w = {
    clock: undefined as unknown as ReturnType<typeof mock.clock>,
    files: new Map<string, string>(),
    here: [] as Record<string, unknown>[], // what the service was told, in order
    lead: undefined as object | undefined, // what a chat that asks is answered, once
    ran: [] as unknown[], // the args of each head-chef command
    isHookSkipped: false, // a managed security default: no skill hook of a plugin runs
    isRejected: false,
    idle: undefined as Promise<void> | undefined, // a command waits for this
    service: undefined as Promise<void> | undefined, // and an answer of the service for this
    answer: {} as object, // Claude Code's to a command that the mod runs
    testCopy: undefined as string | undefined, // where the plugin stands, when that is a checkout
    usageCalls: 0,
    skills: [PLUGIN_COPY] as object[], // the session's own listing
    notes: [] as string[],
  }
  w.clock = mock.clock(on)
  on('env.get', (_$, e: any) => ({ value: e.name === 'USERPROFILE' || e.name === 'HOME' ? HOME : undefined }))
  on('session.id', () => ({ value: ME }) as any)
  on('classic.SessionStart', () => ({}))
  on('session.start', (_$, e: any) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: ME }))
  on('fs.read', (_$, e: any) => (w.files.has(e.path) ? { value: w.files.get(e.path) } : { deny: 'ENOENT: no such file or directory' }) as any)
  on('fs.write', () => ({ value: undefined }) as any)
  on('fs.stat', (_$, e: any) => (w.testCopy === undefined ? { deny: 'ENOENT: no such file or directory' } : { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: w.testCopy } }) as any)
  on('store.get', () => ({ value: undefined }) as any)
  on('tool.list', () => ({ value: [] }) as any)
  on('mcp.connect', () => ({ value: { isConnected: true, server: SERVER } }) as any)
  on('mcp.call', async (_$, e: any) => {
    const { voice } = e.args.engine ?? {}
    let given: object = {}
    if (voice?.here) {
      w.here.push(voice.here)
      if (voice.here.asks && w.lead) [given, w.lead] = [w.lead, undefined]
      await w.service
    }
    return { value: { content: [{ type: 'text', text: JSON.stringify(given) }], isError: false } } as any
  })
  on('skill.prompt', (_$, e: any) => ({ text: e.text }))
  on('command.run', { command: 'grimoire:head-chef' }, async (_$, e: any) => {
    w.ran.push(e.args)
    await w.idle
    if (w.isRejected) throw new Error('stopped')
    if (!w.isHookSkipped) await loads($)
    return w.answer as any
  })
  on('session.usage', async () => {
    w.usageCalls++
    return ({ value: { context: { breakdown: { skills: { totalSkills: w.skills.length, includedSkills: w.skills.length, tokens: 0, skillFrontmatter: w.skills.map(s => ({ tokens: 1, ...s })) } } } } }) as any
  })
  on('session.append', (_$, e: any, next: any) => {
    for (const block of e.message?.content ?? []) w.notes.push(String(block.text))
    return next(e)
  })
  on('ui.render', { component: 'AbovePrompt' }, ($, e) => $.ui.resolve(e).Box({ key: 'engine' } as any) as any)
  return w
}
type World = ReturnType<typeof world>

/** The skill expands, and grimoire's own hook hears it. */
const loads = ($: any, from: object = { source: 'plugin', pluginName: 'grimoire' }) => $.skill.prompt({ skill: 'grimoire:head-chef', text: 'the skill', frontmatter: {}, path: '/skills/head-chef/SKILL.md', ...from })
async function pass(w: World, ms: number) {
  await w.clock.advance(ms)
  await w.clock.settle()
}
async function chat($: any, w: World) {
  await $.classic.SessionStart({ source: 'startup', session_id: ME, transcript_path: `${CONFIG}${SEP}projects${SEP}work${SEP}${ME}.jsonl` })
  const band = await $.ui.mount({ plugin: 'grimoire', surface: 'desktop', ...BAND })
  await pass(w, 2500)
  return band
}
/** Someone pressed, and the chat's next beats come. */
async function press(w: World, answer: object = { lead: true }) {
  w.lead = answer
  w.files.set(BELL, `${OTHER}\n${ME}\n`)
  await pass(w, 4500)
}
async function finish($: any, w: World, band: any) {
  await band.unmount()
  await $.session.end({ reason: 'other' } as any)
  await w.clock.settle()
}
const askedOf = (w: World) => w.here.map(({ asked }) => asked).filter(Boolean)
const READY = /set_roster/

describe('Make lead in the chat', () => {
  // Holds brigade-panel C203.
  test('a press runs head-chef once with the words it came with, and the service hears that the chat leads', async ($, on) => {
    const w = world($, on)
    const band = await chat($, w)
    expect(w.here).toEqual([{ session: ME, canLead: true, canTell: true }])
    await press(w, { lead: true, args: LINE })
    w.files.delete(BELL)
    await pass(w, 6000)
    expect(w.ran).toEqual([LINE])
    expect(w.here.filter(({ asks }) => asks).length).toBe(1)
    expect(askedOf(w).at(-1)).toBe('done')
    expect(askedOf(w).filter(one => one === 'done').length).toBe(1)
    await finish($, w, band)
  })

  // Holds brigade-panel C205.
  test('a bell for another chat asks nothing, and one whose press stands no more runs nothing', async ($, on) => {
    const w = world($, on)
    const band = await chat($, w)
    w.files.set(BELL, `${OTHER}\n`)
    await pass(w, 6000)
    expect(w.here.some(({ asks }) => asks)).toBe(false)
    w.files.set(BELL, `${ME}\n`)
    await pass(w, 6000)
    expect(w.here.some(({ asks }) => asks)).toBe(true)
    expect(w.ran).toEqual([])
    await finish($, w, band)
  })

  // Holds brigade-panel C203.
  test('it works while voice is on, and a chat then still says that it is open', async ($, on) => {
    const w = world($, on)
    const band = await chat($, w)
    const told = w.here.length
    for (let i = 0; i < 32; i++) {
      w.files.set(levelsFile(HOME), `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
      await w.clock.advance(1000)
    }
    await w.clock.settle()
    expect(w.here.length).toBe(told + 1)
    w.lead = { lead: true }
    w.files.set(BELL, `${ME}\n`)
    for (let i = 0; i < 4; i++) {
      w.files.set(levelsFile(HOME), `${w.clock.now()} listening ${'0'.repeat(24)}\n`)
      await pass(w, 1000)
    }
    expect(w.ran.length).toBe(1)
    await finish($, w, band)
  })

  // Holds brigade-panel C205.
  test('a test copy hears the bell of its own service, and not the installed one\'s', async ($, on) => {
    const w = world($, on)
    w.testCopy = [HOME, 'copy'].join(SEP)
    const band = await chat($, w)
    await press(w)
    expect(w.ran).toEqual([])
    w.files.set([folderFrom(CONFIG, { profile: HOME, home: HOME }, w.testCopy), 'lead-asks'].join(SEP), `${ME}\n`)
    await pass(w, 4500)
    expect(w.ran.length).toBe(1)
    await finish($, w, band)
  })

  // Holds brigade-panel C204.
  test('it says one thing at a time, so nothing said before a press was taken arrives after it', async ($, on) => {
    const w = world($, on)
    let answers = () => {}
    const band = await chat($, w)
    const told = w.here.length
    w.service = new Promise(done => (answers = done))
    await press(w)
    await pass(w, 40_000)
    expect(w.here.slice(told)).toEqual([{ session: ME, canLead: true, canTell: true, asks: true }])
    expect(w.ran).toEqual([])
    w.service = undefined
    answers()
    w.files.delete(BELL)
    await pass(w, 4500)
    expect(w.ran.length).toBe(1)
    await finish($, w, band)
  })

  // Holds brigade-panel C204.
  test('while the command is queued the chat asks for no other, and a stop there is a failure', async ($, on) => {
    const w = world($, on)
    let stop = () => {}
    w.idle = new Promise(done => (stop = done))
    w.isRejected = true
    const band = await chat($, w)
    await press(w)
    await press(w)
    expect(w.ran.length).toBe(1)
    expect(askedOf(w)).toEqual(['pending'])
    stop()
    w.files.delete(BELL)
    await pass(w, 4500)
    expect(askedOf(w)).toEqual(['pending', 'failed'])
    await finish($, w, band)
  })

  // Holds brigade-panel C209.
  test('where the skill\'s hook is skipped the chat leads by our own copy, once', async ($, on) => {
    const w = world($, on)
    w.isHookSkipped = true
    const band = await chat($, w)
    await press(w)
    w.files.delete(BELL)
    await pass(w, 4500)
    expect(askedOf(w).at(-1)).toBe('done')
    expect(w.notes.filter(note => READY.test(note)).length).toBe(1)
    await finish($, w, band)
  })

  // Holds brigade-panel C209.
  test('where the hook is skipped and the listing shows no copy of ours, the chat does not lead', async ($, on) => {
    const w = world($, on)
    w.isHookSkipped = true
    w.skills = [{ name: 'grimoire:head-chef', source: 'projectSettings' }]
    const band = await chat($, w)
    await press(w)
    w.files.delete(BELL)
    await pass(w, 4500)
    expect(askedOf(w).at(-1)).toBe('failed')
    await finish($, w, band)
  })

  // Holds brigade-panel C209.
  test('where the hook is skipped and another plugin answered in place of Claude Code, the chat does not lead', async ($, on) => {
    const w = world($, on)
    w.isHookSkipped = true
    w.answer = { text: 'Not here.' }
    const band = await chat($, w)
    await press(w)
    w.files.delete(BELL)
    await pass(w, 4500)
    expect(askedOf(w).at(-1)).toBe('failed')
    expect(w.usageCalls).toBe(0)
    await finish($, w, band)
  })

  // Holds brigade-panel C209, for a load that the skill's hook hears. The kit can't answer a typed one as Claude Code does.
  test('a head-chef typed while the command is queued makes the chat lead by itself, and the command adds nothing to it', async ($, on) => {
    const w = world($, on)
    let idle = () => {}
    w.idle = new Promise(done => (idle = done))
    w.isHookSkipped = true
    const band = await chat($, w)
    await press(w)
    expect((await loads($)).text).toMatch(READY)
    idle()
    w.files.delete(BELL)
    await pass(w, 4500)
    expect(askedOf(w).at(-1)).toBe('done')
    expect(w.notes).toEqual([])
    await finish($, w, band)
  })

  // Holds brigade-panel C209.
  test('when the hook heard another copy of head-chef load, the listing is not asked in its place', async ($, on) => {
    const w = world($, on)
    let idle = () => {}
    w.idle = new Promise(done => (idle = done))
    w.isHookSkipped = true
    const band = await chat($, w)
    await press(w)
    expect((await loads($, { source: 'projectSettings' })).text).toBe('the skill')
    idle()
    w.files.delete(BELL)
    await pass(w, 4500)
    expect(askedOf(w).at(-1)).toBe('failed')
    expect(w.notes).toEqual([])
    await finish($, w, band)
  })
})

// How far a press on Start listening has got in this chat, as the mod sees it (incantation C199). The mod tells the service
// each change, and the pages show it. It starts nothing: voice-page.ts does, or the skill's command and the model.
//
// Pure, with no import, so that plain Node loads it for the tests.

/**
 * `taken`: the chat took the press. `busy`: it still does other work. `asking`: it waits for a person's OK. `starting`: the
 * listener's command went through. `opening`: the mod opens the mic itself, before the chat has read the skill. `ready`: it has now.
 */
export type StartStep = 'taken' | 'busy' | 'asking' | 'starting' | 'opening' | 'ready' | 'failed'
/**
 * The chat, the time of the press as its request has it, and the step. `isOpen`: the mic is open by the press, and the step is
 * of the chat behind it. `why`: a fixed key for a start that failed, which the page has a sentence for.
 */
export type StepReport = { session: string; at: number; is: StartStep; isOpen?: true; why?: string }

/** What happens in the chat. Each answers the report that the service is to hear, and none when the step is the same or no press is open. */
export type Start = {
  /** The chat took the press. */
  took(press: { at: number; session: string }, isBusy: boolean): StepReport | undefined
  /** The mod opens the mic itself: the setup is checked and the listener started. */
  opening(press: { at: number; session: string }, isBusy: boolean): StepReport | undefined
  /** That mic is open, and the chat has not read the skill yet. */
  open(): StepReport | undefined
  /** The engine ran the press's command: the turn that follows is the press's. */
  loaded(): StepReport | undefined
  turnStarted(): StepReport | undefined
  /** `isHeld`: whether this chat holds a listener. */
  turnEnded(isHeld: boolean): StepReport | undefined
  /** A call of that tool waits for a person's OK. */
  asked(tool: unknown): StepReport | undefined
  /** A call of that tool is over. One of another tool, which ran beside it, answers nothing. */
  answered(tool: unknown): StepReport | undefined
  /** The listener's command went through. */
  listening(): StepReport | undefined
  /** Voice came on another way, so the press has what it asked for. */
  over(): StepReport | undefined
  /** The listener hands over words, so the start is over. */
  end(): void
  /** The command could not run, the chat ended, or the listener did before it was up. */
  gone(why?: string): StepReport | undefined
}

export function newStart(): Start {
  let press: { at: number; session: string } | undefined
  let isBusy = false
  let isLoaded = false
  let asking: unknown[] = []
  let isStarting = false
  // The press opens the mic itself, and whether it is open.
  let isDirect = false
  let isOpen = false
  let told: string | undefined

  const end = (): void => {
    press = undefined
    isBusy = isLoaded = isStarting = isDirect = isOpen = false
    asking = []
    told = undefined
  }
  const say = (is: StartStep, why?: string): StepReport | undefined => {
    const key = `${is} ${isOpen}`
    if (press === undefined || key === told) return undefined
    told = key
    return { ...press, is, ...(isOpen && { isOpen }), ...(why !== undefined && { why }) }
  }
  const step = (): StepReport | undefined => say(isDirect && !isOpen ? 'opening' : isStarting ? 'starting' : asking.length > 0 ? 'asking' : isBusy && !isLoaded ? 'busy' : 'taken')
  const fail = (why?: string): StepReport | undefined => {
    const report = say('failed', why)
    end()
    return report
  }

  return {
    took(next, busy) {
      end()
      press = next
      isBusy = busy
      return step()
    },
    opening(next, busy) {
      end()
      press = next
      isBusy = busy
      isDirect = true
      return step()
    },
    open() {
      isOpen = true
      return step()
    },
    loaded() {
      isLoaded = true
      if (!isOpen) return step()
      const report = say('ready')
      end()
      return report
    },
    turnStarted() {
      isBusy = true
      return step()
    },
    turnEnded(isHeld) {
      isBusy = false
      asking = []
      return isLoaded && !isHeld ? fail() : step()
    },
    asked(tool) {
      asking.push(tool)
      return step()
    },
    answered(tool) {
      const at = asking.indexOf(tool)
      if (at >= 0) asking.splice(at, 1)
      return step()
    },
    listening() {
      isStarting = true
      return step()
    },
    over() {
      const report = say('ready')
      end()
      return report
    },
    end: end,
    gone: fail,
  }
}

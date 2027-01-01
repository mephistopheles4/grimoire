// How far a press on Start listening has got in this chat, as the mod sees it (incantation C199). The mod tells the service
// each change, and the pages show it. It starts nothing: the skill's command and the model do.
//
// Pure, with no import, so that plain Node loads it for the tests.

/** `taken`: the chat took the press. `busy`: it still does other work. `asking`: it waits for a person's OK. `starting`: the listener's command went through. */
export type StartStep = 'taken' | 'busy' | 'asking' | 'starting' | 'failed'
/** The chat, the time of the press as its request has it, and the step. */
export type StepReport = { session: string; at: number; is: StartStep }

/** What happens in the chat. Each answers the report that the service is to hear, and none when the step is the same or no press is open. */
export type Start = {
  /** The chat took the press. */
  took(press: { at: number; session: string }, isBusy: boolean): StepReport | undefined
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
  /** The listener hands over words, so the start is over. */
  isUp(): void
  /** The command could not run, the chat ended, or the listener did before it was up. */
  gone(): StepReport | undefined
}

export function newStart(): Start {
  let press: { at: number; session: string } | undefined
  let isBusy = false
  let isLoaded = false
  let asking: unknown[] = []
  let isStarting = false
  let told: StartStep | undefined

  const end = (): void => {
    press = undefined
    isBusy = isLoaded = isStarting = false
    asking = []
    told = undefined
  }
  const say = (is: StartStep): StepReport | undefined => {
    if (press === undefined || is === told) return undefined
    told = is
    return { ...press, is }
  }
  const step = (): StepReport | undefined => say(isStarting ? 'starting' : asking.length > 0 ? 'asking' : isBusy && !isLoaded ? 'busy' : 'taken')
  const fail = (): StepReport | undefined => {
    const report = say('failed')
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
    loaded() {
      isLoaded = true
      return step()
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
    isUp: end,
    gone: fail,
  }
}

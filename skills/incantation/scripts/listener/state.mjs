// What the voice listener's files share and change (docs/spec/incantation/03-modules.md).
// One object for each listener: tests start several in one process, so nothing here may sit at the top of a file.
// Read it as `state.current` at the moment of use, and never take it apart: a name taken out keeps the old value.
export function makeState() {
  return {
    // --- show: what others see ---
    lastState: '',
    voicesText: '',
    wroteLevels: false,
    wroteSpeakers: false,
    // Who is in the room beside this chat, for the band and the page. A chat whose link dropped is `gone` there until it
    // joins again, so the owner sees why it does not answer. Another that joins takes the place of the oldest one.
    goneChats: [],
    lastJoined: null,
    // The newest lines said, for the band (GRIM-103): never what the person said, and no
    // spinner word. A heard turn or a typed message only raises the group number, so the next
    // line said begins a new group and nothing changes before it. No lines, no file. A write that fails (the band
    // reading at that moment, on Windows) is tried again on the command beat.
    shownLines: [],
    shownGroup: 0,
    // --- deliver: words to the chat ---
    leftNames: [], // the chats that left since the last delivery
    waiter: null,
    rateTimer: null,
    idleTimer: null,
    noWaiterTimer: null,
    // No wait connects within relayWaitMs of ready: the mod that relays heard turns is not running (S4.7).
    relayTimer: null,
    everWaited: false,
    // A press started this listener before the chat has read the skill: what it hears waits here until `release` (incantation C203).
    isHolding: false,
    releasedAt: -Infinity, // the clock time of that release: words from before it are never a yes
    unwaitedMs: 0, // the time with no wait, for such a listener
    heldMs: 0, // and the time it has held its turns
    joinTimer: null,
    // When a turn that is a request was last delivered. A line written before that was written without it (GRIM-602).
    turnGivenAt: -Infinity,
    turnGiven: 0, // the count of deliveries at the last one with a real turn (GRIM-515)
    // --- mutes: this computer's mute ---
    userMuted: false, // the person's mute, by voice or through the channel, and nobody else's (T11)
    lateFrames: 0, // the frames still to drop after an unmute
    // --- joined: the other chats ---
    links: new Map(), // each joined chat's, by its key in room.mjs
    incoming: [],
    placeTimer: null,
    cueFor: 'room', // the chat that the last turn was placed for
    // --- hear: a turn and its text ---
    sttMs: 0,
    heardWhole: null, // { by, at }: the chat whose last line played to its end, and the clock time, until a turn is heard on any mic or a line starts
    unheard: 0, // turns the gate handed over whose text is not settled yet
    phoneUnheard: 0, // phone turns whose text is not settled yet
    pcUnheard: 0, // and this computer's, but for those said while it was muted
    // --- cues: the spinner word ---
    previewing: false,
    spinner: null, // the handle of the spinner word playing now
    cue: null, // { turn or chain, phone, lastVoiceAt, before: the cue it replaced }
    // --- askTurn: an answer that waits on talk ---
    asking: null, // the handle of the word that asks for a turn, while it plays
    // --- speak: lines ---
    playing: 0,
    // How loud the line being played is, one level for each mic frame still to come.
    lineLevels: [],
    plays: 0,
    thinkingUntil: 0,
    workingUntil: null, // the session said it is acting now (clock time it lapses); a spoken line or a heard turn ends it
    lineEndedAt: -Infinity, // the clock time the last line stopped sounding, whoever's it was
    isAsking: false, // the session's last line was a question, and nobody has spoken since
    voiceMuted: false, // incantation's own voice, apart from the mic: a say counts as played and makes no audio
    lastPlayEvent: 0,
    current: null,
    // The line playing now, and how much of it played, for the `interrupted heard` notice.
    playingLine: { handle: null, line: null, from: -Infinity, played: () => 0 }, // `from`: the clock time it began
    // --- channel: who may ask, and what ---
    server: undefined,
    idlePoll: null,
    // --- mic: this computer's mic ---
    child: null,
    childExited: null,
    phoneQuiet: null, // the PC's page as its mic that sends nothing this long is let go
    // The PC's own mic (docs/spec/incantation/03-modules.md): `pc`, the recorder, or `page`, the PC's own Incantation page
    // (incantation C28), whose lines play there. Both are the owner's words, with no tag. Every phone's mic
    // is heard beside it, each under its own tag, in `phones` (listen.mjs) by its number on the pipe (S8.2).
    micFrom: 'pc',
    arrivedAt: -Infinity, // when this computer's last frame came in
    arrivals: [], // and when each came, for as long as a click may be old
    aecChain: Promise.resolve(), // this computer's frames on their way through the echo canceller, in order
    aecPending: 0,
    // --- the start and the end ---
    finished: false,
    settings: undefined,
    engine: undefined,
    isWarm: false,
    voiceSettled: Promise.resolve(), // the picked voice of Pocket TTS's English has loaded, failed or run out of time
    parentTimer: null,
    ending: false, // the holder ends the voice: nothing heard and not delivered counts any more
    lastSettingsName: undefined,
    heartbeat: null,
    commandTimer: null,
    phonePipe: null,
    resolveDone: undefined,
  };
}

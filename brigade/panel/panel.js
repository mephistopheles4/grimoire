// The Brigade panel: what one lead's owner sees and presses. DESIGN.md beside this file says
// how it looks and what each part does, and the letter and number in a comment here name its
// rule. How the page reaches the service and the chat is in bridge.js, or in browser.js for a
// browser, what it draws with in draw.js, and how a change moves in motion.js.
(() => {
  'use strict';

  const HALF_SECOND = 500;
  const LOOKS_FOR = 5000;
  const WAKE_FLOOR_MS = 1000;
  // How long a result stands beside its control.
  const SHOWN_FOR = 10_000;
  // How long Undo stands where dismissed rows left.
  const UNDO_DISMISS = 8_000;
  // How long a ticked to-do stays.
  const UNDO_FOR = 30_000;
  // The most characters of a request the service keeps.
  const MAX_KEPT = 100_000;
  // The view rules (view-model.mjs; brigade-panel C40).
  const { LEVEL_NAMES, LEVEL_LINES, ageText, canDismiss, elapsedText, IN_TERMINAL, isOffStart, openingAsks, rejoinSays, resetsIn, sessionsView, takingBackAsks } = viewModel;
  // The snapshot's shape, and the line for one this page cannot read (view-shape.mjs; docs/adr/0077).
  const { checkView, OTHER_VERSION } = viewShape;
  const NO_ANSWER = 'No answer came. It may have worked, so look before you press again.';
  // A refusal has no code, so this one is known by its words (brigade/service/words.ts).
  const LEAD_GONE = 'Refused: lead: none of the leads the panel shows, or not the conversation this call comes from.';

  const host = connectHost({ name: 'brigade-panel', startsOver: true });
  const root = document.getElementById('panel');
  const motion = movement(root, () => render());
  const { h, fill, showHidden, chatLines } = drawing(motion);
  const live = document.getElementById('live');
  const medium = matchMedia('(min-width: 900px)');
  const wide = matchMedia('(min-width: 1300px)');

  // --- what the page knows ---

  // What the owner opened, chose and typed. It belongs to one lead, and a change of lead drops it, but for what `kept` holds (L4).
  const fresh = () => ({
    view: 'sessions', scroll: {}, folded: new Set(['finished', 'merged', 'closed', 'flagged', 'history', 'leftovers', 'recent', 'missing']),
    openCards: new Set(), openEntries: new Set(), dismissed: new Set(), dismissing: { calls: 0, after: 0 }, chosen: {},
    question: undefined, goal: undefined, search: '', pages: 1, skipped: [], reviewed: undefined,
    loaded: new Map(), busy: new Map(), notes: new Map(), left: [], known: [], written: new Map(), bodies: new Map(),
    // The member whose chat is open, or `LEADS_CHAT`, what the owner has typed to each, and the highest message drawn of each (DESIGN.md M3, M5).
    // No lead tool reads them. They live in this page's memory alone, but for the open chat, whose member's id a browser's history has too (B8).
    chat: undefined, drafts: new Map(), drawnUpTo: new Map(),
    // The command that opens a member's terminal by hand, when no window opened, by the member's id. It holds a one-time ticket, so it lives here alone.
    commands: new Map(),
    // What the page holds of the lead's own chat (GRIM-869), the oldest first.
    talk: { messages: [], hasOlder: false },
    // What was sent there and the conversation does not show yet, the oldest first.
    sent: [],
  });

  let ui = fresh();
  // The newest answer of panel_snapshot.
  let snap;
  let snapAt = 0;
  // The lead that the page was opened for or the owner chose, in fallback mode alone.
  let lead;
  // Until the sign-in says how the page came in.
  let mustPick = host.mustPick !== undefined;
  let hasEnded = false;
  // Whether the newest answer was of a shape this page does not read.
  let isOther = false;
  // Whether the page stands beside the chat, once it was told.
  let isDocked;
  // All that it holds while it stands in the chat, but for the two below.
  let counts;
  // The sessions that wait on the owner, where the service names them.
  let waiting;
  let countedAt = 0;
  // Its one question got no answer.
  let isUnanswered = false;
  // Why the newest question to the service was refused.
  let refusal;
  let mic;
  // The newest question when Stop was answered.
  let micEndedAt = 0;
  // By lead: the level before a drop that the lead was not told of (A6).
  const untold = new Map();
  // By lead: the words not sent and the presses on their way, for when it is shown again (L4).
  const kept = new Map();
  // By lead: the level before a press that got no answer or a refusal.
  const unsure = new Map();
  // { isShut, after }: how a press here left the Autonomy part, until the service says it of a question newer than `after`.
  let turned;
  // By key: the plans that are open, on this page alone and of no lead (U3).
  const openPlans = new Set();
  let uids = 0;

  let now = Date.now();
  let wakeAt = Infinity;
  /** When one drawing stops reading messages, so that a chat of slow ones cannot hold up a press for long. */
  let readBy = 0;
  let alarm;
  /** Whether `time` is still to come. If so, the page is drawn again then. */
  const isAhead = time => {
    if (time <= now) return false;
    wakeAt = Math.min(wakeAt, time);
    return true;
  };

  const unsaid = [];
  function speak(text) {
    live.textContent = '';
    if (unsaid.push(text) === 1) setTimeout(() => (live.textContent = unsaid.splice(0).join(', ')), 50);
  }

  /** A refusal marks its next step with NEXT:, for a model and a terminal. A person reads the two as sentences (X9). */
  const unmarked = text => text.replace(/\s*NEXT: /g, ' ');

  /** Puts words beside a control. A refusal `stays` until the next press there (E5). */
  const note = (place, said, { stays = false, tone = 'soft', notes = ui.notes, isForChat = false } = {}) => {
    const text = unmarked(said);
    notes.set(place, { text, tone, isForChat, at: Date.now(), until: stays ? Infinity : Date.now() + SHOWN_FOR });
    if (notes === ui.notes) speak(text);
  };
  /** Puts words where a row was. They show while the row itself is not in that list. */
  const leaves = (list, id, index, text) => {
    ui.left = ui.left.filter(one => one.list !== list || one.id !== id);
    ui.left.push({ list, id, index, text, until: Date.now() + SHOWN_FOR });
    speak(text);
  };

  // --- a card, and what is drawn of it (C5, C6) ---

  /** Gives each card the `uid` it had before, as a title alone does not tell two cards apart. */
  function recognise(cards, rows) {
    const before = ui.known;
    const taken = new Set();
    const take = found => {
      if (found) taken.add(found.uid);
      return found?.uid;
    };
    const only = (list, title) => list.filter(one => one.title === title).length === 1;
    const exact = cards.map(({ title, member }) => take(before.find(one => !taken.has(one.uid) && one.title === title && one.id === member?.id)));
    ui.known = cards.map(({ title, member }, index) => {
      const gainedOrLost = () => only(cards, title) && only(before, title) && before.find(one => !taken.has(one.uid) && one.title === title && (one.id === undefined || member === undefined));
      return { uid: exact[index] ?? take(gainedOrLost() || undefined) ?? ++uids, title, id: member?.id };
    });
    return cards.map((card, index) => ({ ...card, uid: ui.known[index].uid, look: { word: card.word, group: card.group }, pulls: (card.pulls ?? []).map(pull => ({ ...rowOf(rows, card.title, pull), ...pull })) }));
  }

  // --- asking the service ---

  // The number of the newest question to the service.
  let turn = 0;
  // And of the one whose answer is drawn.
  let drawnTurn = 0;
  let misses = 0;
  let manualSending = 0;
  let manualSeq = 0;
  let wakeRun = 0;
  let wakeLoopOn = false;
  let wakeTimer;
  let wakeCancel;
  let lastSilentWake;
  let askedAt = Date.now();

  /** Tells this page's held question from that of another page on the same connection. It is no secret. */
  const PAGE = `p${Math.random().toString(36).slice(2)}`;
  /** The least time between two questions, and the time before the next one when one failed. */
  const LEAST = host.least ?? 500;
  const AGAIN = 2500;
  // The newest run of the loop in `refresh`, which ends the one before.
  let loops = 0;
  let nextLook;

  /**
   * Asks what there is to draw, and goes on asking (docs/adr/0075-an-adapter-learns-of-a-change-by-a-held-call.md).
   * With `drawn`, what the last answer was named, the service holds the question until there is something else to
   * draw. Without it, as after a press, it answers at once. One question is held at most, and none while nobody can
   * see the page.
   */
  async function refresh(drawn) {
    clearTimeout(nextLook);
    if (document.hidden || hasEnded || !isDocked) return;
    const loop = ++loops;
    const began = Date.now();
    const next = await look(drawn);
    if (loop !== loops || document.hidden || hasEnded) return;
    nextLook = setTimeout(refresh, next === undefined ? Math.max(AGAIN, LEAST) : Math.max(0, began + LEAST - Date.now()), next);
  }

  /** One question. Hands back the `epoch` and `version` to ask with next, or undefined when there are none. */
  async function look(drawn) {
    const mine = ++turn;
    const of = ui;
    const isSearched = ui.search.trim() !== '';
    watched = new Set(reading.map(({ id }) => id));
    const { data, refused, hasEnded: isOver } = await host.call('panel_snapshot', {
      ...(lead === undefined ? {} : { lead }),
      ...(ui.pages > 1 ? { historyPages: ui.pages } : {}),
      ...(isSearched ? { search: ui.search } : {}),
      ...(ui.skipped.length > 0 ? { skipped: ui.skipped } : {}),
      ...(watched.size > 0 ? { reading: [...watched] } : {}),
      includeMic: true, page: PAGE, ...drawn,
    }, drawn !== undefined);
    if (of !== ui || hasEnded) return undefined;
    if (isOver) return void end();
    refusal = refused;
    if (refused?.split('\n')[0] === LEAD_GONE && lead !== undefined) {
      const isUnseen = ui.sent.length > 0 || (ui.drafts.get(LEADS_CHAT) ?? '').trim() !== '';
      change();
      if (isUnseen) note('unseen', "What you wrote to that lead may not have reached its chat. Choose another lead and press Chat there to put it back in the box.", { stays: true, tone: 'warn' });
      return undefined;
    }
    if (!data) {
      if (++misses === 2 && snap) speak(staleWords());
      return void render();
    }
    misses = 0;
    if (data.unchanged) {
      snapAt = Date.now();
      // The ages and the times that are left go on.
      render();
      return drawn;
    }
    // A newer answer is drawn already.
    if (mine < drawnTurn) return undefined;
    drawnTurn = mine;
    take(data, mine, isSearched);
    const { epoch, version } = data.header ?? data;
    return epoch === undefined ? undefined : { epoch, version };
  }

  /** Whether an owner's message may still change: one still held, or whose copy no lead has taken yet. */
  const isChanging = ({ from, delivery, leadSaw, noLead }) => from === 'owner' && delivery !== 'lost' && (delivery === 'held' || delivery === 'paused' || (leadSaw !== true && noLead !== true));
  // The members whose messages are drawn.
  let reading = [];
  // And those the newest question named, so that the service says when they write.
  let watched = new Set();
  /**
   * Asks for what those members wrote since the last answer, and for the newest message again, because it may have
   * grown (C17). The snapshot says when there is more to read, also of a member that had ended and goes on.
   */
  function readWritten() {
    const of = ui;
    for (const { id, wrote } of hasEnded ? [] : reading) {
      const its = of.written.get(id) ?? { messages: [], shown: 3 };
      of.written.set(id, its);
      if (wrote === undefined || its.isAsking || (its.wrote === wrote && !its.isDue)) continue;
      its.isAsking = true;
      its.isDue = false;
      // An owner's message can still change its delivery or its lead's mark, so the answer starts there (GRIM-538).
      const from = its.messages.find(isChanging)?.n ?? its.messages.at(-1)?.n;
      host.call('panel_member_messages', { ...(lead === undefined ? {} : { lead }), member: id, ...(from === undefined ? {} : { from }) }, true).then(({ data, hasEnded: isOver }) => {
        // After a failure nothing asks for it before the time below.
        its.isAsking = !data;
        if (of !== ui || hasEnded) return;
        if (isOver) return end();
        its.isLost = !data;
        if (data) Object.assign(its, { messages: [...its.messages.filter(({ n }) => n < (from ?? 0)), ...data.messages].map(one => (data.unsure?.includes(one.n) ? { ...one, unsure: true } : one)), isCut: data.isCut, isRead: true, wrote });
        render();
        if (data) {
          // It can have written more meanwhile.
          readWritten();
          if (its.messages.some(isChanging)) setTimeout(() => {
            its.isDue = true;
            if (of === ui && !document.hidden) readWritten();
          }, Math.max(AGAIN, LEAST));
        } else setTimeout(() => {
          its.isAsking = false;
          if (of === ui && !document.hidden) readWritten();
        }, Math.max(AGAIN, LEAST));
      });
    }
  }

  // --- the lead's own chat (brigade-panel C250 to C256) ---

  /** What `ui.chat` holds, and a browser's history, while that chat is open. No member's id looks so. */
  const LEADS_CHAT = '@lead';
  const isLeadOpen = () => ui.chat === LEADS_CHAT && snap?.canReadLead === true;
  /** The app that the shown lead's chat is in. */
  const leadApp = () => (['Codex', 'Antigravity'].includes(shownLead().harness) ? shownLead().harness : 'Claude Code');
  let leadTimer;
  /** Asks for what is new there, and goes on asking while it is open and the page is in view. */
  function followLead() {
    clearTimeout(leadTimer);
    const its = ui.talk;
    if (!isLeadOpen() || document.hidden || hasEnded || its.isAsking) return;
    const of = ui;
    const isOlder = its.wantsOlder === true;
    const mark = isOlder ? { before: its.messages[0]?.mark } : its.messages.length > 0 ? { after: its.messages.at(-1).mark } : {};
    its.isAsking = its.isAsked = true;
    host.call('panel_lead_messages', { lead: snap.activeLead, ...mark }, true).then(({ data, hasEnded: isOver }) => {
      its.isAsking = false;
      if (of !== ui || hasEnded) return;
      if (isOver) return end();
      // A stretch with no message in it is read past at once, so one press brings some or comes to the start.
      const isMore = data && isOlder && data.messages.length === 0 && data.hasOlder && !data.isWhole;
      if (isOlder && !isMore) its.wantsOlder = false;
      if (isOlder && data && !data.isWhole) keepPlace();
      if (data) {
        const isNewest = data.isWhole || its.messages.length === 0;
        // A record that could not be read says nothing of what is further up.
        const isUnread = data.isLost && data.messages.length === 0;
        Object.assign(its, {
          isRead: true, isLost: data.isLost, isUnplaced: data.isUnplaced, state: data.state, since: data.since,
          messages: isNewest ? data.messages : isOlder ? [...data.messages, ...its.messages] : [...its.messages, ...data.messages],
          ...((isNewest || isOlder) && !isUnread && { hasOlder: data.hasOlder }),
        });
        findSent(data);
      } else its.isLost = true;
      if (isOlder && !isMore) speak(data && !(data.isLost && data.messages.length === 0) ? counted(data.messages.length, 'older message') : leadUnread());
      render();
      if (isMore || its.wantsOlder) followLead();
      else leadTimer = setTimeout(followLead, AGAIN);
    });
  }

  /** How long a message may be away from the conversation: after the lead came to rest, or in all where no state is known. */
  const SEEN_IN = 60_000;
  const SEEN_IN_ALL = 600_000;
  /** Lets go of each sent message that the conversation has now, and says of one that should be there by now that it is not. */
  function findSent({ state }) {
    const { sent, talk, drafts, notes } = ui;
    talk.claimed ??= new Set();
    for (const one of [...sent]) {
      const found = talk.messages.find(({ mark, at, from, text }) => from !== 'lead' && text === one.shown && !(at < one.at) && !talk.claimed.has(mark));
      if (found) {
        talk.claimed.add(found.mark);
        sent.splice(sent.indexOf(one), 1);
        if (one.isUnsure) {
          notes.delete(LEAD_PLACE);
          if (drafts.get(LEADS_CHAT) === one.draft) drafts.delete(LEADS_CHAT);
        }
        continue;
      }
      if (state !== 'idle') one.restedAt = undefined;
      else one.restedAt ??= Date.now();
      const isLate = state === undefined ? Date.now() - one.sentAt >= SEEN_IN_ALL : Date.now() - one.restedAt >= SEEN_IN;
      if (!isLate || one.isUnsure || one.isLate) continue;
      one.isLate = true;
      speak(notSeen());
    }
  }

  const LEAD_PLACE = `chat ${LEADS_CHAT}`;
  // Codex holds a message over its box until the lead's turn ends, and a person can take it away there.
  const notSeen = () => (leadApp() === 'Codex' ? "Not seen in the lead's chat yet. It may still wait over the box in Codex" : "Not seen in the lead's chat");
  /** Why a message stayed in the box, by what the service answered. */
  const UNSENT = {
    unheard: 'Not sent. The lead did not answer. Open its chat in Claude Code, then press Send again. Your text stays in the box.',
    silent: 'The app did not answer. Look above before you send this again.',
    refused: 'Not sent. The app did not take the message. Your text stays in the box. Press Send again, or write it in Claude Code.',
    long: 'Not sent. The message is too long. Shorten it, or send it in parts. Your text stays in the box.',
    // Claude Code takes a text that starts so for a command, and a mod may start none.
    slash: 'Not sent. The app takes no message from here that starts with a slash. Put a word before it. Your text stays in the box.',
    unready: "Not sent. The lead is not ready. Press Send again in a moment. Your text stays in the box.",
    old: "Not sent. The lead's chat in Claude Code runs an older grimoire. Update grimoire, then open that chat again. Your text stays in the box.",
  };
  const UNSENT_IN_CODEX = {
    ...UNSENT,
    unheard: "Not sent. Codex takes a message only while the Brigade panel is open beside the lead's chat. Open it there and send its first sentence if it asks for that. Then press Send again. Your text stays in the box.",
    silent: 'The app did not answer. Look above and in Codex before you send this again.',
    refused: 'Not sent. The app did not take the message. Your text stays in the box. Press Send again, or write it in Codex.',
  };
  const UNSENT_IN_ANTIGRAVITY = {
    ...UNSENT,
    unheard: "Not sent. Antigravity takes a message only while the Brigade panel is open beside the lead's chat. Open it there, then press Send again. Your text stays in the box.",
    silent: 'The app did not answer. Look above and in Antigravity before you send this again.',
    refused: 'Not sent. The app did not take the message. Your text stays in the box. Press Send again, or write it in Antigravity.',
  };
  /** As the service takes it: with no control character but the line break. */
  const sendable = text => text.replace(/\r\n?|[\u2028\u2029]/g, '\n').replaceAll('\t', '    ').replace(/[^\P{Cc}\n]/gu, '');

  async function sendToLead() {
    const { drafts, sent, busy, notes, talk } = ui;
    const draft = drafts.get(LEADS_CHAT) ?? '';
    const text = sendable(draft);
    if (text.trim() === '' || isWaiting(LEAD_PLACE)) return;
    const of = ui;
    const app = leadApp();
    const isInClaude = app === 'Claude Code';
    notes.delete(LEAD_PLACE);
    // A tab grew to four spaces, so the box's own limit does not hold this one.
    if (text.length > MAX_TEXT) {
      note(LEAD_PLACE, UNSENT.long, { stays: true, tone: 'warn', notes });
      return void render();
    }
    // A message with no answer may have gone out. Only the newest such one is kept, since this send repeats or replaces it.
    for (const one of sent.filter(({ isUnsure }) => isUnsure)) sent.splice(sent.indexOf(one), 1);
    busy.set(LEAD_PLACE, { word: 'Sending', after: Infinity });
    render();
    const { data, refused, hasEnded: isOver } = await host.call('panel_write_lead', { lead: snap.activeLead, text });
    busy.delete(LEAD_PLACE);
    if (isOver) end();
    const answered = data?.how ?? (refused === undefined ? 'silent' : undefined);
    const how = (answered === 'refused' || answered === 'old') && isInClaude && !host.isPhone && text.trimStart().startsWith('/') ? 'slash' : answered;
    if (how === 'taken' || how === 'silent') {
      // With no answer there is no send time, so only a message newer than the last one shown can be it.
      const { shown = text.trim(), at = (talk.messages.at(-1)?.at ?? 0) + 1 } = data ?? {};
      sent.push({ n: ++uids, text, draft, shown, at, sentAt: Date.now(), isUnsure: how === 'silent' });
    }
    if (how === 'taken') {
      // Words typed since then stay.
      if (drafts.get(LEADS_CHAT) === draft) drafts.delete(LEADS_CHAT);
    } else note(LEAD_PLACE, ({ Codex: UNSENT_IN_CODEX, Antigravity: UNSENT_IN_ANTIGRAVITY }[app] ?? UNSENT)[how] ?? refused, { stays: true, tone: 'warn', notes });
    if (of !== ui || hasEnded) return;
    if (how === 'taken') {
      speak(isInClaude ? 'Sent to the lead' : `Sent to ${app}`);
      chatEnd = true;
    }
    wanted = 'chat-box';
    render();
    followLead();
  }

  /** Puts words in the box of the lead's chat, before what is typed there. */
  function putInBox(text) {
    const typed = ui.drafts.get(LEADS_CHAT) ?? '';
    ui.drafts.set(LEADS_CHAT, typed.trim() === '' ? text : `${text}\n\n${typed}`);
    wanted = 'chat-box';
    render();
  }
  /** Opens the lead's chat with a line in the box that did not go out. */
  function writeInChat(line) {
    ui.question = undefined;
    openChatOf(LEADS_CHAT);
    putInBox(line);
  }

  let keptPlace;
  /** Keeps the message at the top where it stands at the next drawing, in which older ones come in over it. */
  function keepPlace() {
    const box = chatScroller();
    const top = box && root.querySelector('.conversation li');
    if (!top) return;
    const before = top.offsetTop - box.scrollTop;
    chatEnd = false;
    keptPlace = () => {
      const at = box.scrollTop;
      box.scrollTop = top.offsetTop - before;
      return box.scrollTop !== at;
    };
  }

  function drop() {
    ui = fresh();
    snap = mic = undefined;
    isOther = false;
    texts.clear();
    kept.clear();
    still.clear();
  }

  function stopWakes() {
    wakeRun++;
    wakeLoopOn = false;
    clearTimeout(wakeTimer);
    wakeTimer = undefined;
    wakeCancel?.();
    wakeCancel = undefined;
  }

  let moves = 0;
  // The code of the sentence the owner sent here.
  let vouched;
  /** The page now knows where it stands, or stands elsewhere. What it held goes: a page in the chat stays there (R1). */
  function dock() {
    moves++;
    isDocked = host.isDocked();
    stopWakes();
    for (const timer of [nextLook, searchTimer]) clearTimeout(timer);
    drop();
    counts = waiting = refusal = undefined;
    isUnanswered = false;
    misses = 0;
    askedAt = Date.now();
    unsaid.length = 0;
    live.textContent = '';
    render();
    if (isDocked) refresh();
    else count();
  }

  async function count() {
    const mine = moves;
    const { data, refused } = await host.call('panel_snapshot', { countsOnly: true });
    if (mine !== moves) return;
    refusal = refused;
    counts = data?.counts;
    waiting = data?.waiting;
    isUnanswered = !data && refused === undefined;
    countedAt = Date.now();
    render();
  }

  /** Draws an answer. `isSearched` says that its question named a search, so its decisions are the matches alone. */
  function take(answer, mine, isSearched) {
    // Only the snapshot's known fields are drawn. With no lead there is no snapshot, only the leads to pick from.
    const { view, failed = [] } = answer.activeLead ? checkView(answer) : { view: {} };
    isOther = view === undefined;
    if (isOther) {
      stopWakes();
      snap = undefined;
      return render();
    }
    const data = { ...answer, ...view, failed, isSearched };
    if (data.fallbackMode && lead === undefined && !mustPick && !isReading() && data.leads.length === 1) {
      lead = data.leads[0].lead;
      refresh();
      return;
    }
    if (snap?.activeLead && data.activeLead !== snap.activeLead) {
      stopWakes();
      ui = fresh();
    }
    const lost = snap?.startingLead?.state === 'open' && !data.activeLead && !data.startingLead && Date.now() - snapAt < START_SHOWN_MS;
    if (lost) note('starting', 'Brigade started again, so that window does not lead. Press Make lead beside it in the list, then tell it what to lead.', { stays: true, tone: 'warn' });
    else if (data.startingLead) {
      ui.notes.delete('starting');
      // A window came after the press that gave the command. One that was open before says nothing of it.
      if (data.startingLead.window !== startByHand?.after) startByHand = undefined;
      if (data.startingLead.state !== snap?.startingLead?.state) speak(START_SAYS[data.startingLead.state]);
    }
    listedAt = data.activeLead || !data.otherChats?.length ? undefined : (listedAt ?? Date.now());
    // It was asked before the mic was closed.
    if (mine <= micEndedAt) data.mic = undefined;
    mic = data.mic ?? undefined;

    const before = snap?.activeLead === data.activeLead ? snap : undefined;
    for (const { chat, ask } of data.otherChats ?? []) if (ASK_SAYS[ask] && before?.otherChats?.some(one => one.chat === chat && one.ask !== ask)) speak(ASK_SAYS[ask]);
    for (const one of data.leads ?? []) if (before?.otherChats?.some(({ chat, ask }) => ask && chat === one.lead)) speak(`${chatLines(one).title} leads now`);
    // A chat that left the list: what came of a press there goes at once when it leads now, and else after its time.
    for (const [place, one] of data.otherChats ? ui.notes : []) {
      const chat = place.startsWith('lead ') && place.slice(5);
      if (!chat || data.otherChats.some(other => other.chat === chat)) continue;
      if (data.leads.some(({ lead }) => lead === chat)) ui.notes.delete(place);
      else one.until = Math.min(one.until, one.at + SHOWN_FOR);
    }
    // A pull request with no session (an empty card title) is drawn until it has ended; its row stays for the lead's view.
    const drawn = rows => rows.filter(({ cardTitle }) => cardTitle !== '');
    const pullRequests = data.pullRequests && { ...data.pullRequests, merged: drawn(data.pullRequests.merged), closed: drawn(data.pullRequests.closed) };
    snap = { ...data, pullRequests, cards: recognise(data.cards.filter(({ word }) => word !== undefined), layersOf(pullRequests)) };
    snapAt = Date.now();

    if (turned?.after < mine) turned = undefined;
    for (const [place, { after }] of ui.busy) if (after < mine) ui.busy.delete(place);
    // The service keeps what is dismissed, for every page of this lead (C48). An answer to a question asked before a press here was kept says nothing of it.
    if (data.dismissed && ui.dismissing.calls === 0 && ui.dismissing.after < mine) {
      ui.dismissed = new Set(snap.cards.filter(({ title, member }) => data.dismissed.some(one => one.title === title && one.member === member?.id)).map(({ uid }) => uid));
    }
    const waits = [...snap.requests, ...entries().filter(({ isKept }) => isKept !== false)];
    const ids = new Set([...waits, ...rejoins()].map(({ id }) => id));
    for (const kept of [ui.loaded, texts]) for (const id of kept.keys()) if (!ids.has(id)) kept.delete(id);
    // An input that this page had whole stays, also once the view is over its size and brings less of it.
    const had = new Map([...(before?.requests ?? []), ...(before?.ownerList ?? [])].map(({ id, input, fullLength }) => [id, input?.length >= fullLength ? input : undefined]));
    for (const { id, input } of waits) if (!ui.loaded.has(id) && had.get(id)?.length > input.length) ui.loaded.set(id, had.get(id));
    if (before) for (const { id, name } of snap.requests) if (!before.requests.some(one => one.id === id)) speak(`${name} asks for permission`);
    if (before) for (const { id, name } of rejoins()) if (!(before.rejoins ?? []).some(one => one.id === id)) speak(`A session asks to rejoin as ${name}`);

    const head = snap.decisions?.toReview?.entry;
    // All were skipped, so the service began again (D7).
    if (ui.skipped.includes(head?.key)) ui.skipped = [];
    if (ui.reviewed !== undefined && !ui.busy.has('review')) {
      if (head && head.key !== ui.reviewed) {
        isAtNewHead = true;
        speak(`Next: ${head.question || head.pick}`);
      }
      ui.reviewed = undefined;
    }
    closeOldQuestion();

    const last = unsure.get(snap.activeLead);
    if (last && last.after < mine) {
      unsure.delete(snap.activeLead);
      if (snap.autonomy.level < last.level) tell(snap.activeLead, last.level, snap.autonomy.level);
    }
    render();
    if (host.trail) {
      isTrailed = true;
      // The page itself knows where each view was.
      host.trail.scrollRestoration = 'manual';
      mark('over');
    }
    readWritten();
    if (!ui.talk.isAsked) followLead();
    if (!canWake()) stopWakes();
    else if (!wakeLoopOn) void runWakes();
  }

  // A list that has stood for a while is being read, so a chat that starts to lead opens nothing by itself there. After a start
  // of the service the chats can come before the leads, hence the while.
  // Since when the list of leads and other chats is up.
  let listedAt;
  const isReading = () => staysOnList || (listedAt !== undefined && Date.now() - listedAt >= LOOKS_FOR);

  function end() {
    hasEnded = true;
    clearTimeout(nextLook);
    stopWakes();
    speak(host.words.end.title);
    render();
  }

  /** Forgets the chosen lead and what was done with it, but for what `keep` keeps (L4, L5). */
  function change() {
    keep();
    lead = undefined;
    mustPick = true;
    ui = fresh();
    snap &&= { ...snap, activeLead: null, cards: [], requests: [] };
    render();
    refresh();
  }

  function choose(id, { view = 'sessions', chat } = {}) {
    keep();
    lead = id;
    ui = { ...fresh(), ...kept.get(id), view, chat: chat ?? undefined };
    chatEnd = ui.chat !== undefined;
    snap = undefined;
    askedAt = Date.now();
    render();
    refresh();
    mark('back');
  }

  /** Keeps for the lead on the page what waits for it alone. `known` gives its cards the ids that the rest names. */
  function keep() {
    const { drafts, goal, known, busy, notes, sent } = ui;
    if (lead !== undefined) kept.set(lead, { drafts, goal, known, busy, notes, sent, title: titleOf(lead) ?? kept.get(lead)?.title ?? `chat ${shortOf(lead)}` });
  }

  // --- the places in a browser's history: a lead, a tab and an open chat (B8) ---

  // An entry holds its `place`, the place `before` it was made, and its number `at`. The open list of leads has one until a
  // lead is chosen, which takes it over. On back and forward the browser is at the entry already, so the `mark` in `go`,
  // `choose` and the rest finds the same place there and writes nothing.

  // From the first answer on, and never in an app, whose history is its own.
  let isTrailed = false;
  let trailAt = host.trail?.state?.at ?? 0;
  // The furthest entry this page knows of.
  let trailTop = trailAt;
  // Whether the page itself has asked to go back, and is not there yet.
  let isGoingBack = false;

  const placeNow = () => ({ lead: lead ?? null, view: ui.view, chat: (snap ? (isLeadOpen() ? LEADS_CHAT : chatCard()?.member.id) : ui.chat) ?? null });
  const isSame = (one, other) => ['lead', 'view', 'chat'].every(part => one?.[part] === other?.[part]);

  /**
   * Writes down the place the page shows, once it is another: in a `new` entry, or `over` the one it is at. `back` goes
   * back when the place before is this one, and else writes over, so what was just closed does not come back at the next press.
   */
  function mark(how) {
    if (!isTrailed || isGoingBack) return;
    const place = placeNow();
    const { state } = host.trail;
    if (isSame(state?.place, place)) return;
    if (how === 'back' && isSame(state?.before, place)) {
      isGoingBack = true;
      host.trail.back();
    } else if (how === 'new' && state?.place) {
      trailTop = ++trailAt;
      host.trail.pushState({ place, before: state.place, at: trailAt }, '');
    } else host.trail.replaceState({ ...state, place, at: trailAt }, '');
  }

  /** Whether a place is still there, and is not the one that the page shows. */
  function canGo(place) {
    if (!place || hasEnded || isSame(place, placeNow())) return false;
    if (place.lead === null || !snap) return true;
    if (place.lead !== lead) return snap.leads.some(one => one.lead === place.lead);
    if (place.chat === LEADS_CHAT) return snap.canReadLead === true;
    return place.chat === null || snap.cards.some(({ member }) => member?.id === place.chat);
  }

  function goTo({ lead: id, view, chat }) {
    if (id === null) return change();
    if (id !== lead) return choose(id, { view, chat });
    if (chat === null && !(snap && isTalking())) return go(view);
    ui.view = view;
    if (chat === null) closeChat();
    else openChatOf(chat);
  }

  window.addEventListener('popstate', ({ state }) => {
    if (!host.trail) return;
    const at = state?.at ?? 0;
    const by = at < trailAt ? -1 : 1;
    trailAt = at;
    trailTop = Math.max(trailTop, at);
    // The page is still signing in, and takes its place from the history after that.
    if (isDocked === undefined) return;
    if (isGoingBack) {
      isGoingBack = false;
      // The owner may have gone on meanwhile.
      mark('new');
    } else if (canGo(state?.place)) goTo(state.place);
    // Gone, or the same as shown, so on to the next one that way.
    else if (by < 0 ? at > 0 : at < trailTop) host.trail.go(by);
    // Skipping never leaves the page.
    else mark('over');
  });

  /** The lead a press names: the chosen one. In Claude's chat a cleared chat leads anew, so there it is the one the page drew. */
  const leadPressed = () => lead ?? (host.app === 'claude-code' ? snap?.activeLead : undefined);
  /**
   * One press that calls the service. Its control stays off until what it did is drawn (X7, D7).
   * Answers `answeredAt`, the newest question to the service when the answer came.
   */
  async function press(place, word, tool, inputs, taken) {
    if (isWaiting(place)) return {};
    const of = ui;
    const old = ui.notes.get(place);
    if (old) old.until = old.at + SHOWN_FOR;
    ui.busy.set(place, { word, after: Infinity });
    render();
    const pressedFor = leadPressed();
    const { data, refused, hasEnded: isOver } = await host.call(tool, !pressedFor || tool === 'panel_mic_command' ? inputs : { ...inputs, lead: pressedFor });
    const answeredAt = turn;
    if (isOver) end();
    if (hasEnded) return { data, answeredAt };
    // Once the owner has left the lead, `taken` has nothing to change on the page. Its marks and notes are kept (L4).
    if (data) of === ui && taken?.(data);
    else note(place, refused ?? NO_ANSWER, { stays: tool !== 'panel_mic_command', tone: 'warn', notes: of.notes });
    if (refused) of.busy.delete(place);
    else of.busy.set(place, { word, after: answeredAt });
    if (of.busy !== ui.busy) return { data, answeredAt };
    render();
    refresh();
    return { data, answeredAt };
  }

  const isStale = () => misses >= 2;
  const isBusy = place => ui.busy.has(place);
  const isWaiting = place => isStale() || isBusy(place);
  const staleWords = () => `Last updated at ${clock(snapAt)}. The service does not answer. The panel keeps trying.${host.words.lost ? ` ${host.words.lost}` : ''}`;

  // --- the questions that the panel asks before it acts (Q1, C9, D8) ---

  function ask(question) {
    ui.question = question;
    show(`question-${question.uid ?? question.kind}`);
  }
  function closeQuestion() {
    const { opener } = ui.question;
    ui.question = undefined;
    show(opener);
  }

  /** Closes the open question when what it asks about has changed. */
  function closeOldQuestion() {
    const asked = ui.question;
    if (!asked || asked.isSending) return;
    if (asked.kind === 'all') {
      if (isBusy('all') || snap.decisions?.markAllDigest === asked.digest) return;
      ui.question = undefined;
      return note('all', 'The list changed, so nothing was marked.', { tone: 'warn' });
    }
    const card = snap.cards.find(({ uid }) => uid === asked.uid);
    if (asked.kind === 'terminal' || asked.kind === 'take_back') {
      if (card?.member?.id !== asked.member || !card.member.acts.includes(asked.kind)) ui.question = undefined;
      return;
    }
    if (asked.kind === 'stop') {
      // Another member makes it another card.
      if (!card?.member?.isLive) ui.question = undefined;
      return;
    }
    if (card?.quickAction?.quickDigest === asked.digest) return;
    ui.question = undefined;
    // A line that the app never answered may have gone out.
    const text = asked.failed === 'silent' ? 'The card changed.' : 'The card changed, so nothing was sent.';
    note(`card ${asked.uid}`, text, { tone: 'warn' });
    if (card?.look.group !== asked.group) leaves(asked.group, asked.uid, asked.index, text);
  }

  const CANNOT_SEND = {
    never: "The panel can't send from here. Copy this into the lead's chat:",
    refused: "The app did not take the message. Copy the line and send it in the lead's chat.",
    silent: "The app did not answer. Look in the lead's chat before you send this again.",
    unheard: "Nothing beside the lead's chat took this, so it was not sent. Copy the line and send it there.",
  };
  // The same where the lead's chat is on the page.
  const CANNOT_SEND_HERE = {
    ...CANNOT_SEND,
    refused: 'The app did not take the message. Press Chat to put it in the box there, then press Send.',
    silent: 'The app did not answer. Press Chat and look there before you send this again.',
    unheard: "The lead's chat did not answer, so this was not sent. Press Chat to put it in the box there, then press Send.",
  };
  const whyUnsent = how => (how === 'unheard' && snap.canReadLead && leadApp() !== 'Claude Code'
    ? `Nothing beside the lead's chat took this, so it was not sent. Open the Brigade panel beside that chat in ${leadApp()}. Then press Chat to put it in the box there, and press Send.`
    : (snap.canReadLead ? CANNOT_SEND_HERE : CANNOT_SEND)[how]);
  // The lead's queue comes in here; with a sentence, once the owner sent it.
  const codeOf = sentence => /\[brigade ([a-z0-9]+)\]/.exec(sentence ?? '')?.[1];
  const isVouched = () => vouched !== undefined && vouched === codeOf(snap?.sentence);
  // Before a lead's first answer nobody knows whether the app named a conversation.
  const canSend = () => snap !== undefined && host.canSend(snap.fallbackMode !== false, isVouched());
  /** One line to a lead's chat as the owner's words. In Codex it says so, under the code that the owner vouched for. */
  async function say(line, lead) {
    manualSeq++;
    manualSending++;
    try {
      return await host.send(`${snap.linePrefix ?? ''}${line}`, undefined, lead);
    } finally {
      manualSending--;
    }
  }
  const canDeliver = () => snap?.fallbackMode === false && host.canDeliver(isVouched());
  const canWake = () => Boolean(isDocked && !hasEnded && snap?.activeLead && snap.canWake === true && canDeliver());

  const sleepWake = (ms, mine) => new Promise(done => {
    clearTimeout(wakeTimer);
    wakeCancel = () => {
      wakeCancel = undefined;
      done(false);
    };
    wakeTimer = setTimeout(() => {
      wakeTimer = undefined;
      wakeCancel = undefined;
      done(mine === wakeRun);
    }, ms);
  });

  let wakeDelivering = Promise.resolve();
  // The lines that wait here for the one before them. The voice room may take one back.
  const wakesHeld = new Set();
  async function deliverWake(wake, mine, of) {
    const isKept = wakesHeld.delete(wake.id);
    if (!isKept || mine !== wakeRun || of !== ui || hasEnded) return;
    const seqBefore = manualSeq;
    let how;
    if (manualSending > 0) {
      how = 'deferred';
    } else {
      const sent = await host.send(wake.text, lateHow => {
        if (mine !== wakeRun || of !== ui || hasEnded) return;
        if (lateHow === 'taken' && lastSilentWake === wake.id) {
          lastSilentWake = undefined;
          ui.notes.delete('wake');
          render();
        }
      });
      if (mine !== wakeRun || of !== ui || hasEnded) return;
      how = sent === 'refused' && manualSeq !== seqBefore ? 'deferred' : sent;
    }
    if (how === 'taken') {
      lastSilentWake = undefined;
      if (ui.notes.delete('wake')) render();
    } else if (how === 'silent') {
      lastSilentWake = wake.id;
      note('wake', "A wake note got no answer from the app. Look in the lead's chat to see if it arrived.", { stays: true, tone: 'warn' });
      render();
    }
    const ack = await host.call('panel_wake_sent', { id: wake.id, how }, true);
    if (ack.hasEnded) end();
    else if (ack.refused !== undefined) stopWakes();
  }

  async function runWakes() {
    const mine = ++wakeRun;
    const of = ui;
    wakeLoopOn = true;
    try {
      let openWakeAt = Date.now();
      let open = host.call('panel_next_wake', {}, true);
      while (mine === wakeRun && of === ui && canWake()) {
        const { data, refused, hasEnded: isOver } = await open;
        if (isOver) { end(); break; }
        if (mine !== wakeRun || of !== ui || !canWake()) break;
        if (refused !== undefined) break;
        for (const id of data?.drop ?? []) wakesHeld.delete(id);
        const wake = data?.wake;
        if (!wake) {
          const waitMs = Math.max(0, WAKE_FLOOR_MS - (Date.now() - openWakeAt));
          if (waitMs > 0 && !await sleepWake(waitMs, mine)) break;
        }
        openWakeAt = Date.now();
        open = host.call('panel_next_wake', {}, true);
        if (wake) {
          wakesHeld.add(wake.id);
          const run = () => deliverWake(wake, mine, of);
          wakeDelivering = wakeDelivering.then(run, run);
        }
      }
    } finally {
      if (mine === wakeRun) wakeLoopOn = false;
    }
  }

  async function sendLine() {
    const of = ui;
    const asked = ui.question;
    asked.isSending = true;
    render();
    const sent = await say(asked.line, snap.activeLead);
    asked.isSending = false;
    if (of !== ui) return;
    if (sent === 'taken') {
      ui.question = undefined;
      note(`card ${asked.uid}`, 'Sent to the lead.', { isForChat: true });
    } else if (sent === 'waiting') {
      ui.question = undefined;
      note(`card ${asked.uid}`, 'The lead is in the middle of a step. This goes into its chat when the step ends, so do not send it again.', { isForChat: true });
    } else {
      asked.failed = sent;
      speak(whyUnsent(sent));
      closeOldQuestion();
    }
    render();
  }

  // --- the level (A2 to A7) ---

  const levelLine = level => `Autonomy level is now ${LEVEL_NAMES[level]}. Call read_autonomy before continuing.`;

  async function setLevel(level, goal) {
    if (isWaiting('level')) return;
    const of = snap.activeLead;
    const was = snap.autonomy;
    ui.notes.delete('raised');
    const { data, answeredAt } = await press('level', undefined, 'panel_set_autonomy', { level, ...(goal ? { goal } : {}) }, set => {
      ui.goal = undefined;
      snap.autonomy = { level: set.level, setAt: set.setAt, goal: set.goal };
      if (level === 3) wanted = 'level-3';
      if (set.level > set.previousLevel || (set.level === set.previousLevel && set.goal !== was.goal)) note('raised', `The lead sees this at its next step. If it is idle, ${snap.canReadLead ? 'press Chat and write to it' : 'write to it in its chat'}.`);
    });
    if (hasEnded) return;
    // The owner may have left this lead meanwhile, and be back. A goal typed since then stays.
    if (data) for (const its of [kept.get(of), lead === of && ui]) if (its && its.goal?.trim() === goal) its.goal = undefined;
    if (!data) {
      unsure.set(of, { level: was.level, after: answeredAt });
      return;
    }
    if (data.level >= untold.get(of)) untold.delete(of);
    if (notice?.of === of && data.level >= notice.before) notice = undefined;
    if (data.level < data.previousLevel) tell(of, data.previousLevel, data.level);
    render();
  }

  // The newest one that the app has not answered.
  let notice;
  /** Tells a lead that its level fell, and puts up the warning when that fails. */
  async function tell(of, before, level) {
    // What an earlier notice left open still counts: the lead may not have heard of that fall either.
    const open = notice?.of === of ? notice.before : 0;
    const mine = (notice = { of, before: Math.max(before, untold.get(of) ?? 0, open) });
    const sent = canSend() ? await say(levelLine(level), of) : 'never';
    // The level fell again, and that notice decides, or it is back where it was.
    if (mine !== notice) return;
    notice = undefined;
    if (sent === 'taken' || sent === 'waiting') untold.delete(of);
    else {
      untold.set(of, mine.before);
      speak(`The level is ${LEVEL_NAMES[level]}, but the lead was not told.`);
    }
    render();
  }

  // --- after a drawing: the focus, the place on the page, and the half second ---

  // The id of what gets the focus next.
  let wanted;
  let isAtNewHead = false;
  const show = id => {
    wanted = id;
    render();
  };

  // Each request's buttons: where they stand on the page, and since when (P3).
  const still = new Map();
  function standing() {
    const places = new Map();
    // A lower foot uncovers buttons that did not move.
    const foot = root.querySelector('footer')?.offsetHeight;
    for (const node of root.querySelectorAll('[data-request]')) {
      const { left, top } = node.getBoundingClientRect();
      const id = node.getAttribute('data-request');
      const { seen = '', page = `${foot}` } = places.get(id) ?? {};
      places.set(id, { seen: `${seen} ${Math.round(left)},${Math.round(top)}`, page: `${page} ${Math.round(left + scrollX)},${Math.round(top + scrollY + (node.closest('.chat-view')?.scrollTop ?? 0))}` });
    }
    return places;
  }
  const isStill = id => {
    const since = still.get(id)?.since;
    return since !== undefined && !isAhead(since + HALF_SECOND);
  };
  /** Starts the half second again for buttons that this drawing made or moved. */
  function watch(before) {
    const after = standing();
    let hasMoved = false;
    for (const id of still.keys()) if (!after.has(id)) still.delete(id);
    for (const [id, { seen, page }] of after) {
      if (still.get(id)?.page === page && before.get(id)?.seen === seen) continue;
      still.set(id, { page, since: Date.now() });
      hasMoved = true;
    }
    return hasMoved;
  }

  // The chat opens at its newest message, and stays there while the owner has not scrolled away (M3).
  // Whether it stands at its end, so that a drawing keeps it there.
  let chatEnd = false;
  /** Whether a part has left the page, also while it is still seen going (X6). */
  const isGone = node => !node.isConnected || node.closest('[data-ghost]') !== null;
  const firstIn = (part, look) => [...part.querySelectorAll(look)].find(node => !isGone(node));
  /** What the open chat scrolls in: its own column in the wide page, else the page. */
  const chatScroller = () => (firstIn(root, '.chat') ? firstIn(root, '.chat-view') ?? document.scrollingElement : undefined);
  // As scrolled, and not as measured before a drawing: a growing box or message has moved the end by then.
  window.addEventListener('scroll', () => {
    const box = chatScroller();
    if (box) chatEnd = box.scrollHeight - box.clientHeight - box.scrollTop < 8;
  }, true);
  /** Goes to the open chat's end. Says whether that moved it. */
  function toChatEnd() {
    const box = chatScroller();
    if (!box) return false;
    const at = box.scrollTop;
    box.scrollTop = box.scrollHeight;
    return box.scrollTop !== at;
  }
  /** Gives the message box the height of its text, where the style sheet's `field-sizing` cannot. */
  const canFit = globalThis.CSS?.supports?.('field-sizing', 'content') !== false;
  function fitBox() {
    const box = canFit ? undefined : document.getElementById('chat-box');
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight}px`;
  }

  function draw() {
    now = Date.now();
    wakeAt = Infinity;
    reading = [];
    for (const [place, { until }] of ui.notes) if (until !== Infinity && !isAhead(until)) ui.notes.delete(place);
    ui.left = ui.left.filter(({ until }) => isAhead(until));
    fill(root, page());
    const waits = !hasEnded && snap?.activeLead ? waitingOnYou() : 0;
    document.title = waits > 0 ? `(${waits}) Brigade` : 'Brigade';
  }

  function render() {
    clearTimeout(alarm);
    const focused = document.activeElement;
    const group = focused?.closest('section');
    const before = standing();
    motion?.before();
    draw();
    fitBox();
    for (const [name, part] of [['--head', 'header'], ['--foot', 'footer']]) document.documentElement.style.setProperty(name, `${root.querySelector(part)?.offsetHeight ?? 0}px`);
    if (watch(before)) draw();
    if (reading.some(({ id }) => !watched.has(id))) refresh();

    const target = wanted === undefined ? undefined : document.getElementById(wanted);
    wanted = undefined;
    const at = scrollY;
    if (target) {
      target.focus({ preventScroll: true });
      // The chat's line and its box are always in sight.
      // Rule F8 of the design.
      if (!target.closest('.chat-head') && !target.closest('.chat-box')) (target.closest('li') ?? target).scrollIntoView({ block: 'nearest' });
    } else if (focused && focused !== document.body && isGone(focused)) {
      // Rule X3 of the design.
      firstIn(group && !isGone(group) ? group : root, 'h3, h2')?.focus({ preventScroll: true });
    }
    const head = isAtNewHead && document.getElementById('head');
    isAtNewHead = false;
    if (head && head.getBoundingClientRect().top < (root.querySelector('header')?.offsetHeight ?? 0)) head.scrollIntoView({ block: 'start' });
    const hasChatMoved = chatEnd ? toChatEnd() : keptPlace?.();
    keptPlace = undefined;
    if ((scrollY !== at || hasChatMoved) && still.size > 0) {
      // The page moved without the owner's scrolling.
      still.clear();
      wakeAt = now;
    }
    motion?.after();
    if (wakeAt < Infinity) alarm = setTimeout(render, Math.max(wakeAt - Date.now(), 16));
  }

  // --- small parts ---

  const ring = 'M8 2a6 6 0 1 0 0 12a6 6 0 1 0 0-12';
  const dot = (x, y) => `M${x} ${y - 1.5}a1.5 1.5 0 1 0 0 3a1.5 1.5 0 1 0 0-3`;
  const ICONS = {
    option: ring, picked: `${ring}M5.5 8.2l1.8 1.8l3.4-3.8`,
    working: 'M1.8 8.5h2.7l2-5l3 9.5l1.9-4.5h2.8', [IN_TERMINAL]: 'M2.2 3.2h11.6v9.6h-11.6zM4.8 6.2l2 1.8l-2 1.8M8.6 9.8h2.6', idle: 'M13.2 9.6a5.6 5.6 0 1 1-6.8-6.8a4.6 4.6 0 0 0 6.8 6.8z', done: 'M3 8.6l3.3 3.4l6.7-7.6', stopped: 'M4.2 4.2h7.6v7.6h-7.6z', lost: 'M8 3v6M8 12.4v.1',
    context: 'M2.5 5.3l5.5-2.8l5.5 2.8l-5.5 2.8zM2.5 8.2l5.5 2.8l5.5-2.8M2.5 11l5.5 2.8l5.5-2.8',
    cache: 'M6.4 9.3v-5.2a1.6 1.6 0 0 1 3.2 0v5.2a2.9 2.9 0 1 1-3.2 0zM8 7.2v4.3',
    burn: 'M8.2 1.8c.4 2.6 4 4.2 4 7.7a4.2 4.2 0 0 1-8.4 0c0-1.6.8-2.7 1.6-3.4c.2 1.2.7 1.8 1.4 1.9c.6-1.6.1-4.2 1.4-6.2z',
    hours: 'M4 2.2h8M4 13.8h8M5 2.2c0 3.6 6 4.2 6 5.8s-6 2.2-6 5.8M11 2.2c0 3.6-6 4.2-6 5.8s6 2.2 6 5.8',
    week: 'M2.8 4h10.4v9.5h-10.4zM2.8 7h10.4M5.6 2.2v2.6M10.4 2.2v2.6',
    warning: 'M8 2.5l6 11h-12zM8 6.5v3M8 11.6v.1',
    stack: 'M4.5 2.5h7v3h-7zM3 7h7v3h-7zM6 11.5h7v3h-7z',
    open: `${dot(4.5, 4)}${dot(4.5, 12)}${dot(11.5, 12)}M4.5 5.5v5M11.5 10.5v-4a2 2 0 0 0-2-2h-2M9 3l-1.5 1.5l1.5 1.5`,
    merged: `${dot(4.5, 4)}${dot(4.5, 12)}${dot(11.5, 9)}M4.5 5.5v5M4.5 5.5c0 2.5 2.5 3.5 5.5 3.5`,
    closed: `${dot(4.5, 4)}${dot(4.5, 12)}${dot(11.5, 12)}M4.5 5.5v5M11.5 10.5v-3M10 2.5l3 3M13 2.5l-3 3`,
    draft: `${dot(4.5, 4)}${dot(4.5, 12)}${dot(11.5, 12)}M4.5 5.5v5M11.5 3.5v.1M11.5 7v.1`,
    right: 'M6 4l4 4l-4 4', down: 'M4 6l4 4l4-4', search: 'M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9M10.5 10.5l3 3',
    flag: 'M4 14v-11.5h8l-2 3l2 3h-8', cross: 'M4 4l8 8M12 4l-8 8', left: 'M10 4l-4 4l4 4', up: 'M8 13v-10M3.5 7.5l4.5-4.5l4.5 4.5',
    eye: 'M1.5 8c1.8-3 4-4.5 6.5-4.5s4.7 1.5 6.5 4.5c-1.8 3-4 4.5-6.5 4.5s-4.7-1.5-6.5-4.5zM8 6a2 2 0 1 0 0 4a2 2 0 1 0 0-4',
    popout: 'M9.5 2.5h4v4M13.5 2.5l-6 6M12 9.5v3.5a.5.5 0 0 1-.5.5h-8.5a.5.5 0 0 1-.5-.5v-8.5a.5.5 0 0 1 .5-.5h3.5',
    // GRIM-415: the review marks. The owner's approval is a solid disc with its check cut out.
    owner: [['M8 1.8a6.2 6.2 0 1 0 0 12.4a6.2 6.2 0 1 0 0-12.4', 'solid'], ['M5.3 8.2l1.9 1.9l3.6-3.9', 'cut']],
    other: `${ring}M5.3 8.2l1.9 1.9l3.6-3.9`,
    changes: 'M3 2.75h7l3 3v7.5h-10zM8 5.5v4M6 7.5h4M6 11h4',
    commented: 'M2.75 3.25h10.5v7.5h-6.25l-3 2.5v-2.5h-1.25z',
    ask: `${ring}M6.2 6.4a1.8 1.8 0 1 1 2.6 1.6c-.6.3-.8.6-.8 1.2M8 11.3v.1`,
    back: 'M5.5 3l-3 3l3 3M2.5 6h7.25a3.5 3.5 0 0 1 0 7h-4.25',
    clean: 'M3 4.5h10M6.25 4.5v-2h3.5v2M4.25 4.5l.6 9h6.3l.6-9M6.9 7v4M9.1 7v4',
  };
  const icon = (name, look = '') => h('svg', { class: `icon ${look}`, viewBox: '0 0 16 16', 'aria-hidden': 'true' },
    Array.isArray(ICONS[name]) ? ICONS[name].map(([d, part]) => h('path', { d, class: part })) : h('path', { d: ICONS[name] }));

  /**
   * A button. One that is off keeps the focus and does nothing. What a `firm` one does cannot be
   * undone, so the second half of a double click never presses it.
   */
  const button = (label, act, { off = false, firm = false, look = 'button', key = label, ...props } = {}) =>
    h('button', {
      key, type: 'button', class: look, ...props, 'aria-disabled': off ? 'true' : undefined,
      onclick: ({ detail }) => {
        if (!off && !(firm && detail > 1)) act();
      },
    }, label);
  /** What a card's act looks like. */
  const ACT_ICONS = { chat: 'commented', ask: 'ask', merge: 'merged', cleanup: 'clean', open: 'popout', terminal: IN_TERMINAL, take_back: 'back', take_over: 'flag', stop: 'stopped', dismiss: 'cross' };
  /** The one or two words under an act's icon. Each stands in the act's full words. */
  const underIcon = words => ({ 'Ask lead': 'Ask', 'Open in terminal': 'Terminal' })[words] ?? words.replace(/^Open in .*/, 'Open');
  /** An act of an opened card: its icon with its short words under it, and a tooltip where the full words say more. While the press is on its way, `doing` stands in the words' place. */
  const actButton = (sign, words, act, { doing, look = 'button', key = sign, ...props }) =>
    button([icon(ACT_ICONS[sign]), h('span', { key: 'word' }, doing ?? underIcon(words))], act,
      { key, 'aria-label': doing ?? words, title: underIcon(words) === words ? undefined : words, ...props, look: `${look} act` });
  const noteAt = place => {
    const one = ui.notes.get(place);
    return one && h('p', { key: `note ${place}`, class: `note small any ${one.tone}` }, one.text, one.isForChat && snap?.canReadLead && !isLeadOpen() && [' ', button('Chat', () => openChatOf(LEADS_CHAT), { look: 'text-button inline', 'aria-label': 'Chat with the lead, where the answer shows' })]);
  };
  const small = (...kids) => h('p', { class: 'small soft any' }, kids);
  const facts = (...kids) => h('p', { class: 'facts small soft' }, kids.filter(Boolean).map(kid => (kid.tag ? kid : h('span', { class: 'any' }, kid))));
  const damaged = text => h('div', { key: 'damaged', class: 'notice bad' }, icon('warning'), h('p', { class: 'any' }, text));

  /** Asks the service to open a link in the default browser, which Claude Desktop's Browser pane does not (B6). `where` names the message it stands in. */
  const openFromPane = async (url, where) => (await host.call('panel_open_link', { lead, url, ...where })).data !== undefined;

  /** A link when its address may be opened, else plain text. An app or the service opens it, never the page itself, but in the default browser. */
  const linkIn = where => (place, url, look, ...kids) => {
    if (!host.isLink(url)) return h('span', { class: look }, kids);
    const openUrl = host.open ?? (snap?.inPane === true ? openFromPane : undefined);
    // A message's words can say less than its address carries (M3).
    const title = where && url;
    // Rule B6 of the design.
    if (!openUrl) return h('a', { class: look, href: url, title, target: '_blank', rel: 'noopener noreferrer' }, kids);
    const open = async event => {
      event.preventDefault();
      const of = ui;
      const isOpened = await openUrl(url, where);
      if (of !== ui || (isOpened && host.open)) return;
      // Windows keeps the browser behind the app, as the service that opens it is not in front (GRIM-574).
      if (isOpened) note(place, 'Opened in your browser.');
      // Rule E6 of the design.
      else note(place, url, { stays: true });
      render();
    };
    return h('a', { class: look, href: url, title, onclick: open, onauxclick: event => event.preventDefault() }, kids);
  };
  const link = linkIn();

  const pad = number => String(number).padStart(2, '0');
  const clock = time => `${pad(new Date(time).getHours())}:${pad(new Date(time).getMinutes())}`;
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const when = time => {
    const day = new Date(time);
    return day.toDateString() === new Date(now).toDateString() ? clock(time) : `${day.getDate()} ${MONTHS[day.getMonth()]} ${clock(time)}`;
  };
  const MINUTE = 60_000;
  const many = number => number.toLocaleString('en');
  const counted = (number, one) => `${many(number)} ${one}${number === 1 ? '' : 's'}`;

  /** A group: its heading with a count when it has one, a fold when it has one, and what is in it. */
  function group(id, title, count, { folds = false, isYours = false, beside, working, failed }, ...body) {
    const isShut = folds && ui.folded.has(id);
    // Working and idle also says how many of its rows work, when some do and some don't (GRIM-530), and how many failed.
    const some = (working > 0 && working < count ? ` · ${many(working)} working` : '') + (failed > 0 ? ` · ${many(failed)} failed` : '');
    const number = count !== undefined && h('span', { class: isYours && count > 0 ? 'count yours' : 'count' }, `${count}${some}`);
    const turnOver = () => {
      if (!ui.folded.delete(id)) ui.folded.add(id);
      render();
    };
    return h('section', { key: id },
      h('div', { class: 'group' },
        h('h3', { tabindex: '-1' }, folds ? h('button', { type: 'button', 'aria-expanded': String(!isShut), onclick: turnOver }, icon(isShut ? 'right' : 'down'), title, number) : [title, number]),
        !isShut && beside),
      !isShut && body);
  }

  /** The rows of a list, with the words that stand where one left (C9, P12). */
  function listed(list, rows, ids) {
    const all = [...rows];
    for (const { id, index, text, list: own } of ui.left) {
      if (own === list && !ids.includes(id)) all.splice(Math.min(index, all.length), 0, h('li', { key: `left ${id}`, class: 'small soft any' }, text));
    }
    return all.length > 0 && h('ul', { key: list, class: 'rows' }, all);
  }

  /**
   * **Select**, and the bar and the boxes that it brings (C11). `rows` are the ids that can be chosen,
   * and only they get a box. `some`, when given, is a quick pick: its words and the ids it chooses.
   */
  function chooser(id, rows, label, act, some) {
    const chosen = ui.chosen[id];
    const set = value => {
      ui.chosen[id] = value;
      render();
    };
    const picked = chosen ? rows.filter(row => chosen.has(row)) : [];
    return {
      beside: !chosen && rows.length > 0 && button('Select', () => set(new Set()), { look: 'text-button' }),
      bar: chosen && h('div', { key: 'bar', class: 'bar', role: 'group', 'aria-label': 'Chosen rows' },
        h('span', { class: 'grow' }, `${picked.length} chosen`),
        some && some.rows.length > 0 && some.rows.some(row => !chosen.has(row)) && button(some.label, () => set(new Set([...chosen, ...some.rows])), { key: 'some', look: 'text-button' }),
        button(picked.length > 0 ? `${label} ${picked.length}` : label, () => act(picked, () => set(undefined)), { key: 'act', off: picked.length === 0 || isBusy(id) || (id === 'flagged' && isStale()), look: 'button main' }),
        button('Cancel', () => set(undefined))),
      box: (row, name) => chosen && rows.includes(row) && h('input', {
        type: 'checkbox', class: 'box', checked: chosen.has(row), 'aria-label': `Choose ${name}`,
        onclick: () => {
          if (!chosen.delete(row)) chosen.add(row);
          render();
        },
      }),
    };
  }

  // --- a permission request (P1 to P13) ---

  // By request, as a long one is drawn with every answer.
  const texts = new Map();
  /** A member's own words, with each hidden character as a red box (P8). */
  function plainly(id, part, text, isCut = false) {
    const given = isCut ? text.replace(/[\uD800-\uDBFF]$/, '') : text;
    const kept = texts.get(id) ?? {};
    texts.set(id, kept);
    if (kept[part]?.given === given) return kept[part];
    const { count, kids } = showHidden(given);
    return (kept[part] = { given, count, node: h('span', { class: 'raw' }, kids) });
  }

  /** A held request, or with `isEntry` an entry of the owner's list, already denied (brigade-panel C23).
   *  Allow shows only where the service says it may (`canAllow`): never for an input cut when held
   *  or not kept since the service started again. */
  function request(one, index, isEntry = false, where = '') {
    const { id, name, fullLength } = one;
    const place = `request ${id}`;
    const loaded = ui.loaded.get(id);
    const input = loaded ?? one.input;
    // What this page has, whatever `detailLoaded` says (P6).
    const isWhole = input.length >= fullLength;
    const isLost = fullLength > MAX_KEPT || (loaded !== undefined && !isWhole) || one.isCut === true || (isEntry && one.isKept === false);
    // The view was over its size, so less of each input came than an Allow should go by.
    const isShortened = !isWhole && snap.header.omitted.some(({ at, why }) => at === (isEntry ? 'ownerList.input' : 'requests.input') && why === 'cap');
    const mayAllow = one.canAllow !== false && !isShortened;
    const [title, kind, body] = [plainly(id, 'title', one.title), plainly(id, 'kind', one.kind), plainly(id, 'input', input, !isWhole)];
    const hidden = title.count + kind.count + body.count;
    const isSet = isStill(id);
    const doing = ui.busy.get(place)?.word;

    const answer = (decision, word) => () => {
      // They moved after the last drawing.
      if (standing().get(id)?.page !== still.get(id)?.page) return render();
      if (isEntry) {
        return press(place, word, 'panel_answer_entry', { entry: id, decision }, () => {
          if (decision === 'leave') leaves('requests', id, index, `Left. ${name} is not told.`);
          else speak(`${name} has a one-time pass for this, for 24 hours.`);
        });
      }
      press(place, word, 'panel_answer_request', { request: id, decision }, () => {
        if (decision === 'deny') leaves('requests', id, index, `Denied. If ${name} goes idle, the lead can tell it what to do instead.`);
        else speak(`Allowed once for ${name}.`);
      });
    };
    const loadAll = () => press(place, 'Loading', 'panel_request_detail', { request: id }, data => {
      ui.loaded.set(id, data.input);
      wanted = `request-${id}`;
    });
    const [no, noWord, noing] = isEntry ? ['leave', 'Leave', 'Leaving'] : ['deny', 'Deny', 'Denying'];
    const deny = () => button(doing === noing ? doing : noWord, answer(no, noing), { key: no, off: !isSet || isWaiting(place), firm: true, 'aria-describedby': `${where}who-${id}` });
    const elsewhere = one.why === 'answered elsewhere or cancelled';
    const why = one.why === 'passed' ? 'The lead passed it to you; it was denied.' : elsewhere ? 'It was answered elsewhere, or its turn was cancelled.' : 'Nobody answered it in time; it was denied.';
    // An entry says first what became of it, so it never reads as a prompt still open.
    const heading = !isEntry ? `${name} asks for permission` : `${one.why === 'passed' ? 'Passed to you' : elsewhere ? 'Answered elsewhere or cancelled' : 'Timed out'}: ${name} asked for permission`;
    // The service keeps no title on disk, so an entry from before its restart has none.
    const isUntitled = isEntry && one.isKept === false;

    return h('li', { key: id, id: `${where}request-${id}`, class: 'request', tabindex: '-1' },
      h('div', { class: 'row' },
        h('h4', { id: `${where}who-${id}`, class: 'grow any' }, heading),
        loaded !== undefined && isWhole && h('span', { 'data-request': id }, deny())),
      h('p', { class: 'any' }, isUntitled ? h('span', { class: 'soft' }, 'Its title was not kept when the Brigade service started again.') : title.node, ' ', h('span', { class: 'soft small' }, '(', kind.node, ')')),
      isEntry && h('p', { key: 'why', class: 'small soft' }, why),
      isEntry && one.note && h('p', { key: 'note', class: 'small any' }, "The lead's note: ", plainly(id, 'note', one.note).node),
      h('div', { class: 'input' }, body.node, !isWhole && h('p', { class: 'cut' }, `The first ${many(input.length)} of ${many(fullLength)} characters.`)),
      hidden > 0 && h('p', { key: 'hidden', class: 'small bad' }, `${counted(hidden, 'hidden character')}, drawn in red where ${hidden === 1 ? 'it stands' : 'they stand'}.`),
      h('div', { key: 'buttons', class: 'row', 'data-request': id },
        !isLost && mayAllow && button(doing === 'Allowing' ? doing : isEntry ? 'Allow with a one-time pass' : 'Allow once', answer('allow', 'Allowing'), { key: 'allow', off: !isSet || isWaiting(place), firm: true, look: 'button main', 'aria-describedby': `${where}who-${id}` }),
        !isLost && !isWhole && button(doing === 'Loading' ? doing : `Show all ${many(fullLength)}`, loadAll, { key: 'all', off: isWaiting(place) }),
        deny()),
      isEntry && one.isKept === false
        ? small('Its input was not kept when the service started again, so nobody can be shown it. You can only leave it.')
        : isLost
          ? small(`Too long to show whole: nobody can read all of it. You can only ${noWord.toLowerCase()} it.`)
          : false,
      noteAt(place));
  }

  /** A session that asks to rejoin as a member that ended (brigade-service C152). Its facts are its own word. */
  function rejoinRow(one, index) {
    const { id, name, member } = one;
    const place = `rejoin ${id}`;
    const says = rejoinSays(one, rejoins().filter(other => other.member === member && other.id !== id).length);
    const shown = plainly(id, 'facts', says.facts);
    const isSet = isStill(id);
    const doing = ui.busy.get(place)?.word;
    const answer = (decision, word) => () => {
      // They moved after the last drawing.
      if (standing().get(id)?.page !== still.get(id)?.page) return render();
      press(place, word, 'panel_answer_rejoin', { request: id, decision }, () => {
        if (decision === 'refuse') leaves('requests', id, index, `Refused the session that asked to rejoin as ${name}.`);
        else speak(`Admitted the session that asked to rejoin as ${name}.`);
      });
    };
    const choice = (decision, word, doingWord, look) => button(doing === doingWord ? doing : word, answer(decision, doingWord), { key: decision, off: !isSet || isWaiting(place), firm: true, ...(look ? { look } : {}), 'aria-describedby': `who-${id}` });
    return h('li', { key: id, id: `request-${id}`, class: 'request', tabindex: '-1' },
      h('h4', { id: `who-${id}`, class: 'any' }, says.title),
      h('p', { class: 'small any' }, shown.node),
      h('p', { class: 'small warn' }, says.warning),
      says.more && h('p', { key: 'more', class: 'small warn' }, says.more),
      h('p', { class: 'small soft' }, says.effect),
      h('div', { key: 'buttons', class: 'row', 'data-request': id }, choice('allow', 'Admit', 'Admitting', 'button main'), choice('refuse', 'Refuse', 'Refusing')),
      noteAt(place));
  }

  // --- Sessions (C1 to C12) ---

  function todo({ id, text, session, label, url, tickedAt }) {
    const place = `todo ${id}`;
    const isTicked = tickedAt !== undefined;
    const off = isWaiting(place) || snap.header.errors.sessions !== undefined;
    const left = isTicked ? Math.max(0, Math.ceil((tickedAt + UNDO_FOR - now) / 1000)) : 0;
    if (left > 0) isAhead(now + 1000);
    const toggle = event => {
      // The box shows what the service answers.
      event.preventDefault();
      if (!off && !(event.detail > 1)) press(place, undefined, 'panel_toggle_todo', { id, isTicked: !isTicked }, ({ isTicked: isSet }) => speak(isSet ? 'Done. It goes in 30 seconds.' : 'Kept.'));
    };
    return h('li', { key: id, class: isTicked ? 'todo ticked' : 'todo' },
      h('input', { type: 'checkbox', class: 'box yours', checked: isTicked, 'aria-label': `Done: ${text}`, 'aria-disabled': off ? 'true' : undefined, onclick: toggle }),
      h('div', { class: 'grow' },
        h('p', { class: 'text any' }, text),
        isTicked ? facts(`Goes in ${counted(left, 'second')}. Clear the box to keep it.`) : facts(session, label && link(place, url, 'any', label)),
        noteAt(place)));
  }

  const isBad = word => word === 'failed' || word === 'not answering';
  /** Its member waits for a permission, so it doesn't work until someone answers. */
  const isHeld = ({ member }) => member?.state === 'waiting';

  // --- a session's dial and figures (C13 to C16) ---

  const APPS = { 'Claude Code': 'of-claude', Codex: 'of-codex', Antigravity: 'of-antigravity' };
  // A card with figures and no member is a Claude Code session.
  const appOf = ({ member }) => APPS[member?.harness ?? 'Claude Code'];
  // From this percent on, a context or a limit is amber.
  const NEARLY = 90;
  const percentOf = ({ used, full }) => Math.round((100 * used) / full);
  /** Whether a session's program said its context. A graph may hold only when its cache goes cold (GRIM-531). */
  const hasContext = graph => graph?.used !== undefined && graph.full !== undefined;
  const sizeOf = tokens => (tokens >= 999_500 ? `${(tokens / 1e6).toFixed(1).replace('.0', '')}M` : tokens >= 9_950 ? `${Math.round(tokens / 1000)}k` : tokens >= 1000 ? `${(tokens / 1000).toFixed(1)}k` : String(Math.round(tokens)));
  const rateOf = ({ burn }) => sizeOf(burn.reduce((sum, tokens) => sum + tokens, 0) / burn.length);
  /** The minutes that the cache stays warm. Each step of a session that works renews it. The page is drawn again when the count drops. */
  const warmFor = ({ graph, look }) => {
    if (look.word === 'working') return 60;
    const left = Math.min(60, Math.max(0, Math.ceil((graph.warmUntil - now) / MINUTE)));
    if (left > 0) isAhead(graph.warmUntil - (left - 1) * MINUTE);
    return left;
  };
  // Over the cache's last 20 minutes, its disc and an idle sign shade toward amber (GRIM-531).
  const LATE = 20;
  /** How far an idle session's cache is into its last minutes, from 0 to 100. */
  const lateness = one => Math.round((100 * Math.max(0, LATE - warmFor(one))) / LATE);

  const round = r => `M18 ${18 - r}a${r} ${r} 0 1 1 0 ${2 * r}a${r} ${r} 0 1 1 0 ${-2 * r}`;
  /** A part of a circle, from the top and clockwise. */
  const arc = (r, percent, look) => h('path', { class: look, d: round(r), pathLength: 100, 'stroke-dasharray': `${Math.min(100, percent)} 200` });

  /** The outer ring is the context, the disc inside is the time that the cache stays warm. With no graph, the ring is empty (C13). */
  /** A pulse line with a brighter part that runs along it, while the session works (X6). */
  const beat = (look, transform) => [
    h('path', { key: 'line', class: `${look} beat`, d: ICONS.working, transform }),
    h('path', { key: 'trace', class: `${look} trace`, d: ICONS.working, transform, pathLength: 100 }),
  ];

  /** The disc behind the sign is the part of an hour that the cache stays warm. It is neutral, shades to a light amber
   *  over its last minutes, and once the cache is cold an idle sign is red (GRIM-531). */
  function dial(one) {
    const { graph, look } = one;
    const waitsOn = one.waitsOn || isHeld(one);
    const percent = hasContext(graph) && percentOf(graph);
    const isCached = graph?.warmUntil !== undefined;
    const isCold = isCached && look.word === 'idle' && warmFor(one) === 0;
    const idleSign = isCold ? 'sign cold' : 'sign soft';
    return h('svg', { class: 'dial', viewBox: '0 0 36 36', 'aria-hidden': 'true', '--late-by': isCached && !isCold && look.word !== 'working' ? `${lateness(one)}%` : undefined },
      isCached && arc(5.75, warmFor(one) / 0.6, 'warm'),
      h('path', { class: 'track', d: round(16) }), hasContext(graph) && arc(16, percent, percent >= NEARLY ? 'arc low' : 'arc'),
      look.word === 'working' && !waitsOn
        ? beat('sign', 'translate(10.5 10.5) scale(0.94)')
        : h('path', { class: isBad(look.word) ? 'sign bad' : look.word === 'idle' ? idleSign : 'sign', d: ICONS[isBad(look.word) ? 'lost' : waitsOn ? 'hours' : look.word], transform: 'translate(10.5 10.5) scale(0.94)' }));
  }

  /** GRIM-417: an opened card's burn of the last 30 minutes, a bar a minute on the session's own scale, so it reads as a trend. */
  const trend = ({ burn }, app) => {
    const top = Math.max(...burn);
    return h('div', { key: 'trend', class: `trend-box ${app}`, 'aria-hidden': 'true' },
      h('svg', { class: 'trend', viewBox: '0 0 120 28', preserveAspectRatio: 'none' }, burn.map((tokens, index) => {
        const height = tokens > 0 ? Math.max(3, (28 * tokens) / top) : 1;
        return h('rect', { class: tokens > 0 ? 'burnt' : 'calm', x: index * 4 + 0.5, y: 28 - height, width: 3, height });
      })),
      h('div', { class: 'trend-axis small soft' }, h('span', {}, '30 min ago'), h('span', {}, 'now')));
  };

  function figures(one) {
    const { graph, look } = one;
    if (!graph) return undefined;
    const left = warmFor(one);
    const cache = look.word === 'working' ? ['renewed at each step', 'warm'] : left > 0 ? ['a reply now is cheap', `${left}m left`] : ['the next reply reads it all again', 'cold'];
    const burnParts = [graph.burnByTurn && 'counted at turn end', graph.burnExcludesSubagents && 'without subagents'].filter(Boolean);
    const burnSays = burnParts.length > 0 ? `a minute over 30 minutes, ${burnParts.join(', ')}` : 'a minute, over 30 minutes';
    const rows = h('dl', { key: 'figures', class: 'figures small' }, [
      hasContext(graph) && ['context', 'Context', `${sizeOf(graph.used)} of ${sizeOf(graph.full)}`, `${percentOf(graph)}%`],
      graph.warmUntil !== undefined && ['cache', 'Cache', ...cache],
      graph.burn && ['burn', 'Burn', burnSays, rateOf(graph)],
    ].filter(Boolean).map(([sign, name, says, figure]) => h('div', { class: 'figure' }, h('dt', {}, icon(sign, 'soft'), name), h('dd', { class: 'soft grow' }, says), h('dd', { class: 'strong' }, figure))));
    return [rows, graph.burn?.some(tokens => tokens > 0) && trend(graph, appOf(one))];
  }

  /** What a closed card says of its figures, each only when it matters. */
  function usageFacts(one) {
    const { graph, look } = one;
    if (!graph) return [];
    const left = warmFor(one);
    return [
      hasContext(graph) && percentOf(graph) >= NEARLY && h('span', { class: 'fact warn' }, icon('warning'), `${percentOf(graph)}% full`),
      look.word === 'idle' && graph.warmUntil !== undefined && h('span', { class: 'fact' }, icon('cache'), left > 0 ? `warm for ${left}m` : 'cold'),
    ];
  }

  function stateWords(one) {
    const { look, member, waitsOn, waitsOnLead } = one;
    return [look.word === IN_TERMINAL ? 'in your terminal' : waitsOn ? `waiting on ${waitsOn}` : isHeld(one) ? 'waits for a permission' : look.word, member?.state === 'starting' && 'starting', waitsOnLead && 'waits on the lead'].filter(Boolean).join(', ');
  }
  /** The state of a pull request for a screen reader, which sees no icon. */
  const said = state => h('span', { class: 'unseen' }, `${state} pull request `);
  const pullIcon = state => [icon(state, `pr-${state}`), said(state)];
  /** GRIM-415: a pull request's review, in words, and as a mark of its own shape and colour. */
  const REVIEW_WORDS = { owner: "approved by the repository's owner", other: 'approved', changes: 'changes asked', commented: 'commented' };
  const REVIEWS = ['owner', 'other', 'changes', 'commented'];
  const reviewMark = (review, worded = false) => review && REVIEW_WORDS[review]
    ? h('span', { class: `verdict r-${review}${worded ? ' worded' : ''}` }, icon(review), worded ? REVIEW_WORDS[review] : h('span', { class: 'unseen' }, ` ${REVIEW_WORDS[review]}`))
    : undefined;
  const pullRows = groups => [...groups.open, ...groups.draft, ...groups.merged, ...groups.closed];
  /** Every pull request there is a row for, a stack's layers in place of its entry. */
  const layersOf = groups => (groups ? pullRows(groups).flatMap(row => row.stack ?? [row]) : []);
  /** The row of a card's pull request, which has its title, address and review. */
  const rowOf = (rows, title, { number, repo }) =>
    rows.find(row => row.cardTitle === title && row.number === number && (repo === undefined || row.repo?.toLowerCase() === repo.toLowerCase()));

  /** The state of several pull requests as one (GRIM-758): open while any of them is, else a draft, merged or closed. */
  const PULL_STATES = ['open', 'draft', 'merged', 'closed'];
  const stateOf = pulls => PULL_STATES.find(state => pulls.some(pull => pull.state === state)) ?? 'open';

  /** GRIM-415 (design B): one chip for a card's pull requests: the state of the set, their count and a
   *  count of each review mark. Its name also counts each state. A press opens the row, which lists each of them. */
  function pullChip(pulls, isOpen, open, title, id) {
    const counts = REVIEWS.map(review => [review, pulls.filter(pull => pull.review === review).length]).filter(([, n]) => n > 0);
    const states = PULL_STATES.map(state => [state, pulls.filter(pull => pull.state === state).length]).filter(([, n]) => n > 0);
    const state = stateOf(pulls);
    const said = [`${pulls.length} pull requests`, ...states.map(([word, n]) => `${n} ${word}`), ...counts.map(([review, n]) => `${n} ${REVIEW_WORDS[review]}`)].join(', ');
    return h('button', { key: 'chip', type: 'button', id, class: 'pull-chip side', 'aria-expanded': String(isOpen), 'aria-label': `${said}: ${isOpen ? 'hide' : 'show'} them for ${title}`, onclick: open },
      icon(state, `pr-${state}`), `${pulls.length} PRs`,
      counts.map(([review, n]) => h('span', { key: review, class: `verdict r-${review}` }, icon(review), String(n))),
      icon(isOpen ? 'down' : 'right', 'turn'));
  }

  /** Hides cards of this lead, or shows them again: here at once, and on its other pages from the service (C48). */
  async function setDismissed(chosen, isDismissed) {
    const { dismissed, dismissing, notes } = ui;
    const cards = snap.cards.filter(({ uid }) => chosen.includes(uid)).map(({ title, member }) => (member ? { title, member: member.id } : { title }));
    for (const uid of chosen) isDismissed ? dismissed.add(uid) : dismissed.delete(uid);
    dismissing.calls += 1;
    const pressedFor = leadPressed();
    const { data, refused, hasEnded: isOver } = await host.call('panel_dismiss', { cards, isDismissed, ...(pressedFor ? { lead: pressedFor } : {}) });
    dismissing.calls -= 1;
    dismissing.after = turn;
    if (isOver) end();
    if (hasEnded) return;
    if (!data) {
      // Also when no answer came: the next one from the service says what it kept.
      for (const uid of chosen) isDismissed ? dismissed.delete(uid) : dismissed.add(uid);
      if (isDismissed && ui.undo?.uids === chosen) ui.undo = undefined;
      note('dismiss', refused ?? NO_ANSWER, { tone: 'warn', notes });
    }
    render();
    refresh();
  }

  /** Hides cards (C10), and keeps **Undo** for a while at `index`, where the first of them stood in its group. */
  function dismiss(chosen, group, index) {
    const names = [];
    for (const { uid, title } of snap.cards) if (chosen.includes(uid)) names.push(title);
    setDismissed(chosen, true);
    const said = names.length === 1 ? `Dismissed ${names[0]}.` : `Dismissed ${names.length} sessions.`;
    ui.undo = { uids: chosen, group, index, said, until: Date.now() + UNDO_DISMISS };
    speak(`${said} Undo stays for ${UNDO_DISMISS / 1000} seconds.`);
    show('undo');
    render();
  }
  function undoDismiss() {
    const { uids: back = [] } = ui.undo ?? {};
    setDismissed(back, false);
    ui.undo = undefined;
    speak(back.length === 1 ? 'It is back.' : `${back.length} are back.`);
    render();
  }
  /** What stands where dismissed rows left, with **Undo**, while it lasts: a row of `Working and idle`, or a line under the last group (C10b). */
  const undoLine = (group, tag) => ui.undo?.group === group && isAhead(ui.undo.until) && h(tag, { key: 'undo', class: 'undo small soft' },
    h('span', { class: 'any' }, ui.undo.said), button('Undo', undoDismiss, { id: 'undo', look: 'text-button inline' }));

  function card(one, index, boxFor) {
    const { uid, title, work, settings, since, look, member, quickAction: quick, pulls, model, report, canOpen } = one;
    const place = `card ${uid}`;
    const box = boxFor?.(uid, title);
    const isOpen = ui.openCards.has(uid);
    const asked = ui.question?.uid === uid ? ui.question : undefined;
    const doing = ui.busy.get(place)?.word;
    const doingNow = word => (doing === word ? word : undefined);
    const label = (text, word) => doingNow(word) ?? text;
    /** Whether the service would take this act now for the card's member. */
    const canDo = act => member?.acts.includes(act) === true;
    // The focus stays on whichever opener was pressed: the name or the chip.
    // A click handler hands in its event, so only a string names the opener.
    const open = opener => {
      // With a chat open beside the list, another row's press switches the chat to it (W1a, M2).
      if (medium.matches && ui.chat !== undefined && member && ui.chat !== member.id) {
        openChatOf(member.id, false);
        ui.openCards.add(uid);
      } else if (!ui.openCards.delete(uid)) ui.openCards.add(uid);
      show(typeof opener === 'string' ? opener : `card-${uid}`);
    };
    const askQuick = () => ask({ kind: 'quick', uid, opener: `quick-${uid}`, line: quick.line, digest: quick.quickDigest, group: look.group, index });
    // It only asks, so one press sends it. Merge and Clean up show their line first.
    const askLead = () => {
      askQuick();
      if (canSend() && !isStale()) void sendLine();
    };
    const askStop = () => ask({ kind: 'stop', uid, opener: `stop-${uid}`, member: member.id });
    const stop = () => press(place, 'Stopping', 'panel_stop_member', { member: asked.member }, () => {
      ui.question = undefined;
      leaves(look.group, uid, index, `Stopped ${title}.`);
    });
    const takeOver = () => press(place, 'Taking over', 'panel_take_over', { member: member.id }, () => note(place, `${title} has its lead again.`));
    const openTerminal = () => {
      ui.question = undefined;
      ui.commands.delete(member.id);
      press(place, 'Opening a terminal', 'panel_open_terminal', { member: member.id }, ({ said, command }) =>
        command ? ui.commands.set(member.id, { said, command, until: Date.now() + TICKET_MS }) : note(place, said));
    };
    const askTerminal = () => (openingAsks({ ...member, name: title }) ? ask({ kind: 'terminal', uid, opener: `terminal-${uid}`, member: member.id }) : openTerminal());
    const takeBack = () => {
      ui.question = undefined;
      press(place, 'Taking back', 'panel_take_back', { member: member.id }, ({ said }) => note(place, said));
    };
    // The command is worth nothing once its ticket ran out or a window has opened.
    if (member?.inTerminal !== undefined) ui.commands.delete(member.id);
    const byHand = member && canDo('terminal') ? ui.commands.get(member.id) : undefined;
    const isByHand = byHand !== undefined && isAhead(byHand.until);
    const openInClaude = () => press(place, 'Opening', 'panel_open_member', { card: title }, () => note(place, `Opening ${title} in Claude.`));
    const openInHarness = () => press(place, 'Opening', 'panel_open_member', { member: member.id }, () => note(place, `Opening ${title} in ${member.harness}.`));

    const dialLook = one.graph ? `dial-box ${appOf(one)}` : 'dial-box';
    // A failed row's sign dismisses it on one press, and shows a cross under the pointer or the focus.
    const quits = isBad(look.word) && canDismiss(look.word);
    // One look for a selected card: the one whose chat stands beside the list, a ticked one, and with no chat there each opened one.
    const isBeside = medium.matches && chatCard() !== undefined;
    const isChatted = isBeside && member?.id === ui.chat;
    const isPicked = isChatted || (isOpen && !isBeside) || box?.props?.checked === true;
    return h('li', { key: uid, 'data-state': look.word, class: isPicked ? 'card picked' : 'card' },
      box || (quits
        ? h('button', { type: 'button', class: `${dialLook} quit`, 'aria-label': `Dismiss ${title}`, title: 'Dismiss', onclick: () => dismiss([uid], look.group, index) }, dial(one), icon('cross', 'cross'))
        : h('span', { class: dialLook, onclick: open }, dial(one))),
      h('div', { class: 'grow' },
        h('div', { class: 'row top' },
          h('button', { type: 'button', id: `card-${uid}`, class: 'name grow any', 'aria-expanded': String(isOpen), onclick: open }, title),
          since !== undefined && h('span', { class: 'small soft' }, ageText(since, now) ?? '')),
        // GRIM-417: the title across the card; under it the work and the facts, with the pill or the chip at
        // their right, which drops under the facts on a narrow card (panel.css, .sub).
        h('div', { class: 'sub' }, h('div', { class: 'lines' },
        work && h('p', { class: isOpen ? 'any' : 'any clip' }, work),
        facts(
          h('span', { class: isBad(look.word) ? 'bad' : undefined }, stateWords(one)),
          member?.isLive && member.leadGone && h('span', { class: 'warn' }, 'lost its lead'),
          member?.isLive && isOffStart(settings) && h('span', { class: 'warn' }, 'check its model and effort'),
          member?.harness,
          ...usageFacts(one))),
          pulls.length === 1 && h('span', { class: 'pill side' }, link(place, pulls[0].url, 'pull', pullIcon(pulls[0].state), `#${pulls[0].number}`), reviewMark(pulls[0].review)),
          pulls.length > 1 && pullChip(pulls, isOpen, () => open(`chip-${uid}`), title, `chip-${uid}`)),
        isOpen && h('div', { key: 'open' },
          pulls.length > 1 && h('ul', { key: 'pulls', class: 'card-pulls' }, pulls.map(pull => h('li', { key: `${pull.repo}#${pull.number}`, class: 'card-pull' },
            pullIcon(pull.state),
            // As a Pull requests row: the title on its own line, then its mark and number under it.
            h('div', { class: 'grow' },
              link(`${place} ${pull.repo}#${pull.number}`, pull.url, 'any', pull.title ?? `#${pull.number}`),
              h('div', { class: 'small pull-facts' }, reviewMark(pull.review, true) ?? h('span', { class: 'soft' }, 'no review'), h('span', { class: 'soft' }, `#${pull.number}`)),
              noteAt(`${place} ${pull.repo}#${pull.number}`))))),
          figures(one),
          h('dl', { class: 'details small' }, [['Settings', settings], ['Model', (!member || !settings) && model], ['Last report', report && `${report.at} ${report.line}`], ['Repository', member?.repository], ['Issue', member?.issue]].filter(([, text]) => text).map(([name, text]) => [h('dt', { class: 'soft' }, name), h('dd', { class: 'any' }, text)])),
          member?.isLive && member.leadGone && small(`This session lost its lead when the app or the service restarted. What it waits for shows once you take it over.`),
          member?.inTerminal !== undefined && small(canDo('take_back')
            ? 'You have it open in a terminal. Close it there, or press Take back. If you start another conversation in that window, Brigade takes back this one. It keeps a model or effort that you pick there. In Claude Code and Antigravity, the pick counts after one message.'
            : 'It is on its way back from your terminal.'),
          !(asked && ASKS.includes(asked.kind)) && canDo('open') && small(member.isLive
            ? `In ${member.harness} you can read along. Branch chat there starts a second chat that works in the same folder.`
            : `In ${member.harness} you can write in this chat again. It then works in the same folder, and Brigade does not see it.`),
          !(asked && ASKS.includes(asked.kind)) && h('div', { key: 'acts', class: 'card-acts' },
            // Chat opens the member's whole conversation (C17, M1). It is a view, so no act of the member's. The card of the open chat has none.
            member && !isChatted && actButton('chat', 'Chat', () => openChatOf(member.id), { id: `chat-open-${uid}`, firm: true, look: 'button main', 'aria-label': `Chat with ${title}` }),
            quick && !asked && !box && actButton(quick.action, quick.label, quick.action === 'ask' ? askLead : askQuick, { key: 'quick', id: `quick-${uid}`, 'aria-label': `${quick.label}: ${title}` }),
            // Pressing Ask lead takes it away and the next button slides into its place, where the second half of a double click would press it.
            canDo('open') && actButton('open', `Open in ${member.harness}`, openInHarness, { key: 'harness', doing: doingNow('Opening'), off: isWaiting(place), firm: true }),
            canOpen && !canDo('open') && actButton('open', 'Open in Claude', openInClaude, { key: 'claude', doing: doingNow('Opening'), off: isWaiting(place), firm: true }),
            canDo('terminal') && actButton('terminal', 'Open in terminal', askTerminal, { id: `terminal-${uid}`, off: isWaiting(place), firm: true }),
            canDo('take_back') && actButton('take_back', 'Take back', () => ask({ kind: 'take_back', uid, opener: `take-back-${uid}`, member: member.id }), { id: `take-back-${uid}`, off: isWaiting(place), firm: true }),
            canDo('take_over') && actButton('take_over', 'Take over', takeOver, { doing: doingNow('Taking over'), off: isWaiting(place), firm: true }),
            canDo('stop') && actButton('stop', 'Stop', askStop, { id: `stop-${uid}`, off: isWaiting(place), firm: true, look: 'button stop' }),
            canDismiss(look.word) && actButton('dismiss', 'Dismiss', () => dismiss([uid], look.group, index), { firm: true }))),
        asked?.kind === 'stop' && h('div', { key: 'stop', id: `question-${uid}`, class: 'question danger', tabindex: '-1' },
          h('p', { class: 'any' }, `Stop ${title}? It ends at once, even in the middle of a step.`),
          h('div', { class: 'row' },
            button(label('Stop it', 'Stopping'), stop, { key: 'stop', off: isWaiting(place), firm: true, look: 'button stop' }),
            button('Cancel', closeQuestion, { off: isBusy(place) }))),
        asked?.kind === 'terminal' && terminalQuestion(uid, openingAsks({ ...member, name: title }), 'Open it', openTerminal, place),
        asked?.kind === 'take_back' && terminalQuestion(uid, takingBackAsks({ name: title }), 'Take it back', takeBack, place),
        asked?.kind === 'quick' && quickQuestion(asked),
        (doing === 'Opening a terminal' || doing === 'Taking back') && small(doing === 'Taking back' ? 'Ending the program in the terminal.' : 'Opening a terminal window on the computer that runs Brigade.'),
        isByHand && h('div', { key: 'by-hand', class: 'question' },
          h('p', { class: 'small any' }, byHand.said),
          h('p', { id: `line-terminal-${uid}`, class: 'line any' }, byHand.command),
          h('div', { class: 'row' }, copyButton(`terminal-${uid}`)),
          noteAt(`copy terminal-${uid}`)),
        noteAt(place)));
  }

  /** The questions that take the place of the row's buttons. */
  const ASKS = ['stop', 'terminal', 'take_back'];
  // As long as the ticket of a terminal's command is good.
  const TICKET_MS = 10 * MINUTE;
  /** With a member that turned idle meanwhile there is nothing to say of its work, so the question alone stands. */
  const terminalQuestion = (uid, words, yes, act, place) => h('div', { key: 'terminal', id: `question-${uid}`, class: 'question', tabindex: '-1' },
    h('p', { class: 'any' }, words ?? 'Open it in a terminal now?'),
    h('div', { class: 'row' },
      button(yes, act, { key: 'yes', off: isWaiting(place), firm: true, look: 'button main' }),
      button('Cancel', closeQuestion, { off: isBusy(place) })));

  /** Strips leading and trailing blank lines without touching internal line breaks. */
  function trimBlank(text) {
    const start = text.replace(/^(?:[ \t]*\r?\n)+/, '');
    let end = start.length;
    while (end > 0) {
      let i = end;
      while (i > 0 && (start[i - 1] === ' ' || start[i - 1] === '\t')) i--;
      if (i > 0 && start[i - 1] === '\n') end = i > 1 && start[i - 2] === '\r' ? i - 2 : i - 1;
      else break;
    }
    return start.slice(0, end);
  }

  // --- a member's chat (GRIM-538 S2; DESIGN.md, "A member's chat") ---

  // As many characters as `send` takes.
  const MAX_TEXT = 20_000;
  /** How the service passed on what the owner wrote, from the record's `delivery`. */
  const DELIVERY = {
    delivered: 'delivered', 'mid-work': 'read at its next step', held: 'held until it is idle',
    paused: 'held while it is paused', lost: 'not delivered: the session or the service ended',
  };

  const UNSURE = 'may not have been read: its turn broke off';

  /** Opens a member's chat, or the lead's. The messages drawn before mark where the new ones begin (M3). */
  function openChatOf(id, isFocused = true) {
    ui.chat = id;
    ui.chatFrom = ui.drawnUpTo.get(id);
    ui.chatStop = false;
    chatEnd = true;
    if (isFocused) wanted = 'chat-title';
    render();
    mark('new');
    if (id === LEADS_CHAT) followLead();
  }

  /** Closes the chat, and the focus goes to the Chat button that comes back, or to the name of a card that is shut. */
  function closeChat() {
    const uid = snap?.cards.find(({ member }) => member?.id === ui.chat)?.uid;
    if (ui.chat === LEADS_CHAT) wanted = 'lead-chat-open';
    ui.chat = undefined;
    ui.chatStop = false;
    if (uid !== undefined) wanted = ui.openCards.has(uid) ? `chat-open-${uid}` : `card-${uid}`;
    render();
    mark('back');
  }

  /** The card whose chat is open, while its member is listed. */
  const chatCard = () => (ui.chat === undefined ? undefined : snap?.cards.find(({ member }) => member?.id === ui.chat));
  /** Whether a chat is open, a member's or the lead's. */
  const isTalking = () => isLeadOpen() || chatCard() !== undefined;

  function sendTo(member, title) {
    const place = `chat ${member.id}`;
    const { drafts } = ui;
    const text = drafts.get(member.id) ?? '';
    if (!member.isLive || text.trim() === '' || isWaiting(place)) return;
    press(place, 'Sending', 'panel_send_member', { member: member.id, text }, () => {
      // A refusal keeps the text in the box (M5).
      ui.drafts.delete(member.id);
      const its = ui.written.get(member.id);
      if (its) its.isDue = true;
      chatEnd = true;
      speak(`Sent to ${title}`);
      wanted = 'chat-box';
    }).then(({ data }) => {
      // The callback above does not run once the owner has left this lead, also when they are back. Words typed since then stay.
      if (!data || drafts.get(member.id) !== text) return;
      drafts.delete(member.id);
      render();
    });
  }

  /** A message's text as its Markdown says (M3). With no member it is the lead's chat's, and `n` its mark. One that cannot be read is drawn as it was typed. It is read once, as the page draws at each key in the box. */
  function body(member, n, text) {
    const id = `${member} ${n}`;
    const known = ui.bodies.get(id);
    if (known?.text === text) return known.node;
    const asTyped = () => h('div', { class: 'written any' }, h('p', {}, text));
    if (Date.now() > readBy) {
      // The next drawing reads on.
      isAhead(now + 1000);
      return asTyped();
    }
    const parts = messageMarkdown.readMessage(Markdown, text, Date.now);
    const linked = linkIn({ member, n });
    const sideways = (name, ...kids) => h('div', { class: 'wide', tabindex: '0', role: 'region', 'aria-label': name }, kids);
    const drawn = part => {
      if (typeof part === 'string') return part;
      const { is, kids } = part;
      const inner = kids.map(drawn);
      if (is === 'link') return h('span', { class: 'linked' }, linked(`chat ${member ?? LEADS_CHAT}`, part.url, undefined, ...inner), part.site && ' ', part.site && h('span', { class: 'site small soft' }, part.site));
      if (is === 'heading') return h(`h${Math.min(part.depth + 3, 6)}`, {}, inner);
      if (is === 'block') return sideways('Code', h('pre', {}, h('code', {}, inner)));
      if (is === 'table') return sideways('Table', h('table', {}, h('tbody', {}, inner)));
      if (is === 'row') return h('tr', {}, kids.map(cell => h(part.isHead ? 'th' : 'td', part.isHead ? { scope: 'col' } : {}, cell.kids.map(drawn))));
      if (is === 'list') return h(part.start === undefined ? 'ul' : 'ol', part.start === undefined ? {} : { start: part.start }, inner);
      return h({ item: 'li', quote: 'blockquote', rule: 'hr' }[is] ?? is, {}, inner);
    };
    const node = parts ? h('div', { class: 'written any' }, parts.map(drawn)) : asTyped();
    ui.bodies.set(id, { text, node });
    return node;
  }

  /** One message: the member's in plain type at the left, the owner's or a guest's on a fill at the right with where it went under it (M3, M4). */
  function message({ n, at, text, from, guest, delivery, unsure, leadSaw, noLead }, name, member) {
    if (from !== 'owner') {
      return h('li', { key: n },
        h('p', { class: 'by' }, h('span', { class: 'strong any' }, name), h('span', { class: 'small soft' }, when(at))),
        body(member, n, text));
    }
    const lead = leadSaw === true ? [' · ', h('span', { class: 'saw' }, icon('eye'), 'lead saw it')] : noLead === true ? ' · lead has not seen it' : '';
    const went = unsure === true ? UNSURE : DELIVERY[delivery];
    return h('li', { key: n, class: 'mine' },
      guest !== undefined && h('p', { class: 'by' }, h('span', { class: 'strong any' }, guest)),
      h('div', { class: 'bubble' }, h('span', { class: 'unseen' }, guest === undefined ? 'You: ' : `${guest}: `), body(member, n, text)),
      h('p', { class: 'small soft' }, when(at), went ? ` · ${went}` : '', lead));
  }

  /** The box of a chat and its Send. `of` names what is typed in it. */
  function writer(of, name, hint, off, send) {
    const draft = ui.drafts.get(of) ?? '';
    const keys = event => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      // Shift+Enter makes a new line, as in the box itself.
      event.preventDefault();
      // A key held down may come from the window before.
      if (!event.repeat) send();
    };
    const typed = ({ target }) => {
      ui.drafts.set(of, target.value);
      render();
    };
    return h('div', { key: 'writer', class: 'writer' },
      h('textarea', {
        id: 'chat-box', rows: '1', maxlength: String(MAX_TEXT), value: draft, placeholder: `Write to ${name}`, 'aria-label': `Write to ${name}`, 'aria-describedby': 'chat-hint',
        'aria-disabled': off ? 'true' : undefined, readonly: off ? true : undefined,
        spellcheck: 'false', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', writingsuggestions: 'false',
        oninput: typed, onkeydown: keys,
      }),
      h('div', { class: 'under' },
        h('p', { id: 'chat-hint', class: 'grow small soft' }, `${hint}Enter sends`, h('span', { class: 'roomy' }, ', Shift+Enter makes a new line'), '.'),
        button(icon('up'), send, { key: 'send', id: 'chat-send', off: off || draft.trim() === '', look: 'send', 'aria-label': 'Send', title: 'Send' })));
  }

  /** The chat with one member: its line, the conversation oldest first, what it waits on, and the box (S2). */
  function chat(one) {
    const { title, member } = one;
    reading.push(member);
    readBy = Date.now() + 100;
    const place = `chat ${member.id}`;
    const yours = waitingOnYou();
    const { messages = [], isCut, isRead, isLost } = ui.written.get(member.id) ?? {};
    const visible = messages.flatMap(entry => {
      const text = trimBlank(entry.text);
      return text.trim() === '' ? [] : [{ ...entry, text }];
    });
    const newest = visible.at(-1)?.n;
    if (newest !== undefined && !(ui.drawnUpTo.get(member.id) >= newest)) ui.drawnUpTo.set(member.id, newest);
    const firstNew = ui.chatFrom === undefined ? -1 : visible.findIndex(({ n }) => n > ui.chatFrom);
    const rows = visible.map(entry => message(entry, title, member.id));
    if (firstNew >= 0) rows.splice(firstNew, 0, h('li', { key: 'new', class: 'new-rule small' }, h('span', {}, `${visible.length - firstNew} new`)));
    const none = isLost ? "The messages can't be read now. The panel keeps trying." : isRead && (member.isLive ? 'It has written nothing yet.' : 'No messages are kept of it.');
    const pinnedStage = member.isLive && member.stage ? member.stage : undefined;
    const liveNow = member.state === 'working' && member.now ? member.now : undefined;
    const elapsed = liveNow ? elapsedText(liveNow.since, now) : undefined;
    if (liveNow && !document.hidden) isAhead(now + 1000);

    const doing = ui.busy.get(place)?.word;
    const off = isWaiting(place);
    const canStop = member.acts.includes('stop');
    const stop = () => press(place, 'Stopping', 'panel_stop_member', { member: member.id }, () => {
      ui.chatStop = false;
      note(place, `Stopped ${title}.`);
    });
    const waits = snap.requests.filter(request => request.member === member.id);
    return h('section', { key: `chat ${member.id}`, class: 'chat', 'aria-labelledby': 'chat-title' },
      h('div', { class: 'chat-head' },
        h('div', { class: 'row' },
          !medium.matches && button([icon('left'), badge(yours)], closeChat, { key: 'back', id: 'chat-back', look: 'icon-button', 'aria-label': yours > 0 ? `All sessions, ${yours} waiting on you` : 'All sessions', title: 'All sessions' }),
          h(medium.matches ? 'h3' : 'h2', { id: 'chat-title', class: 'any strong', tabindex: '-1' }, title),
          h('span', { class: 'grow small soft' }, stateWords(one)),
          canStop && !ui.chatStop && button('Stop', () => {
            ui.chatStop = true;
            wanted = 'chat-stop-it';
            render();
          }, { key: 'stop', id: 'chat-stop', off, look: 'text-button halt' }),
          medium.matches && button(icon('cross'), closeChat, { key: 'close', id: 'chat-close', look: 'icon-button', 'aria-label': `Close the chat with ${title}`, title: 'Close' })),
        pinnedStage && h('div', { key: 'stage', class: 'chat-stage small' },
          h('span', { class: 'soft' }, 'Stage'),
          h('span', { class: 'clip' }, pinnedStage)),
        ui.chatStop && h('div', { key: 'stop', class: 'question danger' },
          h('p', { class: 'any' }, `Stop ${title}? It ends at once, even in the middle of a step.`),
          h('div', { class: 'row' },
            button(doing === 'Stopping' ? doing : 'Stop it', stop, { key: 'stop', id: 'chat-stop-it', off, firm: true, look: 'button stop' }),
            button('Cancel', () => {
              ui.chatStop = false;
              wanted = 'chat-stop';
              render();
            }, { off: isBusy(place) })))),
      h('div', { key: 'talk', class: 'conversation' },
        isCut && small('Older text is no longer kept.'),
        visible.length === 0 ? (!liveNow || isLost) && none && small(none) : h('ul', {}, rows),
        liveNow && h('div', { key: 'now', class: 'chat-now small' },
          h('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, beat('now-beat', undefined)),
          h('span', { class: 'chat-now-label' }, liveNow.label),
          h('span', { class: 'chat-now-time' }, `· ${elapsed ?? '0s'}`))),
      // Over the box, because the chat opens at its newest message (M7).
      waits.length > 0 && h('ul', { key: 'waits', class: 'rows' }, waits.map((request_, index) => request(request_, index, false, 'chat-'))),
      h('div', { key: 'box', class: 'chat-box' },
        member.isLive
          ? writer(member.id, title, 'Your lead sees it too. ', off, () => sendTo(member, title))
          : h('div', { key: 'over', class: 'writer over' }, h('p', { class: 'soft any' }, `${title} has ended, so it takes no message.`)),
        noteAt(place)));
  }

  const leadUnread = () => `The conversation can't be read now. Look in ${leadApp()}.`;
  const LEAD_STATES = { idle: 'idle', working: 'working', waiting: 'waits for an answer' };

  /** One message of the lead's chat: its own in plain type, a person's on a fill at the right, and Brigade's as one dim line in the middle. */
  function leadMessage({ mark, at, from, name, text, isCut }) {
    const time = at === undefined ? '' : when(at);
    if (from === 'brigade') return h('li', { key: mark, class: 'came small soft any' }, text, time && ` · ${time}`);
    const said = [body(undefined, mark, text), isCut && h('p', { class: 'small soft' }, `Cut here. The rest is in ${leadApp()}.`)];
    if (from === 'lead') return h('li', { key: mark }, h('p', { class: 'by' }, h('span', { class: 'strong' }, 'Lead'), h('span', { class: 'small soft' }, time)), said);
    return h('li', { key: mark, class: 'mine' },
      from === 'guest' && h('p', { class: 'by' }, h('span', { class: 'strong any' }, name)),
      h('div', { class: 'bubble' }, h('span', { class: 'unseen' }, from === 'guest' ? `${name}: ` : 'You: '), said),
      h('p', { class: 'small soft' }, time));
  }

  const ON_ITS_WAY = { working: 'goes in when its step ends', waiting: 'goes in after the lead has its answer' };
  /** Words that the conversation does not show. `why` is why they can be put back in the box, `drop` lets go of them, and with neither they are on their way. */
  function unseenMessage({ key, text, why, drop }, state) {
    return h('li', { key, class: 'mine' },
      h('div', { class: 'bubble' }, h('span', { class: 'unseen' }, 'You: '), body(undefined, key, text)),
      why
        ? h('p', { class: 'small warn any' }, why, ' · ',
          button('Put it back in the box', () => (drop(), putInBox(text)), { look: 'text-button inline' }), ' · ',
          button('Forget it', () => (drop(), (wanted = 'chat-box'), render()), { look: 'text-button inline' }))
        : h('p', { class: 'small soft' }, ON_ITS_WAY[state] ?? (leadApp() === 'Codex' ? 'goes in once the lead has finished its turn' : 'on its way')));
  }
  /**
   * What was written to a lead that is listed no more: sent, or left in the box. It changes nothing of what is kept,
   * as a lead can come back to the list, and then has its box and its messages as they were.
   */
  const writtenToGone = () => [...kept].filter(([id]) => id !== snap.activeLead && !(snap.leads ?? []).some(one => one.lead === id)).flatMap(([id, { sent, drafts, busy, title }]) => {
    const draft = drafts.get(LEADS_CHAT) ?? '';
    const was = `It was for ${title}, whose chat is gone`;
    const all = sent.map(one => ({ key: `sent ${one.n}`, text: one.text, why: `It may not have arrived. ${was}`, drop: () => {
      sent.splice(sent.indexOf(one), 1);
      // One that no answer came for is in the box too, unless the owner changed it there.
      if (one.isUnsure && drafts.get(LEADS_CHAT) === one.draft) drafts.delete(LEADS_CHAT);
    } }));
    // Words that are still going out are in the box until the answer says which they are.
    const isListed = busy.has(LEAD_PLACE) || sent.some(({ isUnsure, draft: its }) => isUnsure && its === draft);
    if (draft.trim() !== '' && !isListed) all.push({ key: `draft ${id}`, text: draft, why: `Not sent. ${was}`, drop: () => drafts.delete(LEADS_CHAT) });
    return all;
  });

  /** The lead's own chat, and the box to write in it. */
  function leadChat() {
    readBy = Date.now() + 100;
    const { messages, hasOlder, isRead, isLost, isUnplaced, state, since, wantsOlder } = ui.talk;
    const yours = waitingOnYou();
    const isWorking = state === 'working' && !isLost;
    if (isWorking && since !== undefined && !document.hidden) isAhead(now + 1000);
    const { sent } = ui;
    const unseen = [
      ...sent.filter(({ isUnsure }) => !isUnsure).map(one => ({ key: `sent ${one.n}`, text: one.text, why: one.isLate && notSeen(), drop: () => sent.splice(sent.indexOf(one), 1) })),
      ...writtenToGone(),
    ].map(one => unseenMessage(one, state));
    const none = hasOlder ? 'Looking further back.' : 'Nothing is written there yet.';
    const older = () => {
      ui.talk.wantsOlder = true;
      render();
      followLead();
    };
    return h('section', { key: 'chat lead', class: 'chat', 'aria-labelledby': 'chat-title' },
      h('div', { class: 'chat-head' },
        h('div', { class: 'row' },
          !medium.matches && button([icon('left'), badge(yours)], closeChat, { key: 'back', id: 'chat-back', look: 'icon-button', 'aria-label': yours > 0 ? `All sessions, ${yours} waiting on you` : 'All sessions', title: 'All sessions' }),
          h(medium.matches ? 'h3' : 'h2', { id: 'chat-title', class: 'strong', tabindex: '-1' }, 'Lead'),
          h('span', { class: 'grow small soft' }, LEAD_STATES[state] ?? ''),
          medium.matches && button(icon('cross'), closeChat, { key: 'close', id: 'chat-close', look: 'icon-button', 'aria-label': 'Close the chat with the lead', title: 'Close' }))),
      h('div', { key: 'talk', class: 'conversation' },
        messages.length > 0 && hasOlder && h('p', { key: 'older', class: 'older' }, button(wantsOlder ? 'Loading' : 'Show older', older, { key: 'older', off: wantsOlder === true, look: 'text-button' })),
        messages.length + unseen.length > 0 ? h('ul', { key: 'said' }, messages.map(leadMessage), unseen) : !isLost && !isUnplaced && small(isRead ? none : 'Reading the conversation.'),
        isUnplaced && small("The conversation shows after the lead's next answer."),
        isLost && h('p', { key: 'lost', class: 'small warn any' }, leadUnread()),
        isWorking && h('div', { key: 'now', class: 'chat-now small' },
          h('svg', { class: 'icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, beat('now-beat', undefined)),
          h('span', { class: 'chat-now-label' }, 'Working'),
          since !== undefined && h('span', { class: 'chat-now-time' }, `· ${elapsedText(since, now)}`))),
      h('div', { key: 'box', class: 'chat-box' },
        state === 'waiting' && h('p', { key: 'waits', class: 'small warn any' }, 'The lead waits for an answer or a permission. Give it in Claude Code. What you send here goes in after that.'),
        writer(LEADS_CHAT, 'the lead', '', isWaiting(LEAD_PLACE), sendToLead),
        noteAt(LEAD_PLACE)));
  }

  function quickQuestion({ uid, line, failed = canSend() ? undefined : 'never', isSending = false }) {
    return h('div', { key: 'quick', id: `question-${uid}`, class: 'question', tabindex: '-1' },
      h('p', { class: 'small' }, failed ? whyUnsent(failed) : 'This goes to the lead as your words:'),
      h('p', { id: 'line-quick', class: 'line any' }, line),
      h('div', { class: 'row' }, failed
        ? [snap.canReadLead ? button('Chat', () => (failed === 'silent' ? openChatOf(LEADS_CHAT) : writeInChat(line)), { key: 'chat', id: 'chat-line', look: 'button main' }) : copyButton('quick'), button('Close', closeQuestion)]
        : [button(isSending ? 'Sending' : 'Send it', sendLine, { key: 'send', off: isSending || isStale(), firm: true, look: 'button main' }), button('Cancel', closeQuestion, { off: isSending })]),
      noteAt('copy quick'));
  }

  /**
   * Copies the line with the id `line-<what>` (Q5). An app may keep the clipboard from a page inside
   * it, and this old way needs nothing but the press.
   */
  function copyButton(what) {
    const copy = () => {
      getSelection().selectAllChildren(document.getElementById(`line-${what}`));
      ui.notes.delete(`copy ${what}`);
      if (document.execCommand('copy')) {
        ui.notes.set(`copied ${what}`, { until: Date.now() + 2000 });
        speak('Copied');
      } else note(`copy ${what}`, `Press ${navigator.platform.startsWith('Mac') ? 'Cmd' : 'Ctrl'}+C to copy.`);
      render();
    };
    return button(ui.notes.has(`copied ${what}`) ? 'Copied' : 'Copy', copy, { key: 'copy' });
  }

  const todoMarks = () => snap.todos.map(({ isDone, tickedAt }) => ({ done: isDone, ticked: tickedAt !== undefined }));
  // An older service sends none.
  const entries = () => snap.ownerList ?? [];
  // A service from before GRIM-252 sends none.
  const rejoins = () => snap.rejoins ?? [];
  const askedCount = () => snap.requests.length + entries().length + rejoins().length;
  const waitingOnYou = () => sessionsView({ rows: [], todos: todoMarks(), requests: askedCount() }).groups[0].count;
  const badge = count => count > 0 && h('span', { class: 'badge' }, String(count));

  // Rule B1 of the design.
  const openBrowser = () => press('browser', undefined, 'panel_open_browser', {}, ({ isOpen, said: text }) => note('browser', text, isOpen ? {} : { stays: true, tone: 'warn' }));

  function sessions() {
    const { header: { errors, omitted }, requests, leftovers = [] } = snap;
    const someLeft = omitted.find(({ at }) => at === 'leftovers');
    const isDamaged = errors.sessions !== undefined && errors.pullRequests !== undefined;
    // A section of another form, whether the page's own check found it or the service's, whose words begin with the field.
    const isUnread = [...snap.failed, errors.sessions ?? ''].some(field => /^(cards|todos|requests|ownerList|leftovers|rejoins)\b/.test(field));
    const todos = snap.todos.filter(({ isDone }) => !isDone);
    const cards = snap.cards.filter(({ uid }) => !ui.dismissed.has(uid));
    // The groups, their counts and hints (brigade-panel C41).
    const view = sessionsView({
      rows: cards.map(card => ({ item: card, word: isHeld(card) ? undefined : card.look.word, group: card.look.group })),
      todos: todoMarks(),
      requests: askedCount(),
      hidden: snap.cards.length - cards.length,
    });
    const [, working, finished] = view.groups.map(({ rows }) => rows.map(({ item }) => item));
    const hintOf = key => view.groups.find(one => one.key === key).hint;
    const uidsOf = list => list.map(({ uid }) => uid);
    const choosing = chooser('finished', uidsOf(finished), 'Dismiss', (chosen, close) => {
      dismiss(chosen, 'finished');
      close();
    });
    // In Working, the rows that can be dismissed: idle and failed ones (C11).
    const failed = working.filter(({ look }) => isBad(look.word) && canDismiss(look.word));
    const pickingWorking = chooser('working', uidsOf(working.filter(({ look }) => canDismiss(look.word))), 'Dismiss', (chosen, close) => {
      dismiss(chosen, 'working', working.findIndex(({ uid }) => chosen.includes(uid)));
      close();
    }, { label: `Choose the failed (${failed.length})`, rows: uidsOf(failed) });
    const asked = listed('requests', [...requests.map((one, index) => request(one, index)), ...entries().map((one, index) => request(one, requests.length + index, true)), ...rejoins().map((one, index) => rejoinRow(one, requests.length + entries().length + index))], [...requests, ...entries(), ...rejoins()].map(({ id }) => id));
    const workingRows = working.map((one, index) => card(one, index, pickingWorking.box));
    const undo = undoLine('working', 'li');
    if (undo) workingRows.splice(ui.undo.index, 0, undo);
    const workingList = listed('working', workingRows, uidsOf(working));
    const gone = view.hidden;
    const showAll = () => {
      setDismissed([...ui.dismissed], false);
      render();
    };
    return [
      errors.sessions !== undefined && damaged(isUnread ? `Part of this tab can't be shown: ${errors.sessions}.` : isDamaged ? `To-dos and cards can't be shown: ${errors.sessions}. Sessions that the service runs are still listed.` : `Ticks can't be read, so done to-dos may show again: ${errors.sessions}.`),
      (snap.cards.length > 0 || asked || todos.length > 0 || isDamaged) && group('you', view.groups[0].title, view.groups[0].count, { isYours: true },
        asked,
        todos.length > 0 && h('ul', { key: 'todos', class: 'rows' }, todos.map(todo)),
        !asked && todos.length === 0 && h('p', { class: 'empty' }, isDamaged ? 'No permission waits.' : hintOf('waiting'))),
      group('working', view.groups[1].title, view.groups[1].count, { beside: pickingWorking.beside, working: view.groups[1].working, failed: failed.length },
        pickingWorking.bar,
        workingList, (!workingList || (undo && working.length === 0)) && h('p', { class: 'empty' }, snap.cards.length > 0 ? hintOf('working') : ['No session yet. In the lead’s chat, write for example: ', h('span', { class: 'strong' }, 'Start a session for HAR-31.')])),
      finished.length > 0 && group('finished', view.groups[2].title, view.groups[2].count, { folds: true, beside: choosing.beside },
        choosing.bar, listed('finished', finished.map((one, index) => card(one, index, choosing.box)), uidsOf(finished))),
      undoLine('finished', 'p'),
      noteAt('dismiss'),
      (leftovers.length > 0 || someLeft) && group('leftovers', 'Worktrees left behind', someLeft?.total ?? leftovers.length, { folds: true },
        small('These sessions ended in the last 30 days and their folders are still on this computer. To clean one up, ', snap.canReadLead ? 'press Chat and ask the lead.' : 'ask the lead in its chat.'),
        h('ul', { class: 'rows' }, leftovers.map(({ member, name, repository, branch, state, endedAt }) => h('li', { key: member }, h('div', { class: 'grow' },
          h('p', { class: 'any' }, name),
          small(`${repository} · ${branch} · ${state} ${when(endedAt)}`))))),
        someLeft && small(leftovers.length > 0 ? 'Older ones are left out.' : 'They are left out, as this page has too much to show.')),
      gone > 0 && button(`Show ${gone} dismissed`, showAll, { key: 'dismissed', look: 'text-button' }),
      snap.canOpenBrowser && button('Open in browser', openBrowser, { key: 'browser', off: isWaiting('browser'), look: 'text-button' }),
      // Where the page has a lead bar, it stands there.
      host.app && !snap.fallbackMode && phoneRoom(),
      noteAt('browser'),
    ];
  }

  // --- Pull requests (G1 to G4) ---

  function pulls() {
    const { header: { errors }, pullRequests: groups, cards } = snap;
    if (errors.pullRequests !== undefined) return [damaged(`Pull requests can't be shown: ${errors.pullRequests}.`)];
    const isDismissed = ({ cardTitle, number }) => {
      const own = cards.filter(({ title, pulls }) => title === cardTitle && pulls.some(pull => pull.number === number));
      return own.length > 0 && own.every(({ uid }) => ui.dismissed.has(uid));
    };
    const pull = ({ number, state, title, cardTitle, counts, repo, age: old, url, review }) => {
      const place = `pull ${repo} ${number} ${cardTitle}`;
      return h('li', { key: place, class: 'pull-row' },
        icon(state, `pr-${state}`),
        h('div', { class: 'grow' },
          h('p', { class: 'any' }, link(place, url, 'any', said(state), title)),
          facts(reviewMark(review, true), `#${number}`, repo, counts, title !== cardTitle && cardTitle),
          noteAt(place)),
        old && h('span', { class: 'small soft' }, old));
    };
    // GRIM-415: a stack is one entry, `Stack of N` with its repository and card, then each layer
    // from the top down, each with its state, title, mark and number.
    const stack = ({ number, cardTitle, repo, age: old, stack: all }) => {
      const place = `stack ${repo} ${number} ${cardTitle}`;
      const layers = [...all].reverse();
      return h('li', { key: place, class: 'pull-row stack' },
        icon('stack', `pr-${stateOf(all)}`),
        h('div', { class: 'grow' },
          h('p', { class: 'strong' }, `Stack of ${layers.length}`),
          facts(repo, cardTitle),
          h('ul', { class: 'stack-layers' }, layers.map(layer => {
            const at = `${place} ${layer.number}`;
            return h('li', { key: at, class: 'stack-layer' },
              icon(layer.state, `pr-${layer.state}`),
              h('div', { class: 'grow' },
                link(at, layer.url, 'any', said(layer.state), layer.title),
                h('div', { class: 'small pull-facts' }, reviewMark(layer.review, true) ?? h('span', { class: 'soft' }, 'no review'), h('span', { class: 'soft' }, `#${layer.number}`), layer.cardTitle && layer.cardTitle !== cardTitle && h('span', { class: 'soft' }, layer.cardTitle)),
                noteAt(at)));
          }))),
        old && h('span', { class: 'small soft' }, old));
    };
    // A dismissed card's layers leave their stack, and what is left
    // splits where they stood, a run of one is a row of its own in its state's group, and a
    // longer run is a stack, in Open while any of it is open.
    const runs = stack => stack.reduce((all, layer) => (isDismissed(layer) ? [...all, []] : [...all.slice(0, -1), [...all.at(-1), layer]]), [[]]).filter(run => run.length > 0);
    const kept = { open: [], draft: [], merged: [], closed: [] };
    for (const id of Object.keys(kept)) {
      for (const row of groups[id]) {
        if (!row.stack) {
          if (!isDismissed(row)) kept[id].push(row);
          continue;
        }
        for (const run of runs(row.stack)) {
          const top = run.at(-1);
          if (run.length === 1) kept[top.state in kept ? top.state : 'open'].push(top);
          else kept[stateOf(run)].push({ ...top, stack: run });
        }
      }
    }
    const shown = [['open', 'Open'], ['draft', 'Draft'], ['merged', 'Merged'], ['closed', 'Closed']].map(([id, title]) => ({ id, title, rows: kept[id] }));
    return [
      groups.unavailable && h('section', { key: 'unavailable' }, h('p', { class: 'strong' }, 'PR details unavailable'), small('GitHub did not answer for every repository. A row without details shows what the lead last said.')),
      pullRows(groups).length === 0
        ? h('p', { class: 'empty alone' }, "No pull requests yet. One shows here when the lead puts it on a session's card.")
        : shown.filter(({ rows }) => rows.length > 0).map(({ id, title, rows }) => group(id, title, rows.reduce((n, row) => n + (row.stack?.length ?? 1), 0), { folds: true }, h('ul', { class: 'rows' }, rows.map(row => (row.stack ? stack(row) : pull(row)))))),
    ];
  }

  // --- Decisions (D1 to D11) ---

  const WHO = { lead: "The lead's own pick", relayed: 'Your answer, as the lead relayed it', owner: 'The level, set by you', pane: 'The level, reset', alarm: 'Not from a press' };

  const whoOf = ({ source, guest }) => (guest === undefined ? WHO[source] : `The level, set by someone who joined over Remote, ${guest}`);

  /** One decision, or a question with the entry that answers it. In a row, whose title is the question, it doesn't stand again. */
  function decision(entry, answer, place, isInRow = false) {
    const own = answer ?? entry;
    const option = (text, isPicked) => h('li', { class: isPicked ? 'option picked' : 'option' }, icon(isPicked ? 'picked' : 'option'),
      h('span', { class: 'any' }, text, isPicked && h('span', { class: 'small' }, own.source === 'relayed' ? ' (your answer)' : ' (picked)')));
    const reasons = [['Why', own.why], ['To undo', own.undo], ['Come back to it', own.revisit]].filter(([, text]) => text);
    return h('article', { key: entry.key, class: 'decision' },
      facts(place, entry.waiting && !answer ? 'The lead asked you' : whoOf(own), `${when(own.at)} at ${own.levelName}`, entry.work),
      entry.question && !isInRow && h('h4', { class: 'asked any' }, entry.question),
      [entry.flag, answer?.flag].filter(Boolean).map(flag => h('p', { class: 'flag' }, icon('flag'), h('span', { class: 'any' }, flag))),
      h('ul', {}, own.pick && !entry.options.includes(own.pick) && option(own.pick, true), entry.options.map(text => option(text, text === own.pick))),
      h('dl', { class: 'reasons' }, reasons.map(([name, text]) => [h('dt', { class: 'small soft' }, name), h('dd', { class: 'any' }, text)])),
      small(answer ? `Decision ${entry.id}, answered by decision ${answer.id}` : `Decision ${entry.id}`));
  }

  function review({ toReview, counts, markAllDigest, markAllCount }) {
    const { entry, answer, place } = toReview ?? {};
    const isAsking = ui.question?.kind === 'all';
    const isSearching = isSearchOn();
    const doing = ui.busy.get('review')?.word;
    const mark = (action, word) => () => {
      ui.reviewed = entry.key;
      press('review', word, 'panel_mark_decision', { action, ids: [entry, answer].filter(Boolean).map(({ key }) => key) });
    };
    const skip = () => {
      ui.reviewed = entry.key;
      ui.skipped = [...ui.skipped, entry.key];
      ui.busy.set('review', { word: undefined, after: turn });
      render();
      refresh();
    };
    const markAll = () => press('all', undefined, 'panel_mark_decision', { action: 'mark_all_read', digest: ui.question.digest }, () => {
      ui.question = undefined;
      note('all', 'Marked as read. They stay in History.');
    });
    const askAll = () => ask({ kind: 'all', opener: 'mark-all', digest: markAllDigest });
    return group('review', 'To review', counts.toReview, { isYours: true, beside: markAllCount > 0 && !isAsking && button('Mark all as read', askAll, { id: 'mark-all', off: isWaiting('all'), look: 'text-button' }) },
      isAsking && h('div', { key: 'all', id: 'question-all', class: 'question', tabindex: '-1' },
        h('p', {}, `Mark all ${markAllCount} as read without opening them? They stay in History.${isSearching ? ' This includes those the search hides.' : ''}`),
        h('div', { class: 'row' },
          button(isBusy('all') ? 'Marking' : 'Mark as read', markAll, { key: 'mark', off: isWaiting('all'), firm: true, look: 'button main' }),
          button('Cancel', closeQuestion, { off: isBusy('all') }))),
      noteAt('all'),
      entry
        ? [h('div', { key: 'head', id: 'head' }, decision(entry, answer, `${place} of ${counts.toReview}`)),
          noteAt('review'),
          h('div', { key: 'acts', class: 'acts row' },
            button(doing === 'read' ? 'Marking' : 'Read, next', mark('read', 'read'), { key: 'read', off: isWaiting('review'), firm: true, look: 'button main' }),
            button(doing === 'flag' ? 'Flagging' : 'Flag', mark('flag', 'flag'), { key: 'flag', off: isWaiting('review'), firm: true }),
            button('Skip', skip, { off: isWaiting('review'), firm: true }))]
        : h('p', { class: 'empty' }, !isSearching ? 'You have read them all.' : `No unread decision matches.${counts.toReviewInAll > 0 ? ` Without the search, ${counts.toReviewInAll} ${counts.toReviewInAll === 1 ? 'is' : 'are'} unread.` : ''}`));
  }

  function entryRow(list, entry, setFlag, boxFor) {
    const { key, source, waiting, question, pick, work, mark, at } = entry;
    const id = `${list}-${key}`;
    const isOpen = ui.openEntries.has(id);
    // A change of the level, which nobody reviews.
    const isLevel = source === 'owner' || source === 'pane';
    const isUnread = mark === undefined && !isLevel;
    const isFlagged = list === 'flagged' || mark === 'flagged';
    // The answer itself may be on a later page of History, or cleared.
    const answer = entry.answeredBy;
    const picked = waiting ? answer && `Answered: ${answer.pick}` : pick;
    const title = question || picked || 'Asked you';
    const open = () => {
      if (!ui.openEntries.delete(id)) ui.openEntries.add(id);
      show(id);
    };
    return h('li', { key, class: isUnread ? 'entry unread' : 'entry' },
      boxFor?.(key, title) || icon(isOpen ? 'down' : 'right', 'soft'),
      h('div', { class: 'grow' },
        h('div', { class: 'row top' },
          h('button', { type: 'button', id, class: 'name grow any', 'aria-expanded': String(isOpen), onclick: open }, h('span', { class: isOpen ? undefined : 'clip' }, title), isUnread && h('span', { class: 'unseen' }, ' (unread)')),
          h('span', { class: 'small soft' }, when(at))),
        // Opened, the decision itself says the pick, who decided and the work.
        !isOpen && [picked && picked !== title && h('p', { class: 'any clip' }, picked), facts(waiting ? 'The lead asked you' : whoOf(entry), work)],
        isOpen && h('div', { key: 'open', class: 'inner' }, decision(entry, undefined, undefined, true),
          waiting && picked && h('p', { class: 'any' }, picked),
          !isLevel && h('div', { class: 'row' }, button(isFlagged ? 'Unflag' : 'Flag', () => setFlag(!isFlagged, [key], undefined, id), { key: 'flag', firm: true, off: isWaiting(id) }))), noteAt(id)));
  }

  /** Whether the box or the answer on the page has a search. A cleared one stands until the next answer (D10). */
  const isSearchOn = () => ui.search.trim() !== '' || snap.isSearched;

  let searchTimer;
  function search(value) {
    ui.search = value;
    clearTimeout(searchTimer);
    const of = ui;
    searchTimer = setTimeout(async () => {
      await refresh();
      if (of !== ui || ui.search !== value || value.trim() === '' || misses > 0 || !snap.decisions) return;
      // History holds every decision that matches.
      const found = snap.decisions.counts.history;
      speak(found === 0 ? 'Nothing matches.' : `${counted(found, 'decision')} found.`);
    }, 300);
    render();
  }

  function decisions() {
    if (!snap.decisions) return [damaged(`Decisions can't be shown: ${snap.header.errors.decisions}.`)];
    const { flagged, history, counts, hasMoreHistory } = snap.decisions;
    const isSearching = isSearchOn();
    const isCut = part => snap.header.omitted.some(({ at, why }) => at === part && why === 'cap');
    const archive = snap.header.omitted.find(({ at }) => at === 'decisions.archive');
    const older = archive && h('p', { key: 'older', class: 'empty' }, `${archive.total - archive.kept} archived ${archive.total - archive.kept === 1 ? 'decision is' : 'decisions are'} left out until you review older ones.`);
    const { cleared = 0, clearable = 0 } = counts;
    if (counts.history === 0 && !isSearching && !older && cleared === 0) return [h('p', { class: 'empty alone' }, 'No decisions yet. The lead logs each one it takes, and you review them here.')];
    const none = h('p', { class: 'empty' }, isSearching ? 'Nothing matches.' : 'None.');
    const noHistory = cleared > 0 && !isSearching ? h('p', { class: 'empty' }, 'History is cleared. New decisions show here.') : none;
    // A row gives itself as the place, so a refusal stands beside its button.
    const setFlagIn = list => (isFlagged, ids, close, place = list) => press(place, undefined, 'panel_mark_decision', { action: isFlagged ? 'flag' : 'unflag', ids }, () => {
      speak(isFlagged ? 'Flagged.' : 'Unflagged.');
      close?.();
    });
    const choosing = chooser('flagged', flagged.map(({ key }) => key), 'Unflag', (ids, close) => setFlagIn('flagged')(false, ids, close));
    const clear = () => {
      search('');
      show('search');
    };
    const showMore = () => {
      ui.pages++;
      ui.busy.set('history', { word: undefined, after: turn });
      render();
      refresh();
    };
    // It can be taken back at any time, so it asks nothing first (D12).
    const setCleared = isCleared => () => press('history', isCleared ? 'clear' : 'show', 'panel_clear_history', { isCleared }, () => {
      ui.pages = 1;
      speak(isCleared ? 'History cleared. What still waits stays.' : 'The cleared decisions are back.');
    });
    const doing = ui.busy.get('history')?.word;
    const clearing = !isSearching && clearable > 0 && button(doing === 'clear' ? 'Clearing' : 'Clear history', setCleared(true), { key: 'clear', id: 'clear-history', firm: true, off: isWaiting('history'), look: 'text-button' });
    return [
      h('div', { key: 'find', class: 'find' }, icon('search'),
        h('input', { id: 'search', type: 'text', placeholder: 'Search decisions', 'aria-label': 'Search decisions', autocomplete: 'off', value: ui.search, oninput: ({ target }) => search(target.value) }),
        ui.search !== '' && h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Clear the search', onclick: clear }, icon('cross'))),
      review(snap.decisions),
      group('flagged', 'Flagged to revisit', counts.flagged ?? flagged.length, { folds: true, beside: choosing.beside },
        choosing.bar, noteAt('flagged'),
        flagged.length > 0 ? h('ul', { class: 'rows' }, flagged.map(entry => entryRow('flagged', entry, setFlagIn('flagged'), choosing.box))) : !isCut('decisions.flagged') && none,
        isCut('decisions.flagged') && h('p', { class: 'empty' }, 'Older flagged decisions are left out until you unflag some.')),
      group('history', 'History', counts.history, { folds: true, beside: clearing },
        noteAt('history'),
        history.length > 0 ? h('ul', { class: 'rows' }, history.map(entry => entryRow('history', entry, setFlagIn('history')))) : noHistory,
        // Older rows that were cut for room come with no press: asking for more pages gives the same.
        isCut('decisions.history') ? h('p', { class: 'empty' }, 'Older decisions are left out. Search to find them.') : hasMoreHistory && button('Show 50 more', showMore, { off: isWaiting('history') }),
        !isSearching && cleared > 0 && button(doing === 'show' ? 'Showing' : `Show ${cleared} cleared`, setCleared(false), { key: 'cleared', id: 'show-cleared', firm: true, off: isWaiting('history'), look: 'text-button' })),
      older,
    ];
  }

  // --- the foot: Incantation's line (M1 to M4), the plan usage (U1 to U6) and the level (A1 to A8) ---

  function micLine() {
    const { isMuted } = mic;
    const order = (command, taken) => () => press('mic', undefined, 'panel_mic_command', { command }, taken);
    const closed = () => {
      mic = undefined;
      micEndedAt = turn;
      ui.notes.delete('mic');
      speak('The mic is closed.');
    };
    return h('section', { key: 'mic', class: 'mic', 'aria-label': 'Incantation' },
      h('div', { class: 'row' },
        h('span', { class: 'word' }, isMuted ? 'The mic is muted' : 'The mic is open'),
        button(isMuted ? 'Unmute' : 'Mute', order(isMuted ? 'unmute' : 'mute'), { key: 'mic', off: isWaiting('mic'), firm: true }),
        button('Stop', order('stop', closed), { off: isWaiting('mic'), firm: true })),
      noteAt('mic'));
  }

  // From the outside in.
  const LIMITS = [
    { id: 'week', name: 'Week', short: 'week', r: 15.5, lasts: 7 * 1440 * MINUTE },
    { id: 'hours', name: '5 hours', short: '5h', r: 9.5, lasts: 300 * MINUTE },
  ];
  const OLD = 15 * MINUTE;

  // Before a tenth of the window has passed, the pace says too little.
  const PACE_FROM = 0.1;

  /** Where the limit lands at its reset if it goes on as it has since its window began (U4):
   *  `percent` and, past 100%, `earlyMs`, how long before the reset it runs out. Undefined
   *  before a tenth of the window, for a limit that has run out or used nothing, and with no reset. */
  function paceOf({ exact, lasts, resetsAt }) {
    if (resetsAt === undefined || Math.round(exact) >= 100 || !(exact > 0)) return undefined;
    const passed = lasts - (resetsAt - now);
    if (!(passed >= PACE_FROM * lasts) || resetsAt <= now) return undefined;
    const percent = exact * lasts / passed;
    return percent <= 100 ? { percent } : { percent, earlyMs: resetsAt - now - (100 - exact) * passed / exact };
  }

  /** A span as the pace's words read it, rounded: minutes under an hour, hours under a day, then days. */
  const roughly = ms => {
    const minutes = Math.max(1, Math.round(ms / MINUTE));
    return minutes >= 1440 ? `${Math.round(minutes / 1440)}d` : minutes >= 60 ? `${Math.round(minutes / 60)}h` : `${minutes}m`;
  };

  /** Where the limit's window is now, as a short tick across its ring (U4). */
  function timeMark({ r, lasts, resetsAt }) {
    const turned = 2 * Math.PI * Math.min(1, Math.max(0, 1 - (resetsAt - now) / lasts));
    const at = far => `${18 + far * Math.sin(turned)} ${18 - far * Math.cos(turned)}`;
    const d = `M${at(r - 2)}L${at(r + 2)}`;
    return [h('path', { class: 'mark-edge', d }), h('path', { class: 'mark', d })];
  }

  const rings = (limits, isLarge) => h('svg', { class: isLarge ? 'rings large' : 'rings', viewBox: '0 0 36 36', 'aria-hidden': 'true' },
    LIMITS.map(({ r }) => h('path', { class: 'track', d: round(r) })),
    isLarge && limits.filter(({ pace }) => pace).map(({ r, pace, isLow }) => arc(r, pace.percent, isLow ? 'ahead low' : 'ahead')),
    limits.map(({ id, r, percent, isLow }) => arc(r, percent, isLow ? 'arc low' : `arc ${id}`)),
    isLarge && limits.filter(limit => limit.resetsAt !== undefined).map(timeMark));

  const ANTIGRAVITY = 'antigravity';

  function planUsage() {
    const apps = new Map();
    for (const plan of snap.usage.map(plan => ({
      ...plan,
      limits: LIMITS.filter(({ id }) => plan[id]).map(limit => {
        const exact = plan[limit.id].percent;
        const percent = Math.round(exact);
        const one = { ...limit, ...plan[limit.id], exact, percent, isLow: percent >= NEARLY };
        return { ...one, pace: paceOf(one) };
      }),
    }))) {
      // Antigravity's quota groups are of one app, so they share a button (U1).
      const key = plan.harness === ANTIGRAVITY ? ANTIGRAVITY : plan.key ?? plan.harness;
      apps.set(key, [...(apps.get(key) ?? []), plan]);
    }
    const turnOver = key => event => {
      // The second click of a double click would undo the first.
      if (event.detail > 1) return;
      if (!openPlans.delete(key)) openPlans.add(key);
      // The button that takes the pressed one's place.
      wanted = `plan-${key}`;
      render();
    };
    const row = ({ id, name, percent, isLow, resetsAt, pace }) => h('p', { key: id, class: isLow ? 'limit small warn' : 'limit small' },
      icon(isLow ? 'warning' : id, isLow ? '' : `key-${id}`), h('span', { class: 'limit-name' }, name),
      h('span', { class: pace?.earlyMs === undefined ? 'pace soft' : 'pace warn' }, pace && (pace.earlyMs === undefined ? `on pace for ${Math.round(pace.percent)}%` : `runs out about ${roughly(pace.earlyMs)} early`)),
      h('span', { class: 'strong' }, `${percent}%`), h('span', { class: 'resets' }, resetsAt === undefined ? 'starts on use' : resetsIn(resetsAt, now)));
    // The whole part closes on a press, and its name is the button for the keyboard.
    const opened = key => (plan, index) => h('div', { key: `${key} ${index}`, class: `plan-open of-${plan.harness}`, onclick: turnOver(key) },
      rings(plan.limits, true),
      h('div', { class: 'grow' },
        h('p', { class: 'plan-name' },
          h('button', { id: index === 0 ? `plan-${key}` : undefined, type: 'button', 'aria-expanded': 'true', onclick: event => {
            event.stopPropagation?.();
            turnOver(key)(event);
          } }, key === ANTIGRAVITY ? `Antigravity: ${plan.name}` : plan.name),
          now - plan.readAt > OLD && h('span', { class: 'small soft' }, `read ${ageText(plan.readAt, now) ?? 'now'} ago`)),
        plan.limits.map(row)));
    const closed = ([key, plans]) => {
      const fullest = plans.flatMap(plan => plan.limits.map(limit => ({ ...limit, plan }))).reduce((a, b) => (b.percent > a.percent ? b : a));
      return h('button', { key, id: `plan-${key}`, type: 'button', class: `plan of-${fullest.plan.harness}`, 'aria-expanded': 'false', onclick: turnOver(key) },
        rings(fullest.plan.limits),
        h('span', {},
          h('span', { class: 'plan-name' }, fullest.isLow && icon('warning', 'warn'), key === ANTIGRAVITY ? 'Antigravity' : fullest.plan.name),
          h('span', { class: fullest.isLow ? 'plan-says small warn' : 'plan-says small soft' }, `${fullest.short} ${fullest.percent}%`)));
    };
    return h('section', { key: 'usage', class: 'usage', 'aria-label': 'Plan usage' },
      // An opened plan takes the place of its button, so no figure shows twice (U3).
      h('div', { key: 'plans', class: 'plans' }, [...apps].map(([key, plans]) => openPlans.has(key) && plans.map(opened(key))), [...apps].filter(([key]) => !openPlans.has(key)).map(closed)));
  }

  /** Moves the focus along a row of buttons. Only a press then chooses (X1). */
  function arrows(event) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    const all = [...event.currentTarget.querySelectorAll('button')];
    event.preventDefault();
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
  }

  function openGoal() {
    ui.goal = snap.autonomy.goal ?? '';
    show('goal');
  }
  function closeGoal() {
    ui.goal = undefined;
    show('level-3');
  }

  // Open, the part takes half a phone's screen, so there it starts closed, and the phone keeps its own choice (A9).
  const isFolded = () => (host.isPhone ? localStorage.getItem('autonomy') !== 'open' : turned?.isShut ?? snap.isAutonomyShut === true);

  /** Closes or opens the Autonomy part here at once. The service keeps the choice after that, or the phone its own, and no answer of the service turns the part. */
  async function turnAutonomy(isShut) {
    if (host.isPhone) {
      localStorage.setItem('autonomy', isShut ? 'shut' : 'open');
      return render();
    }
    const isSaving = turned?.isSaving === true;
    turned = { isShut, isSaving: true, after: Infinity };
    render();
    // The save under way sends the newest choice when it ends.
    if (isSaving) return;
    const { notes } = ui;
    notes.delete('fold');
    let sent, answer;
    do {
      sent = turned.isShut;
      answer = await host.call('panel_open_plan', { harness: 'autonomy', isOpen: !sent });
      if (answer.hasEnded) end();
      if (hasEnded) return;
    } while (sent !== turned.isShut);
    // A choice that was not kept stands on this page until the next press.
    turned = { isShut: sent, isSaving: false, after: answer.data ? turn : Infinity };
    if (answer.refused) note('fold', answer.refused, { stays: true, tone: 'warn', notes });
    render();
    // A question under way may be older than `after`, and its answer would not end the choice here.
    refresh();
  }

  function autonomy() {
    const { level, setAt, goal, guest } = snap.autonomy;
    // Rule A8 of the design.
    const wasReset = level === 1 && snap.decisions?.levelSource === 'pane';
    const off = isWaiting('level');
    // The second click of a double click on the closed part can land on a level.
    const pressLevel = one => event => {
      if (off || event.detail > 1) return;
      if (one === 3) return openGoal();
      setLevel(one);
    };
    const typeGoal = ({ target }) => {
      ui.goal = target.value;
      render();
    };
    // An open goal box keeps the part open, so its words are never out of sight (A9).
    const isShut = isFolded() && ui.goal === undefined;
    // The second click of a double click would undo the first.
    const turnOver = event => !(event.detail > 1) && turnAutonomy(!isShut);
    const since = setAt > 0 && h('span', { class: level === 3 ? 'small warn' : 'small soft' }, `since ${when(setAt)}`);
    const top = h('h3', { key: 'top', tabindex: '-1' }, ui.goal === undefined
      ? h('button', { id: 'autonomy', type: 'button', class: 'fold', 'aria-expanded': String(!isShut), onclick: turnOver },
        icon(isShut ? 'right' : 'down'), h('span', {}, isShut ? 'Autonomy: ' : 'Autonomy', isShut && LEVEL_NAMES[level]), (isShut || level === 3) && since,
        isShut && level === 3 && !goal && h('span', { class: 'small no-goal' }, 'No goal set'),
        isShut && wasReset && h('span', { class: 'small soft' }, 'Set back: the level kept here could not be confirmed'))
      : ['Autonomy', level === 3 && since]);
    const look = level === 3 ? 'autonomy turbo' : 'autonomy';
    if (isShut) return h('section', { key: 'autonomy', class: `${look} shut`, 'aria-label': 'Autonomy' }, top, noteAt('fold'), noteAt('level'), noteAt('raised'));
    return h('section', { key: 'autonomy', class: look, 'aria-label': 'Autonomy' },
      top,
      h('div', { class: 'levels', role: 'radiogroup', 'aria-label': 'Autonomy level', onkeydown: arrows }, [1, 2, 3].map(level => LEVEL_NAMES[level]).map((name, index) => {
        const isSet = level === index + 1;
        return h('button', { id: `level-${index + 1}`, type: 'button', role: 'radio', 'aria-checked': String(isSet), 'aria-disabled': off ? 'true' : undefined, tabindex: isSet ? '0' : '-1', onclick: pressLevel(index + 1) }, `${index + 1} ${name}`);
      })),
      ui.goal === undefined
        ? h('div', { key: 'says', class: 'says small' },
          h('p', { class: 'explains' }, wasReset && 'Set back to Manual: the level kept here could not be confirmed. ', LEVEL_LINES[level]),
          guest !== undefined && h('p', { class: 'any' }, `Set by someone who joined over Remote, ${guest}.`),
          (level === 3 || goal) && h('p', { class: 'goal any' }, goal ? `Goal: ${goal}` : 'No goal set here, so the lead asks you for one in its chat.', ' ',
            level === 3 && button(goal ? 'Change goal' : 'Add a goal', openGoal, { key: 'change', off, look: 'text-button inline' })))
        : h('div', { key: 'goal', class: 'goal-box' },
          h('label', { for: 'goal', class: 'strong' }, 'Goal for Turbo'),
          h('textarea', { id: 'goal', maxlength: '300', rows: '3', value: ui.goal, oninput: typeGoal }),
          small(`${counted(300 - ui.goal.length, 'character')} left. Name the work by repository and issue. With no goal, the lead asks you for one in its chat.`),
          h('p', { class: 'small warn' }, LEVEL_LINES[3]),
          h('div', { class: 'row' },
            button(level === 3 ? 'Save goal' : 'Set Turbo', () => setLevel(3, ui.goal.trim()), { key: 'set', off, firm: true, look: 'button main' }),
            button('Cancel', closeGoal, { off: isBusy('level') }))),
      noteAt('fold'), noteAt('level'), noteAt('raised'));
  }

  // --- the whole page (F1 to F4, L1 to L6, E1 to E3) ---

  const VIEWS = { sessions: ['Sessions', sessions], decisions: ['Decisions', decisions], pulls: ['Pull requests', pulls] };
  const ORDER = Object.keys(VIEWS);
  // With a chat open, a member's or the lead's, a page from 900 px shows Sessions beside it, and a narrower one shows the chat alone (W1a, M1).
  const isShown = id => (isTalking() && medium.matches ? id === 'sessions' : wide.matches || ui.view === id || (medium.matches && (id === 'sessions' || (ui.view === 'sessions' && id === 'decisions'))));

  function go(view) {
    const isSeen = isShown(view) && !isTalking();
    ui.chat = undefined;
    ui.scroll[ui.view] = scrollY;
    ui.view = view;
    // The owner comes back to these buttons (P3).
    still.clear();
    render();
    scrollTo(0, ui.scroll[view] ?? 0);
    mark(isSeen ? 'over' : 'new');
  }

  function tabs() {
    const counts = { sessions: waitingOnYou(), decisions: snap.decisions?.counts.toReviewInAll ?? 0 };
    const row = h('div', { key: 'tabs', class: 'tabs', role: 'tablist', 'aria-label': 'Views', onkeydown: arrows }, ORDER.filter(id => !medium.matches || id !== 'sessions').map(id =>
      h('button', { key: id, id: `tab-${id}`, type: 'button', role: 'tab', 'aria-selected': String(isShown(id)), 'aria-controls': `view-${id}`, tabindex: isShown(id) ? '0' : '-1', onclick: () => go(id) },
        VIEWS[id][0], badge(counts[id]))));
    // In two columns the list's title stands on the tabs' line, so both start on one line (W1). Its real heading is in the view.
    return medium.matches ? h('div', { key: 'tab-line', class: 'tab-line' }, h('span', { class: 'strong', 'aria-hidden': 'true' }, VIEWS.sessions[0], badge(counts.sessions)), row) : row;
  }

  const shortOf = id => id.slice(0, 8);

  /** The lead shown. One that is on the list no more has its id alone. */
  const shownLead = () => snap.leads.find(one => one.lead === snap.activeLead) ?? { shortId: shortOf(snap.activeLead) };

  /** A listed lead's title, and without one the start of its id. */
  const titleOf = id => {
    const one = (snap?.leads ?? []).find(({ lead: its }) => its === id);
    return one && (one.title || `chat ${shortOf(id)}`);
  };

  function leadBar() {
    const { harness, title: own, folder, shortId } = shownLead();
    const { title, says } = chatLines({ title: own, folder, shortId }, [harness]);
    return h('div', { key: 'lead', class: 'lead' }, h('span', { class: 'strong grow any clip' }, showHidden(title).kids), h('span', { class: 'small soft any' }, showHidden(says).kids),
      snap.canReadLead === true && !isLeadOpen() && button([icon('commented'), 'Chat'], () => openChatOf(LEADS_CHAT), { key: 'chat', id: 'lead-chat-open', firm: true, look: 'button main lead-chat', 'aria-label': 'Chat with the lead' }),
      button('Change', () => {
        change();
        mark('new');
      }, { look: 'text-button change' }), phoneRoom(), popOut());
  }

  /**
   * The page in Claude Desktop's Browser pane opens itself in the default browser, on the lead it shows, and stays
   * open itself (docs/security/brigade.md, "The Brigade panel in a browser"). The service says whether this page is in the pane.
   */
  const popOut = () => snap?.inPane === true && h('button', {
    key: 'popout', type: 'button', class: 'icon-button popout', 'aria-label': 'Open in your browser', title: 'Open in your browser',
    'aria-disabled': isWaiting('popout') ? 'true' : undefined,
    // The second click of a double click would open the page again and end the one just opened.
    onclick: event => !(event.detail > 1) && press('popout', undefined, 'panel_popout', {}, ({ isOpen, said }) => note('popout', said, isOpen ? {} : { stays: true, tone: 'warn' })),
  }, icon('popout'));
  /** The sign where no lead bar is: at the top right of the page. */
  const popOutLine = () => snap?.inPane === true && h('div', { key: 'popout-line', class: 'popout-line' }, popOut(), noteAt('popout'));

  /** The phone room, on every page (GRIM-712, GRIM-724). */
  const room = typeof createMultiplayer === 'function'
    ? createMultiplayer({ h, fill, call: host.call, render: () => {}, inFrame: host.app !== undefined, isPhone: host.isPhone === true, room: { tool: 'panel_room', path: 'brigade' } })
    : undefined;
  const phoneRoom = () => host.hasRoom !== false && room?.button();

  /** Where the page has signed in, it can sign out, from the list of leads (B5). */
  const signOut = () => host.leave && button('Sign out', async () => {
    unconfirmed = undefined;
    isLeaving = true;
    render();
    // A sign-in has ended only once the service says so, the browser's own too.
    const confirmed = () => {
      unconfirmed = undefined;
      end();
    };
    const isDone = await host.leave(confirmed);
    isLeaving = false;
    if (isDone) return confirmed();
    const isKept = host.hasKey?.() === true;
    unconfirmed = isKept
      ? 'The Brigade service did not confirm the sign-out, so this sign-in may still count. Type /brigade browser sign-out in the chat of a Claude Code lead.'
      : 'The Brigade service did not confirm the sign-out, so this page’s sign-in may still count. Opening the panel again from the same chat ends it.';
    if (!isKept) end();
    speak(unconfirmed);
    render();
  }, { look: 'text-button' });
  let isLeaving = false;
  /** What a Sign out that was not confirmed leaves to say. It is about the page, so it stays whichever lead is open. */
  let unconfirmed;
  const unconfirmedLine = () => unconfirmed && h('p', { key: 'unconfirmed', class: 'note small any warn' }, unconfirmed);

  /** The page as an app: on the kept port of this computer alone, whose page can be one (ADR 0103). */
  const install = host.hasKey && typeof createInstall === 'function' ? createInstall({ host, name: 'Brigade', tool: 'panel_keep', render: () => render() }) : undefined;
  function installButton() {
    const offer = install?.now();
    return offer && button(offer.label, offer.act, { key: 'install', look: 'text-button', off: offer.isBusy });
  }
  /** What stands under the install button and Sign out, or under the first alone on a lead. */
  function appLines() {
    const offer = install?.now();
    return (offer || unconfirmed) && h('div', { key: 'app-lines', class: 'app-lines' },
      offer && small(offer.says),
      offer?.failed && h('p', { class: 'note small any warn', role: 'status' }, offer.failed),
      unconfirmedLine());
  }
  /** What is about the page and not about a lead, at the foot of a page that shows no lead. */
  const foot = () => [h('div', { key: 'foot', class: 'foot' }, phoneRoom(), installButton(), signOut()), appLines()];
  /** A page from a lead's chat opens on the lead, and the signed-out app sends people to this button there. */
  const appTrouble = () => install?.now()?.isSignedOut && [installButton(), appLines()];

  const whole = (...kids) => [h('main', { key: 'whole', class: 'whole' }, kids)];

  const passage = ({ title, says }) => [h('h2', { tabindex: '-1' }, title), says.map(text => h('p', { class: 'soft' }, text))];

  const twoLines = ({ title, says }) => h('span', { class: 'grow two' }, h('span', { class: 'strong any clip' }, showHidden(title).kids), h('span', { class: 'small soft any' }, showHidden(says).kids));
  const leadRow = one => h('li', { key: one.lead }, h('button', { type: 'button', class: 'pick', onclick: () => choose(one.lead) },
    twoLines(chatLines(one, [one.harness])), h('span', { class: 'go small soft' }, 'Open')));
  /** What a row says once its chat was asked to lead. While it is asked, the button alone says so. */
  const ASK_SAYS = {
    taken: 'It leads once its current work is done. If that chat waits for an answer from you, give it there.',
    silent: 'That chat did not answer, so nothing changed. Press again, or type /head-chef in that chat.',
    failed: 'That chat could not load head-chef. Type /head-chef in that chat.',
    unseen: 'That chat loaded head-chef, but Brigade can\'t show it yet. Type /brigade in that chat.',
  };
  // Someone pressed Make lead here, or opened the form of a new one, so the page stays on the list.
  let staysOnList = false;
  function otherRow(one) {
    const { chat, title, folder, ask } = one;
    const place = `lead ${chat}`;
    const isAsking = ask === 'asking' || isBusy(place);
    const make = () => {
      staysOnList = true;
      return press(place, 'Asking', 'panel_make_lead', { chat }, () => {});
    };
    const name = title || `untitled chat${folder ? ` in ${folder}` : ''}`;
    return h('li', { key: chat },
      h('div', { class: 'other' }, twoLines(chatLines(one)),
        ask !== 'taken' && button(isAsking ? 'Asking' : 'Make lead', make, { key: 'make', firm: true, off: isAsking, 'aria-label': isAsking ? `Asking ${name}` : `Make ${name} a lead` })),
      !isAsking && ASK_SAYS[ask] && h('p', { key: 'ask', class: `note small any ${ask === 'taken' ? 'soft' : 'warn'}` }, ASK_SAYS[ask]),
      noteAt(place));
  }
  /** What came of a press for a chat that has left the list. */
  const goneChats = () => [...ui.notes.keys()].filter(place => place.startsWith('lead ') && !snap.otherChats?.some(({ chat }) => place === `lead ${chat}`)).map(noteAt);

  // --- a new head chef (brigade-panel C210 to C221, C241 to C249) ---

  /** How the last window stands, on every page (../service/new-lead.ts). */
  const START_SAYS = {
    open: 'The window is open. It leads once head-chef has loaded.',
    late: 'The window is open, but it does not lead yet. In that window, answer what it asks, then type /head-chef and what it should lead.',
    closed: 'The window has closed, so no head chef started. Start it again.',
    leads: 'The new head chef leads now.',
  };
  // The open form: { app, line, apps, folders, folder }, with no apps and folders until the service has answered.
  let form;
  // What came of asking Codex or Antigravity to open, on this page alone: the service keeps nothing of it.
  let askedSays;
  // As long as the service tells of a start (`shownMs` in ../service/new-lead.ts).
  const START_SHOWN_MS = 10 * MINUTE;
  // { command, until, after }: what opens it by hand when no window came, and the window that stood before it. It holds a one-time ticket, so it lives here alone.
  let startByHand;

  /** Asks what a new head chef can start in. Each answer has new keys, so the old ones go, and the picked folder stays by its name. */
  async function lookForFolders() {
    const mine = form;
    const picked = mine.folders?.find(({ key }) => key === mine.folder)?.name;
    delete mine.folders;
    await press('folders', 'Looking', 'panel_lead_folders', {}, ({ apps, folders }) => {
      if (form !== mine) return;
      Object.assign(mine, { apps, folders, folder: (folders.find(({ name }) => name === picked) ?? folders[0])?.key });
      if (document.activeElement?.id === 'start-form') wanted = 'start-app';
    });
  }
  function openForm() {
    staysOnList = true;
    form = { app: 'claude-code', line: '' };
    startByHand = askedSays = undefined;
    for (const place of ['folders', 'start', 'starting']) ui.notes.delete(place);
    wanted = 'start-form';
    void lookForFolders();
  }
  function closeForm() {
    form = undefined;
    show('start-open');
  }
  async function startLead() {
    const mine = form;
    if (!mine || isWaiting('start')) return;
    const { app, folder } = mine;
    const line = mine.line.trim();
    const takesLine = app === 'claude-code';
    if (takesLine && !folder) return;
    const inputs = takesLine ? { folder, ...(line && { line }) } : { app, ...(app === 'codex' && folder && { folder }) };
    // Read now: a page that shows a lead when the answer comes is told of no window.
    const after = snap?.startingLead?.window;
    const { data } = await press('start', 'Opening', 'panel_start_lead', inputs);
    // Also when the page shows a lead by now: nobody else has the command.
    if (data) {
      if (data.says) speak(askedSays = data.says);
      startByHand = data.command && { command: data.command, until: Date.now() + TICKET_MS, after };
      if (form === mine) closeForm();
      render();
    }
    // The service knows its key no more, so the list is an old one.
    if (!data && form === mine && ui.notes.get('start')?.text.includes('That folder is not on the list')) void lookForFolders();
  }

  function startForm() {
    const { app, apps, folders, line } = form;
    const isOpening = isBusy('start');
    const { name, says, saysNoFolder, refused } = apps?.find(one => one.app === app) ?? {};
    const isClaude = app === 'claude-code';
    const isReady = folders && !refused;
    // An app with no `saysNoFolder` takes no folder (`AppOffer` in ../service/new-lead.ts).
    const hasFolder = isReady && saysNoFolder && folders.length > 0;
    const canStart = isReady && (hasFolder || !isClaude);
    return h('div', { key: 'start-form', id: 'start-form', class: 'start', role: 'group', 'aria-labelledby': 'start-title', tabindex: '-1' },
      h('h3', { id: 'start-title' }, 'Start a new head chef'),
      apps && [
        h('label', { for: 'start-app', class: 'strong' }, 'App'),
        h('select', { key: 'app', id: 'start-app', 'aria-describedby': 'start-place', disabled: isOpening ? true : undefined, onchange: ({ target }) => {
          form.app = target.value;
          ui.notes.delete('start');
          render();
        } }, apps.map(one => h('option', { key: one.app, value: one.app, selected: one.app === app }, one.name)))],
      refused && h('p', { key: 'refused', id: 'start-place', class: 'note small any warn' }, unmarked(refused)),
      hasFolder && [
        h('label', { key: 'folder', for: 'start-folder', class: 'strong' }, 'Folder'),
        h('select', { key: folders[0].key, id: 'start-folder', 'aria-describedby': 'start-place', onchange: ({ target }) => (form.folder = target.value) },
          folders.map(({ key, name }) => h('option', { key, value: key, selected: key === form.folder }, showHidden(name).kids.map(kid => kid.kids?.[0] ?? kid).join(''))))],
      hasFolder && isClaude && [
        h('label', { key: 'line', for: 'start-line', class: 'strong' }, 'What it should lead', h('span', { class: 'soft' }, ' (optional)')),
        h('input', {
          id: 'start-line', type: 'text', maxlength: '500', autocomplete: 'off', placeholder: 'Get the open pull requests ready', value: line,
          oninput: ({ target }) => (form.line = target.value), onkeydown: ({ key, isComposing }) => key === 'Enter' && !isComposing && startLead(),
        })],
      isReady && h('p', { key: 'place', id: 'start-place', class: canStart ? 'small soft any' : 'any' }, hasFolder || !saysNoFolder ? says : saysNoFolder),
      !folders && isBusy('folders') && small('Looking for your apps and folders.'),
      noteAt('folders'),
      isOpening && isClaude && small('Opening a window on the computer that runs Brigade.'),
      noteAt('start'),
      h('div', { class: 'row' },
        canStart && button(isOpening ? 'Opening' : isClaude ? 'Start' : `Open in ${name}`, startLead, { key: 'start', off: isWaiting('start') || isBusy('folders'), firm: true, look: 'button main' }),
        button('Not now', closeForm, { key: 'close', off: isOpening })));
  }
  /** The button or its form, and over them how the last start stands. */
  function startPart(look = 'button wide') {
    if (startByHand && !isAhead(startByHand.until)) startByHand = undefined;
    const { state, lead: started } = snap.startingLead ?? {};
    return h('div', { key: 'start', class: 'starts' },
      state && !startByHand && h('div', { key: 'state', class: 'row' },
        h('p', { class: `small any grow ${state === 'late' || state === 'closed' ? 'warn' : 'soft'}` }, START_SAYS[state]),
        state === 'leads' && button('Open', () => choose(started), { key: 'open', 'aria-label': 'Open the new head chef' })),
      noteAt('starting'),
      startByHand && h('div', { key: 'by-hand', class: 'question' },
        h('p', { class: 'small any' }, 'No terminal window opened. To start the head chef, paste this command into a terminal on this computer within 10 minutes.'),
        h('p', { id: 'line-start', class: 'line any' }, startByHand.command),
        h('div', { class: 'row' }, copyButton('start')),
        noteAt('copy start')),
      askedSays && h('p', { key: 'asked', class: 'small any' }, askedSays),
      form ? startForm() : button('Start a new head chef', openForm, { key: 'open-form', id: 'start-open', look }));
  }

  /** The Codex and Antigravity chats used in the last 24 hours (brigade-panel C222). Nothing in Brigade can act on one, so no row has a button. */
  function recentPart() {
    const { recentChats: chats = [], recentFrom: { codex, antigravity } = {} } = snap;
    return (chats.length > 0 || codex || antigravity) && [
      group('recent', 'Recent in Codex and Antigravity', chats.length || (codex === 'looking' || codex === 'failed' ? undefined : 0), { folds: true },
        small('These apps don\'t tell Brigade which chats are open, so this shows the last 24 hours, up to 10 each. To lead from one, ask for head-chef in that chat. That needs grimoire in the app.'),
        antigravity && small('With grimoire in Antigravity, a chat there shows once a message is sent in it while Brigade runs. It goes by the first line that Brigade saw.'),
        codex === 'looking' && small('Looking for Codex chats.'),
        chats.length > 0 && h('ul', { class: 'rows' }, chats.map((one, n) =>
          h('li', { key: n }, h('div', { class: 'other' }, twoLines(chatLines(one, [one.app === 'codex' ? 'Codex' : 'Antigravity']))))))),
      codex === 'failed' && h('p', { key: 'recent-failed', class: 'note small any warn' }, 'Brigade could not read Codex\'s chats. Open Codex, and check that it is signed in and up to date. Its chats show here within 5 minutes.')];
  }

  /** With no lead: what one is and, where the page can start one, the button and then why a chat may be missing. In an app, how its chat comes to lead. */
  function noLead() {
    const { title, says } = host.words.none;
    const lead = 'A lead is a chat that starts other sessions for you, briefs them, and brings what needs you here.';
    return snap.otherChats
      ? [passage({ title, says: [lead] }), noteAt('unseen'), startPart('button main wide'), recentPart(), group('missing', 'A chat of yours is missing here?', undefined, { folds: true }, says.map(text => h('p', { class: 'soft' }, text)))]
      : passage({ title, says: [lead, ...says] });
  }

  /** The leads to pick from. In a browser and on a phone the open chats that lead nothing are beside them (brigade-panel C201). */
  function picker() {
    const { leads, otherChats: others } = snap;
    const rows = h('ul', { key: 'leads', class: 'rows' }, leads.map(leadRow));
    return whole(
      popOutLine(),
      passage(host.words.pick),
      noteAt('unseen'),
      others === undefined ? rows : [
        leads.length > 0 && [h('h3', { key: 'leading' }, 'Leading now'), rows],
        startPart(),
        others.length > 0 && [
          h('h3', { key: 'others' }, 'Other open chats'),
          h('p', { key: 'how', class: 'small soft' }, 'Make lead types /head-chef in that chat for you.'),
          h('ul', { key: 'chats', class: 'rows' }, others.map(otherRow))],
        goneChats(),
        recentPart()],
      foot());
  }

  function notTold() {
    const { level } = snap.autonomy;
    const told = () => {
      untold.delete(snap.activeLead);
      render();
    };
    return h('section', { key: 'not told', class: 'notice warn' }, icon('warning'), h('div', { class: 'grow' },
      h('p', {}, `The level is ${LEVEL_NAMES[level]}, but the lead was not told. Send this in its chat:`),
      h('p', { id: 'line-level', class: 'line any' }, levelLine(level)),
      h('div', { class: 'row' }, snap.canReadLead ? button('Write it in Chat', () => writeInChat(levelLine(level)), { key: 'chat' }) : copyButton('level'), button('I told it', told)),
      noteAt('copy level')));
  }

  /** That the app on the phone stops soon, or has, with what to do: here too, since nobody opens the phone room's popup to learn it. */
  const roomLines = () => (Array.isArray(snap.roomNotices) ? snap.roomNotices : []).map(({ text, next }) =>
    h('section', { key: text, class: 'notice warn' }, icon('warning'), h('div', { class: 'grow any' }, h('p', {}, text), h('p', {}, next))));

  /** The owner's sentence (brigade-panel C42 to C45). */
  function vouch() {
    const sent = () => {
      vouched = codeOf(snap.sentence);
      speak('Brigade messages now come in here');
      render();
      if (canWake() && !wakeLoopOn) void runWakes();
    };
    return h('section', { key: 'vouch', class: 'notice' }, h('div', { class: 'grow' },
      h('p', {}, 'Send this here once, as your own message, to let the lead\'s Brigade messages in:'),
      h('p', { id: 'line-sentence', class: 'line any' }, snap.sentence),
      h('p', { class: 'soft' }, 'Until then the lead gets them at its next Brigade call.'),
      h('div', { class: 'row' }, copyButton('sentence'), button('I sent it', sent)),
      noteAt('copy sentence')));
  }

  /** The page asked once and does not ask again, so it says when that was. */
  const whoWaits = () => (counts.length === 0
    ? h('p', {}, host.words.none.says[0])
    : h('p', { class: 'strong any' }, waiting.length > 0 ? `Waiting on you: ${waiting.join(', ')}` : 'No session waits on you', h('span', { class: 'small soft' }, ` (as of ${clock(countedAt)})`)));

  /** What a refusal of the page's question says to do instead. */
  const wayOut = () => refusal?.split('\n').find(line => line.startsWith('NEXT: '))?.slice('NEXT: '.length);

  /** All that there is of the page in the chat (R1). */
  const inChat = () => h('main', { key: 'chat', class: 'in-chat' },
    waiting && whoWaits(),
    counts && h('ul', { class: 'facts' }, counts.map(text => h('li', {}, text))),
    refusal && h('p', { class: 'warn any' }, refusal.split('\n')[0]),
    isUnanswered && h('p', { class: 'warn any' }, 'The Brigade service does not answer.'),
    h('p', { class: 'soft' }, wayOut() ?? ((isUnanswered && host.words.lost) || host.words.chat)),
    host.canExpand() && button('Expand', expand, { firm: true }),
    noteAt('expand'));
  async function expand() {
    const kept = await host.expand();
    if (kept) note('expand', kept, { stays: true, tone: 'warn' });
    render();
  }

  function page() {
    if (isDocked === false) return [inChat()];
    if (isLeaving) return whole(passage({ title: 'Signing out', says: ['This takes half a minute at most.'] }));
    if (hasEnded && (host.isSignedOut?.() || (!unconfirmed && install?.isApp() && !host.hasKey()))) return whole(passage({ title: 'This app is signed out', says: ['Open the Brigade page from a lead’s chat in your browser, then press Keep the app signed in.'] }));
    if (hasEnded) return whole(passage(host.words.end), unconfirmedLine());
    if (host.isElsewhere?.()) return whole(h('h2', { tabindex: '-1' }, 'Brigade is open in another window.'), button('Use it here', host.useHere, { key: 'here' }), unconfirmedLine());
    if (isOther) return whole(h('p', { class: 'any' }, OTHER_VERSION));
    if (!snap) {
      if (isStale()) return whole(h('p', { class: 'soft any' }, refusal?.split('\n')[0] ?? 'The Brigade service does not answer. The panel keeps trying.'), (wayOut() ?? host.words.lost) && h('p', { class: 'soft any' }, wayOut() ?? host.words.lost), unconfirmedLine());
      return isAhead(askedAt + HALF_SECOND) ? [] : whole(h('p', { class: 'soft' }, 'Connecting to the Brigade service.'));
    }
    if (!snap.activeLead && !snap.leads?.length && !snap.otherChats?.length) {
      // After a start of the service each lead takes a moment to come.
      const isLooking = host.signedInAt !== undefined && isAhead(host.signedInAt() + LOOKS_FOR);
      return whole(roomLines(), popOutLine(), isLooking ? h('p', { class: 'soft' }, 'Looking for open leads.') : noLead(), goneChats(), foot());
    }
    if (!snap.activeLead) return [...roomLines(), ...picker()];
    const isLeads = isLeadOpen();
    const talking = isLeads || chatCard();
    const talk = () => (isLeads ? leadChat() : chat(talking));
    return [
      h('header', { key: 'header' },
        snap.fallbackMode && leadBar(),
        snap.fallbackMode && appTrouble(),
        noteAt('popout'),
        isStale() && h('div', { key: 'stale', class: 'notice warn' }, icon('warning'), h('p', {}, staleWords())),
        roomLines(),
        untold.has(snap.activeLead) && notTold(),
        snap.sentence && !snap.fallbackMode && !isVouched() && vouch(),
        unconfirmed && h('div', { key: 'sign-out', class: 'notice warn' }, icon('warning'), unconfirmedLine()),
        ui.notes.has('wake') && h('div', { key: 'wake', class: 'notice warn' }, icon('warning'), noteAt('wake')),
        !wide.matches && !(talking && !medium.matches) && tabs()),
      talking && !medium.matches
        ? h('main', { key: 'talking', class: 'views talking' }, talk())
        : h('main', { key: 'views', class: talking ? 'views with-chat' : 'views' }, ORDER.map(id => {
          const isPanel = !wide.matches && !(medium.matches && id === 'sessions');
          return h('div', { key: id, id: `view-${id}`, class: `view ${id}`, hidden: !isShown(id), role: isPanel ? 'tabpanel' : undefined, 'aria-labelledby': isPanel ? `tab-${id}` : undefined },
            isShown(id) && [h('h2', { class: 'view-title', tabindex: '-1' }, VIEWS[id][0]), VIEWS[id][1]()]);
        }), talking && h('div', { key: 'chat', class: 'view chat-view' }, talk())),
      h('footer', { key: 'footer' }, mic && micLine(), snap.header.errors.usage !== undefined && damaged(`Plan usage can't be shown: ${snap.header.errors.usage}.`), snap.usage.length > 0 && (medium.matches || ui.goal === undefined) && planUsage(), autonomy()),
    ];
  }

  // --- what starts it all ---

  // A website can bring up the app's window under a double click, so a press on it counts only once the window has been up
  // for half a second, and so does Enter, which sends what stands in a chat's box. The click that brings the focus itself
  // counts, but for a double click's second: it went to this page from its start. A page that the service let in by its link
  // is the one that the person opened, unless it has a window of its own.
  if (host.mustPick) {
    let shownAt = Date.now();
    let focusAt = -Infinity;
    let downAt = -Infinity;
    window.addEventListener('focus', () => (focusAt = Date.now()));
    document.addEventListener('visibilitychange', () => (shownAt = Date.now()));
    document.addEventListener('pointerdown', () => (downAt = Date.now()), true);
    const stopEarly = event => {
      const isBringing = !(event.detail > 1) && Math.abs(downAt - focusAt) <= 50;
      const since = Math.max(shownAt, isBringing ? -Infinity : focusAt);
      if (!(host.mustPick() || install?.isApp()) || Date.now() - since >= HALF_SECOND) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener('click', stopEarly, true);
    document.addEventListener('keydown', event => {
      if (event.key === 'Enter') stopEarly(event);
    }, true);
  }
  host.onElsewhere?.(() => render());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return clearTimeout(nextLook);
    still.clear();
    render();
    refresh();
    followLead();
  });
  document.addEventListener('keydown', event => {
    // A key held down would press again what it has just opened.
    if (event.repeat && event.key === 'Enter' && event.target.tagName === 'BUTTON') return event.preventDefault();
    if (event.key !== 'Escape') return;
    const asked = ui.question;
    if (ui.chatStop) {
      if (!isBusy(`chat ${ui.chat}`)) {
        ui.chatStop = false;
        wanted = 'chat-stop';
        render();
      }
    } else if (isLeadOpen() && !asked && ui.goal === undefined) closeChat();
    else if (chatCard() && !asked && ui.goal === undefined) {
      // Esc leaves a narrow chat for the list, and on a wide page puts the focus back on its row (M1, M2).
      if (!medium.matches) closeChat();
      else {
        wanted = `card-${chatCard().uid}`;
        render();
      }
    } else if (asked && !event.target.closest('.goal-box')) {
      if (!asked.isSending && !isBusy(asked.kind === 'all' ? 'all' : `card ${asked.uid}`)) closeQuestion();
    } else if (ui.goal !== undefined && !isBusy('level')) closeGoal();
    else if (Object.values(ui.chosen).some(Boolean)) {
      // Escape ends choosing, as Cancel does (C11).
      ui.chosen = {};
      render();
    } else if (form && !snap?.activeLead && !isBusy('start')) closeForm();
  });
  window.addEventListener('resize', render);
  render();
  (async () => {
    lead = (await host.opened) || undefined;
    mustPick = host.mustPick?.() ?? false;
    const place = host.trail?.state?.place;
    if (place) {
      lead = place.lead ?? undefined;
      mustPick = place.lead === null;
    }
    host.onDocked(dock);
    // `dock` starts `ui` anew, so this comes after it. Its first question names the lead, so that comes before.
    if (place) Object.assign(ui, { view: place.view, chat: place.chat ?? undefined });
  })();
})();

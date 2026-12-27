// The short French lines that the listener says by itself (GRIM-823): the one list of them. Each has an English one that it
// stands in for in a French conversation. The owner chooses them by ear.

/** While the chat thinks, by preset. They play when the person has ticked any of the starter words. */
export const FRENCH_CUES = Object.freeze({
  wisp: Object.freeze(['Un instant.', 'Je regarde.', 'Voyons voir.']),
  crisp: Object.freeze(['Un instant.', 'Je vérifie.', "Je m'en occupe."]),
  playful: Object.freeze(['Hmm, attends.', 'Voyons voir.', 'Je regarde.']),
  quiet: Object.freeze(['Un instant.', 'Je vérifie.']),
});

/** What asks for a turn in a group room, in the order of ASK_WORDS in listener/ask-turn.mjs. */
export const FRENCH_ASK_WORDS = Object.freeze(['Hé !', 'Oh !', 'Euh…', 'Ouh !']);

/** During a long job, taken in turn. */
export const FRENCH_PROGRESS = Object.freeze(['Je continue.', "J'y travaille encore.", 'Je suis toujours dessus.']);

/** Said once, in the English voice, when French is on disk and can't speak. */
export const FRENCH_LOST = "My French voice isn't working, so I'll go on in English.";

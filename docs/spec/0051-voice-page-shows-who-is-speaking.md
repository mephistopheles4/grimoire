# Spec: the voice page shows who is speaking

Status: Revision 1, approved by the lead (decision 17, the head-chef lead’s pick at level 3, for the owner’s review). The owner approved the look on the prototype, `brigade/voice/speakers.html` (decision 16, as the lead passed it on). In force when the owner merges it.

Request: GRIM-220, step 2. It builds on [spec 0034](0034-incantation-from-a-phone.md), revision 15 (every mic open at once, each turn tagged by its device), and on [spec 0035](0035-voice-page-shows-who-said-what.md) (who said a line, from its tag). It adds one field to `voice_view` and one file the listener writes. It changes no heard word's road.

Tier: Standard. No label of the sensitive list matches: no sign-in, key, crypto or stored data changes. One new data flow, the names of who is heard now to every joined phone, is set out in S4.

## S1. What it is for

**Objective.** In multiplayer voice several mics are open at once, and the state word says only `Hearing`. The page also says whose voice it is hearing now, as initials beside the creature, under the word, on the PC's page and on every joined phone's.

The owner's words, as the lead passed them on: "I think we want to show the initials of the speaker. I think we should start with an impeccable prototype first, please." On the prototype's three questions: "Yes, yes, neutral".

**Trade-off.** Interaction capability against privacy: a phone's page gets the names of the others in the room while they speak (S4). The owner's ask decides: seeing who speaks is the point of the feature. No heard word and no phone's name goes with them.

## S2. What the page shows

As the approved prototype draws it. The page's DESIGN.md gains rule I41 with these words.

1. **When.** Only while the state word is `Hearing`, and only while at least one phone is joined (decision 16: "yes"): on the joined list, as the band counts them, so a phone whose page closed counts until it is removed or ages out. Alone at the PC, nothing changes.
2. **Where.** A column of chips at the left edge of the creature's place (I4), under the state word, so the creature's head keeps the top middle while it hears (0035, S4). As many chips as fit in the place's height, 40 px each; when more are heard, the last chip is a count, `+n`, in `soft` with no ring. In a pane under 420 px high, where the place is not drawn, smaller chips of 26 px stand in the row after the word.
3. **A chip.** A circle of 34 px with a 1 px `edge` ring on `ground`, so its letters keep 4.5 to 1 on the creature, and the letters in `text` at 600. Neutral, the same for everyone (decision 16: "neutral"): the state's colours stay on the creature alone (I5). Nothing moves: a chip comes and goes at once (X6).
4. **The letters.** One word of a name gives its first letter, `Sam` gives `S`; more words give the first letters of the first and the last, `Noor Haddad` gives `NH`; hyphens split words. Letters are whole graphemes, in any script, upper-cased by the page's locale. Where two chips shown at once would have the same letters, each shows its first word instead, cut at 8 graphemes.
5. **Who each chip is.**

   | Heard by | The chip |
   | --- | --- |
   | This computer's mic, with no display name set | the mic sign: the PC's mic hears whoever is in the room, so it names a place, not a person (I34) |
   | This computer's mic, with the owner's display name | the name's letters |
   | The owner's own phone ("This is me") | the display name's letters, or with none the phone sign |
   | Another phone | the person's letters |

6. **For how long.** A chip stays about a second after its person stops, so it does not flicker between words (decision 16: "yes"), and goes at once when the word leaves `Hearing`. Chips keep the order their people started in.
7. **A screen reader** reads the group, not the chips: `Hearing Sam, on a phone and you, on the PC mic.` On a phone its own person is `you` and the PC's mic is `the PC mic`. It is not in the live region (I24).

## S3. How it reaches the page

1. **The listener** writes `run/speakers` beside `run/levels`: one line of JSON, `{"stamp":<epoch ms>,"tags":[...]}`. Each item is a source its gate hears now (a turn is open) or heard within the last 1000 ms: `""` for this computer's mic (the recorder or the PC's page, 0044), or that phone's tag (0034, S9.1), at most 7, in the order each started. It writes the file when the list changes and on the heartbeat, as it writes `run/levels`, and never a heard word.
2. **The service** reads the file with the levels (`readMic`), at most 4 KB. It takes the list only with a stamp within `FRESH_MS` of now, as `parseLevels` does, and only items that are `""` or a tag of 0035's S3.7; any other shape is no list.
3. **`voice_view`** gains `speakers`, while the mic's word is `hearing` and at least one phone is joined, else none: an array of `{ from: 'mic' | 'phone', who?: string, host?: true, me?: true }`. `who` is the person's name. The owner's own mic and phone have `host`, and `who` is the display name, absent when none is set. `me` marks, on a phone's view, that phone's own entry. No tag and no phone's name is in it.
4. **The page** draws S2 from `speakers` alone. A page that gets none draws as today.

## S4. Who sees the names

Today a phone's page gets the owner's display name and no other person's name, and no `lines` (0034, S10; 0035, S3.6). With this spec every joined phone, and the PC's page, gets the names of the people heard now, while they speak, as each typed it to join (0034, S6.1). That is the feature. It gets no heard word, no phone's name, and no name of a person who is not speaking.

`docs/security/brigade.md`, "What the page shows", gains: "While voice hears someone and a phone is joined, every page, a phone's included, gets who is heard now: the display name or the person's name of each source, never a heard word or a phone's name." The threat model's assets are unchanged: names are already held by the service and shown on the PC's page.

## S5. How it is built

- `skills/incantation/scripts/lib.mjs`: `speakersPath`. `listen.mjs`: each source's last heard time, and the file written with `run/levels` (S3.1).
- `brigade/mic-view.ts`: `speakersFile` and `parseSpeakers`. `brigade/service/mic.ts`: `readSpeakers`.
- `brigade/voice/browser.ts`: `speakers` in `view`, from the tags by the same `TAGS` as `heardLine`, with the owner's name as `named` gives it. `VoiceBrowserOptions` gains `joined(): number`, and the phone route its caller's tag, for `me`.
- `brigade/service/service.ts`: `joined` from the phone store's joined phones. `brigade/service/phone.ts`: passes the phone's own tag.
- `brigade/voice/page.js` and `page.css`: the chips (S2), with the prototype's rules. `DESIGN.md`: I41. `speakers.html` stays as the prototype, beside `states.html`.
- `brigade/voice/DESIGN.md`: I41. `docs/security/brigade.md`: the line of S4.

**Checks:** `athanor run check`, and `node --test brigade/voice/browser.test.mjs brigade/service/phone.test.mjs tests/incantation-page.test.mjs`.

**Never:** a heard word in `run/speakers` or in `speakers`; a phone's name, or a tag's text, to a page; `speakers` while no phone is joined.

## S6. Claims

1. While two sources are heard at once with a phone joined, the PC's page shows a chip for each, under `Hearing`, in the order they started, and a phone's page shows the same people.
2. A source stays listed 1000 ms after its turn last held voice (the gate's own end of speech comes first), while the word stays `Hearing`, and every chip goes when the word changes.
3. With no phone joined, `voice_view` has no `speakers`, and the page draws no chip.
4. The letters follow S2.4, across scripts and for two people with the same letters; the PC's mic is the mic sign with no display name and the name's letters with one; a phone's own entry is `me`.
5. A `run/speakers` that is stale, too big, or holds anything but `""` and tags of 0035's S3.7 gives no `speakers`.
6. `run/speakers` holds only tags and `""`, never a heard word; `speakers` holds no heard word, no tag text and no phone's name.
7. The chips look as on the approved prototype, in light and dark, at 300 px wide and under 420 px high. The owner says yes on the built page, on GRIM-220. Met: the owner approved the built page from its screenshots at f148982d ("approved", typed in the lead’s chat and passed on by the lead, decision 20).
8. Where the creature has no place, at most three chips stand in the row after the word, the last a `+n` count when more are heard (S2.2).

## S7. Not in this version

The page in Antigravity and Codex, whose server is `voice.ts`; a chip that shows how loud its person is; a colour for each person; a name on hover.

Two phones joined under the same person and phone name share one tag (0034, S9.1), so they are one chip, and each of them reads it as its own. The chat cannot tell their lines apart either; joining under another name is the way out.

## S8. Questions for the owner

1. **Names to every phone (S4).** Each joined phone sees the names of the others while they speak. Decided yes: every joined phone may see the names of the people speaking, and no heard word, tag or phone's name goes with them. This is the head-chef lead’s flagged pick at level 3, not the owner’s answer (decision 17); the owner reviews it at the merge.

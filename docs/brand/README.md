# Brand marks

Eight marks, one for the repository and one for each skill. Every mark is one
24-unit SVG box drawn in the drafting language the pages use: paper, ink, and
amber for the one thing that asks to be looked at.

| Mark | Subject | Files |
| --- | --- | --- |
| grimoire | the repository | [`grimoire/`](grimoire) |
| eagle-eye | `skills/eagle-eye/` | [`eagle-eye/`](eagle-eye) |
| groundtrack | `skills/groundtrack/` | [`groundtrack/`](groundtrack) |
| contract | `skills/contract/` | [`contract/`](contract) |
| head-chef | `skills/head-chef/` | [`head-chef/`](head-chef) |
| incantation | `skills/incantation/`, not yet built ([#208](https://github.com/mephistopheles4/grimoire/issues/208)) | [`incantation/`](incantation) |
| oracle | `skills/oracle/` | [`oracle/`](oracle) |
| mirari | `skills/mirari/` | [`mirari/`](mirari) |

<p>
  <img src="grimoire/grimoire-mark.svg" width="96" alt="grimoire mark">
  <img src="eagle-eye/eagle-eye-mark.svg" width="96" alt="eagle-eye mark">
  <img src="groundtrack/groundtrack-mark.svg" width="96" alt="groundtrack mark">
  <img src="contract/contract-mark.svg" width="96" alt="contract mark">
  <img src="head-chef/head-chef-mark.svg" width="96" alt="head-chef mark">
  <img src="incantation/incantation-mark.svg" width="96" alt="incantation mark">
  <img src="oracle/oracle-mark.svg" width="96" alt="oracle mark">
  <img src="mirari/mirari-mark.svg" width="96" alt="mirari mark">
</p>

## The marks

**grimoire.** An inverted chevron reading as an open volume: two page planes
splayed from a spine, knocked out of an ink square, with two hairline rules per
side implying leaves. It is the author's chevron-A monogram turned upside down.
The A is the author, the ∨ is the author's book.

**eagle-eye.** A circle with an inscribed triangle and a chord, knocked out of
an ink square. Alchemical at a glance, a setting-out drawing up close. The
triangle's apex is detached and floated clear, exploded-view style, and filled
amber: the finding pulled out of the assembly for inspection.

**groundtrack.** A railway track through a quarter turn, drawn in plan. Five
sleepers rotate from horizontal at the entry to vertical at the exit, so the
bottom reads as a stack of bars and the top has become a track. A short straight
run continues past the turn, and the amber sleeper at its head is the cursor.

**contract.** A sheet of terms, three clause rules with the last one short, and
an amber disc pressed across the sheet's right edge. The disc is the agreed
terms, the ones the person settled and the built file is generated from. The
disc is the amber; a hairline ring inside it gives it depth at large sizes and
is dropped in the small variants.

**head-chef.** One loop above three, the head chef running the brigade's
loops one level up. Hairlines carry the brief down from the upper loop to each
of the three below and are dropped in the small variants. The amber loop is the
session that has just reported back.

**incantation.** A quiet line held inside a ring, the room's sound kept on the
machine. A hairline chord above the line is the energy gate, the level speech
must reach to count. One amber peak rises from the line through the gate: the
utterance that clears it and becomes a turn. The gate is dropped in the small
variants.

**oracle.** Two intersecting circular arcs forming a 2:1 horizontal vesica on an
ink square, with hairline setting-out axes and a tangent inner ring. The
centered amber disc is the calm focus holding the big picture. The hairlines and
inner ring are dropped in the small variants.

**mirari.** Arched mirrors that shrink and drift off to one side, as two facing
mirrors do: thinking about your own thinking. The corners and crowns of all four
arches sit on straight lines from the largest to the smallest, and each step
along those lines is 0.7 of the one before. The amber arch is the thought that
comes back. One arch is dropped in the solid variant, and one more in the
favicon.

## Which file to use

Each directory holds three sizes of the same drawing. All three are ink ground
with paper linework, at every size — a knockout disappears against dark browser
chrome, so no mark has a paper-ground variant.

| File | Use it at |
| --- | --- |
| `<name>-mark.svg` | 40px and up. The hairlines stop resolving below that. |
| `<name>-mark-solid.svg` | 32px and below. Hairlines dropped, ground bled to the edge. |
| `favicon.svg` | 16px. Heavier strokes again, and the figure reduced to what survives there. |

`grimoire-mark-bare.svg` is the chevron on no ground, for a known paper ground
only. The skill directories also hold a generated
`<name>-sigil-light.svg` and `<name>-sigil-dark.svg`, the mark with its name
under it; see [the sigils](#the-sigils).

**The geometry is final.** Every coordinate sits on a construction line, and a
nudged endpoint shows as a drafting error at large sizes. Do not redraw or tidy
the paths. The groundtrack mark keeps its `transform` on purpose: the source
coordinates are the concentric-arc construction and are easier to reason about
intact.

## The home screen icons

[`brigade/panel/icons/`](../../brigade/panel/icons) holds the icons of the phone
room's two apps. Brigade's are `head-chef-mark.svg` as PNGs, since a phone's home screen takes no
SVG. The mark's ground fills the whole square, with no
transparency, and its drawing stands at 92% on the plain icons, 88% on iOS's and
76% on the maskable one, which keeps it inside any shape Android cuts. Here is each as the phone shows it:

![The icon as it is, in Android's circle and in iOS's rounded square](head-chef/home-screen-icons.png)

Incantation's, whose names start with `voice-`, are `incantation-mark.svg` made the same way. Here it is
beside Brigade, on a light and a dark home screen:

![Brigade and Incantation in Android's circle and in iOS's rounded square, on a light and a dark ground](incantation/home-screen-icons.png)

`favicon.svg` there is a copy of [`head-chef/favicon.svg`](head-chef/favicon.svg), for the tab of the Brigade
page in this computer's browser. A test holds the two alike.

## The cards

`grimoire-card.svg`, `eagle-eye-card.svg`, `groundtrack-card.svg`,
`contract-card.svg`, `head-chef-card.svg`, `incantation-card.svg`,
`oracle-card.svg` and `mirari-card.svg` are the
1280 by 640 social cards. Each one is self-contained: the two faces it sets type
in are inlined from the IBM Plex Mono files in `plex/`, so a card renders the
same in a README, in a browser and in a link preview, and fetches nothing. Each
one wears the design system's zone border, the pattern it keeps for fixed-size
sheets such as link previews: five numbered zones across, two lettered rows
down, and the réseau crosses on the field inside, with the mark and name centred
on it. The text sits on surface-filled panels, never bare on the crosses.

They are generated, not drawn by hand:

```bash
node docs/brand/cards.mts
```

The script reads the marks beside it and writes the eight cards beside it, and
the sigils below. Change a tagline there, not in the SVG.

## The sigils

`<name>/<name>-sigil-light.svg` and `<name>/<name>-sigil-dark.svg`, for
eagle-eye, contract, groundtrack, head-chef, oracle and mirari, are the skill row at the top of the root
README. Incantation's pair is generated too but not shown yet: the change that
builds `skills/incantation/` ([#208](https://github.com/mephistopheles4/grimoire/issues/208)) adds it to the row. Each one is the skill's large mark, on its own ink tile, with the
skill's name set under it in the wordmark's semibold face. The canvas around
the tile is transparent, so the name sits on the page itself. The light
variant sets the name in ink for GitHub's light theme; the dark variant sets
it in paper for the dark theme. The amber stays in the mark.

The README wraps each pair in a `<picture>`: a `<source>` with
`media="(prefers-color-scheme: dark)"` names the dark variant, and the `<img>`
inside names the light one. GitHub documents this as the way to serve an image
per theme.

The name is part of the image because a caption beside an image drifts. HTML
on GitHub keeps no styles, so a row of marks and a row of names each centre
as a whole line, and the name under a mark lands wherever the line puts it.
Inside the image the name is anchored on the mark's centre line, so it is
centred by construction.

All of them share one canvas, 192 by 160, with the mark's 24-unit box at 96 and
the name at 22. The README shows them at width 112, which puts the mark at
56px, the size its amber needs to read. Like the cards, a sigil inlines its
face and fetches nothing.

`cards.mts` writes them. Do not edit a sigil by hand; change the script and
run it again.

## The groundtrack and eagle-eye sheets

Each of the two READMEs shows three spec sheets of the page its skill makes, as a `-light`
and a `-dark` SVG in a `<picture>`, the first in the open and the others folded under it:

| File | What it shows |
| --- | --- |
| `example-greet-sheet-1-*.svg`, `eagle-eye-skill-sheet-1-*.svg` | The page as a simple drawing, with a numbered callout on each region and the parts list. |
| `example-greet-sheet-2-*.svg`, `eagle-eye-skill-sheet-2-*.svg` | A view of each pane the page hides until a click. |
| `example-greet-sheet-3-*.svg`, `eagle-eye-skill-sheet-3-*.svg` | The tour, stop by stop: each stop that changes the page, numbered as shown. |

`scripts/groundtrack-sheets.mts` draws them from the greet example and
`scripts/eagle-eye-sheets.mts` from the skill's own design box, each with its tour, so
they say what the page says. Both use `scripts/lib/page-sheets.mts`, which lays out the
three sheets, on the pen in `scripts/lib/vellum-sheet.mts`. A test fails when a committed
sheet is out of date. It cannot see a page that has a new look: then change the drawing
in the script. Redraw them after a change to a script, the renderer, an example or
Vellum's copy in `skills/contract/assets`:

```bash
node scripts/groundtrack-sheets.mts skills/groundtrack/examples/greet.flightpath.json docs/brand
node scripts/eagle-eye-sheets.mts skills/eagle-eye/examples/eagle-eye-skill.box.json docs/brand
```

## The incantation pictures

The incantation README shows three pictures, each as a `-light` and a `-dark` SVG in a
`<picture>`, as [the sigils](#the-sigils) are:

| File | What it shows |
| --- | --- |
| `incantation-turn-*.svg` | Who you talk to: the main model itself, next to the same talk with a voice agent in between. The help site shows it too. |
| `incantation-sheet-1-*.svg` | The room, with a numbered callout on each part a turn goes through and the parts list. |
| `incantation-sheet-2-*.svg` | What happens when: the turn in time, and talking over a reply. |

They wear [Vellum](https://github.com/mephistopheles4/vellum) and not the tokens below:
`scripts/lib/vellum-sheet.mts` holds the pen and the parts of a spec sheet, with the
colours and faces of the copy in `skills/contract/assets`, and
`scripts/incantation-sheets.mts` draws the three with it. Their numbers come from the
skill's own constants, and a test fails when a committed picture is out of date. Redraw
them after a change to a script, those constants or that copy:

```bash
node scripts/incantation-sheets.mts docs/brand
```

No text on the two sheets is smaller than 27 units on the 800-unit width, which is 12 px where
a phone shows the README. `incantation-turn-*.svg` alone is an exception: it copies a picture
the owner picked, at 1152 by 864, and its text is smaller than that on a phone. The three
small lines inside its boxes are about 7 px there, so its `alt` text carries every word.

A change to a picture's words also changes the `alt` text in the README.

## BrowserStack's logo

[`browserstack/`](browserstack) holds the logo in the root README's credit. It belongs
to BrowserStack and is not under this repository's licence. The two files are the
full-colour ones from the logo pack on
[BrowserStack's press page](https://www.browserstack.com/press), renamed and otherwise
as delivered: `browserstack-logo-light.svg` has dark text for light pages, and
`browserstack-logo-dark.svg` has white text for dark ones. The pack's guidelines ask
for the full logo, for empty space of half its height on every side, and for no change
to its shape or colours. At 180 pixels wide that space is 15.4 pixels, which GitHub's
own 16 between paragraphs covers: a wider logo needs more.

## Tokens

| Token | Value | Rule |
| --- | --- | --- |
| paper | `#FAFAF7` | ground |
| ink | `#22262B` | every line and mass |
| caution | `#B45309` | attention required, and nothing else |
| normal | `#15803D` | nominal state, and nothing else; unused in the marks |
| neutrals | ink at 80 / 70 / 55 / 30 / 12 / 5% alpha | never a sampled grey; text never below 70 |

Line weights are the depth system: 0.22 hairline, 0.9 to 1.05 thin, 1.4 to
1.5 bold. The small variants scale these up, because a sub-pixel stroke
vanishes.

**Amber is spent once per mark.** In eagle-eye it is the detached apex; in
groundtrack it is the cursor sleeper; in contract it is the agreed terms; in
head-chef it is the loop that reported; in incantation it is the utterance
that clears the gate; in oracle it is the centered focus; in mirari it is the
thought that comes back. A second amber element would mean
neither.

Corner radius is zero everywhere. No gradients, no shadows, no blur.

The marks carry literal hex values rather than custom properties, because a
favicon is its own document and an unresolved property computes to black.

## Provenance

The eagle-eye and groundtrack marks, their solid variants and their favicons
carry a content-credentials block in a `<metadata>` element.
It records that the drawings were produced with an AI assistant at the author's
request. The files are kept exactly as delivered, block included. The cards do
not copy it, since a card is a new drawing.

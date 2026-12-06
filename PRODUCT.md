# Product

<!-- impeccable:product-schema 1 -->

Product record for grimoire's help site (GRIM-189). It moves to the site's own
repository once that exists; this copy is the draft.

## Platform

web

## Stack

Astro, built to plain static pages, hosted on GitHub Pages at
`mephistopheles4.github.io/grimoire/`. Where the source lives is open: the
owner is weighing it in an eagle-eye box (separate repository, folder on main,
site branch in this repository, shared with the pact's site). The intent is
that nothing new ships with a grimoire install. The pact's site doc plumbing
(PACT-180) may be reused; its look is not binding. Astro is the lead's pick,
decision 356; the owner may override.

## Users

A developer who already uses an AI coding agent and arrives from grimoire's
README or a skill's README. They want to see what the five skills do, see real
pages eagle-eye, groundtrack and contract have drawn, and install without
breaking their setup.

## Product Purpose

The site helps people use grimoire: five agent skills (incantation, head-chef,
contract, eagle-eye, groundtrack) and the Brigade pane. It succeeds when a
reader finds the skill that fits their problem, sees an example of what it
produces, and installs it the right way for their agent.

## Positioning

eagle-eye and groundtrack put something a person can only hold in their head on
a page they can look at and click through. The gallery is proof: every example
was drawn by the skill itself, and stays live.

## Operating Context

- The reader has a terminal and their agent open beside the page and copies
  install commands from it.
- Install differs by host: `npx skills@latest add` for skill folders only; a
  Claude Code, Codex or Antigravity plugin install for the Brigade pane and
  incantation's mic band.
- Gallery pages are self-contained HTML files rendered from `*.box.json`,
  `*.flightpath.json` and `*.interview.json` in this repository.

## Capabilities and Constraints

- A help site with the gallery inside it: home, one page per skill, install,
  gallery.
- Existing deep links keep working, e.g. `docs-decisions-publish-eagle-eye.html`,
  `skills-groundtrack-examples-pr-313.html` and the gallery index at `/grimoire/`.
- Rendered gallery pages keep their own look and stay self-contained; the site
  frames and links them.
- Terms follow `CONTEXT.md`.

## Brand Commitments

- The name is "grimoire", lower case. Tagline: "A spellbook of agent skills for
  AI. Cast wisely."
- Each skill has a mark and a light and dark sigil in `docs/brand/`.
- The site uses Vellum, the owner's design system, as it stands.

## Evidence on Hand

- README.md, each skill's README, `docs/brigade-pane.md`, `docs/brand/`, the
  gallery's rendered pages.
- No testimonials, user counts or benchmarks. None may be invented.

## Product Principles

- Show a real example before asking for an install.
- A command on the page works as printed, for the agent it names.
- Explain a term where the reader first meets it.

## Accessibility & Inclusion

WCAG 2.2 AA as the working assumption, from Vellum's own checks. The owner has
not set a standard.

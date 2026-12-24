# Product

<!-- impeccable:product-schema 1 -->

This is the product record of the Brigade panel and the Brigade pane. The panel's look is in [DESIGN.md](DESIGN.md). Behaviour and safety are in [the part's specs](../../docs/spec/brigade-panel/01-philosophy.md), which hold where the two differ. Facts marked *unconfirmed* are inferred from the specs and the code (GRIM-415, 2026-12-10), and the owner has not confirmed them yet. *Owner, relayed* marks the owner's words as the lead passed them on.

## Platform

web

## Users

Anyone who works alone and wants to be a one-person army: one person who leads many coding sessions at once, across Claude Code, Antigravity and the Codex app (*owner, relayed*). The product calls that person the owner. They keep the panel open beside a chat and look at it now and then, between other work. One look has to tell them whether anything waits for them (*unconfirmed*).

## Product Purpose

The panel shows what a lead session and its members are doing, and takes the owner's own presses: allow or deny a permission, stop or dismiss a session, read the lead's decisions, and set how far the lead may go alone. It neither plans nor runs work. The lead's skill does that through the Brigade service (*unconfirmed*).

It succeeds when nothing that waits for the owner goes unseen. That covers a permission, a question, a decision to review, and a pull request that moved, such as an approval (*unconfirmed*).

## Positioning

One person can lead sessions in several agent apps from one view. Every app reads the same groups, words and levels from one shared file, so it is one product everywhere, and each surface keeps its own drawing ([ADR 0048](../../docs/adr/0048-the-pane-and-the-panel-share-one-view.md)). The lead is told when something moves and never has to poll for it ([spec philosophy](../../docs/spec/brigade-panel/01-philosophy.md)).

## Operating Context

- **The Brigade pane** in Claude Code, which the Brigade mod draws (`brigade/mod/draw-pane.tsx`) on Desktop and in the terminal.
- **The Brigade panel** in the Antigravity and Codex apps, a page that the Brigade service serves beside the chat (`brigade/panel/`).
- **The browser page**, the same panel opened in an ordinary browser on this machine or in Claude Desktop's Browser pane ([the security notes](../../docs/security/brigade.md#the-brigade-panel-in-a-browser)).
- It shows one lead at a time, and only that lead's own members and decision log.
- Pull request details come from `gh`, read once a minute while the view is open.

## Capabilities and Constraints

- **A small security surface.** The page loads nothing from elsewhere: no image, font or script. The service runs on this machine alone. Members' words are drawn as text, never as markup. In the chat a message's Markdown gives it paragraphs, lists, code, tables and links, all made by the page, and a link shows the site it opens.
- **A press is the owner's own.** A permission, a stop or a level change needs a press. The panel never turns microphone input into one of these.
- **Narrow first.** It works from 300 px wide, beside a chat, and lays out in columns on a wide page.
- **The app's colours** are used as a full set or not at all.
- **Pull requests:** today a session's card names one pull request. GRIM-415 asks for several on a card, all of them in the Pull requests view, and a note to the lead for each.

## Product Principles

1. Whatever waits for the owner comes first, and everything else is quieter.
2. One product in every app, so the owner never has to learn each one again.
3. The panel takes presses and never acts by itself. The work belongs to the lead.
4. Little upkeep and a small security surface, so it can be left open all day.

## Accessibility & Inclusion

Keyboard and screen reader use count in full: real controls, visible focus, a polite live region. Colour never carries meaning alone. Motion stays still when the system asks for less (DESIGN.md, K2 and X1 to X7).

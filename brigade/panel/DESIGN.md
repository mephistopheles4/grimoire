---
name: Brigade panel
description: The lead's panel beside a chat in the Antigravity, the Codex or Claude's app. It shows what waits for the owner, what each session does, what the lead decided, and how far the lead may go alone.
colors:
  ground: "light-dark(#fbfcfb, #161a19)"
  raised: "light-dark(#f0f4f2, #212725)"
  line: "light-dark(#d7deda, #353e3b)"
  edge: "light-dark(#77847f, #7b8985)"
  text: "light-dark(#16201d, #e6ebe9)"
  soft: "light-dark(#53605c, #a5b1ad)"
  picked: "light-dark(#ebedeb, #252928)"
  said: "light-dark(#dbdddc, #333736)"
  solid: "light-dark(#16201d, #e6ebe9)"
  on-solid: "light-dark(#fbfcfb, #161a19)"
  you: "light-dark(#0b57c2, #8ab8ff)"
  you-bg: "light-dark(#e9f1fe, #17263d)"
  you-line: "light-dark(#3b78d8, #4f86d6)"
  warn: "light-dark(#8a4b00, #f0b45a)"
  warn-bg: "light-dark(#fdf1dc, #33260f)"
  warn-line: "light-dark(#c27400, #b57a1e)"
  bad: "light-dark(#b3261e, #ff9a90)"
  bad-bg: "light-dark(#fdecea, #3a1b19)"
  bad-line: "light-dark(#d0453c, #c9564c)"
  good: "light-dark(#1d6b3c, #7fcf9b)"
  claude: "light-dark(#7a4fd0, #b79bff)"
  codex: "light-dark(#0b7f7c, #4fcac4)"
  antigravity: "light-dark(#b83a86, #f08cc4)"
  pr-open: "light-dark(#1a7f37, #57c46c)"
  pr-merged: "light-dark(#8250df, #b88cff)"
typography:
  body: { fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif", fontSize: 13px, lineHeight: 1.45, fontWeight: 400 }
  small: { fontSize: 12px, lineHeight: 1.45 }
  group: { fontSize: 14px, lineHeight: 20px, fontWeight: 600 }
  question: { fontSize: 15px, lineHeight: 1.4, fontWeight: 600 }
  view: { fontSize: 17px, lineHeight: 24px, fontWeight: 600 }
  input: { fontFamily: "ui-monospace, 'Cascadia Mono', Consolas, monospace", fontSize: 12px, lineHeight: 1.55 }
rounded:
  control: 6px
  inset: 4px
  selected: 8px
  bubble: 12px
  badge: 9px
spacing:
  unit: 4px
  side: 12px
  side-wide: 24px
  group-gap: 20px
  column-gap: 32px
motion:
  ease: cubic-bezier(0.16, 1, 0.3, 1)
  travel: 8px
  arrive: 320ms
  state: 320ms
  message: 320ms
  fold: 280ms
  chat: 280ms
  leave: 260ms
  now: 240ms
  tick: 200ms
components:
  button: { backgroundColor: transparent, borderColor: "{colors.edge}", textColor: "{colors.text}", rounded: "{rounded.control}", height: 28px, padding: 4px 11px }
  button-main: { backgroundColor: "{colors.solid}", textColor: "{colors.on-solid}" }
  button-stop: { borderColor: "{colors.bad-line}", textColor: "{colors.bad}" }
  button-text: { backgroundColor: transparent, textColor: "{colors.soft}", height: 24px }
  request: { backgroundColor: "{colors.you-bg}", borderColor: "{colors.you-line}", rounded: "{rounded.control}", padding: 12px }
  card-selected: { backgroundColor: "{colors.picked}", borderColor: "{colors.edge}", rounded: "{rounded.selected}", padding: 8px }
  message-owner: { backgroundColor: "{colors.said}", textColor: "{colors.text}", rounded: "{rounded.bubble}", padding: 8px 12px }
  message-box: { backgroundColor: "{colors.ground}", borderColor: "{colors.edge}", rounded: "{rounded.bubble}", padding: 8px 8px 8px 12px }
  send: { backgroundColor: "{colors.solid}", textColor: "{colors.on-solid}", rounded: "{rounded.selected}", size: 28px }
  badge: { backgroundColor: "{colors.you}", textColor: "{colors.ground}", rounded: "{rounded.badge}", height: 18px }
---

# Design of the Brigade panel

This file holds the colours, type, sizes and times, and the do's and don'ts. Change those here. All other rules are in [the full design](.impeccable/design-full.md), with their reasons, and are changed there: each rule with a letter and a number, such as K1 or P3, and the ones without a number, on depth, on shapes and on what the data cannot show.

<!-- impeccable:design-map -->
Name: Brigade panel
Colors: primary: you light-dark(#0b57c2, #8ab8ff); secondary: warn light-dark(#8a4b00, #f0b45a); tertiary: pr-open light-dark(#1a7f37, #57c46c); neutral: ground light-dark(#fbfcfb, #161a19) (+5 more in the sidecar)
Spacing: unit 4px, side 12px, side-wide 24px, group-gap 20px, column-gap 32px
Radius: control 6px, inset 4px, selected 8px, bubble 12px, badge 9px
Don't:
- Don't use blue for decoration, a link or a main button.
- Don't put a card in a card, a coloured stripe at one side, or a label in capitals above a heading.
- Don't show a window over the page or a message that goes before it can be read.
- Don't use `<form>`, web fonts, images, inline `style` attributes, or characters as icons.
- Don't guess a state that the data does not hold.
Do:
- Do draw all text from the data as text; a message in the chat also gets the look its Markdown asks for (M3).
- Do make a link only from a `url` in the data, which the service has rebuilt by its own rules, and open it only when it is an `https:` address with a named host.
- Do let each session have one row and each request one card.
- Do say what a press will do before it does it, whenever it cannot be undone.
- Do say in plain words what is not known.
Components (19): Sessions, A permission request, Decisions, Pull requests, The Autonomy control, The mic line, The plan usage, The lead picker, In the chat, In a browser, In Claude Code, What it wrote, A member's chat, Button, Main button, Stop button, Permission request, Count badge, Pull request row
Map: bridge.js
Map: browser.js, browser-link.js, phone-bridge.js, phone-page.css
Full: .impeccable/design-full.md (read a section when you need its detail)

---
name: Incantation page
description: The voice page in the Antigravity and Codex apps, and in a browser for Claude Code. It shows whether the mic is open, what it heard, and what the chat said, and it starts, mutes and stops voice.
extends: ../panel/DESIGN.md
colors:
  strong-soft: "color-mix(in srgb, {soft} 58%, {text})"
  see-through-line: "color-mix(in srgb, {text} 14%, transparent)"
typography:
  state: { fontSize: 17px, lineHeight: 24px, fontWeight: 600 }
  heading: { fontSize: 15px, lineHeight: 1.4, fontWeight: 600 }
  group: { fontSize: 14px, lineHeight: 20px, fontWeight: 600 }
  mark: { fontSize: 11px, fontWeight: 600 }
  phone-field: { fontSize: 16px }
components:
  sign-button: { backgroundColor: "{colors.ground}", textColor: "{colors.text}", rounded: "{rounded.control}", size: 40px }
  sign-button-muted: { backgroundColor: "{colors.solid}", textColor: "{colors.on-solid}" }
  popover: { backgroundColor: "{colors.ground}", textColor: "{colors.text}", rounded: 8px, width: 340px }
  switch: { backgroundColor: "{colors.raised}", rounded: 13px, width: 44px, height: 26px }
  speaker-chip: { backgroundColor: "{colors.ground}", textColor: "{colors.text}", rounded: 17px, height: 34px }
---

# Design of the Incantation page

This file holds the colours, type and sizes, and what holds everywhere. Each rule with a letter and a number, such as I1 or I20, is in [the full design](.impeccable/design-full.md) with its reason, and is changed there.

<!-- impeccable:design-map -->
Name: Incantation page
Colors: strong-soft color-mix(in srgb, {soft} 58%, {text}), see-through-line color-mix(in srgb, {text} 14%, transparent)
Don't:
- Don't put the state's colour on a word (I2).
- Don't move anything but the creature, a switch's knob, a phone's sheet as it opens and a waiting sign in the setup (I5, I37, I38).
- Don't speak a heard or said line, or the state word, to a screen reader (I24).
Do:
- Do say the state in a word; the creature only repeats it (I5).
- Do keep each text on the creature at a contrast of at least 4.5 to 1 (I4).
- Do draw all words as text, each line in the direction of its own language (I12).
- Do keep Stop voice on while the mic may be open (I7).
Components (5): Sign button, Popover, Switch, Speaker chip, Said line
Map: states.html
Map: page.js
Map: creature.js
Map: page.css
Map: speakers.html
Map: phone.css
Full: .impeccable/design-full.md (read a section when you need its detail)

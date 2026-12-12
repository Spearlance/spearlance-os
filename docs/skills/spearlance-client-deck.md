---
name: spearlance-client-deck
description: "Build a client-facing Spearlance pitch or audit deck (PowerPoint) with the house design system and brand voice. Use whenever the user wants to turn findings, an audit, a strategy, or a proposal into slides, a deck, or a presentation they'll present on a call, especially for SEO/marketing pitches. Also use for the Spearlance voice itself on any client-facing deliverable. It carries the palette, layout patterns, the five-pillar plan structure, and the hard rules (no em dashes, stay kind about the client's site) so the deck sounds like Spearlance and presents cleanly."
---
<!-- Source: Spearlance shared skills folder (Google Drive), doc id 1JjFNN5YrqYUqJTIQkP_SeG_dv-wO81U-KYRAh5cZ-cg, copied 2026-12-12. The Drive doc is the source of truth. -->

# Spearlance Client Deck

Build decks that look designed and sound like Garrett, not like a template. This skill covers the voice (reusable on any deliverable) and the deck system (slides specifically). For the mechanics of generating .pptx, defer to the pptx skill; this layers the Spearlance house style on top.

## Voice (applies to every client-facing deliverable)

- **Casual but smart.** Plainspoken, confident, contractions ("we'll," "they're," "isn't"). The reader should hear a sharp operator talking, not a brochure.
- **Kind about the client's site.** Be honest about problems, never belittling. Frame issues as easy wins and "a few things to tidy," never as a "mess," "junk," "broken," or "embarrassing." You want to come across as the person who spotted quick wins, not the one trashing their work. Example: not "Clean up the Duda mess" but "Tidy up the Duda setup"; not "the stuff hurting them" but "a few things working against it."
- **No em dashes. Ever.** And do not use a hyphen as a stand-in. Use commas, periods, or reword. (Hyphenated compounds like "hyper-local" are fine.)
- **Earn the slide.** Short lines, real numbers, one idea per slide. Cut filler.

## Deck structure (audit-to-growth pitch)

This flow walks a call from problem to plan. Adapt, but keep the spine:

1. **Title** (dark) — client name, "SEO Audit & Growth Plan," one-line promise.
2. **Where the site ranks today** — 3-4 big stat callouts + a column chart of the position spread.
3. **The core problem** — the 1-2 structural issues (brand-only rankings, homepage cannibalizing region pages).
4. **A few things working against it** — the findings, as a 2x2 of easy wins.
5. **Keywords on the cusp** — the proof slide: a table of high-teens, low-difficulty terms.
6. **The bigger opportunity** — the data-backed demand (a big anchor stat + a supporting bar chart).
7. **Solution divider** (dark) — the five pillars listed. 8-12. **One slide per pillar** — icon + title, a one-line lead, three short points, a stat/callout card.
8. **Roadmap** — a 4-node timeline, fixes first.
9. **Close** (dark) — the bottom line + one clear next step.

Put **speaker notes on every slide** (addNotes) written in the same voice, so they're useful glancing down mid-call.

### The default five pillars

1. Tidy up the platform setup
2. Build a content machine
3. Set up CRO from day one
4. Cast the widest local net
5. Review, adjust, repeat

## Choosing the palette (do this first, and do not skip it)

Never invent a palette themed to the topic. Picking navy because the client is in finance, or green because they do landscaping, is the wrong instinct. There are exactly two acceptable sources:

1. **Spearlance brand** — Spearlance green 13CF48, black, and white. Use this when the deck is positioned as a Spearlance piece or no strong client brand exists.
2. **The prospect's own brand colors** — pull them from their actual logo and site (not a thematic guess). Good default for a prospect pitch, since the deck feels made for them. Sample the real colors: a black-logo, cream-and-tan site is black + cream + tan/gold, not navy.

When in doubt, ask the user which of the two to use. State which source you chose at the start of the build.

## Design system

Structure stays the same whatever the palette: dark title/divider/close slides, light content slides (a "sandwich"). Map your chosen colors onto these roles:

| **Role** | **Use** |
| :-: | :-: |
| Dark | primary dark slide background and headings (Spearlance: black; prospect: their darkest brand color) |
| Dark-2 | slightly lifted dark tone for decorative ovals on dark slides |
| Accent | big stat numbers, chart bars, CTA fill, icon-circle fills on positive slides |
| Accent-dark | a deeper shade of the accent for small text on light backgrounds, so eyebrows and table values stay readable (small accent text on white/cream often fails contrast otherwise) |
| Accent-light | eyebrows and icons on dark slides |
| Card | a soft tint for cards on light slides (cream, or a light neutral; never a default beige if it is off-brand) |
| Body / Muted | body and muted text, warm or cool to match the palette |

Worked example for a black + cream + tan/gold prospect (Dwyer): Dark 1A1611, Dark-2 2C2620, Accent AE8B52, Accent-dark 8A6B30, Accent-light D6BD92, Card F5F0E6, Body 2A2520, Muted 6E665A. For a Spearlance-branded deck: Dark 111111, Accent 13CF48, Accent-dark a deeper green, Card a light neutral, Body near-black.

Carry **one** accent. Do not add a separate red for problems and green for opportunities (that reintroduces invented color). Differentiate problem vs positive slides with icon-circle fill instead (dark circle vs accent circle), keeping eyebrows a uniform accent.

- **Fonts:** Cambria for headers, Calibri for body. Both render true-to-width in QA and ship with Office, so the overflow check is trustworthy. Title 30-40pt, section headers 17-26pt, body 13-14pt, captions 10-11pt.
- **Motif:** icons (react-icons, rasterized to PNG via sharp) inside solid circles; rounded-rectangle cards with a soft drop shadow; a single large off-slide oval for depth on dark slides.
- **Never** use accent bars, edge stripes, or underlines beneath titles. Set cards apart with a cream fill and a soft shadow, not a stripe. Left-align body; center only titles and stat callouts.
- Layout LAYOUT_16x9. Footer is small text ("SPEARLANCE" + slide number), not a bar.

## Build and QA

- Generate with pptxgenjs (Node). Cache rasterized icons; create a fresh shadow object per shape (pptxgenjs mutates them in place).
- Render to images to QA: soffice --headless --convert-to pdf, then pdftoppm -jpeg -r 130. Inspect every slide whose text length changed for overflow, especially titles that wrap to two lines over a card and long stat-card labels.
- After any voice/copy edit, re-render and re-check the changed slides before shipping.

## Reference

A complete, working build script for a 14-slide audit-to-growth deck is in references/deck_build_example.js. Read it when building a new deck to copy the helpers (eyebrow, title, footer, stat cards, pillar loop, timeline) and the exact palette/spacing, then swap in the new content.

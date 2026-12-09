# Design System: Quewd

> Category: Product brand
> Quewd's own look: light, white surfaces, one ink, one hairline, one bright blue accent.

## 1. Visual Theme & Atmosphere

Light theme. White surfaces, one ink colour, one hairline. Depth (shadow, glass)
only where something is pressable or floating. Calm, precise, product-grade.

## 2. Color

- **Accent (cyan):** `#19C2FF`. The one accent. Text and icons on a cyan fill are dark ink, never white.
- **Azure:** `#089DEF`. Hover and pressed states of the accent, links on white.
- **Deep blue:** `#0768D9`. Strong emphasis, gradient end of a primary button.
- **Ink:** `#202020`. Body text and icons.
- **Muted ink:** `#707070`. Secondary text, captions.
- **Hairline:** `#E5E5E5`. Borders and dividers, 1px.
- **Surface:** `#FFFFFF`. Page and cards.
- **Subtle surface:** `#F7F7F7`. Section bands, inputs.
- **Success:** `#16A34A`. **Danger:** `#DC2626`. Amber `#D97706` only as a warning status, never decoration.

Rules:
- One accent per screen, used for the primary action and at most one highlight.
- No purple, no violet, no indigo, no gold, no yellow as decoration.
- Primary buttons are blue glass: a top-to-bottom gradient `#19C2FF` to `#089DEF`, a 1px white top highlight, a soft lift shadow, `#06222E` label.

## 3. Typography

- **Interface and headings:** Inter (400, 500, 600, 700). `font-family: Inter, ui-sans-serif, system-ui, -apple-system, sans-serif`.
- **Code, numbers in tables, keycaps:** Geist Mono, then `ui-monospace`.
- Scale: 12 / 14 / 16 / 20 / 24 / 32 / 48 / 64. Body 16 on 24. Headings tighter (line-height 1.1 to 1.2, letter-spacing -0.02em at 32 and up).

## 4. Layout & Spacing

- 4px base grid: 4, 8, 12, 16, 24, 32, 48, 64, 96.
- Content max width 1200px; reading width 680px.
- Radii: 8 (small controls, media), 12 (cards, tiles, panels), 20 and up (bands, hero). Nothing in between.

## 5. Components

- Cards: white, 1px hairline, radius 12, no shadow unless floating.
- Inputs: subtle surface fill, 1px hairline, radius 8, 40px tall; focus ring 2px `#19C2FF`.
- Chips: 32px tall, radius 999, hairline border.
- Icons: outlined, 1.5px to 2px stroke, ink colour.

## 6. Voice

- Plain, short, specific. Say what the thing is.
- No emojis anywhere.
- Never the words "workspace" or "team" in visible copy.

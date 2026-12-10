---
description: "One shell owns navigation and Back; the phone website, look, and names stay Quewd's."
paths:
  - "apps/web/src/components/app/**"
  - "apps/web/src/components/view-shell/**"
  - "apps/web/src/features/**/views/**"
  - "apps/web/src/features/**/*.tsx"
  - "apps/web/src/features/theme/**"
globs: "apps/web/src/components/app/**,apps/web/src/components/view-shell/**,apps/web/src/features/**/views/**,apps/web/src/features/**/*.tsx,apps/web/src/features/theme/**"
alwaysApply: false
---

# Navigate through the shell and keep the Quewd look

Workers building one page at a time drift on navigation, Back, and look; these
lock them to the shared pieces.

## Navigation and Back

- **FE-81** The split router (`lib/split-router`, wired in
  `components/app/split-layout/split-router/`) and split layout own all
  navigation; pages open content through
  the pane handle or `useSplitLayout().openWithSplit`, never `window.history`, `history.back()`,
  `navigate(-1)` as Back, or a one-off link.
- **FE-82** Back is `SplitBackButton` (headers: `MobileHeader.Back`; commands:
  `shellGoBack` in `split-layout/shell-back.ts`): pane history first, else the
  parent from `splitBackFallback` / `navBackTarget` (`sidebar-next/nav-map.ts`).
  A page's own Back calls `paneGoBack` (`split-layout/pane-back.ts`); a new page
  adds its parent to the nav map, a sub-page passes it to `paneGoBack`.
- `navigate(±1)` in list prev/next hooks moves between items, not Back; keep it.

## Phone website (`isMobileWeb()`)

- **FE-83** No bottom dock: `Layout.tsx` hides `MobileDockRow` on the phone
  website. Every destination lives in `MobileWebMenu` with "+ New" on top.
- Menu rows are 40px on a 44px pitch, 17px text, 22px icons (`MenuRow`); the
  root font is 16px (`index.css`). Reuse `MenuRow`, never restyle per row.
- The chat composer is big and rises with the keyboard via
  `var(--virtual-keyboard-height,0px)`; Back carets and ⋯ menus match quewd.com.

## Look

- **FE-84** Black surfaces plus the Quewd blue ramp `#19C2FF` / `#089DEF` /
  `#0768D9`, as tokens in `features/theme/themes/quewd-dark.ts`; use token
  classes (`ink`, `panel`, `page`, `edge`, `accent`), never hex in components, never
  gold or violet. The backdrop is `features/agents-view/components/quewd-backdrop/`.
- Controls are `@ui` `Button`; press feedback is app-wide (`installPressFeedback` in `index.tsx`,
  `lib/core/util/pressFeedback.ts`), never per-control. No one-off styles or nav logic (FE-60 to FE-75 still apply).

## Names

- **FE-85** User-visible text uses Quewd names: Assets (not Drive), Quew (not
  Tasks), Messages (not Chat), Qonnect (not Calls), Qapture. Never add
  user-visible "Macro", macro.com links, or Macro branding.

Check: grep the diff for `history.back`, `navigate(-1)`, `window.history`, hex
colours, and "Macro"; view at 1440 and at 390 with touch emulation.

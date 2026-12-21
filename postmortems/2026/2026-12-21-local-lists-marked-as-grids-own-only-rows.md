---
pr: 0
title: "fix(web): lists marked as grids and tables own only rows and cells"
date: 2026-12-21
area: "web"
crates: []
paths:
  - "apps/web/src/components/list/GridContentRow.tsx"
  - "apps/web/src/components/list/ListViewport.tsx"
  - "apps/web/src/features/home/components/HomeList.tsx"
  - "apps/web/src/features/home/components/HomePanelList.tsx"
  - "apps/web/src/features/tasks-view/components/task-list/TaskList.tsx"
  - "apps/web/src/features/tasks-view/components/task-list/TaskListEntity.tsx"
  - "apps/web/src/features/quewd-data/imported-list.tsx"
severity: user-facing
source: written
---

# fix(web): lists marked as grids and tables own only rows and cells

## Symptom

axe reported critical `aria-required-children` on Home, Tasks and the
Assets landing, and serious `nested-interactive` on the Assets category
rows. Screen readers met tables whose children were not rows.

## Root cause

Lists that declare `role="grid"` or `role="table"` also rendered content
that is not a row inside them: the pinned tutorial, loading, empty and
error states, warnings, the pinned nav and the Assets category buttons.
Task cards placed their controls straight in the row. ListViewport's
spacers had an empty `aria-hidden` attribute, which is not "true". The
category row buttons held the owner avatar's person-card trigger, a
`role="button"` with tabindex 0.

## Fix

`GridContentRow` wraps non-row content in a row with one cell, both
`display: contents`; card rows are one cell; the spacers are
`aria-hidden="true"`; the category rows show the owner as a plain label.

## How it was found

The pre-launch axe-core run on Home, Tasks and Assets at 1440 and 390 px.

## Prevention

The launch audit script runs axe on these pages; no unit test (markup
assertions are out of scope for unit tests here).

## Prior art

None found.

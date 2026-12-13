---
pr: 0
title: "fix(web): the order pages open instead of the error screen"
date: 2026-12-13
area: "orders"
crates: []
paths:
  - "apps/web/src/components/app/split-layout/componentRegistry.tsx"
severity: user-facing
source: written
---

# fix(web): the order pages open instead of the error screen

## Symptom

The order list, an order and checkout showed "Something went wrong" on every
device, including when a buyer came back from paying.

## Root cause

The pages had routes but no entry in the component registry. The pane shell
resolves the current page there by id on every render and throws when it is
missing.

## Fix

The three pages are registered.

## How it was found

Opening every page at phone size after a release.

## Prevention

A test resolves every page that has a route of its own. The earlier test only
covered the pages the side panel lists.

## Prior art

None found.

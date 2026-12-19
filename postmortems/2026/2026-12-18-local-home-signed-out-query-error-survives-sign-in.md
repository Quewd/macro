---
pr: 0
title: "fix(home): do not query Home while signed out"
date: 2026-12-18
area: "home"
crates:
  - "apps/web"
paths:
  - "apps/web/src/features/home/queries/use-home-query.ts"
  - "apps/web/src/features/home/work-feed/home-work-feed.ts"
  - "apps/web/src/features/home/queries/use-home-query.test.ts"
  - "apps/web/src/features/home/work-feed/home-work-feed.test.ts"
severity: user-facing
source: written
---

# fix(home): do not query Home while signed out

Local branch `claude/phone-apps`, 2026-12-18.

## Symptom

On a fresh install of the iOS app, signing in landed on "Home couldn't be
loaded." Relaunching fixed it; "Try again" did not.

## Root cause

The login screen mounts Home too. Its query was enabled as soon as a viewer id
existed, so it fetched while signed out. The request failed ("error sending
request" from the native HTTP client) and that error stayed as Home's error
after sign-in, with nothing re-enabling the query.

## Fix

Home's soup and work-feed queries also wait for `graphqlSoupSessionActive()`.
The query is not made signed out, and it starts when the session starts.

## How it was found

Simulator console logs (WebKit page messages enabled with `defaults write
<bundle> WebKitDebugLogsPageMessagesToSystemConsoleEnabled`) plus a temporary
log of Home's error: it appeared once, at app start on the login route.

## Prevention

`use-home-query.test.ts` asserts the query is disabled until the session is
active (fails without the fix). Verified on a fresh-install simulator sign-in.

## Prior art

None found.

## Addendum: first requests after sign-in

Console logs showed a second cause: about half a second after sign-in, the
first soup GraphQL requests fail at the transport on iOS ("error sending
request"), and nothing asked Home to load again. Home now retries a failed
load up to three times (1.5 s, 4 s, 10 s) through `useAutoRetryHome`, tested in
`auto-retry-home.test.ts`. The transport failure itself is not diagnosed.

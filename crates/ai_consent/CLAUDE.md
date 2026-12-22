# ai_consent

Whether each account agreed to the notice shown before anything first goes to
an outside AI provider (`user_ai_consent`), served at `/user/ai-consent` by
authentication_service so the person is asked once per account, not per device.

## Gotchas

- The notice's text and its version live in
  `apps/web/src/features/ai-consent/core/ai-consent.ts`; the server stores only
  the version agreed to and when. Bumping the version there asks everyone again.

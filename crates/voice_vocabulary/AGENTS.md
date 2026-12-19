# voice_vocabulary

Each person's dictation dictionary and snippets (`user_voice_vocabulary`),
served at `/user/voice-vocabulary` by authentication_service so they follow the
person to every device. Dictation history stays on the device and is not here.

## Gotchas

- The server only stores and bounds the two text blobs; the line formats
  (`word` per line; `trigger => text`) belong to `apps/web/src/features/dictation/vocabulary.ts`.

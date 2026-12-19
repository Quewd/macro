-- Dictation falls back to Gemini audio transcription when no usable OpenAI key
-- exists, and records usage by audio duration under the model id below. It is not
-- gemini-3.8-flash: that row is priced per token for chat and discounted, and an
-- audio rate on it would reprice every chat call.
-- https://ai.google.dev/gemini-api/docs/pricing (read 2026-12-19): gemini-3.8-flash
-- is $1.50 per 1M input tokens from 2027-01-01 ($0.75 until 2026-12-31) and $7.50 per
-- 1M output tokens from 2027-01-01. Audio is 25 tokens per second (1,500 per minute),
-- so input is $0.00225 per minute; a transcript is about 175 text tokens per minute,
-- $0.0013 per minute. The per-minute rate below is their sum at the 2027 prices,
-- rounded up. Preserve any rate an administrator already set.
INSERT INTO ai_pricing (model, price_per_million_in, price_per_million_out, price_per_audio_minute)
VALUES ('gemini-3.8-flash-transcribe', 1.5, 7.5, 0.0036)
ON CONFLICT (model) DO NOTHING;

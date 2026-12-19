SET LOCAL lock_timeout = '3s';
DELETE FROM ai_pricing WHERE model = 'gemini-3.8-flash-transcribe' AND price_per_audio_minute = 0.0036;

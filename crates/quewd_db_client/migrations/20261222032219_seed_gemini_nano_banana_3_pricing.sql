-- Seed pricing for Gemini Nano Banana 3 (`gemini-nano-banana-3`), the image
-- model GenerateImage calls. Standard paid tier, USD per million tokens, from
-- https://aistudio.google.com/docs/models/gemini-nano-banana-3 (checked
-- 2026-12-21): $1.50 input (text/image/video), $30.00 image output ($0.0336
-- per 1K image), $7.50 text and thinking output.
-- `ai_pricing` holds one output rate per model, so the adapter meters text and
-- thinking output on its own row, `gemini-nano-banana-3:text`.
-- ON CONFLICT keeps a price already set at runtime through set_pricing.
INSERT INTO ai_pricing (model, price_per_million_in, price_per_million_out)
VALUES
    ('gemini-nano-banana-3', 1.50, 30.00),
    ('gemini-nano-banana-3:text', 0.00, 7.50)
ON CONFLICT (model) DO NOTHING;

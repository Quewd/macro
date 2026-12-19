-- Seed pricing for Grok 4.7 (USD per million tokens), offered in the Quewd
-- agent's model picker when an xAI or OpenRouter key serves it.
-- Base rates from xAI's model page (https://docs.grok.com/developers/models/grok-4.7,
-- checked 2026-12-19): $2.00 in, $6.00 out, $0.50 cached input. xAI charges a
-- higher rate above 200,000 prompt tokens per request without publishing the
-- numbers on that page; `:long` uses OpenRouter's published override for the
-- same model (https://openrouter.ai/api/v1/models, x-ai/grok-4.7): $4 in,
-- $12 out, $1 cache reads. Metering picks `:long` per call above 200,000
-- inclusive prompt tokens (ModelSpeed::long_context_threshold).
-- ON CONFLICT keeps a price already set at runtime through set_pricing.
INSERT INTO ai_pricing (
    model, price_per_million_in, price_per_million_out, price_per_million_cache_read
) VALUES
    ('grok-4.7', 2.0, 6.0, 0.5),
    ('grok-4.7:long', 4.0, 12.0, 1.0)
ON CONFLICT (model) DO NOTHING;

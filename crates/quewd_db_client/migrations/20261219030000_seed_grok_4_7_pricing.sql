-- Seed pricing for Grok 4.7 (USD per million tokens), offered in the Quewd
-- agent's model picker when an xAI or OpenRouter key serves it. Standard
-- rates from OpenRouter's public model list (2026-12-19): $2 in, $6 out,
-- $0.50 cache reads. Prompts over 200k tokens bill higher at the provider;
-- this table has no long-context tier.
-- ON CONFLICT keeps a price already set at runtime through set_pricing.
INSERT INTO ai_pricing (
    model, price_per_million_in, price_per_million_out, price_per_million_cache_read
) VALUES
    ('grok-4.7', 2.0, 6.0, 0.5)
ON CONFLICT (model) DO NOTHING;

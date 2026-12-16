---
pr: 0
title: "Plans nobody could pay for were offered"
date: 2026-12-16
area: "billing"
crates: ["ai_billing", "authentication_service"]
paths:
  - "apps/web/src/features/paywall,"
  - "crates/ai_billing/src/inbound/axum_router.rs"
severity: user-facing
source: written
---

# Plans nobody could pay for were offered

## Symptom

Onboarding, the paywall, billing settings and the team seat menu offered
Business and Max while the payment provider had no plan configured for them.
Choosing one ended in a failed checkout.

## Root cause

The plan catalog marked every plan in `SeatPlan::PURCHASABLE` as purchasable,
whatever the deployment could charge for. Most web screens listed the plans
from a constant and never read the catalog's `purchasable`.

## Fix

`PlansOnSale` in the billing router state decides what the catalog marks as
purchasable. The service fills it from the configured PayPal plans: a plan is
sold once every interval it is priced at has an id (`PayPalPlans::sells`).
Without PayPal every plan stays on sale, as before. The web app offers only
`plansOnSale(catalog)`, and only Premium until the catalog loads. A seat that
already has an unsold plan still shows it. No price changed.

## How it was found

Comparing the configured plan ids with the plans the screens offer.

## Prevention

`plans-on-sale.test.tsx`, `plan-step.test.tsx`,
`a_plan_the_deployment_cannot_charge_for_is_not_purchasable` and
`a_plan_is_sold_once_every_interval_it_is_priced_at_is_configured`.

## Prior art

None found for plan availability in `postmortems/`.

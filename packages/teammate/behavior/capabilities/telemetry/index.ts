/**
 * The agent's own recent spans, as a capability: muppet's `telemetry`
 * module over the agent's ring (`context.ts`).
 */
import { behavior } from '@quewd/muppet/core/behavior';
import { telemetry } from '@quewd/muppet/utilities/telemetry';
import type { TelemetryContext } from './context.ts';

export const telemetryCapabilities =
  behavior<TelemetryContext>().capability(telemetry);

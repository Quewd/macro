import { toast } from '@core/component/Toast/Toast';
import type { Result } from '../types';

/**
 * Common error messages for consistency
 * Organized by category: properties, options, validation
 */
export const ERROR_MESSAGES = {
  // Property operations
  PROPERTY_FETCH: 'Couldn’t load properties',
  PROPERTY_SAVE: 'Couldn’t save property',
  PROPERTY_DELETE: 'Couldn’t delete property',
  PROPERTY_ADD: 'Couldn’t add property',
  PROPERTY_CREATE: 'Couldn’t create property',
  PROPERTY_NAME_TAKEN: 'A property with that name already exists',

  // Option operations
  OPTION_FETCH: 'Couldn’t load options',
  OPTION_ADD: 'Couldn’t add option',
  OPTION_CREATE: 'Couldn’t create option',

  // Validation
  VALIDATION_REQUIRED: 'This field is required',
  VALIDATION_DUPLICATE: 'Duplicate values not allowed',
  VALIDATION_MIN_OPTIONS: 'At least one option required',
} as const;

/** Why a property can't be created under a built-in property's name. */
export function builtInNameMessage(builtInName: string): string {
  return `${builtInName} is a built-in property, so another property can’t use its name.`;
}

/**
 * Handles property operation errors consistently
 * - Logs error to console
 * - Shows toast notification to user
 * - Returns boolean indicating success/failure
 *
 * @param result - Result from property operation
 * @param errorMessage - User-friendly error message
 * @param context - Context for error logging (e.g., function name)
 * @returns true if operation succeeded, false otherwise
 */
function _handlePropertyError(
  result: Result<unknown>,
  errorMessage: string,
  context: string
): boolean {
  if (result.ok) {
    return true;
  }

  console.error(`${context}:`, result.error, errorMessage);
  toast.failure(errorMessage);
  return false;
}

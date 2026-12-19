/**
 * Whether to ask the server for the viewer's notification settings: only for a
 * confirmed signed-in viewer. A guest on a shared link has none, and asking
 * only earns 401s.
 */
export function notificationSettingsEnabled(
  featureOn: boolean,
  authenticated: boolean | undefined
): boolean {
  return featureOn && authenticated === true;
}
